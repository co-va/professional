import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('core/inventory/service.js', 'utf8');
const ui = readFileSync('core/inventory/inventory.js', 'utf8');
const editor = readFileSync('core/inventory/stock-item-editor.js', 'utf8');
const body = source.replace(/^import [^\n]+\n/gm, '').replace(/^export /gm, '');
const makeService = new Function('apiRequest', 'applyInventorySnapshot', 'getInventoryItem', 'getAuthToken', 'getInventorySnapshot',
  body + '\nreturn {updateInventoryItem, reorderInventoryItems, createInventoryMovement, loadInventory};');

let response = null;
let activeToken = 'test-session';
let refreshed = 0;
let editedPosition = 0;
const service = makeService(
  async (path, options) => {
    assert.equal(options.method || 'GET', path === '/inventory' ? 'GET' : path.endsWith('/reorder') || path.endsWith('/movements') ? 'POST' : 'PUT');
    if(response.changeSession) activeToken='new-session';
    return {ok: response.ok, status:response.status, json:async()=>typeof response.payload==='function'?response.payload(JSON.parse(options.body)):response.payload};
  },
  payload => {refreshed++; return payload;},
  itemId => ({itemId, position:editedPosition}),
  () => activeToken,
  () => ({items:[{itemId:'session-current'}]}),
);

response = {ok:false,status:404,payload:{message:'Cannot POST /inventory/items/reorder'}};
await assert.rejects(() => service.reorderInventoryItems('CHI',['a','b']),
  /Сервер склада ещё не обновлён\. Порядок не сохранён/);
assert.equal(refreshed,0, 'HTTP 404 never changes inventory snapshot');

response = {ok:true,status:200,payload:{items:[{itemId:'x',name:'shade'}]}};
await assert.rejects(() => service.updateInventoryItem('x',{position:4}),
  /Номер не сохранился\. Сервер склада ещё не обновлён/);
assert.equal(refreshed,0,'Server ignoring number does not lead to false-success refresh');

response = {ok:true,status:200,payload:{items:[{itemId:'x',position:4}]}};
await service.updateInventoryItem('x',{position:4});
assert.equal(refreshed,1,'Server-acknowledged number change updates state');

response = {ok:true,status:200,payload:{items:[
  {itemId:'a',manufacturer:'CHI',position:1},
  {itemId:'b',manufacturer:'CHI',position:2},
]}};
await service.reorderInventoryItems('CHI',['a','b']);
assert.equal(refreshed,2,'Verified reorder response refreshes the state once');

response = {ok:true,status:200,payload:{items:[{itemId:'a',manufacturer:'CHI',position:1}]}};
await assert.rejects(()=>service.reorderInventoryItems('CHI',['a','b']),
  /Сервер не подтвердил непрерывный порядок производителя/);
assert.equal(refreshed,2,'Incomplete reorder response is not accepted');
const count = {kind:'ADJUSTMENT',sourceType:'inventory-count',lines:[{itemId:'x',quantity:-120,expectedQuantity:120,actualQuantity:0,expectedContainerCount:2,actualContainerCount:0}]};
for(const payload of [{},{items:[{itemId:'x',balance:120}],movements:[]}, request=>({items:[{itemId:'x',balance:5}],movements:[{movementId:request.movementId,kind:request.kind,sourceType:request.sourceType,status:'completed',lines:[{...request.lines[0],direction:'OUT',quantity:120,actualQuantity:5}]}]})]){
  response={ok:true,status:200,payload};
  await assert.rejects(()=>service.createInventoryMovement(count),/Сервер не подтвердил документ инвентаризации/);
  assert.equal(refreshed,2,'Unconfirmed stocktake cannot erase or replace local snapshot');
}
response={ok:true,status:200,payload:request=>({items:[{itemId:'x',balance:0}],movements:[{movementId:request.movementId,kind:request.kind,sourceType:request.sourceType,status:'completed',lines:[{...request.lines[0],direction:'OUT',quantity:120}]}]})};
await service.createInventoryMovement(count);
assert.equal(refreshed,3,'Only exact acknowledged stocktake updates state');
response={ok:true,status:200,changeSession:true,payload:{items:[{itemId:'x',name:'other session'}]}};
await assert.rejects(()=>service.updateInventoryItem('x',{name:'old session'}),/Сеанс изменился/);
assert.equal(refreshed,3,'Previous-session write cannot publish success or refresh a current session');
activeToken='test-session';
response={ok:true,status:200,payload:{}};
await assert.rejects(()=>service.loadInventory(),/Сервер не вернул данные склада/);
assert.equal(refreshed,3,'Malformed read cannot clear the current inventory');
response={ok:true,status:200,payload:{items:[]}};
await service.loadInventory();
assert.equal(refreshed,4,'A confirmed empty inventory remains valid');
response={ok:true,status:200,changeSession:true,payload:{items:[{itemId:'old-session'}]}};
assert.deepEqual(await service.loadInventory(),{items:[{itemId:'session-current'}]});
assert.equal(refreshed,4,'Previous-session read cannot replace the current snapshot');
activeToken='test-session';
for (const line of [
  {itemId:'x',quantity:10,expectedQuantity:0,actualQuantity:10},
  {itemId:'x',quantity:120,expectedQuantity:-120,actualQuantity:0},
  {itemId:'x',quantity:0,expectedQuantity:20,actualQuantity:20,expectedContainerCount:1,actualContainerCount:2},
]) {
  const prior=refreshed;
  response={ok:true,status:200,payload:request=>({items:[{itemId:'x',balance:line.actualQuantity}],movements:[{
    movementId:request.movementId,kind:request.kind,sourceType:request.sourceType,status:'completed',
    lines:[{...request.lines[0],direction:line.quantity<0?'OUT':'IN',quantity:Math.abs(line.quantity)}]
  }]})};
  await service.createInventoryMovement({...count,lines:[line]});
  assert.equal(refreshed,prior+1,'Stocktake acknowledges exact zero-to-positive, negative-book and count-only changes');
}
console.log('PASS: complete stocktake acknowledgement, valid empty warehouse and no cross-session inventory writes');



assert.match(editor, /data-stock-position-error hidden role="alert"/,
  'Save errors are visible in the existing Q instead of being dismissed');
assert.match(editor, /notice\.hidden = false/, 'Save error is persisted until user edits');
assert.match(ui, /listHost\.prepend\(message\)/,
  'Reorder errors remain visible within the current Z without new modal');
assert.doesNotMatch(ui, /onError: \(error\) => openNotice/,
  'Reorder failures no longer rely on a transient modal');
console.log('PASS: old API 404, ignored PUT position, verified saves, durable errors, no false successes');
