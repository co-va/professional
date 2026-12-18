import { VIEW_ICON } from '../../../ui/buttons/index.js';
import {
  actionBlock,
  button,
  compactButton,
  dataTable,
  setV2ZHeaderRows,
  datePicker,
  emptyState,
  entityCardStack,
  escapeHtml,
  field,
  formValidationMessage,
  initDatePickers,
  miniCard,
  miniCardRail,
  modal,
  mountModal,
  openNotice,
  page,
  select,
  shortDateTime,
  v2ListEntries,
  v2ListEntry,
  v2Section,
} from '../../../ui/ui.js';
import { isV2DesktopWorkspace } from '../../../ui/v2/geometry.js';
import { compactCheck } from '../../../ui/selection/check-list.js';
import { readOnlyReceipt } from '../../../ui/receipt/index.js';
import { personDisplay } from '../../people/presentation.js';
import { shouldShowPersonalAccount } from './debt-reconciliation.js';
import { getRecordRow } from '../../record/data.js';
import { getRecord } from '../../record/read.js';
import { workplaceForId } from '../../workplace-time.js';
import { normalizeWorkplaceTimeZone, zonedDateTimeParts, zonedIntervalMoment } from '../../time/index.js';
import { openLoyaltyAppearanceQ } from '../shared.js';
import { getWallets } from '../../finance/index.js';
import {
  availablePeople,
  formObject,
  loyaltyCardFields,
  loyaltyHeader,
  loyaltyVisualCard,
  money,
  notifyLoyaltyContext,
  personLabel,
} from '../shared.js';
import {
  fundPersonalAccount,
  getCachedPersonalAccount,
  getPersonalAccountDebtProof,
  loadPersonalAccount,
  loadPersonalAccounts,
  settlePersonalAccountDebt,
  updatePersonalAccountSettings,
  withdrawPersonalAccount,
} from './data.js';

function personKey(person = {}) {
  return String(person?.key || person?.id || '').trim();
}

function accountPerson(account = {}, people = []) {
  const keys = new Set([
    String(account?.personKey || ''),
    ...(Array.isArray(account?.memberKeys) ? account.memberKeys.map((value) => String(value || '')) : []),
  ].filter(Boolean));
  return people.find((person) => keys.has(personKey(person))) || { key: String(account?.personKey || ''), name: 'Без имени' };
}

function movementTitle(item = {}) {
  const kind = String(item?.kind || '');
  if (kind === 'funding') return 'Пополнение';
  if (kind === 'withdrawal') return 'Возврат денег';
  if (kind === 'payment') return 'Оплата';
  if (kind === 'refund') return 'Возврат оплаты';
  return String(item?.direction || '').toUpperCase() === 'IN' ? 'Пополнение' : 'Списание';
}

function movementSource(item = {}) {
  const data = item?.data && typeof item.data === 'object' ? item.data : {};
  if (data?.note) return String(data.note);
  if (data?.reason) return String(data.reason);
  if (item?.sourceType === 'record') return 'Запись';
  if (item?.sourceType === 'sale') return 'Продажа';
  if (item?.sourceType === 'order') return 'Заказ';
  return 'Операция';
}

function walletOptions() {
  return [
    { value: '', label: 'Выберите кошелёк' },
    ...getWallets().map((wallet) => ({ value: String(wallet?.id || ''), label: String(wallet?.name || '') })),
  ];
}

function selectedWallet(walletId = '') {
  return getWallets().find((wallet) => String(wallet?.id || '') === String(walletId || '')) || null;
}

export function personalAccountCardFields({ person = null, title = '', balance = 0, debt = 0 } = {}) {
  const resolvedBalance = Math.max(0, Number(balance) || 0);
  const resolvedDebt = Math.max(0, Number(debt) || 0);
  return loyaltyCardFields({
    title: title || personLabel(person || {}),
    subtitle: 'Личный счёт',
    status: resolvedDebt > 0.009 ? 'Есть задолженность' : resolvedBalance > 0.009 ? 'Есть остаток' : 'Нулевой остаток',
  }).filter((field) => field.value !== 'metaLeft' && field.value !== 'metaRight').concat([
    { value: 'amountLabel', label: 'Какой показатель на карте', text: resolvedDebt > 0.009 ? 'Задолженность' : 'Денежный остаток' },
    { value: 'currentAmount', label: 'Остаток или долг (автоматически)', text: money(resolvedDebt > 0.009 ? resolvedDebt : resolvedBalance) },
    { value: 'balance', label: 'Денежный остаток', text: money(resolvedBalance) },
    { value: 'debt', label: 'Задолженность', text: money(resolvedDebt) },
  ]);
}

export function personalAccountVisualCard({
  person = null,
  title = '',
  balance = 0,
  debt = 0,
  data = '',
  aria = '',
  interactive = true,
} = {}) {
  return loyaltyVisualCard('personal-account', personalAccountCardFields({ person, title, balance, debt }), {
    data,
    aria,
    interactive,
  });
}

function movementHistory(account = {}) {
  return Array.isArray(account?.movements) ? account.movements : [];
}

