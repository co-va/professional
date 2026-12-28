import { selectedProcedureChange } from './procedure-correction.js';
import { isoDateLabel as formatDate } from '../../ui/utils/date-time.js';
import {
  actionBlock,
  button,
  columnLayout,
  costListParts,
  durationText,
  durationPicker,
  initDurationPickers,
  emptyState,
  field,
  initCalendar,
  initMultiSelect,
  modal,
  mountModal,
  openNotice,
  openRecordCreationOwner,
  recordConfirmationMiniCard,
  recordCreationTimeRows,
  recordPersonList,
  recordProcedureList,
  recordWorkplaceCards,
  select,
  v2ListEntries,
  v2ListEntry,
} from '../../ui/ui.js';
import { correctRecordProcedure, createRecord, getRecord, recordScheduleChanged, refreshRecordsFromServer, updateRecord, updateRecordConfirmed } from '../record/index.js';
import { flushBusinessPersistence } from '../business-persistence.js';
import { getPeople, getPersonPriceCondition } from '../people/data.js';
import { listPersonDeposits } from '../loyalty/deposit/data.js';
import { openPersonCreate } from '../people/create.js';
import { personDisplay } from '../people/presentation.js';
import { bindPersonQuery, newPersonQuery, personQuery, queryPeople } from './person-query.js';
import { getProcedures } from '../service/procedures/data.js';
import { openProcedureEditor } from '../service/procedures/procedures.js';
import { assignProceduresToWorkplace } from '../service/procedures/assignment.js';
import { costDefinitionForWorkplace, procedureCostForWorkplace, proceduresForWorkplace, procedureDurationForWorkplace, procedureGroupBookingForWorkplace } from '../service/procedures/selection.js';
import {
  buildNaturalBookingTimeRows,
  checkTimeAvailability,
  getAvailabilityGrid,
  minutesToTime,
  timeToMinutes,
} from '../time/index.js';
import { getWorkplaces, getWorkplaceWorkingDates } from '../workplace-time.js';
import { getProfile } from '../profile/data.js';
import { workplaceCardAppearance, workplaceCardFields, workplaceCardPhoto } from '../profile/card-presentation.js';
import { getRecordPaymentState, resolveRecordSettlement } from '../finance/index.js';
import {
  deleteRecordProcedurePaymentAdjustment,
  getRecordProcedurePaymentAdjustment,
  saveRecordProcedurePaymentAdjustment,
} from '../payment/procedure-adjustment.js';

function dateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || '').slice(0, 10);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}


