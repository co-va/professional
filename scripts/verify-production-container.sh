#!/usr/bin/env bash
# Verify the packaged runtime through nginx without any production network.
set -euo pipefail
image="${1:?Docker image reference required}"
container="$(docker run --network none --detach "$image")"
trap 'docker rm --force "$container" >/dev/null' EXIT

if ! docker exec -i "$container" node --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

let ready = false;
for (let attempt = 0; attempt < 20; attempt++) {
  try {
    const response = await fetch('http://127.0.0.1:3100/health', { signal: AbortSignal.timeout(1000) });
    if (response.status === 200) { await response.text(); ready = true; break; }
    await response.body?.cancel();
  } catch { /* Wait for the loopback Node server to start. */ }
  await sleep(500);
}
assert.ok(ready, 'The packaged Professional calculation backend did not start');
const origin = 'http://127.0.0.1:3000/api/professional';
const finance = origin + '/finance/payment-plan';
const cold = await fetch(finance, { signal: AbortSignal.timeout(2000) });
assert.equal(cold.status, 405);
assert.deepEqual(await cold.json(), { message: 'Метод не поддерживается.' });
const revision = '0'.repeat(64);
const quote = await fetch(finance, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ revision, intent: 'deposit-opening',
    facts: { initialAmount: 100, benefitType: 'accrual', benefitValue: 20 } }),
  signal: AbortSignal.timeout(2000),
});
assert.equal(quote.status, 200);
assert.deepEqual(await quote.json(), { revision, plan: {
  initialAmount: 100, principalBalance: 100, benefitBalance: 20, balance: 120,
} });
const warehouse = await fetch(origin + '/inventory/purchase-order-plan', { signal: AbortSignal.timeout(2000) });
assert.equal(warehouse.status, 405);
console.log('PASS: packaged finance and warehouse planners are reachable through production nginx');
NODE
then
  docker logs "$container"
  exit 1
fi
