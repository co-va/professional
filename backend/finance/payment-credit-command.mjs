import { createHash } from 'node:crypto';
import { planDepositFromRecordAdvance } from './deposit-advance.mjs';
import { acceptsProgramPaymentCredit } from './payment-credit-targets.mjs';
import { depositFundingProgress } from '../../core/loyalty/deposit/funding-progress.js';

const key = (v) => String(v ?? '').trim();
const cents = v => {
  const num = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof num !== 'number' || !Number.isFinite(num) || num < 0 ||
      !Number.isSafeInteger(Math.round(num * 100)) || Math.abs(num * 100 - Math.round(num * 100)) > 1e-5) {
    throw new RangeError('INVALID_CREDIT_AMOUNT');
  }
  return Math.round(num * 100);
};
const rubles = v => v / 100;
const millis = v => {
  if (typeof v !== 'string' || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(v) || !Number.isFinite(Date.parse(v))) throw new Error('INVALID_RECEIPT_TIME');
  return Date.parse(v);
};

export function acceptedCashReceipt(snapshot) {
  const { tenantId, record, receipt, ledger, dependentOperations } = snapshot;
  const personKey = key(record?.personKey);
  const recordId = key(record?.id);
  if (!key(tenantId) || !personKey || !recordId ||
      receipt?.tenantId !== tenantId || receipt?.recordId !== recordId || receipt?.personKey !== personKey ||
      receipt?.kind !== 'payment' || receipt?.status !== 'completed' || !key(receipt?.id)) {
    throw new Error('RECEIPT_NOT_AVAILABLE');
  }
  if (!Array.isArray(dependentOperations) || dependentOperations.length || receipt.creditedTo ||
      cents(receipt.tips ?? 0) || receipt.hasNonCashSources) {
    throw new Error('RECEIPT_HAS_DEPENDENCIES');
  }
  const received = cents(receipt.serviceAmount);
  if (!received || !Array.isArray(ledger) || !ledger.length) throw new Error('CASH_FACTS_MISSING');
  millis(receipt.occurredAt);
  millis(receipt.revisionAt);
  const seen = new Set();
  const receipts = ledger.map(entry => {
    const id = key(entry.id), walletId = key(entry.walletId);
    const amount = cents(entry.amount);
    if (!id || seen.has(id) || !walletId || !amount || entry.tenantId !== tenantId || entry.receiptId !== receipt.id ||
        entry.direction !== 'IN' || !['SERVICE_PREPAYMENT','SERVICE_REVENUE'].includes(entry.economicType) ||
        millis(entry.occurredAt) !== millis(receipt.occurredAt)) {
      throw new Error('CASH_FACTS_MISMATCH');
    }
    seen.add(id);
    return { id, walletId, amount: rubles(amount), occurredAt: entry.occurredAt };
  }).sort((a,b) => a.id.localeCompare(b.id));
  if (receipts.reduce((sum,entry) => sum + cents(entry.amount), 0) !== received) throw new Error('CASH_FACTS_MISMATCH');
  const facts = { tenantId, recordId, personKey, receiptId:receipt.id, amount:rubles(received),
    occurredAt:receipt.occurredAt, revisionAt:receipt.revisionAt, ledger:receipts };
  const expectedFingerprint = createHash('sha256').update(JSON.stringify(facts)).digest('hex');
  return { ...facts, expectedFingerprint };
}

// The read adapter must assemble authenticated, same-tenant persisted facts.
// The write adapter must check expectedFingerprint again under the same lock
// as its atomic destination credit. This planner does not post money itself.
export function preparePaymentCredit(snapshot, choice) {
  const receipt = acceptedCashReceipt(snapshot);
  const assignedAt = snapshot.commandAt;
  if (millis(assignedAt) < millis(receipt.occurredAt)) throw new Error('CREDIT_BEFORE_RECEIPT');
  const requestId = key(choice.requestId);
  if (!requestId) throw new Error('MISSING_REQUEST_ID');
  const additionalCash = rubles(cents(choice.additionalCash ?? 0));
  const destination = choice.destination;
  const head = { requestId, receipt, assignedAt, preserveOriginalCash:true };
  if (destination === 'personal-account') {
    if (additionalCash || choice.settleVisit) throw new Error('SEPARATE_ACCOUNT_ACTION');
    return { ...head, destination: { kind:'personal-account', personKey:receipt.personKey },
      move: { amount:receipt.amount, receiptId:receipt.receiptId }, newCashReceipt:null, visitSettlement:null };
  }

  const program = snapshot.programs?.find(row => 'program:deposit:'+encodeURIComponent(key(row.id)) === destination);
  if (!acceptsProgramPaymentCredit(program, snapshot.businessDay)) throw new Error('PROGRAM_NOT_AVAILABLE');
  const funded = rubles(cents(receipt.amount) + cents(additionalCash));
  const funding = depositFundingProgress({ terms:program, fundedAmount:funded });
  if (funding.fixed && cents(funded) > cents(funding.nominal)) throw new Error('OVER_DEPOSIT_NOMINAL');
  const walletId = key(choice.walletId);
  if (additionalCash && (!walletId || !(snapshot.availableWalletIds || []).includes(walletId))) throw new Error('WALLET_REQUIRED');
  let visitSettlement = null;
  if (choice.settleVisit) {
    if (millis(assignedAt) < millis(snapshot.record.startsAt)) throw new Error('VISIT_NOT_STARTED');
    visitSettlement = planDepositFromRecordAdvance({
      recordId:receipt.recordId, personKey:receipt.personKey, program, recordedAt:assignedAt,
      businessDay:snapshot.businessDay, serviceItems:snapshot.record.serviceItems,
      advances:[{ operationId:receipt.receiptId, occurredAt:receipt.occurredAt, availableAmount:receipt.amount,
        recordId:receipt.recordId, personKey:receipt.personKey }],
      additionalCash, walletId,
    }).settlement;
  }
  return { ...head,
    destination:{ kind:'deposit-program', programId:program.id, label:program.name },
    move:{ amount:receipt.amount, receiptId:receipt.receiptId }, funding,
    newCashReceipt:additionalCash ? { walletId, amount:additionalCash, occurredAt:assignedAt } : null,
    visitSettlement,
  };
}
