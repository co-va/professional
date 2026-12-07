import {
  actionBlock,
  button,
  datePicker,
  emptyState,
  field,
  initDatePickers,
  initPaymentMethods,
  modal,
  mountModal,
  openNotice,
  paymentMethods,
  recordQHeaderHost,
  select,
  twoColumnLayout,
  workspaceHeaderContext,
  escapeHtml,
  v2ListEntry,
  v2ListEntries,
} from '../../ui/ui.js';
import {
  correctFinanceOperation,
  getRecordPaymentState,
  getRefundsForPayment,
  recordPaymentIncome,
  refreshFinanceState,
  recordRefundExpense,
  resolveRecordSettlement,
  saveSettlementSnapshot,
} from '../finance/index.js';
import { isActiveDepositAssignment, listPersonDeposits } from '../loyalty/deposit/data.js';
import { selectedRecordDepositId } from '../loyalty/record-program.js';
import { loadPersonalAccount } from '../loyalty/personal-account/data.js';
import { workplaceForId } from '../workplace-time.js';
import { normalizeWorkplaceTimeZone, zonedDateTimeParts, zonedDateTimeToDate, zonedIntervalMoment } from '../time/index.js';
import { getAllPeople } from '../people/data.js';
import { personDisplay } from '../people/presentation.js';
import { completeRecord, getRecord, refreshRecordsFromServer } from '../record/index.js';
import { flushBusinessPersistence } from '../business-persistence.js';
import { loadWalletCatalog } from '../runtime/auxiliary-state.js';
import { getProfile } from '../profile/data.js';
import { readOnlyReceipt } from '../../ui/receipt/index.js';
import { calculateSettlement, financialMoney } from '../finance/rules.js';
import { supportsFinancePrepayment, recordPaymentTiming, recordPaymentPresentation, canOpenRecordPrepayment } from '../finance/prepayment-model.js';

