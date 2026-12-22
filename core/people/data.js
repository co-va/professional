import { normalizeStringList as normalizeStrings } from '../../ui/utils/values.js';
import { normalizePhoneForStorage, phonesMatch } from '../phone/index.js';
import { apiRequest, getAuthToken } from '../auth.js';
import { getMembers, getUEI } from '../uei.js';
import { flushBusinessPersistence, isBusinessServerReady, queuePersonUpsert, beginBusinessMutation, getBusinessSessionEpoch } from '../business-persistence.js';
import { getTags } from '../../settings/tags/data.js';
import { getDepositInstances, getPersonDepositPriceConditions } from '../loyalty/deposit/data.js';
import { describePriceConditionConflict, resolvePersonPriceCondition } from '../loyalty/price-condition.js';

let peopleState = [];

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function normalizeTagAssignments(values = []) {
  const catalog = getTags();
  const ids = new Set(catalog.map((tag) => tag.id));
  const byName = new Map(catalog.map((tag) => [tag.name, tag.id]));
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => ids.has(value) ? value : (byName.get(value) || String(value || '').trim()))
    .filter(Boolean))];
}

function normalizeDiscount(person = {}) {
  const raw = person.discountPercent ?? person.discount ?? 0;
  const value = Number(String(raw ?? '').replace(',', '.'));
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

function normalizePhones(values = []) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => normalizePhoneForStorage(value))
    .filter(Boolean))];
}


export function normalizePerson(person = {}) {
  return {
    key: String(person.key || ''),
    id: String(person.id || ''),
    // Immutable provenance of the original contact creation, not login status.
    creationSource: ['import', 'registration', 'manual'].includes(person.creationSource) ? person.creationSource : '',
    contactStatus: ['import', 'registered', 'added'].includes(person.contactStatus)
      ? person.contactStatus : (Array.isArray(person.accounts) && person.accounts.length ? 'registered'
        : person.creationSource === 'import' ? 'import' : ''),
    name: String(person.name || ''),
    surname: String(person.surname || ''),
    note: String(person.note || ''),
    photo: String(person.photo || ''),
    gender: String(person.gender || ''),
    birthDate: String(person.birthDate || ''),
    phones: normalizePhones(person.phones),
    telegrams: Array.isArray(person.telegrams) ? person.telegrams : [],
    emails: normalizeStrings(person.emails),
    accounts: normalizeStrings(person.accounts),
    identityReview: person.identityReview && typeof person.identityReview === 'object' && !Array.isArray(person.identityReview)
      ? clone(person.identityReview)
      : null,
    links: Array.isArray(person.links) ? person.links : [],
    tags: normalizeTagAssignments(person.tags),
    discountPercent: normalizeDiscount(person),
    discountAssignedAt: String(person.discountAssignedAt || ''),
    visits: Number(person.visits || 0),
    totalSpent: Number(person.totalSpent || 0),
    lastVisit: String(person.lastVisit || ''),
    programs: Array.isArray(person.programs) ? person.programs : [],
    createdAt: String(person.createdAt || ''),
  };
}

export function hydratePeopleFromServer(people = []) {
  peopleState = (Array.isArray(people) ? people : []).map(normalizePerson).filter((person) => person.key);
  return clone(peopleState);
}

// Narrow read for display: use the exact linked contact, never a phone guess.
export function readPersonIdentity(key) {
  const id = String(key || '').trim();
  if (!id) return null;
  const person = peopleState.find(item=>item.key===id);
  const code = getUEI('person', id);
  const memberKeys = code ? getMembers(code).map(personKeyFromUEIMember) : [];
  // Use the canonical contact only when the registry explicitly links both people.
  const ownerKey = memberKeys.includes(id) ? memberKeys[0] : '';
  const owner = ownerKey && ownerKey !== id ? peopleState.find(item => item.key === ownerKey) : null;
  if (!person && !owner) return null;
  return {
    name: person?.name || owner?.name || '',
    surname: person ? person.surname : owner?.surname || '',
    phone: person?.phones?.[0] || owner?.phones?.[0] || '',
  };
}

