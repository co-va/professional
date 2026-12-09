import { dayDate as dateKey } from '../core/day/rules.js';
import { fullDateLabel as formatDateLabel } from '../ui/utils/date-time.js';
import { actionBlock, button, escapeHtml, initTimePickers, modal, mountModal, openDayWorkplaceControl, openDayWorkplaceTime, timePicker, twoColumnLayout } from '../ui/ui.js';
import { createDay, findSuggestedInterval, getDay, getDayDraftScheduleConflicts, getDayRemovalConflicts, getDayTime, getDays, getDaysForDate, getScheduleConflicts, removeDay, saveDays, updateDayTime } from '../core/day/index.js';
import { getWorkingTimeUsageConflicts } from '../core/time/index.js';
import { isValidRange } from '../core/time/index.js';
import { getWorkplaces, resolveWorkplaceTime } from '../core/workplace-time.js';
import { moveDesktopQTool } from '../ui/v2/z-layout.js';
import { isV2DesktopWorkspace } from '../ui/v2/geometry.js';


function formatModalDate(value) {
  const key = dateKey(value);
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const [, month, day] = key.split('-');
  const monthName = months[Math.max(0, Number(month) - 1)] || '';
  return day && monthName ? `${Number(day)} ${monthName}` : key;
}

function usageLabel(usage) {
  return usage?.type === 'event' ? 'Событие' : 'Запись';
}

function dayEntries(date, workingDays, workplaces) {
  return getDaysForDate(workingDays, date).map((day) => {
    const workplaceId = String(day?.workplaceId || '');
    const workplace = workplaces.find((item) => String(item?.key || '') === workplaceId) || null;
    const time = getDayTime(day, workplaces);
    if (!workplaceId || !time) return null;
    return {
      workplaceId,
      name: workplace?.name || 'Рабочее пространство',
      from: time.from,
      to: time.to,
    };
  }).filter(Boolean);
}

function suggestedEntry({ workplaceId, date, workingDays, workplaces }) {
  const workplace = workplaces.find((item) => String(item?.key || '') === String(workplaceId || '')) || null;
  const base = resolveWorkplaceTime(workplaces, workplaceId);
  if (!workplace || !base) return null;
  const suggested = findSuggestedInterval(workingDays, {
    workplaceId,
    date,
    baseFrom: base.from,
    baseTo: base.to,
  }) || base;
  return {
    workplaceId: String(workplaceId),
    name: workplace.name || 'Рабочее пространство',
    from: suggested.from,
    to: suggested.to,
  };
}

export function makeTimetableDayOff({
  date,
  workplaceId,
  workplaceIds = [],
  onSave = () => {},
} = {}) {
  const day = dateKey(date);
  const ids = [...new Set((workplaceIds.length ? workplaceIds : [workplaceId])
    .map((value) => String(value || '')).filter(Boolean))];
  if (!day || !ids.length) return false;
  const workingDays = getDays();
  if (ids.some((id) => !getDay(workingDays, id, day) || getWorkingTimeUsageConflicts({
    operation: 'remove', date: day, workplaceId: id,
  }).length > 0)) return false;
  for (const id of ids) {
    if (!removeDay(workingDays, id, day)) return false;
  }
  const result = saveDays(workingDays);
  if (!result?.ok) return false;
  onSave({ date: day, workplaceIds: ids });
  return true;
}

function openColumnDayOffConfirmation({ day, id, name, originalTime, onSave, closePicker }) {
  const title = 'Сделать день выходным?';
  const date = formatDateLabel(day);
  const confirmation = mountModal(document.body, modal(
    `<div class="modal-title"><h2>${title}</h2><p>${escapeHtml(name)} · ${escapeHtml(date)}</p></div>
      <div class="form-error" data-timetable-column-day-off-error aria-live="polite"></div>${actionBlock(
        button('Отмена', { variant: 'secondary', data: 'data-timetable-column-day-off-cancel' })
        + button('Выходной', { variant: 'critical', data: 'data-timetable-column-day-off-confirm' }),
      )}`, { title, variant: 'x', surface: 'app' },
  ));
  confirmation?.querySelector('[data-timetable-column-day-off-cancel]')?.addEventListener('click', () => confirmation.v2Close?.());
  confirmation?.querySelector('[data-timetable-column-day-off-confirm]')?.addEventListener('click', () => {
    const error = confirmation.querySelector('[data-timetable-column-day-off-error]');
    const latest = getDay(getDays(), id, day);
    const latestTime = getDayTime(latest, getWorkplaces());
    if (!latest || latestTime?.from !== originalTime?.from || latestTime?.to !== originalTime?.to) {
      error.textContent = 'График изменился. Откройте рабочее время заново.';
      return;
    }
    const result = applyTimetableDaysOff({ dates: [day], workplaceId: id });
    if (!result.changed) {
      error.textContent = result.blocked.length
        ? 'Нельзя сделать выходным: здесь есть записи или события.'
        : 'Не удалось убрать рабочее время.';
      return;
    }
    confirmation.v2Close?.();
    closePicker();
    onSave({ date: day, workplaceId: id, workplaceIds: [id] });
  });
}

