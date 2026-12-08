import { loyaltyReportTotals } from './dds/documents.js';
import { readFinanceState } from './data.js';
import { financialNumber } from './rules.js';

function sourceKey(source = null) {
  return `${String(source?.type || '')}:${String(source?.id || '')}`;
}

function isActiveMovement(item = null) {
  return item?.status !== 'cancelled';
}

function operationMovement(operation = null) {
  if (!operation || operation.kind === 'cancel' || operation.kind === 'transfer') return null;
  const data = operation?.data && typeof operation.data === 'object' ? operation.data : {};
  const source = operation?.source && typeof operation.source === 'object' ? { ...operation.source } : null;
  const total = Math.max(0, financialNumber(data.total));
  const serviceAmount = Math.max(0, financialNumber(data.serviceAmount));
  const tips = Math.max(0, financialNumber(data.tips));
  const base = {
    id: String(operation.operationId || ''),
    status: String(operation.status || 'completed'),
    source,
    workplace: String(data.workplace || ''),
    person: data.person && typeof data.person === 'object' ? { ...data.person } : null,
    financeEntityType: String(data.financeEntityType || ''),
    financeEntityId: String(data.financeEntityId || ''),
    financeEntityName: String(data.financeEntityName || ''),
    total,
    serviceAmount,
    tips,
    finance: data.settlement && typeof data.settlement === 'object' ? { ...data.settlement } : null,
    occurredAt: String(operation.occurredAt || ''),
    recordedAt: String(operation.recordedAt || ''),
    createdAt: String(operation.recordedAt || operation.occurredAt || ''),
    paymentTiming:String(data.paymentTiming||''),
  };

  if (operation.kind === 'payment') {
    const allocations = Array.isArray(data.allocations) ? data.allocations.map((entry) => ({ ...entry })) : [];
    return {
      ...base,
      movementType: 'income',
      incomeType: 'payment',
      allocations,
      depositAllocations: Array.isArray(data.depositAllocations) ? data.depositAllocations.map((entry) => ({ ...entry })) : [],
      personalAccountAmount: Math.max(0, financialNumber(data.personalAccountAmount)),
      walletId: allocations.length === 1 ? String(allocations[0]?.walletId || '') : '',
      walletName: allocations.length === 1 ? String(allocations[0]?.walletName || '') : '',
      paidAt: String(operation.occurredAt || ''),
    };
  }

  if (operation.kind === 'manual-income' || operation.kind === 'loan-received' || operation.kind === 'investment-received') {
    return {
      ...base,
      movementType: 'income',
      incomeType: operation.kind === 'manual-income' ? 'manual' : String(operation.kind || ''),
      walletId: String(data.walletId || ''),
      walletName: String(data.walletName || ''),
      articleId: String(data.articleId || ''),
      note: String(data.note || ''),
      paidAt: String(operation.occurredAt || ''),
    };
  }

  return {
    ...base,
    movementType: 'expense',
    expenseType: operation.kind === 'refund'
      ? 'refund'
      : (operation.kind === 'manual-expense' ? 'manual' : String(operation.kind || 'expense')),
    originalPaymentId: String(operation.originalOperationId || ''),
    walletId: String(data.walletId || ''),
    walletName: String(data.walletName || ''),
    reason: String(data.reason || ''),
    note: String(data.note || ''),
    refundedAt: String(operation.occurredAt || ''),
  };
}

function operationMovements(state = readFinanceState()) {
  return (Array.isArray(state.operations) ? state.operations : [])
    .map(operationMovement)
    .filter(Boolean)
    .sort((a, b) => String(a?.occurredAt || '').localeCompare(String(b?.occurredAt || '')));
}

function refundsForPayment(state, paymentId) {
  return operationMovements(state).filter((item) => isActiveMovement(item)
    && item?.movementType === 'expense'
    && item?.expenseType === 'refund'
    && String(item?.originalPaymentId || '') === String(paymentId || ''));
}

export function getDDSIncome() {
  return operationMovements().filter((item) => item.movementType === 'income').map((item) => ({ ...item }));
}

export function getDDSExpenses() {
  return operationMovements().filter((item) => item.movementType === 'expense').map((item) => ({ ...item }));
}

export function getDDSMovements() {
  return operationMovements().map((item) => ({ ...item }));
}

export function getDDSMovementsForSource(type, id) {
  const key = `${String(type || '')}:${String(id || '')}`;
  return getDDSMovements().filter((item) => sourceKey(item?.source) === key);
}

export function getActiveDDSMovements() {
  return getDDSMovements().filter(isActiveMovement);
}