export function getAllPeople() {
  const stored = clone(peopleState).map(normalizePerson).filter((person) => person.key);
  return stored.map((person) => ({
    ...person,
    uei: getUEI('person', person.key) || '',
  }));
}

export function getPeople() {
  const people = getAllPeople();
  const linkedSecondary = new Set();

  for (const person of people) {
    if (!person.uei) continue;
    const members = getMembers(person.uei);
    members.slice(1).forEach((member) => {
      linkedSecondary.add(member.startsWith('person:') ? member.slice(7) : member);
    });
  }

  return people.filter((person) => !linkedSecondary.has(person.key));
}

function personKeyFromUEIMember(member) {
  const value = String(member || '');
  if (value.startsWith('person:')) return value.slice(7);
  if (!value.includes(':')) return value;
  return '';
}

function identityKeysForUEI(uei, known) {
  if (!uei) return [];
  return [...new Set(getMembers(uei)
    .map(personKeyFromUEIMember)
    .filter((key) => key && (known.has(key) || getUEI('person', key) === uei)))];
}

export function getIdentityMemberKeys(key, { knownKeys } = {}) {
  const target = String(key || '').trim();
  if (!target) return [];
  const code = getUEI('person', target);
  if (!code) return [target];
  const known = knownKeys || new Set(peopleState.map(person => person.key));
  const keys = identityKeysForUEI(code, known);
  return keys.includes(target) ? keys : [target];
}

export function getIdentityPeople(key) {
  const keys = getIdentityMemberKeys(key);
  if (!keys.length) return [];
  const byKey = new Map(getAllPeople().map(person => [person.key, person]));
  return keys.map(member => byKey.get(member)).filter(Boolean);
}

export function getIdentityOwner(key) {
  return getIdentityPeople(key)[0] || null;
}

export function findIdentityOwnerByAccountId(accountId) {
  const person = findPersonByAccountId(accountId);
  return person ? (getIdentityOwner(person.key) || person) : null;
}

export function findPeopleByPhone(phone) {
  const target = String(phone || '').trim();
  if (!target) return [];
  return getAllPeople().filter((person) => (person.phones || []).some((value) => phonesMatch(value, target)));
}

export function findPersonByAccountId(accountId) {
  const id = String(accountId || '').trim();
  if (!id) return null;
  return getAllPeople().find((person) => (person.accounts || []).includes(id)) || null;
}

export function getPeopleCount() {
  return getPeople().length;
}

// A deposit supersedes any manual percentage granted BEFORE its issue.
// Legacy manual values have no timestamp: do not resurrect them when an old
// deposit expires. A new manual grant gets discountAssignedAt after expiry.
function manualDiscountSuperseded(person=null){
  const key=String(person?.key || person?.id || '').trim();
  if(!key)return false;
  const assignedAt=Date.parse(String(person?.discountAssignedAt || ''));
  return getDepositInstances().some(deposit=>{
    const owner=deposit?.person&&typeof deposit.person==='object'?deposit.person:{};
    if(String(owner.key || owner.personKey || owner.id || '')!==key)return false;
    const fundedAt=Date.parse(String(deposit?.fundedAt || ''));
    return !Number.isFinite(assignedAt) || !Number.isFinite(fundedAt) || fundedAt>=assignedAt;
  });
}

// Legacy Personal percentages predating deposit issue were suggestions,
// not permanently granted terms. Expose their old rate only for identifying
// an unconfirmed saved suggestion in a still-unpaid Record.
export function supersededPersonalPricePercent(person = null){
  return manualDiscountSuperseded(person) ? normalizeDiscount(person || {}) : 0;
}

// Canonical presentation condition: record visit date selects the deposit.
// A paid Settlement retains its historical pricing independently.
export function getPersonPriceCondition(person = null, at = new Date()) {
  const manual=manualDiscountSuperseded(person)
    ? {...(person||{}),discountPercent:0}
    : person;
  return resolvePersonPriceCondition(manual,getPersonDepositPriceConditions(person?.key,at));
}

