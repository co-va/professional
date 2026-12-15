#!/usr/bin/env bash
set -euo pipefail
tmp="$(mktemp -d)"
ct=""
cleanup() { if [ -n "$ct" ]; then docker rm -f "$ct" >/dev/null 2>&1 || true; fi; rm -rf "$tmp"; }
trap cleanup EXIT
ct="$(docker run -d -p 127.0.0.1::3000 professional-release)"
port="$(docker port "$ct" 3000/tcp | cut -d: -f2 | head -n1)"
base="http://127.0.0.1:$port/api/professional/inventory/purchase-order-plan"
main='prof.va-tools.ru'
preview='professional-volokovykh.msk1.amvera.tech'
fixture="$tmp/fixture.json"
node --input-type=module > "$fixture" <<'NODE'
const line=(id,packages,packPrice)=>({id,itemId:id,name:id,unit:'шт.',packages,packPrice,packageSize:1});
const order={orderId:'base-002',status:'formed',supplier:'Supplier',lines:[line('existing',1,27)]};
const followUp={orderId:'base-002-01',parentOrderId:order.orderId,status:'formed',supplier:'Supplier',lines:[line('move-back',2,14)]};
console.log(JSON.stringify({intent:'purchase-order-deferral',revision:'a'.repeat(64),
  facts:{stage:'adjust-follow-up',mode:'restore',order,followUp,entries:[{lineId:'move-back'}],details:[]}}));
NODE
status() {
  curl -sS --max-time 4 -o "$tmp/response.json" -w '%{http_code}' -H "Host: $1" -H "Content-Type: application/json" \
    -H "X-Professional-Order-Plan-Vhost: $2" -X POST --data-binary @"$fixture" "$base"
}
for _ in $(seq 1 25);do
  code="$(status "$preview" "$main" || true)"
  if [ "$code" = 200 ];then break;fi
  sleep 1
done
if [ "$code" != 200 ];then docker logs --tail 40 "$ct"; cat "$tmp/response.json"; exit 1;fi
node --input-type=module - "$tmp/response.json" <<'NODE'
import fs from 'node:fs';
import assert from 'node:assert/strict';
const payload=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
assert.equal(payload.revision,'a'.repeat(64));
assert.equal(payload.plan.restoreOriginal,true);
assert.deepEqual(payload.plan.remaining.map(row=>[row.itemId,row.packages,row.packPrice]),[['existing',1,27],['move-back',2,14]]);
assert.deepEqual(payload.plan.followUpLines,[]);
NODE
test "$(status "$main" "$preview")" = 400
test "$(status 'unrecognized.example' "$preview")" = 400
node - "$fixture" <<'NODE'
const fs=require('node:fs'),path=process.argv[2],body=JSON.parse(fs.readFileSync(path,'utf8'));
body.facts.order.status='paid';
fs.writeFileSync(path,JSON.stringify(body));
NODE
test "$(status "$preview" "$preview")" = 400
echo 'PASS: recovery only on the Preview virtual host, including forged headers and paid-order denial'
