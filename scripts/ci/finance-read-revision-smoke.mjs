import assert from 'node:assert/strict';import fs from 'node:fs';
const strip=s=>s.replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];\s*/gm,'').replace(/^import ['"][^'"]+['"];\s*/gm,'').replace(/^export /gm,'');
const read=p=>strip(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const calc=read('core/finance/data.js')+'\n'+read('core/finance/service.js')+'\nreturn {replaceFinanceState,readFinanceState,refreshFinanceState,recordPaymentIncome,recordSpecialFinanceOperation};';
const source={type:'record',id:'r'},settlement={items:[{name:'Service',cost:7000}],planTotal:7000},prior={operationId:'prior'},payment={operationId:'new-payment',kind:'payment',status:'completed',source,data:{serviceAmount:7000,total:7000,tips:0}},manual={operationId:'manual',kind:'manual'},existing={articles:[],settlements:[],operations:[prior],ledger:[]},pay={financePatch:{settlement:{source,settlement},operation:payment},payment:{state:'paid',due:0}},req={source,settlement,allocations:[{walletId:'w',amount:7000}],serviceAmount:7000,occurredAt:new Date()};
for(const mode of ['readVsPayment','fullWriteVsPayment','paymentVsFullWrite','paymentVsFullWriteRefreshFails']){
 let finish,requests=[];
 const api=async(path,options)=>{requests.push([path,options?.method||'GET']);if(requests.length===1)return new Promise(r=>finish=r);if(path.endsWith('/payment'))return pay;if(path.endsWith('/special'))return {...existing,operations:[prior,manual]};if(mode.endsWith('Fails'))throw Error('Finance 503');return {...existing,settlements:[{source,settlement}],operations:mode==='readVsPayment'?[prior,payment]:[prior,manual,payment]};};
 const f=Function('apiRequest','getAuthToken','responseJson','flushBusinessPersistence','financialNumber','supportsFinancePrepayment','console',calc)(api,()=> 'token',async x=>x,async()=>{},x=>Number(x)||0,()=>true,{warn(){}});
 f.replaceFinanceState(existing);
 const first=mode==='readVsPayment'?f.refreshFinanceState():mode.startsWith('fullWrite')?f.recordSpecialFinanceOperation({occurredAt:new Date()}):f.recordPaymentIncome(req);
 if(mode==='readVsPayment'||mode.startsWith('fullWrite'))await f.recordPaymentIncome(req);else await f.recordSpecialFinanceOperation({occurredAt:new Date()});
 finish(mode==='readVsPayment'?existing:mode.startsWith('fullWrite')?{...existing,operations:[prior,manual]}:pay);
 const result=await first;const ids=f.readFinanceState().operations.map(x=>x.operationId);
 assert.deepEqual(ids,mode==='readVsPayment'?['prior','new-payment']:['prior','manual','new-payment']);
 assert.equal(requests.filter(row=>row[1]==='POST').length,mode==='readVsPayment'?1:2);
 assert.equal(requests.filter(row=>row[1]==='GET').length,mode==='readVsPayment'?2:1);
 if(mode.startsWith('paymentVs'))assert.equal(result.id,'new-payment');
 if(mode.endsWith('Fails'))assert.equal(result.financeRefreshPending,true);
}
{let token='old',finish,requests=[];const f=Function('apiRequest','getAuthToken','responseJson','flushBusinessPersistence','financialNumber','supportsFinancePrepayment','console',calc)(async(path,options)=>{requests.push([token,path,JSON.parse(options.body)]);return existing},()=>token,async x=>x,()=>new Promise(r=>finish=r),x=>Number(x)||0,()=>true,{warn(){}});const first=f.recordSpecialFinanceOperation({financeEntityId:'old-entity',occurredAt:new Date(),kind:'investment'});await Promise.resolve();token='new';finish();await assert.rejects(first,/Сеанс изменился/);assert.equal(requests.length,0);}
{let state={operations:[prior]},requests=0;const api=Function('refreshFinanceState','readFinanceState',read('core/runtime/auxiliary-state.js')+'\nreturn {loadFinanceState};')(async()=>{requests++;return state},()=>JSON.parse(JSON.stringify(state)));const first=await api.loadFinanceState();assert.deepEqual(first.operations,[prior]);state={operations:[prior,payment]};const next=await api.loadFinanceState();assert.deepEqual(next.operations,[prior,payment]);assert.equal(requests,1);}
console.log('PASS Finance read revision, confirmed write ordering, and session guards preserve exact operations.');