function assertPersonalPricePercentAvailable(person = null, previous = null) {
  const percent = normalizeDiscount(person || {});
  if (percent <= 0) return;
  const previousPercent = normalizeDiscount(previous || {});
  if (previous && previousPercent === percent) return;
  const condition = getPersonPriceCondition(person);
  if (condition.conflict) {
    throw new Error(`Процентная скидка задваивается: ${describePriceConditionConflict(condition)}. Уберите скидку программы или оставьте личную скидку 0%.`);
  }
}

export function savePeople(people = [], { retryKeys = new Set() } = {}) {
  const normalized = (Array.isArray(people) ? people : []).map(normalizePerson).filter((person) => person.key);
  const previous = peopleState;
  const previousByKey = new Map(previous.map((person, position) => [person.key, { person, position }]));
  const nextByKey = new Map(normalized.map((person, position) => [person.key, { person, position }]));

  for (const [key, next] of nextByKey) {
    assertPersonalPricePercentAvailable(next.person, previousByKey.get(key)?.person || null);
  }

  // A list save only updates contacts. Removal always goes through the confirmed action.
  for (const [key] of previousByKey) {
    if (!nextByKey.has(key)) throw new Error('Для удаления клиента используйте «Удалить».');
  }
  peopleState = clone(normalized);

  for (const [key, next] of nextByKey) {
    const before = previousByKey.get(key);
    if (retryKeys.has(key) || !before || before.position !== next.position || JSON.stringify(before.person) !== JSON.stringify(next.person)) {
      void queuePersonUpsert(next.person, next.position);
    }
  }
}

// A confirmed deletion is a server transaction, not a local people-list diff.
export async function commitPersonChainDeletion(keyValue) {
  const key = String(keyValue || '').trim();
  const token = getAuthToken(),epoch=getBusinessSessionEpoch();
  if (!key || !token || !isBusinessServerReady()) throw new Error('Нет соединения с сервером. Клиент не удалён.');
  await flushBusinessPersistence();
  if (getAuthToken() !== token||epoch!==getBusinessSessionEpoch()) throw new Error('Сеанс изменился. Откройте контакты заново.');
  const end=beginBusinessMutation();
  try{
    const response=await apiRequest(`/business-state/people/${encodeURIComponent(key)}/chain`,{method:'DELETE',timeoutMs:65000});
    const result=await response.json().catch(()=>null);
    if(!response.ok||!Number.isInteger(result?.deleted))throw new Error(result?.message||'Сервер не подтвердил удаление клиента.');
    if(!end.isCurrent())return false;
  }finally{end();}
  const [{loadBusinessState}, {refreshFinanceState}] = await Promise.all([
    import('../runtime/business-state.js'), import('../finance/index.js'),
  ]);
  const refreshed = await Promise.allSettled([loadBusinessState({refresh:true}), refreshFinanceState()]);
  return refreshed.every(item => item.status === 'fulfilled');
}

// Manual creation uses the existing Person endpoint and applies only the server ACK.
// Never submit the whole people snapshot for a single new contact.
export async function commitNewPerson(person) {
  const token = getAuthToken();
  if (!token || !isBusinessServerReady()) throw new Error('Нет соединения с сервером. Контакт не сохранён.');
  const item = normalizePerson(person);
  if (!item.key || !item.name.trim()) throw new Error('Имя обязательно.');
  const position = peopleState.findIndex(value => value.key === item.key);
  const end=beginBusinessMutation();
  try{
  const response = await apiRequest(`/business-state/people/${encodeURIComponent(item.key)}`, {
    method: 'PUT',
    timeoutMs: 12000,
    body: JSON.stringify({ person: item, position: position < 0 ? peopleState.length : position }),
  });
  const saved = await response.json().catch(() => null);
  if (!response.ok) throw new Error(saved?.message || 'Не удалось сохранить контакт.');
  if (!saved || saved.key !== item.key) throw new Error('Сервер не подтвердил сохранение контакта.');
  if (getAuthToken() !== token || !end.isCurrent() || !isBusinessServerReady()) throw new Error('Сеанс изменился. Откройте контакты заново.');
  const confirmed = normalizePerson(saved);
  const index = peopleState.findIndex(value => value.key === confirmed.key);
  if (index < 0) peopleState = [...peopleState, confirmed];
  else peopleState = peopleState.map(value => value.key === confirmed.key ? confirmed : value);
  return clone(confirmed);
  }finally{end();}
}

