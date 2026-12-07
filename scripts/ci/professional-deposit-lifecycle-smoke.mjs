import assert from 'node:assert/strict';
import { planDepositExpiry, planDepositOpening } from '../../backend/finance/deposit-lifecycle-plan.mjs';

const deposits = [
  { ref:'d0', state:'active', termMode:'fixed', endDay:'2026-03-08' },
  { ref:'d1', state:'active', termMode:'dated', endDay:'2026-03-09' },
  { ref:'d2', state:'active', termMode:'fixed', endDay:'2026-03-10' },
  { ref:'d3', state:'withdrawn', termMode:'fixed', endDay:'2026-03-06' },
  { ref:'d4', state:'active', termMode:'indefinite', endDay:'2026-03-06' },
  { ref:'d5', state:'active', termMode:'fixed', endDay:'' },
  { ref:'d6', state:'expired', termMode:'fixed', endDay:'2026-03-06' },
];
assert.deepEqual(planDepositExpiry({ today:'2026-03-09', deposits }), { expired:['d0'] });
assert.deepEqual(planDepositExpiry({ today:'2026-03-10', deposits }), { expired:['d0','d1'] });
assert.deepEqual(planDepositExpiry({ today:'2026-03-11', deposits }), { expired:['d0','d1','d2'] });
assert.throws(() => planDepositExpiry({ today:'', deposits }), /Некорректная дата/);
assert.deepEqual(planDepositOpening({ initialAmount:'500,17', benefitType:'accrual', benefitValue:12.5 }),
  {initialAmount:500.17, principalBalance:500.17, benefitBalance:62.52, balance:562.69});
assert.deepEqual(planDepositOpening({ initialAmount:500, benefitType:'discount', benefitValue:12.5 }),
  {initialAmount:500, principalBalance:500, benefitBalance:0, balance:500});
assert.equal(planDepositOpening({ initialAmount:500, benefitType:'accrual', benefitValue:500 }).balance, 1000);
console.log('PASS: inclusive deposit terms, immutable expiry balances, rounding and opening benefit');