function historyRail(account = {}) {
  const items = movementHistory(account);
  if (!items.length) return emptyState('Истории пока нет', 'Движения появятся после использования Личного счёта.');
  return miniCardRail(items.map((item, index) => {
    const incoming = String(item?.direction || '').toUpperCase() === 'IN';
    return miniCard({
      title: movementTitle(item),
      value: `${incoming ? '+' : '−'}${money(item?.amount)}`,
      subtitle: shortDateTime(item?.occurredAt, '—'),
      rows: [
        { label: 'Источник', value: movementSource(item) },
        { label: 'Остаток', value: money(item?.balanceAfter) },
      ],
      interactive: true,
      data: `data-personal-account-history-entry="${index}"`,
      aria: `Открыть ${movementTitle(item).toLowerCase()}`,
    });
  }));
}

function settlementRows(item = {}) {
  const data = item?.data && typeof item.data === 'object' ? item.data : {};
  const settlement = data?.settlement && typeof data.settlement === 'object' ? data.settlement : null;
  const items = Array.isArray(settlement?.items) ? settlement.items : [];
  return items.map((entry) => ({
    label: String(entry?.name || (String(entry?.sourceType || '') === 'product' ? 'Товар' : 'Услуга')),
    value: money(entry?.planAmount ?? entry?.correctedPrice ?? entry?.price),
  }));
}

function movementEventMarkup(item = {}) {
  const incoming = String(item?.direction || '').toUpperCase() === 'IN';
  const data = item?.data && typeof item.data === 'object' ? item.data : {};
  const rows = [{ label: 'Дата', value: shortDateTime(item?.occurredAt, '—') }];
  const settlement = settlementRows(item);
  if (String(item?.kind || '') === 'payment' && settlement.length) {
    rows.push(...settlement);
    rows.push({ label: 'Итого', value: `−${money(item?.amount)}` });
  } else {
    rows.push({ label: 'Сумма', value: `${incoming ? '+' : '−'}${money(item?.amount)}` });
    const wallet = String(item?.walletName || data?.walletName || '').trim();
    if (wallet) rows.push({ label: 'Кошелёк', value: wallet });
    const source = movementSource(item);
    if (source && source !== 'Операция') rows.push({ label: 'Источник', value: source });
  }
  rows.push({ label: 'Остаток', value: money(item?.balanceAfter) });
  rows.push({ label: 'Дата формирования', value: shortDateTime(item?.recordedAt || item?.createdAt || item?.occurredAt, '—') });
  return readOnlyReceipt({ groups: [rows] });
}

function openMovementEventS(root, item = {}) {
  return mountModal(root, modal(movementEventMarkup(item), {
    variant: 's',
    surface: 'app',
    title: movementTitle(item),
  }));
}

function outstandingDebts(account = {}) {
  return (Array.isArray(account?.debts) ? account.debts : []).filter(item => Number(item?.outstandingAmount || 0) > 0.009);
}

function debtVisit(account, debt, proof = null) {
  if (debt?.sourceType !== 'record') return null;
  const id = proof?.followsOrigin && proof.verified ? proof.recordId : debt.sourceId;
  if (!id) return null;
  const row = getRecordRow(id);
  const owners = new Set([account.personKey, ...(account.memberKeys || [])].map(key => String(key || '').trim()).filter(Boolean));
  const owner = String(row?.person?.key || row?.person?.id || '').trim();
  return row && owner && owners.has(owner) ? row : null;
}

function visitDateLabel(date, time) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!match) return '';
  return match[3]+'.'+match[2]+'.'+match[1].slice(2)+(/^\d{2}:\d{2}$/.test(time || '') ? ' '+time : '');
}

function debtVisitDate(record) {
  return visitDateLabel(record?.date, record?.from);
}

function debtServiceDate(record) {
  if (!record?.to) return visitDateLabel(record?.date);
  const zone = normalizeWorkplaceTimeZone(workplaceForId(record.workplaceId)?.timeZone || '');
  const end = zonedIntervalMoment(record, 'to', zone);
  if (!end) return visitDateLabel(record.date);
  const { date, time } = zonedDateTimeParts(end, zone);
  return visitDateLabel(date, time);
}

function debtList(account, items = []) {
  return v2ListEntries(items.map((item) => {
    const outstanding = Math.max(0, Number(item?.outstandingAmount || 0));
    return v2ListEntry({
      title: item?.sourceType === 'record' ? 'За услугу' : item?.sourceType === 'sale' ? 'За покупку' : item?.sourceType === 'order' ? 'За заказ' : 'За обслуживание',
      subtitle: (() => {
        if (item?.sourceType !== 'record') return shortDateTime(item?.occurredAt, '—');
        const serviceDate = debtServiceDate(debtVisit(account, item));
        return serviceDate ? 'Долг с '+serviceDate : 'Дата услуги не подтверждена';
      })(),
      rightTop: money(outstanding),
      rightBottom: outstanding <= 0.009 ? 'Закрыта'
        : item?.sourceType === 'record' && !debtVisit(account, item) ? 'На сверке' : 'Открыта',
      interactive: outstanding > 0.009,
      data: outstanding > 0.009 ? `data-personal-account-debt="${escapeHtml(String(item?.id || ''))}"` : '',
      aria: outstanding > 0.009 ? 'Открыть задолженность' : 'Погашенная задолженность',
    });
  }));
}

