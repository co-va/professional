import { normalizeUEI } from './uei-format.js';
export { normalizeUEI } from './uei-format.js';
import { queueUEIStore } from './business-persistence.js';
import { apiRequest,getAuthToken } from './auth.js';

const EMPTY = '0000';
let storeState = normalizeStore();
let confirmedStore=normalizeStore(),expectedStore=normalizeStore(),writeSequence=0,hydrateSequence=0;
let identityConflict=false,retryConflict=false,identityRefresh=null;
const identityConflictError=()=>Object.assign(Error('Связи клиентов изменились. Откройте редактор заново.'),{status:409});
if(typeof window!=='undefined')window.addEventListener('professional:auth-logout',()=>{hydrateSequence++;identityConflict=false;retryConflict=false;identityRefresh=null;});
function refreshIdentityAfterConflict(){
  if(identityRefresh)return identityRefresh;
  const token=getAuthToken(),hydration=hydrateSequence;
  const pending=(async()=>{
    try{
      const response=await apiRequest('/business-state');
      if(!response.ok)throw Error('Не удалось обновить связи клиентов.');
      const remote=await response.json();
      if(token!==getAuthToken()||hydration!==hydrateSequence)return;
      const uei=remote?.uei;
      if(!uei||!uei.entities||typeof uei.entities!=='object'||Array.isArray(uei.entities)||!uei.relations||typeof uei.relations!=='object'||Array.isArray(uei.relations)||!Array.isArray(uei.revoked))throw Error('Не удалось обновить связи клиентов.');
      hydrateUEIFromServer(uei);
    }catch{/* Keep writes blocked until a confirmed registry is loaded. */}
  })().finally(()=>{if(identityRefresh===pending)identityRefresh=null;});
  identityRefresh=pending;return pending;
}
function queueIdentityStore(value,retry=false){
  if(identityConflict||(retry&&retryConflict)){if(identityConflict)void refreshIdentityAfterConflict();throw identityConflictError();}
  if(!retry)retryConflict=false;
  const next=normalizeStore(value),expected=clone(expectedStore),sequence=++writeSequence,hydration=hydrateSequence,token=getAuthToken();
  expectedStore=clone(next);
  const request=queueUEIStore(next,expected);
  void Promise.resolve(request).then(result=>{
    if(hydration!==hydrateSequence||token!==getAuthToken())return;
    if(result?.ok===false&&result.error?.status===409){
      identityConflict=true;retryConflict=true;
      storeState=reconcileChainedPersonLinks(clone(confirmedStore));expectedStore=clone(confirmedStore);
      void refreshIdentityAfterConflict();return;
    }
    if(result&&result.ok!==false&&result.entities&&result.relations)confirmedStore=normalizeStore(result);
    if(sequence===writeSequence)expectedStore=clone(confirmedStore);
  });
  return request;
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function normalizeStore(value = {}) {
  return {
    entities: value.entities && typeof value.entities === 'object' && !Array.isArray(value.entities) ? clone(value.entities) : {},
    relations: value.relations && typeof value.relations === 'object' && !Array.isArray(value.relations) ? clone(value.relations) : {},
    revoked: Array.isArray(value.revoked) ? clone(value.revoked) : [],
  };
}

function readStore() {
  return clone(storeState);
}

function writeStore(store) {
  if(identityConflict){void refreshIdentityAfterConflict();throw identityConflictError();}
  const normalized = normalizeStore(store);
  storeState = clone(normalized);
  void queueIdentityStore(normalized);
}

export function hydrateUEIFromServer(value = {}) {
  hydrateSequence++;
  confirmedStore=normalizeStore(value);
  expectedStore=clone(confirmedStore);
  identityConflict=false;
  storeState=reconcileChainedPersonLinks(clone(confirmedStore));
  return clone(storeState);
}

function relationKey(type, id) { return `${String(type)}:${String(id)}`; }

export function isValidUEI(value) {
  try { return normalizeUEI(value) !== EMPTY; } catch { return false; }
}

function ensureEntity(store, uei, entityType, entityId) {
  const entity = store.entities[uei] || { uei, owner: null, members: [], history: [], reserved: true };
  if (!entity.owner) entity.owner = { type: entityType, id: entityId };
  if (!entity.members.includes(relationKey(entityType, entityId))) entity.members.push(relationKey(entityType, entityId));
  store.entities[uei] = entity;
  return entity;
}

function recordHistory(entity, entityType, entityId, identifiers = []) {
  const key = relationKey(entityType, entityId);
  const existing = entity.history.find(item => item.key === key);
  const values = [...new Set((identifiers || []).map(v => String(v || '').trim()).filter(Boolean))];
  if (!existing) entity.history.push({ key, type: entityType, id: entityId, identifiers: values });
  else existing.identifiers = [...new Set([...(existing.identifiers || []), ...values])];
}

function addRevocation(store, entityType, entityId, uei) {
  const item = { key: relationKey(entityType, entityId), uei };
  if (!store.revoked.some(x => x.key === item.key && x.uei === item.uei)) store.revoked.push(item);
}

function releaseRelation(store, entityType, entityId, normalized) {
  const key = relationKey(entityType, entityId);
  if (store.relations[key] !== normalized) return;
  const entity = store.entities[normalized];
  if (entity) {
    entity.members = entity.members.filter(member => member !== key);
    if (entity.owner?.type === entityType && entity.owner?.id === entityId) {
      const nextOwner = entity.members[0] || null;
      if (nextOwner) {
        const separator = nextOwner.indexOf(':');
        entity.owner = { type: nextOwner.slice(0, separator), id: nextOwner.slice(separator + 1) };
      } else {
        entity.owner = null;
      }
    }
    if (!entity.members.length) delete store.entities[normalized];
  }
  delete store.relations[key];
}

// Retry the same canonical identity store after a failed acknowledged batch.
export function persistCurrentUEI() { return queueIdentityStore(readStore(),true); }

export function listUEIs() {
  return Object.values(readStore().entities)
    .filter(entity => entity && entity.uei && entity.uei !== EMPTY)
    .sort((a, b) => a.uei.localeCompare(b.uei));
}

export function getUEI(entityType, entityId) { return storeState.relations[relationKey(entityType, entityId)] || ''; }

export function getMembers(uei) {
  const normalized = normalizeUEI(uei);
  if (normalized === EMPTY) return [];
  return [...(storeState.entities[normalized]?.members || [])];
}

export function getOptions(entityType, entityId) {
  const current = getUEI(entityType, entityId);
  return listUEIs().filter(entity => entity.uei !== current && !entity.mergedInto).map(entity => ({ value: entity.uei, label: entity.uei }));
}

export function createUEI({ entityType, entityId, value, identifiers = [] } = {}) {
  const uei = normalizeUEI(value);
  if (uei === EMPTY) throw Error('0000 не является действительным UEI.');
  const store = readStore();
  if (store.entities[uei]) throw Error('Этот UEI уже существует. Для связи с существующим UEI используйте поле «Связать».');
  const key = relationKey(entityType, entityId);
  if (store.relations[key]) throw Error('Профиль уже связан с UEI.');
  const entity = ensureEntity(store, uei, entityType, entityId);
  recordHistory(entity, entityType, entityId, identifiers);
  store.relations[key] = uei;
  writeStore(store);
  return uei;
}

function verifiedPersonGroup(store, code) {
  const group = store.entities[code];
  const owner = group?.owner?.type === 'person' && group.owner.id
    ? relationKey('person', group.owner.id) : '';
  const members = Array.isArray(group?.members) ? group.members : [];
  if (!owner || !members.length || members.some(member => typeof member !== 'string' || !member.startsWith('person:') || store.relations[member] !== code)) return null;
  return { group, owner, members };
}

function mergeVerifiedPersonGroups(store, sourceCode, targetCode) {
  const source = verifiedPersonGroup(store, sourceCode);
  const target = verifiedPersonGroup(store, targetCode);
  if (!source || !target || sourceCode === targetCode || !target.members.includes(target.owner)) return false;
  const targetHistory = Array.isArray(target.group.history) ? target.group.history : [];
  target.group.history = targetHistory;
  const carried = new Set([...source.members, source.owner]);
  for (const fact of Array.isArray(source.group.history) ? source.group.history : []) {
    if (!carried.has(fact.key)) continue;
    const previous = targetHistory.find(item => item.key === fact.key);
    if (!previous) targetHistory.push(clone(fact));
    else {
      previous.identifiers = [...new Set([...(previous.identifiers || []), ...(fact.identifiers || [])])];
      if (!previous.historicalLink && fact.historicalLink) previous.historicalLink = clone(fact.historicalLink);
    }
  }
  for (const member of source.members) {
    if (!target.members.includes(member)) target.members.push(member);
    store.relations[member] = targetCode;
  }
  // Preserve the reserved old code, but do not offer it as another active identity.
  source.group.members = [];
  source.group.owner = null;
  source.group.history = (Array.isArray(source.group.history) ? source.group.history : []).filter(fact => !carried.has(fact.key));
  source.group.mergedInto = targetCode;
  return true;
}

function reconcileChainedPersonLinks(store) {
  // Older linking changed one Person relation but left their old code's owner
  // and remaining members in place. Require both exact stored memberships:
  // never infer a person from a name, phone or historical identifier.
  let changed;
  do {
    changed = false;
    for (const code of Object.keys(store.entities)) {
      const source = verifiedPersonGroup(store, code);
      if (!source || source.members.includes(source.owner)) continue;
      const next = store.relations[source.owner];
      const target = next && verifiedPersonGroup(store, next);
      if (!target || !target.members.includes(source.owner)) continue;
      changed = mergeVerifiedPersonGroups(store, code, next) || changed;
    }
  } while (changed);
  return store;
}

function assignExistingUEI(store, { entityType, entityId, value, identifiers = [] } = {}) {
  const uei = normalizeUEI(value);
  if (uei === EMPTY) throw Error('0000 не является действительным UEI.');
  if (!store.entities[uei] || store.entities[uei].mergedInto) throw Error('Такого действующего кода нет. Выберите карточку заново.');
  const key = relationKey(entityType, entityId);
  const current = store.relations[key] || '';
  if (current === uei) return { uei, changed: false };
  if (entityType === 'person' && current && mergeVerifiedPersonGroups(store, current, uei)) {
    recordHistory(store.entities[uei], entityType, entityId, identifiers);
    return { uei, changed: true };
  }
  if (current && store.entities[current]) store.entities[current].members = store.entities[current].members.filter(member => member !== key);
  const entity = ensureEntity(store, uei, entityType, entityId);
  recordHistory(entity, entityType, entityId, identifiers);
  store.relations[key] = uei;
  return { uei, changed: true };
}

export function linkUEI(options = {}) {
  const store = readStore();
  const result = assignExistingUEI(store, options);
  if (result.changed) writeStore(store);
  return result.uei;
}

// Compose a single legacy identity write from freshly read server state.
// The original Record and Finance identifiers do not change.
export function historicalPersonLink(uei, sourceKey) {
  const entry = storeState.entities[uei];
  if (!entry || getUEI('person', sourceKey) !== uei) return null;
  const fact = entry.history?.find(item => item.key === relationKey('person', sourceKey));
  return fact?.historicalLink ? { ...fact.historicalLink } : null;
}

export function planHistoricalPersonLink(value, { sourceKey, targetCode, sourceDate, moveFrom = '' } = {}) {
  const store = normalizeStore(value);
  const member = relationKey('person', sourceKey);
  const code = normalizeUEI(targetCode);
  const current = store.relations[member];
  if (current && current !== code) {
    const source = store.entities[current];
    if (current !== moveFrom || source?.owner?.id === sourceKey || !source?.members?.includes(member) ||
        !source.history?.some(fact => fact.key === member && fact.historicalLink)) {
      throw Error('Эта история уже связана с другим клиентом.');
    }
    // Move just the previously recovered archived member. The other client's
    // actual card, own archive members, visits and payments are unchanged.
    releaseRelation(store, 'person', sourceKey, current);
  }
  const result = assignExistingUEI(store, { entityType: 'person', entityId: sourceKey, value: code });
  if (result.changed) {
    const fact = store.entities[code].history.find(item => item.key === member);
    if (fact) fact.historicalLink = { date: /^\d{4}-\d{2}-\d{2}$/.test(sourceDate || '') ? sourceDate : '' };
  }
  return { store, changed: result.changed };
}

export function detachUEI({ entityType, entityId, uei, explicit = true } = {}) {
  const normalized = normalizeUEI(uei || getUEI(entityType, entityId));
  if (normalized === EMPTY) return '';
  const store = readStore();
  const key = relationKey(entityType, entityId);
  if (store.relations[key] !== normalized) return store.relations[key] || '';
  const entity = store.entities[normalized];
  if (entity) {
    entity.members = entity.members.filter(member => member !== key);
    recordHistory(entity, entityType, entityId, []);
    if (entity.owner?.type === entityType && entity.owner?.id === entityId) {
      const nextOwner = entity.members[0] || null;
      if (nextOwner) {
        const separator = nextOwner.indexOf(':');
        entity.owner = { type: nextOwner.slice(0, separator), id: nextOwner.slice(separator + 1) };
      }
    }
  }
  delete store.relations[key];
  if (explicit) addRevocation(store, entityType, entityId, normalized);
  writeStore(store);
  return '';
}

export function releaseUEI({ entityType, entityId } = {}) {
  const current = getUEI(entityType, entityId);
  if (!current) return '';
  const normalized = normalizeUEI(current);
  if (normalized === EMPTY) return '';
  const store = readStore();
  releaseRelation(store, entityType, entityId, normalized);
  store.revoked = store.revoked.filter(item => !(item.key === relationKey(entityType, entityId) && item.uei === normalized));
  writeStore(store);
  return '';
}

export function replaceUEI({ entityType, entityId, value, identifiers = [] } = {}) {
  const requested = normalizeUEI(value);
  if (requested === EMPTY) throw Error('0000 не является действительным UEI.');
  const store = readStore();
  const key = relationKey(entityType, entityId);
  const current = store.relations[key] || '';
  if (current === requested) return requested;
  if (store.entities[requested]) throw Error('Этот UEI уже используется');
  if (current) releaseRelation(store, entityType, entityId, current);
  const entity = ensureEntity(store, requested, entityType, entityId);
  recordHistory(entity, entityType, entityId, identifiers);
  store.relations[key] = requested;
  store.revoked = store.revoked.filter(item => item.key !== key);
  writeStore(store);
  return requested;
}

export function findHistoricalUEI(entityType, identifier) {
  const needle = String(identifier || '').trim();
  if (!needle) return '';
  const store = readStore();
  for (const entity of Object.values(store.entities)) {
    if (entity.uei === EMPTY) continue;
    const match = (entity.history || []).some(item => item.type === entityType && (item.identifiers || []).includes(needle));
    if (match) return entity.uei;
  }
  return '';
}

export function applyUEI({ entityType, entityId, currentUEI = '', value = '', linkValue = '', identifiers = [] } = {}) {
  const current = normalizeUEI(currentUEI);

  if (linkValue) {
    return { uei: linkUEI({ entityType, entityId, value: linkValue, identifiers }), linked: true };
  }

  if (value && normalizeUEI(value) !== EMPTY) {
    const requested = normalizeUEI(value);
    if (current === requested) return { uei: requested };
    if (current !== EMPTY) detachUEI({ entityType, entityId, uei: current, explicit: false });
    return { uei: createUEI({ entityType, entityId, value: requested, identifiers }), created: true };
  }

  if (current !== EMPTY) {
    return { uei: detachUEI({ entityType, entityId, uei: current, explicit: true }) };
  }

  return { uei: '' };
}

export function clearTestState() {
  writeStore(normalizeStore());
}
