import { applyFinancePatch } from '../finance/data.js';
import { refreshFinanceState } from '../finance/service.js';
import { checkTimeAvailability } from '../time/index.js';
import { applyConfirmedProcedureCorrection, applyConfirmedRecordDeletion, hydrateRecordStateFromServer, insertRecordRow, patchRecordRow, patchRecordRowConfirmed } from './data.js';
import { appendRecordEvent, RECORD_EVENT_TYPES } from './events.js';
import { getRecord, getRecords } from './read.js';
import { getBusinessSessionEpoch,getBusinessMutationRevision,awaitBusinessPersistenceIdle,flushBusinessPersistence,isBusinessServerReady,beginBusinessMutation } from '../business-persistence.js';
import { apiRequest, apiResponseJson as responseJson, getAuthToken } from '../auth.js';


let recordsReadSequence=0;
export async function refreshRecordsFromServer({mustBeAbsent=''}={}){
  const token=getAuthToken(),epoch=getBusinessSessionEpoch(),sequence=++recordsReadSequence;
  const assertSession=()=>{if(token!==getAuthToken()||epoch!==getBusinessSessionEpoch())throw Error('Сеанс изменился. Откройте журнал заново.');};
  for(let attempt=0;attempt<2;attempt++){
    await awaitBusinessPersistenceIdle();assertSession();
    const revision=getBusinessMutationRevision();
    const response=await apiRequest('/business-state/records');
    const payload=await responseJson(response,'Не удалось обновить записи');
    assertSession();
    if(sequence!==recordsReadSequence)return getRecords();
    if(revision!==getBusinessMutationRevision())continue;
    if(!Array.isArray(payload?.records)||!Array.isArray(payload?.recordEvents))throw Error('Сервер не подтвердил список записей.');
    if(mustBeAbsent&&(payload.records.some(row=>String(row?.id||'')===mustBeAbsent)||payload.recordEvents.some(row=>String(row?.recordId||'')===mustBeAbsent)))throw Error('Список записей не подтвердил удаление. Откройте журнал заново.');
    hydrateRecordStateFromServer({records:payload.records,recordEvents:payload.recordEvents});
    notify('professional:records-changed',{action:'server-refresh'});
    notify('professional:time-usage-changed',{action:'server-refresh'});
    return payload.records;
  }
  throw Error('Записи изменились во время загрузки. Обновите журнал заново.');
}

function notify(name, detail = {}) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(name, { detail }));
}

function normalizeDate(value) {
  return String(value || '').slice(0, 10);
}

function normalizeId(value) {
  return String(value || '');
}

function normalizeGroup(group = null, fallbackPerson = null) {
  if (!group || typeof group !== 'object' || Array.isArray(group)) return null;
  const capacity = Math.max(2, Math.min(999, Math.floor(Number(group.capacity) || 0)));
  if (!Number.isFinite(capacity) || capacity < 2) return null;
  const source = Array.isArray(group.participants) ? group.participants : [];
  const seen = new Set();
  const participants = [];
  for (const value of source) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const key = String(value.key || value.id || '').trim();
    if (!key || seen.has(key) || participants.length >= capacity) continue;
    seen.add(key);
    participants.push({
      key: String(value.key || ''),
      id: String(value.id || ''),
      name: String(value.name || ''),
      surname: String(value.surname || ''),
      phone: String(value.phone || value.phones?.[0] || ''),
      discountPercent: Math.max(0, Math.min(100, Number(value.discountPercent) || 0)),
    });
  }
  if (!participants.length && fallbackPerson && typeof fallbackPerson === 'object') {
    const key = String(fallbackPerson.key || fallbackPerson.id || '').trim();
    if (key) participants.push({
      key: String(fallbackPerson.key || ''),
      id: String(fallbackPerson.id || ''),
      name: String(fallbackPerson.name || ''),
      surname: String(fallbackPerson.surname || ''),
      phone: String(fallbackPerson.phone || fallbackPerson.phones?.[0] || ''),
      discountPercent: Math.max(0, Math.min(100, Number(fallbackPerson.discountPercent) || 0)),
    });
  }
  return { capacity, participants };
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

