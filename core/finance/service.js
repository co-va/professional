import { apiRequest, apiResponseJson as responseJson, getAuthToken } from '../auth.js';
import { flushBusinessPersistence } from '../business-persistence.js';
import { applyFinancePatch, applyConfirmedFinanceRecordDeletion, hydrateFinanceFromServer, readFinanceState } from './data.js';
import { financialNumber } from './rules.js';
import { supportsFinancePrepayment } from './prepayment-model.js';
import './read.js';

function notifyFinanceChanged(detail = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('professional:dds-changed', { detail }));
}


const responseSessions = new WeakMap();
let financeEpoch = 0;
let financeRevision = 0;
if (typeof window !== 'undefined') window.addEventListener('professional:auth-logout', () => { financeEpoch++; });
function activeFinanceSession(){return {token:getAuthToken(),epoch:financeEpoch};}
function assertCurrentFinanceSession(session){
  if(!session||session.token!==getAuthToken()||session.epoch!==financeEpoch)
    throw new Error('Сеанс изменился. Проверьте историю финансовых операций.');
}
function assertFinanceSession(response){assertCurrentFinanceSession(responseSessions.get(response));}
async function financeRequest(path,options) {
  const session={...activeFinanceSession(),revision:financeRevision,changing:!['GET','HEAD'].includes(String(options?.method||'GET').toUpperCase())};
  const response=await apiRequest(path,options);
  responseSessions.set(response,session);
  assertFinanceSession(response);
  return response;
}
function acknowledgementError(){
  return new Error('Сервер не подтвердил финансовую операцию. Проверьте историю перед повтором.');
}
function validMoney(value){return typeof value==='number'&&Number.isFinite(value)&&value>=0;}
function sameMoney(actual,expected){return validMoney(actual)&&Math.abs(actual-expected)<0.009;}
function validSettlementRow(row,source){
  const settlement=row?.settlement;
  return sourceMatch(row,source)&&Array.isArray(settlement?.items)&&validMoney(settlement.planTotal);
}
async function applyServerState(response,fallback,verify,retryRead){
  const payload=await responseJson(response,fallback);
  assertFinanceSession(response);
  if(!['articles','settlements','operations','ledger'].every(key=>Array.isArray(payload?.[key])))throw acknowledgementError();
  verify?.(payload);
  const session=responseSessions.get(response);
  if(!session.changing){
    if(session.revision!==financeRevision)return retryRead?retryRead():refreshFinanceState();
    return hydrateFinanceFromServer(payload);
  }
  const superseded=session.revision!==financeRevision;
  financeRevision++;
  if(!superseded)return hydrateFinanceFromServer(payload);
  let financeRefreshPending=false;
  try{await refreshFinanceState();}catch(error){
    financeRefreshPending=true;
    console.warn('Операция сохранена, не удалось обновить Финансы.',error);
  }
  assertFinanceSession(response);
  return financeRefreshPending?{...payload,financeRefreshPending:true}:payload;
}

function sourceMatch(item, source) {
  return String(item?.source?.type || '') === String(source?.type || '')
    && String(item?.source?.id || '') === String(source?.id || '');
}

