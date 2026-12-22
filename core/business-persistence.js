import { apiRequest, getAuthToken } from './auth.js';

let serverReady = false;
let running = false;
let lastError = null;
let pendingPermanentError = null;
const queue = [];
const idleWaiters = [];
const completedMutationScopes = new Set();
let sessionEpoch=0,businessMutationRevision=0;
export const getBusinessMutationRevision=()=>businessMutationRevision;
export const getBusinessSessionEpoch=()=>sessionEpoch;
const directBusinessMutations=new Set();
export function beginBusinessMutation(){
  const marker={token:getAuthToken(),epoch:sessionEpoch};directBusinessMutations.add(marker);businessMutationRevision++;
  const end=()=>{if(directBusinessMutations.delete(marker)){businessMutationRevision++;resolveIdle();}};
  end.isCurrent=()=>directBusinessMutations.has(marker)&&marker.token===getAuthToken()&&marker.epoch===sessionEpoch;
  return end;
}
let activeController=null;
function staleMutation(item){return item.sessionEpoch!==sessionEpoch||item.token!==getAuthToken();}
function staleMutationError(){return new Error('Сеанс изменился. Операция не подтверждена; проверьте данные прежнего профиля.');}
function rejectStaleMutation(item){const index=queue.indexOf(item);if(index>=0)queue.splice(index,1);item.resolve?.({ok:false,error:staleMutationError()});}
if(typeof window!=='undefined'){
  window.addEventListener('professional:auth-logout',()=>{
    sessionEpoch++;businessMutationRevision++;directBusinessMutations.clear();serverReady=false;lastError=null;pendingPermanentError=null;
    completedMutationScopes.clear();activeController?.abort();
    for(const item of [...queue])if(!(running&&item===queue[0]))rejectStaleMutation(item);
    resolveIdle();
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function responseJson(response, fallbackMessage) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.message || fallbackMessage);
    error.status = Number(response.status) || 0;
    throw error;
  }
  return payload;
}

function reportError(error, item) {
  const previousMessage = lastError?.message || '';
  const status = Number(error?.status) || 0;
  const reason = String(error?.message || error || '');
  // iOS Safari reports failed fetches as "Load failed", without an HTTP code.
  // Name the failed operation; never misreport a network failure as saved.
  const networkFailure = !status && (error instanceof TypeError
    || /^(Load failed|Failed to fetch|NetworkError)/i.test(reason));
  lastError = networkFailure
    ? new Error(`${item?.fallbackMessage || 'Не удалось сохранить данные'}: нет ответа от сервера. Повторяю отправку.`)
    : (error instanceof Error ? error : new Error(reason || 'Ошибка серверного сохранения'));
  if (status) lastError.status = status;
  if (typeof window !== 'undefined' && lastError.message !== previousMessage) {
    window.dispatchEvent(new CustomEvent('professional:business-persistence-error', { detail: { message: lastError.message } }));
  }
}

function mutationScope(path = '') {
  const value = String(path || '');
  if (value.startsWith('/events')) return 'business';
  if (value.startsWith('/notes')) return 'business';
  if (value.startsWith('/business-state/operational')) return 'operational';
  if (value.startsWith('/business-state/')) return 'business';
  if (value.startsWith('/tenant-document-archive/')) return 'documents';
  if (value.startsWith('/auxiliary-state/')) return 'auxiliary';
  return '';
}

function markMutationCompleted(path) {
  const scope = mutationScope(path);
  if (scope) completedMutationScopes.add(scope);
}

function reportCompletedMutationBatch() {
  if (typeof window === 'undefined' || !completedMutationScopes.size) return;
  const scopes = [...completedMutationScopes];
  completedMutationScopes.clear();
  window.dispatchEvent(new CustomEvent('professional:server-mutation-completed', {
    detail: { scopes },
  }));
}

function resolveIdle() {
  if (queue.length || running || directBusinessMutations.size) return;
  while (idleWaiters.length) idleWaiters.shift()?.();
}