async function showDebtVisitHistory(layer, account, debt) {
  const host = layer?.querySelector('[data-personal-debt-visits]');
  if (!host || !host.hidden) return;
  host.hidden = false;
  host.textContent = 'Загрузка…';
  try {
    const { getCurrentPersonHistory, getPersonHistory } = await import('../../people/history.js');
    let partial = false;
    const history = await getPersonHistory(account.personKey).catch(() => {
      partial = true;
      return getCurrentPersonHistory(account.personKey);
    });
    if (!layer.isConnected) return;
    const postingDay = Date.parse(String(debt.occurredAt || '').slice(0, 10));
    const distance = item => {
      const day = Date.parse(String(item.appointmentDate || '').slice(0, 10));
      return Number.isFinite(day) && Number.isFinite(postingDay) ? Math.abs(day - postingDay) : Infinity;
    };
    const exact = item => String(item.recordId || '') === String(debt.sourceId || '') && Boolean(debt.sourceId);
    const visits = history.filter(item => item.kind === 'record' && item.recordId && item.recordSnapshot && item.status !== 'deleted')
      .sort((a,b) => Number(exact(b))-Number(exact(a)) || distance(a)-distance(b)).slice(0, 12);
    host.innerHTML = (partial ? '<p class="ui-list__secondary">Полная история недоступна. Ниже записи из Журнала.</p>' : '')+
      (visits.length ? '<p class="ui-list__secondary">История этого клиента. Близкая дата не означает, что визит связан с долгом.</p>'+
        v2ListEntries(visits.map((item, index) => v2ListEntry({
          title: item.title || 'Запись',
          subtitle: [visitDateLabel(item.appointmentDate, item.from),exact(item)?'Связанный визит':''].filter(Boolean).join(' · '),
          rightTop: item.planTotal == null ? '' : money(item.planTotal),
          rightBottom: item.status==='cancelled'?'Отменена':item.due==null?'Оплата не сверена':item.due===0?'Оплачено':'К оплате: '+money(item.due),
          data: 'data-personal-debt-visit-option="'+index+'"',
          interactive: true,
        }))) : emptyState('Визиты не найдены', 'Платёж не добавлен.'));
    host.querySelectorAll('[data-personal-debt-visit-option]').forEach(control => control.addEventListener('click', async () => {
      const item = visits[Number(control.dataset.personalDebtVisitOption)];
      if (!item) return;
      try {
        const { openRecordView } = await import('../../records/view.js');
        if (!layer.isConnected) return;
        const record = getRecord(item.recordId) || { ...item.recordSnapshot, id: item.recordId };
        layer.v2Close?.();
        openRecordView(record, { presentation: 'q', readOnlyHistory: true });
      } catch {
        openNotice({ title: 'История визитов', message: 'Не удалось открыть визит.' });
      }
    }));
  } catch {
    if (layer.isConnected) host.textContent = 'Не удалось загрузить историю визитов.';
  }
}

function openVisitDebtDetails(root, account, debt, onSaved) {
  const proof = getPersonalAccountDebtProof(account, debt);
  const visit = debtVisit(account, debt, proof);
  const canSettle = Boolean(visit && proof && !proof.payerUnverified && proof.remaining > 0.009
    && Number(debt.outstandingAmount) <= proof.remaining + 0.009);
  const entries = [
    ...(visit ? [
      { label: 'Начало визита', value: debtVisitDate(visit) || 'Не подтверждено' },
      { label: 'Долг за услугу с', value: debtServiceDate(visit) || 'Не подтверждено' },
    ] : [{ label: 'Статус', value: 'Связанная запись не найдена' }]),
    { label: 'Дата проводки', value: shortDateTime(debt.occurredAt, '—') },
    ...(proof && !proof.payerUnverified ? [
      { label: 'Сумма по записи', value: money(proof.planTotal) },
      { label: 'Оплачено за вычетом возвратов', value: money(proof.paidTotal) },
      { label: 'К оплате по записи', value: money(proof.remaining) },
    ] : visit ? [
      { label: 'Сверка', value: proof?.payerUnverified ? 'Связь плательщика с записью не подтверждена' : 'Не удалось сверить платёж с записью' },
    ] : []),
    { label: canSettle ? 'Долг в Личном счёте' : 'Сумма на сверке', value: money(debt.outstandingAmount) },
  ];
  const layer = mountModal(root, modal('<div class="modal-title"><h2>Задолженность</h2></div>'+
    readOnlyReceipt({ groups: [entries] }) +
    '<div data-personal-debt-visits aria-live="polite" hidden></div>' + actionBlock(
      (visit ? button('Открыть запись', { variant: 'primary', data: 'data-personal-debt-open-record' }) : '')+
      (canSettle ? button('Погасить', { variant: 'secondary', data: 'data-personal-debt-pay' })
        : button('История визитов', { variant: visit ? 'secondary' : 'primary', data: 'data-personal-debt-visit-history' })),
    ), { variant: 'x', surface: 'app', title: 'Задолженность', className: 'personal-account-debt-details' }));
  layer?.querySelector('[data-personal-debt-open-record]')?.addEventListener('click', async () => {
    try {
      const current = debtVisit(account, debt, proof);
      const record = current ? getRecord(current.id) : null;
      if (!record) throw new Error('Связанная запись не найдена.');
      const { openRecordView } = await import('../../records/view.js');
      if (!layer.isConnected) return;
      layer.v2Close?.();
      if (!openRecordView(record, { presentation: 'q' })) throw new Error('Не удалось открыть запись.');
    } catch (error) {
      openNotice({ title: 'Запись', message: String(error?.message || 'Не удалось открыть запись.') });
    }
  });
  layer?.querySelector('[data-personal-debt-visit-history]')?.addEventListener('click', event => {
    event.currentTarget.hidden = true;
    void showDebtVisitHistory(layer, account, debt);
  });
  layer?.querySelector('[data-personal-debt-pay]')?.addEventListener('click', () => {
    layer.v2Close?.();
    openDebtSettleX(root, debt, onSaved);
  });
  return layer;
}