function operationProjection(operation = null) {
  if (!operation) return null;
  const data = operation?.data && typeof operation.data === 'object' ? operation.data : {};
  return {
    id: String(operation?.operationId || ''),
    kind: String(operation?.kind || ''),
    status: String(operation?.status || 'completed'),
    source: operation?.source && typeof operation.source === 'object' ? { ...operation.source } : null,
    originalPaymentId: String(operation?.originalOperationId || ''),
    workplace: String(data?.workplace || ''),
    person: data?.person && typeof data.person === 'object' ? { ...data.person } : null,
    allocations: Array.isArray(data?.allocations) ? data.allocations.map((item) => ({ ...item })) : [],
    depositAllocations: Array.isArray(data?.depositAllocations) ? data.depositAllocations.map((item) => ({ ...item })) : [],
    personalAccountAmount: Math.max(0, financialNumber(data?.personalAccountAmount)),
    personalAccountRestored: Math.max(0, financialNumber(data?.personalAccountRestored)),
    total: Math.max(0, financialNumber(data?.total)),
    cashTotal: Math.max(0, financialNumber(data?.cashTotal)),
    serviceAmount: Math.max(0, financialNumber(data?.serviceAmount)),
    cashServiceAmount: Math.max(0, financialNumber(data?.cashServiceAmount)),
    tips: Math.max(0, financialNumber(data?.tips)),
    finance: data?.settlement && typeof data.settlement === 'object' ? { ...data.settlement } : null,
    walletId: String(data?.walletId || ''),
    walletName: String(data?.walletName || ''),
    reason: String(data?.reason || ''),
    paymentTiming:String(data?.paymentTiming||''),
    occurredAt: String(operation?.occurredAt || ''),
    recordedAt: String(operation?.recordedAt || ''),
    createdAt: String(operation?.recordedAt || operation?.occurredAt || ''),
  };
}

export async function canPermanentlyDeleteFinanceData() {
  const response = await financeRequest('/saas-admin/me');
  return response.ok;
}

export async function hardDeleteFinanceWallet(walletId) {
  const id = String(walletId || '').trim();
  if (!id) return null;
  const response = await financeRequest(`/finance/wallets/${encodeURIComponent(id)}/hard`, { method: 'DELETE' });
  const state = await applyServerState(response, 'Не удалось полностью удалить кассу');
  notifyFinanceChanged({ action: 'wallet-hard-delete', walletId: id });
  return state;
}

export function invalidateFinanceReadRevision(recordId=''){financeRevision++;if(recordId){applyConfirmedFinanceRecordDeletion(recordId);notifyFinanceChanged({action:'record-deleted',source:{type:'record',id:recordId}});}}
export async function refreshFinanceState({mustBeAbsentRecordId=''}={}) {
  const response = await financeRequest('/finance');
  return applyServerState(response,'Не удалось обновить Финансы',payload=>{
    if(mustBeAbsentRecordId&&[...payload.operations,...payload.settlements].some(row=>row.source?.type==='record'&&String(row.source.id||'')===mustBeAbsentRecordId))
      throw Error('Финансы не подтвердили удаление платежей записи.');
  },()=>refreshFinanceState({mustBeAbsentRecordId}));
}

export async function saveSettlementSnapshot({ source = null, settlement = null } = {}) {
  if (!source?.type || !source?.id || !settlement) return null;
  const response = await financeRequest(`/finance/settlements/${encodeURIComponent(source.type)}/${encodeURIComponent(source.id)}`, {
    method: 'PUT',
    body: JSON.stringify({ settlement }),
  });
  const state = await applyServerState(response, 'Не удалось сохранить расчёт', payload=>{
    if(!payload.settlements.some(row=>validSettlementRow(row,source)&&sameMoney(row.settlement.planTotal,financialNumber(settlement.planTotal))))
      throw acknowledgementError();
  });
  notifyFinanceChanged({ action: 'settlement', source: { ...source } });
  return state.settlements.find(item=>sourceMatch(item,source)).settlement;
}

export async function createFinanceArticle(payload = {}) {
  const response = await financeRequest('/finance/articles', { method: 'POST', body: JSON.stringify(payload) });
  const state = await applyServerState(response, 'Не удалось создать группу');
  notifyFinanceChanged({ action: 'article-created' });
  return state;
}