function stableIdentity(value){
  if(Array.isArray(value))return value.map(stableIdentity);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stableIdentity(value[key])]));
  return value;
}
async function send(item) {
  // These are regular authenticated API mutations, not unload beacons.
  // keepalive fetch bodies are capped (~64 KiB) and Safari can reject large
  // Person/photo, Finance or auxiliary JSON with an opaque "Load failed".
  // The queue itself retains mutations until the server acknowledges them.
  if(staleMutation(item))throw staleMutationError();
  const controller=new AbortController();
  activeController=controller;
  try{
    const response=await apiRequest(item.path,{...item.options,signal:controller.signal});
    const result=await responseJson(response,item.fallbackMessage);
    if(staleMutation(item))throw staleMutationError();
    if(item.path==='/business-state/uei'){
      const body=JSON.parse(item.options.body||'{}');
      if(body.expectedUEI!==undefined&&(!result?.entities||typeof result.entities!=='object'||Array.isArray(result.entities)||!result.relations||typeof result.relations!=='object'||Array.isArray(result.relations)||!Array.isArray(result.revoked)||JSON.stringify(stableIdentity(result))!==JSON.stringify(stableIdentity(body.uei))))throw Object.assign(Error('Сохранение связей клиентов не подтверждено. Обновите данные.'),{status:409});
    }
    return result;
  }finally{if(activeController===controller)activeController=null;}
}

function failedRecordMutationId(item = null) {
  const method = String(item?.options?.method || '').toUpperCase();
  if (method !== 'PUT' && method !== 'DELETE') return '';
  const match = String(item?.path || '').match(/^\/business-state\/records\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : '';
}

function discardImmediateRecordEvents(recordId, error) {
  const id = String(recordId || '');
  if (!id) return;
  while (queue.length) {
    const next = queue[0];
    const path = String(next?.path || '');
    const method = String(next?.options?.method || '').toUpperCase();
    const deleteEventsPath = `/business-state/records/${encodeURIComponent(id)}/events`;
    if (method === 'DELETE' && path === deleteEventsPath) {
      queue.shift();
      next.resolve?.({ ok: false, error });
      continue;
    }
    if (!path.startsWith('/business-state/record-events/')) break;
    let eventRecordId = '';
    try {
      eventRecordId = String(JSON.parse(next?.options?.body || '{}')?.event?.recordId || '');
    } catch {
      eventRecordId = '';
    }
    if (eventRecordId !== id) break;
    queue.shift();
    next.resolve?.({ ok: false, error });
  }
}

async function runQueue() {
  if (running || !serverReady) return;
  running = true;
  try {
    while (serverReady && queue.length) {
      const item = queue[0];
      if(staleMutation(item)){rejectStaleMutation(item);continue;}
      try {
        const result = await send(item);
        if(staleMutation(item)){rejectStaleMutation(item);continue;}
        queue.shift();
        businessMutationRevision++;
        lastError = null;
        item.resolve?.(result);
        markMutationCompleted(item.path);
      } catch (error) {
        if(staleMutation(item)){rejectStaleMutation(item);continue;}
        const status = Number(error?.status) || 0;
        const permanent = status >= 400 && status < 500;
        // A caller waiting for the receipt must see failure immediately.
        // On an unclear response it can reread the record before retrying,
        // rather than silently sending another potentially committed mutation.
        if (!item.scoped) reportError(error, item);
        if (permanent || item.scoped) {
          queue.shift();
          const failure = item.scoped ? error : lastError;
          if (!item.scoped) pendingPermanentError = failure;
          item.resolve?.({ ok: false, error: failure });
          discardImmediateRecordEvents(failedRecordMutationId(item), failure);
          continue;
        }
        await sleep(1200);
      }
    }
  } finally {
    running = false;
    resolveIdle();
    if (!queue.length) reportCompletedMutationBatch();
    if (serverReady && queue.length) void runQueue();
  }
}

function enqueue(path, options, fallbackMessage, { scoped = false } = {}) {
  if(!serverReady){
    if(!getAuthToken())return Promise.resolve();
    const error=new Error('Нет соединения с сервером. Изменение не сохранено.');
    if(!scoped){pendingPermanentError=error;reportError(error,{fallbackMessage});}
    return Promise.resolve({ok:false,error});
  }
  let resolve;
  const done = new Promise((doneResolve) => { resolve = doneResolve; });
  businessMutationRevision++;
  queue.push({ path, options, fallbackMessage, resolve, scoped, token:getAuthToken(), sessionEpoch });
  void runQueue();
  return done;
}

export function setBusinessServerReady(value) {
  serverReady = Boolean(value);
  if (serverReady) void runQueue();
}

export function isBusinessServerReady() {
  return serverReady;
}

export function getBusinessPersistenceError() {
  return lastError;
}

export function queuePersonUpsert(person, position = 0) {
  const key = String(person?.key || '').trim();
  if (!key) return Promise.resolve();
  return enqueue(`/business-state/people/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ person, position }),
  }, 'Не удалось сохранить человека на сервере');
}

export function queueUEIStore(uei,expectedUEI) {
  return enqueue('/business-state/uei', {
    method: 'PUT',
    body: JSON.stringify({uei,...(expectedUEI===undefined?{}:{expectedUEI})}),
  }, 'Не удалось сохранить UEI на сервере');
}

export function queueRecordUpsert(record, position = 0, options = {}) {
  const id = String(record?.id || '').trim();
  if (!id) return Promise.resolve();
  return enqueue(`/business-state/records/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ record, position }),
  }, 'Не удалось сохранить запись на сервере', options);
}

