#!/usr/bin/env bash
# Run the shipping image with no external networking or business records.
set -euo pipefail
image="${1:?Docker image reference required}"
# nginx needs to resolve the existing, unused Core proxy at startup.
container="$(docker run --network none --add-host api.va-tools.ru:127.0.0.1 --detach "$image")"
trap 'docker rm --force "$container" >/dev/null' EXIT

if ! docker exec "$container" nginx -t || ! docker exec -i "$container" node --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

async function waitForStatus(path, expected) {
  let last;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const response = await fetch(path, { signal: AbortSignal.timeout(1000) });
      last = response.status;
      if (last === expected) return response;
      await response.body?.cancel();
    } catch (error) {
      last = error.cause?.code || error.name;
    }
    await sleep(500);
  }
  throw Error(path + ' did not return ' + expected + ' (last observed: ' + last + ')');
}

const direct = await waitForStatus('http://127.0.0.1:3100/health', 200);
assert.deepEqual(await direct.json(), { service: 'professional', status: 'ok' });
const origin = 'http://127.0.0.1:3000/api/professional';
const endpoint = origin + '/finance/payment-plan';
const finance = await waitForStatus(endpoint, 405);
assert.deepEqual(await finance.json(), { message: 'Метод не поддерживается.' });
const revision = '0'.repeat(64);
const quote = await fetch(endpoint, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ revision, intent: 'deposit-opening',
    facts: { initialAmount: 100, benefitType: 'accrual', benefitValue: 20 } }),
  signal: AbortSignal.timeout(2000),
});
assert.equal(quote.status, 200);
assert.deepEqual(await quote.json(), { revision, plan: {
  initialAmount: 100, principalBalance: 100, benefitBalance: 20, balance: 120,
} });
const warehouse = await waitForStatus(origin + '/inventory/purchase-order-plan', 405);
assert.deepEqual(await warehouse.json(), { message: 'Метод не поддерживается.' });
console.log('PASS: packaged finance and warehouse planners are reachable through production nginx');
NODE
then
  docker logs "$container"
  exit 1
fi