export function openTimetableDayTimeEditor({
  anchor = null,
  date,
  workplaceId = '',
  onSave = () => {},
  existingOnly = false,
  personalClock = false,
  conflictPresentation = 'q',
} = {}) {
  const day = dateKey(date);
  const id = String(workplaceId || '');
  if (!day || !id) return null;

  const workplaces = getWorkplaces();
  const workingDays = getDays();
  const existing = getDay(workingDays, id, day);
  if (existingOnly && !existing) return null;
  const personal = personalClock || conflictPresentation === 'x';
  const workplace = workplaces.find(item => String(item?.key || '') === id);
  if (personal && !workplace) return null;
  const creatingFromColumn = personal && !existing;
  const originalTime = getDayTime(existing, workplaces);
  const current = originalTime || resolveWorkplaceTime(workplaces, id)
    || (creatingFromColumn ? { from: '00:00', to: '00:00' } : null);
  if (!current) return null;

  return openDayWorkplaceTime({
    anchor,
    title: creatingFromColumn ? `Рабочий день · ${workplace.name || 'Рабочее пространство'}` : 'Время работы',
    saveLabel: creatingFromColumn ? 'Сделать рабочим' : 'Сохранить',
    from: current.from,
    to: current.to,
    minuteStep: personal ? 1 : 15,
    compactActions: personal,
    onDayOff: personal && existing && getDayRemovalConflicts(id, day).length === 0
      ? ({ close }) => openColumnDayOffConfirmation({
        day, id, name: workplace.name || 'Рабочее пространство', originalTime, onSave, closePicker: close,
      })
      : null,
    onSave: ({ from, to }) => {
      if (!isValidRange(from, to)) return { ok: false, message: 'Окончание должно быть позже начала.' };

      const usage = getWorkingTimeUsageConflicts({ date: day, workplaceId: id, from, to })
        .filter((item) => item?.from && item?.to);
      if (usage.length) {
        return {
          ok: false,
          message: usage.map((item) => `${usageLabel(item)} ${item.from}–${item.to} выходит за рабочее время`).join('. '),
        };
      }

      const latestDays = existingOnly || personal ? getDays() : workingDays;
      const latest = getDay(latestDays, id, day);
      const latestWorkplaces = personal ? getWorkplaces() : workplaces;
      if (existingOnly || personal) {
        const latestTime = getDayTime(latest, latestWorkplaces);
        const stale = Boolean(latest) !== Boolean(existing)
          || latestTime?.from !== originalTime?.from || latestTime?.to !== originalTime?.to;
        if (stale || (personal && !latestWorkplaces.some(item => String(item?.key || '') === id))) {
          return { ok: false, message: 'График изменился. Откройте рабочее время заново.' };
        }
      }
      const scheduleRows = personal
        ? dayEntries(day, latestDays, latestWorkplaces).map(entry => ({ ...entry, date: day }))
        : latestDays;
      const schedule = getScheduleConflicts(scheduleRows, { workplaceId: id, date: day, from, to });
      if (schedule.length) {
        if (personal && applyTimetableWorkingDays({
          dates: [day], workplaceId: id, base: { from, to }, timeCorrection: creatingFromColumn ? 'new' : 'existing',
          workingDays: latestDays, conflictPresentation,
          onSave: () => {
            const saved = getDayTime(getDay(getDays(), id, day), getWorkplaces());
            onSave({ date: day, workplaceId: id, from: saved?.from, to: saved?.to });
          },
        })) return { ok: true };
        return { ok: false, message: 'Время пересекается с другим рабочим пространством.' };
      }

      if (latest) updateDayTime(latestDays, id, day, from, to);
      else {
        const created = createDay({ date: day, workplaceId: id, from, to });
        if (created) latestDays.push(created);
      }
      const saved = saveDays(latestDays);
      if (saved?.ok === false) return { ok: false, message: 'Не удалось сохранить рабочее время.' };
      onSave({ date: day, workplaceId: id, from, to });
      return { ok: true };
    },
  });
}

