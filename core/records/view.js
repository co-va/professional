import { formatReportRubles, formatReportNumber } from '../../ui/utils/values.js';
import { isV2DesktopWorkspace, V2_DESKTOP_MEDIA } from '../../ui/v2/geometry.js';
import { timeMinutes, recordDurationHours } from '../time/index.js';
import { isoDateLabel as formatDate } from '../../ui/utils/date-time.js';
import {
  actionBlock,
  emptyState,
  escapeHtml,
  field,
  bindRecordSettings,
  button,
  durationText,
  modal,
  mountModal,
  mountRecordZ,
  mountRecordQ,
  setRecordHeaderRows,
  openNotice,
  recordConfirmationMiniCard,
  recordZHost,
  recordQHeaderHost,
  select,
  twoColumnLayout,
  v2ListEntry,
  v2ListEntries,
} from '../../ui/ui.js';
import { readOnlyReceipt } from '../../ui/receipt/index.js';
import { HISTORY_ICON, SALE_ICON, CONSUMABLES_ICON, OPERATIONS_MENU_ICON, PROGRAMS_ICON } from '../../ui/buttons/index.js';
import { workplaceForId } from '../workplace-time.js';
import { getAllPeople, getIdentityOwner, getPeople } from '../people/data.js';
import { getUEI } from '../uei.js';
import { inspectHistoricalLink, saveHistoricalLink } from '../people/historical-link.js';
import { listPersonDeposits } from '../loyalty/deposit/data.js';
import { openPersonHistoryQ } from '../people/people.js';
import { personDisplay, recordPersonDisplay } from '../people/presentation.js';
import { getRecordPaymentState, refreshFinanceState, resolveRecordSettlement } from '../finance/index.js';
import { readFinanceState } from '../finance/data.js';
import { recordPaymentReport, recordPaymentPresentation, recordPaymentButtonSummary } from '../finance/prepayment-model.js';
import { zonedDateTimeToDate } from '../time/zone.js';
import { shiftTimeDateKey } from '../time/math.js';
import { getRecordProgramOptions, recordProgramSelection } from '../loyalty/record-program.js';
import { openPersonProgramActions, personProgramActionTypes } from '../loyalty/person-program-actions.js';
import { normalizeWorkplaceTimeZone, zonedIntervalMoment, hasZonedIntervalEnded } from '../time/index.js';
import { canAcceptRecordTips, openRecordPayment } from '../payment/record-payment.js';
import { bindRecordPaymentActions } from '../payment/record-payment.js';
import { openRecordSale } from '../sale/sale.js';
import {
  cancelRecord,
  deleteRecord,
  getRecord,
  refreshRecordsFromServer,
  setRecordAttendance,
  setRecordConfirmed,
} from '../record/index.js';
import { flushBusinessPersistence } from '../business-persistence.js';
import { getNotesForTarget, hasNotesForTarget } from '../note/index.js';
import { openProcedureAdjustment, openRecords } from './records.js';
import { openPersonRecordCreation } from '../people/record-creation.js';
import { getProcedures, hasCurrentProceduresSnapshot } from '../service/procedures/data.js';
import { loadRecordCreationOperationalState } from '../runtime/operational-state.js';
import { proceduresForWorkplace, procedureCostForWorkplace, procedureDurationForWorkplace } from '../service/procedures/selection.js';
import { setRecordLoyaltyProgram } from './program-selection.js';