export function queueRecordDelete(id) {
  const recordId = String(id || '').trim();
  if (!recordId) return Promise.resolve();
  return enqueue(`/business-state/records/${encodeURIComponent(recordId)}`, { method: 'DELETE' }, 'Не удалось удалить запись на сервере');
}

export function queueEventUpsert(event) {
  const id = String(event?.id || '').trim();
  if (!id) return Promise.resolve();
  return enqueue(`/events/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ event }) }, 'Не удалось сохранить событие на сервере');
}

export function queueEventDelete(id) {
  const eventId = String(id || '').trim();
  if (!eventId) return Promise.resolve();
  return enqueue(`/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' }, 'Не удалось удалить событие на сервере');
}

export function queueNoteUpsert(note) {
  const id = String(note?.id || '').trim();
  if (!id) return Promise.resolve();
  return enqueue(`/notes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ note }),
  }, 'Не удалось сохранить заметку на сервере');
}

export function queueNoteDelete(id) {
  const noteId = String(id || '').trim();
  if (!noteId) return Promise.resolve();
  return enqueue(`/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' }, 'Не удалось удалить заметку на сервере');
}

export function queueRecordEventUpsert(event, position = 0) {
  const id = String(event?.id || '').trim();
  if (!id) return Promise.resolve();
  return enqueue(`/business-state/record-events/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ event, position }),
  }, 'Не удалось сохранить историю записи на сервере');
}

export function queueRecordEventsDelete(recordId) {
  const id = String(recordId || '').trim();
  if (!id) return Promise.resolve();
  return enqueue(`/business-state/records/${encodeURIComponent(id)}/events`, { method: 'DELETE' }, 'Не удалось удалить историю записи на сервере');
}

export function queueDocumentDataset(dataset, value) {
  const name = String(dataset || '').trim();
  if (!name) return Promise.resolve();
  return enqueue(`/tenant-document-archive/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
  }, 'Не удалось сохранить документы на сервере');
}

export function queueOperationalDataset(dataset, value) {
  const key = String(dataset || '').trim();
  if (!key) return Promise.resolve();
  return enqueue(`/business-state/operational/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
  }, 'Не удалось сохранить рабочие данные на сервере');
}

export function queueAuxiliaryDataset(dataset, value) {
  const key = String(dataset || '').trim();
  if (!key) return Promise.resolve();
  return enqueue(`/auxiliary-state/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
  }, 'Не удалось сохранить связанные данные на сервере');
}

export async function awaitBusinessPersistenceIdle({timeoutMs=12000}={}){
  if(!queue.length&&!running&&!directBusinessMutations.size)return;
  let timer;
  await Promise.race([
    new Promise(resolve=>{idleWaiters.push(resolve);resolveIdle();}),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(lastError||Error('Серверное сохранение не завершено')),timeoutMs);}),
  ]).finally(()=>clearTimeout(timer));
}
export async function flushBusinessPersistence({ timeoutMs = 12000 } = {}) {
  if(!serverReady){
    if(pendingPermanentError){const error=pendingPermanentError;pendingPermanentError=null;throw error;}
    if(queue.length||running)throw new Error('Серверное сохранение не подтверждено.');
    return;
  }
  if (queue.length || running) {
    let timer;
    await Promise.race([
      new Promise((resolve) => {
        idleWaiters.push(resolve);
        resolveIdle();
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(lastError || new Error('Серверное сохранение не завершено')), timeoutMs);
      }),
    ]).finally(() => clearTimeout(timer));
  }
  if (pendingPermanentError) {
    const error = pendingPermanentError;
    pendingPermanentError = null;
    throw error;
  }
}