// Targeted tag mutation, persisted before changing the Person projection.
export async function commitPersonTags(keyValue, tagIds = []) {
  if (!isBusinessServerReady()) throw new Error('Нет соединения с сервером. Ярлык не изменён.');
  const key = String(keyValue || ''),token=getAuthToken(),epoch=getBusinessSessionEpoch();
  const assertCurrent=()=>{if(token!==getAuthToken()||epoch!==getBusinessSessionEpoch())throw Error('Сеанс изменился. Откройте контакты заново.');};
  await flushBusinessPersistence();assertCurrent();
  const index = peopleState.findIndex((person) => person.key === key);
  if (index < 0) throw new Error('Человек не найден.');
  const before = clone(peopleState[index]);
  const updated = normalizePerson({ ...before, tags: normalizeTagAssignments(tagIds) });
  const result = await queuePersonUpsert(updated, index);assertCurrent();
  if (result?.ok === false) throw result.error || new Error('Не удалось сохранить ярлык.');
  const currentIndex = peopleState.findIndex((person) => person.key === key);
  if (currentIndex < 0) return updated;
  const current = peopleState[currentIndex];
  if (JSON.stringify(current) !== JSON.stringify(before)) {
    // Another owner mutation happened during the request; keep its fields.
    const reconciled = normalizePerson({ ...current, tags: updated.tags });
    const retry = await queuePersonUpsert(reconciled, currentIndex);assertCurrent();
    if (retry?.ok === false) throw retry.error || new Error('Не удалось сохранить ярлык.');
    peopleState[currentIndex] = clone(reconciled);
    return clone(reconciled);
  }
  peopleState[currentIndex] = clone(updated);
  return clone(updated);
}

export function createPerson(name, surname, phone = '') {
  const normalizedPhone = normalizePhoneForStorage(phone);
  return normalizePerson({
    key: crypto.randomUUID(),
    name,
    surname,
    phones: normalizedPhone ? [normalizedPhone] : [],
    creationSource: 'manual',
    createdAt: new Date().toISOString(),
  });
}

export function upsertPersonFromAccount(account = {}) {
  const accountId = String(account.id || '').trim();
  if (!accountId) return null;
  const people = getAllPeople();
  const existingIndex = people.findIndex((person) => (person.accounts || []).includes(accountId));
  const previous = existingIndex >= 0 ? people[existingIndex] : null;
  const phone = normalizePhoneForStorage(account.phone);
  const telegramId = String(account.telegramId || '').trim();
  const email = String(account.email || '').trim().toLowerCase();
  const profileData = account.profileData && typeof account.profileData === 'object' ? account.profileData : {};
  const incomingGender = String(profileData.gender || '').trim();
  const incomingBirthDate = String(profileData.birthDate || '').trim();
  const person = normalizePerson({
    ...(previous || {}),
    key: previous?.key || `account-${accountId}`,
    creationSource: previous?.creationSource || 'registration',
    contactStatus: 'registered',
    name: String(account.name || previous?.name || ''),
    surname: String(account.surname || previous?.surname || ''),
    photo: String(profileData.photo || ''),
    gender: incomingGender || previous?.gender || '',
    birthDate: incomingBirthDate || previous?.birthDate || '',
    phones: phone ? [...(previous?.phones || []), phone] : previous?.phones || [],
    telegrams: telegramId ? [...(previous?.telegrams || []), telegramId] : previous?.telegrams || [],
    emails: email ? [...(previous?.emails || []), email] : previous?.emails || [],
    accounts: [...(previous?.accounts || []), accountId],
    programs: previous?.programs || [],
    createdAt: previous?.createdAt || new Date().toISOString(),
  });
  if (existingIndex >= 0) people[existingIndex] = person;
  else people.push(person);
  savePeople(people);
  return getAllPeople().find((item) => item.key === person.key) || person;
}