export function openTimetableDayColumnTime(options = {}) {
  return openTimetableDayTimeEditor({ ...options, conflictPresentation: 'x' });
}

export function openTimetableDayEditor({
  date,
  focusWorkplaceId = '',
  onSave = () => {},
  anchor = null,
  desktopClock = false,
} = {}) {
  const day = dateKey(date);
  if (!day) return null;

  const workplaces = getWorkplaces();
  const workingDays = getDays();
  const entries = dayEntries(day, workingDays, workplaces);
  const focusId = desktopClock ? '' : String(focusWorkplaceId || '');
  if (desktopClock && entries.length < 2) {
    if (!entries.length) return null;
    return openTimetableDayTimeEditor({ anchor, date: day, workplaceId: entries[0].workplaceId, onSave, existingOnly: true });
  }

  if (focusId && !entries.some((entry) => entry.workplaceId === focusId)) {
    const draft = suggestedEntry({ workplaceId: focusId, date: day, workingDays, workplaces });
    if (draft) entries.push(draft);
  }
  if (focusId) entries.sort((left, right) => Number(right.workplaceId === focusId) - Number(left.workplaceId === focusId));

  const rowMarkup = (entry, index) => `<div class="compact-form" data-aggregate-workplace="${escapeHtml(entry.workplaceId)}"><strong>${escapeHtml(entry.name)}</strong><div class="time-range-fields">${timePicker({ name: `aggregateFrom${index}`, label: 'Начало', value: entry.from })}${timePicker({ name: `aggregateTo${index}`, label: 'Окончание', value: entry.to })}</div><div class="form-error" data-aggregate-error="${index}" aria-live="polite"></div></div>`;
  const title = desktopClock ? 'Рабочее время' : formatModalDate(day);
  const rows = entries.map(rowMarkup).join('');
  const apply = button(desktopClock ? 'Сохранить' : 'Применить', { data: 'data-aggregate-day-apply' });
  const titleContent = `<div class="modal-title"><h2>${escapeHtml(title)}</h2>${desktopClock ? `<p>${escapeHtml(formatDateLabel(day))}</p>` : ''}</div>`;
  const actions = desktopClock
    ? `<div class="form-error" data-aggregate-save-error aria-live="polite"></div><div class="modal-actions">${apply}</div>`
    : `${button('+ Добавить рабочее пространство', { variant: 'secondary', data: 'data-aggregate-day-add' })}${apply}`;
  const content = `<div class="compact-form">${titleContent}<div data-aggregate-day-rows${desktopClock ? ' class="compact-form"' : ''}>${rows}</div>${actions}</div>`;
  const main = mountModal(document.body, modal(content, { title, variant: desktopClock ? 'x' : 'q' }));
  if (!main) return null;

  initTimePickers(main);
  const rowsRoot = main.querySelector('[data-aggregate-day-rows]');
  const addButton = main.querySelector('[data-aggregate-day-add]');
  const saveButton = main.querySelector('[data-aggregate-day-apply]');

  const availableWorkplaces = () => {
    const active = new Set(entries.map((entry) => String(entry.workplaceId || '')));
    return workplaces.filter((workplace) => {
      const key = String(workplace?.key || '');
      return key && !active.has(key);
    });
  };

  const syncAddButton = () => {
    if (addButton) addButton.hidden = availableWorkplaces().length === 0;
  };

  const readValues = () => entries.map((entry, index) => ({
    ...entry,
    from: main.querySelector(`[name="aggregateFrom${index}"]`)?.value || entry.from,
    to: main.querySelector(`[name="aggregateTo${index}"]`)?.value || entry.to,
  }));

  const validate = () => {
    const values = readValues();
    const errors = values.map(() => []);

    values.forEach((value, index) => {
      if (!isValidRange(value.from, value.to)) errors[index].push('Проверьте рабочее время.');
    });

    getDayDraftScheduleConflicts(values).forEach((conflict) => {
      const overlap = `${conflict.from}–${conflict.to}`;
      errors[conflict.leftIndex].push(`Пересечение с ${values[conflict.rightIndex].name}: ${overlap}`);
      errors[conflict.rightIndex].push(`Пересечение с ${values[conflict.leftIndex].name}: ${overlap}`);
    });

    values.forEach((value, index) => {
      if (!isValidRange(value.from, value.to)) return;
      const conflicts = getWorkingTimeUsageConflicts({
        date: day,
        workplaceId: value.workplaceId,
        from: value.from,
        to: value.to,
      });
      conflicts.forEach((conflict) => {
        if (!conflict?.from || !conflict?.to) return;
        errors[index].push(`${usageLabel(conflict)} ${conflict.from}–${conflict.to} выходит за рабочее время`);
      });
    });

    errors.forEach((messages, index) => {
      const error = main.querySelector(`[data-aggregate-error="${index}"]`);
      if (error) error.innerHTML = messages.map((message) => `<div>${escapeHtml(message)}</div>`).join('');
    });

    const hasErrors = errors.some((messages) => messages.length > 0);
    if (saveButton) saveButton.disabled = hasErrors || values.length === 0;
    return { ok: !hasErrors && values.length > 0, values };
  };

  const appendWorkplace = (workplaceId) => {
    if (entries.some((entry) => entry.workplaceId === String(workplaceId || ''))) return;
    const entry = suggestedEntry({ workplaceId, date: day, workingDays, workplaces });
    if (!entry) return;
    entries.push(entry);
    const shell = document.createElement('div');
    shell.innerHTML = rowMarkup(entry, entries.length - 1);
    const row = shell.firstElementChild;
    if (row && rowsRoot) {
      rowsRoot.append(row);
      initTimePickers(row);
    }
    syncAddButton();
    validate();
  };

  addButton?.addEventListener('click', () => {
    const available = availableWorkplaces();
    if (!available.length) return;
    openDayWorkplaceControl({
      active: [],
      available,
      catalogTitle: 'Добавить рабочее пространство',
      onAdd: appendWorkplace,
    });
  });

  main.addEventListener('change', (event) => {
    if (event.target?.matches?.('[data-time-value]')) validate();
  });

  syncAddButton();
  validate();

  saveButton?.addEventListener('click', () => {
    const result = validate();
    if (!result.ok) return;

    const latestDays = desktopClock ? getDays() : workingDays;
    const saveError = main.querySelector('[data-aggregate-save-error]');
    if (desktopClock) {
      const current = new Map(dayEntries(day, latestDays, getWorkplaces()).map(entry => [entry.workplaceId, entry]));
      const stale = current.size !== entries.length || entries.some(entry => {
        const latest = current.get(entry.workplaceId);
        return latest?.from !== entry.from || latest?.to !== entry.to;
      });
      if (stale) {
        saveError.textContent = 'График изменился. Откройте рабочее время заново.';
        return;
      }
    }

    result.values.forEach((value) => {
      const existing = getDay(latestDays, value.workplaceId, day);
      if (existing) updateDayTime(latestDays, value.workplaceId, day, value.from, value.to);
      else {
        const nextDay = createDay({ date: day, workplaceId: value.workplaceId, from: value.from, to: value.to });
        if (nextDay) latestDays.push(nextDay);
      }
    });

    const saved = saveDays(latestDays);
    if (desktopClock && !saved?.ok) {
      saveError.textContent = 'Не удалось сохранить рабочее время.';
      return;
    }
    if (desktopClock) main.v2Close?.();
    else main.remove();
    onSave({ date: day, values: result.values });
  });

  return main;
}

