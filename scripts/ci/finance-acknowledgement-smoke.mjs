import assert from 'node:assert/strict';
import fs from 'node:fs';

const strip = source => source.replace(/^import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];\s*/gm,'')
  .replace(/^import ['"][^'"]+['"];\s*/gm,'').replace(/^export /gm,'');
const read = path=>strip(fs.readFileSync(new URL('../../'+path,import.meta.url),'utf8'));
let response={},token='old',pending=false,finish,bodyPending=false,finishBody;
const f=Function('apiRequest','getAuthToken','responseJson','flushBusinessPersistence','financialNumber','supportsFinancePrepayment',
  read('core/finance/data.js')+'\n'+read('core/finance/service.js')+
  '\nreturn {replaceFinanceState,readFinanceState,refreshFinanceState,saveSettlementSnapshot,recordPaymentIncome,cancelFinanceOperation,recordRefundExpense,hardDeleteFinanceOperation};')(
  ()=>pending?new Promise(resolve=>{finish=resolve;}):Promise.resolve(response),
  ()=>token,
  async r=>bodyPending?new Promise(resolve=>{finishBody=resolve;}):r,
  async()=>{},x=>Number(x)||0,()=>true
);
const previous={operationId:'previous',kind:'payment',status:'completed',source:{type:'record',id:'old'}};
const existing={articles:[],settlements:[],operations:[previous],ledger:[{entryId:'ledger1',operationId:'previous',amount:7000}]};
const settlement={items:[{name:'Service',cost:7000}],serviceTotal:7000,discountTotal:0,planTotal:7000};
const source={type:'record',id:'fixture'};
const req={source,settlement,allocations:[{walletId:'fixture-wallet',amount:7000}],serviceAmount:7000,occurredAt:new Date()};
f.replaceFinanceState(existing);
await assert.rejects(f.saveSettlementSnapshot(req),/не подтвердил/);
assert.equal(f.readFinanceState().operations[0].operationId,'previous');
assert.equal(f.readFinanceState().ledger[0].entryId,'ledger1');
response={...existing,settlements:[{source:{type:'record',id:'other'},settlement}]};
await assert.rejects(f.saveSettlementSnapshot(req));
response={...existing,settlements:[{source,settlement}]};
assert.equal((await f.saveSettlementSnapshot(req)).planTotal,7000);
response={financePatch:{operation:{}},payment:{}};
await assert.rejects(f.recordPaymentIncome(req));
const payment={operationId:'new',kind:'payment',status:'completed',source,data:{serviceAmount:7000,tips:0,total:7000}};
const validOldPayment={financePatch:{operation:payment,settlement:{source,settlement}},payment:{state:'paid',due:0}};
response={financePatch:{operation:{...payment,data:{...payment.data,serviceAmount:6999}},settlement:{source,settlement}},payment:{state:'paid',due:0}};
await assert.rejects(f.recordPaymentIncome(req));
response.financePatch.operation=payment;
assert.equal((await f.recordPaymentIncome(req)).id,'new');
const partialReq={...req,allocations:[{walletId:'fixture-wallet',amount:3000}],serviceAmount:3000};
response={financePatch:{operation:{...payment,operationId:'partial',data:{serviceAmount:3000,total:3000,tips:0}},settlement:{source,settlement}},payment:{state:'partial',due:4000}};
assert.equal((await f.recordPaymentIncome(partialReq)).due,4000);
response=existing;
await assert.rejects(f.cancelFinanceOperation('previous',{occurredAt:new Date()}));
response={...existing,operations:[{...previous,status:'cancelled'}]};
assert.equal((await f.cancelFinanceOperation('previous',{occurredAt:new Date()})).status,'cancelled');

const later={operationId:'prior-later',kind:'refund',status:'completed',originalOperationId:'payment',occurredAt:'2026-12-22T10:00:00.000Z',data:{total:100,serviceAmount:100,tips:0}};
const older={...later,operationId:'new-backdated',occurredAt:'2026-12-21T10:00:00.000Z'};
const history={...existing,operations:[later]},refundReq={occurredAt:older.occurredAt};
for(const exact of [false,true]){
  f.replaceFinanceState(history);
  response={...history,operations:[older,later],...(exact?{refundOperationId:older.operationId}:{})};
  assert.equal((await f.recordRefundExpense('payment',refundReq)).id,older.operationId);
}
f.replaceFinanceState(history);
response={...history,operations:[older,{...older,operationId:'another'},later]};
await assert.rejects(f.recordRefundExpense('payment',refundReq));
assert.equal(f.readFinanceState().operations[0].operationId,later.operationId);
response={...history,operations:[older,later],refundOperationId:later.operationId};
await assert.rejects(f.recordRefundExpense('payment',refundReq));

const oldSnapshot={...existing,settlements:[{source,settlement}]};
const currentTenant={...existing,operations:[{...previous,operationId:'current-tenant'}]};
for(const [op,oldResponse] of [
  [()=>f.refreshFinanceState(),oldSnapshot],
  [()=>f.saveSettlementSnapshot(req),oldSnapshot],
  [()=>f.recordPaymentIncome(req),validOldPayment],
]) {
  token='old'; f.replaceFinanceState(existing); pending=true; finish=null;
  const previousRequest=op();
  const rejected=assert.rejects(previousRequest,/Сеанс изменился/);
  for(let tick=0;tick<30&&!finish;tick++)await Promise.resolve();
  assert.equal(typeof finish,'function');
  token='new';f.replaceFinanceState(currentTenant);finish(oldResponse);
  await rejected;
  assert.deepEqual(f.readFinanceState().operations.map(row=>row.operationId),['current-tenant']);
  pending=false;
}
token='old';f.replaceFinanceState(existing);response=oldSnapshot;bodyPending=true;finishBody=null;
const pendingBody=f.refreshFinanceState();
const rejectedBody=assert.rejects(pendingBody,/Сеанс изменился/);
for(let tick=0;tick<30&&!finishBody;tick++)await Promise.resolve();
assert.equal(typeof finishBody,'function');
token='new';f.replaceFinanceState(currentTenant);finishBody(oldSnapshot);
await rejectedBody;
assert.deepEqual(f.readFinanceState().operations.map(row=>row.operationId),['current-tenant']);
bodyPending=false;

console.log('PASS: finance acknowledgements preserve cached facts, exact refund ID and current session');

// DDS hard-delete must confirm the exact document and its ledger are gone;
// a well-formed 200 may still describe an unchanged or partially changed state.
const otherOperation={...previous,operationId:'independent'};
const otherLedger={entryId:'ledger-independent',operationId:'independent',amount:200};
const hardExisting={...existing,operations:[previous,otherOperation],ledger:[...existing.ledger,otherLedger]};
f.replaceFinanceState(hardExisting);
for(const incomplete of [hardExisting,{...hardExisting,operations:[otherOperation]}]){
  response=incomplete;
  await assert.rejects(f.hardDeleteFinanceOperation(previous.operationId),/не подтвердил/);
  assert.deepEqual(f.readFinanceState().operations.map(row=>row.operationId),['previous','independent']);
  assert.deepEqual(f.readFinanceState().ledger.map(row=>row.operationId),['previous','independent']);
}
response={...hardExisting,operations:[otherOperation],ledger:[otherLedger]};
await f.hardDeleteFinanceOperation(previous.operationId);
assert.deepEqual(f.readFinanceState().operations.map(row=>row.operationId),['independent']);
assert.deepEqual(f.readFinanceState().ledger.map(row=>row.operationId),['independent']);
console.log('PASS DDS operation and exact ledger deletion, rejects unchanged or partial 200 and preserves independent finance');
