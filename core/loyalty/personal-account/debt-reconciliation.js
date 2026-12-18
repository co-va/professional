import { calculateSettlementPaymentState, financialMoney, normalizeStoredSettlement } from '../../finance/rules.js';

function key(value) { return String(value ?? '').trim(); }

export function shouldShowPersonalAccount(account) {
  return Boolean(account && (financialMoney(account.balance) > 0 || financialMoney(account.debtTotal) > 0
    || (Array.isArray(account.movements) && account.movements.length > 0)
    || (Array.isArray(account.debts) && account.debts.some(debt => financialMoney(debt.outstandingAmount) > 0))));
}

export function hasOpenVisitDebt(account) {
  return account?.debts?.some(debt => debt.sourceType === 'record'
    && (key(debt.sourceId) || key(debt.data?.paymentOperationId))
    && financialMoney(debt.outstandingAmount) > 0) === true;
}

function matchingSettlement(left, right) {
  const a = normalizeStoredSettlement(left), b = normalizeStoredSettlement(right);
  if (!a?.items.length || !b?.items.length || a.planTotal !== b.planTotal) return false;
  const lines = s => s.items.map(item => JSON.stringify([item.sourceType, item.sourceId, item.planAmount])).sort().join('\n');
  return lines(a) === lines(b);
}

export function readVisitDebtProof(account, debt, { settlements, movements, paymentsById } = {}) {
  const id = key(debt?.sourceId);
  if (debt?.sourceType !== 'record' || !settlements || !movements) return null;
  const origin = paymentsById?.get(key(debt.data?.paymentOperationId));
  const originRecord = key(origin?.source?.id);
  const ownSettlement = normalizeStoredSettlement(settlements.get(id));
  // An old key may be absent from the Journal. Follow only a saved, exact
  // payment reference and the same settlement; never search by amount/date.
  const followsOrigin = !ownSettlement && !(movements.get(id) || []).length
    && origin?.source?.type === 'record' && origin.status === 'completed'
    && matchingSettlement(debt.data?.settlement, settlements.get(originRecord));
  const recordId = followsOrigin ? originRecord : id;
  const settlement = normalizeStoredSettlement(settlements.get(recordId));
  if (!settlement || settlement.planTotal <= 0) return null;
  const members = new Set([account.personKey, ...(Array.isArray(account.memberKeys) ? account.memberKeys : [])].map(key).filter(Boolean));
  const recordFacts = (movements.get(recordId) || []).filter(fact => fact.status === 'completed'
    && (fact.incomeType === 'payment' || fact.expenseType === 'refund'));
  const paid = recordFacts.filter(fact => fact.incomeType === 'payment' && financialMoney(fact.serviceAmount) > 0);
  return {
    ...calculateSettlementPaymentState(settlement, recordFacts),
    recordId,
    followsOrigin,
    verified: paid.length > 0 && paid.every(fact => members.has(key(fact.person?.key || fact.person?.personKey))),
    payerUnverified: paid.some(fact => !members.has(key(fact.person?.key || fact.person?.personKey))),
  };
}

export function orphanVisitDebtCandidates(account, { movements, getRecord } = {}) {
  if (!movements || !getRecord) return [];
  return (account.debts || []).filter(debt => {
    const id = key(debt.sourceId);
    return debt.sourceType === 'record' && key(debt.id) && id && financialMoney(debt.outstandingAmount) > 0
      && !getRecord(id) && !(movements.get(id) || []).length;
  });
}

// This never attaches an old debt to a visit. If the customer's complete
// scoped history shows exactly one settled visit and no occurrence of the old
// source, its orphan row is not a present amount due. Raw history is retained.
export function excludeOrphanVisitDebtFromBalance(account, candidates, history) {
  if (!Array.isArray(history) || candidates.length !== 1) return account;
  const [orphan] = candidates;
  const visits = history.filter(item => item.kind === 'record');
  if (visits.length !== 1) return account;
  const [visit] = visits;
  if (!key(visit.recordId) || key(visit.recordId) === key(orphan.sourceId)
      || visit.status === 'cancelled' || visit.status === 'deleted' || visit.attendance === 'no-show'
      || visit.paymentState !== 'paid' || !Number.isFinite(visit.due) || visit.due !== 0
      || financialMoney(visit.planTotal) <= 0 || !visit.payments?.length) return account;
  const debt = account.debts.find(item => key(item.id) === key(orphan.id) && item.outstandingAmount > 0);
  if (!debt) return account;
  const debts = account.debts.filter(item => item !== debt);
  const remaining = financialMoney(debts.reduce((total, item) => total + financialMoney(item.outstandingAmount), 0));
  return { ...account, debts, debtTotal: Math.max(remaining, financialMoney(account.debtTotal - debt.outstandingAmount)) };
}

export function canFinalizeCorrectedVisitDebt(proof, recordId) {
  return Boolean(proof?.verified && proof.fullyPaid && !proof.followsOrigin
    && key(recordId) && key(proof.recordId) === key(recordId));
}

// The stored debt is the historical fact; confirmed payments minus refunds
// against the same visit determine whether it is still outstanding. Unknown
// links, manual debts, and partial or cancelled payments leave it untouched.
export function reconcileVisitDebts(account, context = {}) {
  if (!hasOpenVisitDebt(account) || !context.settlements || !context.movements) return account;
  let cleared = 0;
  const debts = account.debts.map(debt => {
    const outstanding = financialMoney(debt.outstandingAmount);
    if (outstanding <= 0) return debt;
    const proof = readVisitDebtProof(account, debt, context);
    if (!proof?.verified || !proof.fullyPaid) return debt;
    cleared += outstanding;
    return { ...debt, outstandingAmount: 0, status: 'closed' };
  });
  if (!cleared) return account;
  const remaining = financialMoney(debts.reduce((total, debt) => total + financialMoney(debt.outstandingAmount), 0));
  return { ...account, debts, debtTotal: Math.max(remaining, financialMoney(account.debtTotal - cleared)) };
}
