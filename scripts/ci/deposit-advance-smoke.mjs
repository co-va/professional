import test from 'node:test';
import assert from 'node:assert/strict';
import { planDepositFromRecordAdvance as run } from '../../backend/finance/deposit-advance.mjs';
import { depositFundingProgress } from '../../core/loyalty/deposit/funding-progress.js';

const originalDate = '2026-12-07T10:00:00+03:00';
const visitDate = '2026-12-27T16:00:00+03:00';
function example(changes = {}) {
  return {
    recordId: 'visit', personKey: 'person', recordedAt: visitDate, businessDay: '2026-12-27', walletId: 'cash', additionalCash: 29_000,
    program: { id: 'program', name: '20% на услуги', amountMode: 'fixed', amount: 75_000, benefitType: 'discount', benefitValue: 20 },
    advances: [{ operationId: 'original-advance', occurredAt: originalDate, availableAmount: 1000, recordId: 'visit', personKey: 'person' }],
    serviceItems: [{ sourceId: 'service', sourceType: 'procedure', price: 3000, pricePercent: 0 }],
    ...changes,
  };
}

test('dated 1000 advance + 29000 new money: 45000 due, current visit at 20% off', () => {
  const p = run(example());
  assert.deepEqual(p.credits, [{ originalOperationId: 'original-advance', originalOccurredAt: originalDate, amount: 1000 }]);
  assert.deepEqual(p.cashReceipt, { amount: 29_000, occurredAt: visitDate, walletId: 'cash' });
  assert.equal(p.assignedAt, visitDate);
  assert.deepEqual(p.funding, depositFundingProgress({ terms: example().program, fundedAmount: 30_000 }));
  assert.equal(p.funding.due, 45_000);
  assert.deepEqual(p.depositDebit, { amount: 2400, occurredAt: visitDate });
  assert.equal(p.depositBalance, 27_600);
});

test('full nominal: 74000 new cash, same 1000 receipt reference, zero deposit debt', () => {
  const p = run(example({ additionalCash: 74_000 }));
  assert.equal(p.funding.funded, 75_000);
  assert.equal(p.funding.due, 0);
  assert.equal(p.cashReceipt.amount, 74_000);
  assert.equal(p.depositBalance, 72_600);
});

test('consume an advance without new cash when balance covers service', () => {
  const p = run(example({ additionalCash: 0, walletId: '',
    serviceItems: [{ sourceType: 'procedure', sourceId: 'short-service', price: 900 }] }));
  assert.equal(p.cashReceipt, null);
  assert.equal(p.depositDebit.amount, 720);
  assert.equal(p.depositBalance, 280);
});

test('duplicate, other record, exhausted receipts are never credited', () => {
  const a = example().advances[0];
  assert.throws(() => run(example({ advances:[a, a] })), /INVALID_ADVANCE_REFERENCE/);
  assert.throws(() => run(example({ advances:[{ ...a, personKey: 'other' }] })), /INVALID_ADVANCE_REFERENCE/);
  assert.throws(() => run(example({ advances:[{ ...a, availableAmount: 0 }] })), /ADVANCE_ALREADY_USED/);
});

test('unfunded nominal is not spendable and no overfunded quote is permitted', () => {
  assert.throws(() => run(example({ additionalCash: 0 })), /INSUFFICIENT_FUNDED_BALANCE/);
  assert.throws(() => run(example({ additionalCash: 75_000 })), /OVER_DEPOSIT_NOMINAL/);
  assert.throws(() => run(example({ walletId: '' })), /WALLET_REQUIRED/);
});