function dataPatchFrom(patch = {}) {
  const lifecycleKeys = new Set([
    'finance',
    'payment',
    'status',
    'confirmed',
    'attendance',
    'completed',
    'confirmedAt',
    'attendanceAt',
    'completedAt',
    'cancelledAt',
    'lifecycleUpdatedAt',
  ]);
  return Object.fromEntries(Object.entries(patch).filter(([key]) => !lifecycleKeys.has(key)));
}

function scheduleSnapshot(record = {}) {
  return {
    date: normalizeDate(record?.date),
    workplaceId: normalizeId(record?.workplaceId),
    from: String(record?.from || ''),
    to: String(record?.to || ''),
  };
}

export function recordScheduleChanged(before = {}, after = {}) {
  const left = scheduleSnapshot(before);
  const right = scheduleSnapshot(after);
  return ['date', 'workplaceId', 'from', 'to'].some((key) => left[key] !== right[key]);
}

function recordSubject(record = {}) {
  const person = record?.person && typeof record.person === 'object' ? record.person : {};
  return {
    personId: String(person?.id || ''),
    personKey: String(person?.key || ''),
    name: String(person?.name || ''),
    surname: String(person?.surname || ''),
  };
}

function eventContext(record = {}, actionContext = null) {
  const context = actionContext && typeof actionContext === 'object' ? actionContext : {};
  const actor = context.actor && typeof context.actor === 'object' ? context.actor : {};
  return {
    source: String(context.source || record?.source || ''),
    actor: {
      type: String(actor.type || ''),
      profileId: String(actor.profileId || ''),
      accountId: String(actor.accountId || ''),
    },
    subject: recordSubject(record),
  };
}

function appendLifecyclePatch(before, after, patch = {}, actionContext = null) {
  if (!before?.id) return;
  const context = eventContext(after || before, actionContext);
  if (hasOwn(patch, 'confirmed') && Boolean(patch.confirmed) !== Boolean(before.confirmed)) {
    appendRecordEvent(before.id, patch.confirmed ? RECORD_EVENT_TYPES.CONFIRMED : RECORD_EVENT_TYPES.UNCONFIRMED, context);
  }

  if (hasOwn(patch, 'attendance')) {
    const next = patch.attendance === 'arrived' || patch.attendance === 'no-show' ? patch.attendance : '';
    if (next && next !== before.attendance) {
      appendRecordEvent(before.id, next === 'arrived' ? RECORD_EVENT_TYPES.ARRIVED : RECORD_EVENT_TYPES.NO_SHOW, context);
    } else if (!next && before.attendance) {
      appendRecordEvent(before.id, RECORD_EVENT_TYPES.ATTENDANCE_CLEARED, context);
    }
  }
}

export function checkRecordTime({ date, workplaceId, from, to, excludeId = '' } = {}) {
  const result = checkTimeAvailability({ date, workplaceId, from, to, excludeId });
  return { ok: result.ok, reason: result.reason, conflicts: result.conflicts || [] };
}

export function createRecord({
  date,
  workplaceId,
  from,
  to,
  person,
  procedures = [],
  products = [],
  source = 'manual',
  sourceRequestId = '',
  actionContext = null,
  group = null,
} = {}) {
  const normalizedDate = normalizeDate(date);
  const normalizedWorkplaceId = normalizeId(workplaceId);
  if (!checkRecordTime({ date: normalizedDate, workplaceId: normalizedWorkplaceId, from, to }).ok) return null;

  const now = new Date().toISOString();
  const sourceRecord = {
    procedures: Array.isArray(procedures) ? procedures : [],
    products: Array.isArray(products) ? products : [],
  };
  const row = {
    id: crypto.randomUUID(),
    date: normalizedDate,
    workplaceId: normalizedWorkplaceId,
    from: String(from || ''),
    to: String(to || ''),
    person: person || null,
    group: normalizeGroup(group, person),
    procedures: sourceRecord.procedures,
    products: sourceRecord.products,
    source: String(source || 'manual'),
    sourceRequestId: String(sourceRequestId || ''),
    createdBy: actionContext?.actor && typeof actionContext.actor === 'object' ? { ...actionContext.actor } : {},
    createdAt: now,
    updatedAt: now,
  };

  const stored = insertRecordRow(row);
  if (!stored) return null;
  appendRecordEvent(stored.id, RECORD_EVENT_TYPES.CREATED, {
    at: now,
    ...eventContext(stored, actionContext),
    payload: { appointment: scheduleSnapshot(stored) },
  });
  const record = getRecord(stored.id);
  notify('professional:records-changed', { action: 'create', recordId: stored.id });
  notify('professional:time-usage-changed', {
    action: 'occupy',
    usageId: stored.id,
    sourceId: stored.id,
    date: stored.date,
    workplaceId: stored.workplaceId,
    from: stored.from,
    to: stored.to,
  });
  return record;
}

