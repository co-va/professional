import { fullDateLabel as formatDateLabel } from '../ui/utils/date-time.js';
import { actionBlock, button, initCalendar, initMultiSelect, modal, mountModal, openDayWorkplaceControl, openDayWorkplaceTime, escapeHtml, ALL_WORKPLACES_ID } from '../ui/ui.js';
import { getWorkplaces, resolveWorkplaceTime, getWorkingDayIndicators, getWorkingDayTotalMinutes } from '../core/workplace-time.js';
import { getDays, getDay, getDayTime } from '../core/day/index.js';
import { isValidRange } from '../core/time/index.js';
import { getRecordsInRange } from '../core/record/index.js';
import { getEvents } from '../core/event/index.js';
import { shiftTimeDateKey, timeToMinutes } from '../core/time/index.js';
import { applyTimetableWorkingDays, applyTimetableDaysOff, applyTimetableTimeCorrection } from '../timetable/day-editor.js';

function datesForWorkplace(days, workplaceId) { return days.filter((item) => item?.workplaceId === workplaceId).map((item) => item.date).filter(Boolean); }
function datesForAllWorkplaces(days) { return [...new Set(days.map((item) => item?.date).filter(Boolean))]; }
function workingDayForDate(days, workplaceId, date) { return getDay(days, workplaceId, date); }
function formatDuration(totalMinutes) {
  const total = Math.max(0, Number(totalMinutes) || 0);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!minutes) return `${hours} ч`;
  if (!hours) return `${minutes} м`;
  return `${hours} ч ${minutes} м`;
}
export function renderJournalGraphMode({
  root,
  calendarRoot,
  actionsRoot,
  compactAction = false,
  requireWorkplace = false,
  month,
  workplaceId = ALL_WORKPLACES_ID,
  onMonthChange = () => {},
  onDateFocus = () => {},
  onWorkplaceChange = () => {},
  onControls = () => {},
} = {}) {
  const workplaces = getWorkplaces();
  const workingDays = getDays();
  calendarRoot.dataset.journalGraphCalendar = '';
  let selectedWorkplaceId = workplaceId || ALL_WORKPLACES_ID;
  const initialMonth = new Date(month.getFullYear(), month.getMonth(), 1);
  const applyControl = button('Применить', {
    data: 'data-timetable-apply',
    aria: 'Применить',
    className: compactAction ? 'ui-button--content-width' : '',
    disabled: true,
  });
  actionsRoot.innerHTML = compactAction ? applyControl : actionBlock(applyControl);
  const applyButton = actionsRoot.querySelector('[data-timetable-apply]');
  const applyActions = compactAction ? actionsRoot : applyButton.closest('.modal-actions');
  let calendar; let selection; let selectionMode = null;
  const timePlans = new Map();
  const timePlanKey = () => {
    const shown = calendar?.getDisplayedMonth?.() || initialMonth;
    return `${selectedWorkplaceId}:${shown.getFullYear()}-${shown.getMonth() + 1}`;
  };
  const selectedTimePlan = () => timePlans.get(timePlanKey()) || null;
  const isAllMode = () => selectedWorkplaceId === ALL_WORKPLACES_ID;
  const isWorkingDate = (date) => isAllMode()
    ? workingDays.some((day) => day?.date === date)
    : Boolean(getDay(workingDays, selectedWorkplaceId, date));
  const syncApplyButton = (dates) => {
    const allMode = isAllMode();
    if (!dates.length) {
      selectionMode = null;
      applyButton.disabled = true;
      applyButton.textContent = 'Применить';
      applyButton.classList.remove('ui-button--danger');
      applyButton.setAttribute('aria-label', 'Применить');
      if (applyActions) applyActions.hidden = true;
      return;
    }
    const selectedDate = new Date(`${dates[0]}T00:00:00`);
    if (allMode) {
      onDateFocus(selectedDate);
      selectionMode = 'add-workplace';
      applyButton.textContent = compactAction ? 'Рабочий' : 'Применить';
      applyButton.classList.remove('ui-button--danger');
      applyButton.setAttribute('aria-label', 'Применить');
    } else {
      onDateFocus(selectedDate);
      if (selectedTimePlan()) {
        const working = isWorkingDate(dates[0]);
        selectionMode = working ? 'set-time' : 'make-working-with-time';
        applyButton.textContent = working ? 'Сохранить' : 'Рабочий';
        applyButton.classList.remove('ui-button--danger');
        applyButton.setAttribute('aria-label', working ? 'Сохранить рабочее время' : 'Сделать рабочим с выбранным временем');
      } else {
        selectionMode = isWorkingDate(dates[0]) ? 'make-off' : 'make-working';
        const makeOff = selectionMode === 'make-off';
        applyButton.textContent = makeOff ? 'Выходной' : 'Рабочий';
        applyButton.classList.toggle('ui-button--danger', makeOff);
        applyButton.setAttribute('aria-label', makeOff ? 'Сделать выходным' : 'Сделать рабочим');
      }
    }
    applyButton.disabled = false;
    if (applyActions) applyActions.hidden = false;
  };
  const guard = (event) => {
    const calendarButton = event.target.closest('[data-calendar-date]');
    if (!calendarButton || !selection) return;
    const date = calendarButton.dataset.calendarDate || '';
    if (!date || selection.isSelected(date)) return;
    const [first] = selection.getSelectedDates();
    if (first && isWorkingDate(first) !== isWorkingDate(date)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  calendarRoot.addEventListener('click', guard, true);

  const bindSelection = () => {
    selection?.destroy();
    selection = initMultiSelect(calendarRoot, {
      onChange: (dates) => {
        if (!dates.length && (selectionMode === 'set-time' || selectionMode === 'make-working-with-time')) {
          timePlans.delete(timePlanKey());
        }
        syncApplyButton(dates);
      },
    });
    syncApplyButton([]);
  };

  const startSelectionSession = (month) => {
    const allMode = isAllMode();
    // Read each visible month once, from the Record and Event owners.
    // Recreate this cache on every canonical state refresh/workplace change.
    const occupancyByMonth = new Map();
    const occupancyForDate = (dateKey) => {
      const prefix = dateKey.slice(0, 7);
      if (!occupancyByMonth.has(prefix)) {
        const [year, number] = prefix.split('-').map(Number);
        const lastDay = new Date(year, number, 0).getDate();
        const occupied = new Map();
        const firstDate = `${prefix}-01`;
        const previousDate = shiftTimeDateKey(firstDate, -1);
        const flag = (date, kind) => {
          const current = occupied.get(date) || { record: false, event: false };
          current[kind] = true;
          occupied.set(date, current);
        };
        const flagUsage = (item, kind) => {
          const date = String(item?.date || '').slice(0, 10);
          if (date.startsWith(prefix)) flag(date, kind);
          const start = timeToMinutes(item?.from), end = timeToMinutes(item?.to);
          if (start != null && end != null && end < start) {
            const following = shiftTimeDateKey(date, 1);
            if (following.startsWith(prefix)) flag(following, kind);
          }
        };
        getRecordsInRange({
          from: previousDate,
          to: `${prefix}-${String(lastDay).padStart(2, '0')}`,
          workplaceId: allMode ? '' : selectedWorkplaceId,
        }).forEach((record) => {
          if (record?.status !== 'cancelled') flagUsage(record, 'record');
        });
        getEvents().forEach((event) => {
          const date = String(event?.date || '').slice(0, 10);
          if ((date.startsWith(prefix) || date === previousDate)
            && (allMode || String(event?.workplaceId || '') === String(selectedWorkplaceId))) {
            flagUsage(event, 'event');
          }
        });
        occupancyByMonth.set(prefix, occupied);
      }
      return occupancyByMonth.get(prefix)?.get(dateKey) || null;
    };
    calendar = initCalendar(calendarRoot, {
      month,
      isDateDisabled: () => requireWorkplace && allMode,
      workingDates: allMode ? (requireWorkplace ? [] : datesForAllWorkplaces(workingDays)) : datesForWorkplace(workingDays, selectedWorkplaceId),
      renderDateContent: ({ dateKey, isCurrentMonth, isWorking }) => {
        if (!isCurrentMonth || (requireWorkplace && allMode)) return '';
        const usage = occupancyForDate(dateKey);
        const stripes = !usage ? '' : `<span class="calendar__graph-occupancy" role="img" aria-label="${usage.record && usage.event ? 'Есть запись и событие' : usage.record ? 'Есть запись' : 'Есть событие'}">${usage.record ? '<span class="calendar__graph-occupancy-bar calendar__graph-occupancy-bar--record"></span>' : ''}${usage.event ? '<span class="calendar__graph-occupancy-bar calendar__graph-occupancy-bar--event"></span>' : ''}</span>`;
        if (!isWorking) return stripes;
        if (allMode) return `${stripes}<span>${escapeHtml(formatDuration(getWorkingDayTotalMinutes(workingDays, workplaces, dateKey)))}</span>`;
        const time = getDayTime(workingDayForDate(workingDays, selectedWorkplaceId, dateKey), workplaces);
        return time ? `${stripes}<span>${time.from}</span><span>${time.to}</span>` : stripes;
      },
      resolveDateIndicators: ({ dateKey, isCurrentMonth }) => isCurrentMonth && !(requireWorkplace && allMode)
        ? getWorkingDayIndicators(workingDays, workplaces, dateKey, { excludeWorkplaceId: allMode ? '' : selectedWorkplaceId })
        : [],
      onDateSelect: (date) => {
        if (!date) return;
        const nextDate = new Date(`${date}T00:00:00`);
        onDateFocus(nextDate);
      },
      onMonthChange: (nextMonth) => {
        bindSelection();
        onMonthChange(nextMonth);
        
      },
    });
    bindSelection();
  };

  const applySelectedWorkingDays = (dates, workplaceId = selectedWorkplaceId) => {
    applyTimetableWorkingDays({
      dates,
      workplaceId,
      workingDays,
      workplaces,
      onSave: () => {
        const month = calendar?.getDisplayedMonth() || initialMonth;
        startSelectionSession(month);
        
      },
    });
  };

  function openAggregateWorkplaceApply(dates) {
    openDayWorkplaceControl({
      active: [],
      available: workplaces.filter((item) => dates.some((date) => !getDay(workingDays, item.key, date))),
      catalogTitle: 'Рабочее пространство',
      onAdd: (id) => applySelectedWorkingDays(dates, id),
    });
  }

  // SModal is informational: bulk Day-off is applied to free dates only.
  // Blocked dates keep their WorkPlan. No confirmation button is needed.
  function showDayOffResult({ blocked = [], applied = [], error = false } = {}) {
    const protectedDates = (Array.isArray(blocked) ? blocked : [])
      .filter((entry) => Array.isArray(entry?.conflicts) && entry.conflicts.length)
      .sort((left, right) => String(left.date).localeCompare(String(right.date)));
    if (!protectedDates.length && applied.length) return;

    const countLabel = (count, singular, plural2, plural5) => {
      const last2 = count % 100;
      if (last2 >= 11 && last2 <= 14) return `${count} ${plural5}`;
      const last = count % 10;
      return `${count} ${last === 1 ? singular : last >= 2 && last <= 4 ? plural2 : plural5}`;
    };
    const title = error ? 'Не удалось применить выходной'
      : protectedDates.length
        ? applied.length ? 'Не все дни можно сделать выходными'
          : protectedDates.length === 1 ? 'День нельзя сделать выходным'
            : 'Выбранные дни нельзя сделать выходными'
        : 'Дни не изменены';
    const summary = error
      ? 'Данные графика не изменены. Проверьте актуальность выбранных дат.'
      : applied.length
        ? `Свободные даты переведены в выходные (${countLabel(applied.length, 'день', 'дня', 'дней')}). Занятые даты остались рабочими.`
        : protectedDates.length
          ? 'Занятые дни остались рабочими. Ничего не удалено.'
          : 'Для выбранных дат нет рабочих дней, которые можно сделать выходными.';
    const rows = protectedDates.map(({ date, conflicts }) => {
      const records = new Set(conflicts
        .filter((usage) => usage?.type === 'record')
        .map((usage, i) => String(usage?.sourceId || usage?.id || `record-${i}`)));
      const events = new Set(conflicts
        .filter((usage) => usage?.type === 'event')
        .map((usage, i) => String(usage?.sourceId || usage?.id || `event-${i}`)));
      const details = [
        records.size ? countLabel(records.size, 'запись', 'записи', 'записей') : '',
        events.size ? countLabel(events.size, 'событие', 'события', 'событий') : '',
      ].filter(Boolean).join(' · ') || 'Есть занятое время';
      return `<div><span>${escapeHtml(formatDateLabel(date))}</span><strong>${escapeHtml(details)}</strong></div>`;
    }).join('');
    const content = `<div class="modal-title"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(summary)}</p></div>${rows ? `<div class="entity-details">${rows}</div>` : ''}`;
    return mountModal(document.body, modal(content, { title, variant: 's', surface: 'app' }));
  }

  function openGraphTimePlan(anchor = null) {
    if (isAllMode() || (anchor && !anchor.isConnected)) return;
    const month = calendar?.getDisplayedMonth?.() || initialMonth;
    const current = selectedTimePlan();
    const firstWorkingDay = workingDays.find((day) =>
      String(day?.workplaceId || '') === String(selectedWorkplaceId)
      && String(day?.date || '').startsWith(`${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-`));
    const [selectedDate] = selection?.getSelectedDates() || [];
    const selectedDay = selectedDate ? getDay(workingDays, selectedWorkplaceId, selectedDate) : null;
    const base = current || (selectedDay && getDayTime(selectedDay, workplaces))
      || resolveWorkplaceTime(workplaces, selectedWorkplaceId)
      || getDayTime(firstWorkingDay, workplaces) || { from: '09:00', to: '18:00' };

    return openDayWorkplaceTime({
      anchor,
      title: 'Рабочее время',
      from: base.from,
      to: base.to,
      minuteStep: 1,
      saveLabel: 'Готово',
      onSave: ({ from, to }) => {
        if (!isValidRange(from, to)) return { ok: false, message: 'Окончание должно быть позже начала.' };
        timePlans.set(timePlanKey(), { from, to });
        syncApplyButton(selection?.getSelectedDates?.() || []);
        return { ok: true };
      },
    });
  }

  function showTimePlanError(message) {
    const content = `<div class="modal-title"><h2>Время не изменено</h2><p>${escapeHtml(message || 'Проверьте выбранные даты.')}</p></div>${button('Понятно', { data: 'data-graph-plan-error-close' })}`;
    const m = mountModal(document.body, modal(content, { title: 'Рабочее время', variant: 'x' }));
    m?.querySelector('[data-graph-plan-error-close]')?.addEventListener('click', () => m.v2Close?.());
  }
  function selectGraphWorkplace(nextId) {
    const id = String(nextId || '');
    if (id !== ALL_WORKPLACES_ID && !workplaces.some((item) => String(item?.key || '') === id)) return;
    selectedWorkplaceId = id;
    onWorkplaceChange(id);
    startSelectionSession(calendar?.getDisplayedMonth() || initialMonth);
  }

  if (workplaces.length) startSelectionSession(initialMonth); else calendar = initCalendar(calendarRoot, { month: initialMonth, workingDates: [], isDateDisabled: () => requireWorkplace });
  onControls({
    selectWorkplace: selectGraphWorkplace,
    openTime: openGraphTimePlan,
    canEditTime: () => !isAllMode(),
  });

  applyButton.addEventListener('click', () => {
    const dates = selection?.getSelectedDates?.() || [];
    if (!dates.length || !selectionMode) return;
    if (isAllMode()) {
      openAggregateWorkplaceApply(dates);
      return;
    }
    if (selectionMode === 'set-time' || selectionMode === 'make-working-with-time') {
      const plan = selectedTimePlan();
      if (!plan) return;
      const currentDays = getDays();
      const correcting = selectionMode === 'set-time';
      if (dates.some((date) => Boolean(getDay(currentDays, selectedWorkplaceId, date)) !== correcting)) {
        showTimePlanError('График изменился. Выберите даты заново.');
        workingDays.splice(0, workingDays.length, ...currentDays);
        startSelectionSession(calendar?.getDisplayedMonth() || initialMonth);
        return;
      }
      const finish = () => {
        timePlans.delete(timePlanKey());
        workingDays.splice(0, workingDays.length, ...getDays());
        startSelectionSession(calendar?.getDisplayedMonth() || initialMonth);
      };
      const result = applyTimetableTimeCorrection({
        dates, workplaceId: selectedWorkplaceId, from: plan.from, to: plan.to,
        workingDays: currentDays, createMissing: !correcting,
      });
      if (result.reason === 'schedule-conflict') {
        applyTimetableWorkingDays({
          dates, workplaceId: selectedWorkplaceId, base: plan,
          workingDays: currentDays, workplaces,
          timeCorrection: correcting ? 'existing' : 'new',
          onSave: finish,
        });
        return;
      }
      if (!result.ok) {
        showTimePlanError(result.message);
        return;
      }
      finish();
      return;
    }
    const makeWorking = selectionMode === 'make-working';
    if (makeWorking) {
      applySelectedWorkingDays(dates);
      return;
    }

    // Always apply against the current Day owner's state. The Graph snapshot
    // was taken when this view opened and can be stale after server updates.
    let result;
    try {
      result = applyTimetableDaysOff({
        dates,
        workplaceId: selectedWorkplaceId,
        workingDays: getDays(),
      });
    } catch (error) {
      console.error('Graph Day-off failed', error);
      showDayOffResult({ blocked: [], applied: [], error: true });
      return;
    }
    // Reflect the actual canonical rows, not the old Graph-local snapshot.
    const currentDays = getDays();
    workingDays.splice(0, workingDays.length, ...currentDays);
    if (result.changed) startSelectionSession(calendar.getDisplayedMonth());
    if (result.blocked.length || !result.changed) showDayOffResult(result);
  });

  let refreshQueued = false;
  const syncCanonicalState = () => {
    if (refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      if (!root.isConnected) return;
      const nextWorkplaces = getWorkplaces();
      const nextDays = getDays();
      workplaces.splice(0, workplaces.length, ...nextWorkplaces);
      workingDays.splice(0, workingDays.length, ...nextDays);
      if (!isAllMode() && !workplaces.some((item) => String(item?.key || '') === String(selectedWorkplaceId || ''))) {
        selectedWorkplaceId = ALL_WORKPLACES_ID;
        onWorkplaceChange(selectedWorkplaceId);
      }
      const month = calendar?.getDisplayedMonth?.() || initialMonth;
      if (workplaces.length) startSelectionSession(month);
      else calendar = initCalendar(calendarRoot, { month, workingDates: [], isDateDisabled: () => requireWorkplace });
      
    });
  };
  window.addEventListener('professional:time-usage-changed', syncCanonicalState);
  window.addEventListener('professional:workplaces-changed', syncCanonicalState);

  return () => {
    onControls(null);
    window.removeEventListener('professional:time-usage-changed', syncCanonicalState);
    window.removeEventListener('professional:workplaces-changed', syncCanonicalState);
    selection?.destroy?.();
  };
}