function accountInfo(person = {}, account = {}) {
  return readOnlyReceipt({ groups: [[
    { label: 'Контакт', value: personLabel(person) },
    { label: 'Денежный остаток', value: money(account?.balance) },
    { label: 'Лимит оплаты', value: `${Math.max(0, Math.min(100, Number(account?.spendLimitPercent ?? 100) || 0))}%` },
    { label: 'Показать', value: account?.visibleToEndUser === false ? 'Нет' : 'Да' },
  ], [
    { label: 'Долг за обслуживание', value: money(account?.debtTotal) },
  ]] });
}

function openSettingsX(root, person, account, onSaved, { desktop = false } = {}) {
  const layer = mountModal(root, modal(`<form class="form-grid" data-personal-account-settings-form>
    ${desktop ? '' : `<div data-personal-account-help-row>${personalAccountInfoButton()}</div>`}
    ${field({ label: 'Лимит оплаты, %', name: 'spendLimitPercent', type: 'number', min: '0', max: '100', step: '1', inputmode: 'decimal', value: account?.spendLimitPercent ?? 100, required: true })}
    ${button('Сохранить', { type: 'submit' })}
    <div class="form-error" data-personal-account-settings-error></div>
  </form>`, { title: desktop ? 'Лимит оплаты' : 'Настройки Личного счёта', variant: 'x', surface: 'app' }));
  const form = layer?.querySelector?.('[data-personal-account-settings-form]');
  if (!desktop) form?.querySelector('[data-personal-account-info]')?.addEventListener('click', () => openPersonalAccountInfo(layer));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorNode = layer.querySelector('[data-personal-account-settings-error]');
    const validationError = formValidationMessage(form);
    if (validationError) {
      if (errorNode) errorNode.textContent = validationError;
      return;
    }
    const values = formObject(form);
    try {
      const saved = await updatePersonalAccountSettings(personKey(person), {
        spendLimitPercent: Number(values.spendLimitPercent),
        visibleToEndUser: account?.visibleToEndUser !== false,
      });
      layer.v2Close?.();
      await onSaved?.(saved);
    } catch (error) {
      if (errorNode) errorNode.textContent = error instanceof Error ? error.message : 'Не удалось сохранить настройки';
    }
  });
  return layer;
}

function openMoneyX(root, person, account, mode, onSaved, { desktop = false } = {}) {
  const funding = mode === 'fund';
  const title = funding ? 'Пополнить Личный счёт' : desktop ? 'Возврат' : 'Вернуть деньги';
  const layer = mountModal(root, modal(`<form class="form-grid" data-personal-account-money-form>
    ${field({ label: 'Сумма', name: 'amount', type: 'number', min: '0.01', step: '0.01', inputmode: 'decimal', value: '', required: true })}
    ${select({ label: funding ? 'Кошелёк приёма денег' : 'Кошелёк возврата', name: 'walletId', value: '', options: walletOptions() })}
    ${datePicker({ label: 'Дата операции', name: 'occurredAt', value: new Date().toISOString().slice(0, 10), showYear: true, modalVariant: 'q', modalSurface: 'app', allowClear: false })}
    ${field({ label: funding ? 'Комментарий' : 'Причина', name: funding ? 'note' : 'reason', value: '' })}
    ${button(funding ? 'Пополнить' : desktop ? 'Возврат' : 'Вернуть', { type: 'submit' })}
    <div class="form-error" data-personal-account-money-error></div>
  </form>`, { title, variant: 'x', surface: 'app' }));
  if (!layer) return null;
  initDatePickers(layer);
  const form = layer.querySelector('[data-personal-account-money-form]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorNode = layer.querySelector('[data-personal-account-money-error]');
    const validationError = formValidationMessage(form);
    if (validationError) {
      if (errorNode) errorNode.textContent = validationError;
      return;
    }
    const values = formObject(form);
    const wallet = selectedWallet(values.walletId);
    const amount = Math.max(0, Number(String(values.amount || '0').replace(',', '.')) || 0);
    if (!wallet || amount <= 0) {
      if (errorNode) errorNode.textContent = 'Укажите сумму и кошелёк';
      return;
    }
    if (!funding && amount > Number(account?.balance || 0) + 0.009) {
      if (errorNode) errorNode.textContent = 'Сумма возврата превышает остаток Личного счёта';
      return;
    }
    try {
      const saved = funding
        ? await fundPersonalAccount(personKey(person), { amount, walletId: wallet.id, walletName: wallet.name, note: values.note, occurredAt: values.occurredAt })
        : await withdrawPersonalAccount(personKey(person), { amount, walletId: wallet.id, walletName: wallet.name, reason: values.reason, occurredAt: values.occurredAt });
      layer.v2Close?.();
      await onSaved?.(saved);
    } catch (error) {
      if (errorNode) errorNode.textContent = error instanceof Error ? error.message : 'Не удалось выполнить операцию';
    }
  });
  return layer;
}

