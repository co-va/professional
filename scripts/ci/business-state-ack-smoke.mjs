import assert from 'node:assert/strict';import fs from 'node:fs';
const strip=s=>s.replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];\s*/gm,'').replace(/^export /gm,'');
const read=p=>strip(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
{let remote={},ready=false,state={people:[{key:'p'}],records:[{id:'r'}],notes:[{id:'n'}],events:[{id:'e'}]};const load=Function('apiRequest','payload','setBusinessServerReady','isBusinessServerReady','getBusinessMutationRevision','awaitBusinessPersistenceIdle','hydratePeopleFromServer','hydrateUEIFromServer','hydrateRecordStateFromServer','hydrateEventsFromServer','hydrateNotesFromServer',read('core/runtime/business-state.js')+'\nreturn loadBusinessState;')(async()=>remote,async x=>x,r=>{ready=r},()=>ready,()=>0,async()=>{},x=>{state.people=x},x=>{state.uei=x},x=>{state.records=x.records},x=>{state.events=x},x=>{state.notes=x});await assert.rejects(load({refresh:true}),/не подтвердил/);assert.equal(ready,false);assert.deepEqual(state.people,[{key:'p'}]);assert.deepEqual(state.records,[{id:'r'}]);assert.deepEqual(state.notes,[{id:'n'}]);assert.deepEqual(state.events,[{id:'e'}]);remote={people:[],records:[],recordEvents:[],events:[],notes:[],uei:{entities:{},relations:{},revoked:[]}};await load({refresh:true});assert.equal(ready,true);assert.deepEqual(state.people,[]);assert.deepEqual(state.records,[]);remote={};await assert.rejects(load({refresh:true}),/не подтвердил/);assert.equal(ready,true,'A failed refresh does not mark a known session uninitialized');assert.deepEqual(state.records,[]);}
{let calls=0,token='token';const d=Function('apiRequest','getAuthToken','AbortController','setTimeout','clearTimeout',read('core/business-persistence.js')+'\nreturn {setBusinessServerReady,queueRecordUpsert,flushBusinessPersistence};')(async()=>{calls++;return {ok:true,json:async()=>({id:'r'})};},()=>token,class{signal={};abort(){}},()=>1,()=>{});assert.equal((await d.queueRecordUpsert({id:'r'})).ok,false);await assert.rejects(d.flushBusinessPersistence(),/не сохранено/);assert.equal(calls,0);assert.equal((await d.queueRecordUpsert({id:'r'},0,{scoped:true})).ok,false);await d.flushBusinessPersistence();token='';assert.equal(await d.queueRecordUpsert({id:'r'}),undefined);await d.flushBusinessPersistence();token='token';d.setBusinessServerReady(true);await d.queueRecordUpsert({id:'r'});await d.flushBusinessPersistence();assert.equal(calls,1);}
console.log('PASS Business read failure preserves confirmed state; unavailable writes are not reported as saved.');

{
  const snapshot=name=>({people:[{key:'p',name}],records:[],recordEvents:[],events:[],notes:[],uei:{entities:{},relations:{},revoked:[]}});
  let gets=[],puts=[],hydrated=[],cache=null,initial=true;
  const response=value=>({ok:true,status:200,json:async()=>value});
  const api=async(path,options)=>{
    if(path==='/business-state/journal'){
      if(initial){initial=false;return response(snapshot('Old'));}
      return new Promise(resolve=>gets.push(resolve));
    }
    return new Promise(resolve=>puts.push({resolve,person:JSON.parse(options.body).person}));
  };
  const joined=read('core/business-persistence.js')+'\n'+read('core/runtime/business-state.js')+'\nreturn {loadBusinessState,queuePersonUpsert,beginBusinessMutation,isBusinessServerReady};';
  const d=Function('apiRequest','getAuthToken','payload','hydratePeopleFromServer','hydrateUEIFromServer','hydrateRecordStateFromServer','hydrateEventsFromServer','hydrateNotesFromServer',joined)(api,()=> 'token',async r=>r.json(),people=>{cache=people[0].name;hydrated.push(cache);},()=>{},()=>{},()=>{},()=>{});
  const until=async condition=>{for(let n=0;n<200&&!condition();n++)await Promise.resolve();assert.ok(condition());};
  await d.loadBusinessState();assert.deepEqual(hydrated,['Old']);
  const first=d.queuePersonUpsert({key:'p',name:'New'});
  const refresh=d.loadBusinessState({refresh:true});await Promise.resolve();assert.equal(gets.length,0);
  puts[0].resolve(response(puts[0].person));await first;await until(()=>gets.length===1);
  const second=d.queuePersonUpsert({key:'p',name:'Newest'});puts[1].resolve(response(puts[1].person));await second;
  gets[0](response(snapshot('New')));await until(()=>gets.length===2);gets[1](response(snapshot('Newest')));await refresh;
  assert.deepEqual(hydrated,['Old','Newest']);assert.equal(cache,'Newest');assert.equal(d.isBusinessServerReady(),true);
  const direct1=d.beginBusinessMutation(),directRefresh=d.loadBusinessState({refresh:true});await Promise.resolve();assert.equal(gets.length,2);
  direct1();await until(()=>gets.length===3);
  const direct2=d.beginBusinessMutation();direct2();gets[2](response(snapshot('Direct1')));await until(()=>gets.length===4);gets[3](response(snapshot('Direct2')));await directRefresh;
  assert.deepEqual(hydrated,['Old','Newest','Direct2']);assert.equal(cache,'Direct2');
  const malformed=d.loadBusinessState({refresh:true});await until(()=>gets.length===5);gets[4](response({}));await assert.rejects(malformed,/не подтвердил/);assert.equal(d.isBusinessServerReady(),true);assert.equal(cache,'Direct2');
  console.log('PASS confirmed queued/direct writes cannot be erased by stale business reads');
}

{
  const serviceSource=read('core/record/service.js');const region=serviceSource.slice(serviceSource.indexOf('let recordsReadSequence'),serviceSource.indexOf('function notify'));
  let revision=0,epoch=0,token='token',requests=[],applied=[],current=[];
  const funcs=Function('getAuthToken','getBusinessSessionEpoch','getBusinessMutationRevision','awaitBusinessPersistenceIdle','apiRequest','responseJson','getRecords','hydrateRecordStateFromServer','notify',region+'\nreturn {refreshRecordsFromServer};')(()=>token,()=>epoch,()=>revision,async()=>{},async()=>new Promise(resolve=>requests.push(resolve)),async x=>x,()=>current,payload=>{current=payload.records;applied.push(payload.records.map(row=>row.date));},()=>{});
  const until=async condition=>{for(let n=0;n<100&&!condition();n++)await Promise.resolve();assert.ok(condition());};
  const first=funcs.refreshRecordsFromServer();await until(()=>requests.length===1);revision++;
  requests[0]({records:[{id:'r',date:'2026-12-22'}],recordEvents:[]});await until(()=>requests.length===2);
  requests[1]({records:[{id:'r',date:'2026-12-23'}],recordEvents:[]});await first;assert.deepEqual(applied,[['2026-12-23']]);
  const malformed=funcs.refreshRecordsFromServer();await until(()=>requests.length===3);requests[2]({});await assert.rejects(malformed,/не подтвердил/);assert.equal(current[0].date,'2026-12-23');
  const stale=funcs.refreshRecordsFromServer();await until(()=>requests.length===4);epoch++;requests[3]({records:[],recordEvents:[]});await assert.rejects(stale,/Сеанс изменился/);assert.equal(current[0].date,'2026-12-23');
  console.log('PASS actual record refresh rejects malformed and stale snapshots');
}