export async function updateFinanceArticle(articleId, payload = {}) {
  const id = String(articleId || '');
  if (!id) return null;
  const response = await financeRequest(`/finance/articles/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) });
  const state = await applyServerState(response, 'Не удалось изменить группу');
  notifyFinanceChanged({ action: 'article-updated', articleId: id });
  return state;
}

export async function archiveFinanceArticle(articleId) {
  const id = String(articleId || '');
  if (!id) return null;
  const response = await financeRequest(`/finance/articles/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const state = await applyServerState(response, 'Не удалось удалить группу');
  notifyFinanceChanged({ action: 'article-archived', articleId: id });
  return state;
}

export async function recordManualFinanceOperation({ direction = '', articleId = '', walletId = '', walletName = '', amount = null, lines = [], note = '', occurredAt = null, canonicalArticleId = '', articleValueId = '', allocations = null, requestId = '' } = {}) {
  if (!occurredAt) return null;
  const operationSession=activeFinanceSession();
  if((allocations||canonicalArticleId)&&!supportsFinancePrepayment((await refreshFinanceState()).articleCatalog))throw new Error('Новая версия Core ещё недоступна. Обновите приложение после выпуска.');
  assertCurrentFinanceSession(operationSession);
  const response = await financeRequest('/finance/operations/manual', {
    method: 'POST',
    body: JSON.stringify({ direction, articleId, walletId, walletName, amount, lines, note, ...(canonicalArticleId?{canonicalArticleId,articleValueId}:{}), ...(allocations?{allocations,requestId}:{}), occurredAt: occurredAt instanceof Date ? occurredAt.toISOString() : occurredAt }),
  });
  const state = await applyServerState(response, 'Не удалось сохранить доход или расход');
  notifyFinanceChanged({ action: 'manual-operation', direction });
  return state;
}

export async function recordSpecialFinanceOperation(payload = {}) {
  if (!payload?.occurredAt) return null;
  const operationSession=activeFinanceSession();
  if (payload?.financeEntityId) await flushBusinessPersistence();
  assertCurrentFinanceSession(operationSession);
  const response = await financeRequest('/finance/operations/special', {
    method: 'POST',
    body: JSON.stringify({ ...payload, occurredAt: payload?.occurredAt instanceof Date ? payload.occurredAt.toISOString() : payload?.occurredAt }),
  });
  const state = await applyServerState(response, 'Не удалось сохранить финансовую операцию');
  notifyFinanceChanged({ action: 'special-operation', kind: String(payload?.kind || '') });
  return state;
}

export async function recordPaymentIncome({
  source = null,
  workplace = '',
  person = null,
  settlement = null,
  allocations = [],
  depositAllocations = [],
  personalAccountAmount = 0,
  finalizeDebt = false,
  maxAmount = null,
  serviceAmount = null,
  tips = 0,
  occurredAt = null,
  paymentTiming = '',
  saleItems = null,
} = {}) {
  if (!source?.type || !source?.id || !settlement || !occurredAt) return null;
  const operationSession=activeFinanceSession();
  const preparedAllocations = (Array.isArray(allocations) ? allocations : [])
    .map((item) => ({ walletId: String(item?.walletId || ''), walletName: String(item?.walletName || ''), amount: Math.max(0, financialNumber(item?.amount)) }))
    .filter((item) => item.walletId && item.amount > 0);
  const preparedDeposits = (Array.isArray(depositAllocations) ? depositAllocations : [])
    .map((item) => ({ depositId: String(item?.depositId || item?.id || ''), name: String(item?.name || item?.programName || ''), amount: Math.max(0, financialNumber(item?.amount)) }))
    .filter((item) => item.depositId && item.amount > 0);
  const personalAccountTotal = Math.max(0, financialNumber(personalAccountAmount));
  const cashAllocated = preparedAllocations.reduce((sum, item) => sum + item.amount, 0);
  const depositAllocated = preparedDeposits.reduce((sum, item) => sum + item.amount, 0);
  const tipsTotal = Math.max(0, financialNumber(tips));
  const applied = Math.max(0, financialNumber(serviceAmount == null ? cashAllocated - tipsTotal + depositAllocated + personalAccountTotal : serviceAmount));
  const received = cashAllocated + depositAllocated + personalAccountTotal;
  if (!preparedAllocations.length && !preparedDeposits.length && personalAccountTotal <= 0) return null;
  if (received <= 0 || applied < 0 || (applied <= 0 && tipsTotal <= 0)) return null;
  if (maxAmount != null && applied > Math.max(0, financialNumber(maxAmount)) + 0.009) return null;
  if (Math.abs(received - applied - tipsTotal) > 0.009) return null;

  if(paymentTiming&&!supportsFinancePrepayment((await refreshFinanceState()).articleCatalog))throw new Error('Обновление Core для предоплаты ещё недоступно.');
  assertCurrentFinanceSession(operationSession);
  const response = await financeRequest('/finance/operations/payment', {
    method: 'POST',
    body: JSON.stringify({
      source,
      workplace,
      person,
      settlement,
      allocations: preparedAllocations,
      depositAllocations: preparedDeposits,
      personalAccountAmount: personalAccountTotal,
      finalizeDebt: finalizeDebt === true,
      serviceAmount: applied,
      tips: tipsTotal,
      ...(paymentTiming?{paymentTiming}:{}),
      ...(source.type==='standalone-sale'?{saleItems}:{}),
      occurredAt: occurredAt instanceof Date ? occurredAt.toISOString() : occurredAt,
    }),
  });
  const envelope = await responseJson(response, 'Не удалось провести оплату');
  assertFinanceSession(response);
  const raw=envelope?.financePatch;
  const operation=raw?.operation;
  if(!String(operation?.operationId||'').trim()||operation.kind!=='payment'||operation.status!=='completed'
      ||!sourceMatch(operation,source)||!validSettlementRow(raw?.settlement,source)
      ||!sameMoney(operation.data?.serviceAmount,applied)||!sameMoney(operation.data?.tips,tipsTotal)
      ||!sameMoney(operation.data?.total,received)||!validMoney(envelope?.payment?.due)
      ||!['paid','partial'].includes(envelope?.payment?.state))throw acknowledgementError();
  const superseded=responseSessions.get(response).revision!==financeRevision;
  financeRevision++;
  let payment,financeRefreshPending=false;
  if(!superseded){
    const patch=applyFinancePatch(raw);
    payment=operationProjection(patch.operation);
  }else{
    try{await refreshFinanceState();}catch(error){
      assertFinanceSession(response);
      financeRefreshPending=true;
      if(!readFinanceState().operations.some(row=>row.operationId===operation.operationId))applyFinancePatch({operation});
      console.warn('Оплата сохранена, не удалось обновить Финансы.',error);
    }
    assertFinanceSession(response);
    payment=operationProjection(operation);
  }
  if(financeRefreshPending)payment.financeRefreshPending=true;
  payment.due = Math.max(0, financialNumber(envelope?.payment?.due));
  payment.paymentState = String(envelope?.payment?.state || '');
  notifyFinanceChanged({
    action: 'payment',
    paymentId: payment.id,
    total: payment.total,
    serviceAmount: payment.serviceAmount,
    personalAccountAmount: payment.personalAccountAmount,
    due: payment.due,
    source: payment.source,
  });
  return payment;
}

export async function correctFinanceOperation(operationId, payload = {}) {
  const id = String(operationId || '').trim();
  if (!id) return null;
  const operationSession=activeFinanceSession();
  if((payload.allocations&&payload.canonicalArticleId||payload.canonicalArticleId)&&!supportsFinancePrepayment((await refreshFinanceState()).articleCatalog))throw new Error('Новая версия Core ещё недоступна.');
  assertCurrentFinanceSession(operationSession);
  const response = await financeRequest(`/finance/operations/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ ...payload, occurredAt: payload?.occurredAt instanceof Date ? payload.occurredAt.toISOString() : payload?.occurredAt }),
  });
  const state = await applyServerState(response, 'Не удалось скорректировать операцию',payload=>{
    if(!payload.operations.some(row=>row?.operationId===id))throw acknowledgementError();
  });
  const operation = state.operations.find((item) => String(item?.operationId || '') === id) || null;
  const corrected = operationProjection(operation);
  if (corrected?.kind === 'payment' && corrected.source?.type === 'record') {
    try {
      const { finalizeDebtAfterPaymentCorrection } = await import('../loyalty/personal-account/data.js');
      await finalizeDebtAfterPaymentCorrection(corrected);
    } catch (error) {
      // The payment was already saved. Do not retry it or report it failed
      // merely because the separate debt confirmation was unavailable.
      console.warn('Не удалось подтвердить сверку долга после корректировки.', error);
    }
  }
  notifyFinanceChanged({ action: 'operation-corrected', operationId: id, source: operation?.source || null });
  return corrected;
}

export async function hardDeleteFinanceOperation(operationId) {
  const id = String(operationId || '').trim();
  if (!id) return null;
  const response = await financeRequest(`/finance/operations/${encodeURIComponent(id)}/hard`, { method: 'DELETE' });
  const state = await applyServerState(response, 'Не удалось полностью удалить операцию',payload=>{
    if(payload.operations.some(row=>String(row?.operationId||'')===id)||payload.ledger.some(row=>String(row?.operationId||'')===id))throw acknowledgementError();
  });
  notifyFinanceChanged({ action: 'operation-hard-delete', operationId: id });
  return state;
}

export async function cancelFinanceOperation(operationId, { reason = 'incorrect-entry', occurredAt = null } = {}) {
  const id = String(operationId || '');
  if (!id || !occurredAt) return null;
  const response = await financeRequest(`/finance/operations/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason, occurredAt: occurredAt instanceof Date ? occurredAt.toISOString() : occurredAt }),
  });
  const state = await applyServerState(response, 'Не удалось отменить операцию',payload=>{
    if(!payload.operations.some(row=>row?.operationId===id&&row.status==='cancelled'))throw acknowledgementError();
  });
  const operation = state.operations.find((item) => String(item?.operationId || '') === id) || null;
  if (!operation) return null;
  notifyFinanceChanged({ action: 'operation-cancelled', operationId: id, source: operation.source || null });
  return operationProjection(operation);
}

