import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const cases = new Map();
const out = (key, value) => cases.set(key, value);
const root = new URL('../../', import.meta.url);
const fixtureURL = source => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(source);
const read = path => readFile(new URL(path, root), 'utf8');
const rewrite = (source, replacements) => Object.entries(replacements).reduce((s,[from,to])=>s.replaceAll("'" + from + "'", JSON.stringify(to)),source);
const stub = {people:[]};
globalThis.historicalContactFixture = stub;
const auth = fixtureURL('export const getAuthToken=()=>globalThis.historicalContactFixture.token;export const apiRequest=(...args)=>globalThis.historicalContactFixture.request(...args);');
const persistence = fixtureURL('export const queueUEIStore=(...args)=>globalThis.historicalContactFixture.legacyPush(...args);export const isBusinessServerReady=()=>true;export const flushBusinessPersistence=async()=>{};export const getBusinessSessionEpoch=()=>0;export const getBusinessMutationRevision=()=>0;export const beginBusinessMutation=()=>Object.assign(()=>{},{isCurrent:()=>true});');
const queries = fixtureURL('export const loadHistoryFacts=(...args)=>globalThis.historicalContactFixture.history(...args);');
const format = fixtureURL(await read('core/uei-format.js'));
const registryURL = fixtureURL(rewrite(await read('core/uei.js'), {'./uei-format.js':format,'./business-persistence.js':persistence,'./auth.js':auth}));
const registry = await import(registryURL);
const repair = await import(fixtureURL(rewrite(await read('core/people/historical-link.js'), {
  '../auth.js':auth,'../business-persistence.js':persistence,'../history/service.js':queries,'../uei.js':registryURL,
})));
const contactSource = (await read('core/people/data.js')).replace(/^import .*;\n/gm,'');
const isolatedContactData = contactSource.slice(
  contactSource.indexOf('// Narrow read for display'), contactSource.indexOf('export function findIdentityOwnerByAccountId'),
);
const peopleURL = fixtureURL('import { getMembers, getUEI, historicalPersonLink } from ' + JSON.stringify(registryURL) + ';' +
  'const peopleState=globalThis.historicalContactFixture.people;const normalizePerson=x=>x;const clone=structuredClone;' + isolatedContactData);
const people = await import(peopleURL);
const emptyRecords = fixtureURL('export const getPersonRecords=()=>[];');
const record = fixtureURL('export const recordListStatusClass=()=>"";');
const finance = fixtureURL('export const getRecordPaymentState=()=>({});');
const financeProject = fixtureURL('export const recordFinanceFromHistoryFacts=(facts,id)=>({paymentIds:facts.filter(f=>f.entityType==="finance-operation"&&f.recordId===id).map(f=>f.entityId)});export const financeHistoryOperation=f=>({...f.data.current,id:f.entityId});');
const history = await import(fixtureURL(rewrite(await read('core/people/history.js'), {
  '../history/service.js':queries,'./data.js':peopleURL,'../record/index.js':record,
  './metadata.js':emptyRecords,'../finance/index.js':finance,'../finance/read.js':financeProject,
})));