function openDebtSettleX(root, debt, onSaved) {
  const outstanding = Math.max(0, Number(debt?.outstandingAmount || 0));
  const layer = mountModal(root, modal(`<form class="form-grid" data-personal-account-debt-form>
    ${field({ label: 'Задолженность', name: 'debtAmount', value: money(outstanding), disabled: true })}
    ${field({ label: 'Сумма оплаты', name: 'amount', type: 'number', min: '0.01', max: String(outstanding), step: '0.01', inputmode: 'decimal', value: outstanding, required: true })}
    ${select({ label: 'Кошелёк', name: 'walletId', value: '', options: walletOptions() })}
    ${datePicker({ label: 'Дата оплаты', name: 'occurredAt', value: new Date().toISOString().slice(0, 10), showYear: true, modalVariant: 'q', modalSurface: 'app', allowClear: false })}
    ${button('Погасить', { type: 'submit' })}
    <div class="form-error" data-personal-account-debt-error></div>
  </form>`, { title: 'Погасить задолженность', variant: 'x', surface: 'app' }));
  if (!layer) return null;
  initDatePickers(layer);
  const form = layer.querySelector('[data-personal-account-debt-form]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorNode = layer.querySelector('[data-personal-account-debt-error]');
    const validationError = formValidationMessage(form);
    if (validationError) {
      if (errorNode) errorNode.textContent = validationError;
      return;
    }
    const values = formObject(form);
    const wallet = selectedWallet(values.walletId);
    const amount = Math.max(0, Number(String(values.amount || '0').replace(',', '.')) || 0);
    if (!wallet || amount <= 0 || amount > outstanding + 0.009) {
      if (errorNode) errorNode.textContent = 'Укажите корректную сумму и кошелёк';
      return;
    }
    try {
      const saved = await settlePersonalAccountDebt(debt?.id, {
        amount,
        walletId: wallet.id,
        walletName: wallet.name,
        occurredAt: values.occurredAt,
      });
      layer.v2Close?.();
      await onSaved?.(saved);
    } catch (error) {
      if (errorNode) errorNode.textContent = error instanceof Error ? error.message : 'Не удалось погасить задолженность';
    }
  });
  return layer;
}

function bindAccountVisibility(control, person, onSaved = () => {}) {
  control?.addEventListener('change', async () => {
    const requested = Boolean(control.checked);
    control.disabled = true;
    let saved;
    try {
      // Partial settings update: do not overwrite the existing payment limit.
      saved = await updatePersonalAccountSettings(personKey(person), { visibleToEndUser: requested });
      if (!saved?.personKey) throw new Error('Сохранение видимости не подтверждено');
      if (control.isConnected) control.checked = saved.visibleToEndUser !== false;
    } catch (error) {
      if (control.isConnected) control.checked = !requested;
      openNotice({ title: 'Показать карту', message: error instanceof Error ? error.message : 'Не удалось сохранить видимость.' });
      return;
    } finally {
      if (control.isConnected) control.disabled = false;
    }
    try { await onSaved(saved); }
    catch { openNotice({ title: 'Настройки сохранены', message: 'Не удалось обновить данные. Откройте счёт заново.' }); }
  });
}

function personalAccountInfoButton({ desktop = false } = {}) {
  return compactButton({ kind: 'info', className: desktop ? 'desktop-q-action-slot desktop-q-leading-icon' : '', data: 'data-personal-account-info', aria: 'Как работает Личный счёт' });
}

function openPersonalAccountInfo(root) {
  const sections = [
    ['Личный счёт', 'Создаётся автоматически для каждого клиента. Это не депозитная программа: на счёте хранятся деньги, внесённые клиентом авансом.'],
    ['Пополнение и оплата', 'Пополнение увеличивает остаток. При оплате услуги или покупки деньги списываются с этого остатка.'],
    ['Лимит оплаты', 'Максимальная доля стоимости, которую можно оплатить со счёта при достаточном остатке. Например, при лимите 50% и стоимости 4 000 ₽ со счёта можно оплатить не более 2 000 ₽. Остальное оплачивается другим доступным способом. Это не скидка.'],
    ['Долг за обслуживание', 'Если неоплаченная сумма оформлена как задолженность, она появляется отдельно от денежного остатка. Пополнение само по себе не погашает долг; лимит не создаёт долг автоматически.'],
    ['Возврат и история', 'Можно вернуть внесённые, но не использованные деньги в пределах остатка. Движения счёта отображаются в истории.'],
  ];
  return mountModal(root, modal(`<div class="modal-title"><h2>Как работает Личный счёт</h2></div>${page(sections.map(([title, description]) =>
    `<div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(description)}</p></div>`
  ))}`, { variant: 'technical', surface: 'app', title: 'Как работает Личный счёт' }));
}

