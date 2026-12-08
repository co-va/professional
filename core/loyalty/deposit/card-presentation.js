import { normalizeEntityCardAppearance, remapEntityCardAppearanceFields, entityCardDefaultRows, hasConfiguredEntityCardAppearance } from '../../../ui/ui.js';
import { getCardAppearanceTemplate } from '../../card-appearance-templates.js';

const SCOPE = 'loyalty-deposit';


function moneyValue(value) {
  if (value === null || value === undefined || value === '') return '';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value);
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
    .format(Math.max(0, amount)).replaceAll('\u00a0', ' ') + ' ₽';
}

// Only payments consume a deposit for services. Returns and benefit accruals
// do not count as spending; a payment reversal reduces the net spent amount.
export function depositSpentAmount(deposit = {}) {
  if (!Array.isArray(deposit?.history)) return null;
  const spent = deposit.history.reduce((sum, entry) => {
    if (!['payment', 'deposit-import-spend'].includes(entry?.kind)) return sum;
    const amount = Number(entry?.amount);
    if (!Number.isFinite(amount) || amount <= 0) return sum;
    const direction = String(entry?.direction || '').toUpperCase();
    return direction === 'OUT' ? sum + amount : direction === 'IN' ? sum - amount : sum;
  }, 0);
  return Math.max(0, spent);
}

// Funding completion is separate from the Deposit lifecycle (active/expired).
// Finance/Deposit owns fundedAmount; the presentation never writes a status.
export function depositFundingProgress(deposit = {}) {
  const terms = deposit?.terms && typeof deposit.terms === 'object' ? deposit.terms : {};
  const amount = Number(terms.amount);
  const nominal = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const fixed = nominal > 0 && String(terms.amountMode || 'fixed') === 'fixed';
  const fundedRaw = Number(deposit?.fundedAmount);
  const funded = Number.isFinite(fundedRaw) ? Math.max(0, fundedRaw) : 0;
  const due = fixed ? Math.max(0, Math.round((nominal - funded) * 100) / 100) : null;
  return { fixed, nominal: fixed ? nominal : null, funded, due, paid: fixed && due <= 0.009 };
}

// Funding state is a presentation of the immutable assigned terms; it never
// changes the deposit lifecycle, recorded payments or canonical amounts.
export function depositFundingListStatus(deposit = {}, at = new Date()) {
  const progress = depositFundingProgress(deposit);
  if (deposit.status === 'pending') return { label: 'Ожидает оплаты', amount: progress.due };
  if (deposit.status !== 'active' || !progress.fixed) return null;
  if (progress.paid) return { label: 'Оплачено', amount: null };
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  const terms = deposit.terms || {};
  const start = ['dated', 'fixed'].includes(String(terms.termMode || '').toLowerCase())
    ? String(terms.termStartDate || '').slice(0, 10) : '';
  const future = /^\d{4}-\d{2}-\d{2}$/.test(start) && start > day;
  return { label: future ? 'К оплате' : 'Задолженность', amount: progress.due };
}

export function depositCardScope() {
  return SCOPE;
}

export function depositCardAppearance(program = {}) {
  if (hasConfiguredEntityCardAppearance(program.cardAppearance)) return remapEntityCardAppearanceFields(program.cardAppearance, {metaLeft:'benefit',metaRight:'nominal'});
  const template = getCardAppearanceTemplate(SCOPE);
  if (hasConfiguredEntityCardAppearance(template?.appearance)) return remapEntityCardAppearanceFields(template.appearance, {metaLeft:'benefit',metaRight:'nominal'});
  return normalizeEntityCardAppearance({
    lines: entityCardDefaultRows([
      { row: 1, field: 'uei', bold: true },
      { row: 2, field: 'status', column:'right', align: 'right' },
      { row: 6, field: 'title', size: 'xl', bold: true },
      { row: 7, field: 'subtitle' },
      { row: 8, field: 'benefit', column:'left' },
      { row: 9, field: 'nominal', column:'right', align: 'right' },
    ]),
  });
}

export function depositCardPhoto(program = {}) {
  return String(program.photo ?? getCardAppearanceTemplate(SCOPE)?.photo ?? '');
}

export function depositCardPhotoPosition(program = {}) {
  return String(program.photoPosition || getCardAppearanceTemplate(SCOPE)?.photoPosition || '50% 50%');
}

// One status label for the Deposit program and its assigned Person card.
// Rendering still reflects each entity's actual status.
export function depositCardStatusLabel(status = '') {
  if (status === 'pending') return 'Ожидает оплаты';
  if (status === 'paused') return 'Приостановлена';
  if (status === 'closed' || status === 'ended') return 'Завершена';
  if (status === 'expired') return 'Списан';
  return 'Активна';
}

export function depositCardFields({
  uei = '',
  title = 'Депозит',
  subtitle = 'Депозит',
  status = '',
  benefit = '',
  nominal = null,
  funded = null,
  spent = null,
  balance = null,
  toFund = null,
} = {}) {
  return [
    { value: 'uei', label: 'Код программы', text: String(uei || '') },
    { value: 'title', label: 'Название программы', text: String(title || 'Депозит') },
    { value: 'subtitle', label: 'Срок действия', text: String(subtitle || 'Депозит') },
    { value: 'status', label: 'Статус', text: String(status || '') },
    { value: 'benefit', label: 'Условие выгоды', text: String(benefit || '') },
    { value: 'nominal', label: 'Номинал программы', text: moneyValue(nominal) },
    { value: 'funded', label: 'Внесено клиентом', text: moneyValue(funded) },
    { value: 'spent', label: 'Списано за услуги', text: moneyValue(spent) },
    { value: 'balance', label: 'Остаток депозита', text: moneyValue(balance) },
    { value: 'toFund', label: 'Осталось внести', text: moneyValue(toFund) },
  ];
}
