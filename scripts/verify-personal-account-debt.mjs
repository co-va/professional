import assert from 'node:assert/strict';
import { calculateSettlement } from '../core/finance/rules.js';
import { shouldFinalizeRecordDebt } from '../core/finance/prepayment-model.js';

assert.equal(shouldFinalizeRecordDebt({remaining:0,hasOpenDebt:true}),true,'Final installment closes the existing debt in the payment transaction');
assert.equal(shouldFinalizeRecordDebt({remaining:0,hasOpenDebt:false}),false,'Normal full payments do not trigger account synchronization');
assert.equal(shouldFinalizeRecordDebt({remaining:2000}),true,'Partial service payment records the amount still due');
assert.equal(shouldFinalizeRecordDebt({prepayment:true,remaining:2000,hasOpenDebt:true}),false,'Advances do not finalize debt');
import { canFinalizeCorrectedVisitDebt, excludeOrphanVisitDebtFromBalance, orphanVisitDebtCandidates, readVisitDebtProof, reconcileVisitDebts, shouldShowPersonalAccount } from '../core/loyalty/personal-account/debt-reconciliation.js';

const visit = 'visit-1', owner = 'person-1';
const account = { personKey: owner, memberKeys:['linked'], balance:100, debtTotal:3500, debts:[
  {sourceType:'record',sourceId:visit,outstandingAmount:2000,status:'open'},
  {sourceType:'record',sourceId:'visit-2',outstandingAmount:1000,status:'open'},
  {sourceType:'manual',sourceId:'manual-1',outstandingAmount:500,status:'open'},
]};
const settlements = new Map([[visit,calculateSettlement([{sourceType:'service',sourceId:'service-1',price:9000,basePrice:9000,baseAmount:9000,quantity:1}])]]);
assert.equal(settlements.get(visit).planTotal,9000);
const payment=(serviceAmount, person=owner)=>({status:'completed',movementType:'income',incomeType:'payment',person:{key:person},serviceAmount,total:serviceAmount});
const eitherWallet = [payment(7000),payment(2000,'linked')];
const check=rows=>reconcileVisitDebts(account,{settlements,movements:new Map([[visit,rows]])});
const settled=check(eitherWallet);
assert.equal(settled.debtTotal,1500);
assert.deepEqual(settled.debts.map(x=>x.outstandingAmount),[0,1000,500]);
assert.equal(settled.balance,100);
assert.equal(account.debts[0].outstandingAmount,2000);
assert.equal(check([{...payment(9000),allocations:[{amount:7000},{amount:2000}]}]).debtTotal,1500);
assert.equal(check([payment(7000),{...payment(2000),status:'cancelled'}]),account);
assert.equal(check([payment(9000,'different-person')]),account);
assert.equal(check([{...payment(9000),incomeType:'manual'}]),account);
assert.equal(check([...eitherWallet,{status:'completed',movementType:'expense',expenseType:'refund',serviceAmount:1,total:1}]),account);
assert.equal(check([{ ...payment(7000),total:9000,tips:2000 }]),account);
assert.equal(reconcileVisitDebts(account),account);
const origin = {...payment(9000),id:'actual-payment',source:{type:'record',id:visit}};
const stale = {...account,debts:[{...account.debts[0],sourceId:'old-visit',data:{
  paymentOperationId:'actual-payment',settlement:settlements.get(visit),
}},...account.debts.slice(1)]};
const context = { settlements,movements:new Map([[visit,[origin]]]),paymentsById:new Map([[origin.id,origin]]) };
assert.equal(reconcileVisitDebts(stale,context).debtTotal,1500,'Exact saved payment ID resolves a missing historical visit key');
assert.equal(reconcileVisitDebts(stale,{...context,paymentsById:new Map()}),stale,'Never infer by amount and payer alone');
assert.equal(reconcileVisitDebts(stale,{...context,settlements:new Map([...settlements,['old-visit',settlements.get(visit)]])}),stale,'Never override a stored settlement on the original visit');
const otherSettlement=calculateSettlement([{sourceType:'service',sourceId:'other-service',price:9000}]);
assert.equal(reconcileVisitDebts(stale,{...context,settlements:new Map([[visit,otherSettlement]])}),stale,'Same amount but different service does not establish a link');
assert.equal(reconcileVisitDebts(stale,{...context,movements:new Map([[visit,[{...origin,person:{key:'other-person'}}]]])}),stale,'Exact operation does not override account ownership');
const moved = {...account,debts:[{...account.debts[0],occurredAt:'2026-11-18T17:00:00Z'},...account.debts.slice(1)]};
const corrected = readVisitDebtProof(moved,moved.debts[0],context);
assert.equal(canFinalizeCorrectedVisitDebt(corrected,visit),true,'Date change does not change the identity of the paid visit');
assert.equal(canFinalizeCorrectedVisitDebt(corrected,'visit-2'),false,'Never finalize a different visit');
assert.equal(canFinalizeCorrectedVisitDebt(readVisitDebtProof(stale,stale.debts[0],context),'old-visit'),false,'Legacy matching can inform the display but cannot write debt closure to a different source');
const orphan = {...account, debtTotal:2500,debts:[
  {id:'orphan',sourceType:'record',sourceId:'missing-18',outstandingAmount:2000},
  {id:'manual',sourceType:'manual',sourceId:'manual-1',outstandingAmount:500},
]};
const review = orphanVisitDebtCandidates(orphan,{movements:new Map(),getRecord:()=>null});
const paidVisit = {kind:'record',recordId:visit,status:'completed',paymentState:'paid',planTotal:9000,due:0,payments:eitherWallet};
assert.equal(excludeOrphanVisitDebtFromBalance(orphan,review,[paidVisit]).debtTotal,500);
assert.deepEqual(excludeOrphanVisitDebtFromBalance(orphan,review,[paidVisit]).debts.map(x=>x.id),['manual']);
assert.equal(orphan.debts.length,2,'Raw historical rows untouched');
assert.equal(excludeOrphanVisitDebtFromBalance(orphan,review,[{...paidVisit,due:2000,paymentState:'partial'}]),orphan);
assert.equal(excludeOrphanVisitDebtFromBalance(orphan,review,[paidVisit,{...paidVisit,recordId:'another'}]),orphan);
assert.equal(excludeOrphanVisitDebtFromBalance(orphan,review,[]),orphan);
assert.equal(orphanVisitDebtCandidates(orphan,{movements:new Map([['missing-18',eitherWallet]]),getRecord:()=>null}).length,0);
assert.equal(shouldShowPersonalAccount({ hasActivity:true, balance:0, debtTotal:0, debts:[{outstandingAmount:0}], movements:[] }),false,'Closed debt alone is not account activity');
assert.equal(shouldShowPersonalAccount({ balance:0, debtTotal:0, movements:[{amount:10}] }),true,'Actual movements keep zero-balance accounts available');
assert.equal(shouldShowPersonalAccount({ balance:100, debtTotal:0 }),true);
assert.equal(shouldShowPersonalAccount({ balance:0, debtTotal:100 }),true);
console.log('PASS: verified debt handling and empty account visibility preserve real balances, open debts and account movements.');
