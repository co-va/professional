import assert from 'node:assert/strict';
import { planDepositBalanceMovement } from '../../backend/finance/deposit-balance-plan.mjs';

const row={depositId:'d0',status:'active',principalBalance:70,benefitBalance:20,balance:90,fundedDay:'2026-03-01',
  terms:{termMode:'fixed',termStartDate:'2026-03-01',termEndDate:'2026-03-11',benefitType:'accrual',benefitValue:20}};
const date='2026-03-10';
const consume={mode:'consume',row,eligibilityDay:date,paymentDay:date,today:date,allocation:{amount:80}};
const used=planDepositBalanceMovement(consume);
assert.deepEqual(used.allocation,{amount:80,principalAmount:70,benefitAmount:10});
assert.deepEqual(used.patch,{principalBalance:0,benefitBalance:10,balance:10,status:'active'});
assert.throws(()=>planDepositBalanceMovement({...consume,allocation:{amount:90.01}}),/недостаточно средств/);
const restored=planDepositBalanceMovement({mode:'restore',row:{...row,...used.patch},allocation:used.allocation,paymentDay:date});
assert.deepEqual(restored.patch,{principalBalance:70,benefitBalance:20,balance:90,status:'active'});
const reversed=planDepositBalanceMovement({mode:'reconsume',row,allocation:used.allocation,paymentDay:date});
assert.deepEqual(reversed.patch,used.patch);
assert.throws(()=>planDepositBalanceMovement({mode:'restore',row:{...row,status:'closed'},allocation:used.allocation,paymentDay:date,withdrawalPresent:true}),/расторгнут/);
assert.deepEqual(planDepositBalanceMovement({mode:'restore',row:{...row,status:'expired'},allocation:used.allocation,paymentDay:date}),{patch:null});
const historic={...consume,row:{...row,status:'expired'},historical:true,today:'2026-03-12',allocation:{amount:80},
  operations:[{status:'completed',kind:'deposit-funding',sourceType:'deposit',sourceId:'d0',occurredAt:'2026-03-01T10:00:00Z',data:{amount:70}}]};
assert.deepEqual(planDepositBalanceMovement(historic),{allocation:{amount:80,principalAmount:70,benefitAmount:10},patch:null,historicalOnly:true});
assert.throws(()=>planDepositBalanceMovement({...historic,allocation:{amount:85}}),/Недостаточно средств/);
console.log('PASS: deposit consumption, historical funding, restoration and closed-balance protection');
