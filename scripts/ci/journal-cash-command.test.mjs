import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {prepareJournalCashRefund,previewJournalCashRefund} from '../../professional/finance/cash-refund-command.js';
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
    /PAYMENT_TIMING_CHANGED/);
});

test('server endpoint requires bearer, checks current facts and replays only the same payment',async()=>{
  const snapshot=facts();
  let writes=0;
  const store={facts:async ({authorization})=>{
      if(authorization!=='Bearer owner')throw Object.assign(new Error('denied'),{status:403});
      return snapshot;
    },commit:async ({plan})=>{
      writes++;
      snapshot.payments.push({operationId:plan.operationId,status:'completed',data:{professionalWrite:{requestId:plan.requestId,intent:plan.intent,due:plan.dueAfter}}});
      return {operationId:plan.operationId,replayed:false,due:plan.dueAfter};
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

test('partial cash, outstanding debt and next payment reuse the same settlement and position basis',()=>{
  const base=facts();
  const part=prepareJournalCashPayment(base,{
    requestId:'partial-pay-001',allocations:[{walletId:'cash',amount:1000}],
    serviceAmount:1000,expectedDue:3000,tips:0,finalizeDebt:true,
  },{operationId:'part',now});
  assert.equal(part.dueAfter,2000);
  assert.deepEqual(part.effects.debt,{personKey:'client',outstandingAmount:2000});
  assert.deepEqual(part.data.positionMovements.map(x=>[x.positionId,x.amount]),[['p1',1000]]);
  base.payments.push({kind:'payment',status:'completed',data:part.data,operationId:'part'});
  base.settlement=part.settlement;
  base.debt={id:'debt'};
  const rest=prepareJournalCashPayment(base,{
    requestId:'partial-pay-002',allocations:[{walletId:'card',amount:2000}],
    serviceAmount:2000,expectedDue:2000,tips:0,
  },{operationId:'rest',now});
  assert.equal(rest.dueAfter,0);
  assert.deepEqual(rest.effects.debt,{personKey:'client',outstandingAmount:0});
  assert.deepEqual(rest.data.positionMovements.map(x=>[x.positionId,x.amount]),[['p1',200],['p2',1800]]);
  assert.throws(()=>prepareJournalCashPayment(base,{
    requestId:'stale-payment-1',allocations:[{walletId:'cash',amount:1000}],
    serviceAmount:1000,expectedDue:3000,tips:0,
  },{operationId:'stale',now}),/PAYMENT_AMOUNT_CHANGED/);
});

test('Professional refunds a cash receipt against the saved position parts, never above the outstanding receipt',()=>{
  const base=facts();
  const paid=prepareJournalCashPayment(base,command,{operationId:'paid-1',now});
  base.settlement=paid.settlement;
  base.payments.push({kind:'payment',status:'completed',data:paid.data,operationId:'paid-1'});
  const refundInput={requestId:'refund-1001',originalOperationId:'paid-1',amount:1300,walletId:'cash',occurredAt:now.toISOString()};
  const refund=prepareJournalCashRefund(base,refundInput,{operationId:'refund-1'});
  assert.equal(refund.kind,'refund');
  assert.equal(refund.originalOperationId,'paid-1');
  assert.equal(refund.dueAfter,1300);
  assert.deepEqual(refund.data.positionMovements.map(x=>[x.positionId,x.amount]),[['p1',1200],['p2',100]]);
  assert.deepEqual(refund.entries.map(x=>[x.direction,x.economicType,x.amount]),[['OUT','SERVICE_REFUND',1300]]);
  base.payments.push({kind:'refund',status:'completed',data:refund.data,operationId:'refund-1',originalOperationId:'paid-1'});
  assert.equal(previewJournalCashRefund(base,'paid-1').remaining,1900);
  assert.throws(()=>prepareJournalCashRefund(base,{...refundInput,amount:1901},{operationId:'invalid'}),/PAYMENT_AMOUNT_CHANGED/);
  const rest=prepareJournalCashRefund(base,{...refundInput,amount:1900},{operationId:'refund-2'});
  assert.deepEqual(rest.entries.map(x=>[x.direction,x.economicType,x.amount]),
    [['OUT','SERVICE_REFUND',1700],['OUT','TIPS_REFUND',200]]);
  assert.equal(rest.dueAfter,3000);
});

test('Professional accepts a wallet advance, rejects full advance or tips, and carries the receipt into settlement',()=>{
  const base=facts();
  const before=new Date('2026-12-07T08:59:59Z');
  const advance={requestId:'advance-001',allocations:[{walletId:'cash',amount:1000}],
    serviceAmount:1000,expectedDue:3000,tips:0,paymentTiming:'prepayment'};
  const planned=prepareJournalCashPayment(base,advance,{operationId:'advance',now:before});
  assert.equal(planned.data.paymentTiming,'prepayment');
  assert.equal(planned.entries[0].economicType,'SERVICE_PREPAYMENT');
  assert.equal(planned.dueAfter,2000);
  assert.equal(planned.effects.debt,null);
  assert.throws(()=>prepareJournalCashPayment(base,{...advance,serviceAmount:3000,allocations:[{walletId:'cash',amount:3000}]},
    {operationId:'full-advance',now:before}),/PAYMENT_PREPAYMENT_RESTRICTIONS/);
  assert.throws(()=>prepareJournalCashPayment(base,{...advance,tips:100,allocations:[{walletId:'cash',amount:1100}]},
    {operationId:'tip-advance',now:before}),/PAYMENT_PREPAYMENT_RESTRICTIONS/);
  assert.throws(()=>prepareJournalCashPayment(base,advance,{operationId:'late-advance',now}),/PAYMENT_TIMING_CHANGED/);
  assert.throws(()=>prepareJournalCashPayment({...base,recordEvents:[{data:{type:'completed'}}]},advance,
    {operationId:'closed-advance',now:before}),/PAYMENT_CANCELLED/);
  base.settlement=planned.settlement;
  base.payments.push({kind:'payment',operationId:'advance',status:'completed',data:planned.data});
  const rest=prepareJournalCashPayment(base,{...advance,requestId:'balance-001',paymentTiming:'settlement',
    serviceAmount:2000,expectedDue:2000,allocations:[{walletId:'card',amount:2000}]},{operationId:'balance',now});
  assert.equal(rest.data.paymentTiming,'settlement');
  assert.equal(rest.entries[0].economicType,'SERVICE_REVENUE');
  assert.equal(rest.dueAfter,0);
  assert.deepEqual(rest.data.positionMovements.map(x=>[x.positionId,x.amount]),[['p1',200],['p2',1800]]);
});

test('Professional allocates a wallet payment and refund across distinct product and procedure positions',()=>{
  const mixed=facts();
  mixed.stockPostingAvailable=true;
  mixed.record.products=[{id:'p1',name:'Товар',cost:500}]; // same ID in a different position type
  const charge={...command,serviceAmount:3500,tips:0,allocations:[{walletId:'cash',amount:3500}]};
  const plan=prepareJournalCashPayment(mixed,charge,{operationId:'mixed',now});
  assert.equal(plan.settlement.planTotal,3500);
  assert.deepEqual(plan.data.positionMovements.filter(x=>x.component==='position').map(x=>[x.positionType,x.positionId,x.route,x.amount]),[
    ['procedure','p1','SERVICE_REVENUE',1200],['procedure','p2','SERVICE_REVENUE',1800],
    ['product','p1','PRODUCT_REVENUE',500],
  ]);
  assert.equal(new Set(plan.data.positionMovements.map(x=>x.positionKey)).size,3);
  const completed={...mixed,settlement:plan.settlement,payments:[
    {operationId:'mixed',kind:'payment',status:'completed',occurredAt:now.toISOString(),data:plan.data},
  ]};
  const moneyBack=prepareJournalCashRefund(completed,{requestId:'refund-mixed-1',originalOperationId:'mixed',
    walletId:'cash',amount:3500,occurredAt:now.toISOString(),reason:'Test'},{operationId:'mixed-refund'});
  assert.equal(moneyBack.data.positionMovements.at(-1).route,'PRODUCT_REFUND');
  assert.equal(moneyBack.data.positionMovements.at(-1).amount,500);
});