// One Timetable-owned day creation path for both Timetable and Journal.
export function applyTimetableWorkingDays({
  dates = [],
  workplaceId = '',
  base = null,
  timeCorrection = null,
  conflictPresentation = 'q',
  workingDays = getDays(),
  workplaces = getWorkplaces(),
  onSave = () => {},
} = {}) {
  const selectedWorkplaceId = String(workplaceId || '');
  if (!selectedWorkplaceId || !Array.isArray(dates) || !dates.length) return false;
  const conflictX = conflictPresentation === 'x';
  const conflictDayRows = date => conflictX
    ? dayEntries(date, workingDays, getWorkplaces()).map(entry => ({ ...entry, date }))
    : workingDays;
  const originalDayRows = conflictX ? new Map(dates.map(date => [date, conflictDayRows(date)])) : null;
  const staleConflictDay = date => {
    if (!originalDayRows) return false;
    const original = originalDayRows.get(date) || [];
    const current = new Map(conflictDayRows(date).map(entry => [entry.workplaceId, entry]));
    return current.size !== original.length || original.some(entry => {
      const currentEntry = current.get(entry.workplaceId);
      return currentEntry?.from !== entry.from || currentEntry?.to !== entry.to;
    });
  };

  function conflictWorkplaceLabel(day) {
    return workplaces.find((item) => String(item?.key || '') === String(day?.workplaceId || ''))?.name || 'Другое место работы';
  }

  function buildConflictEntry(date, base, workplaceId = selectedWorkplaceId) {
    const rows = conflictDayRows(date);
    const conflicts = getScheduleConflicts(rows, { workplaceId, date, from: base.from, to: base.to });
    if (!conflicts.length) return null;
    const suggested = findSuggestedInterval(rows, { workplaceId, date, baseFrom: base.from, baseTo: base.to });
    return { date, conflicts, suggested };
  }

  function conflictParticipant(day, { target = false, from = '', to = '' } = {}) {
    const workplaceId = String(day?.workplaceId || selectedWorkplaceId || '');
    return {
      workplaceId,
      name: target ? (workplaces.find((item) => String(item?.key || '') === workplaceId)?.name || 'Рабочее пространство') : conflictWorkplaceLabel(day),
      from: String(from || day?.from || ''),
      to: String(to || day?.to || ''),
      target,
    };
  }

  function conflictParticipants(entry, base, workplaceId = selectedWorkplaceId) {
    const target = conflictParticipant({ workplaceId }, {
      target: true,
      from: (!timeCorrection && entry.suggested?.from) || base.from,
      to: (!timeCorrection && entry.suggested?.to) || base.to,
    });
    const seen = new Set([target.workplaceId]);
    const existing = [];
    entry.conflicts.forEach((day) => {
      const workplaceId = String(day?.workplaceId || '');
      if (!workplaceId || seen.has(workplaceId)) return;
      seen.add(workplaceId);
      existing.push(conflictParticipant(day));
    });
    return [target, ...existing];
  }

  function draftDaysForConflict(date, participants) {
    const ids = new Set(participants.map((item) => String(item?.workplaceId || '')));
    const untouched = conflictDayRows(date).filter((day) => String(day?.date || '').slice(0, 10) !== String(date || '').slice(0, 10)
      || !ids.has(String(day?.workplaceId || '')));
    const drafts = participants.map((item) => ({ date, workplaceId: item.workplaceId, from: item.from, to: item.to }));
    return [...untouched, ...drafts];
  }

  function draftScheduleConflicts(date, participants) {
    const draftDays = draftDaysForConflict(date, participants);
    const found = [];
    const seen = new Set();
    participants.forEach((participant) => {
      getScheduleConflicts(draftDays, {
        workplaceId: participant.workplaceId,
        date,
        from: participant.from,
        to: participant.to,
      }).forEach((other) => {
        const pair = [String(participant.workplaceId || ''), String(other?.workplaceId || '')].sort().join('::');
        if (!other?.workplaceId || seen.has(pair)) return;
        seen.add(pair);
        found.push({ participant, other });
      });
    });
    return found;
  }

  function expandConflictParticipants(participants, conflicts) {
    const next = participants.map((item) => ({ ...item }));
    const seen = new Set(next.map((item) => String(item?.workplaceId || '')));
    conflicts.forEach(({ other }) => {
      const workplaceId = String(other?.workplaceId || '');
      if (!workplaceId || seen.has(workplaceId)) return;
      seen.add(workplaceId);
      next.push(conflictParticipant(other));
    });
    return next;
  }

  function usageConflictMessages(date, participants) {
    const messages = [];
    participants.forEach((participant) => {
      if (!isValidRange(participant.from, participant.to)) return;
      getWorkingTimeUsageConflicts({
        date,
        workplaceId: participant.workplaceId,
        from: participant.from,
        to: participant.to,
      }).forEach((conflict) => {
        if (!conflict?.from || !conflict?.to) return;
        messages.push(`${participant.name}: ${usageLabel(conflict)} ${conflict.from}–${conflict.to} выходит за рабочее время.`);
      });
    });
    return messages;
  }

  function openWorkingDaysConflictModal(entries, base, workplaceId = selectedWorkplaceId) {
    let activeEntries = entries.map((entry) => ({
      date: entry.date,
      participants: conflictParticipants(entry, base, workplaceId),
      error: '',
    }));

    const rowMarkup = (entry, entryIndex) => {
      const participants = entry.participants.map((participant, participantIndex) => {
        const role = participant.target ? (timeCorrection === 'existing' ? 'Изменяем' : 'Добавляем') : 'Уже в графике';
        const timeFields = twoColumnLayout(
          timePicker({ name: `timetableConflictFrom${entryIndex}_${participantIndex}`, label: 'Начало', value: participant.from, minuteStep: conflictX ? 1 : 15 }),
          timePicker({ name: `timetableConflictTo${entryIndex}_${participantIndex}`, label: 'Окончание', value: participant.to, minuteStep: conflictX ? 1 : 15 }),
          { ariaLabel: `Интервал ${participant.name}` },
        );
        return `<div class="compact-form" data-timetable-conflict-participant="${participantIndex}"><div><strong>${escapeHtml(participant.name)}</strong> <small>· ${escapeHtml(role)}</small></div>${timeFields}</div>`;
      }).join('');
      return `<div class="compact-form" data-timetable-conflict-row="${entryIndex}"><time datetime="${escapeHtml(entry.date)}" data-timetable-conflict-date><strong>${escapeHtml(formatDateLabel(entry.date))}</strong></time>${participants}<div class="form-error" aria-live="polite" data-timetable-conflict-error="${entryIndex}">${escapeHtml(entry.error || '')}</div></div>`;
    };

    const saveMarkup = button('Сохранить', { data: 'data-timetable-conflicts-save' });
    const form = '<div class="compact-form"><p>Задайте время так, чтобы рабочие интервалы не пересекались.</p><div class="compact-form" data-timetable-conflict-rows></div></div>';
    const content = conflictX
      ? '<div class="modal-title"><h2>Конфликт времени</h2></div>' + form
        + actionBlock(button('Отмена', { variant: 'secondary', data: 'data-timetable-conflicts-cancel' }) + saveMarkup)
      : form + saveMarkup;
    const m = mountModal(document.body, modal(content, {
      title: 'Конфликт времени', variant: conflictX ? 'x' : 'q', surface: 'app',
    }));
    if (!m) return null;
    const saveButton = m.querySelector('[data-timetable-conflicts-save]');
    if (conflictX) m.querySelector('[data-timetable-conflicts-cancel]')?.addEventListener('click', () => m.v2Close?.());
    else moveDesktopQTool(saveButton, { compactHeader: true, titleBelow: true });
    const rowsRoot = m.querySelector('[data-timetable-conflict-rows]');
    const desktop = isV2DesktopWorkspace(m.closest('[data-v2-app]'));
    const actionRow = desktop && !conflictX ? saveButton?.closest('.desktop-q-toolbar') : null;
    const dateSlot = actionRow ? m.ownerDocument.createElement('div') : null;
    if (dateSlot) {
      dateSlot.dataset.desktopQSecondaryTools = '';
      dateSlot.dataset.timetableConflictHeaderDate = '';
    }

    const renderRows = () => {
      if (!rowsRoot) return;
      rowsRoot.innerHTML = activeEntries.map(rowMarkup).join('');
      if (dateSlot) {
        const date=activeEntries.length===1 ? rowsRoot.querySelector('[data-timetable-conflict-date]') : null;
        if (date) {
          dateSlot.replaceChildren(date);
          if (!dateSlot.isConnected) actionRow.after(dateSlot);
        } else dateSlot.remove();
      }
      initTimePickers(rowsRoot);
    };

    const readParticipants = (entry, entryIndex) => entry.participants.map((participant, participantIndex) => ({
      ...participant,
      from: m.querySelector(`[name="timetableConflictFrom${entryIndex}_${participantIndex}"]`)?.value || participant.from,
      to: m.querySelector(`[name="timetableConflictTo${entryIndex}_${participantIndex}"]`)?.value || participant.to,
    }));

    renderRows();
    saveButton?.addEventListener('click', () => {
      const remaining = [];
      const approved = [];
      if (timeCorrection) workingDays = getDays();

      activeEntries.forEach((entry, entryIndex) => {
        const participants = readParticipants(entry, entryIndex);
        if (timeCorrection) {
          const stale = participants.some((participant) => {
            const expected = !participant.target || timeCorrection === 'existing';
            return Boolean(getDay(workingDays, participant.workplaceId, entry.date)) !== expected;
          });
          if (stale || staleConflictDay(entry.date)) {
            remaining.push({ ...entry, participants, error: 'График изменился. Закройте окно и выберите даты заново.' });
            return;
          }
        }
        if (participants.some((participant) => !isValidRange(participant.from, participant.to))) {
          remaining.push({ ...entry, participants, error: 'Окончание должно быть позже начала.' });
          return;
        }

        const usageErrors = usageConflictMessages(entry.date, participants);
        if (usageErrors.length) {
          remaining.push({ ...entry, participants, error: usageErrors.join(' ') });
          return;
        }

        const scheduleConflicts = draftScheduleConflicts(entry.date, participants);
        if (scheduleConflicts.length) {
          remaining.push({
            ...entry,
            participants: expandConflictParticipants(participants, scheduleConflicts),
            error: 'Время всё ещё пересекается. Скорректируйте рабочие места этой даты.',
          });
          return;
        }

        approved.push({ ...entry, participants, error: '' });
      });

      if (timeCorrection && remaining.length) {
        const byDate = new Map([...approved, ...remaining].map((entry) => [entry.date, entry]));
        activeEntries = activeEntries.map((entry) => byDate.get(entry.date));
        renderRows();
        return;
      }

      approved.forEach((entry) => {
        entry.participants.forEach((participant) => {
          const existing = getDay(workingDays, participant.workplaceId, entry.date);
          if (existing) updateDayTime(workingDays, participant.workplaceId, entry.date, participant.from, participant.to);
          else {
            const day = createDay({ date: entry.date, workplaceId: participant.workplaceId, from: participant.from, to: participant.to });
            if (day) workingDays.push(day);
          }
        });
      });

      if (approved.length) {
        const saved = saveDays(workingDays);
        if (conflictX && !saved?.ok) {
          activeEntries = approved.map(entry => ({ ...entry, error: 'Не удалось сохранить рабочее время.' }));
          renderRows();
          return;
        }
        onSave();
      }

      if (!remaining.length) {
        m.v2Close?.();
        return;
      }

      activeEntries = remaining;
      renderRows();
    });
    return m;
  }

  function applyWorkingDays(dates, base, workplaceId = selectedWorkplaceId) {
    const candidates = dates.filter((date) => !getDay(workingDays, workplaceId, date));
    const conflictEntries = candidates.map((date) => buildConflictEntry(date, base, workplaceId)).filter(Boolean);
    const conflictDates = new Set(conflictEntries.map((entry) => entry.date));
    const freeDates = candidates.filter((date) => !conflictDates.has(date));
    for (const date of freeDates) {
      const day = createDay({ date, workplaceId, from: base.from, to: base.to });
      if (day) workingDays.push(day);
    }
    if (freeDates.length) {
      saveDays(workingDays);
      onSave();
    }
    if (conflictEntries.length) {
      openWorkingDaysConflictModal(conflictEntries, base, workplaceId);
      return;
    }
  }

  function openWorkingTimePicker(dates, workplaceId = selectedWorkplaceId) {
    const content = `<div class="modal-title"><h2>Рабочее время</h2><p>У этого рабочего места время не задано. Выберите интервал для отмеченных дат. Постоянное расписание рабочего места не изменится.</p></div><div class="compact-form">${timePicker({ name: 'timetableWorkingFrom', label: 'Начало', value: '00:00' })}${timePicker({ name: 'timetableWorkingTo', label: 'Окончание', value: '00:00' })}<div class="form-error" data-timetable-working-time-error></div>${button('Применить', { data: 'data-timetable-working-time-save' })}</div>`;
    const m = mountModal(document.body, modal(content, { title: 'Рабочее время', variant: 'x' }));
    if (!m) return;
    initTimePickers(m);
    m.querySelector('[data-timetable-working-time-save]')?.addEventListener('click', () => {
      const from = m.querySelector('[name="timetableWorkingFrom"]')?.value || '';
      const to = m.querySelector('[name="timetableWorkingTo"]')?.value || '';
      const error = m.querySelector('[data-timetable-working-time-error]');
      if (!isValidRange(from, to)) {
        if (error) error.textContent = 'Окончание должно быть позже начала.';
        return;
      }
      if (error) error.textContent = '';
      m.remove();
      applyWorkingDays(dates, { from, to }, workplaceId);
    });
  }

  const schedule = base || resolveWorkplaceTime(workplaces, selectedWorkplaceId);
  if (timeCorrection && schedule) {
    const entries = dates.map((date) => buildConflictEntry(date, schedule) || { date, conflicts: [] });
    const opened = openWorkingDaysConflictModal(entries, schedule);
    return conflictX ? Boolean(opened) : true;
  }
  if (!schedule) openWorkingTimePicker(dates, selectedWorkplaceId);
  else applyWorkingDays(dates, schedule, selectedWorkplaceId);
  return true;
}

