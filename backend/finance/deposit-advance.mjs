import { acceptsProgramPaymentCredit } from './payment-credit-targets.mjs';
import { calculateSettlement } from '../../core/finance/rules.js';
import { depositFundingProgress } from '../../core/loyalty/deposit/funding-progress.js';

const key = (v) => String(v ?? '').trim();
const amount = (v) => {
  const num = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof num !== 'number' || !Number.isFinite(num) || num < 0 ||
      !Number.isSafeInteger(Math.round(num * 100)) || Math.abs(num * 100 - Math.round(num * 100)) > 1e-5) {
    throw new RangeError('INVALID_AMOUNT');
  }
  return Math.round(num * 100);
};
const rubles = (v) => v / 100;
const timestamp = (v) => {
  if (typeof v !== 'string' || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(v) || !Number.isFinite(Date.parse(v))) {
    throw new RangeError('INVALID_TIMESTAMP');
  }
  return Date.parse(v);
};

// Pure server plan for the approved discount-deposit workflow. The command
// handler must read authenticated, tenant-scoped facts, including only the
// unrefunded/unapplied value of each referenced receipt. Never feed this
// function a discount, prices or available amounts supplied by the browser.
export function planDepositFromRecordAdvance({
  recordId, personKey, program, recordedAt, businessDay, serviceItems, advances, additionalCash = 0, walletId = '',
}) {
  if (!key(recordId) || !key(personKey) || !key(program?.id)) throw new Error('MISSING_SOURCE');
  if (program.benefitType !== 'discount' || !acceptsProgramPaymentCredit(program, businessDay))
    throw new Error('PROGRAM_NOT_AVAILABLE');
  const percent = Number(program.benefitValue);
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) throw new RangeError('INVALID_DISCOUNT');
  const now = timestamp(recordedAt);
  const added = amount(additionalCash);
  if (added && !key(walletId)) throw new Error('WALLET_REQUIRED');
  if (!Array.isArray(advances) || !advances.length) throw new Error('NO_ADVANCE');
  const ids = new Set();
  const credits = advances.map((a) => {
    const operationId = key(a.operationId);
    if (!operationId || ids.has(operationId) || key(a.recordId) !== key(recordId) ||
        key(a.personKey) !== key(personKey)) throw new Error('INVALID_ADVANCE_REFERENCE');
    ids.add(operationId);
    if (timestamp(a.occurredAt) > now) throw new Error('ADVANCE_AFTER_ASSIGNMENT');
    const net = amount(a.availableAmount);
    if (!net) throw new Error('ADVANCE_ALREADY_USED');
    return { originalOperationId: operationId, originalOccurredAt: a.occurredAt, amount: rubles(net) };
  });
  const credited = credits.reduce((sum, a) => sum + amount(a.amount), 0);
  const funded = credited + added;
  if (!Number.isSafeInteger(funded)) throw new RangeError('INVALID_AMOUNT');
  const progress = depositFundingProgress({ terms: program, fundedAmount: rubles(funded) });
  if (progress.fixed && funded > amount(progress.nominal)) throw new Error('OVER_DEPOSIT_NOMINAL');

  if (!Array.isArray(serviceItems) || !serviceItems.length || serviceItems.some(
    (item) => item?.sourceType !== 'procedure' || !key(item.sourceId) ||
      item.price == null || amount(item.price) < 0,
  )) throw new Error('INVALID_SERVICE');
  // Drop the old effective rate; the program selected for this visit is
  // the single source. The existing Finance utility owns rounding/pricing.
  const settlement = calculateSettlement(serviceItems.map(({ pricePercent, ...item }) => item), { pricePercent: percent });
  const serviceDebit = amount(settlement.planTotal);
  if (serviceDebit > funded) throw new Error('INSUFFICIENT_FUNDED_BALANCE');
  return {
    recordId: key(recordId), personKey: key(personKey), programId: key(program.id), assignedAt: recordedAt,
    credits, creditedAmount: rubles(credited),
    cashReceipt: added ? { amount: rubles(added), walletId: key(walletId), occurredAt: recordedAt } : null,
    funding: progress, settlement,
    depositDebit: { amount: rubles(serviceDebit), occurredAt: recordedAt },
    depositBalance: rubles(funded - serviceDebit),
  };
}
