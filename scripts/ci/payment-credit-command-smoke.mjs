import assert from 'node:assert/strict';
import test from 'node:test';
import { preparePaymentCredit as plan } from '../../backend/finance/payment-credit-command.mjs';

const ts='2026-12-07T10:13:59.513+03:00';
const visit='2026-12-11T13:00:00+03:00';
const fixture=()=>({
  tenantId:'tenant',businessDay:'2026-12-11',commandAt:visit,
  record:{id:'visit',personKey:'client',startsAt:visit,
    serviceItems:[{sourceId:'one',sourceType:'procedure',price:3000}]},
  receipt:{id:'cash-original',tenantId:'tenant',recordId:'visit',personKey:'client',kind:'payment',status:'completed',
    serviceAmount:1000, occurredAt:ts,revisionAt:ts},
  ledger:[{id:'desk',tenantId:'tenant',receiptId:'cash-original',walletId:'cash',direction:'IN',
    amount:'1000.00',economicType:'SERVICE_PREPAYMENT',occurredAt:ts}],
  availableWalletIds:['cash'],
  dependentOperations:[],
  programs:[{id:'p',name:'Все услуги 2026',status:'active',amountMode:'fixed',amount:75000,benefitType:'discount',benefitValue:20}],
});
const choose={requestId:'request-01',destination:'program:deposit:p'};

test('configured programme, original money and time, only new cash moves to wallet',()=>{
  const p=plan(fixture(),{...choose,additionalCash:29000,walletId:'cash',settleVisit:true});
  assert.equal(p.destination.label,'Все услуги 2026');
  assert.equal(p.receipt.occurredAt,ts);
  assert.deepEqual(p.receipt.ledger,[{id:'desk',walletId:'cash',amount:1000,occurredAt:ts}]);
  assert.equal(p.funding.funded,30000);
  assert.equal(p.funding.due,45000);
  assert.equal(p.newCashReceipt.amount,29000);
  assert.equal(p.visitSettlement.planTotal,2400);
  assert.equal(p.preserveOriginalCash,true);
});
test('existing personal account gets only the received amount, no new wallet receipt',()=>{
  const p=plan(fixture(),{...choose,destination:'personal-account'});
  assert.deepEqual(p.destination,{kind:'personal-account',personKey:'client'});
  assert.deepEqual(p.move,{amount:1000,receiptId:'cash-original'});
  assert.equal(p.newCashReceipt,null);
  assert.equal(p.visitSettlement,null);
});
test('credit can happen before the visit, but no premature service debit',()=>{
  const fixtureEarly={...fixture(),commandAt:'2026-12-10T13:00:00+03:00'};
  const p=plan(fixtureEarly,choose);
  assert.equal(p.funding.funded,1000);
  assert.equal(p.visitSettlement,null);
  assert.throws(()=>plan(fixtureEarly,{...choose,settleVisit:true}),/VISIT_NOT_STARTED/);
});
test('do not use another tenant, wrong wallet, duplicate receipts or refunded operations',()=>{
  const s=fixture();
  assert.throws(()=>plan({...s,receipt:{...s.receipt,tenantId:'foreign'}},choose),/RECEIPT_NOT_AVAILABLE/);
  assert.throws(()=>plan(s,{...choose,additionalCash:2000,walletId:'other'}),/WALLET_REQUIRED/);
  assert.throws(()=>plan({...s,ledger:[s.ledger[0],s.ledger[0]]},choose),/CASH_FACTS_MISMATCH/);
  assert.throws(()=>plan({...s,dependentOperations:[{id:'refund'}]},choose),/RECEIPT_HAS_DEPENDENCIES/);
});
test('updated cash facts generate a new version, repeating a read does not',()=>{
  const s=fixture();
  const a=plan(s,choose);
  assert.equal(plan(s,choose).receipt.expectedFingerprint,a.receipt.expectedFingerprint);
  const b=plan({...s,ledger:[{...s.ledger[0],walletId:'corrected'}]},choose);
  assert.notEqual(b.receipt.expectedFingerprint,a.receipt.expectedFingerprint);
});
