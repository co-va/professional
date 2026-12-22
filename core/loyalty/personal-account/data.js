import { apiRequest as request, apiResponseJson as responsePayload, getAuthToken } from '../../auth.js';
import { readFinanceState } from '../../finance/data.js';
import { indexActiveDDSMovementsBySource } from '../../finance/read.js';
import { loadFinanceState } from '../../runtime/auxiliary-state.js';
import { getRecordRow } from '../../record/data.js';
import { canFinalizeCorrectedVisitDebt, excludeOrphanVisitDebtFromBalance, hasOpenVisitDebt, orphanVisitDebtCandidates, readVisitDebtProof, reconcileVisitDebts } from './debt-reconciliation.js';

let accounts = [];
let financeReady = false;
let accountEpoch = 0;
let accountRevision = 0;
export function invalidatePersonalAccountReadRevision(){accountRevision++;}
const orphanProofs = new Map(), orphanLoads = new Map();
let historyRevision = 0;
const responseSessions = new WeakMap();
function assertAccountSession(session){
  if(!session || session.epoch!==accountEpoch || session.token!==getAuthToken())
    throw new Error('Сеанс изменился. Откройте Личный счёт заново.');
}
async function apiRequest(path,options){
  const session={epoch:accountEpoch,token:getAuthToken()};
  const response=await request(path,options);
  assertAccountSession(session);
  responseSessions.set(response,session);
  return response;
}
async function payload(response,message){
  const value=await responsePayload(response,message);
  assertAccountSession(responseSessions.get(response));
  return value;
}
if (typeof window !== 'undefined') {
  const invalidateHistory = () => { historyRevision += 1; orphanProofs.clear(); orphanLoads.clear(); };
  window.addEventListener('professional:records-changed', invalidateHistory);
  window.addEventListener('professional:dds-changed', invalidateHistory);
  window.addEventListener('professional:auth-logout', () => {
    accounts = [];
    financeReady = false;
    accountEpoch += 1;
    invalidateHistory();
  });
}

async function loadDebtFinance(rows, epoch) {
  if (financeReady || !rows.some(hasOpenVisitDebt)) return;
  try {
    const snapshot = await loadFinanceState();
    if (epoch === accountEpoch && Array.isArray(snapshot?.settlements) && Array.isArray(snapshot?.operations)) financeReady = true;
  } catch {
    // Keep the stored debt if the current ledger cannot be verified.
  }
}

function reconciliationContext(rows) {
  if (!financeReady || !rows.some(hasOpenVisitDebt)) return undefined;
  const settlements = new Map(readFinanceState().settlements.filter(row => row.source.type === 'record')
    .map(row => [row.source.id, row.settlement]));
  const movements = indexActiveDDSMovementsBySource('record');
  const paymentsById = new Map([...movements.values()].flat()
    .filter(fact => fact.incomeType === 'payment' && fact.id).map(fact => [fact.id, fact]));
  return { settlements, movements, paymentsById };
}

function orphanCandidates(account, context) {
  return orphanVisitDebtCandidates(account, { movements:context?.movements, getRecord:getRecordRow });
}

function orphanProofKey(account, candidates) {
  return JSON.stringify([account.personKey, candidates.map(debt=>[debt.id, debt.sourceId, debt.updatedAt, debt.outstandingAmount])]);
}

function accountProjection(account, context) {
  const reconciled = reconcileVisitDebts(account, context);
  const candidates = orphanCandidates(reconciled, context);
  const proof = orphanProofs.get(orphanProofKey(account, candidates));
  const visible = proof && Date.now()-proof.checkedAt<30000
    ? excludeOrphanVisitDebtFromBalance(reconciled, candidates, proof.history) : reconciled;
  const active = new Set(visible.debts.filter(debt=>debt.outstandingAmount>0.009).map(debt=>debt.id));
  const unknown = new Set(candidates.map(debt=>debt.id));
  const debtAudit = account.debts.filter(debt => debt.id && debt.outstandingAmount>0.009
    && (unknown.has(debt.id)||!active.has(debt.id))).map(debt => ({
    id:debt.id, occurredAt:debt.occurredAt, amount:debt.outstandingAmount,
    active:active.has(debt.id),
  }));
  return debtAudit.length ? { ...visible, debtAudit } : visible;
}