const ACCOUNT_Q_TITLE = 'Личный счёт';

function bindAccountTools(layer, person, account, refresh, { loading = false } = {}) {
  const header = layer.querySelector('[data-v2-q-header-content]');
  if (!header) return;
  const sheet = header.closest('.v2-layer--standard');
  if (sheet) {
    sheet.classList.add('desktop-q-fixed-tools');
    sheet.setAttribute('data-q-compact-header', '');
    sheet.setAttribute('data-q-controls-below-back', '');
    sheet.setAttribute('data-q-title-with-back', '');
  }
  if (!header.querySelector('[data-personal-account-desktop-tools]')) {
    // Reuse the heading the Q was opened with. Only the tool rows get filled.
    const title = header.querySelector(':scope > .v2-q-title');
    if (!title) return;
    const heading = header.ownerDocument.createElement('div');
    heading.className = 'desktop-q-heading';
    title.replaceWith(heading);
    heading.append(title);
    header.insertAdjacentHTML('beforeend', `
      <div class="desktop-q-toolbar" data-personal-account-desktop-tools data-q-primary-leading data-v2-layer-gesture-ignore></div>
      <div class="desktop-q-toolbar" data-desktop-q-secondary-tools data-personal-account-secondary-tools data-v2-layer-gesture-ignore></div>`);
  }
  if (loading) return;
  header.querySelector('[data-personal-account-desktop-tools]').innerHTML = [
    personalAccountInfoButton({ desktop: true }),
    compactButton({ kind: 'settings', className: 'desktop-q-action-slot desktop-q-leading-icon', data: 'data-personal-account-limit title="Лимит оплаты"', aria: 'Лимит оплаты' }),
    button('Пополнить', { className: 'desktop-q-action-slot desktop-q-h-action', data: 'data-personal-account-fund' }),
  ].join('');
  header.querySelector('[data-personal-account-secondary-tools]').innerHTML =
    compactCheck({ label: 'Показать', checked: account?.visibleToEndUser !== false, data: 'data-personal-account-q-visible', aria: 'Показать карту клиенту' });
  header.querySelector('[data-personal-account-info]')?.addEventListener('click', () => openPersonalAccountInfo(layer));
  bindAccountVisibility(header.querySelector('[data-personal-account-q-visible]'), person, refresh);
  header.querySelector('[data-personal-account-fund]')?.addEventListener('click', () => openMoneyX(layer, person, account, 'fund', refresh, { desktop: true }));
  header.querySelector('[data-personal-account-limit]')?.addEventListener('click', () => openSettingsX(layer, person, account, refresh, { desktop: true }));
}

function renderDetail(layer, root, person, account, onChanged = () => {}) {
  const host = layer.querySelector('[data-personal-account-q-host]') || layer;
  const desktop = isV2DesktopWorkspace(layer.closest('[data-v2-app]'));
  const debts = outstandingDebts(account);
  const canWithdraw = Number(account?.balance || 0) > 0.009;
  host.innerHTML = page([
    loyaltyHeader(personLabel(person)),
    personalAccountVisualCard({
      person, balance: account?.balance, debt: account?.debtTotal,
      data: 'data-personal-account-summary', aria: 'Информация о личном счёте',
    }),
    debts.length ? v2Section('Задолженности', debtList(account, debts)) : '',
    v2Section('История', historyRail(account || {})),
    desktop && canWithdraw ? actionBlock(button('Возврат', {
      variant: 'danger', data: 'data-personal-account-withdraw data-ui-keyboard-action="auxiliary"',
    })) : '',
  ]);
  const refresh = async (saved = null) => {
    const next = saved?.personKey ? saved : await loadPersonalAccount(personKey(person));
    renderDetail(layer, root, person, next || {}, onChanged);
    await onChanged();
  };
  host.querySelector('[data-personal-account-summary]')?.addEventListener('click', () => {
    mountModal(layer, modal(accountInfo(person, account), { variant: 's', surface: 'app', title: 'Личный счёт' }));
  });
  bindAccountTools(layer, person, account, refresh);
  const sheet = host.closest('.v2-layer--standard');
  sheet?.querySelector(':scope > [data-q-footer-end]')?.remove();
  if (!desktop && canWithdraw) {
    const withdraw = button('Возврат', { variant: 'danger', className: 'ui-button--content-width', data: 'data-personal-account-withdraw data-ui-keyboard-action="auxiliary"' });
    sheet?.insertAdjacentHTML('beforeend', `<div data-q-footer-end><div data-q-footer-end-action>${withdraw}</div></div>`);
  }
  layer.querySelector('[data-personal-account-withdraw]')?.addEventListener('click', () => openMoneyX(layer, person, account, 'withdraw', refresh, { desktop: true }));
  host.querySelectorAll('[data-personal-account-debt]').forEach((node) => {
    node.addEventListener('click', () => {
      const debt = (Array.isArray(account?.debts) ? account.debts : []).find((item) => String(item?.id || '') === String(node.dataset.personalAccountDebt || ''));
      if (debt?.sourceType === 'record') openVisitDebtDetails(layer, account, debt, refresh);
      else if (debt) openDebtSettleX(root, debt, refresh);
    });
  });
  const movements = movementHistory(account);
  host.querySelectorAll('[data-personal-account-history-entry]').forEach((node) => {
    node.addEventListener('click', () => {
      const item = movements[Number(node.dataset.personalAccountHistoryEntry)];
      if (item) openMovementEventS(layer, item);
    });
  });
  notifyLoyaltyContext();
}

