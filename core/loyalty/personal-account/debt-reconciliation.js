import { calculateSettlementPaymentState, financialMoney, normalizeStoredSettlement } from '../../finance/rules.js';

function key(value) { return String(value ?? '').trim(); }

export function hasOpenVisitDebt(account) {
  return account?.debts?.some(debt => debt.sourceType === 'record' && key(debt.sourceId) && financialMoney(debt.outstandingAmount) > 0) === true;
}

export function readVisitDebtProof(account, debt, { settlements, movements } = {}) {
  const id = key(debt?.sourceId);
  if (debt?.sourceType !== 'record' || !id || !settlements || !movements) return null;
  const settlement = normalizeStoredSettlement(settlements.get(id));
  if (!settlement || settlement.planTotal <= 0) return null;
  const members = new Set([account.personKey, ...(Array.isArray(account.memberKeys) ? account.memberKeys : [])].map(key).filter(Boolean));
  const recordFacts = (movements.get(id) || []).filter(fact => fact.status === 'completed'
    && (fact.incomeType === 'payment' || fact.expenseType === 'refund'));
  const paid = recordFacts.filter(fact => fact.incomeType === 'payment' && financialMoney(fact.serviceAmount) > 0);
  return {
    ...calculateSettlementPaymentState(settlement, recordFacts),
    verified: paid.length > 0 && paid.every(fact => members.has(key(fact.person?.key || fact.person?.personKey))),
    payerUnverified: paid.some(fact => !members.has(key(fact.person?.key || fact.person?.personKey))),
  };
}

// The stored debt is the historical fact; confirmed payments minus refunds
// against the same visit determine whether it is still outstanding. Unknown
// links, manual debts, and partial or cancelled payments leave it untouched.
export function reconcileVisitDebts(account, { settlements, movements } = {}) {
  if (!hasOpenVisitDebt(account) || !settlements || !movements) return account;
  let cleared = 0;
  const debts = account.debts.map(debt => {
    const outstanding = financialMoney(debt.outstandingAmount);
    if (outstanding <= 0) return debt;
    const proof = readVisitDebtProof(account, debt, { settlements, movements });
    if (!proof?.verified || !proof.fullyPaid) return debt;
    cleared += outstanding;
    return { ...debt, outstandingAmount: 0, status: 'closed' };
  });
  if (!cleared) return account;
  const remaining = financialMoney(debts.reduce((total, debt) => total + financialMoney(debt.outstandingAmount), 0));
  return { ...account, debts, debtTotal: Math.max(remaining, financialMoney(account.debtTotal - cleared)) };
}