function prepareRecordUpdate(id, patch) {
  const current = getRecord(id);
  if (!current || current.status === 'cancelled') return null;

  const nextDataPatch = dataPatchFrom(patch);
  if (hasOwn(nextDataPatch, 'date')) nextDataPatch.date = normalizeDate(nextDataPatch.date);
  if (hasOwn(nextDataPatch, 'workplaceId')) nextDataPatch.workplaceId = normalizeId(nextDataPatch.workplaceId);
  if (hasOwn(nextDataPatch, 'from')) nextDataPatch.from = String(nextDataPatch.from || '');
  if (hasOwn(nextDataPatch, 'to')) nextDataPatch.to = String(nextDataPatch.to || '');
  if (hasOwn(nextDataPatch, 'procedures')) nextDataPatch.procedures = Array.isArray(nextDataPatch.procedures) ? nextDataPatch.procedures : [];
  if (hasOwn(nextDataPatch, 'products')) nextDataPatch.products = Array.isArray(nextDataPatch.products) ? nextDataPatch.products : [];
  if (hasOwn(nextDataPatch, 'group')) nextDataPatch.group = normalizeGroup(nextDataPatch.group, nextDataPatch.person ?? current.person);

  const next = { ...current, ...nextDataPatch };
  if (next.group?.participants?.length) next.person = next.group.participants[0];
  // Non-time edits (attendance, confirmation, services without time change)
  // must not be blocked by a later WorkPlan change to an existing Record.
  // Time still validates every actual move or duration change.
  if (recordScheduleChanged(current, next) && !checkRecordTime({
    date: next.date,
    workplaceId: next.workplaceId,
    from: next.from,
    to: next.to,
    excludeId: id,
  }).ok) return null;

  if (Object.keys(nextDataPatch).length) nextDataPatch.updatedAt = new Date().toISOString();
  return { current, nextDataPatch };
}

export function updateRecord(id, patch = {}, { actionContext = null } = {}) {
  const prepared = prepareRecordUpdate(id, patch);
  if (!prepared) return null;
  const { current, nextDataPatch } = prepared;
  if (Object.keys(nextDataPatch).length && !patchRecordRow(id, nextDataPatch)) return null;
  return finishRecordUpdate(id, current, patch, actionContext);
}

// Targeted editors use the server receipt for this write, not the result of another mutation.
export async function updateRecordConfirmed(id, patch = {}, { actionContext = null } = {}) {
  const prepared = prepareRecordUpdate(id, patch);
  if (!prepared) return null;
  const { current, nextDataPatch } = prepared;
  if (Object.keys(nextDataPatch).length && !await patchRecordRowConfirmed(id, nextDataPatch)) return null;
  return finishRecordUpdate(id, current, patch, actionContext);
}

function finishRecordUpdate(id, current, patch, actionContext) {
  const updatedData = getRecord(id);
  if (recordScheduleChanged(current, updatedData)) {
    appendRecordEvent(id, RECORD_EVENT_TYPES.RESCHEDULED, {
      ...eventContext(updatedData, actionContext),
      payload: {
        before: scheduleSnapshot(current),
        after: scheduleSnapshot(updatedData),
      },
    });
  }
  appendLifecyclePatch(current, updatedData, patch, actionContext);
  const updated = getRecord(id);
  notify('professional:records-changed', { action: 'update', recordId: id });
  if (recordScheduleChanged(current, updated)) {
    notify('professional:time-usage-changed', {
      action: 'change', usageId: id, sourceId: id,
      date: updated?.date, workplaceId: updated?.workplaceId,
      from: updated?.from, to: updated?.to,
    });
  }
  return updated;
}