async function verifyOrphanHistories(rows, epoch) {
  const context = reconciliationContext(rows);
  if (!context) return;
  const candidates = rows.filter(row => orphanCandidates(reconcileVisitDebts(row, context), context).length === 1);
  if (!candidates.length) return;
  const revision = historyRevision;
  const { getPersonHistory } = await import('../../people/history.js');
  const verify = row => {
    const key = orphanProofKey(row, orphanCandidates(reconcileVisitDebts(row, context), context));
    const prior = orphanProofs.get(key);
    if (prior && Date.now()-prior.checkedAt<30000) return;
    if (!orphanLoads.has(key)) {
      const request = getPersonHistory(row.personKey, { requireComplete:true }).then(history => {
        if (epoch === accountEpoch && revision === historyRevision) orphanProofs.set(key, { history, checkedAt:Date.now() });
      }).catch(() => {
        // Unavailable/partial audit never excludes a debt.
      }).finally(() => {
        if (orphanLoads.get(key) === request) orphanLoads.delete(key);
      });
      orphanLoads.set(key, request);
    }
    return orphanLoads.get(key);
  };
  for (let offset=0;offset<candidates.length;offset+=3) {
    if (epoch !== accountEpoch || revision !== historyRevision) return;
    await Promise.all(candidates.slice(offset,offset+3).map(verify));
  }
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return String(value ?? '').trim();
}

function money(value) {
  const number = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(number) ? Math.round(Math.max(0, number) * 100) / 100 : 0;
}


function normalizeAccount(value = {}) {
  const account = clone(value) || {};
  account.personKey = text(account.personKey);
  const signedBalance = Number(String(account.balance ?? '').replace(',', '.'));
  account.balance = money(signedBalance);
  account.debtTotal = Math.max(money(account.debtTotal), money(-signedBalance));
  account.spendLimitPercent = Math.max(0, Math.min(100, Number(account.spendLimitPercent ?? 100) || 0));
  account.visibleToEndUser = account.visibleToEndUser !== false;
  account.movements = list(account.movements).map((item) => ({
    ...clone(item),
    amount: money(item?.amount),
    balanceAfter: money(item?.balanceAfter),
    direction: text(item?.direction).toUpperCase(),
  }));
  account.debts = list(account.debts).map((item) => ({
    ...clone(item),
    originalAmount: money(item?.originalAmount),
    outstandingAmount: money(item?.outstandingAmount),
  }));
  return account;
}

function checkedAccount(value,key=''){
  const primary=text(value?.personKey);
  if(!primary||!Array.isArray(value?.movements)||!Array.isArray(value?.debts)
    ||typeof value.balance!=='number'||!Number.isFinite(value.balance)
    ||typeof value.debtTotal!=='number'||!Number.isFinite(value.debtTotal)
    ||(key&&primary!==key&&!list(value.memberKeys).some(member=>text(member)===key)))
    throw new Error('Сервер не подтвердил данные Личного счёта. Проверьте историю перед повтором.');
  return value;
}
function checkedAccountList(values){
  if(!Array.isArray(values))throw new Error('Не удалось загрузить сохранённые Личные счета.');
  const checked=values.map(value=>checkedAccount(value));
  if(new Set(checked.map(value=>text(value.personKey))).size!==checked.length)
    throw new Error('Не удалось загрузить сохранённые Личные счета.');
  return checked;
}
function upsertAccount(value,key='',mutation=false) {
  const account = normalizeAccount(checkedAccount(value,key));
  if(mutation)accountRevision++;
  const index = accounts.findIndex((item) => item.personKey === account.personKey);
  if (index >= 0) accounts[index] = account;
  else accounts.push(account);
  return clone(accountProjection(account, reconciliationContext([account])));
}

// From the stored account, not the derived read view. Only the exact visit
// debt is eligible for closing on its final payment.
export function hasStoredOpenVisitDebt(personKey, recordId) {
  const owner = text(personKey), visit = text(recordId);
  if (!owner || !visit) return false;
  const account = accounts.find(row => row.personKey === owner || list(row.memberKeys).some(member => text(member) === owner));
  return list(account?.debts).some(debt => debt.sourceType === 'record'
    && text(debt.sourceId) === visit && debt.outstandingAmount > 0.009);
}

export function getPersonalAccountDebtProof(account, debt) {
  return readVisitDebtProof(account, debt, reconciliationContext([account]));
}

