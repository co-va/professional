import assert from 'node:assert/strict';import fs from 'node:fs';
const src=fs.readFileSync(new URL('../../core/loyalty/deposit/data.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'').replace(/async function refreshFinance\(\)\{[\s\S]*?\n\}/,'async function refreshFinance(){return financeRead();}');
let token='A',handler,financeRead=async()=>{};
const f=Function('request','responsePayload','getAuthToken','financeRead','localDateKey','termsActive',src+'\nreturn {loadAllDeposits,listPersonDeposits,loadDepositPrograms,saveDepositPrograms,getDepositPrograms,getDepositInstances,fundExistingDeposit,correctDepositFunding,deleteDepositFunding,deleteDeposit,hydrateDepositInstances};')((path,options)=>handler(path,options),async x=>x,()=>token,()=>financeRead(),()=>'',()=>true);
const deposit=(balance=100)=>({depositId:'d',programId:'p',person:{key:'person'},balance,fundedAmount:balance,status:'active',discountPercent:20,history:[{operationId:'fund',kind:'deposit-funding',direction:'in',amount:balance}]});
handler=async()=>[deposit()];await f.loadAllDeposits();assert.equal(f.getDepositInstances()[0].balance,100);
handler=async()=>({});await assert.rejects(f.listPersonDeposits('person'));assert.equal(f.getDepositInstances()[0].discountPercent,20);
handler=async(path,options)=>options?.method==='POST'?deposit(150):[deposit(150)];
financeRead=async()=>{throw new Error('injected read outage')};
const saved=await f.fundExistingDeposit({depositId:'d',walletId:'w',amount:50,occurredAt:new Date()});
assert.equal(saved.financeRefreshPending,true);assert.equal(f.getDepositInstances()[0].balance,150);
financeRead=async()=>{};
for(const load of [()=>f.loadAllDeposits(),()=>f.listPersonDeposits('person')]){
  f.hydrateDepositInstances([deposit()]);let release,reads=0,posts=0;
  handler=async(path,options)=>{if(options?.method==='POST'){posts++;return deposit(150);}if(++reads===1)return new Promise(r=>release=r);return [deposit(150)];};
  const old=load();await Promise.resolve();await f.fundExistingDeposit({depositId:'d',walletId:'w',amount:50,occurredAt:new Date()});release([deposit()]);assert.equal((await old)[0].balance,150);assert.equal(f.getDepositInstances()[0].balance,150);assert.equal(posts,1);assert.equal(reads,2);
}
handler=async()=>({...deposit(),history:[]});await assert.rejects(f.correctDepositFunding({depositId:'d',operationId:'fund',walletId:'w',amount:50,occurredAt:new Date()}));
handler=async()=>deposit();await assert.rejects(f.deleteDepositFunding({depositId:'d',operationId:'fund'}));
handler=async()=>({deleted:true,depositId:'other'});await assert.rejects(f.deleteDeposit('d'));assert.equal(f.getDepositInstances().length,1);
handler=async()=>({depositPrograms:[{id:'p'}]});await f.loadDepositPrograms();
handler=async(path,options)=>{if(options?.method==='DELETE')return {deleted:true,programId:'p'};throw new Error('injected read outage');};financeRead=async()=>{throw new Error('injected read outage');};
assert.deepEqual(await f.saveDepositPrograms([]),[]);assert.deepEqual(f.getDepositInstances(),[]);assert.deepEqual(f.getDepositPrograms(),[]);
console.log('PASS: confirmed deposit funding survives secondary outage; old list reads cannot roll back; exact program/funding/delete receipts');
