import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {prepareJournalCashPayment} from '../../professional/finance/cash-payment-command.js';
import {createJournalCashHandler} from '../../backend/finance/journal-cash-route.mjs';

const now=new Date('2026-12-07T10:00:00Z');
const facts=()=>({version:'revision',tenantId:'tenant',record:{id:'visit',person:{key:'client'},date:'2026-12-07',
  from:'12:00',to:'14:00',procedures:[{id:'p1',name:'Услуга 1',cost:1200},{id:'p2',name:'Услуга 2',cost:1800}]},
  wallets:[{id:'cash',name:'Наличные'},{id:'card',name:'Карта'}],payments:[],programs:[],
  timeZone:'Europe/Moscow',workplace:{name:'Кабинет'},settlement:null});
const command={requestId:'pay-request-001',allocations:[{walletId:'card',amount:2000},{walletId:'cash',amount:1200}],serviceAmount:3000,tips:200};

test('Professional prepares cash, service allocation and tips without delegating the decision',()=>{
  const plan=prepareJournalCashPayment(facts(),command,{operationId:'op',now});
  assert.equal(plan.settlement.planTotal,3000);
  assert.equal(plan.data.cashTotal,3200);
  assert.equal(plan.data.serviceAmount,3000);
  assert.equal(plan.data.tips,200);
  assert.deepEqual(plan.entries.map(e=>[e.walletId,e.economicType,e.amount]),
    [['card','SERVICE_REVENUE',2000],['cash','SERVICE_REVENUE',1000],['cash','TIPS',200]]);
  assert.deepEqual(plan.data.positionMovements.filter(x=>x.component==='position').map(x=>[x.positionId,x.amount]),
    [['p1',1200],['p2',800],['p2',1000]]);
  assert.throws(()=>prepareJournalCashPayment({...facts(),payments:[{operationId:'old'}]},command,{operationId:'op',now}),
    /PAYMENT_SCENARIO_NOT_MIGRATED/);
  assert.throws(()=>prepareJournalCashPayment(facts(),{...command,serviceAmount:2000},{operationId:'op',now}),/PAYMENT_AMOUNT_CHANGED/);
  assert.throws(()=>prepareJournalCashPayment(facts(),{...command,allocations:[{walletId:'invented',amount:3200}]},{operationId:'op',now}),/PAYMENT_WALLET_INVALID/);
  assert.throws(()=>prepareJournalCashPayment(facts(),command,{operationId:'op',now:new Date('2026-12-07T08:59:59Z')}),
    /PAYMENT_SCENARIO_NOT_MIGRATED/);
});

test('server endpoint requires bearer, checks current facts and replays only the same payment',async()=>{
  const snapshot=facts();
  let writes=0;
  const store={facts:async ({authorization})=>{
      if(authorization!=='Bearer owner')throw Object.assign(new Error('denied'),{status:403});
      return snapshot;
    },commit:async ({plan})=>{
      writes++;
      snapshot.payments.push({operationId:plan.operationId,status:'completed',data:{professionalWrite:{requestId:plan.requestId,intent:plan.intent}}});
      return {operationId:plan.operationId,replayed:false};
    }};
  const handler=createJournalCashHandler({journalCashStore:store,clock:()=>now});
  const server=createServer(async (req,res)=>{if(!await handler(req,res))res.writeHead(404).end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const url='http://127.0.0.1:'+server.address().port+'/finance/journal-cash/visit';
    assert.equal((await fetch(url)).status,401);
    const headers={authorization:'Bearer owner','content-type':'application/json'};
    assert.deepEqual(await (await fetch(url,{headers})).json(),{available:true,due:3000});
    const post=payload=>fetch(url,{method:'POST',headers,body:JSON.stringify(payload)});
    assert.equal((await post({...command,settlement:{planTotal:1}})).status,400);
    assert.equal((await (await post(command)).json()).replayed,false);
    assert.equal((await (await post(command)).json()).replayed,true);
    assert.equal((await post({...command,tips:201})).status,409);
    assert.equal(writes,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