export function getPersonalAccounts() {
  const context = reconciliationContext(accounts);
  return accounts.map((item) => clone(accountProjection(item, context)));
}

export function getCachedPersonalAccount(personKey = '') {
  const key = text(personKey);
  const account = accounts.find((item) => item.personKey === key) || null;
  return account ? clone(accountProjection(account, reconciliationContext([account]))) : null;
}

export async function loadPersonalAccounts() {
  const epoch = accountEpoch;
  const token = getAuthToken(),revision=accountRevision;
  const response = await apiRequest('/loyalty/personal-accounts');
  if (response.status >= 500) throw new Error(`Сервер временно недоступен (HTTP ${response.status})`);
  const values = await payload(response, 'Не удалось загрузить Личные счета');
  assertAccountSession({epoch,token});
  if(revision!==accountRevision)return loadPersonalAccounts();
  const normalized = checkedAccountList(values).map(normalizeAccount);
  await loadDebtFinance(normalized, epoch);
  await verifyOrphanHistories(normalized, epoch);
  assertAccountSession({epoch,token});
  if(revision!==accountRevision)return loadPersonalAccounts();
  accounts = normalized;
  return getPersonalAccounts();
}

export async function loadPersonalAccount(personKey = '') {
  const key = text(personKey);
  if (!key) return null;
  const epoch = accountEpoch;
  const token = getAuthToken(),revision=accountRevision;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/person/${encodeURIComponent(key)}`),
    'Не удалось загрузить Личный счёт',
  );
  if(revision!==accountRevision)return loadPersonalAccount(key);
  const normalized = normalizeAccount(checkedAccount(value,key));
  await loadDebtFinance([normalized], epoch);
  await verifyOrphanHistories([normalized], epoch);
  assertAccountSession({epoch,token});
  if(revision!==accountRevision)return loadPersonalAccount(key);
  return upsertAccount(value,key);
}

export async function updatePersonalAccountSettings(personKey = '', settings = {}) {
  const key = text(personKey);
  if (!key) return null;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/person/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({
        spendLimitPercent: settings?.spendLimitPercent,
        visibleToEndUser: settings?.visibleToEndUser,
      }),
    }),
    'Не удалось сохранить настройки Личного счёта',
  );
  return upsertAccount(value,key,true);
}

export async function fundPersonalAccount(personKey = '', input = {}) {
  const key = text(personKey);
  if (!key || !input?.occurredAt) return null;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/person/${encodeURIComponent(key)}/fund`, {
      method: 'POST',
      body: JSON.stringify({
        amount: money(input.amount),
        walletId: text(input.walletId),
        walletName: text(input.walletName),
        note: text(input.note),
        method: text(input.method),
        provider: text(input.provider),
        providerPaymentId: text(input.providerPaymentId),
        occurredAt: input.occurredAt instanceof Date ? input.occurredAt.toISOString() : input.occurredAt,
      }),
    }),
    'Не удалось пополнить Личный счёт',
  );
  return upsertAccount(value,key,true);
}

export async function withdrawPersonalAccount(personKey = '', input = {}) {
  const key = text(personKey);
  if (!key || !input?.occurredAt) return null;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/person/${encodeURIComponent(key)}/withdraw`, {
      method: 'POST',
      body: JSON.stringify({
        amount: money(input.amount),
        walletId: text(input.walletId),
        walletName: text(input.walletName),
        reason: text(input.reason),
        method: text(input.method),
        provider: text(input.provider),
        providerPaymentId: text(input.providerPaymentId),
        occurredAt: input.occurredAt instanceof Date ? input.occurredAt.toISOString() : input.occurredAt,
      }),
    }),
    'Не удалось вернуть деньги с Личного счёта',
  );
  return upsertAccount(value,key,true);
}

export async function payFromPersonalAccount(personKey = '', input = {}) {
  const key = text(personKey);
  if (!key || !input?.occurredAt) return null;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/person/${encodeURIComponent(key)}/pay`, {
      method: 'POST',
      body: JSON.stringify({
        source: input.source,
        person: input.person,
        workplace: text(input.workplace),
        settlement: input.settlement,
        amount: money(input.amount),
        occurredAt: input.occurredAt instanceof Date ? input.occurredAt.toISOString() : input.occurredAt,
      }),
    }),
    'Не удалось списать Личный счёт',
  );
  if(!['paid','partial'].includes(value?.payment?.state)||typeof value.payment.due!=='number'||!Number.isFinite(value.payment.due)||value.payment.due<0)
    throw new Error('Сервер не подтвердил оплату. Проверьте историю перед повтором.');
  upsertAccount(value.account,key,true);
  return clone(value);
}

