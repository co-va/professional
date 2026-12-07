import assert from 'node:assert/strict';
import { planDepositDiscountPayment, planDepositDiscountRefund } from '../../backend/finance/deposit-discount-plan.mjs';

const original = { sourcePresent: true, programType: 'deposit', settlementTotal: 100.01, discountTotal: 27.01, netAmount: 100.01 };
const grant = planDepositDiscountPayment(original);
assert.deepEqual([grant.netAmount, grant.benefitAmount, grant.grossAmount], [100.01, 27.01, 127.02]);
const first = planDepositDiscountPayment({ ...original, netAmount: 40 });
const second = planDepositDiscountPayment({ ...original, netAmount: 60.01, paidBefore: 40 });
assert.equal(Math.round((first.benefitAmount + second.benefitAmount) * 100), 2701);
assert.equal(planDepositDiscountPayment({ ...original, programType: 'club' }), null);
assert.equal(planDepositDiscountPayment({ ...original, sourcePresent: false }), null);

const saved = { sourcePresent: true, netAmount: 100.01, benefitAmount: 27.01 };
const refundA = planDepositDiscountRefund({ saved, original, netAmount: 40 });
const refundB = planDepositDiscountRefund({ saved, original, netAmount: 80, refundedBefore: 40 });
assert.equal(refundA.source, 'saved');
assert.equal(refundB.netAmount, 60.01);
assert.equal(Math.round((refundA.benefitAmount + refundB.benefitAmount) * 100), 2701);
assert.equal(planDepositDiscountRefund({ saved, netAmount: 1, refundedBefore: 100.01 }), null);
assert.equal(planDepositDiscountRefund({ saved: { ...saved, netAmount: 0 }, original, netAmount: 20 }), null);
assert.equal(planDepositDiscountRefund({ original, netAmount: 40 }).source, 'original');
assert.equal(planDepositDiscountRefund({ original: { ...original, sourcePresent: false }, netAmount: 40 }), null);
console.log('PASS: deposit discount instalments, immutable source, historical fallback, and refund rounding');