const correctingProcedureIds = new Set();
export async function correctRecordProcedure(id, command) {
  const recordId = normalizeId(id), token = getAuthToken(), epoch = getBusinessSessionEpoch();
  if (!recordId || !getRecord(recordId) || !token || !isBusinessServerReady()) throw Error('Запись недоступна. Откройте журнал заново.');
  if (correctingProcedureIds.has(recordId)) throw Error('Подождите подтверждения изменения записи.');
  correctingProcedureIds.add(recordId);
  const assertSession = () => { if (token !== getAuthToken() || epoch !== getBusinessSessionEpoch()) throw Error('Сеанс изменился. Откройте журнал заново.'); };
  try {
    await flushBusinessPersistence();
    assertSession();
    const endMutation = beginBusinessMutation();
    try {
      const current = getRecord(recordId);
      if (!current || current.status === 'cancelled') throw Error('Запись недоступна.');
      const response = await apiRequest('/business-state/records/'+encodeURIComponent(recordId)+'/procedure-correction', {
        method: 'PUT', body: JSON.stringify(command), timeoutMs: 65000,
      });
      const receipt = await responseJson(response, 'Не удалось сохранить услугу.');
      assertSession();
      const payload = receipt?.event?.payload;
      const sameIds = (left, right) => Array.isArray(left) && Array.isArray(right) && JSON.stringify(left.map(normalizeId)) === JSON.stringify(right.map(normalizeId));
      const matches = Array.isArray(command.procedureIds)
        ? sameIds(payload?.beforeProcedureIds, command.expectedProcedureIds) && sameIds(payload?.afterProcedureIds, command.procedureIds) &&
          sameIds(receipt?.record?.procedures?.map(item => item?.id), command.procedureIds)
        : payload?.before?.id === command.fromProcedureId && payload?.after?.id === command.toProcedureId &&
          receipt?.record?.procedures?.some(item => normalizeId(item?.id) === command.toProcedureId) &&
          !receipt?.record?.procedures?.some(item => normalizeId(item?.id) === command.fromProcedureId);
      if (normalizeId(receipt?.record?.id) !== recordId || receipt?.event?.id !== command.requestId || !matches)
        throw Error('Сервер не подтвердил исправление услуги. Обновите журнал.');
      if (!applyConfirmedProcedureCorrection(receipt.record, receipt.event)) throw Error('Откройте журнал заново.');
      if (receipt.settlement) applyFinancePatch({ settlement: { source: { type: 'record', id: recordId }, settlement: receipt.settlement } });
      notify('professional:records-changed', { action: 'procedure-corrected', recordId });
    } finally { endMutation(); }
    let refreshPending = false;
    try { await refreshFinanceState(); assertSession(); } catch { refreshPending = true; }
    assertSession();
    return { record: getRecord(recordId), refreshPending };
  } finally { correctingProcedureIds.delete(recordId); }
}

export function setRecordConfirmed(id, confirmed, options = {}) {
  return updateRecord(id, { confirmed: Boolean(confirmed) }, options);
}

export function setRecordAttendance(id, attendance, options = {}) {
  const value = attendance === 'arrived' || attendance === 'no-show' ? attendance : '';
  return updateRecord(id, { attendance: value }, options);
}

export function completeRecord(id, { actionContext = null } = {}) {
  const current = getRecord(id);
  if (!current || current.status === 'cancelled' || current.attendance === 'no-show') return null;
  if (current.completed) return current;
  appendRecordEvent(id, RECORD_EVENT_TYPES.COMPLETED, {
    ...eventContext(current, actionContext),
    payload: { appointment: scheduleSnapshot(current) },
  });
  const completed = getRecord(id);
  notify('professional:records-changed', { action: 'complete', recordId: id });
  return completed;
}

export function cancelRecord(id, { actionContext = null } = {}) {
  const current = getRecord(id);
  if (!current || current.status === 'cancelled') return null;
  appendRecordEvent(id, RECORD_EVENT_TYPES.CANCELLED, {
    ...eventContext(current, actionContext),
    payload: { appointment: scheduleSnapshot(current) },
  });
  const cancelled = getRecord(id);
  notify('professional:records-changed', { action: 'cancel', recordId: id });
  notify('professional:time-usage-changed', {
    action: 'release', usageId: id, sourceId: id,
    date: current.date, workplaceId: current.workplaceId,
    from: current.from, to: current.to,
  });
  return cancelled;
}