const readUI = fixtureURL('export const shortDate=x=>x;');
const recordsForList = fixtureURL('export const getRecordRows=()=>globalThis.historicalContactFixture.records;export const getRecordEventRows=()=>[];');
const recordForList = fixtureURL('export const readRecord=x=>x;');
const lifecycleForList = fixtureURL('export const projectRecordLifecycle=x=>({...x,attendance:"arrived",status:"active"});');
const movementsForList = fixtureURL('export const getActiveDDSMovements=()=>globalThis.historicalContactFixture.movements;');
const financeForList = fixtureURL('export const getSettlementTotalsForRecords=()=>({});export const getRecordPaymentState=()=>({remaining:0});export const calculateSettlementTotals=(_,movements)=>({factTotal:movements.reduce((sum,row)=>sum+row.amount,0)});');
const listIndex = await import(fixtureURL(rewrite(await read('core/people/metadata.js'), {
  '../../ui/ui.js':readUI,'../finance/index.js':financeForList,'../finance/read.js':movementsForList,
  '../record/index.js':recordForList,'./data.js':peopleURL,'../record/data.js':recordsForList,'../record/state.js':lifecycleForList,
})));
const old = 'temporary-A'; const old2 = 'temporary-B'; const client = 'principal-A'; const client2 = 'principal-B';
const target = {key:client,uei:'1107'};
const target2 = {key:client2,uei:'1108'};
const visit = (id,key) => ({id,person:{key},date:'2026-10-15',from:'12:00',to:'13:00'});
const missing = visit('missing-a',old); const missingSecond = visit('missing-b',old2);
const ueiEntry = (uei,id) => ({uei,owner:{type:'person',id},members:['person:'+id],history:[]});
const makeState = () => ({
  people:[{key:client,name:'Алексей',phones:['+70000000001']},{key:client2,name:'Алексей',phones:['+70000000002']}],
  records:[missing,visit('other-a',old),missingSecond,visit('primary',client)],
  uei:{entities:{'1107':ueiEntry('1107',client),'1108':ueiEntry('1108',client2)},relations:{['person:'+client]:'1107',['person:'+client2]:'1108'},revoked:[]},
});
let stored = makeState(); const calls = [];
stub.people.push(...stored.people);
stub.token = 'synthetic';
stub.legacyPush = () => { throw Error('Recovery must not use the optimistic/background write path'); };
const archived = key => ({entityType:'person',entityId:key,personKey:key,eventType:'delete',status:'deleted',
  data:{deleted:{key,data:{key,phones:[],emails:[],telegrams:[],accounts:[]}}},
});
const facts = [
  ...stored.records.map(row=>({entityType:'record',entityId:row.id,personKey:row.person.key,data:{current:row}})),
  {entityType:'finance-operation',entityId:'payment-a',recordId:missing.id,personKey:old},
  {entityType:'finance-operation',entityId:'deposit-a',personKey:old,data:{current:{kind:'deposit-funding',status:'active',total:500,data:{}}}},
  {entityType:'finance-operation',entityId:'payment-b',recordId:missingSecond.id,personKey:old2},
];
stub.history = query => query.entityType === 'person' ? [archived(query.entityId)] :
  facts.filter(fact => query.personKeys.includes(fact.personKey));
stub.request = async (path,options={}) => {
  calls.push([path,options.method || 'GET']);
  if(path==='/business-state') return {ok:true,json:async()=>structuredClone(stored)};
  assert.equal(path,'/business-state/uei');assert.equal(options.method,'PUT');
  const command=JSON.parse(options.body);assert.deepEqual(command.expectedUEI,stored.uei,'Historical link must compare the exact current registry');
  stored.uei = command.uei;
  return {ok:true,json:async()=>structuredClone(stored.uei)};
};
registry.hydrateUEIFromServer(stored.uei);
const before = structuredClone(stored);
assert.deepEqual((await history.getPersonHistory(client)).map(row=>row.id),['record:primary']);
assert.ok(await repair.inspectHistoricalLink(missing));assert.equal(calls.length,0);
out('Before explicit confirmation, history is unchanged and inspection is read only',true);

await repair.saveHistoricalLink(missing,target);
await repair.saveHistoricalLink(missingSecond,target2);
assert.deepEqual(stored.records,before.records);
assert.deepEqual(stored.people,before.people);
assert.deepEqual(people.getIdentityMemberKeys(client),[client,old]);
assert.deepEqual(people.getIdentityMemberKeys(old2),[client2,old2]);
assert.deepEqual(people.getIdentityOwner(old),before.people[0] && {...before.people[0],uei:'1107'});
assert.equal(people.readPersonIdentity(old).phone,'+70000000001');
assert.deepEqual(registry.historicalPersonLink('1107',old),{date:'2026-10-15'});
const historyA=await history.getPersonHistory(client);
const historyB=await history.getPersonHistory(client2);
assert.deepEqual(historyA.map(x=>x.id).sort(),['finance:deposit-a','record:missing-a','record:other-a','record:primary']);
assert.deepEqual(historyA.find(x=>x.recordId===missing.id).paymentIds,['payment-a']);
assert.deepEqual(historyB.map(x=>x.id),['record:missing-b']);
assert.deepEqual(historyB[0].paymentIds,['payment-b']);
assert.equal(calls.filter(([_,method])=>method==='PUT').length,2);
out('Both old links recover distinct exact visit and payment histories; no Person, Record or Finance writes',true);

await repair.saveHistoricalLink(missing,target);
assert.equal(calls.filter(([_,method])=>method==='PUT').length,2);
await assert.rejects(repair.saveHistoricalLink(missing,target2),/другую связь/);
await assert.rejects(repair.saveHistoricalLink({...missing,id:'another-visit'},target),/изменилась/);
await assert.rejects(repair.saveHistoricalLink(missing,{...target,uei:'9999'}),/Карточка клиента изменилась/);
assert.equal(calls.filter(([_,method])=>method==='PUT').length,2);
out('Repeat is idempotent and changed visit, changed target and conflicting links are rejected',true);