function formatMoney(value) {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ₽`;
}

function servicePriceText(procedure, workplaceId = '') {
  // Presentation only: reuse the existing price-field formatter; no tariff
  // calculation or independent price rules in the Record booking UI.
  const cost = costDefinitionForWorkplace(procedure, workplaceId);
  if (typeof cost === 'number' || typeof cost === 'string') return formatMoney(cost);
  return costListParts(cost).rightTop || '';
}

function inputNumber(value = 0) {
  const number = Number(value) || 0;
  return String(Math.round(number * 100) / 100);
}

function personSnapshot(person = {}) {
  return {
    key: String(person?.key || ''),
    id: String(person?.id || ''),
    name: String(person?.name || ''),
    surname: String(person?.surname || ''),
    phone: String(person?.phone || person?.phones?.[0] || ''),
  };
}

function groupCapacity(procedures = []) {
  if (!procedures.length) return 1;
  const capacities = procedures.map((entry) => {
    const source = entry.raw || entry.procedure || entry;
    if (source?.groupBooking?.enabled !== true) return 1;
    return Math.max(2, Math.min(999, Math.floor(Number(source.groupBooking.capacity) || 2)));
  });
  return capacities.every((value) => value >= 2) ? Math.min(...capacities) : 1;
}

function professionalProvider() {
  return {
    kind: 'professional',
    workplaces: () => getWorkplaces(),
    workplaceId: (item) => String(item?.id ?? item?.key ?? ''),
    workplaceName(id) {
      const item = getWorkplaces().find((entry) => String(entry?.id ?? entry?.key ?? '') === String(id || ''));
      return item?.name || item?.title || 'Рабочее пространство';
    },
    workplaceCards() {
      const profile = getProfile();
      return getWorkplaces().map((workplace) => ({
        ...workplace,
        appearance: workplaceCardAppearance(workplace),
        fields: workplaceCardFields(workplace, profile),
        image: workplaceCardPhoto(workplace),
        imagePosition: `${Number(workplace?.photoCropX ?? 50)}% ${Number(workplace?.photoCropY ?? 50)}%`,
      }));
    },
    procedures: (workplaceId) => proceduresForWorkplace(getProcedures(), workplaceId),
    procedureId: (item) => String(item?.id || ''),
    procedureName: (item) => String(item?.name || ''),
    procedureCost: (item, workplaceId) => procedureCostForWorkplace(item, workplaceId),
    procedurePriceText: (item, workplaceId) => servicePriceText(item, workplaceId),
    procedureDuration: (item, workplaceId) => procedureDurationForWorkplace(item, workplaceId),
    workingDates: (workplaceId) => getWorkplaceWorkingDates(workplaceId),
    timeRows({ workplaceId, date, procedures, state = {} }) {
      const duration = Math.max(5, state.correctionTarget ? state.originalDuration : totalDuration(procedures));
      return buildNaturalBookingTimeRows(getAvailabilityGrid({ date, workplaceId }), duration, {
        excludeId: state.recordId || '',
      });
    },
    async create(state, actionContext = null) {
      const primary = state.people[0] || state.person;
      const capacity = groupCapacity(state.procedures);
      return createRecord({
        source: 'journal',
        actionContext,
        date: state.date,
        workplaceId: state.workplaceId,
        from: state.from,
        to: state.to,
        person: personSnapshot(primary),
        group: capacity > 1 ? {
          capacity,
          participants: state.people.map(personSnapshot),
        } : null,
        procedures: state.procedures.map((entry) => ({
          id: entry.id,
          name: entry.name,
          cost: entry.cost,
          duration: entry.duration,
          groupBooking: entry.raw?.groupBooking ? { ...entry.raw.groupBooking } : undefined,
        })),
      });
    },
  };
}

function normalizeProvider(provider = {}) {
  return { ...professionalProvider(), ...provider };
}

function selectionEntry(provider, raw, workplaceId) {
  return {
    id: provider.procedureId(raw),
    name: provider.procedureName(raw),
    cost: provider.procedureCost(raw, workplaceId),
    priceText: provider.procedurePriceText?.(raw, workplaceId) || '',
    duration: provider.procedureDuration(raw, workplaceId),
    raw: { ...raw, groupBooking: procedureGroupBookingForWorkplace(raw, workplaceId) },
  };
}

function totalDuration(items = []) {
  return items.reduce((sum, item) => sum + Math.max(0, Number(item?.duration) || 0), 0);
}

function timeConflictMessage(result, from, to) {
  const interval = [from, to].filter(Boolean).join('–');
  if (result?.reason === 'occupied') {
    const conflict = Array.isArray(result.conflicts) ? result.conflicts[0] : null;
    const type = conflict?.type === 'event' ? 'событием' : 'записью';
    const period = [conflict?.from, conflict?.to].filter(Boolean).join('–');
    return period ? `Интервал ${interval} пересекается с ${type} ${period}.` : `Интервал ${interval} уже занят.`;
  }
  if (result?.reason === 'outside-working-time') return `Интервал ${interval} выходит за рабочее время.`;
  if (result?.reason === 'day-not-working') return 'На выбранную дату рабочий график не установлен.';
  return `Интервал ${interval} недоступен.`;
}

export async function openProcedureAdjustment(record, procedureId, { onSaved = () => {} } = {}) {
  const source = getRecord(record?.id) || record;
  if (!source?.id || source.status === 'cancelled') return null;
  const protectRemoval = source.completed || getRecordPaymentState(source).hasPayments;
  // Never open a price editor from an unverified deposit snapshot. The
  // program discount is automatically locked on its procedure lines.
  const personKey = String(source?.person?.key || source?.person?.id || '').trim();
  if (personKey && !protectRemoval) {
    try {
      await listPersonDeposits(personKey,source.date);
    } catch (error) {
      openNotice({ title: 'Условия скидки', message: String(error?.message || 'Не удалось проверить программу.') });
      return null;
    }
  }
  const procedure = (Array.isArray(source.procedures) ? source.procedures : [])
    .find((item) => String(item?.id || '') === String(procedureId || ''));
  const adjustment = getRecordProcedurePaymentAdjustment(source, procedureId);
  if (!procedure || !adjustment) return null;

  const priceFields = columnLayout([
    field({ label: 'Цена', name: 'recordProcedurePrice', type: 'number', value: inputNumber(adjustment.price), inputmode: 'decimal', min: 0, step: '0.01', data: 'data-record-procedure-price' }),
    field({ label: 'Скидка %', name: 'recordProcedureDiscountPercent', type: 'number', value: inputNumber(adjustment.discountPercent), inputmode: 'decimal', min: 0, max: 100, step: '0.01', disabled: adjustment.programDiscount, data: 'data-record-procedure-discount-percent' }),
    field({ label: 'Скидка ₽', name: 'recordProcedureDiscountMoney', type: 'number', value: inputNumber(adjustment.discountMoney), inputmode: 'decimal', min: 0, step: '0.01', disabled: adjustment.programDiscount, data: 'data-record-procedure-discount-money' }),
  ], { columns: 3, ariaLabel: 'Цена и скидка услуги' });
  const editor = mountModal(document.body, modal(
    `<div class="compact-form">
      ${durationPicker({ label: 'Длительность', name: 'recordProcedureDuration', value: procedure.duration || 0 })}
      ${priceFields}
      ${actionBlock([
        button('Сохранить', { data: 'data-record-procedure-adjustment-save' }),
        protectRemoval ? '' : button('Удалить услугу', { variant: 'critical', data: 'data-record-procedure-delete' }),
      ].join(''))}
    </div>`,
    { variant: 'x', surface: 'app', title: procedure.name || 'Услуга', className: 'modal--form-sheet' },
  ));
  if (!editor) return null;
  initDurationPickers(editor);

  const priceInput = editor.querySelector('[data-record-procedure-price]');
  const percentInput = editor.querySelector('[data-record-procedure-discount-percent]');
  const moneyInput = editor.querySelector('[data-record-procedure-discount-money]');
  let correctionMode = adjustment?.correctionMode;
  const numeric = (input) => Math.max(0, Number(String(input?.value || '0').replace(',', '.')) || 0);
  const syncDiscount = (origin = '') => {
    const price = numeric(priceInput);
    if (adjustment.programDiscount) {
      if (percentInput) percentInput.value = inputNumber(adjustment.programPercent);
      if (moneyInput) moneyInput.value = inputNumber(price * adjustment.programPercent / 100);
      return;
    }
    if (origin === 'percent') correctionMode = numeric(percentInput) > 0 ? 'percent' : 'none';
    if (origin === 'money') correctionMode = numeric(moneyInput) > 0 ? 'money' : 'none';
    if (correctionMode === 'percent') {
      if (moneyInput) moneyInput.value = inputNumber(Math.min(price, price * Math.min(100, numeric(percentInput)) / 100));
    } else if (correctionMode === 'money') {
      const money = Math.min(price, numeric(moneyInput));
      if (moneyInput) moneyInput.value = inputNumber(money);
      if (percentInput) percentInput.value = price > 0 ? inputNumber(Math.min(100, money / price * 100)) : '0';
    }
  };
  priceInput?.addEventListener('input', () => syncDiscount('price'));
  percentInput?.addEventListener('input', () => syncDiscount('percent'));
  moneyInput?.addEventListener('input', () => syncDiscount('money'));
  syncDiscount();

  editor.querySelector('[data-record-procedure-adjustment-save]')?.addEventListener('click', async (event) => {
    const submit = event.currentTarget;
    submit.disabled = true;
    try {
      await refreshRecordsFromServer();
    } catch (error) {
      openNotice({ title: 'Не удалось обновить запись', message: String(error?.message || 'Нет ответа от сервера.') });
      if (submit.isConnected) submit.disabled = false;
      return;
    }
    const latest = getRecord(source.id);
    if (!latest || latest.status === 'cancelled') {
      openNotice({ message: 'Запись больше недоступна.' });
      if (submit.isConnected) submit.disabled = false;
      return;
    }
    const duration = Math.round(numeric(editor.querySelector('[name="recordProcedureDuration"]')));
    if (!duration) {
      openNotice({ title: 'Время услуги', message: 'Укажите длительность услуги.' });
      if (submit.isConnected) submit.disabled = false;
      return;
    }
    const price = numeric(priceInput);
    const nextProcedures = (Array.isArray(latest.procedures) ? latest.procedures : []).map((item) =>
      String(item?.id || '') === String(procedureId || '') ? { ...item, duration, cost: price }
      : { ...item });
    const oldDuration = totalDuration(latest.procedures);
    const newDuration = totalDuration(nextProcedures);
    const start = timeToMinutes(latest.from);
    const nextTo = newDuration === oldDuration ? String(latest.to || '')
      : start == null ? '' : minutesToTime(start + newDuration);
    if (!nextTo || (nextTo !== latest.to && !checkTimeAvailability({
      date: latest.date,
      workplaceId: latest.workplaceId,
      from: latest.from,
      to: nextTo,
      excludeId: latest.id,
    }).ok)) {
      openNotice({ title: 'Время услуги', message: 'Новая длительность пересекается с занятым или недоступным временем.' });
      if (submit.isConnected) submit.disabled = false;
      return;
    }

    submit.disabled = true;
    try {
      if (!nextProcedures.some(item => String(item?.id || '') === String(procedureId || ''))) {
        throw new Error('Услуга уже удалена из записи.');
      }
      if (price !== adjustment.price || correctionMode !== adjustment.correctionMode ||
          (!adjustment.programDiscount && (numeric(percentInput) !== adjustment.discountPercent || numeric(moneyInput) !== adjustment.discountMoney))) {
        const savedSettlement = await saveRecordProcedurePaymentAdjustment(latest, procedureId, {
          price,
          correctionMode,
          discountPercent: numeric(percentInput),
          discountMoney: numeric(moneyInput),
        });
        if (!savedSettlement) throw new Error('Сервер не подтвердил стоимость услуги.');
      }
      const updated = await updateRecordConfirmed(latest.id, { procedures: nextProcedures, to: nextTo });
      if (!updated) throw new Error('Не удалось сохранить длительность услуги.');
      if (await onSaved(updated, { confirmed: true }) === false) {
        if (submit.isConnected) submit.disabled = false;
        return;
      }
      editor.v2Close?.();
    } catch (error) {
      openNotice({ title: 'Не удалось сохранить', message: String(error?.message || 'Не удалось скорректировать услугу.') });
      if (submit.isConnected) submit.disabled = false;
    }
  });

  editor.querySelector('[data-record-procedure-delete]')?.addEventListener('click', async (event) => {
    const submit = event.currentTarget;
    const latest = getRecord(source.id) || source;
    if (latest.completed || getRecordPaymentState(latest).hasPayments) {
      editor.v2Close?.();
      openNotice({ message: 'Оплата уже проведена. Используйте корректировку оплаты.' });
      return;
    }

    const nextProcedures = (Array.isArray(latest.procedures) ? latest.procedures : [])
      .filter((item) => String(item?.id || '') !== String(procedureId || ''))
      .map((item) => ({ ...item }));
    const start = timeToMinutes(latest.from);
    const minutes = totalDuration(nextProcedures);
    const calculatedTo = start == null ? '' : minutesToTime(start + minutes);
    const nextTo = minutes > 0 ? calculatedTo : String(latest.to || '');
    if (!nextTo || (nextTo !== latest.to && !checkTimeAvailability({
      date: latest.date,
      workplaceId: latest.workplaceId,
      from: latest.from,
      to: nextTo,
      excludeId: latest.id,
    }).ok)) {
      openNotice({ title: 'Удаление услуги', message: 'После удаления не удалось сохранить время записи.' });
      return;
    }

    submit.disabled = true;
    try {
      const savedSettlement = await deleteRecordProcedurePaymentAdjustment(latest, procedureId);
      if (!savedSettlement) throw new Error('Сервер не подтвердил удаление услуги из расчёта.');
      const updated = updateRecord(latest.id, { procedures: nextProcedures, to: nextTo });
      if (!updated) throw new Error('Не удалось удалить услугу из записи.');
      if (await onSaved(updated) === false) {
        if (submit.isConnected) submit.disabled = false;
        return;
      }
      editor.v2Close?.();
    } catch (error) {
      openNotice({ title: 'Не удалось удалить', message: String(error?.message || 'Не удалось удалить услугу.') });
      if (submit.isConnected) submit.disabled = false;
    }
  });

  return editor;
}

export function openRecords({
  context = 'professional',
  record = null,
  person = null,
  initialStep = '',
  correctionTarget = '',
  scheduleOnly = false,
  historicalProcedureCorrection = false,
  workplaceId = '',
  date = '',
  timeHint = '',
  journalTimeConfirmed = false,
  procedures = [],
  professionalActions = context !== 'online',
  actionContext = null,
  provider = {},
  creationOwner = null,
  onCreated = () => {},
  onSaved = null,
  onCancel = () => {},
  stepBack = false,
  onBackFromStart = null,
} = {}) {
  const source = normalizeProvider(provider);
  const existing = record?.id ? record : null;
  const initialPerson = existing?.person || person;
  const initialPeople = Array.isArray(existing?.group?.participants) && existing.group.participants.length
    ? existing.group.participants
    : initialPerson ? [initialPerson] : [];
  const initialProcedures = existing ? existing.procedures : procedures;
  const beforeStart = timeToMinutes(existing?.from);
  const beforeEnd = timeToMinutes(existing?.to);
  const originalSpan = beforeStart != null && beforeEnd != null ? (beforeEnd - beforeStart + 1440) % 1440 : 0;
  const targetedEdit = existing && context === 'professional' && source.kind === 'professional' &&
    ['date','time','workplace','person'].includes(correctionTarget);
  const state = {
    correctionTarget: targetedEdit ? correctionTarget : '',
    originalDuration: originalSpan || totalDuration(initialProcedures || []),
    recordId: String(existing?.id || ''),
    workplaceId: String(existing?.workplaceId ?? workplaceId ?? ''),
    date: existing?.date ? dateKey(existing.date) : date ? dateKey(date) : '',
    timeHint: String(timeHint || ''),
    from: String(existing?.from || ''),
    to: String(existing?.to || ''),
    procedures: Array.isArray(initialProcedures) ? initialProcedures.map((entry) => ({ ...entry })) : [],
    person: initialPerson ? { ...initialPerson } : null,
    people: initialPeople.map((item) => ({ ...item })),
    correcting: false,
  };

  const owner = creationOwner || openRecordCreationOwner({ onCancel });
  if (!owner) return null;
  const backEnabled = Boolean(stepBack || state.recordId);
  let currentRenderer = null;
  let correctionCommand = null;
  let procedureSelection = null;
  const stepHistory = [];
  let restoringHistory = false;

  const stateSnapshot = () => ({
    ...state,
    procedures: state.procedures.map((item) => ({ ...item })),
    person: state.person ? { ...state.person } : null,
    people: state.people.map((item) => ({ ...item })),
  });

  const restoreState = (snapshot = {}) => {
    Object.assign(state, {
      ...snapshot,
      procedures: (snapshot.procedures || []).map((item) => ({ ...item })),
      person: snapshot.person ? { ...snapshot.person } : null,
      people: (snapshot.people || []).map((item) => ({ ...item })),
    });
  };

  const enterStep = (step, renderer) => {
    procedureSelection?.destroy?.();
    procedureSelection = null;
    currentRenderer = renderer;
    if (!backEnabled) return;
    if (restoringHistory) {
      restoringHistory = false;
      return;
    }
    const current = stepHistory.at(-1);
    if (current?.step === step && current?.renderer === renderer) return;
    stepHistory.push({ step, renderer, snapshot: stateSnapshot() });
  };

  const renderFooter = (view, handlers = {}) => {
    for (const [selector, handler] of Object.entries(handlers)) {
      (view?.actionsRoot || view?.layer)?.querySelector(selector)?.addEventListener('click', handler);
    }
  };

  const nextAfterTime = () => {
    if (state.correctionTarget) return renderConfirmation();
    if (!state.procedures.length) return renderProcedures();
    if (!state.person && source.kind === 'professional') return renderPerson();
    return renderConfirmation();
  };

  const nextAfterDate = () => {
    state.from = '';
    state.to = '';
    renderTimes();
  };

  const nextAfterProcedures = () => {
    if (state.from) {
      const currentRecord = state.recordId ? getRecord(state.recordId) : null;
      const sameServiceDuration = currentRecord
        && state.from === currentRecord.from
        && totalDuration(currentRecord.procedures) === totalDuration(state.procedures);
      const start = timeToMinutes(state.from);
      const end = sameServiceDuration ? (state.to || currentRecord.to)
        : start == null ? '' : minutesToTime(start + totalDuration(state.procedures));
      const changedSchedule = !currentRecord || recordScheduleChanged(currentRecord, {
        date: state.date, workplaceId: state.workplaceId, from: state.from, to: end,
      });
      const availability = !end ? { ok: false, reason: 'invalid-time', conflicts: [] }
        : changedSchedule ? checkTimeAvailability({
          date: state.date, workplaceId: state.workplaceId,
          from: state.from, to: end, excludeId: state.recordId,
        }) : { ok: true };
      if (availability.ok) {
        state.to = end;
        if (!state.person && source.kind === 'professional') renderPerson();
        else renderConfirmation();
        return;
      }
      if (context === 'journal' && journalTimeConfirmed) {
        // Journal's first Q is the sole time-selection step.
        // Never discard its selected time or open a second time selector.
        state.to = '';
        renderProcedures();
        const host = owner.layer?.querySelector('[data-record-creation-body]');
        if (host) {
          const message = document.createElement('p');
          message.className = 'auth-error';
          message.setAttribute('role', 'alert');
          message.dataset.recordTimeConflict = '';
          message.textContent = timeConflictMessage(availability, state.from, end);
          host.prepend(message);
        }
        return;
      }
      state.from = '';
      state.to = '';
    }
    if (!state.date) renderDates();
    else renderTimes();
  };

  const renderWorkplaces = () => {
    enterStep('workplace', renderWorkplaces);
    const rawItems = source.workplaces();
    const compact = context === 'person';
    const items = compact ? rawItems : (source.workplaceCards ? source.workplaceCards() : rawItems);
    const body = items.length
      ? compact
        ? v2ListEntries(rawItems.map((item) => {
            const id = source.workplaceId(item);
            const title = String(item?.name || item?.title || source.workplaceName(id) || 'Рабочее пространство');
            const subtitle = String(item?.address || item?.city || '').trim();
            return v2ListEntry({
              title,
              subtitle,
              initial: title.slice(0, 1).toUpperCase() || '?',
              data: `data-records-workplace="${id}"`,
              aria: `Выбрать ${title}`,
            });
          }))
        : recordWorkplaceCards(items, { data: 'data-records-workplace' })
      : emptyState('Нет рабочих пространств', 'Рабочие пространства не настроены.');
    const view = owner.render({ step: 'workplace', body });
    view?.body?.querySelectorAll('[data-records-workplace]').forEach((node) => node.addEventListener('click', () => {
      state.workplaceId = String(node.dataset.recordsWorkplace || '');
      if (state.correctionTarget === 'workplace') {
        state.from = '';
        state.to = '';
        renderDates();
        return;
      }
      state.procedures = [];
      state.date = '';
      state.from = '';
      state.to = '';
      renderProcedures();
    }));
  };

  const openFromPrice = () => {
    const all = getProcedures();
    const available = all.filter((item) => !source.procedures(state.workplaceId).some((entry) => source.procedureId(entry) === String(item.id || '')));
    const selected = new Set();
    const layer = mountModal(document.body, modal(recordProcedureList(available.map((item) => ({
      id: String(item.id || ''),
      name: item.name || '',
      durationText: durationText(item.duration),
      costText: servicePriceText(item),
    })), { data: 'data-records-price', selected: [], empty: 'Услуг нет.' })
      + actionBlock(button('Добавить', { data: 'data-records-price-add' })), {
      title: 'Из прайса', variant: 'x', surface: 'app', className: 'modal--form-sheet',
    }));
    if (!layer) return;
    const listRoot = layer.querySelector('[data-records-price]')?.parentElement || layer;
    const controller = initMultiSelect(listRoot, {
      selectedValues: [],
      selector: '[data-records-price]',
      valueAttribute: 'recordsPrice',
      onChange: (values) => {
        selected.clear();
        values.forEach((value) => selected.add(String(value)));
      },
    });
    layer.querySelector('[data-records-price-add]')?.addEventListener('click', async (event) => {
      if (!selected.size) return;
      const applyButton = event.currentTarget;
      if (applyButton.disabled) return;
      applyButton.disabled = true;
      const workplace = source.workplaces().find((item) => source.workplaceId(item) === state.workplaceId);
      try {
        await assignProceduresToWorkplace({
          procedureIds: [...selected],
          workplaceId: state.workplaceId,
          workplaceName: workplace?.name || workplace?.title || '',
        });
        const chosen = new Map(state.procedures.map(entry => [String(entry.id || ''), entry]));
        for (const raw of source.procedures(state.workplaceId)) {
          const id = source.procedureId(raw);
          if (selected.has(id) && !chosen.has(id)) chosen.set(id, selectionEntry(source, raw, state.workplaceId));
        }
        state.procedures = [...chosen.values()];
        controller?.destroy?.();
        layer.v2Close?.();
        if (owner.isOpen?.()) renderProcedures();
      } catch (error) {
        openNotice({ title: 'Не удалось добавить', message: String(error?.message || 'Изменения не сохранены.') });
        applyButton.disabled = false;
      }
    });
  };

  const openAddProcedure = () => {
    const workplace = source.workplaces().find((item) => source.workplaceId(item) === state.workplaceId);
    openProcedureEditor(document.querySelector('[data-v2-app]') || document.body, null, {
      defaultWorkplace: {
        workplaceId: state.workplaceId,
        name: workplace?.name || workplace?.title || '',
      },
      onSaved: () => renderProcedures(),
    });
  };

  const renderProcedures = () => {
    enterStep('procedures', renderProcedures);
    const available = source.procedures(state.workplaceId);
    // Retain unavailable historical services as selectable rows so the master
    // can uncheck them; new choices still come only from the live catalog.
    const unavailableSaved = historicalProcedureCorrection ? (initialProcedures || []).filter(entry =>
      !available.some(item => source.procedureId(item) === String(entry.id))) : [];
    const selected = new Map(state.procedures.map((entry) => [String(entry.id || ''), entry]));
    const selectionChange = () => selectedProcedureChange(initialProcedures || [], [...selected.values()]);
    const actualPair = change => change?.addedIds.length === 1 && change?.removedIds.length === 1 &&
      !(existing?.historicalProcedures || []).some(item => String(item?.id) === change.addedIds[0]);
    const needsHistoricalDuration = (entry, change) => change?.addedIds.includes(String(entry.id)) &&
      !actualPair(change) && !(entry.duration > 0);
    const canContinue = () => selected.size > 0 && [...selected.values()].every(entry => entry.duration > 0);
    const canSaveSelection = () => {
      if (!historicalProcedureCorrection) return canContinue();
      const change = selectionChange();
      return Boolean(change) && ![...selected.values()].some(entry => needsHistoricalDuration(entry, change));
    };
    const render = () => {
      const body = recordProcedureList(available.map((item) => ({
        id: source.procedureId(item),
        name: source.procedureName(item),
        durationText: durationText(selected.get(source.procedureId(item))?.duration ?? source.procedureDuration(item, state.workplaceId)),
        costText: source.procedurePriceText?.(item, state.workplaceId) || '',
      })).concat(unavailableSaved.map(item => ({ id: String(item.id), name: item.name,
        durationText: durationText(item.duration), costText: formatMoney(item.cost) }))), {
        data: 'data-records-procedure',
        selected: [...selected.keys()],
        empty: 'Для этого рабочего пространства услуги не настроены.',
      });
      const addChoices = professionalActions && !historicalProcedureCorrection ? [
        { value: 'price', label: 'Добавить из прайса' },
        { value: 'procedure', label: 'Добавить услугу' },
      ] : [];
      const view = owner.render({
        step: 'procedures',
        body: body + '<div data-records-missing-duration></div>',
        headerActions: true,
        addChoices,
        action: { label: historicalProcedureCorrection ? 'Сохранить' : 'Далее', data: 'data-records-procedures-next', disabled: !canSaveSelection() },
      });
      const incomplete = view?.body?.querySelector('[data-records-missing-duration]');
      const syncDurationFields = () => {
        if (view?.action) view.action.disabled = !canSaveSelection();
        if (!incomplete) return;
        const change = selectionChange();
        const missing = [...selected.values()].filter(entry => {
          if (historicalProcedureCorrection) return needsHistoricalDuration(entry, change);
          const raw = available.find(item => source.procedureId(item) === String(entry.id));
          return !(entry.duration > 0) || (raw && !(source.procedureDuration(raw, state.workplaceId) > 0));
        });
        incomplete.innerHTML = missing.map((entry, index) => durationPicker({ name: 'recordMissingDuration'+index, label: entry.name, value: entry.duration })).join('');
        initDurationPickers(incomplete);
        missing.forEach((entry, index) => incomplete.querySelector('[name="recordMissingDuration'+index+'"]')?.addEventListener('change', event => {
          const duration = Math.round(Number(event.currentTarget.value) || 0);
          entry.duration = Math.max(0, duration);
          state.procedures = [...selected.values()];
          const row = [...(view?.body?.querySelectorAll('[data-records-procedure]') || [])].find(node => node.dataset.recordsProcedure === String(entry.id));
          const subtitle = row?.querySelector('.list-entry__text small');
          if (subtitle) subtitle.textContent = durationText(entry.duration);
          if (view?.action) view.action.disabled = !canSaveSelection();
        }));
      };
      syncDurationFields();
      procedureSelection = initMultiSelect(view?.body, {
        selectedValues: [...selected.keys()],
        selector: '[data-records-procedure]',
        valueAttribute: 'recordsProcedure',
        onChange: (values) => {
          const next = new Map();
          values.forEach((id) => {
            const raw = available.find((item) => source.procedureId(item) === String(id));
            if (raw) next.set(String(id), selected.get(String(id)) || selectionEntry(source, raw, state.workplaceId));
            else if (historicalProcedureCorrection) {
              const saved = unavailableSaved.find(item => String(item.id) === String(id));
              if (saved) next.set(String(id), saved);
            }
          });
          selected.clear();
          next.forEach((value, key) => selected.set(key, value));
          state.procedures = [...selected.values()];
          view?.body?.querySelector('[data-record-time-conflict]')?.remove();
          syncDurationFields();
        },
      });
      view?.addChoice?.addEventListener('change', event => {
        const input = event.currentTarget;
        const choice = input.value;
        input.value = '';
        if (choice === 'price') openFromPrice();
        else if (choice === 'procedure') openAddProcedure();
      });
      renderFooter(view, {
        '[data-records-procedures-next]': async event => {
          if (!canSaveSelection()) return;
          state.procedures = [...selected.values()];
          if (!historicalProcedureCorrection) { nextAfterProcedures(); return; }
          const change = selectionChange(), submit = event.currentTarget;
          if (!change || submit.dataset.recordsBusy === 'true') return;
          const command = { expectedProcedureIds: change.expectedProcedureIds, procedureIds: change.procedureIds,
            addedDurations: Object.fromEntries(change.addedIds.map(id => [id, Number(selected.get(id)?.duration) || 0])) };
          if (!correctionCommand || JSON.stringify({ ...correctionCommand, requestId: undefined }) !== JSON.stringify(command))
            correctionCommand = { ...command, requestId: crypto.randomUUID() };
          submit.dataset.recordsBusy = 'true'; submit.disabled = true;
          try {
            const receipt = await correctRecordProcedure(state.recordId, correctionCommand);
            owner.commit();
            const callback = typeof onSaved === 'function' ? onSaved : onCreated;
            await callback(receipt.record, { confirmed: true });
            if (receipt.refreshPending) openNotice({ title: 'Услуга сохранена', message: 'Не удалось обновить финансовый список. Откройте журнал заново.' });
          } catch (error) {
            openNotice({ title: 'Не удалось сохранить', message: String(error?.message || 'Сервер не подтвердил изменение услуги.') });
            if (submit.isConnected) { delete submit.dataset.recordsBusy; submit.disabled = !canSaveSelection(); }
          }
        },
      });
    };
    render();
  };

  const renderDates = () => {
    enterStep('date', renderDates);
    const dates = source.workingDates(state.workplaceId);
    const now = new Date();
    const selectedDate = state.date ? new Date(`${state.date}T00:00:00`) : now;
    let displayedMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
    const workingYears = dates
      .map((value) => Number(String(value || '').slice(0, 4)))
      .filter((value) => Number.isInteger(value));
    const minYear = workingYears.length ? Math.min(now.getFullYear(), ...workingYears) : now.getFullYear();
    const maxYear = workingYears.length ? Math.max(now.getFullYear(), ...workingYears) : now.getFullYear();
    const yearOptions = Array.from({ length: maxYear - minYear + 1 }, (_, index) => {
      const year = maxYear - index;
      return { value: String(year), label: String(year) };
    });
    const yearHeader = () => select({
      name: 'recordsCalendarYear',
      value: String(displayedMonth.getFullYear()),
      options: yearOptions,
      aria: 'Год',
      className: 'ui-select--center',
      data: 'data-records-calendar-year',
    });
    const view = owner.render({
      step: 'date',
      header: dates.length ? yearHeader() : '',
      body: dates.length ? '<div data-records-calendar></div>' : emptyState('Свободных дат нет', 'В графике пока нет доступных дат.'),
    });
    const calendar = view?.body?.querySelector('[data-records-calendar]');
    if (!calendar) return;

    const syncYearHeader = () => {
      const input = view?.header?.querySelector('[name="recordsCalendarYear"]');
      if (!input) return;
      const year = String(displayedMonth.getFullYear());
      input.value = year;
      const visible = input.closest('.ui-select')?.querySelector('.ui-select__value');
      if (visible) visible.textContent = year;
    };

    const mountCalendar = () => {
      initCalendar(calendar, {
        month: displayedMonth,
        selectedValue: state.date || '',
        compact: true,
        workingDates: dates,
        isDateDisabled: value => !dates.includes(value),
        onMonthChange: (month) => {
          displayedMonth = month;
          syncYearHeader();
        },
        onDateSelect: (value) => {
          if (!dates.includes(value)) return;
          state.date = value;
          nextAfterDate();
        },
      });
    };

    view?.header?.querySelector('[name="recordsCalendarYear"]')?.addEventListener('change', (event) => {
      const year = Number(event.target.value);
      if (!Number.isInteger(year)) return;
      displayedMonth = new Date(year, displayedMonth.getMonth(), 1);
      mountCalendar();
    });

    mountCalendar();
  };

  const renderTimes = () => {
    enterStep('time', renderTimes);
    // Every Record time choice comes from the existing Time provider.
    // Journal's first Q already owns its start-time selection.
    const rows = source.timeRows({
      workplaceId: state.workplaceId, date: state.date,
      procedures: state.procedures, state,
    });
    const view = owner.render({
      step: 'time',
      body: `<div class="record-screen record-screen--time">${rows.length
        ? recordCreationTimeRows(rows, { data: 'data-records-time', selected: state.from })
        : emptyState('Свободного времени нет', 'На эту дату нет доступного времени.')}</div>`,
    });
    view?.body?.querySelectorAll('[data-records-time]:not(:disabled)').forEach((node) => node.addEventListener('click', () => {
      const value = String(node.dataset.recordsTime || '');
      if (!value) return;
      state.from = value;
      const row = rows.find((item) => String(item.value ?? item.from ?? '') === value);
      state.to = String(row?.to || '');
      state.timeHint = '';
      state.correcting = false;
      nextAfterTime();
    }));
  };

  const renderPerson = () => {
    enterStep('person', renderPerson);
    const replacing = state.correctionTarget === 'person';
    const retainedParticipants = replacing ? initialPeople.slice(1) : [];
    const keyOf = item => String(item?.key || item?.id || '');
    const excluded = new Set([initialPerson, ...retainedParticipants].filter(Boolean).map(keyOf));
    const all = getPeople().filter(item => !replacing || !excluded.has(keyOf(item)));
    const chooseSingle = item => {
      state.person = item;
      state.people = [item, ...retainedParticipants];
      renderConfirmation();
    };
    const capacity = replacing ? 1 : groupCapacity(state.procedures);
    const groupMode = capacity > 1;
    const query = newPersonQuery();
    const selected = new Map(state.people.map((item) => [String(item?.key || item?.id || ''), item]));

    const openAddPerson = () => {
      openPersonCreate({
        root: document.body,
        variant: 'x',
        surface: 'app',
        className: 'modal--form-sheet',
        onCreated: (created) => {
          const item = getPeople().find((entry) => entry.key === created.key) || created;
          if (!groupMode) {
            chooseSingle(item);
            return;
          }
          selected.set(String(item.key || item.id || ''), item);
          state.people = [...selected.values()];
          render();
        },
      });
    };

    const personRows = (rows) => recordPersonList(rows.map((item) => {
      const display = personDisplay(item);
      return { key: item.key, name: display.name, uei: display.uei, phone: display.phone, aria: `Выбрать ${display.name}` };
    }), { data: 'data-records-person', selected: [...selected.keys()], empty: 'Люди не найдены.' });

    const render = () => {
      const body = `<div class="record-screen record-screen--people">
        ${groupMode ? `<div class="muted">Участники: ${selected.size} / ${capacity}</div>` : ''}
        ${personQuery(query)}
        <div class="record-person-list">${personRows(queryPeople(all, query))}</div>
      </div>`;
      const view = owner.render({
        step: 'person',
        body,
        secondaryActions: professionalActions ? [{ label: '+ Добавить клиента', data: 'data-records-add-person', variant: 'secondary' }] : [],
        action: groupMode ? { label: 'Далее', data: 'data-records-person-next', disabled: selected.size === 0 } : null,
      });
      bindPersonQuery(view?.body, query, () => {
        const rows = view?.body?.querySelector('.record-person-list');
        if (rows) rows.innerHTML = personRows(queryPeople(all, query));
      });
      view?.body?.addEventListener('click', (event) => {
        const node = event.target.closest('[data-records-person]');
        if (!node || !view.body.contains(node)) return;
        const item = all.find((entry) => String(entry.key) === String(node.dataset.recordsPerson));
        if (!item) return;
        if (!groupMode) {
          chooseSingle(item);
          return;
        }
        const key = String(item.key || item.id || '');
        if (selected.has(key)) selected.delete(key);
        else if (selected.size < capacity) selected.set(key, item);
        else {
          openNotice({ title: 'Групповая запись', message: `Для выбранных услуг максимум ${capacity} человек.` });
          return;
        }
        state.people = [...selected.values()];
        render();
      });
      renderFooter(view, {
        '[data-records-add-person]': openAddPerson,
        '[data-records-person-next]': () => {
          if (!selected.size) return;
          state.people = [...selected.values()];
          state.person = state.people[0] || null;
          renderConfirmation();
        },
      });
    };
    render();
  };

  const renderCorrectionMenu = () => {
    enterStep('correction', renderCorrectionMenu);
    const actions = scheduleOnly ? [['Дата', 'date'], ['Время', 'time']] : [
      ['Пространство', 'workplace'],
      ['Услуги', 'procedures'],
      ['Дата', 'date'],
      ['Время', 'time'],
      ...(source.kind === 'professional' ? [['Клиент / участники', 'person']] : []),
    ];
    const body = actionBlock(actions.map(([label, step]) => button(label, {
      variant: 'secondary', data: `data-records-correct-${step}`,
    })).join(''));
    const view = owner.render({ step: 'confirmation', title: 'Изменить запись', body });
    actions.forEach(([, step]) => {
      view?.body?.querySelector(`[data-records-correct-${step}]`)?.addEventListener('click', () => {
        state.correcting = true;
        if (step === 'workplace') {
          state.workplaceId = '';
          state.procedures = [];
          state.date = '';
          state.from = '';
          state.to = '';
          renderWorkplaces();
        } else if (step === 'procedures') {
          state.procedures = [];
          state.from = '';
          state.to = '';
          renderProcedures();
        } else if (step === 'date') {
          state.date = '';
          state.from = '';
          state.to = '';
          renderDates();
        } else if (step === 'time') {
          state.from = '';
          state.to = '';
          renderTimes();
        } else if (step === 'person') {
          state.person = null;
          state.people = [];
          renderPerson();
        }
      });
    });
  };

  const confirmationPerson = () => state.people[0] || state.person || {};
  const confirmationDisplay = () => source.personDisplay
    ? source.personDisplay(confirmationPerson())
    : personDisplay(confirmationPerson());

  const renderConfirmation = () => {
    enterStep('confirmation', renderConfirmation);
    const contact = confirmationPerson();
    const personInfo = confirmationDisplay();
    const settlement = source.settlement
      ? source.settlement(state)
      : state.correctionTarget ? resolveRecordSettlement(existing) : resolveRecordSettlement({
        person: contact,
        date: state.date,
        procedures: state.procedures.map((entry) => ({
          id: entry.id,
          name: entry.name,
          cost: entry.cost,
          duration: entry.duration,
        })),
      });
    const effectiveDiscount = state.correctionTarget
      ? getPersonPriceCondition(contact, existing?.date || new Date())
      : getPersonPriceCondition(contact,state.date || new Date());
    const contactDiscountPercent = Math.max(0, Math.min(100, Number(effectiveDiscount.percent) || 0));
    const discountMoney = Math.max(0, (Number(settlement?.serviceTotal) || 0) - (Number(settlement?.planTotal) || 0));
    const grossTotal = Number(settlement?.serviceTotal ?? (source.total ? source.total(state) : 0)) || 0;
    const identityNameParts = [contact?.name, contact?.surname].map((value) => String(value || '').trim()).filter(Boolean);
    const identity = [
      String(personInfo.uei || '').trim(),
      ...(identityNameParts.length
        ? identityNameParts
        : [String(personInfo.name || '').trim()].filter((value) => value && value !== 'Без имени')),
    ].filter(Boolean).join(' ');
    const card = recordConfirmationMiniCard({
      workplace: source.workplaceName(state.workplaceId),
      contactDiscount: contactDiscountPercent > 0 ? `${contactDiscountPercent}%` : '',
      date: formatDate(state.date),
      period: `${state.from} - ${state.to}`,
      identity,
      phone: personInfo.phone || '',
      duration: durationText(totalDuration(state.procedures)),
      discountMoney: discountMoney > 0.009 ? formatMoney(discountMoney) : '',
      total: formatMoney(settlement?.planTotal == null ? grossTotal : Math.max(0, Number(settlement.planTotal) || 0)),
      procedures: state.procedures.map((entry) => ({
        name: entry.name,
        durationText: durationText(entry.duration),
        right: entry.priceText || (entry.cost === '' || entry.cost == null ? '' : formatMoney(entry.cost)),
      })),
    });
    const view = owner.render({
      step: 'confirmation',
      headerActions: true,
      body: `<div class="record-screen record-screen--state-view"><div class="record-confirmation-view__card">${card}</div>${scheduleOnly && getRecordPaymentState(existing).hasPayments ? '<p class="ui-list__secondary" data-record-move-payment-note>Дата и сумма проведённого платежа останутся прежними.</p>' : ''}</div>`,
      action: { label: state.correctionTarget === 'person' ? 'Сохранить' : state.correctionTarget || scheduleOnly ? 'Перенести' : state.recordId ? 'Сохранить' : 'Подтвердить', data: 'data-records-confirm' },
    });
    renderFooter(view, {
      '[data-records-confirm]': async (event) => {
        const submit = event.currentTarget;
        if (!submit || submit.dataset.recordsBusy === 'true') return;
        // Editing people/services on an existing Record does not move it.
        // An updated WorkPlan must not block those unrelated changes.
        // The Time owner still checks every new or moved appointment.
        const currentRecord = state.recordId ? getRecord(state.recordId) : null;
        const unchangedSchedule = currentRecord && !recordScheduleChanged(currentRecord, state);
        const availability = source.kind === 'professional' && !unchangedSchedule
          ? checkTimeAvailability({
            date: state.date,
            workplaceId: state.workplaceId,
            from: state.from,
            to: state.to,
            excludeId: state.recordId,
          })
          : { ok: true };
        if (!availability.ok) {
          let message = view?.body?.querySelector('[data-record-confirmation-error]');
          if (!message) {
            message = document.createElement('p');
            message.className = 'auth-error';
            message.setAttribute('role', 'alert');
            message.dataset.recordConfirmationError = '';
            view?.body?.append(message);
          }
          if (message) message.textContent = timeConflictMessage(availability, state.from, state.to);
          return;
        }
        submit.dataset.recordsBusy = 'true';
        submit.disabled = true;
        submit.setAttribute('aria-busy', 'true');
        const releaseSubmit = () => {
          if (!submit.isConnected) return;
          delete submit.dataset.recordsBusy;
          submit.disabled = false;
          submit.removeAttribute('aria-busy');
        };
        try {
          let saved;
          if (state.recordId && state.correctionTarget === 'person') {
            if (!currentRecord || currentRecord.completed || getRecordPaymentState(currentRecord).hasPayments) {
              throw new Error('Запись уже проведена. Клиент не изменён.');
            }
            const primary = personSnapshot(confirmationPerson());
            const originalKey = String(existing?.person?.key || existing?.person?.id || '');
            const currentKey = String(currentRecord.person?.key || currentRecord.person?.id || '');
            const replacementKey = String(primary.key || primary.id);
            const remaining = currentRecord.group?.participants?.slice(1) || [];
            if (currentKey !== originalKey || !replacementKey || replacementKey === currentKey ||
                remaining.some(item => String(item.key || item.id || '') === replacementKey)) {
              throw new Error('Состав записи изменился. Откройте её заново.');
            }
            saved = await updateRecordConfirmed(state.recordId, {
              person: primary,
              ...(currentRecord.group ? { group: {
                ...currentRecord.group, participants: [primary, ...remaining],
              } } : {}),
            }, { actionContext });
          } else if (state.recordId && state.correctionTarget) {
            const patch = { from: state.from, to: state.to,
              ...(state.correctionTarget === 'time' ? {} : { date: state.date }),
              ...(state.correctionTarget === 'workplace' ? { workplaceId: state.workplaceId } : {}),
            };
            saved = await updateRecordConfirmed(state.recordId, patch, { actionContext });
          } else if (state.recordId && scheduleOnly) {
            saved = updateRecord(state.recordId, { date: state.date, from: state.from, to: state.to }, { actionContext });
          } else if (state.recordId) {
            const primary = state.people[0] || state.person;
            const editCapacity = groupCapacity(state.procedures);
            saved = updateRecord(state.recordId, {
              date: state.date,
              workplaceId: state.workplaceId,
              from: state.from,
              to: state.to,
              person: personSnapshot(primary),
              group: editCapacity > 1 ? {
                capacity: editCapacity,
                participants: state.people.map(personSnapshot),
              } : null,
              procedures: state.procedures.map((entry) => ({
                id: entry.id,
                name: entry.name,
                cost: entry.cost,
                duration: entry.duration,
                groupBooking: entry.raw?.groupBooking
                  ? { ...entry.raw.groupBooking }
                  : entry.groupBooking ? { ...entry.groupBooking } : undefined,
              })),
            }, { actionContext });
          } else {
            saved = await source.create(state, actionContext);
          }
          if (!saved) {
            releaseSubmit();
            return;
          }
          // Record writes and lifecycle events must reach the server before
          // Journal closes the Q and reports success.
          if (source.kind === 'professional' && !state.correctionTarget) await flushBusinessPersistence();
          owner.commit();
          const callback = typeof onSaved === 'function' ? onSaved : onCreated;
          callback(saved, state.correctionTarget ? { ...stateSnapshot(), confirmed: true } : stateSnapshot());
        } catch (error) {
          if (source.onCreateError) source.onCreateError(error, state, { renderTimes, renderConfirmation });
          else openNotice({
            title: 'Запись недоступна',
            message: state.recordId ? 'Не удалось сохранить.' : 'Не удалось создать.',
          });
          releaseSubmit();
        }
      },
    });
  };

  const backFromCurrentStep = () => {
    if (!backEnabled) return false;
    if (stepHistory.length > 1) {
      stepHistory.pop();
      const previous = stepHistory.at(-1);
      if (!previous?.renderer) return false;
      restoreState(previous.snapshot);
      restoringHistory = true;
      previous.renderer();
      return true;
    }
    if (typeof onBackFromStart === 'function') {
      return onBackFromStart(stateSnapshot()) !== false;
    }
    owner.close();
    return true;
  };

  const start = () => {
    if (state.correctionTarget === 'person') return renderPerson();
    const workplaces = source.workplaces();
    if (!workplaces.length) {
      openNotice({ title: 'Запись недоступна', message: 'Рабочие пространства не настроены.' });
      owner.close();
      return;
    }
    if (!state.workplaceId && workplaces.length === 1) state.workplaceId = source.workplaceId(workplaces[0]);

    if (state.recordId) {
      state.correcting = true;
      // Gear → add service keeps existing services/prices intact; it opens
      // the existing Record service selector instead of a second editor.
      if (initialStep === 'procedures' && (!scheduleOnly || historicalProcedureCorrection)) renderProcedures();
      else if (state.correctionTarget === 'date') renderDates();
      else if (state.correctionTarget === 'time') renderTimes();
      else if (state.correctionTarget === 'workplace') renderWorkplaces();
      else renderCorrectionMenu();
      return;
    }

    if (context === 'journal') {
      if (!state.workplaceId || !state.date || timeToMinutes(state.timeHint) == null) {
        openNotice({ title: 'Запись недоступна', message: 'Не определены дата, рабочее пространство или время.' });
        owner.close();
        return;
      }
      if (journalTimeConfirmed) {
        state.from = state.timeHint;
        renderProcedures();
      } else renderTimes();
      return;
    }

    if (!state.workplaceId) renderWorkplaces();
    else if (!state.procedures.length) renderProcedures();
    else if (!state.date) renderDates();
    else if (!state.from) renderTimes();
    else if (!state.person && source.kind === 'professional') renderPerson();
    else renderConfirmation();
  };

  owner.resumeRecord = () => {
    owner.setBackHandler?.(backEnabled ? backFromCurrentStep : null);
    currentRenderer?.();
  };
  owner.getRecordState = stateSnapshot;

  owner.setBackHandler?.(backEnabled ? backFromCurrentStep : null);
  start();
  return owner;
}