export async function cancelPaymentOperation(paymentId, options = {}) {
  return cancelFinanceOperation(paymentId, options);
}

export async function recordRefundExpense(paymentId, { reason = '', amount = null, walletId = '', walletName = '', occurredAt = null } = {}) {
  const id = String(paymentId || '');
  if (!id || !occurredAt) return null;
  const before=new Set(readFinanceState().operations.map(row=>row.operationId));
  const occurred=occurredAt instanceof Date?occurredAt.toISOString():occurredAt;
  const response = await financeRequest(`/finance/operations/${encodeURIComponent(id)}/refund`, {
    method: 'POST',
    body: JSON.stringify({ reason, amount, walletId, walletName, occurredAt: occurred }),
  });
  let refundId='';
  const state=await applyServerState(response,'Не удалось выполнить возврат',payload=>{
    const candidates=payload.operations.filter(row=>row?.kind==='refund'&&row.status==='completed'
      &&row.originalOperationId===id&&!!String(row.operationId||'').trim()&&!before.has(row.operationId)
      &&new Date(row.occurredAt).getTime()===new Date(occurred).getTime());
    const matching=payload.refundOperationId===undefined?candidates:candidates.filter(row=>row.operationId===payload.refundOperationId);
    if(matching.length!==1)throw acknowledgementError();
    refundId=matching[0].operationId;
  });
  const operation=state.operations.find(row=>row.operationId===refundId);
  const refund = operationProjection(operation);
  if (!refund) return null;
  notifyFinanceChanged({ action: 'refund', paymentId: refund.id, originalPaymentId: id, total: refund.total, serviceAmount: refund.serviceAmount, tips: refund.tips, source: refund.source || null });
  return refund;
}
