import assert from 'node:assert/strict';
import { planOperationChange } from '../../backend/finance/operation-change-plan.mjs';
import { planPaymentRefund } from '../../backend/finance/payment-funding-plan.mjs';

assert.throws(()=>planOperationChange({mode:'correct',source:'inventory-purchase-order'}),/через заказ/);
assert.throws(()=>planOperationChange({mode:'correct',related:true}),/связанными возвратами/);
assert.throws(()=>planOperationChange({mode:'correct',kind:'refund',depositLinked:true}),/нельзя корректировать/);
assert.throws(()=>planOperationChange({mode:'payment-correction',planTotal:100,otherPaid:80,serviceAmount:20.01}),/превышает остаток/);
assert.equal(planOperationChange({mode:'payment-correction',planTotal:100,otherPaid:80,serviceAmount:20,prepayment:true}).prepayment,true);
assert.throws(()=>planOperationChange({mode:'payment-correction',planTotal:100,serviceAmount:20,prepayment:true,tips:1}),/Некорректная дата/);
assert.throws(()=>planOperationChange({mode:'cancel',kind:'deposit-funding'}),/через сам Депозит/);
assert.deepEqual(planOperationChange({mode:'cancel',source:'manual',groupPresent:true,wholeGroup:true}),{noop:false,includeGroup:true,includeRefunds:false});
assert.deepEqual(planOperationChange({mode:'cancel',kind:'payment'}),{noop:false,includeGroup:false,includeRefunds:true});
assert.equal(planOperationChange({mode:'cancel',status:'cancelled'}).noop,true);
assert.deepEqual(planOperationChange({mode:'reverse-entries',entries:[{ref:'l0',direction:'IN'},{ref:'l1',direction:'OUT'}]}).entries.map(x=>x.direction),['OUT','IN']);
const edited=planPaymentRefund({payment:{serviceAmount:70,tips:15},priorRefunds:[{serviceAmount:50}],amount:30,hasRefundWallet:true,correction:true});
assert.deepEqual([edited.serviceAmount,edited.tips],[20,10]);
assert.throws(()=>planPaymentRefund({payment:{serviceAmount:5},priorRefunds:[{serviceAmount:5}],amount:1,correction:true}),/Некорректная сумма/);
console.log('PASS: corrections, cancellation including prior refunds, and reversal direction');
