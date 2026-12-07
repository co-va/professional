import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { createCoreReceiptCreditStore } from '../../backend/finance/core-receipt-credit-store.mjs';
import { createPaymentCreditHandler } from '../../backend/finance/payment-credit-route.mjs';

const at='2026-12-07T10:13:59.513Z';
const reqId='test-request-0001';
const fixture=()=>({
  tenantId:'tenant',businessDay:'2026-12-07',commandAt:'2026-12-07T11:00:00.000Z',
  capabilities:{creditExistingReceipt:true},
  record:{id:'visit',personKey:'client',startsAt:'2026-12-08T11:00:00.000Z'},
  receipt:{id:'receipt',tenantId:'tenant',recordId:'visit',personKey:'client',
    kind:'payment',status:'completed',serviceAmount:1000,occurredAt:at,revisionAt:at},
  ledger:[{id:'one',tenantId:'tenant',receiptId:'receipt',walletId:'cash',direction:'IN',
    amount:'1000.00',economicType:'SERVICE_PREPAYMENT',occurredAt:at}],
  dependentOperations:[],
  programs:[
    {id:'active',name:'Все услуги 20%',status:'active',amountMode:'fixed',amount:75000,revisionAt:at},
    {id:'archived',name:'Не действует',status:'active',archivedAt:at,revisionAt:at},
  ],
});
async function withRoute(store, work) {
  const handler=createPaymentCreditHandler({paymentCreditStore:store});
  const server=createServer(async (req,res)=>{
    if (!await handler(req,res)) res.writeHead(404).end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const url='http://127.0.0.1:'+server.address().port+'/finance/payment-credits/receipt';
    const get=(token='Bearer owner')=>fetch(url,{headers:{authorization:token}});
    const post=body=>fetch(url,{method:'POST',
      headers:{authorization:'Bearer owner','content-type':'application/json'},body:JSON.stringify(body)});
    await work({get,post});
  } finally { await new Promise(resolve=>server.close(resolve)); }
}

test('disabled without storage and no unauthenticated catalogue',async()=>{
  await withRoute(null,async ({get})=>assert.equal((await get()).status,404));
  await withRoute({read:()=>assert.fail('read before auth'),commit:()=>assert.fail()},async ({get})=>{
    assert.equal((await get('not-a-bearer')).status,401);
  });
});

test('one live catalogue read and exact transfer plan; no client-supplied amount or receipt',async()=>{
  const commands=[];
  const snap=fixture();
  const store={
    async read({authorization,operationId}) {
      assert.equal(operationId,'receipt');
      if(authorization!=='Bearer owner') throw Object.assign(new Error('Denied'),{status:403});
      return structuredClone(snap);
    },
    async commit(input){commands.push(input);return {operationId:'receipt'};},
  };
  await withRoute(store,async ({get,post})=>{
    assert.equal((await get('Bearer other')).status,403);
    const list=await (await get()).json();
    assert.deepEqual(list.targets.map(item=>item.label),['Личный счёт','Все услуги 20%']);
    assert.equal((await post({requestId:reqId,destination:'program:deposit:archived'})).status,409);
    assert.equal((await post({requestId:reqId,destination:'program:deposit:active',amount:12000})).status,400);
    assert.equal(commands.length,0);
    const r=await post({requestId:reqId,destination:'program:deposit:active'});
    assert.equal(r.status,200);
    assert.equal(commands.length,1);
    const {plan,expectedProgramRevisionAt}=commands[0];
    assert.equal(plan.move.amount,1000);
    assert.equal(plan.receipt.occurredAt,at);
    assert.equal(plan.newCashReceipt,null);
    assert.equal(plan.destination.programId,'active');
    assert.equal(expectedProgramRevisionAt,at);
    assert.equal((await post({requestId:'test-request-0002',destination:'personal-account'})).status,200);
    assert.equal(commands[1].plan.destination.kind,'personal-account');
  });
});
test('matches retries and refuses switching an already credited receipt',async()=>{
  const store={read:async ()=>({applied:{requestId:reqId,destination:'program:deposit:active',operationId:'receipt'}}),
    commit:()=>assert.fail('retry must not post again')};
  await withRoute(store,async ({post})=>{
    assert.equal((await (await post({requestId:reqId,destination:'program:deposit:active'})).json()).replayed,true);
    assert.equal((await post({requestId:reqId,destination:'personal-account'})).status,409);
  });
});

test('bridge sends only to explicitly provisioned test Core and authenticates both requests',async()=>{
  const key='a'.repeat(32);
  assert.equal(createCoreReceiptCreditStore({origin:'',key}),undefined);
  assert.throws(()=>createCoreReceiptCreditStore({origin:'https://api.va-tools.ru.',key}),/INVALID_RECEIPT_CREDIT_ORIGIN/);
  const responses=[];
  const snap=fixture();
  const core=createServer(async (req,res)=>{
    assert.equal(req.headers['x-professional-credit-key'],key);
    assert.equal(req.headers.authorization,'Bearer owner');
    assert.equal(req.url,'/internal/professional/payment-credits/receipt');
    if(req.method==='GET') return res.writeHead(200).end(JSON.stringify(snap));
    const chunks=[];
    for await(const chunk of req) chunks.push(chunk);
    responses.push(JSON.parse(Buffer.concat(chunks).toString()));
    return res.writeHead(200).end(JSON.stringify({operationId:'receipt',replayed:false}));
  });
  await new Promise(resolve=>core.listen(0,'127.0.0.1',resolve));
  try {
    const store=createCoreReceiptCreditStore({origin:'http://127.0.0.1:'+core.address().port,key});
    await withRoute(store,async ({get,post})=>{
      assert.equal((await get()).status,200);
      assert.equal((await post({requestId:reqId,destination:'program:deposit:active'})).status,200);
    });
    assert.equal(responses[0].plan.receipt.expectedFingerprint.length,64);
    assert.equal(responses[0].expectedProgramRevisionAt,at);
  } finally { await new Promise(resolve=>core.close(resolve)); }
});
