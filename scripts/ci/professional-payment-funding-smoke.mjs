import assert from 'node:assert/strict';
import { planImportedFinance, planPaymentFunding, planPaymentRefund } from '../../backend/finance/payment-funding-plan.mjs';

const paid = planPaymentFunding({
  allocations: [{ walletId: 'w', amount: '45,00' }, { walletId: 'w2', amount: 5 }],
  depositAllocations: [{ depositId: 'd', amount: 50, principalAmount: 40 }],
  personalAccountAmount: 20, hasAccountOwner: true, tips: 10,
});
assert.equal(paid.serviceAmount, 110);
assert.equal(paid.cashServiceAmount, 40);
assert.deepEqual(paid.depositAllocations, [{ depositId: 'd', amount: 50, principalAmount: 40, benefitAmount: 10 }]);
assert.equal(planPaymentFunding({ allocations: [{ walletId: 'w', amount: 2 }], tips: 4 }).tips, 2);
assert.throws(() => planPaymentFunding({ personalAccountAmount: 10 }), /выберите человека/);
assert.throws(() => planPaymentFunding({}), /Не выбран источник/);
assert.throws(() => planPaymentFunding({ ...paid, hasAccountOwner: true, serviceAmount: 109.99 }), /не совпадает/);
assert.equal(planPaymentFunding({ depositAllocations: [{ depositId: 'd', amount: 1.99 }] }).serviceAmount, 1.99);

const first = planPaymentRefund({ payment: paid, amount: 42 });
assert.deepEqual(first, { serviceAmount: 42, tips: 0, restoredDeposits: [{ depositId: 'd', amount: 42, principalAmount: 40, benefitAmount: 2 }], personalAccountRestored: 0, cashServiceAmount: 0, cashRefund: 0 });
const priorRefunds = [{ ...first, depositAllocations: first.restoredDeposits }];
assert.throws(() => planPaymentRefund({ payment: paid, priorRefunds }), /Не выбран кошелёк/);
const last = planPaymentRefund({ payment: paid, priorRefunds, amount: 999, hasRefundWallet: true });
assert.deepEqual(last, { serviceAmount: 68, tips: 10, restoredDeposits: [{ depositId: 'd', amount: 8, principalAmount: 0, benefitAmount: 8 }], personalAccountRestored: 20, cashServiceAmount: 40, cashRefund: 50 });
assert.throws(() => planPaymentRefund({ payment: paid, priorRefunds: [...priorRefunds, last] }), /возвращена полностью/);
assert.throws(() => planPaymentRefund({ payment: paid, amount: 0 }), /Некорректная сумма возврата/);
const local = planPaymentRefund({ payment: { serviceAmount: 8.13, personalAccountAmount: 8.13 }, amount: 0.17 });
assert.equal(local.personalAccountRestored, 0.17);
assert.equal(local.cashRefund, 0);
console.log('PASS: cash, deposit principal and benefit, personal account, tips, and partial refunds');

const historical = planImportedFinance({mode:'payment',total:100,tips:15,allocations:[
  {walletId:'w0',amount:50},{walletId:'w1',amount:40},{walletId:'w2',amount:10},
]});
assert.deepEqual(historical.entries,[
  {walletId:'w0',amount:50,component:'service'},{walletId:'w1',amount:35,component:'service'},
  {walletId:'w2',amount:10,component:'tips'},{walletId:'w1',amount:5,component:'tips'},
]);
assert.equal(planImportedFinance({mode:'refund',total:10,tips:3,payment:{serviceAmount:20,tips:7},
  priorRefunds:[{serviceAmount:5,tips:4}]}).serviceAmount,7);
assert.throws(()=>planImportedFinance({mode:'refund',total:10,tips:4,payment:{serviceAmount:20,tips:7},
  priorRefunds:[{serviceAmount:5,tips:4}]}),/превышает/);
assert.throws(()=>planImportedFinance({mode:'payment',total:50,tips:1,fromDeposit:true}),/Чаевые/);