export function indexActiveDDSMovementsBySource(type) {
  const index = new Map();
  for (const movement of getActiveDDSMovements()) {
    if (movement.source?.type !== type || !movement.source?.id) continue;
    const id = String(movement.source.id);
    const entries = index.get(id) || [];
    entries.push(movement);
    index.set(id, entries);
  }
  return index;
}

export function getActiveDDSMovementsForSource(type, id) {
  const key = `${String(type || '')}:${String(id || '')}`;
  return getActiveDDSMovements().filter((item) => sourceKey(item?.source) === key);
}

function projectLedgerEntry(state, entry) {
  const operation = state.operations.find((item) => String(item?.operationId || '') === String(entry?.operationId || '')) || null;
  const data = operation?.data && typeof operation.data === 'object' ? operation.data : {};
  const settlement = data?.settlement && typeof data.settlement === 'object' ? data.settlement : null;
  const sourceDetails = (Array.isArray(settlement?.items) ? settlement.items : [])
    .map((item) => String(item?.name || '').trim())
    .filter(Boolean)
    .join(', ');
  const amount = Math.max(0, financialNumber(entry?.amount));
  return {
    ...entry,
    operationKind: operation?.kind || '',
    operationStatus: operation?.status || 'completed',
    ledgerType: entry?.economicType || operation?.kind || 'ledger',
    movementType: entry?.direction === 'OUT' ? 'expense' : 'income',
    total: entry?.direction === 'OUT' ? -amount : amount,
    occurredAt: entry?.occurredAt || operation?.occurredAt || '',
    recordedAt: entry?.recordedAt || operation?.recordedAt || '',
    person: data?.person || null,
    workplace: data?.workplace || '',
    source: entry?.source || operation?.source || null,
    sourceDetails,
    operationTotal: Math.max(0, financialNumber(data?.total)),
    allocations: (Array.isArray(data?.allocations) ? data.allocations : []).map((item) => ({ ...item })),
    settlementItems: (Array.isArray(settlement?.items) ? settlement.items : []).map((item) => ({ ...item })),
    financeEntityType: String(data?.financeEntityType || ''),
    financeEntityId: String(data?.financeEntityId || ''),
    financeEntityName: String(data?.financeEntityName || ''),
    note: entry?.note || data?.note || '',
    counterparty: data?.counterparty || '',
  };
}

export function getLedgerEntries() {
  const state = readFinanceState();
  return state.ledger
    .map((entry) => projectLedgerEntry(state, entry))
    .sort((a, b) => String(a?.occurredAt || '').localeCompare(String(b?.occurredAt || '')));
}

export function getLedgerEntriesForSource(type, id) {
  const key = `${String(type || '')}:${String(id || '')}`;
  return getLedgerEntries().filter((entry) => sourceKey(entry?.source) === key);
}

export function getWalletDDSMovements(walletId) {
  const id = String(walletId || '');
  return getLedgerEntries().filter((entry) => String(entry?.walletId || '') === id);
}

export function getFinanceEntityMovements(type, id) {
  const entityType = String(type || '');
  const entityId = String(id || '');
  return getLedgerEntries().filter((entry) => String(entry?.financeEntityType || '') === entityType
    && String(entry?.financeEntityId || '') === entityId);
}

export function getFinanceEntityBalance(type, id) {
  const total = getFinanceEntityMovements(type, id)
    .filter((entry) => entry?.operationStatus !== 'cancelled' && entry?.economicType !== 'REVERSAL')
    .reduce((sum, entry) => {
      const amount = Math.max(0, financialNumber(entry?.amount));
      return sum + (entry?.direction === 'OUT' ? -amount : amount);
    }, 0);
  return Math.round(total * 100) / 100;
}

export function getRefundsForPayment(paymentId) {
  return refundsForPayment(readFinanceState(), paymentId).map((item) => ({ ...item }));
}

export function getPaymentRemaining(paymentId) {
  const state = readFinanceState();
  const payment = operationMovements(state).find((item) => item?.movementType === 'income'
    && item?.incomeType === 'payment'
    && String(item?.id || '') === String(paymentId || ''));
  if (!payment || !isActiveMovement(payment)) return 0;
  const refunded = refundsForPayment(state, payment.id)
    .reduce((sum, item) => sum + Math.max(0, financialNumber(item?.total)), 0);
  return Math.max(0, financialNumber(payment.total) - refunded);
}


function reportBoundary(value, fallback) {
  if (value instanceof Date) return value.getTime();
  if (value == null || value === '') return fallback;
  const time = new Date(String(value)).getTime();
  return Number.isFinite(time) ? time : fallback;
}

function addBreakdown(map, key, label, direction, amount) {
  const id = String(key || 'unknown');
  const current = map.get(id) || { id, label: String(label || key || 'Без значения'), incoming: 0, outgoing: 0, net: 0 };
  if (direction === 'OUT') current.outgoing += amount;
  else current.incoming += amount;
  current.net = current.incoming - current.outgoing;
  map.set(id, current);
}