function formatMoney(value) {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ₽`;
}


function workplaceName(id) {
  const workplace = workplaceForId(id);
  return workplace?.name || workplace?.title || 'Рабочее пространство';
}





function recordWorkplaceTimeZone(record = null) {
  const workplace = workplaceForId(record?.workplaceId);
  return normalizeWorkplaceTimeZone(workplace?.timeZone || '');
}

function recordHasEnded(record = null, now = new Date()) {
  return hasZonedIntervalEnded(record, recordWorkplaceTimeZone(record), now);
}

// Read the discount type and the already calculated amount from Settlement items.
// No percentage or payable amount is recalculated in the Record view.
function settlementItemDiscount(item = {}) {
  if (Number(item?.pricePercent) > 0.009) {
    return { kind: 'percent', label: `${formatReportNumber(item.pricePercent)}%`, amount: Number(item.pricePercentMoney) || 0 };
  }
  if (item?.correctionMode === 'percent' && Number(item.correctionPercent) > 0.009) {
    return { kind: 'percent', label: `${formatReportNumber(item.correctionPercent)}%`, amount: Number(item.correctionMoney) || 0 };
  }
  if (item?.correctionMode === 'money' && Number(item.correctionMoney) > 0.009) {
    return { kind: 'money', label: '', amount: Number(item.correctionMoney) || 0 };
  }
  return null;
}

function settlementDiscountLabel(settlement = null) {
  const items = Array.isArray(settlement?.items) ? settlement.items : [];
  const discounts = items.map((item) => settlementItemDiscount(item));
  if (!discounts.some(Boolean)) return '';
  const singlePercent = discounts[0]?.kind === 'percent'
    && discounts.every((discount) => discount?.kind === 'percent' && discount.label === discounts[0].label);
  if (singlePercent) return discounts[0].label;
  if (discounts.every((discount) => !discount || discount.kind === 'money')) {
    return formatMoney(settlement?.correctionTotal);
  }
  return 'Разные';
}

function recordReportStatusRows(record, state) {
  const paidTotal = Math.max(0, Number(state?.paidTotal) || 0);
  const remaining = Math.max(0, Number(state?.remaining) || 0);
  if (remaining <= 0.009) {
    return paidTotal > 0.009 || state?.fullyPaid
      ? [{ label: 'Оплачено', value: formatReportRubles(paidTotal) }]
      : [{ label: 'К оплате', value: formatReportRubles(0) }];
  }
  const outstandingLabel = recordPaymentPresentation(record,state,recordWorkplaceTimeZone(record)).outstandingLabel;
  if (paidTotal > 0.009) {
    return [
      { label: 'Оплачено', value: formatReportRubles(paidTotal) },
      { label: outstandingLabel, value: formatReportRubles(remaining) },
    ];
  }
  return [{ label: outstandingLabel, value: formatReportRubles(remaining) }];
}

function openRecordZReport(record) {
  const current = getRecord(record?.id) || record;
  if (!current?.id) return null;
  const settlement = resolveRecordSettlement(current);
  const state = getRecordPaymentState(current);
  const procedures = Array.isArray(current?.procedures) ? current.procedures : [];
  const procedureCount = procedures.length;
  const hours = recordDurationHours(current);
  const total = Math.max(0, Number(settlement?.planTotal) || 0);
  const averageProcedure = procedureCount ? total / procedureCount : 0;
  const averageHour = hours ? total / hours : 0;
  const date = String(current?.date || '').slice(0, 10);
  const dateLabel = date ? new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU') : '';
  const items = Array.isArray(settlement?.items) ? settlement.items : [];
  const breakdown = items.flatMap((item) => {
    const discount = settlementItemDiscount(item);
    const title = String(item?.name || (item?.sourceType === 'product' ? 'Товар' : 'Услуга'));
    return [
      { label: item?.sourceType === 'product' ? `Товар: ${title}` : title, value: formatReportRubles(item.price) },
      ...(discount ? [{
        label: discount.kind === 'percent' ? `Скидка ${discount.label}` : 'Скидка',
        value: formatReportRubles(discount.amount),
      }] : []),
    ];
  });
  const finance=readFinanceState();
  const paymentReport=recordPaymentReport(finance.operations,finance.ledger,[String(current.id)]);
  const paymentRows=paymentReport.prepayment>0?[{label:'Предоплата',value:formatReportRubles(paymentReport.prepayment)},...paymentReport.wallets.map(w=>({label:w.label,value:formatReportRubles(w.amount)}))]:[];
  const groups = [
    [
      { label: workplaceName(current?.workplaceId), value: dateLabel },
      { label: 'Кол-во услуг', value: String(procedureCount) },
      { label: 'Кол-во часов', value: formatReportNumber(hours) },
      { label: 'Средний чек услуги', value: formatReportRubles(averageProcedure) },
      { label: 'Средний чек часа', value: formatReportRubles(averageHour) },
    ],
    [
      ...breakdown,
      ...(items.length > 1 ? [{
        label: items.some((item) => item?.sourceType === 'product') ? 'Стоимость услуг и товаров' : 'Стоимость услуг',
        value: formatReportRubles(settlement?.serviceTotal),
        strong: true,
      }] : []),
    ],
    [{ label: 'Итого', value: formatReportRubles(total), strong: true }],
    [...recordReportStatusRows(current,state),...paymentRows],
    [{ label: 'Tips', value: formatReportRubles(state?.tipsTotal) }],
  ];
  return mountModal(document.body, modal(readOnlyReceipt({
    title: 'Z - Отчет',
    groups,
  }), { variant: 's', surface: 'app', title: 'Z - Отчет' }));
}

function normalizedAttendance(value) {
  return value === 'arrived' || value === 'no-show' ? value : '';
}

function appointmentStart(record = {}) {
  return zonedIntervalMoment(record, 'from', recordWorkplaceTimeZone(record));
}

function hasAppointmentStarted(record = {}) {
  const start = appointmentStart(record);
  return Boolean(start && Date.now() >= start.getTime());
}

const RECORD_VIEW_CAPABILITIES = Object.freeze({
  professional: Object.freeze({
    settings: true,
    personHistory: true,
    contactIdentity: true,
    loyaltyProgram: true,
    procedureSettings: true,
    zReport: true,
    sale: true,
    consumables: true,
    payment: true,
    confirmation: true,
    attendance: true,
    notes: true,
  }),
  account: Object.freeze({
    settings: false,
    personHistory: false,
    contactIdentity: false,
    loyaltyProgram: false,
    procedureSettings: false,
    zReport: false,
    sale: false,
    consumables: false,
    payment: false,
    confirmation: false,
    attendance: false,
    notes: false,
  }),
});

function recordViewCapabilities(context = 'professional') {
  return String(context || '').trim().toLowerCase() === 'account'
    ? RECORD_VIEW_CAPABILITIES.account
    : RECORD_VIEW_CAPABILITIES.professional;
}

function accountProfessionalDisplay(professional = null) {
  if (!professional || typeof professional !== 'object' || Array.isArray(professional)) {
    return { name: '', phone: '', uei: '', photo: '', initials: '' };
  }
  const display = personDisplay(professional);
  const name = [professional?.name, professional?.surname].filter(Boolean).join(' ').trim();
  const initials = [professional?.name, professional?.surname]
    .filter(Boolean)
    .map((value) => String(value).trim().slice(0, 1))
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return {
    name,
    phone: display.phone || '',
    uei: String(professional?.uei || ''),
    photo: String(professional?.photo || ''),
    initials,
  };
}

function recordActionsColumn(title, items) {
  return '<div class="people-action-menu" role="group" aria-label="'+title+'">' +
    '<h3 class="record-payment-section-heading">'+title+'</h3>'+items+'</div>';
}

// The calculated service norm is not a stock movement or an individual template.
// Older paid records must not be presented as if the current service norm
// were the actual quantity used at that visit.
function recordCalculatedConsumables(record = {}) {
  const services = new Map(getProcedures().map(item => [String(item.id), item]));
  return (Array.isArray(record.procedures) ? record.procedures : []).map(procedure => {
    const service = services.get(String(procedure.id || ''));
    const rows = service?.consumablesEnabled === false ? [] :
      Array.isArray(procedure.consumables) && procedure.consumables.length
      ? procedure.consumables
      : Array.isArray(service?.consumables) ? service.consumables : [];
    return { id: String(procedure.id || ''), name: procedure.name || service?.name || 'Услуга', rows };
  });
}

function recordConsumablesSticker(record, payment) {
  const groups = recordCalculatedConsumables(record);
  const hasActual = Array.isArray(record.consumableTemplates) &&
    record.consumableTemplates.some(template => template.groups?.some(group => group.items?.length));
  const status = hasActual ? (record.consumablesPosted === true && payment?.fullyPaid ? 'paid' : 'individual') : 'calculated';
  const subtitle = hasActual ? 'Индивидуальный шаблон' :
    groups.some(group => group.rows.length) ? 'Расчётный расход' : 'Расход не задан';
  return `<button type="button" class="v2-sticker record-consumables-sticker" data-record-view-consumables data-record-consumption-state="${status}">
    <span class="record-consumables-sticker__head"><strong class="ui-list__title">Расходники</strong><span aria-hidden="true">›</span></span>
    <span class="ui-list__secondary">${escapeHtml(subtitle)}</span>
  </button>`;
}

async function openRecordConsumables(record, { onSaved = () => {} } = {}) {
  const { openRecordConsumptionEditor } = await import('./consumables.js');
  return openRecordConsumptionEditor(record, recordCalculatedConsumables(record), { onSaved });
}

export function openRecordView(record, {
  onClose = () => {},
  context = 'professional',
  professional = null,
  readOnlyHistory = false,
  presentation = 'z',
  allowPersonHistory = false,
} = {}) {
  if (!record?.id) return null;

  const desktopQ = presentation !== 'q' && context === 'professional' && isV2DesktopWorkspace(document.querySelector('.v2-app--workspace'));
  const useQ = presentation === 'q' || desktopQ;
  // Reuse the same preview while respecting the opening container:
  // Q from contact History cannot open that same History Q again.
  const baseCapabilities = readOnlyHistory
    ? { ...RECORD_VIEW_CAPABILITIES.account, contactIdentity: true }
    : recordViewCapabilities(context);
  const capabilities = presentation === 'q' && !allowPersonHistory ? { ...baseCapabilities, personHistory: false } : baseCapabilities;
  const qTools = useQ && capabilities.settings && !readOnlyHistory;
  const desktopViewport = qTools ? window.matchMedia?.(V2_DESKTOP_MEDIA) : null;
  let syncQHeader = () => {};
  const onDesktopViewportChange = () => syncQHeader();
  const professionalDisplay = accountProfessionalDisplay(professional);
  let currentRecord = readOnlyHistory ? record : (getRecord(record.id) || record);
  let startTimer = null;
  let discountStatus = readOnlyHistory || !String(currentRecord?.person?.key || currentRecord?.person?.id || '').trim() ? 'ready' : 'loading';
  const layer = (useQ ? mountRecordQ : mountRecordZ)({
    settings: capabilities.settings && !qTools,
    title: useQ ? '' : capabilities.contactIdentity
      ? (recordPersonDisplay(currentRecord).title || 'Запись')
      : (professionalDisplay.name || 'Запись'),
    className: useQ ? 'record-view-q journal-view-z' : 'record-view-z journal-view-z',
    ...(capabilities.contactIdentity ? {} : {
      aImage: professionalDisplay.photo,
      aInitials: professionalDisplay.initials,
    }),
    onClose: () => {
      desktopViewport?.removeEventListener?.('change', onDesktopViewportChange);
      if (startTimer) clearTimeout(startTimer);
      startTimer = null;
      onClose();
    },
  });
  if (!layer) return null;

  const root = recordZHost(layer);
  const qWorkspace = qTools ? layer.closest('.v2-app--workspace') : null;
  if (qWorkspace) desktopViewport?.addEventListener?.('change', onDesktopViewportChange);

  const syncCurrent = () => {
    if (!readOnlyHistory) currentRecord = getRecord(currentRecord.id) || currentRecord;
    return currentRecord;
  };

  const historyPerson = (source) => {
    const personKey = String(source?.person?.key || source?.person?.id || '').trim();
    const person = getAllPeople().find((item) => String(item?.key || item?.id || '').trim() === personKey)
      || getIdentityOwner(personKey)
      || source?.person
      || {};
    return person?.key ? person : { ...person, key: personKey };
  };

  const openHistory = (source = syncCurrent()) => {
    if (!capabilities.personHistory) return null;
    const person = historyPerson(source);
    if (!String(person?.key || '').trim()) return null;
    return openPersonHistoryQ(document.body, person);
  };

  const persistAndRefresh = async () => {
    await flushBusinessPersistence();
    await refreshRecordsFromServer();
    syncCurrent();
  };

  const persistStatus = async (mutate, message) => {
    const updated = mutate();
    if (!updated) return;
    currentRecord = updated;
    render();
    try {
      await persistAndRefresh();
      render();
    } catch (error) {
      await refreshRecordsFromServer().catch(() => null);
      syncCurrent();
      render();
      openNotice({ title: 'Не удалось сохранить', message: String(error?.message || message) });
    }
  };

  const confirmCancel = (source) => {
    const hasMoney = getRecordPaymentState(source).hasPayments;
    const message = hasMoney
      ? 'Запись останется в истории, время освободится. Платёж не возвращается автоматически.'
      : 'Запись останется в истории, время освободится.';
    const confirm = mountModal(document.body, modal(
      `<div class="modal-title"><h2>Отменить?</h2><p>${message}</p></div>${actionBlock([
        button(hasMoney ? 'Отменить запись' : 'Отменить без удержания', { variant: 'danger', data: 'data-record-view-cancel-yes' }),
        button('Не отменять', { variant: 'secondary', data: 'data-record-view-cancel-no' }),
      ].join(''))}`,
      { variant: 'x', surface: 'app', title: 'Отмена' },
    ));
    if (!confirm) return;
    confirm.querySelector('[data-record-view-cancel-no]')?.addEventListener('click', () => confirm.v2Close?.());
    confirm.querySelector('[data-record-view-cancel-yes]')?.addEventListener('click', async (event) => {
      const submit = event.currentTarget;
      submit.disabled = true;
      if (!cancelRecord(source.id)) {
        submit.disabled = false;
        return;
      }
      try {
        await persistAndRefresh();
        confirm.v2Close?.();
        layer.v2Close?.();
      } catch (error) {
        await refreshRecordsFromServer().catch(() => null);
        openNotice({ title: 'Не удалось отменить', message: String(error?.message || 'Сервер не подтвердил отмену.') });
        if (submit.isConnected) submit.disabled = false;
      }
    });
  };

  const confirmDelete = (source) => {
    const hasDependentMoney = () => readFinanceState().operations.some(op =>
      op.source?.type === 'record' && String(op.source.id) === String(source.id)
      && ((Array.isArray(op.data?.depositAllocations) && op.data.depositAllocations.length)
        || Number(op.data?.personalAccountAmount || 0) > 0.009));
    if (hasDependentMoney()) {
      openNotice({ title: 'Удалить запись', message: 'Запись связана с депозитом или личным счётом. Сначала оформите возврат или исправьте связанную операцию.' });
      return;
    }
    const hasMoney = getRecordPaymentState(source).hasPayments;
    const message = hasMoney
      ? 'Запись и все её платежи будут удалены из учёта. Деньги клиенту не возвращаются автоматически.'
      : 'Запись и её история будут удалены без восстановления.';
    const confirm = mountModal(document.body, modal(
      `<div class="modal-title"><h2>Удалить?</h2><p>${message}</p></div>${actionBlock(
        button('Удалить', { variant: 'critical', data: 'data-record-view-delete-confirm' }),
      )}`,
      { variant: 'x', surface: 'app', title: 'Удалить' },
    ));
    if (!confirm) return;
    confirm.querySelector('[data-record-view-delete-confirm]')?.addEventListener('click', async (event) => {
      const submit = event.currentTarget;
      submit.disabled = true;
      if (hasDependentMoney() || !deleteRecord(source.id)) {
        submit.disabled = false;
        return;
      }
      try {
        await flushBusinessPersistence();
        await refreshRecordsFromServer();
        if (hasMoney) await refreshFinanceState().catch(() => null);
        confirm.v2Close?.();
        layer.v2Close?.();
      } catch (error) {
        await refreshRecordsFromServer().catch(() => null);
        openNotice({ title: 'Не удалось удалить', message: String(error?.message || 'Сервер не подтвердил удаление.') });
        if (submit.isConnected) submit.disabled = false;
      }
    });
  };

  let correctionLoading = false;
  let openingSale = false;
  const openCorrection = async (initialStep = '', correctionTarget = '') => {
    if (correctionLoading) return;
    correctionLoading = true;
    try {
      // A cold Journal can have Record snapshots without a hydrated Service catalog.
      // Reuse the same operational loader as Journal's creation flow.
      if (initialStep && !hasCurrentProceduresSnapshot()) await loadRecordCreationOperationalState();
      if (!layer.isConnected) return;
      if (initialStep && !hasCurrentProceduresSnapshot()) throw new Error('Не удалось загрузить список услуг.');
      const latest = syncCurrent();
      const payment = getRecordPaymentState(latest);
      const scheduleOnly = payment.hasPayments || latest.completed;
      if (latest.status === 'cancelled') return;
      if (scheduleOnly && initialStep) {
        openNotice({ message: 'Услугу проведённой записи нельзя заменить здесь. Дату, время и рабочее пространство можно изменить в меню записи.' });
        return;
      }
      openRecords({
        context: 'professional',
        record: latest,
        initialStep,
        correctionTarget,
        scheduleOnly,
        professionalActions: true,
        onSaved: onProcedureSaved,
      });
    } catch (error) {
      if (layer.isConnected) openNotice({
        title: 'Запись недоступна',
        message: String(error?.message || 'Не удалось загрузить рабочие данные.'),
      });
    } finally {
      correctionLoading = false;
    }
  };

  const openRecordNotes = () => {
    if (!capabilities.notes) return;
    const source = syncCurrent();
    const notes = getNotesForTarget('record', source.id);
    if (!notes.length) return;
    const noteDate = String(notes[0]?.date || source.date || '').slice(0, 10);
    layer.v2Close?.();
    queueMicrotask(() => {
      window.dispatchEvent(new CustomEvent('professional:journal-note-focus-request', {
        detail: { targetType: 'record', targetId: String(source.id || ''), date: noteDate, workplaceId: String(source.workplaceId || '') },
      }));
    });
  };

  const missingHistoricalContact = source => {
    const key = String(source?.person?.key || '').trim();
    return !!key && !!source?.id && !getUEI('person', key)
      && !getAllPeople().some(person => person.key === key);
  };

  let openingHistoryLink = false;
  const openHistoryLink = async source => {
    if (openingHistoryLink || !missingHistoricalContact(source)) return;
    openingHistoryLink = true;
    try {
      const proof = await inspectHistoricalLink(source);
      if (!layer.isConnected) return;
      if (!proof) {
        openNotice({ title: 'Связать историю', message: 'Исходная карточка не найдена в истории. Ничего не изменено.' });
        return;
      }
      const people = getPeople().filter(person => person.uei);
      if (!people.length) {
        openNotice({ title: 'Связать историю', message: 'Нет карточек с кодом клиента.' });
        return;
      }
      const choice = select({
        label: 'Клиент', name: 'historicalLinkTarget', value: '', searchable: true,
        options: [{ value: '', label: 'Выбрать клиента' }, ...people.map(person => ({
          value: person.key, label: personDisplay(person).title,
        }))],
      });
      const visitName = [source.person?.name, source.person?.surname].filter(Boolean).join(' ');
      const visit = [visitName, formatDate(source.date), source.from].filter(Boolean).join(' · ');
      const popup = mountModal(document.body, modal(
        `<div class="modal-title"><p>${escapeHtml(visit)}</p></div>
        <div data-historical-link-input>${choice}</div><p data-historical-link-review hidden></p>`
        + actionBlock(
          button('Отмена', { variant: 'secondary', data: 'data-historical-link-cancel' }) +
          button('Далее', { data: 'data-historical-link-confirm', disabled: true }),
        ),
        { variant: 'x', surface: 'app', title: 'Связать историю' },
      ));
      if (!popup) return;
      const submit = popup.querySelector('[data-historical-link-confirm]');
      const cancel = popup.querySelector('[data-historical-link-cancel]');
      const field = popup.querySelector('[name="historicalLinkTarget"]');
      const review = popup.querySelector('[data-historical-link-review]');
      const input = popup.querySelector('[data-historical-link-input]');
      if (!submit || !cancel || !field || !review || !input) { popup.v2Close?.(); return; }
      let target = null;
      const reset = () => {
        target = null;
        submit.textContent = 'Далее';
        submit.disabled = !field.value;
        cancel.textContent = 'Отмена';
        review.hidden = true;
        input.hidden = false;
      };
      field.addEventListener('change', reset);
      cancel.addEventListener('click', () => target ? reset() : popup.v2Close?.());
      submit.addEventListener('click', async () => {
        if (submit.disabled) return;
        if (!target) {
          target = people.find(person => person.key === field.value) || null;
          if (!target) return;
          review.textContent = `Добавить все визиты и платежи этой карточки в историю «${personDisplay(target).title}»? Сами записи и платежи не изменятся.`;
          input.hidden = true;
          review.hidden = false;
          submit.textContent = 'Связать';
          cancel.textContent = 'Назад';
          return;
        }
        submit.disabled = true;
        cancel.disabled = true;
        try {
          await saveHistoricalLink(source, target);
          popup.v2Close?.();
          if (layer.isConnected) render();
        } catch (error) {
          if (popup.isConnected) {
            openNotice({ title: 'Не удалось связать историю', message: String(error?.message || 'Попробуйте открыть журнал заново.') });
            cancel.disabled = false;
            submit.disabled = false;
          }
        }
      });
    } catch (error) {
      if (layer.isConnected) openNotice({ title: 'Не удалось проверить историю', message: String(error?.message || 'Попробуйте позже.') });
    } finally { openingHistoryLink = false; }
  };

  const openActions = (event) => {
    const trigger = event?.currentTarget;
    const anchor = trigger?.v2DesktopAnchor || (trigger?.matches?.('button') && trigger.getBoundingClientRect().width > 0 ? trigger : null);
    if (!capabilities.settings) return;
    const source = syncCurrent();
    const paymentState = getRecordPaymentState(source);
    const cancelled = source.status === 'cancelled';
    const showHistory = !qTools && capabilities.personHistory;
    const showHistoryLink = capabilities.contactIdentity && capabilities.personHistory && !readOnlyHistory && missingHistoricalContact(source);
    const showNotes = qTools && capabilities.notes && hasNotesForTarget('record', source.id);
    if (anchor) anchor.dataset.v2AnchorWidth = paymentState.hasPayments ? '260' : '156';
    const recordColumn = recordActionsColumn('Запись',
      button('Изменить', { variant: 'secondary', data: 'data-record-view-correct aria-haspopup="dialog" data-v2-nested-picker data-v2-anchor-width="260"', aria: 'Изменить запись', disabled: cancelled }) +
      button('Отменить', { variant: 'secondary', className: 'ui-action-delete-text', data: 'data-record-view-cancel', aria: 'Отменить запись', disabled: cancelled }),
    );
    const paymentColumn = paymentState.hasPayments ? recordActionsColumn('Оплата',
      button('Изменить', { variant: 'secondary', data: 'data-record-payment-correct', aria: 'Изменить платёж' }) +
      button('Возврат', { variant: 'secondary', className: 'ui-action-delete-text', data: 'data-record-payment-refund', aria: 'Возврат оплаты' }),
    ) : '';
    const more = (showNotes ? button('Заметки', { variant: 'secondary', data: 'data-record-view-notes' }) : '') +
      (showHistory ? button('История', { variant: 'secondary', data: 'data-record-view-history' }) : '') +
      (showHistoryLink ? button('Связать историю', { variant: 'secondary', data: 'data-record-view-history-link' }) : '');
    let menu = (paymentColumn
      ? twoColumnLayout(recordColumn, paymentColumn, { ariaLabel: 'Действия записи и оплаты' })
      : recordColumn) + (more ? '<div class="people-action-menu">'+more+'</div>' : '');
    // Keep Delete a distinct button regardless of payment status.
    menu += '<div class="record-payment-menu-footer">' +
      button('Удалить', {
        variant: 'delete-outline', className: 'ui-button--content-width',
        aria: paymentState.hasPayments ? 'Удалить запись и оплату' : 'Удалить запись',
        data: 'data-record-view-delete',
      }) + '</div>';
    const actions = mountModal(anchor || document.body, modal(menu,
      { variant: 'x', surface: 'app', ...(qTools ? { title: 'Действия', xRole: 'action', className: 'people-action-popup record-view-actions-popup' } : {}) },
    ));
    if (!actions) return;
    if (paymentState.hasPayments) bindRecordPaymentActions(actions, source, () => { syncCurrent(); refreshDiscount(); });

    const changeRecord = actions.querySelector('[data-record-view-correct]');
    let movePicker = null;
    changeRecord?.addEventListener('click', () => {
      if (movePicker?.isConnected) {
        movePicker.v2Close?.();
        return;
      }
      const choices = [
        ['Дата', 'date'], ['Время', 'time'],
        ['Рабочее пространство', 'workplace'], ['Клиент', 'person'],
      ].map(([label, target]) => button(label, {
        variant: 'secondary', data: 'data-record-move-target="' + target + '"', disabled: target === 'person',
      })).join('');
      const picker = mountModal(changeRecord, modal(
        '<div class="people-action-menu" data-record-move-menu>' + choices + '</div>',
        { variant: 'x', surface: 'app', xRole: 'picker', className: 'people-action-popup record-move-popup' },
      ));
      if (!picker) return;
      movePicker = picker;
      picker.addEventListener('click', event => {
        const option = event.target.closest('[data-record-move-target]:not(:disabled)');
        if (!option) return;
        picker.v2Close?.();
        actions.v2Close?.();
        void openCorrection('', option.dataset.recordMoveTarget);
      });
    });

    actions.querySelector('[data-record-view-cancel]')?.addEventListener('click', () => {
      actions.v2Close?.();
      confirmCancel(source);
    });

    actions.querySelector('[data-record-view-delete]')?.addEventListener('click', () => {
      actions.v2Close?.();
      confirmDelete(source);
    });

    actions.querySelector('[data-record-view-history]')?.addEventListener('click', () => {
      actions.v2Close?.();
      void openHistory(source);
    });
    actions.querySelector('[data-record-view-history-link]')?.addEventListener('click', () => {
      actions.v2Close?.();
      void openHistoryLink(source);
    });
    actions.querySelector('[data-record-view-notes]')?.addEventListener('click', () => {
      actions.v2Close?.();
      openRecordNotes();
    });
  };

  const onProcedureSaved = async (saved, { confirmed = false } = {}) => {
    currentRecord = saved;
    render();
    if (confirmed) return true;
    try {
      await persistAndRefresh();
      render();
    } catch (error) {
      await refreshRecordsFromServer().catch(() => null);
      syncCurrent();
      render();
      openNotice({ title: 'Не удалось сохранить', message: String(error?.message || 'Сервер не подтвердил изменения.') });
      return false;
    }
    return true;
  };

  const openServiceMenu = () => {
    if (!capabilities.procedureSettings) return;
    const source = syncCurrent();
    if (source.status === 'cancelled' || readOnlyHistory) return;
    const durationOnly = source.completed || getRecordPaymentState(source).hasPayments;
    const procedures = Array.isArray(source.procedures) ? source.procedures : [];
    const settlement = resolveRecordSettlement(source);
    const byId = new Map((Array.isArray(settlement?.items) ? settlement.items : [])
      .filter((item) => String(item?.sourceType || 'procedure') === 'procedure')
      .map((item) => [String(item?.sourceId || ''), item]));
    const rows = procedures.map((procedure, index) => v2ListEntry({
      title: String(procedure?.name || 'Услуга'),
      subtitle: durationText(Number(procedure?.duration) || 0),
      rightTop: discountStatus === 'ready' ? formatMoney(byId.get(String(procedure?.id || ''))?.price ?? procedure?.cost ?? 0) : '—',
      initial: String(procedure?.name || 'У').slice(0, 1).toUpperCase(),
      data: `data-record-view-service-index="${index}"`,
      aria: `Корректировать услугу ${String(procedure?.name || 'Услуга')}`,
    }));
    const menu = mountModal(document.body, modal(
      (rows.length ? v2ListEntries(rows) : emptyState('Услуги пока не выбраны'))
        + (durationOnly ? '' : actionBlock(button('Добавить услугу', { data: 'data-record-view-add-service' }))),
      { variant: 'x', surface: 'app', title: 'Услуги' },
    ));
    if (!menu) return;
    menu.querySelectorAll('[data-record-view-service-index]').forEach((node) => node.addEventListener('click', () => {
      const procedure = procedures[Number(node.dataset.recordViewServiceIndex)];
      if (!procedure?.id) return;
      menu.v2Close?.();
      void openProcedureAdjustment(syncCurrent(), procedure.id, { onSaved: onProcedureSaved })
        .catch((error) => openNotice({ title: 'Услуга', message: String(error?.message || 'Не удалось открыть услугу.') }));
    }));
    menu.querySelector('[data-record-view-add-service]')?.addEventListener('click', () => {
      menu.v2Close?.();
      void openCorrection('procedures');
    });
  };

  const repeatRecord = () => {
    const source = syncCurrent();
    const selectedIds = new Set((Array.isArray(source?.procedures) ? source.procedures : [])
      .map((item) => String(item?.id || '')).filter(Boolean));
    // Repeat the service selection, not an obsolete historic price snapshot.
    // The existing Record owner resolves the current price and availability.
    const selected = proceduresForWorkplace(getProcedures(), source.workplaceId)
      .filter((item) => selectedIds.has(String(item?.id || '')))
      .map((item) => ({
        id: String(item.id),
        name: String(item.name || ''),
        duration: procedureDurationForWorkplace(item, source.workplaceId),
        cost: procedureCostForWorkplace(item, source.workplaceId),
        raw: item,
      }));
    void openPersonRecordCreation({
      person: source.person,
      workplaceId: source.workplaceId,
      procedures: selected,
    }).then((owner) => {
      if (owner) layer.v2Close?.();
    }).catch((error) => openNotice({
      title: 'Повторить запись',
      message: String(error?.message || 'Не удалось открыть повторную запись.'),
    }));
  };

  if (capabilities.settings) bindRecordSettings(layer, openActions);

  const scheduleStartRender = (source) => {
    if (startTimer) clearTimeout(startTimer);
    startTimer = null;
    const start = appointmentStart(source);
    const zone=recordWorkplaceTimeZone(source),day=String(source?.date||'').slice(0,10);
    const transitions=[start,zonedDateTimeToDate(day+'T00:00:00',zone),zonedDateTimeToDate(shiftTimeDateKey(day,1)+'T00:00:00',zone)]
      .filter(at=>at&&Number.isFinite(at.getTime())&&at.getTime()>Date.now());
    if(!transitions.length)return;
    const delay=Math.min(...transitions.map(at=>at.getTime()))-Date.now();
    startTimer = setTimeout(() => {
      startTimer = null;
      if (layer.isConnected) render();
    }, Math.min(delay + 50, 2147483647));
  };

  const render = () => {
    const source = syncCurrent();
    scheduleStartRender(source);
    const person = personDisplay(source.person || {});
    const procedures = Array.isArray(source.procedures) ? source.procedures : [];
    const payment = readOnlyHistory
      ? { hasPayments: false, fullyPaid: false, partiallyPaid: false, remaining: 0 }
      : getRecordPaymentState(source);
    const settlement = readOnlyHistory
      ? { items: [], serviceTotal: 0, planTotal: 0 }
      : resolveRecordSettlement(source);
    const settlementByProcedure = new Map((Array.isArray(settlement?.items) ? settlement.items : [])
      .filter((item) => String(item?.sourceType || 'procedure') === 'procedure')
      .map((item) => [String(item?.sourceId || ''), item]));
    const personKey = String(source?.person?.key || source?.person?.id || '').trim();
    const discountReady = discountStatus === 'ready';
    const settlementReady = discountReady || payment.hasPayments;
    const programs = capabilities.loyaltyProgram && !readOnlyHistory && discountReady
      ? getRecordProgramOptions(personKey,source.date).sort((left, right) => Number(right.type === 'deposit') - Number(left.type === 'deposit'))
      : [];
    const programLabel = (program) => {
      const name = String(program?.name || 'Депозит');
      return program?.type === 'deposit' && program.balance != null
        ? `${name}: ${formatMoney(program.balance)}`
        : name;
    };
    const storedProgramKey = String(source?.loyaltyProgram?.key || '');
    const selectedProgramKey = programs.find((item) => item.key === storedProgramKey)?.key || programs[0]?.key || '';
    const programSelector = !programs.length ? ''
      : payment.hasPayments || source.status === 'cancelled'
        ? field({ label: 'Программа', value: programLabel(programs.find((item) => item.key === selectedProgramKey)), readonly: true })
        : select({
          label: 'Программа',
          name: 'recordLoyaltyProgram',
          value: selectedProgramKey,
          options: programs.map((item) => {
            const label = programLabel(item);
            const amount = item.type === 'deposit' && item.balance != null ? formatMoney(item.balance) : '';
            const name = String(item.name || 'Депозит');
            const split = Boolean(amount) && label.length > 25;
            return { value: item.key, label: split ? `${name}:` : label, meta: split ? amount : item.typeLabel };
          }),
          data: 'data-record-view-program',
          aria: 'Выбрать программу записи',
        });
    const discountLabel = readOnlyHistory || !settlementReady ? '' : settlementDiscountLabel(settlement);
    const fromMinutes = timeMinutes(source.from);
    const toMinutes = timeMinutes(source.to);
    const appointmentMinutes = fromMinutes != null && toMinutes != null && toMinutes > fromMinutes
      ? toMinutes - fromMinutes
      : procedures.reduce((sum, item) => sum + (Number(item?.duration) || 0), 0);
    const contactDisplay = capabilities.contactIdentity ? recordPersonDisplay(source) : professionalDisplay;
    const identity = capabilities.contactIdentity
      ? contactDisplay.title
      : [String(professionalDisplay.uei || '').trim(), professionalDisplay.name].filter(Boolean).join(' ');
    const card = recordConfirmationMiniCard({
      viewer: true,
      serviceSettings: capabilities.procedureSettings && source.status !== 'cancelled' && !readOnlyHistory,
      repeat: capabilities.contactIdentity && !readOnlyHistory,
      workplace: workplaceName(source.workplaceId),
      contactDiscount: '',
      date: formatDate(source.date),
      period: `${source.from || ''}–${source.to || ''}`,
      startTime: String(source.from || '').trim(),
      endTime: String(source.to || '').trim(),
      identity,
      phone: capabilities.contactIdentity ? (person.phone || contactDisplay.phone || '') : professionalDisplay.phone,
      duration: durationText(appointmentMinutes),
      discountMoney: discountLabel,
      paid: !readOnlyHistory && payment.paidTotal > 0.009 ? formatMoney(payment.paidTotal) : '',
      total: readOnlyHistory || !settlementReady ? '—' : formatMoney(settlement?.planTotal),
      procedures: [
        ...procedures.map((item) => {
          const financeItem = settlementByProcedure.get(String(item?.id || ''));
          return {
            name: item?.name || 'Услуга',
            durationText: durationText(Number(item?.duration) || 0),
            right: readOnlyHistory
              ? (item?.cost !== '' && item?.cost != null ? formatMoney(item.cost) : '—')
              : !settlementReady ? '—' : formatMoney(financeItem?.price ?? item?.cost ?? 0),
          };
        }),
      ],
    });

    const started = hasAppointmentStarted(source);
    const effectiveAttendance = normalizedAttendance(source.attendance) || (started ? 'arrived' : '');
    const confirmedControl = `<div class="segment-control segment-control--one" role="group" aria-label="Подтверждение записи">
      <button type="button" class="${payment.fullyPaid || source.confirmed ? 'is-active' : ''}" aria-pressed="${payment.fullyPaid || Boolean(source.confirmed)}" data-record-view-confirmed${payment.fullyPaid ? ' disabled' : ''}>Подтвердил</button>
    </div>`;
    const attendanceControl = `<div class="segment-control segment-control--two-equal" role="group" aria-label="Посещение записи">
      <button type="button" class="${effectiveAttendance === 'arrived' ? 'is-active' : ''}" aria-pressed="${effectiveAttendance === 'arrived'}" data-record-view-attendance="arrived"${!started ? ' disabled' : ''}>Пришел</button>
      <button type="button" class="${effectiveAttendance === 'no-show' ? 'is-active' : ''}" aria-pressed="${effectiveAttendance === 'no-show'}" data-record-view-attendance="no-show"${!started ? ' disabled' : ''}>Не пришел</button>
    </div>`;
    const statusControls = [
      capabilities.confirmation ? confirmedControl : '',
      capabilities.attendance ? attendanceControl : '',
    ].filter(Boolean);
    const cancelled = source.status === 'cancelled';
    const canOpenConsumables = capabilities.consumables && !readOnlyHistory && !cancelled && procedures.length > 0;
    const canOpenSale = capabilities.sale && !cancelled && !readOnlyHistory;
    const canAssignProgram = capabilities.loyaltyProgram && !cancelled && !readOnlyHistory
      && Boolean(personKey) && personProgramActionTypes().length > 0;
    const programAction = canAssignProgram ? button(PROGRAMS_ICON, {
      variant: 'secondary', data: 'data-record-assign-program title="Программы" aria-haspopup="dialog"', aria: 'Программы',
    }) : '';
    const tipsOnlyAvailable = !cancelled && !readOnlyHistory && canAcceptRecordTips(source, payment);
    const paymentSummary=recordPaymentButtonSummary(payment);
    const paymentStateLabel=`${paymentSummary.label}: ${formatMoney(paymentSummary.amount)}`;
    const paymentClass=[qTools?'ui-button--content-width':'',payment.tipsTotal>0.009?'record-payment-button--has-tips':''].filter(Boolean).join(' ');
    const paymentAria=payment.tipsTotal>0.009?`${paymentStateLabel}, есть Tips`:paymentStateLabel;
    const paymentControl=readOnlyHistory?'':cancelled?button('Отменена',{disabled:true,className:paymentClass})
      :payment.fullyPaid&&(!tipsOnlyAvailable||!discountReady)?button(paymentStateLabel,{disabled:true,className:paymentClass,aria:paymentAria})
      :!discountReady?button(discountStatus==='loading'?'Проверяем скидку…':'Повторить проверку',{
        data:'data-record-view-retry-discount',disabled:discountStatus==='loading',className:paymentClass,
      }):button(paymentStateLabel,{
        data:capabilities.payment?'data-record-view-payment':'',
        disabled:!capabilities.payment,className:paymentClass,aria:paymentAria,
      });
    if (qTools) {
      // The shared full-size pictogram buttons retain their 36px geometry.
      const controls = [
        capabilities.personHistory ? button(HISTORY_ICON, { variant: 'secondary', data: 'data-record-view-history title="История"', aria: 'История', disabled: !personKey }) : '',
        programAction,
        capabilities.sale ? button(SALE_ICON, { variant: 'secondary', data: 'data-record-view-sale title="Продажа"', aria: 'Продажа', disabled: !canOpenSale }) : '',
        capabilities.consumables ? button(CONSUMABLES_ICON, { variant: 'secondary', data: 'data-record-view-consumables title="Расходники"', aria: 'Расходники', disabled: !canOpenConsumables }) : '',
        button(OPERATIONS_MENU_ICON, { data: 'data-record-view-actions aria-haspopup="dialog" title="Действия"', aria: 'Действия' }),
      ].filter(Boolean).join('');
      const [toolbarRow] = setRecordHeaderRows(layer, [
        `<div class="ui-header-actions" data-record-view-toolbar data-v2-layer-gesture-ignore>${controls}</div>`,
      ]);
      const headerContent = recordQHeaderHost(layer);
      const header = headerContent?.parentElement;
      header?.querySelector('[data-record-view-payment-header]')?.remove();
      if (paymentControl) header?.insertAdjacentHTML('beforeend',
        `<div data-v2-q-navigation-action data-record-view-payment-header data-v2-layer-gesture-ignore>${paymentControl}</div>`);
      const paymentRow = header?.querySelector('[data-record-view-payment-header]');
      syncQHeader = () => {
        if (!toolbarRow || !paymentRow) return;
        const desktop = Boolean(qWorkspace && desktopViewport?.matches);
        // Desktop keeps its close row above the two standard Q action rows.
        // On mobile the payment control stays alongside the back arrow.
        toolbarRow.toggleAttribute('data-desktop-q-secondary-tools', desktop);
        paymentRow.toggleAttribute('data-v2-q-navigation-action', !desktop);
        paymentRow.classList.toggle('ui-header-actions', desktop);
        if (desktop && paymentRow.parentElement !== headerContent) toolbarRow.before(paymentRow);
        if (!desktop && paymentRow.parentElement !== header) header.append(paymentRow);
      };
      syncQHeader();
      layer.querySelector('[data-record-view-history]')?.addEventListener('click', () => void openHistory());
      layer.querySelector('[data-record-view-actions]')?.addEventListener('click', openActions);
    } else {
      setRecordHeaderRows(layer, statusControls);
    }
    root.innerHTML = `<div class="record-screen record-screen--state-view record-screen--record-view">
      ${card}
      ${qTools && statusControls.length ? '<div class="record-status-controls">'+statusControls.join('')+'</div>' : ''}
      ${!qTools && canOpenConsumables ? recordConsumablesSticker(source, payment) : ''}
      ${programSelector}
      ${!discountReady ? '<p class="ui-list__secondary" role="status">'+(payment.hasPayments ? (discountStatus === 'loading' ? 'Обновляем остаток депозита…' : 'Не удалось обновить остаток депозита.') : (discountStatus === 'loading' ? 'Проверяем условия скидки…' : 'Не удалось проверить скидку. Оплата недоступна до проверки.'))+'</p>' : ''}
      ${readOnlyHistory ? '' : actionBlock([
        !qTools ? programAction : '',
        !qTools && canOpenSale ? button('Продажа', { variant: 'secondary', data: 'data-record-view-sale' }) : '',
        !qTools && capabilities.notes && hasNotesForTarget('record', source.id)
          ? button('Заметки', { variant: 'secondary', data: 'data-record-view-notes' })
          : '',
        qTools ? '' : paymentControl,
        payment.fullyPaid && discountStatus === 'error' ? button('Повторить проверку', { data: 'data-record-view-retry-discount', variant: 'secondary' }) : '',
      ].filter(Boolean).join(''))}
    </div>`;

    layer.querySelectorAll('[data-record-view-retry-discount]').forEach(control=>control.addEventListener('click',refreshDiscount));
    root.querySelector('[data-record-view-program]')?.addEventListener('change', async (event) => {
      const selector = event.currentTarget;
      if (selector.disabled) return;
      const latest = syncCurrent();
      if (getRecordPaymentState(latest).hasPayments || latest.status === 'cancelled') {
        openNotice({ message: 'Программу оплаченной или отменённой записи изменять нельзя.' });
        render();
        return;
      }
      const nextProgram = programs.find((item) => item.key === String(selector.value || '')) || null;
      if (!nextProgram) return;
      selector.disabled = true;
      try {
        const updated = setRecordLoyaltyProgram(latest, recordProgramSelection(nextProgram));
        if (!updated) throw new Error('Не удалось изменить программу записи.');
        await persistAndRefresh();
        currentRecord = getRecord(updated.id) || updated;
        render();
      } catch (error) {
        await refreshRecordsFromServer().catch(() => null);
        syncCurrent();
        render();
        openNotice({ title: 'Не удалось сохранить', message: String(error?.message || 'Сервер не подтвердил выбор программы.') });
      } finally {
        if (selector.isConnected) selector.disabled = false;
      }
    });

    root.querySelector('[data-record-view-service-settings]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      openServiceMenu();
    });
    root.querySelector('[data-record-view-service-settings]')?.addEventListener('keydown', (event) => event.stopPropagation());
    root.querySelector('[data-record-view-repeat]')?.addEventListener('click', (event) => {
      event.stopPropagation();
      repeatRecord();
    });
    root.querySelector('[data-record-view-repeat]')?.addEventListener('keydown', (event) => event.stopPropagation());

    const reportCard = root.querySelector('.record-confirmation-view__card');
    if (capabilities.zReport && discountReady) {
      reportCard?.setAttribute('role', 'button');
      reportCard?.setAttribute('tabindex', '0');
      reportCard?.setAttribute('aria-label', 'Z-отчёт записи');
      reportCard?.addEventListener('click', (event) => {
        const action = event.target.closest?.('button,select,input,[role="button"]');
        if (action && action !== reportCard && reportCard.contains(action)) return;
        openRecordZReport(syncCurrent());
      });
      reportCard?.addEventListener('keydown', (event) => {
        if (event.target !== reportCard || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        openRecordZReport(syncCurrent());
      });
    }
    root.querySelector('[data-record-view-notes]')?.addEventListener('click', openRecordNotes);
    layer.querySelector('[data-record-view-consumables]')?.addEventListener('click', () => {
      if (!capabilities.consumables) return;
      void openRecordConsumables(syncCurrent(), { onSaved: async () => {
        await refreshRecordsFromServer();
        syncCurrent();
        render();
      } }).catch(error => openNotice({ title: 'Расходники', message: String(error?.message || 'Не удалось открыть расходники.') }));
    });
    layer.querySelector('[data-record-assign-program]')?.addEventListener('click', () => {
      const latest = syncCurrent();
      if (!canAssignProgram || latest.status === 'cancelled') return;
      openPersonProgramActions(layer, historyPerson(latest), {
        assignOnly: true,
        onChanged: () => { if (layer.isConnected) refreshDiscount(); },
      });
    });
    layer.querySelector('[data-record-view-sale]')?.addEventListener('click', () => {
      if (!canOpenSale || openingSale) return;
      openingSale = true;
      void openRecordSale(syncCurrent(), {
        canOpen: () => layer.isConnected,
        onSaved: (saved, { financeRefreshError = null } = {}) => {
          currentRecord = saved;
          if (!layer.isConnected) return;
          render();
          if (financeRefreshError) openNotice({ title: 'Товар сохранён', message: 'Не удалось обновить сумму к оплате. Откройте запись заново.' });
        },
      }).catch(error => {
        if (layer.isConnected) openNotice({ title: 'Продажа', message: String(error?.message || 'Не удалось открыть продажу.') });
      }).finally(() => { openingSale = false; });
    });
    layer.querySelector('[data-record-view-payment]')?.addEventListener('click', () => {
      if (!capabilities.payment) return;
      openRecordPayment(syncCurrent(), {
        onCompleted: () => {
          syncCurrent();
          refreshDiscount();
          // Finance acknowledges payment and Core posts the existing stock
          // movement together. Refresh the Record/Inventory owners, rather
          // than guessing that payment created a movement on the client.
          if (currentRecord.consumableTemplates?.length) {
            void refreshRecordsFromServer().then(async () => {
              syncCurrent();
              if (layer.isConnected) render();
              if (currentRecord.consumablesPosted === true) {
                const { loadInventory } = await import('../inventory/service.js');
                await loadInventory();
              }
            }).catch(() => null);
          }
        },
      });
    });

    layer.querySelector('[data-record-view-confirmed]')?.addEventListener('click', () => {
      if (!capabilities.confirmation || payment.fullyPaid) return;
      persistStatus(
        () => setRecordConfirmed(source.id, !Boolean(source.confirmed)),
        'Сервер не подтвердил изменение статуса.',
      );
    });
    layer.querySelectorAll('[data-record-view-attendance]').forEach((node) => node.addEventListener('click', () => {
      if (!capabilities.attendance || !hasAppointmentStarted(source)) return;
      const next = normalizedAttendance(node.dataset.recordViewAttendance);
      const current = normalizedAttendance(source.attendance) || 'arrived';
      if (!next || next === current) return;
      persistStatus(
        () => setRecordAttendance(source.id, next),
        'Сервер не подтвердил изменение посещения.',
      );
    }));

    layer.dataset.recordViewContext = capabilities === RECORD_VIEW_CAPABILITIES.account ? 'account' : 'professional';
    layer.dataset.recordViewPaymentState = payment.fullyPaid ? 'paid' : payment.partiallyPaid ? 'partial' : 'unpaid';
  };

  // A discount request may fail independently of the already loaded Record.
  // Keep the record usable; do not present unverified money or allow payment.
  function refreshDiscount() {
    const personKey = String(currentRecord?.person?.key || currentRecord?.person?.id || '').trim();
    if (readOnlyHistory || !personKey) { discountStatus = 'ready'; if (layer.isConnected) render(); return; }
    discountStatus = 'loading';
    if (layer.isConnected) render();
    void listPersonDeposits(personKey,currentRecord?.date).then(() => {
      discountStatus = 'ready';
      if (layer.isConnected) render();
    }).catch(() => {
      discountStatus = 'error';
      if (layer.isConnected) render();
    });
  }
  refreshDiscount();
  return layer;
}