stub.history = query => query.entityType === 'person' ? [archived('unknown-source')] : [];
const noEvidenceVisit=visit('without-proof','unknown-person-key');
stored.records.push(noEvidenceVisit);
await assert.rejects(repair.saveHistoricalLink(noEvidenceVisit,target),/не найдена/);
stored.records.pop();
assert.equal(calls.filter(([_,method])=>method==='PUT').length,2);
out('Missing archived proof prevents every write',true);
for(const [name] of cases) console.log('PASS:',name);

const unlinked = makeState();
unlinked.uei.relations['person:'+old2] = '1108';
unlinked.uei.entities['1108'].members.push('person:'+old2);
const index = repair.indexHistoricalLinkOptions(unlinked,[archived(old),archived(old2),archived(client)]);
assert.deepEqual(index.sources,[old]);
assert.deepEqual(index.options.map(x=>x.sourceKey),[old]);
registry.hydrateUEIFromServer(unlinked.uei);
assert.deepEqual(people.getIdentityMemberKeys(client2),[client2,old2]);
assert.deepEqual((await (async()=>{
  stub.history = query => facts.filter(fact => query.personKeys.includes(fact.personKey));
  return history.getPersonHistory(client2);
})()).map(x=>x.id),['record:missing-b']);
console.log('PASS: existing exact registry links unite history without prompting; only missing ones are offered in Contacts');

const homonyms = makeState();
homonyms.records = [
  {...visit('a-early',old),from:'12:00',workplaceId:'site-a'},
  {...visit('a-late',old),from:'14:30',workplaceId:'site-a'},
  {...visit('b-evening',old2),from:'14:30',workplaceId:'site-b'},
];
const sameName = key => { const f=archived(key); f.data.deleted.data.name='Татьяна'; return f; };
const candidates = repair.indexHistoricalLinkOptions(homonyms,[sameName(old),sameName(old2)]).options;
assert.equal(candidates.length,2);
assert.ok(candidates.every(x=>x.name==='Татьяна'&&x.visit.from==='14:30'));
assert.deepEqual(new Set(candidates.map(x=>x.visit.workplaceId)),new Set(['site-a','site-b']));
assert.deepEqual(candidates.find(x=>x.sourceKey===old).recent.map(x=>x.id),['a-late','a-early']);

const sel = await read('ui/selectors/index.js');
const handlers = {};
const keys = [];
const sandbox = {document:{addEventListener(key,fn){ handlers[key]=fn; }},selectorEventsReady:false,
  commitSelectorValue:(_,key)=>keys.push(key)};
vm.runInNewContext(sel.slice(sel.indexOf('function ensureSelectorEvents'),sel.indexOf('function openSelector'))+
  '\nensureSelectorEvents();',sandbox);
const surface={dataset:{options:JSON.stringify(candidates.map(x=>({value:x.sourceKey,label:x.name})))},uiSourceTrigger:{hasAttribute:()=>true}};
handlers.keydown({key:'Enter',target:{closest:()=>({value:'Татьяна',closest:()=>surface})},preventDefault(){}});
assert.deepEqual(keys,[]);
console.log('PASS: archive homonyms show latest time/workplace and earlier options; Enter does not silently choose');

registry.hydrateUEIFromServer(structuredClone(stored.uei)); // Simulate reload after both saves.
stub.records = stored.records.map(r => ({...r,date:r.id==='other-a'?'2026-09-10':r.date}));
stub.movements = [
  {source:{type:'record',id:'missing-a'},amount:3000},
  {source:{type:'record',id:'other-a'},amount:5400},
  {source:{type:'record',id:'missing-b'},amount:7000},
];
const verifiedIndex = listIndex.buildPersonVisitIndex({finance:true});
assert.equal(verifiedIndex.get(client).firstVisit,'2026-09-10');
assert.equal(verifiedIndex.get(client).visitCount,3);
assert.equal(verifiedIndex.get(client).paidTotal,8400);
assert.equal(verifiedIndex.get(client2).paidTotal,7000);
assert.deepEqual((await history.getPersonHistory(client)).find(x=>x.recordId==='missing-a').paymentIds,['payment-a']);
console.log('PASS: verified old memberships use the same source keys in list and detail; visit totals, payment IDs and amounts survive reload');

