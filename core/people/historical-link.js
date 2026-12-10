import { apiRequest, getAuthToken } from '../auth.js';
import { flushBusinessPersistence, isBusinessServerReady } from '../business-persistence.js';
import { loadHistoryFacts } from '../history/service.js';
import { hydrateUEIFromServer, planHistoricalPersonLink } from '../uei.js';

const text = value => String(value ?? '').trim();
const list = value => Array.isArray(value) ? value : [];
const sourceOf = record => text(record?.person?.key);

function isArchivedContact(fact, sourceKey) {
  const snapshot = fact?.before ?? fact?.data?.deleted;
  const person = snapshot?.data;
  return fact?.entityType === 'person' && text(fact.entityId) === sourceKey &&
    text(fact.personKey) === sourceKey && fact.eventType === 'delete' && fact.status === 'deleted' &&
    text(snapshot?.key) === sourceKey && text(person?.key) === sourceKey;
}

export function isArchivedQuickContact(fact, sourceKey) {
  const snapshot = fact?.before ?? fact?.data?.deleted;
  return isArchivedContact(fact,sourceKey) &&
    ['phones', 'accounts', 'emails', 'telegrams'].every(key => !list(snapshot?.data?.[key]).some(Boolean));
}

function comparableName(person) {
  return [text(person?.name),text(person?.surname)].filter(Boolean).join(' ')
    .toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ');
}

function phonesOf(person) {
  return [...new Set([...list(person?.phones),person?.phone].map(value => {
    const digits=text(value).replace(/\D/g,'');
    if(digits.length===11 && /^[78]/.test(digits)) return '7'+digits.slice(1);
    return digits.length>=10 ? digits : '';
  }).filter(Boolean))];
}

function hasOtherIdentity(person) {
  return ['accounts','emails','telegrams'].some(key => list(person?.[key]).some(Boolean));
}

function historicalCandidate(state, rows, fact, target) {
  const sourceKey=sourceOf(rows[0]);
  const linkCode=state?.uei?.relations?.[`person:${sourceKey}`] || '';
  const people=list(state?.people);
  const live=people.find(row => text(row?.key)===sourceKey);
  const archived=(fact?.before ?? fact?.data?.deleted)?.data;
  if (!target) return !live && !linkCode && isArchivedQuickContact(fact,sourceKey)
    ? { contact:archived, origin:'' } : null;
  if (!sourceKey || sourceKey===target.key || linkCode===target.uei) return null;
  const profile=people.find(row=>text(row?.key)===text(target.key));
  if (!profile) return null;
  const archivedPerson=isArchivedContact(fact,sourceKey) ? archived : null;
  const contact=live || archivedPerson || rows[0]?.person;
  if (!contact || hasOtherIdentity(contact)) return null;
  const targetName=comparableName(profile);
  const names=[comparableName(contact),...rows.map(row=>comparableName(row.person))].filter(Boolean);
  const sourcePhones = [...new Set([...phonesOf(contact),...rows.flatMap(row=>phonesOf(row.person))])];
  const targetPhones = phonesOf(profile);
  const matchingPhone = sourcePhones.length>0 && sourcePhones.every(phone=>targetPhones.includes(phone));
  if (sourcePhones.length && !matchingPhone) return null;
  if (!matchingPhone && (!targetName || !names.length || !names.every(name=>name===targetName))) return null;
  if (linkCode) {
    // Only a previously recovered archive alias may be moved here: no live
    // contact, registered profile or other identity group is ever merged.
    const current=state.uei.entities?.[linkCode];
    const member=`person:${sourceKey}`;
    if (live || current?.owner?.id===sourceKey || !list(current?.members).includes(member) ||
      !list(current.history).some(x=>x.key===member && x.historicalLink)) return null;
  }
  return { contact, origin:linkCode };
}

export function prepareHistoricalLink(state, proof, target) {
  const sourceKey = text(proof?.sourceKey);
  const targetKey = text(target?.key);
  const targetCode = text(target?.uei);
  const member = `person:${sourceKey}`;
  if (!sourceKey || !targetKey || !targetCode || sourceKey === targetKey) {
    throw Error('Исходная карточка не найдена в истории.');
  }
  const visit = list(state?.records).find(row => text(row?.id) === proof.recordId && sourceOf(row) === sourceKey);
  if (!visit) {
    throw Error('Запись изменилась. Откройте её заново.');
  }
  const people = list(state?.people);
  const store = state?.uei;
  const entity = store?.entities?.[targetCode];
  const targetMember = `person:${targetKey}`;
  if (!people.some(person => text(person?.key) === targetKey) ||
      store?.relations?.[targetMember] !== targetCode || entity?.owner?.type !== 'person' ||
      text(entity.owner.id) !== targetKey || !list(entity.members).includes(targetMember)) {
    throw Error('Карточка клиента изменилась. Выберите её заново.');
  }
  const currentCode = store.relations[member] || '';
  if (currentCode === targetCode && list(entity.members).includes(member)) {
    return planHistoricalPersonLink(store,{sourceKey,targetCode});
  }
  const allVisits=list(state.records).filter(row=>sourceOf(row)===sourceKey);
  const candidate=historicalCandidate(state,[visit,...allVisits.filter(row=>row!==visit)],proof.event,{key:targetKey,uei:targetCode});
  // Backward compatible with previously recoverable contactless cards, but
  // never clear an incompatible existing membership to make a plan succeed.
  if (!candidate && (!isArchivedQuickContact(proof.event,sourceKey) || currentCode ||
      people.some(row=>text(row?.key)===sourceKey) || comparableName(visit.person))) {
    throw Error(currentCode ? 'История уже имеет другую связь. Ничего не изменено.' : 'Исходная карточка не найдена или не совпадает. Ничего не изменено.');
  }
  if (currentCode !== (candidate?.origin || '') || list(entity.members).includes(member)) {
    throw Error('История уже имеет другую связь. Ничего не изменено.');
  }
  return planHistoricalPersonLink(store, { sourceKey, targetCode, sourceDate: text(visit.date), moveFrom:currentCode });
}