export async function openPersonalAccountForPerson(root, person = {}, snapshot = null, onChanged = () => {}) {
  const layer = mountModal(root, modal('<div data-personal-account-q-host></div>', {
    variant: 'q',
    surface: 'app',
    title: ACCOUNT_Q_TITLE,
    className: 'loyalty-personal-account-q',
  }));
  if (!layer) return null;
  if (snapshot) {
    renderDetail(layer, root, person, snapshot, onChanged);
    return layer;
  }
  bindAccountTools(layer, person, null, null, { loading: true });
  const host = layer.querySelector('[data-personal-account-q-host]');
  host?.setAttribute('aria-busy', 'true');
  if (host) host.innerHTML = '<p role="status">Загрузка…</p>';
  let account;
  try {
    account = await loadPersonalAccount(personKey(person));
  } catch {
    if (layer.isConnected && host) host.innerHTML = '<p role="status">Не удалось загрузить личный счёт.</p>';
    return layer;
  } finally {
    host?.removeAttribute('aria-busy');
  }
  if (layer.isConnected) renderDetail(layer, root, person, account || {}, onChanged);
  return layer;
}


export function getPersonLoyaltyCards(person = {}, { refresh = true, surface = 'contact' } = {}) {
  const key = personKey(person);
  const account = key ? getCachedPersonalAccount(key) : null;
  return {
    cards: shouldShowPersonalAccount(account) && (surface !== 'record' || Number(account.balance) > 0 || Number(account.debtTotal) > 0) ? [{
      key: 'personal-account',
      markup: personalAccountVisualCard({
        person, balance: account.balance || 0, debt: account.debtTotal || 0,
        data: 'data-person-program="personal-account"',
        aria: 'Открыть Личный счёт',
      }),
      detail: {
        title: 'Личный счёт',
        open: (root, currentPerson, onChanged) => openPersonalAccountForPerson(root, currentPerson, null, onChanged),
      },
    }] : [],
    refreshPromise: refresh && key ? loadPersonalAccount(key) : null,
  };
}
function openPersonalAccountAudit(root, rows) {
  const title='Сверка Личных счетов';
  return mountModal(root, modal('<p class="ui-list__secondary">Это сверка учётных строк. Здесь нельзя создать или повторить платёж.</p>'+
    v2ListEntries(rows.map(({ person, entry }) => v2ListEntry({
      title: personLabel(person),
      subtitle: 'Проводка: '+shortDateTime(entry.occurredAt,'—'),
      rightTop: money(entry.amount),
      rightBottom: entry.active ? 'Источник не подтверждён' : 'Не входит в долг',
    }))), { title,variant:'q',surface:'app' }));
}

