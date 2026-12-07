import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createPaymentPlanHandler } from '../../backend/finance/payment-plan-route.mjs';

const handle = createPaymentPlanHandler();
const server = createServer(async (req, res) => {
  if (!await handle(req, res)) res.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const root = 'http://127.0.0.1:' + server.address().port;
const revision = '0'.repeat(64);
const input = { intent: 'funding', revision, facts: { allocations: [{ walletId: 'w0', amount: '12,50' }], tips: 2 } };
const send = async (value, path = '/finance/payment-plan') => {
  const response = await fetch(root + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
  return { status: response.status, ...(response.status !== 404 ? { body: await response.json() } : {}) };
};
try {
  assert.deepEqual(await send(input), { status: 200, body: { revision, plan: {
    allocations: [{ walletId: 'w0', amount: 12.5 }], depositAllocations: [],
    personalAccountAmount: 0, cashAllocated: 12.5, depositAllocated: 0, tips: 2,
    cashServiceAmount: 10.5, serviceAmount: 10.5,
  } } });
  assert.equal((await send({ ...input, facts: { ...input.facts, personName: 'nonfinancial field' } })).status, 400);
  assert.equal((await send({ ...input, facts: { allocations: [{ walletId: 'actual-id', amount: 2 }] } })).status, 400);
  assert.equal((await send({ ...input, intent: 'constructor' })).status, 400);
  assert.equal((await send({ ...input, revision: 'too short' })).status, 400);
  const persistedDiscount = { sourcePresent: true, netAmount: 100, benefitAmount: 25 };
  const discountedRefund = await send({ intent: 'discount-refund', revision, facts: {
    saved: persistedDiscount, netAmount: 30, refundedBefore: 20,
  } });
  assert.equal(discountedRefund.status, 200);
  assert.deepEqual([discountedRefund.body.plan.source, discountedRefund.body.plan.netAmount, discountedRefund.body.plan.benefitAmount], ['saved', 30, 7.5]);
  assert.deepEqual((await send({ intent: 'discount-payment', revision, facts: {
    sourcePresent: false, programType: 'other', netAmount: 20,
  } })).body, { revision, plan: null });
  assert.equal((await send({ intent: 'discount-payment', revision, facts: {
    sourcePresent: true, programType: 'deposit', depositId: 'private-id',
  } })).status, 400);
  assert.equal((await send(input, '/other')).status, 404);
  assert.equal((await fetch(root + '/finance/payment-plan')).status, 405);
} finally {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
console.log('PASS: Professional financial planning route accepts only opaque references and amounts');
