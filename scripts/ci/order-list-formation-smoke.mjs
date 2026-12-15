import assert from 'node:assert/strict';
import {supportsDraftList,orderListRows,orderListChanges,orderListStages} from '../../core/inventory/order-list-formation.js';
const root={orderId:'stable-order',status:'formed',draftListSupported:true,updatedAt:'revision',lines:[
  {lineId:'same-01',itemId:'colour',packages:1,packPrice:0,availability:'active'},
  {lineId:'same-02',itemId:'gloves',packages:10,packPrice:350,availability:'deferred'},
  {lineId:'same-03',itemId:'shampoo',packages:2,packPrice:0,availability:'active'},
]};
assert.ok(supportsDraftList(root));
assert.deepEqual(orderListRows(root,root.lines).map(row=>row.index),[0,2]);
assert.deepEqual(orderListRows(root,root.lines,1).map(row=>row.index),[1]);
const request=orderListChanges(root,[0,2],0);
assert.deepEqual(request,{expectedUpdatedAt:'revision',changes:[{lineId:'same-01',availability:'deferred'},{lineId:'same-03',availability:'deferred'}]});
const changed={...root,updatedAt:'next',lines:root.lines.map(row=>request.changes.some(x=>x.lineId===row.lineId)?{...row,availability:'deferred'}:row)};
assert.equal(changed.orderId,root.orderId);
assert.deepEqual(orderListRows(changed,changed.lines,0),[]);
assert.equal(orderListChanges(changed,[0],1,-1).changes[0].availability,'active');
assert.throws(()=>orderListChanges(root,[1],0),/изменился/);
assert.throws(()=>orderListChanges(root,[0,0],0),/изменился/);
assert.throws(()=>orderListChanges({...root,status:'paid'},[0],0),/изменился/);
let order=structuredClone(changed);
for (const [from,step,to] of [[1,1,2],[2,1,3],[3,1,4],[4,-1,3],[3,-1,2],[2,-1,1],[1,-1,0]]) {
  const request=orderListChanges(order,[0],from,step);
  order.lines[0].availability=request.changes[0].availability;
  assert.equal(order.orderId,root.orderId);
  assert.equal(orderListRows(order,order.lines,to).some(x=>x.line===order.lines[0]),true);
  assert.equal(orderListRows(order,order.lines,from).some(x=>x.line===order.lines[0]),false);
  assert.ok(orderListStages(order.lines).includes(to));
  assert.deepEqual(order.lines[0],{...root.lines[0],availability:request.changes[0].availability});
}
console.log('PASS: same order and position IDs through four supplements and back');

const {readFileSync}=await import('node:fs');
const orders=readFileSync(new URL('../../core/inventory/orders.js',import.meta.url),'utf8');
const service=readFileSync(new URL('../../core/inventory/service.js',import.meta.url),'utf8');
assert.doesNotMatch(orders+service,/openLegacyTransfer|transferMissingOrderLines|order-selection-undo|\/undo-defer|\/defer`/);
assert.match(orders,/patchInventoryOrderLineAvailability\(orderId,orderListChanges/);
const {planOrderDisposition}=await import('../../backend/inventory/order-disposition.mjs');
assert.throws(()=>planOrderDisposition({stage:'before-payment'}),/Неизвестный этап/);
assert.throws(()=>planOrderDisposition({stage:'undo',order:{status:'formed'}}),/Неизвестный этап/);