const money = (value) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(value || 0)).replaceAll('\u00a0', ' ')} ₽`;
const paymentInFlightRecords = new Set();
const paymentEntryOpeningRecords = new Set();

function personForRecord(record) {
  const source = record?.person || {};
  const people = getAllPeople();
  return people.find((item) => String(item?.key ?? '') === String(source?.key ?? ''))
    || people.find((item) => String(item?.id ?? '') === String(source?.id ?? ''))
    || source;
}

function settlementForRecord(record) {
  return resolveRecordSettlement(record);
}

function paymentStateForRecord(record) {
  return getRecordPaymentState(record);
}

// A fully discounted service is settled at 0 ₽, but may still receive tips.
// Never reopen an already posted payment or change the settled service amount.
export function canAcceptRecordTips(record, state = paymentStateForRecord(record)) {
  if (!record?.id || state?.hasPayments) return false;
  const settlement = settlementForRecord(record);
  return Number(settlement?.serviceTotal || 0) > 0.009
    && Number(settlement?.planTotal || 0) <= 0.009;
}

async function persistRecordCompletion(record) {
  const current = getRecord(record?.id) || record;
  const completed = completeRecord(current?.id);
  if (!completed) return null;
  await flushBusinessPersistence();
  await refreshRecordsFromServer();
  return getRecord(current.id) || completed;
}


function workplaceName(id) {
  const workplace = workplaceForId(id);
  return workplace?.name || workplace?.title || 'Рабочее пространство';
}

function paymentWorkplaceTimeZone(paymentOrRecord = null) {
  const sourceRecordId = String(paymentOrRecord?.source?.type || '') === 'record'
    ? String(paymentOrRecord?.source?.id || '')
    : String(paymentOrRecord?.id || '');
  const record = sourceRecordId ? (getRecord(sourceRecordId) || paymentOrRecord) : paymentOrRecord;
  const workplace = workplaceForId(record?.workplaceId);
  return normalizeWorkplaceTimeZone(workplace?.timeZone || '');
}

function occurredAtForDate(dateValue, paymentOrRecord = null, reference = new Date()) {
  const source = reference instanceof Date ? reference : new Date(reference);
  const safe = Number.isFinite(source.getTime()) ? source : new Date();
  if (!dateValue) return safe;
  const parts = zonedDateTimeParts(safe, paymentWorkplaceTimeZone(paymentOrRecord));
  const time = /^\d{2}:\d{2}$/.test(parts.time || '') ? parts.time : '12:00';
  return zonedDateTimeToDate(`${dateValue}T${time}`, paymentWorkplaceTimeZone(paymentOrRecord));
}

function paymentDateValue(paymentOrRecord = null, reference = null) {
  const value = reference || paymentOrRecord?.occurredAt || paymentOrRecord?.paidAt || '';
  if (!value) return '';
  return zonedDateTimeParts(value, paymentWorkplaceTimeZone(paymentOrRecord)).date || '';
}

function recordServiceOccurredAt(record) {
  // A Record ending after midnight belongs to the following calendar day.
  // Use the same Time-owned interval instant as Day, List and Finance.
  return zonedIntervalMoment(record, 'to', paymentWorkplaceTimeZone(record));
}

function recordPerson(record) {
  const current = personForRecord(record);
  const display = personDisplay(current);
  return {
    key: String(current?.key || current?.id || ''),
    uei: display.uei || '',
    name: display.name || '',
  };
}

function paymentAllocations(payment) {
  if (Array.isArray(payment?.allocations) && payment.allocations.length) return payment.allocations.map((item) => ({ ...item }));
  if (payment?.walletId) return [{ walletId: payment.walletId, walletName: payment.walletName || '', amount: Number(payment.total || 0) }];
  return [];
}

function paymentDepositAllocations(payment) {
  return Array.isArray(payment?.depositAllocations) ? payment.depositAllocations.map((item) => ({ ...item })) : [];
}

function paymentOwnerA() {
  const profile = getProfile();
  const initials = [profile?.name, profile?.surname]
    .filter(Boolean)
    .map((value) => String(value).trim().charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return {
    kind: 'avatar',
    label: 'Оплата',
    image: String(profile?.photo || ''),
    imagePosition: `${Number(profile?.photoCropX ?? 50)}% ${Number(profile?.photoCropY ?? 50)}%`,
    initials,
    disabled: true,
    aria: 'Оплата',
  };
}

function recordChatKeys(record) {
  return [...new Set((Array.isArray(record?.group?.participants) ? record.group.participants : [])
    .map((person) => String(person?.key || person?.id || '').trim())
    .filter(Boolean))];
}

function paymentChatContext(record) {
  const groupPersonKeys = recordChatKeys(record);
  return {
    d: { kind: 'chat', data: 'data-record-payment-chat', aria: groupPersonKeys.length > 1 ? 'Чат группы' : 'Чат' },
    hideD: false,
  };
}

function blankPaymentContext(record, title = 'Оплата') {
  return workspaceHeaderContext({ title, a: paymentOwnerA(), ...paymentChatContext(record) });
}

function bindPaymentChat(layer, record) {
  layer.querySelector('[data-record-payment-chat]')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('professional:record-chat-request', {
      detail: { personKey: String(record?.person?.key || ''), personKeys: recordChatKeys(record) },
    }));
  });
}

function mountPaymentQ(record, {
  title = 'Оплата',
  className = '',
  hostData = 'data-record-payment-q-host',
} = {}) {
  const layer = mountModal(document.body, modal(
    `${blankPaymentContext(record, title)}<div class="record-screen record-screen--state-view" ${hostData}></div>`,
    { variant: 'q', surface: 'app', title, className },
  ));
  if (!layer) return null;
  bindPaymentChat(layer, record);
  return layer;
}

async function depositsForRecord(record, payment = null, verifiedPersonDeposits = null) {
  const selectedDepositId = selectedRecordDepositId(record);
  const current = paymentDepositAllocations(payment);
  const currentIds = new Set(current.map((item) => String(item?.depositId || '')).filter(Boolean));

  const person = personForRecord(record);
  const key = String(person?.key || person?.id || '');
  if (!key) return [];
  const deposits = Array.isArray(verifiedPersonDeposits) ? verifiedPersonDeposits : await listPersonDeposits(key,record?.date);
  // A person's server-backed deposit is an available source of money even when
  // the Record has no explicit loyaltyProgram selection. Price rules remain in
  // the server-owned Settlement, never in this source picker.
  const allowedIds = new Set([
    ...currentIds,
    ...deposits.filter((item) => isActiveDepositAssignment(item,record?.date))
      .map((item) => String(item?.depositId || item?.id || '')),
  ]);
  const scoped = deposits.filter((item) => allowedIds.has(String(item?.depositId || item?.id || '')))
    .sort((left, right) => Number(String(right?.depositId || right?.id || '') === selectedDepositId)
      - Number(String(left?.depositId || left?.id || '') === selectedDepositId));
  const used = new Map(current.map((item) => [String(item.depositId || ''), Number(item.amount || 0)]));
  return scoped.map((item) => ({
    ...item,
    // "availableAt" belongs to the visit date; "balance" is current
    // and can be zero for a deposit that expired after the historic visit.
    balance: Number(item.availableAt ?? item.balance ?? 0) + Number(used.get(String(item.depositId || '')) || 0),
  }));
}

async function personalAccountForRecord(record, settlement, due) {
  const person = personForRecord(record);
  const key = String(person?.key || person?.id || '').trim();
  if (!key) return null;
  const account = await loadPersonalAccount(key).catch(() => null);
  if (!account) return null;
  const balance = Math.max(0, Number(account?.balance || 0));
  const spendLimitPercent = Math.max(0, Math.min(100, Number(account?.spendLimitPercent ?? 100) || 0));
  const alreadyUsed = (Array.isArray(account?.movements) ? account.movements : [])
    .filter((item) => String(item?.kind || '') === 'payment'
      && String(item?.direction || '').toUpperCase() === 'OUT'
      && String(item?.sourceType || '') === 'record'
      && String(item?.sourceId || '') === String(record?.id || ''))
    .reduce((sum, item) => sum + Math.max(0, Number(item?.amount || 0)), 0);
  const limit = Math.max(0, Number(settlement?.planTotal || 0)) * spendLimitPercent / 100;
  const availableAmount = Math.min(balance, Math.max(0, limit - alreadyUsed), Math.max(0, Number(due || 0)));
  return { ...account, personKey: key, balance, spendLimitPercent, availableAmount };
}

// Retry only transient read aborts; never pay from unverified cached prices.
async function loadVerifiedPaymentSource(read, label) {
  try {
    return await read();
  } catch (error) {
    const message = String(error?.message || error || '');
    const aborted = error?.name === 'AbortError'
      || error?.name === 'TimeoutError'
      || /fetch is aborted|aborted|timed out|timeout/i.test(message);
    if (!aborted) throw new Error(`${label}: ${message}`);
    try {
      return await read();
    } catch (retryError) {
      throw new Error(`${label}: ${String(retryError?.message || retryError || '')}`);
    }
  }
}

async function openPaymentEntry(record, onCompleted = () => {}, inlineHost = null, headerSubmit = null, onInlineReset = () => {}) {
  const current = getRecord(record?.id) || record;
  if (!current?.id) return null;
  const recordId = String(current.id);
  if (paymentInFlightRecords.has(recordId) || paymentEntryOpeningRecords.has(recordId)) return null;
  paymentEntryOpeningRecords.add(recordId);

  // The X opens immediately. Before displaying ANY payable amount or making
  // a payment, verify current assigned deposit conditions with the server.
  // A cold/stale cache must not let a 20% program silently become a 0% bill.
  const layer = inlineHost || mountModal(document.body, modal(
    `<div class="compact-form record-payment-entry-x" data-record-payment-entry-host>
      ${emptyState('Оплата', 'Загружаем источники оплаты и проверяем условия скидки…')}
    </div>`,
    { variant: 'x', surface: 'app', title: 'Оплата', className: 'modal--form-sheet' },
  ));
  if (!layer) {
    paymentEntryOpeningRecords.delete(recordId);
    return null;
  }

  if (inlineHost) {
    inlineHost.hidden = false;
    delete inlineHost.dataset.paymentEntryRetry;
    if (headerSubmit) {
      headerSubmit.textContent = 'Оплатить';
      headerSubmit.setAttribute('aria-label', 'Оплатить');
      headerSubmit.setAttribute('data-record-payment-entry-submit', '');
      headerSubmit.disabled = true;
    }
    inlineHost.innerHTML = emptyState('Оплата', 'Проверяем источники оплаты…');
  }
  const entryHost = () => inlineHost || layer.querySelector('[data-record-payment-entry-host]');
  const closeEntry = () => {
    if (!inlineHost) { layer.v2Close?.(); return; }
    inlineHost.hidden = true;
    inlineHost.replaceChildren();
    onInlineReset();
  };

  let settlement = null;
  let state = null;
  let total = 0;
  let gratuityOnly = false;
  let prepayment=false,newContract=false;
  let deposits = [];
  let verifiedPersonDeposits = [];
  let personalAccount = null;
  let wallets = [];
  try {
    const key = String(personForRecord(current)?.key || personForRecord(current)?.id || '').trim();
    // A cold Journal/Record route may not have loaded Finance/Cash.
    // Resolve the actual wallet catalog before rendering any source picker.
    const refreshed=await loadVerifiedPaymentSource(()=>refreshFinanceState(),'Финансы');
    newContract=supportsFinancePrepayment(refreshed.articleCatalog);
    if(!newContract)throw new Error('Обновление Core для предоплаты ещё недоступно.');
    [wallets, verifiedPersonDeposits] = await Promise.all([
      loadVerifiedPaymentSource(() => loadWalletCatalog(), 'Кошельки'),
      key ? loadVerifiedPaymentSource(() => listPersonDeposits(key,current?.date), 'Условия скидки') : Promise.resolve([]),
    ]);
    const verifiedRecord = getRecord(recordId) || current;
    const timing=recordPaymentTiming(verifiedRecord,paymentWorkplaceTimeZone(verifiedRecord));
    if(!timing)throw new Error('Не определены дата и время записи.');
    prepayment=timing==='prepayment';
    settlement = settlementForRecord(verifiedRecord);
    state = paymentStateForRecord(verifiedRecord);
    if (state.fullyPaid && !canAcceptRecordTips(verifiedRecord, state)) {
      closeEntry();
      return layer;
    }
    total = Math.max(0, Number(settlement?.planTotal || 0) - Number(state?.paidTotal || 0));
    gratuityOnly = total <= 0.009 && Number(settlement?.serviceTotal || 0) > 0.009;
    if(prepayment&&!canOpenRecordPrepayment(verifiedRecord,state,settlement,paymentWorkplaceTimeZone(verifiedRecord)))throw new Error('Для этой записи предоплата пока недоступна.');
    [deposits, personalAccount] = gratuityOnly||prepayment
      ? [[], null]
      : await Promise.all([
        depositsForRecord(verifiedRecord, null, verifiedPersonDeposits),
        personalAccountForRecord(verifiedRecord, settlement, total),
      ]);
  } catch (error) {
    const host = entryHost();
    if (host && (!inlineHost || !inlineHost.hidden)) {
      host.innerHTML = emptyState('Не удалось проверить условия оплаты',
        String(error?.message || 'Не удалось загрузить источники или условия оплаты.'));
      if (inlineHost) {
        inlineHost.dataset.paymentEntryRetry = 'true';
        onInlineReset();
      }
    }
    return layer;
  } finally {
    paymentEntryOpeningRecords.delete(recordId);
  }

  if (!layer.isConnected || (inlineHost && (inlineHost.hidden || !headerSubmit?.isConnected))) return layer;
  const host = entryHost();
  if (!host) return layer;
  const selectedDepositId = selectedRecordDepositId(getRecord(recordId) || current);
  const defaultDeposit = deposits.find((item) => String(item?.depositId || item?.id || '') === selectedDepositId)
    || (deposits.length === 1 ? deposits[0] : null);
  const defaultDepositAmount = Math.min(Math.max(0, total), Math.max(0, Number(defaultDeposit?.balance || 0)));
  const initialDepositAllocations = !state.hasPayments && defaultDeposit && defaultDepositAmount > 0.009
    ? [{ depositId: String(defaultDeposit.depositId || defaultDeposit.id), amount: defaultDepositAmount }]
    : [];
  const presentation=recordPaymentPresentation(getRecord(recordId)||current,state,paymentWorkplaceTimeZone(current));
  host.innerHTML = `
    ${inlineHost ? '' : readOnlyReceipt({ totals: [{ label: presentation.outstandingLabel, value: money(total), strong: true }] })}
    ${paymentMethods({ wallets, deposits, personalAccount, total, showAction: false, showTotal: false, initialDepositAllocations })}
    ${inlineHost ? '' : actionBlock(button(prepayment ? 'Предоплата' : gratuityOnly ? 'Завершить' : 'Оплата', { data: 'data-record-payment-entry-submit', disabled: !gratuityOnly }))}
    ${prepayment?'<div data-record-prepayment-limit hidden role="status"></div>':''}`;

  const submit = headerSubmit || host.querySelector('[data-record-payment-entry-submit]');
  const allocationHost = host.querySelector('[data-payment-methods]');
  let allocationState = null;

  const syncPrimary = () => {
    if (!submit || paymentInFlightRecords.has(recordId)) return;
    const hasMoney = Number(allocationState?.received || 0) > 0.009;
    const canCompleteWithoutMoney = gratuityOnly && !state.fullyPaid;
    const label = canCompleteWithoutMoney && !hasMoney ? 'Завершить' : inlineHost ? 'Оплатить' : prepayment ? 'Предоплата' : 'Оплата';
    submit.textContent = label;
    submit.setAttribute('aria-label', label);
    submit.removeAttribute('aria-busy');
    submit.disabled = prepayment?!(allocationState?.valid&&allocationState.applied>0&&allocationState.remaining>0.009&&allocationState.tips<=0.009):hasMoney ? !allocationState?.valid : !canCompleteWithoutMoney;
    const limit=host.querySelector('[data-record-prepayment-limit]');
    if(limit){
      const full=hasMoney&&allocationState?.remaining<=0.009;
      limit.hidden=!full;
      limit.textContent=full?'Пока доступна только частичная предоплата. Уменьшите сумму.':'';
    }
  };

  submit?.addEventListener('click', async () => {
    if (paymentInFlightRecords.has(recordId) || inlineHost?.hidden) return;
    const selected = allocationState ? {
      ...allocationState,
      allocations: allocationState.allocations.map(item => ({ ...item })),
      depositAllocations: allocationState.depositAllocations.map(item => ({ ...item })),
    } : null;
    const hasMoney = Number(selected?.received || 0) > 0.009;
    if (hasMoney && !selected?.valid) return;
    if(prepayment&&(!hasMoney||selected.remaining<=0.009||selected.tips>0.009))return;
    if (!hasMoney && (!gratuityOnly || state.fullyPaid)) return;
    const latest = getRecord(recordId) || current;
    const latestState = paymentStateForRecord(latest);
    if (latestState.fullyPaid && !canAcceptRecordTips(latest, latestState)) {
      closeEntry();
      onCompleted?.();
      return;
    }

    submit.disabled = true;
    submit.textContent = 'Проводим…';
    submit.setAttribute('aria-busy', 'true');
    let completed = null;
    paymentInFlightRecords.add(recordId);
    if (allocationHost) allocationHost.inert = true;
    try {
      // The payment X may stay open across a program expiry or a second-device
      // edit. Recheck before committing an irreversible financial operation.
      const personKey = String(personForRecord(latest)?.key || personForRecord(latest)?.id || '').trim();
      if (personKey) await loadVerifiedPaymentSource(() => listPersonDeposits(personKey,latest?.date), 'Условия скидки');
      const checkedRecord = getRecord(recordId) || latest;
      const checkedSettlement = settlementForRecord(checkedRecord);
      const checkedPayment = paymentStateForRecord(checkedRecord);
      const checkedTiming=recordPaymentTiming(checkedRecord,paymentWorkplaceTimeZone(checkedRecord));
      if(!checkedTiming||checkedTiming!==(prepayment?'prepayment':'settlement'))throw new Error('Время записи изменилось. Закройте оплату и откройте её заново.');
      const changed = Math.abs(Number(checkedSettlement?.planTotal || 0) - Number(settlement?.planTotal || 0)) > 0.009
        || Math.abs(Number(checkedSettlement?.pricePercent || 0) - Number(settlement?.pricePercent || 0)) > 0.009
        || Math.abs(Number(checkedPayment?.paidTotal || 0) - Number(state?.paidTotal || 0)) > 0.009
        || (checkedPayment.fullyPaid && !canAcceptRecordTips(checkedRecord, checkedPayment));
      if (changed) throw new Error('Скидка или сумма оплаты изменилась. Закройте оплату и откройте её заново.');
      if (!hasMoney) {
        const saved = await saveSettlementSnapshot({ source: { type: 'record', id: latest.id }, settlement });
        if (!saved) throw new Error('Не удалось сохранить расчёт');
        completed = await persistRecordCompletion(latest);
        if (!completed) throw new Error('Не удалось завершить запись');
      } else {
        const occurredAt = new Date();
        if (!occurredAt) throw new Error('У записи отсутствует дата факта обслуживания.');
        completed = await recordPaymentIncome({
          source: { type: 'record', id: latest.id },
          workplace: workplaceName(latest.workplaceId),
          person: recordPerson(latest),
          settlement,
          allocations: selected.allocations,
          depositAllocations: selected.depositAllocations,
          personalAccountAmount: selected.personalAccountAmount,
          finalizeDebt: !prepayment&&selected.remaining > 0.009,
          maxAmount: Math.max(0, Number(settlement?.planTotal || 0) - Number(latestState?.paidTotal || 0)),
          serviceAmount: selected.applied,
          tips: selected.tips,
          paymentTiming:prepayment?'prepayment':'settlement',
          occurredAt,
        });
      }
    } catch (error) {
      openNotice({ message: String(error?.message || (hasMoney ? 'Не удалось провести оплату' : 'Не удалось завершить запись')) });
    } finally {
      if (!completed) {
        paymentInFlightRecords.delete(recordId);
        if (allocationHost) allocationHost.inert = false;
      }
    }

    if (!completed) {
      if (submit.isConnected) syncPrimary();
      return;
    }
    try {
      if(newContract)await refreshFinanceState().catch(()=>null);
      closeEntry();
      onCompleted?.(completed);
    } finally {
      paymentInFlightRecords.delete(recordId);
    }
  });

  initPaymentMethods(host.querySelector('[data-payment-methods]'), {
    onChange: (next) => { allocationState = next; syncPrimary(); },
  });
  syncPrimary();
  return layer;
}

// Explicit Preview example: no financial writes. The production financial
// command needs its own atomic Core persistence contract.
function paymentPurposePreviewEnabled(payment) {
  return location.hostname === 'professional-volokovykh.msk1.amvera.tech'
    && paymentAllocations(payment).length > 0;
}

function paymentPurposePreviewDraft(record, payment, additionalAmount) {
  const allocations = paymentAllocations(payment);
  const receipts = financialMoney(allocations.reduce((sum, row) => sum + Number(row.amount || 0), 0));
  const refunded = financialMoney(getRefundsForPayment(payment.id).reduce((sum, row) => sum + Number(row.total || 0), 0));
  const credit = Math.min(financialMoney(payment.serviceAmount), financialMoney(receipts - Number(payment.tips || 0) - refunded));
  const previous = settlementForRecord(record);
  const sourceItems = previous?.items || [];
  const settlement = calculateSettlement(sourceItems.map(({ pricePercent, ...item }) => item), { pricePercent: 20 });
  const principal = financialMoney(credit + additionalAmount);
  const amountDue = financialMoney(75000 - principal);
  const serviceDebit = settlement.planTotal;
  const canPreview = credit > 0 && principal <= 75000 && sourceItems.length > 0
    && sourceItems.every(item => item.sourceType !== 'product') && principal >= serviceDebit;
  return { credit, additionalAmount, principal, amountDue, serviceDebit,
    balance: financialMoney(principal - serviceDebit), canPreview };
}

function currentRecordPaymentPurpose(payment) {
  return payment.paymentTiming === 'prepayment' ? 'advance' : 'payment';
}

function recordPaymentPurposeOptions() {
  return [
    { value: 'advance', label: 'Предоплата' },
    { value: 'payment', label: 'Оплата' },
    { value: 'program-example', label: 'Взнос по программе' },
    { value: 'account-example', label: 'Личный счёт' },
  ];
}

function mountPaymentPurposeExample(host, record, payment, standard, actionHost, syncStandard) {
  const pick = host.querySelector('[name="recordPaymentPurpose"]');
  const panel = host.querySelector('[data-record-payment-purpose-example]');
  const discussion = host.querySelector('[data-record-payment-purpose-discussion]');
  const program = panel.querySelector('[name="recordPaymentPurposeProgram"]');
  const details = panel.querySelector('[data-payment-purpose-details]');
  const extra = panel.querySelector('[name="recordPaymentPurposeExtra"]');
  const preview = panel.querySelector('[data-payment-purpose-result]');
  const status = panel.querySelector('[data-payment-purpose-status]');
  const refresh = () => {
    const programSelected = pick.value === 'program-example';
    const changed = pick.value !== currentRecordPaymentPurpose(payment);
    panel.hidden = !programSelected;
    discussion.hidden = !changed || programSelected;
    if (standard) standard.hidden = changed;
    syncStandard();
    if (!changed) return;
    if (!programSelected) { actionHost.replaceChildren(); return; }
    details.hidden = program.value !== 'example';
    if (details.hidden) { actionHost.replaceChildren(); return; }
    const draft = paymentPurposePreviewDraft(record, payment, financialMoney(extra.value));
    preview.innerHTML = readOnlyReceipt({ totals: [
      { label: 'Зачёт из платежа', value: money(draft.credit) },
      { label: 'Новый взнос (пример)', value: money(draft.additionalAmount) },
      { label: 'Внесено по программе', value: money(draft.principal) },
      { label: 'Осталось внести', value: money(draft.amountDue) },
      { label: 'Услуга со скидкой 20%', value: money(draft.serviceDebit) },
      ...(draft.canPreview ? [{ label: 'Остаток на услуги', value: money(draft.balance), strong: true }] : []),
    ] });
    status.textContent = draft.canPreview ? '' : draft.principal > 75000
      ? 'Взнос больше номинала примера.' : draft.principal < draft.serviceDebit
        ? 'Для примера добавь взнос, чтобы хватило на услугу.' : 'Для этой оплаты пример зачёта недоступен.';
    actionHost.innerHTML = button('Проверить', { variant: 'secondary', className: 'ui-button--content-width',
      data: 'data-payment-purpose-try', disabled: !draft.canPreview });
    actionHost.querySelector('[data-payment-purpose-try]')?.addEventListener('click', () => {
      if (!draft.canPreview) return;
      status.textContent = 'Пример проверен. Исходный платёж и кошелёк не изменились.';
    });
  };
  pick.addEventListener('change', refresh);
  program.addEventListener('change', refresh);
  extra.addEventListener('input', refresh);
  refresh();
}

function allocationSignature(state) {
  const values = (rows, key) => (rows || []).map(row => [String(row[key] || ''), financialMoney(row.amount)])
    .sort(([a,x],[b,y]) => a.localeCompare(b) || x-y);
  return JSON.stringify([
    values(state?.allocations, 'walletId'), values(state?.depositAllocations, 'depositId'),
    financialMoney(state?.personalAccountAmount), Boolean(state?.valid),
  ]);
}

async function openPaymentCorrection(record, payment, onSaved) {
  if (!payment?.id) return null;
  const serviceAmount = Math.max(0, Number(payment?.serviceAmount || 0));
  const initialAllocations = paymentAllocations(payment);
  const initialDepositAllocations = paymentDepositAllocations(payment);
  const purposeExample = paymentPurposePreviewEnabled(payment);
  const exampleOnly = purposeExample && new URLSearchParams(location.search).get('payment-purpose') === 'example';
  let wallets = [], deposits = [], sourceError = '';
  try {
    if (exampleOnly) await Promise.resolve();
    else [wallets, deposits] = await Promise.all([
      loadWalletCatalog(),
      depositsForRecord(record, payment),
    ]);
  } catch (error) {
    sourceError = String(error?.message || 'Не удалось загрузить кошельки');
    if (!purposeExample) {
      openNotice({ title: 'Изменить платёж', message: sourceError });
      return null;
    }
  }
  const layer = mountPaymentQ(record, {
    title: 'Изменить платёж',
    className: 'record-payment-correction-q',
    hostData: 'data-record-payment-correction-host',
  });
  if (!layer) return null;
  const host = layer.querySelector('[data-record-payment-correction-host]');
  host.classList.add('record-screen--record-view');
  const header = recordQHeaderHost(layer)?.parentElement;
  const primaryHost = document.createElement('div');
  primaryHost.setAttribute('data-v2-q-navigation-action', '');
  primaryHost.setAttribute('data-record-payment-correction-primary', '');
  primaryHost.setAttribute('data-v2-layer-gesture-ignore', '');
  (header || host).append(primaryHost);
  const paymentState = paymentStateForRecord(record);
  const outstanding = Math.max(0, Number(paymentState.remaining || 0));
  const purposeField = purposeExample ? select({
    label: 'Назначение', name: 'recordPaymentPurpose', value: currentRecordPaymentPurpose(payment),
    options: recordPaymentPurposeOptions(),
  }) : '';
  const dateField = exampleOnly ? '' : datePicker({
    label: 'Дата', name: 'recordPaymentCorrectionDate', value: paymentDateValue(payment), showYear: false,
    modalVariant: 'bottom', modalClassName: 'modal--form-sheet', modalSurface: 'app', allowClear: false,
  });
  host.insertAdjacentHTML('beforeend', `
    <h3 class="record-payment-section-heading record-payment-section-heading--amount" data-record-payment-correction-summary>${money(payment.total)}</h3>
    <div data-record-payment-purpose-date>${purposeField && dateField
      ? twoColumnLayout(purposeField, dateField, { ariaLabel: 'Назначение и дата' }) : purposeField || dateField}</div>
    ${purposeExample ? `
    <div data-record-payment-purpose-discussion hidden>
      <p class="ui-list__secondary" role="status">Вариант для обсуждения. Платёж не меняется.</p>
    </div>
    <div data-record-payment-purpose-example hidden><div class="form-grid">
      ${select({ label: 'Программа', name: 'recordPaymentPurposeProgram', value: '',
        options: [{ value: '', label: 'Выбрать программу' }, { value: 'example', label: 'Тестовая программа' }] })}
      <div data-payment-purpose-details hidden><div class="form-grid">
      <p class="ui-list__secondary">Тестовая программа: 75 000 ₽, скидка 20%. Деньги не проводятся.</p>
      ${field({ label: 'Дополнительный взнос (пример)', name: 'recordPaymentPurposeExtra', type: 'number', value: 0, min: 0, step: '0.01', inputmode: 'decimal' })}
      <div data-payment-purpose-result></div>
      <p class="ui-list__secondary" role="status" data-payment-purpose-status></p>
      </div></div>
    </div></div>` : ''}
    ${exampleOnly ? '' : sourceError
      ? `<div data-record-payment-original-fields><p class="ui-list__secondary" role="status">${escapeHtml(sourceError)}</p></div>`
      : `<div data-record-payment-original-fields><div class="form-grid">
      ${paymentMethods({ wallets, deposits, total: serviceAmount, showAction: false, showTotal: false, initialAllocations, initialDepositAllocations })}
    </div></div>`}
    <div data-record-payment-entry-host data-record-payment-inline-entry hidden></div>`);
  initDatePickers(host);

  let allocationState = null;
  let initialSignature = null;
  let savingCorrection = false;
  const dateInput = host.querySelector('[name="recordPaymentCorrectionDate"]');
  const initialDate = String(dateInput?.value || '');
  const isDirty = () => String(dateInput?.value || '') !== initialDate
    || (initialSignature !== null && allocationSignature(allocationState) !== initialSignature);
  const isPurposeDraft = () => {
    const pick = host.querySelector('[name="recordPaymentPurpose"]');
    return Boolean(pick && pick.value !== currentRecordPaymentPurpose(payment));
  };
  const entry = host.querySelector('[data-record-payment-inline-entry]');
  const resetDraft = () => {
    entry.hidden = true;
    entry.replaceChildren();
    delete entry.dataset.paymentEntryRetry;
  };
  const syncPrimary = () => {
    if (isPurposeDraft()) { resetDraft(); return; }
    if (savingCorrection || paymentInFlightRecords.has(String(record.id))) return;
    const dirty = isDirty();
    if (dirty) resetDraft();
    if (!entry.hidden && entry.dataset.paymentEntryRetry !== 'true') return;
    const options = { variant: 'secondary', className: 'ui-button--content-width' };
    primaryHost.innerHTML = exampleOnly ? '' : dirty
      ? allocationState?.valid && dateInput?.value ? button('Сохранить', { ...options, data: 'data-record-payment-correction-submit' }) : ''
      : outstanding > 0.009 && record.status !== 'cancelled'
        ? button('К оплате: '+money(outstanding), { className: 'ui-button--content-width', data: 'data-record-payment-correction-continue' }) : '';
    primaryHost.querySelector('[data-record-payment-correction-continue]')?.addEventListener('click', (event) => {
      if (isDirty() || isPurposeDraft()) return;
      if (!entry.hidden && entry.dataset.paymentEntryRetry !== 'true') return;
      void openPaymentEntry(record, () => { layer.v2Close?.(); onSaved?.(); }, entry, event.currentTarget, syncPrimary);
    });
    primaryHost.querySelector('[data-record-payment-correction-submit]')?.addEventListener('click', async (event) => {
      if (exampleOnly || !isDirty() || !dateInput?.value || !allocationState?.valid || savingCorrection || isPurposeDraft() || paymentInFlightRecords.has(String(record.id))) return;
      savingCorrection = true;
      const submit = event.currentTarget;
      submit.disabled = true;
      const dateValue = String(host.querySelector('input[name="recordPaymentCorrectionDate"]')?.value || '');
      try {
        const corrected = await correctFinanceOperation(payment.id, {
          allocations: allocationState.allocations,
          depositAllocations: allocationState.depositAllocations,
          serviceAmount: allocationState.applied,
          tips: allocationState.tips,
          occurredAt: occurredAtForDate(dateValue, record, payment.occurredAt || payment.paidAt || new Date()),
        });
        if (!corrected) throw new Error('Сервер не подтвердил корректировку оплаты.');
        layer.v2Close?.();
        onSaved?.();
      } catch (error) {
        openNotice({ message: String(error?.message || 'Не удалось изменить платёж') });
        savingCorrection = false;
        if (submit.isConnected) submit.disabled = false;
      }
    });
  };

  const methods = host.querySelector('[data-payment-methods]');
  if (methods) initPaymentMethods(methods, {
    onChange: (next) => {
      allocationState = next;
      if (initialSignature === null) initialSignature = allocationSignature(next);
      syncPrimary();
    },
  });
  dateInput?.addEventListener('input', syncPrimary);
  dateInput?.addEventListener('change', syncPrimary);
  if (purposeExample) mountPaymentPurposeExample(host, record, payment,
    host.querySelector('[data-record-payment-original-fields]'), primaryHost, syncPrimary);
  else syncPrimary();
  return layer;
}


// The quick payment X never displays past allocations. Correction alone
// selects the actual payment document when there is more than one.
function openPaymentCorrectionSelection(record, state, onSaved) {
  const payments = (Array.isArray(state?.payments) ? state.payments : []).filter(payment => payment?.id);
  if (!payments.length) return null;
  if (payments.length === 1) return openPaymentCorrection(record, payments[0], onSaved);
  const layer = mountPaymentQ(record, {
    title: 'Изменить платёж',
    className: 'record-payment-correction-q',
    hostData: 'data-record-payment-correction-list',
  });
  const host = layer?.querySelector('[data-record-payment-correction-list]');
  if (!host) return layer;
  host.innerHTML = v2ListEntries(payments.map(payment => {
    const parts = zonedDateTimeParts(payment.occurredAt || payment.paidAt, paymentWorkplaceTimeZone(record));
    const date = parts.date ? parts.date.split('-').reverse().join('.') : '';
    const sources = [
      ...paymentAllocations(payment).map(item => item.walletName || item.walletId),
      ...paymentDepositAllocations(payment).map(item => item.name || item.programName || 'Депозит'),
      ...(Number(payment.personalAccountAmount || 0) > 0.009 ? ['Личный счёт'] : []),
    ].filter(Boolean);
    return v2ListEntry({
      title: [date, parts.time].filter(Boolean).join(' · ') || 'Оплата',
      subtitle: sources.join(' · '),
      rightTop: money(payment.total),
      leadingIcon: 'document',
      initial: '',
      data: 'data-record-payment-correction-id="' + escapeHtml(payment.id) + '"',
      aria: 'Изменить платёж',
    });
  }));
  host.querySelectorAll('[data-record-payment-correction-id]').forEach(control => control.addEventListener('click', () => {
    const payment = payments.find(item => String(item.id) === control.dataset.recordPaymentCorrectionId);
    if (!payment) return;
    layer.v2Close?.();
    void openPaymentCorrection(record, payment, onSaved);
  }));
  return layer;
}

async function openPaymentRefund(record, payment, onSaved) {
  if (!payment?.id) return null;
  const refunds = getRefundsForPayment(payment.id);
  const refunded = refunds.reduce((sum, item) => sum + Number(item?.total || 0), 0);
  const remaining = Math.max(0, Number(payment?.total || 0) - refunded);
  if (remaining <= 0.009) {
    openNotice({ title: 'Возврат', message: 'Эта оплата уже возвращена полностью.' });
    return null;
  }
  let wallets;
  try {
    wallets = await loadWalletCatalog();
  } catch (error) {
    openNotice({ title: 'Возврат', message: String(error?.message || 'Не удалось загрузить кошельки') });
    return null;
  }
  const allocations = paymentAllocations(payment);
  const defaultWalletId = allocations.length === 1 ? String(allocations[0]?.walletId || '') : '';
  const layer = mountModal(document.body, modal(
    `<div class="compact-form">
      ${field({ label: 'Сумма возврата', name: 'recordPaymentRefundAmount', type: 'number', value: remaining, min: 0, max: remaining, step: '0.01', inputmode: 'decimal' })}
      ${select({ label: 'Кошелёк', name: 'recordPaymentRefundWallet', value: defaultWalletId, options: [{ value: '', label: 'Выберите кошелёк' }, ...wallets.map((wallet) => ({ value: wallet.id, label: wallet.name }))], aria: 'Кошелёк возврата' })}
      ${datePicker({ label: 'Дата возврата', name: 'recordPaymentRefundDate', value: paymentDateValue(record, new Date()), showYear: false, modalVariant: 'bottom', modalClassName: 'modal--form-sheet', modalSurface: 'app', allowClear: false })}
      ${actionBlock(button('Вернуть', { variant: 'danger', data: 'data-record-payment-refund-confirm' }))}
    </div>`,
    { variant: 'x', surface: 'app', title: 'Возврат', className: 'modal--form-sheet' },
  ));
  if (!layer) return null;
  initDatePickers(layer);
  const amountInput = layer.querySelector('input[name="recordPaymentRefundAmount"]');
  const walletInput = layer.querySelector('input[name="recordPaymentRefundWallet"]');
  const submit = layer.querySelector('[data-record-payment-refund-confirm]');
  let refundInFlight = false;
  const hasCash = allocations.reduce((sum, item) => sum + Number(item.amount || 0), 0) > 0.009;
  const sync = () => {
    const amount = Math.max(0, Math.min(remaining, Number(String(amountInput?.value || '0').replace(',', '.')) || 0));
    if (submit) submit.disabled = refundInFlight || amount <= 0 || (hasCash && !walletInput?.value);
  };
  amountInput?.addEventListener('input', sync);
  walletInput?.addEventListener('change', sync);
  submit?.addEventListener('click', async () => {
    if (refundInFlight) return;
    const amount = Math.max(0, Math.min(remaining, Number(String(amountInput?.value || '0').replace(',', '.')) || 0));
    const wallet = wallets.find((item) => String(item?.id || '') === String(walletInput?.value || ''));
    const dateValue = String(layer.querySelector('input[name="recordPaymentRefundDate"]')?.value || '');
    if (!amount || !dateValue || (hasCash && !wallet)) return;
    refundInFlight = true;
    sync();
    try {
      const refund = await recordRefundExpense(payment.id, {
        amount,
        walletId: wallet?.id || '',
        walletName: wallet?.name || '',
        occurredAt: occurredAtForDate(dateValue, record),
      });
      if (!refund) return;
      layer.v2Close?.();
      onSaved?.();
    } catch (error) {
      openNotice({ message: String(error?.message || 'Не удалось выполнить возврат') });
    } finally {
      refundInFlight = false;
      if (layer.isConnected) sync();
    }
  });
  sync();
  return layer;
}

export function bindRecordPaymentActions(host, record, onSaved = () => {}) {
  const active = () => paymentStateForRecord(getRecord(record.id) || record);
  host.querySelector('[data-record-payment-correct]')?.addEventListener('click', () => {
    host.v2Close?.();
    openPaymentCorrectionSelection(record, active(), onSaved);
  });
  host.querySelector('[data-record-payment-refund]')?.addEventListener('click', () => {
    const payment = active().latestPayment;
    if (!payment) return;
    host.v2Close?.();
    void openPaymentRefund(record, payment, onSaved);
  });
}

export function openRecordPayment(record, { onCompleted = () => {} } = {}) {
  if (!record?.id) return null;
  return openPaymentEntry(record, onCompleted);
}