/** Timetable-owned bulk day-off action. Blocked dates remain unchanged. */
export function applyTimetableDaysOff({
  dates = [],
  workplaceId = '',
  workingDays = getDays(),
  onSave = () => {},
} = {}) {
  const id = String(workplaceId || '');
  if (!id) return { changed: false, applied: [], blocked: [] };
  const candidates = [...new Set((Array.isArray(dates) ? dates : []).map(dateKey))].filter(Boolean);
  const blocked = [];
  const removed = [];
  for (const date of candidates) {
    if (!getDay(workingDays, id, date)) continue;
    const conflicts = getDayRemovalConflicts(id, date);
    if (conflicts.length) {
      blocked.push({ date, conflicts });
      continue;
    }
    if (removeDay(workingDays, id, date)) removed.push(date);
  }
  if (!removed.length) return { changed: false, applied: [], blocked };

  // Day remains the final authority: if the save guard restored a newly
  // occupied date, report it as blocked rather than falsely calling it saved.
  const saved = saveDays(workingDays);
  for (const entry of saved?.blocked || []) {
    const date = dateKey(entry?.day?.date);
    if (String(entry?.day?.workplaceId || '') !== id || !removed.includes(date)) continue;
    if (!blocked.some((item) => item.date === date)) {
      blocked.push({ date, conflicts: entry.conflicts || [] });
    }
  }
  const persisted = getDays();
  const applied = removed.filter((date) => !getDay(persisted, id, date));
  if (applied.length) onSave();
  return { changed: applied.length > 0, applied, blocked };
}