export async function renderPersonalAccount(root) {
  const people = availablePeople([]);
  let accounts = [];
  try {
    accounts = await loadPersonalAccounts();
  } catch (error) {
    root.innerHTML = page([
      loyaltyHeader('Личный счёт'),
      emptyState('Не удалось загрузить Личные счета', String(error?.message || 'Повторите попытку.')),
    ]);
    notifyLoyaltyContext();
    return;
  }

  if (!root.isConnected) return;
  const desktop = isV2DesktopWorkspace(root.closest('[data-v2-app]'));
  const audit = accounts.flatMap(account => (account.debtAudit || []).map(entry => ({ entry, person:accountPerson(account,people) })));
  const auditButton = audit.length ? button('Сверка', { variant:'secondary', className:'ui-button--content-width', data:'data-personal-account-audit' }) : '';
  const values = accounts.filter(shouldShowPersonalAccount)
    .map((account) => ({ account, person: accountPerson(account, people) }));
  let openingAccount = false;
  const openAccount = async (id) => {
    if (openingAccount) return;
    const item = values.find(({ person }) => personKey(person) === String(id || ''));
    if (!item) return;
    openingAccount = true;
    try {
      const detail = await openPersonalAccountForPerson(root, item.person, item.account, () => renderPersonalAccount(root));
      if (!detail) openNotice({ title: 'Личный счёт', message: 'Не удалось открыть Личный счёт.' });
    } catch (error) {
      openNotice({ title: 'Личный счёт', message: error instanceof Error ? error.message : 'Не удалось открыть Личный счёт.' });
    } finally { openingAccount = false; }
  };
  if (desktop) {
    const rows = values.map(({ account, person }) => {
      const display = personDisplay(person);
      return { id: personKey(person), code: display.uei, name: display.name, phone: display.phone, balance: money(account.balance), debt: money(account.debtTotal), visible: account.visibleToEndUser !== false };
    }).sort((a,b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));
    const table = rows.length ? dataTable({
      compact: true, caption: 'Личные счета',
      columns: [
        { key: 'code', label: 'Код', sortable: false },
        { key: 'name', label: 'Клиент', sortable: false, render: row => '<button type="button" data-personal-account-person="' + escapeHtml(row.id) + '"><span class="people-table-person"><span class="people-table-person__name">' + escapeHtml(row.name) + '</span>' + (row.phone ? '<span class="people-table-person__phone">' + escapeHtml(row.phone) + '</span>' : '') + '</span></button>' },
        { key: 'balance', label: 'Остаток', sortable: false },
        { key: 'debt', label: 'Задолженность', sortable: false },
        { key: 'visible', label: 'Показать', sortable: false, narrow: true, render: row => compactCheck({
          checked: row.visible, data: `data-personal-account-row-visible="${escapeHtml(row.id)}"`, aria: `Показать карту клиенту ${row.name}`,
        }) },
      ], rows,
    }) : emptyState('Личных счетов с движениями пока нет', 'Здесь появятся клиенты после операций по личному счёту.');
    root.innerHTML = page([loyaltyHeader('Личный счёт'), `<div data-personal-account-list-host>${table}</div>`]);
    const [toolbar] = setV2ZHeaderRows(root, ['<div class="v2-desktop-tool-row"><div class="v2-desktop-tool-actions">' + auditButton + button(VIEW_ICON, { variant: 'secondary', className: 'v2-desktop-tool-icon', data: 'data-personal-account-view title="Вид"', aria: 'Вид' }) + '</div></div>'], { desktopTitle: 'Личный счёт' });
    toolbar?.querySelector('[data-personal-account-audit]')?.addEventListener('click', () => openPersonalAccountAudit(root,audit));
    toolbar?.querySelector('[data-personal-account-view]')?.addEventListener('click', () => {
      const first = values[0];
      openLoyaltyAppearanceQ(root, { type: 'personal-account', fields: () => personalAccountCardFields({ person: first?.person || people[0] || {}, balance: first?.account?.balance || 0, debt: first?.account?.debtTotal || 0 }), onSaved: () => renderPersonalAccount(root) });
    });
    root.querySelectorAll('[data-personal-account-row-visible]').forEach(control => {
      const item = values.find(({ person }) => personKey(person) === control.dataset.personalAccountRowVisible);
      if (item) bindAccountVisibility(control, item.person, saved => { item.account = saved; });
    });
    root.querySelectorAll('[data-personal-account-person]').forEach(node => {
      const row = node.closest('tr');
      const open = () => openAccount(node.dataset.personalAccountPerson);
      if (row) {
        row.dataset.personalAccountOpenRow = node.dataset.personalAccountPerson;
        row.addEventListener('click', event => {
          if (event.target.closest('[data-table-column="visible"]')) return;
          void open();
        });
      } else node.addEventListener('click', open);
    });
    notifyLoyaltyContext();
    return;
  }
  const cards = values.length
    ? entityCardStack(values.map(({ account, person }) => personalAccountVisualCard({
        person,
        balance: account.balance,
        debt: account.debtTotal,
        data: `data-personal-account-person="${personKey(person)}"`,
        aria: `Открыть Личный счёт ${personLabel(person)}`,
      })))
    : emptyState('Личных счетов с движениями пока нет', 'Здесь появятся клиенты после операций по личному счёту.');

  root.innerHTML = page([
    loyaltyHeader('Личный счёт'),
    cards,
  ]);

  const viewMarkup='<div class="ui-header-actions">'+auditButton+button(VIEW_ICON,{variant:'secondary',data:'data-personal-account-view',aria:'Вид'})+'</div>';
  let [viewRow]=setV2ZHeaderRows(root,[viewMarkup]);
  if(!viewRow){root.insertAdjacentHTML('afterbegin',viewMarkup);viewRow=root;}
  viewRow.querySelector('[data-personal-account-audit]')?.addEventListener('click', () => openPersonalAccountAudit(root,audit));
  viewRow.querySelector('[data-personal-account-view]')?.addEventListener('click',()=>openLoyaltyAppearanceQ(root, {
    type: 'personal-account',
    fields: () => {
      const first = values[0];
      return personalAccountCardFields({
        person: first?.person || people[0] || {},
        balance: first?.account?.balance || 0,
        debt: first?.account?.debtTotal || 0,
      });
    },
    onSaved: () => renderPersonalAccount(root),
  }));
  root.querySelectorAll('[data-personal-account-person]').forEach((node) => {
    node.addEventListener('click', () => openAccount(node.dataset.personalAccountPerson));
  });
  notifyLoyaltyContext();
}

export { renderPersonalAccount as render };