const reportCashRoutes = new Set([
  'SERVICE_REVENUE','PRODUCT_REVENUE','SERVICE_PREPAYMENT','SERVICE_REFUND','PRODUCT_REFUND','TIPS_REFUND','TIPS','PRODUCT_TIPS',
]);
function reportCashParts(operation, entry, amount) {
  const fallback = [{ economicType:String(entry?.economicType || ''), amount }];
  if (!entry?.entryId || !['payment','refund'].includes(String(operation?.kind || ''))) return fallback;
  const movements = Array.isArray(operation.data?.positionMovements) ? operation.data.positionMovements : [];
  const parts = movements.filter(row => row?.sourceKind === 'wallet' && String(row.entryId) === String(entry.entryId) &&
    String(row.sourceId) === String(entry.walletId));
  const minor = n => Math.round(n * 100);
  if (!parts.length || parts.some(row => !reportCashRoutes.has(row.route) || financialNumber(row.amount) <= 0) ||
      parts.reduce((sum,row) => sum + minor(financialNumber(row.amount)), 0) !== minor(amount)) return fallback;
  return parts.map(row => ({ economicType:row.route, amount:minor(financialNumber(row.amount))/100 }));
}

export function getZReport({ from = null, to = null } = {}) {
  const fromMs = reportBoundary(from, Number.NEGATIVE_INFINITY);
  const toMs = reportBoundary(to, Number.POSITIVE_INFINITY);
  const entries = getLedgerEntries().filter((entry) => {
    const time = new Date(String(entry?.occurredAt || '')).getTime();
    if (!Number.isFinite(time) || time < fromMs || time > toMs) return false;
    if (entry?.operationStatus === 'cancelled') return false;
    if (entry?.economicType === 'REVERSAL') return false;
    return true;
  });

  const state = readFinanceState();
  const operations = new Map(state.operations.map(row => [String(row.operationId),row]));
  const walletMap = new Map();
  const articleMap = new Map();
  const economicMap = new Map();
  const totals = {
    incoming: 0,
    outgoing: 0,
    netCash: 0,
    serviceRevenue: 0,
    operatingRevenue: 0,
    productRevenue: 0,
    operatingExpense: 0,
    tax: 0,
    tips: 0,
    refunds: 0,
    loanReceived: 0,
    loanRepaid: 0,
    investmentReceived: 0,
    investmentReturned: 0,
    transferIn: 0,
    transferOut: 0,
    reversalsIn: 0,
    reversalsOut: 0,
  };

  for (const entry of entries) {
    const amount = Math.max(0, financialNumber(entry?.amount));
    const direction = String(entry?.direction || '');
    const economicType = String(entry?.economicType || '');
    if (direction === 'OUT') totals.outgoing += amount;
    else totals.incoming += amount;

    addBreakdown(walletMap, entry?.walletId, entry?.walletName || entry?.walletId, direction, amount);
    addBreakdown(articleMap, entry?.articleId || economicType, entry?.articleName || economicType, direction, amount);
    for (const part of reportCashParts(operations.get(String(entry.operationId)),entry,amount)) {
      const { economicType, amount } = part;
      addBreakdown(economicMap, economicType, economicType, direction, amount);
      if (economicType === 'SERVICE_REVENUE') totals.serviceRevenue += direction === 'OUT' ? -amount : amount;
      else if (economicType === 'OPERATING_REVENUE') totals.operatingRevenue += direction === 'OUT' ? -amount : amount;
      else if (economicType === 'PRODUCT_REVENUE') totals.productRevenue += direction === 'OUT' ? -amount : amount;
      else if (economicType === 'OPERATING_EXPENSE') totals.operatingExpense += direction === 'IN' ? -amount : amount;
      else if (economicType === 'TAX') totals.tax += direction === 'IN' ? -amount : amount;
      else if ((economicType === 'TIPS' || economicType === 'PRODUCT_TIPS')) totals.tips += direction === 'OUT' ? -amount : amount;
      else if (economicType === 'SERVICE_REFUND' || economicType === 'PRODUCT_REFUND' || economicType === 'TIPS_REFUND' || economicType === 'REFUND') totals.refunds += direction === 'IN' ? -amount : amount;
      else if (economicType === 'LOAN_RECEIVED') totals.loanReceived += direction === 'OUT' ? -amount : amount;
      else if (economicType === 'LOAN_REPAYMENT') totals.loanRepaid += direction === 'IN' ? -amount : amount;
      else if (economicType === 'INVESTMENT_RECEIVED') totals.investmentReceived += direction === 'OUT' ? -amount : amount;
      else if (economicType === 'INVESTMENT_RETURN') totals.investmentReturned += direction === 'IN' ? -amount : amount;
      else if (economicType === 'TRANSFER') {
        if (direction === 'OUT') totals.transferOut += amount;
        else totals.transferIn += amount;
      } else if (economicType === 'REVERSAL') {
        if (direction === 'OUT') totals.reversalsOut += amount;
        else totals.reversalsIn += amount;
      }
    }
  }

  const loyalty=loyaltyReportTotals(state.operations,fromMs,toMs);
  totals.incoming = Math.round(totals.incoming * 100) / 100;
  totals.outgoing = Math.round(totals.outgoing * 100) / 100;
  totals.netCash = Math.round((totals.incoming - totals.outgoing) * 100) / 100;

  const normalizeRows = (map) => [...map.values()]
    .map((row) => ({
      ...row,
      incoming: Math.round(row.incoming * 100) / 100,
      outgoing: Math.round(row.outgoing * 100) / 100,
      net: Math.round(row.net * 100) / 100,
    }))
    .sort((a, b) => String(a.label).localeCompare(String(b.label), 'ru'));

  return {
    from: Number.isFinite(fromMs) ? new Date(fromMs).toISOString() : '',
    to: Number.isFinite(toMs) ? new Date(toMs).toISOString() : '',
    entries,
    totals,
    loyalty,
    byWallet: normalizeRows(walletMap),
    byArticle: normalizeRows(articleMap),
    byEconomicType: normalizeRows(economicMap),
  };
}