const deletingRecordIds=new Map();
export async function deleteRecord(id, { onConfirmed } = {}) {
  const recordId=normalizeId(id),current=getRecord(recordId);
  const token=getAuthToken(),epoch=getBusinessSessionEpoch();
  if(!recordId||!current||!token||!isBusinessServerReady())throw Error('Запись недоступна. Откройте журнал заново.');
  if(deletingRecordIds.get(recordId)===epoch)throw Error('Подождите подтверждения удаления записи.');
  deletingRecordIds.set(recordId,epoch);
  const assertSession=()=>{if(token!==getAuthToken()||epoch!==getBusinessSessionEpoch())throw Error('Сеанс изменился. Проверьте прежний журнал перед повтором.');};
  try {
    await flushBusinessPersistence();assertSession();
    const endMutation=beginBusinessMutation();
    let receipt;
    try {
      const response=await apiRequest('/business-state/records/'+encodeURIComponent(recordId),{method:'DELETE',timeoutMs:65000});
      receipt=await responseJson(response,'Не удалось подтвердить удаление записи. Проверьте журнал.');
      assertSession();
      if(!endMutation.isCurrent()||receipt?.recordId!==recordId||
        !['deleted','deletedEvents','deletedFinanceOperations','deletedSettlements','preservedNotes'].every(key=>Number.isSafeInteger(receipt?.[key])&&receipt[key]>=0)||
        receipt.deleted>1||!['affectedPersonKeys','affectedDepositIds'].every(key=>Array.isArray(receipt?.[key])&&receipt[key].every(value=>typeof value==='string'&&value.trim())&&new Set(receipt[key]).size===receipt[key].length))
        throw Error('Сервер не подтвердил удаление именно этой записи. Проверьте журнал перед повтором.');
      applyConfirmedRecordDeletion(recordId);
      notify('professional:records-changed',{action:'delete',recordId});
      if(current.status!=='cancelled')notify('professional:time-usage-changed',{action:'release',usageId:recordId,sourceId:recordId,date:current.date,workplaceId:current.workplaceId,from:current.from,to:current.to});
    } finally {endMutation();}
    let refreshPending=false,confirmedReported=false;
    const reportConfirmed=()=>{
      if(confirmedReported)return;
      assertSession();confirmedReported=true;
      try{onConfirmed?.(receipt);}catch{refreshPending=true;}
    };
    try {
      assertSession();
      const [finance,deposit,account,inventory,notes]=await Promise.all([
        import('../finance/service.js'),import('../loyalty/deposit/data.js'),import('../loyalty/personal-account/data.js'),import('../inventory/service.js'),import('../note/index.js'),
      ]);
      assertSession();
      finance.invalidateFinanceReadRevision(recordId);
      deposit.invalidateDepositReadRevision();
      account.invalidatePersonalAccountReadRevision();
      inventory.invalidateInventoryNavigationCache();
      // The write is confirmed. Do not keep the destructive confirmation open for secondary reads.
      reportConfirmed();
      const owners=[...new Set([...receipt.affectedPersonKeys,String(current.person?.key||current.person?.id||''),...(current.group?.participants||[]).map(person=>String(person?.key||person?.id||''))].filter(Boolean))];
      const result=await Promise.allSettled([
        refreshRecordsFromServer({mustBeAbsent:recordId}),finance.refreshFinanceState({mustBeAbsentRecordId:recordId}),
        notes.refreshNotesFromServer({preservedRecordId:recordId,preservedCount:receipt.preservedNotes}),inventory.loadInventory({force:true}),
        ...owners.flatMap(key=>[deposit.listPersonDeposits(key),account.loadPersonalAccount(key)]),
      ]);
      assertSession();
      refreshPending||=result.some(row=>row.status==='rejected');
    }catch{refreshPending=true;}
    if(!confirmedReported&&token===getAuthToken()&&epoch===getBusinessSessionEpoch())reportConfirmed();
    return {...receipt,refreshPending,sessionCurrent:token===getAuthToken()&&epoch===getBusinessSessionEpoch()};
  } finally {if(deletingRecordIds.get(recordId)===epoch)deletingRecordIds.delete(recordId);}
}

export function moveRecord(id, { date, workplaceId, from, to } = {}, options = {}) {
  return updateRecord(id, {
    date: normalizeDate(date),
    workplaceId: normalizeId(workplaceId),
    from: String(from || ''),
    to: String(to || ''),
  }, options);
}

export function removeRecord(id, options = {}) {
  return Boolean(cancelRecord(id, options));
}
