import { calculateSettlementPaymentState, financialMoney, normalizeStoredSettlement } from '../../finance/rules.js';

function key(value) { return String(value ?? '').trim(); }

export function hasOpenVisitDebt(account) {
  return account?.debts?.some(debt => debt.sourceType === 'record' && key(debt.sourceId) && financialMoney(debt.outstandingAmount) > 0) === true;
}

// The stored debt is the historical fact; confirmed payments minus refunds
// against the same visit determine whether it is still outstanding. Unknown
// links, manual debts, and partial or cancelled payments leave it untouched.
export function reconcileVisitDebts(account, { settlements, movements } = {}) {
  if (!hasOpenVisitDebt(account) || !settlements || !movements) return account;
  const members = new Set([account.personKey, ...(Array.isArray(account.memberKeys) ? account.memberKeys : [])].map(key).filter(Boolean));
  let cleared = 0;
  const debts = account.debts.map(debt => {
    const id = key(debt.sourceId);
    const outstanding = financialMoney(debt.outstandingAmount);
    if (debt.sourceType !== 'record' || !id || outstanding <= 0) return debt;
    const settlement = normalizeStoredSettlement(settlements.get(id));
    if (!settlement || settlement.planTotal <= 0) return debt;
    const recordFacts = (movements.get(id) || []).filter(fact => fact.status === 'completed'
      && (fact.incomeType === 'payment' || fact.expenseType === 'refund'));
    const payments = recordFacts.filter(fact => fact.incomeType === 'payment' && financialMoney(fact.serviceAmount) > 0);
    if (!payments.length || payments.some(fact => !members.has(key(fact.person?.key || fact.person?.personKey)))) return debt;
    if (!calculateSettlementPaymentState(settlement, recordFacts).fullyPaid) return debt;
    cleared += outstanding;
    return { ...debt, outstandingAmount: 0, status: 'closed' };
  });
  if (!cleared) return account;
  const remaining = financialMoney(debts.reduce((total, debt) => total + financialMoney(debt.outstandingAmount), 0));
  return { ...account, debts, debtTotal: Math.max(remaining, financialMoney(account.debtTotal - cleared)) };
}