// Audit-history payment projection belongs to Finance, not People.
// This is read-only: no operations, balances or settlements are persisted here.
const historyText = value => String(value ?? '').trim();
const historyObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const historyMoney = value => Math.round((Number(value) || 0) * 100) / 100;
function historyFactSnapshot(fact = {}) {
  const data = historyObject(fact.data);
  return historyObject(data.after ?? data.current ?? data.deleted);
}
function historyOperationData(fact = {}) {
  return historyObject(historyFactSnapshot(fact).data);
}
function historyLatestBy(items = [], keyOf = item => item?.entityId) {
  const result = new Map();
  for (const item of items) {
    const key = historyText(keyOf(item));
    if (key && !result.has(key)) result.set(key, item);
  }
  return [...result.values()];
}
export function financeHistoryOperation(fact = {}) {
  const row = historyFactSnapshot(fact);
  const data = historyOperationData(fact);
  return {
    id: historyText(row.operationId || fact.entityId),
    kind: historyText(row.kind || fact.eventType),
    status: historyText(row.status || fact.status || 'completed'),
    originalOperationId: historyText(row.originalOperationId),
    occurredAt: historyText(row.occurredAt || fact.occurredAt),
    data,
    total: historyMoney(data.total),
    serviceAmount: historyMoney(data.serviceAmount ?? data.total),
    tips: historyMoney(data.tips),
  };
}

export function recordFinanceFromHistoryFacts(facts = [], recordId = '') {
  const operations = historyLatestBy(facts.filter((fact) => fact.entityType === 'finance-operation'
    && historyText(fact.recordId) === recordId), (fact) => fact.entityId)
    .map(financeHistoryOperation)
    .filter((operation) => operation.id && operation.status !== 'deleted' && operation.kind !== 'cancel');
  const payments = operations.filter((operation) => operation.kind === 'payment' && operation.status !== 'cancelled');
  const refunds = operations.filter((operation) => operation.kind === 'refund' && operation.status !== 'cancelled');
  const paidService = historyMoney(payments.reduce((sum, operation) => sum + operation.serviceAmount, 0));
  const refundedService = historyMoney(refunds.reduce((sum, operation) => sum + operation.serviceAmount, 0));
  const paidTotal = historyMoney(payments.reduce((sum, operation) => sum + operation.total, 0));
  const refundedTotal = historyMoney(refunds.reduce((sum, operation) => sum + operation.total, 0));

  const settlementFact = facts.find((fact) => fact.entityType === 'finance-settlement'
    && historyText(fact.recordId || fact.source?.id) === recordId);
  const settlement = settlementFact ? historyFactSnapshot(settlementFact) : {};
  const planTotal = settlementFact ? historyMoney(settlement.planTotal) : null;
  const netService = historyMoney(Math.max(0, paidService - refundedService));
  const due = planTotal == null ? null : historyMoney(Math.max(0, planTotal - netService));
  const paymentState = !settlementFact ? '' : netService <= 0
    ? (planTotal > 0 ? 'unpaid' : '')
    : due > 0.009 ? 'partial' : 'paid';

  return {
    payments,
    refunds,
    planTotal,
    paidAmount: historyMoney(Math.max(0, paidTotal - refundedTotal)),
    due,
    paymentState,
  };
}
