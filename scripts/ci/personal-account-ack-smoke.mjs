import assert from 'node:assert/strict';import fs from 'node:fs';
const src=fs.readFileSync(new URL('../../core/loyalty/personal-account/data.js',import.meta.url),'utf8').replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];\s*/gm,'').replace(/^export /gm,'');
let response={},token='token',deferred=null,handler=null;
const f=Function('request','responsePayload','getAuthToken','hasOpenVisitDebt','reconcileVisitDebts','orphanVisitDebtCandidates','getRecordRow',src+'\nreturn {loadPersonalAccounts,getPersonalAccounts,fundPersonalAccount,loadPersonalAccount,payFromPersonalAccount,finalizePersonalAccountDebt};')(async(path,options)=>handler?handler(path,options):(deferred||response),async x=>x,()=>token,()=>false,x=>x,()=>[],()=>null);
const good={personKey:'p',memberKeys:['alias'],balance:100,debtTotal:0,movements:[],debts:[]};
response=[good];await f.loadPersonalAccounts();response={};
await assert.rejects(f.fundPersonalAccount('p',{amount:50,walletId:'w',occurredAt:new Date()}));
await assert.rejects(f.loadPersonalAccounts());
assert.equal(f.getPersonalAccounts()[0].balance,100);
response={...good,personKey:'other',memberKeys:[]};await assert.rejects(f.loadPersonalAccount('alias'));
response=good;assert.equal((await f.loadPersonalAccount('alias')).personKey,'p');
response={account:good,payment:{}};await assert.rejects(f.payFromPersonalAccount('alias',{occurredAt:new Date()}));
response={account:good,payment:{state:'partial',due:100}};
assert.equal((await f.payFromPersonalAccount('alias',{occurredAt:new Date()})).payment.due,100);
response={account:good,debt:{state:'closed',outstandingAmount:0}};
assert.equal((await f.finalizePersonalAccountDebt('alias',{source:{type:'record',id:'r'}})).debt.state,'closed');
let release;deferred=new Promise(resolve=>{release=resolve;});const stale=f.fundPersonalAccount('alias',{amount:50,walletId:'w',occurredAt:new Date()});token='other';release({...good,balance:150});await assert.rejects(stale,/Сеанс изменился/);assert.equal(f.getPersonalAccounts()[0].balance,100);
deferred=null;token='token';
for(const [load,list] of [[()=>f.loadPersonalAccounts(),true],[()=>f.loadPersonalAccount('alias'),false]]){
  response=list?[good]:good;await load();
  let resolveOld,reads=0,posts=0;handler=async(path,options)=>{
    if(options?.method==='POST'){posts++;return {...good,balance:150};}
    if(++reads===1)return new Promise(resolve=>resolveOld=resolve);
    return list?[{...good,balance:150}]:{...good,balance:150};
  };
  const old=load();await Promise.resolve();
  await f.fundPersonalAccount('alias',{amount:50,walletId:'w',occurredAt:new Date()});
  resolveOld(list?[good]:good);const result=await old;
  assert.equal((list?result[0]:result).balance,150);assert.equal(f.getPersonalAccounts()[0].balance,150);
  assert.equal(reads,2);assert.equal(posts,1);handler=null;
}
console.log('PASS: Personal account rejects malformed, mismatched and stale acknowledgements; valid linked account/payment/debt retained');