export async function finalizePersonalAccountDebt(personKey = '', input = {}) {
  const key = text(personKey);
  if (!key) return null;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/person/${encodeURIComponent(key)}/finalize-debt`, {
      method: 'POST',
      body: JSON.stringify({ source: input.source, occurredAt: input.occurredAt }),
    }),
    'Не удалось зафиксировать задолженность',
  );
  if(!['open','closed'].includes(value?.debt?.state)||typeof value.debt.outstandingAmount!=='number'||!Number.isFinite(value.debt.outstandingAmount)||value.debt.outstandingAmount<0)
    throw new Error('Сервер не подтвердил задолженность. Проверьте историю перед повтором.');
  upsertAccount(value.account,key,true);
  return clone(value);
}

// Only called after a successfully posted record-payment correction, never
// while viewing an account. The storage endpoint recalculates the exact
// visit from committed operations and does not create any payment.
export async function finalizeDebtAfterPaymentCorrection(operation) {
  if (operation?.kind !== 'payment' || operation.status !== 'completed'
      || operation.paymentTiming === 'prepayment' || operation.source?.type !== 'record') return false;
  const personKey = text(operation.person?.key || operation.person?.personKey);
  const recordId = text(operation.source.id);
  if (!personKey || !recordId) return false;
  const probe = { personKey, debts: [{ sourceType:'record', sourceId:recordId, outstandingAmount:1 }] };
  // The correction response already hydrated the complete Finance snapshot.
  // Read only this customer if a settlement exists and the record is paid.
  const settlements = new Map(readFinanceState().settlements.filter(row => row.source.type === 'record')
    .map(row => [row.source.id, row.settlement]));
  const movements = indexActiveDDSMovementsBySource('record');
  if (!readVisitDebtProof(probe, probe.debts[0], { settlements, movements })?.fullyPaid) return false;
  const epoch = accountEpoch;
  await loadPersonalAccount(personKey);
  if (epoch !== accountEpoch) return false;
  const account = accounts.find(row => row.personKey === personKey || list(row.memberKeys).some(member => text(member) === personKey));
  const debt = list(account?.debts).find(row => row.sourceType === 'record' && text(row.sourceId) === recordId && row.outstandingAmount > 0.009);
  if (!debt || !canFinalizeCorrectedVisitDebt(getPersonalAccountDebtProof(account, debt), recordId)) return false;
  const result = await finalizePersonalAccountDebt(account.personKey, { source:{ type:'record', id:recordId } });
  return result?.debt?.state === 'closed';
}

export async function settlePersonalAccountDebt(debtId = '', input = {}) {
  const id = text(debtId);
  if (!id || !input?.occurredAt) return null;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/debts/${encodeURIComponent(id)}/settle`, {
      method: 'POST',
      body: JSON.stringify({
        amount: money(input.amount),
        walletId: text(input.walletId),
        walletName: text(input.walletName),
        note: text(input.note),
        method: text(input.method),
        provider: text(input.provider),
        providerPaymentId: text(input.providerPaymentId),
        occurredAt: input.occurredAt instanceof Date ? input.occurredAt.toISOString() : input.occurredAt,
      }),
    }),
    'Не удалось погасить задолженность',
  );
  return upsertAccount(value,'',true);
}

export async function refundPersonalAccountPayment(operationId = '', input = {}) {
  const id = text(operationId);
  if (!id || !input?.occurredAt) return null;
  const value = await payload(
    await apiRequest(`/loyalty/personal-accounts/payment/${encodeURIComponent(id)}/refund`, {
      method: 'POST',
      body: JSON.stringify({
        amount: input.amount == null ? null : money(input.amount),
        reason: text(input.reason),
        occurredAt: input.occurredAt instanceof Date ? input.occurredAt.toISOString() : input.occurredAt,
      }),
    }),
    'Не удалось вернуть оплату на Личный счёт',
  );
  return upsertAccount(value,'',true);
}
