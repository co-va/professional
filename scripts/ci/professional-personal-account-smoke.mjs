import assert from 'node:assert/strict';
import { planPersonalAccount } from '../../backend/finance/personal-account-plan.mjs';

assert.deepEqual(planPersonalAccount({mode:'movement',direction:'IN',balance:20.01,amount:'12,49'}),{amount:12.49,balanceAfter:32.50});
assert.deepEqual(planPersonalAccount({mode:'availability',balance:70,chargeTotal:100,spendLimitPercent:25.5}),{balance:70,spendLimitPercent:25.5,maxSpend:25.5});
assert.equal(planPersonalAccount({mode:'availability',balance:70,chargeTotal:100,spendLimitPercent:null}).maxSpend,70);
const out={mode:'movement',direction:'OUT',balance:70,chargeTotal:100,spendLimitPercent:25.5,enforceSpendLimit:true};
assert.throws(()=>planPersonalAccount({...out,amount:25.51}),/25.5%/);
assert.throws(()=>planPersonalAccount({...out,amount:70.01}),/недостаточно/);
assert.equal(planPersonalAccount({...out,amount:25.5}).balanceAfter,44.5);
assert.equal(planPersonalAccount({...out,amount:65,enforceSpendLimit:false}).balanceAfter,5);
assert.deepEqual(planPersonalAccount({mode:'record-debt',outstandingAmount:0}),{skip:true,outstandingAmount:0,originalAmount:0,closed:true});
assert.deepEqual(planPersonalAccount({mode:'record-debt',hasDebt:true,originalAmount:30,outstandingAmount:15}),
  {skip:false,outstandingAmount:15,originalAmount:30,closed:false});
assert.throws(()=>planPersonalAccount({mode:'repay-debt',outstandingAmount:15,amount:15.01}),/превышает/);
assert.deepEqual(planPersonalAccount({mode:'repay-debt',outstandingAmount:15,amount:5}),{outstandingAmount:10,closed:false});
assert.deepEqual(planPersonalAccount({mode:'repay-debt',outstandingAmount:15,amount:15}),{outstandingAmount:0,closed:true});
console.log('PASS: personal account balance, percentage limits, partial debt repayment, and exact closure');