const pm = id => 'person:'+id;
const entity = (uei,id,keys,history=[]) => ({uei,owner:{type:'person',id},members:keys.map(pm),history});
const crumb = {key:pm('name-only'),type:'person',id:'name-only',identifiers:[],historicalLink:{date:'2026-10-15'}};
const legacyChain = {
  // Both old links moved the old owner, but not the other linked contacts.
  entities:{
    '1031':entity('1031','first-owner',['name-only'],[crumb]),
    '1032':entity('1032','phone-only',['first-owner']),
    '1033':entity('1033','registered',['registered','phone-only']),
    '1034':entity('1034','namesake',['namesake']),
  },
  relations:{[pm('name-only')]:'1031',[pm('first-owner')]:'1032',[pm('phone-only')]:'1033',
    [pm('registered')]:'1033',[pm('namesake')]:'1034'},
  revoked:[],
};
const priorChain = structuredClone(legacyChain);
registry.hydrateUEIFromServer(legacyChain);
assert.deepEqual(legacyChain,priorChain);
assert.deepEqual(new Set(registry.getMembers('1033')),new Set(['registered','phone-only','first-owner','name-only'].map(pm)));
assert.equal(people.getIdentityMemberKeys('registered').length,4);
assert.deepEqual(registry.historicalPersonLink('1033','name-only'),{date:'2026-10-15'});
assert.equal(registry.getUEI('person','namesake'),'1034');
assert.ok(!registry.getOptions('person','namesake').some(option=>['1031','1032'].includes(option.value)));

const deliberatelySeparate = structuredClone(legacyChain);
deliberatelySeparate.entities['1031'].owner = {type:'person',id:'name-only'};
registry.hydrateUEIFromServer(deliberatelySeparate);
assert.equal(registry.getUEI('person','name-only'),'1031');
const newChain = structuredClone(legacyChain);
newChain.entities['1031'] = entity('1031','first-owner',['first-owner','name-only'],[crumb]);
newChain.entities['1032'] = entity('1032','phone-only',['phone-only']);
newChain.entities['1033'] = entity('1033','registered',['registered']);
Object.assign(newChain.relations,{[pm('first-owner')]:'1031',[pm('phone-only')]:'1032'});
const written=[];
stub.legacyPush=(x,expected)=>{assert.deepEqual(expected,written.at(-1)??newChain);written.push(structuredClone(x));return structuredClone(x);};
registry.hydrateUEIFromServer(newChain);
assert.equal(written.length,0);
registry.linkUEI({entityType:'person',entityId:'first-owner',value:'1032'});
registry.linkUEI({entityType:'person',entityId:'phone-only',value:'1033'});
assert.equal(written.length,2);
assert.deepEqual(new Set(registry.getMembers('1033')),new Set(['registered','phone-only','first-owner','name-only'].map(pm)));
assert.equal(registry.getUEI('person','namesake'),'1034');
console.log('PASS: existing exact chains read as one without writes; successive new links carry all members; detached and unrelated identities do not merge');

const separated = makeState();
separated.people=[{key:client,name:'Татьяна',phones:['+70000000001']},
  {key:client2,name:'Другая Татьяна',phones:['+70000000002']},
  {key:'live-name-only',name:'Татьяна',phones:[]}];
separated.records=[
  {id:'september',date:'2026-09-27',from:'14:00',person:{key:'old-no-audit',name:'Татьяна'}},
  {id:'unrelated',date:'2026-10-07',from:'16:00',person:{key:'myself',name:'Меня'}},
  {id:'other-name',date:'2026-09-27',from:'14:00',person:{key:'namesake-phone',name:'Татьяна',phone:'+70000000002'}},
  {id:'live-history',date:'2026-08-03',from:'10:00',person:{key:'live-name-only',name:'Татьяна'}},
];
const filtered=repair.indexHistoricalLinkOptions(separated,[],target).options;
assert.deepEqual(filtered.map(x=>x.visit.id),['september','live-history']);
const selectSept={sourceKey:'old-no-audit',recordId:'september',event:null};
const map = repair.prepareHistoricalLink(separated,selectSept,target);
assert.equal(map.store.relations['person:old-no-audit'],'1107');
assert.equal(map.store.relations['person:myself'],undefined);
assert.throws(()=>repair.prepareHistoricalLink(separated,{sourceKey:'namesake-phone',recordId:'other-name'},target),/не совпадает/);
const misfiled=structuredClone(separated);
misfiled.uei.relations['person:old-no-audit']='1108';
misfiled.uei.entities['1108'].members.push('person:old-no-audit');
assert.throws(()=>repair.prepareHistoricalLink(misfiled,selectSept,target),/другую связь/);
misfiled.uei.entities['1108'].history.push({key:'person:old-no-audit',historicalLink:{date:'2026-09-27'},identifiers:[]});
const fixed=repair.prepareHistoricalLink(misfiled,selectSept,target).store;
assert.equal(fixed.relations['person:old-no-audit'],'1107');
assert.equal(fixed.relations['person:'+client2],'1108');
assert.ok(!fixed.entities['1108'].members.includes('person:old-no-audit'));
assert.deepEqual(misfiled.records,separated.records);
console.log('PASS: confirmed paid-visit source can be selected even without a deletion snapshot; excludes unrelated contacts and conflicting phones; only a previously recovered archive alias may change its existing link');