/** Timetable-owned time correction: validate all selected days before writing. */
export function applyTimetableTimeCorrection({
  dates = [],
  workplaceId = '',
  from = '',
  to = '',
  workingDays = getDays(),
  onSave = () => {},
  createMissing = false,
} = {}) {
  const id = String(workplaceId || '');
  const selected = [...new Set((Array.isArray(dates) ? dates : []).map(dateKey))]
    .filter((date) => id && date && (createMissing || getDay(workingDays, id, date)));
  if (!selected.length) return { ok: false, message: 'Нет выбранных дат.' };
  if (!isValidRange(from, to)) return { ok: false, message: 'Окончание должно быть позже начала.' };

  for (const date of selected) {
    const usage = getWorkingTimeUsageConflicts({ date, workplaceId: id, from, to })
      .filter((item) => item?.from && item?.to);
    if (usage.length) {
      return {
        ok: false,
        message: `${formatModalDate(date)}: ${usage.map((item) => `${usageLabel(item)} ${item.from}–${item.to}`).join(', ')} выходит за рабочее время.`,
      };
    }
    if (getScheduleConflicts(workingDays, { workplaceId: id, date, from, to }).length) {
      return { ok: false, reason: 'schedule-conflict', message: `${formatModalDate(date)}: время пересекается с другим рабочим пространством.` };
    }
  }
  selected.forEach((date) => {
    if (getDay(workingDays, id, date)) updateDayTime(workingDays, id, date, from, to);
    else if (createMissing) {
      const day = createDay({ date, workplaceId: id, from, to });
      if (day) workingDays.push(day);
    }
  });
  const result = saveDays(workingDays);
  if (!result?.ok) return { ok: false, message: 'Не удалось сохранить рабочее время.' };
  onSave();
  return { ok: true };
}