export async function inspectHistoricalLink(record, { keepVisit = false } = {}) {
  const sourceKey = sourceOf(record);
  const recordId = text(record?.id);
  if (!sourceKey || !recordId) return null;
  const events = await loadHistoryFacts({entityType: 'person', entityId: sourceKey, personKeys: [sourceKey], limit: 1});
  const event = events[0];
  return keepVisit || isArchivedQuickContact(event, sourceKey) ? { sourceKey, recordId, event } : null;
}

let saving = false;
export async function saveHistoricalLink(record, target) {
  if (saving || !isBusinessServerReady()) throw Error('Подождите и попробуйте ещё раз.');
  saving = true;
  try {
    const session = getAuthToken();
    if (!session) throw Error('Сессия завершилась. Откройте журнал заново.');
    await flushBusinessPersistence();
    const [proof, response] = await Promise.all([
      inspectHistoricalLink(record,{keepVisit:true}),
      apiRequest('/business-state'),
    ]);
    if (!response.ok) throw Error('Не удалось проверить актуальные карточки.');
    const state = await response.json();
    if (getAuthToken() !== session) throw Error('Сессия изменилась. Откройте журнал заново.');
    const plan = prepareHistoricalLink(state, proof, target);
    let persisted = state.uei;
    if (plan.changed) {
      // Only the existing identity registry is written. No Person, Record,
      // settlement, receipt, refund, customer account or stock facts are changed.
      const saved = await apiRequest('/business-state/uei', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uei: plan.store }),
      });
      if (!saved.ok) throw Error('Не удалось сохранить связь. Визиты и платежи не менялись.');
      persisted = await saved.json();
    }
    const identity = persisted?.entities?.[target.uei];
    if (getAuthToken() !== session || persisted?.relations?.[`person:${proof.sourceKey}`] !== target.uei ||
        !list(identity?.members).includes(`person:${proof.sourceKey}`)) {
      throw Error('Сохранение не подтверждено. Откройте журнал заново перед повтором.');
    }
    hydrateUEIFromServer(persisted);
  } finally {
    saving = false;
  }
}

const slotOrder = record => `${text(record?.date)}T${text(record?.from)}`;

export function indexHistoricalLinkOptions(state, facts, target) {
  const people = new Set(list(state?.people).map(person => text(person?.key)));
  const visits = new Map();
  for (const visit of list(state?.records)) {
    const key = sourceOf(visit);
    if (!key || !text(visit?.id)) continue;
    if (!target && (people.has(key) || state?.uei?.relations?.[`person:${key}`])) continue;
    if (target && (key===target.key || state?.uei?.relations?.[`person:${key}`]===target.uei)) continue;
    if (!visits.has(key)) visits.set(key, []);
    visits.get(key).push(visit);
  }
  const sources = [...visits].map(([key]) => key);
  const latest = new Map();
  const compare = (a,b) => text(a?.occurredAt).localeCompare(text(b?.occurredAt)) ||
    text(a?.recordedAt).localeCompare(text(b?.recordedAt));
  for (const fact of list(facts)) {
    const key = text(fact?.entityId);
    if (fact?.entityType !== 'person' || !visits.has(key) || (latest.has(key) && compare(latest.get(key),fact) >= 0)) continue;
    latest.set(key, fact);
  }
  const options = [];
  for (const [sourceKey, rows] of visits) {
    const fact = latest.get(sourceKey);
    const candidate=historicalCandidate(state,rows,fact,target);
    if (!candidate) continue;
    const archived=candidate.contact;
    const name = [text(archived.name),text(archived.surname)].filter(Boolean).join(' ');
    const recent = [...rows].sort((a,b) => slotOrder(b).localeCompare(slotOrder(a))
      || text(a.id).localeCompare(text(b.id))).slice(0, 3);
    const visit = recent[0];
    const code = [candidate.origin, archived.uei, ...recent.map(row => row?.person?.uei)]
      .map(text).find(value => /^[0-9A-Za-zА-Яа-яЁё]{4}$/.test(value) && value !== '0000') || '';
    const phone = recent.map(row => text(row?.person?.phone).replace(/\D/g,'')).find(value => value.length >= 10);
    options.push({sourceKey, visit, recent, code, origin:candidate.origin, phoneTail: phone ? phone.slice(-4) : '', name: name || 'Карточка без имени'});
  }
  options.sort((a,b) => a.name.localeCompare(b.name,'ru') || slotOrder(b.visit).localeCompare(slotOrder(a.visit)));
  return { sources, options };
}

export async function listHistoricalLinkOptions(target) {
  const session = getAuthToken();
  if (!session) return [];
  const response = await apiRequest('/business-state');
  if (!response.ok) throw Error('Не удалось загрузить старые карточки.');
  const state = await response.json();
  const known=new Set(list(state.people).map(row=>text(row?.key)));
  const { sources } = indexHistoricalLinkOptions(state, [],target);
  const archiveSources = sources.filter(key=>!known.has(key));
  const facts = [];
  for (let offset=0;offset<archiveSources.length;offset+=32) {
    if (getAuthToken() !== session) return [];
    facts.push(...await loadHistoryFacts({entityType:'person',personKeys:archiveSources.slice(offset,offset+32),limit:2000}));
  }
  return getAuthToken() === session ? indexHistoricalLinkOptions(state,facts,target).options : [];
}
