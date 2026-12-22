import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const segment=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a))).replace(/^export /gm,'');
const actualDelete=segment(read('core/record/service.js'),'export async function deleteRecord(','export function moveRecord');
const actualData=segment(read('core/record/data.js'),'export function applyConfirmedRecordDeletion','export function deleteRecordRow');
const actualFinance=segment(read('core/finance/data.js'),'export function applyConfirmedFinanceRecordDeletion','export function readFinanceState');
const factory=Function('assert',`
const normalizeId=v=>String(v||''),clone=structuredClone;
let recordRowsState=[{id:'paid',person:{key:'p'},date:'2026-01-05'},{id:'other'}];
let eventRowsState=[{recordId:'paid'},{recordId:'other'}];
const deletingRecordIds=new Map(),notices=[],calls=[];
let token='auth',epoch=1,marked=false,outcome='reject',failRefresh=false,stockHold=null,releaseStock=null;
const getRecord=id=>recordRowsState.find(r=>r.id===id),getAuthToken=()=>token,getBusinessSessionEpoch=()=>epoch,isBusinessServerReady=()=>true;
const flushBusinessPersistence=async()=>{};
const beginBusinessMutation=()=>{assert.equal(marked,false);marked=true;return Object.assign(()=>{marked=false},{isCurrent:()=>marked});};
const apiRequest=async(route,opts)=>{assert.equal(marked,true);calls.push([route,opts.method]);return outcome;};
const ack={recordId:'paid',deleted:1,deletedEvents:1,deletedFinanceOperations:1,deletedSettlements:1,preservedNotes:1,affectedPersonKeys:['p'],affectedDepositIds:['d']};
const responseJson=async response=>{if(response==='reject')throw Error('rejected');return response==='malformed'?{deleted:1}:ack;};
const notify=(...xs)=>notices.push(xs);
const refreshRecordsFromServer=async opts=>{assert.equal(marked,false);assert.equal(opts.mustBeAbsent,'paid');assert.equal(getRecord('paid'),undefined);calls.push('record refresh');};
const finance={invalidateFinanceReadRevision:id=>{assert.equal(id,'paid');calls.push('finance invalidated');},refreshFinanceState:async opts=>{assert.equal(opts.mustBeAbsentRecordId,'paid');calls.push('finance refresh');if(failRefresh)throw Error('offline');}};
const deposit={invalidateDepositReadRevision(){calls.push('deposit invalidated');},listPersonDeposits:async key=>calls.push('deposit '+key)};
const account={invalidatePersonalAccountReadRevision(){calls.push('account invalidated');},loadPersonalAccount:async key=>calls.push('account '+key)};
const inventory={invalidateInventoryNavigationCache(){calls.push('inventory invalidated');},loadInventory:async opts=>{assert.equal(opts.force,true);calls.push('stock refresh');await stockHold;}};
const notes={refreshNotesFromServer:async opts=>{assert.deepEqual(opts,{preservedRecordId:'paid',preservedCount:1});calls.push('note refresh');}};
const modules={'../finance/service.js':finance,'../loyalty/deposit/data.js':deposit,'../loyalty/personal-account/data.js':account,'../inventory/service.js':inventory,'../note/index.js':notes};
const load=async path=>modules[path];
${actualData}
${actualDelete.replaceAll('import(','load(')}
return {deleteRecord, rows:()=>clone(recordRowsState),events:()=>clone(eventRowsState),calls,notices,set:v=>outcome=v,offline:()=>failRefresh=true,holdStock:()=>{stockHold=new Promise(resolve=>releaseStock=resolve);},releaseStock:()=>releaseStock()};`);
const sut=factory(assert);
for(const response of ['reject','malformed']) {
  sut.set(response);await assert.rejects(sut.deleteRecord('paid'));
  assert.deepEqual(sut.rows().map(r=>r.id),['paid','other']);
  assert.deepEqual(sut.events().map(r=>r.recordId),['paid','other']);
  assert.equal(sut.notices.length,0);
}
sut.set('ok');sut.offline();const receipt=await sut.deleteRecord('paid');
assert.equal(receipt.refreshPending,true);assert.equal(receipt.sessionCurrent,true);
assert.deepEqual(sut.rows().map(r=>r.id),['other']);assert.deepEqual(sut.events().map(r=>r.recordId),['other']);
assert.deepEqual(sut.calls.filter(Array.isArray),Array.from({length:3},()=>['/business-state/records/paid','DELETE']));
for(const label of ['record refresh','finance refresh','note refresh','stock refresh','deposit p','account p'])assert.ok(sut.calls.includes(label),label);
// A slow secondary warehouse GET must not hold the confirmed deletion modal open.
const slow=factory(assert);slow.set('ok');slow.holdStock();
let receiptSeen,finished=false;
const seen=new Promise(resolve=>{receiptSeen=resolve;});
const deletion=slow.deleteRecord('paid',{onConfirmed:ack=>{
  assert.equal(ack.recordId,'paid');
  assert.deepEqual(slow.rows().map(r=>r.id),['other']);
  for(const label of ['finance invalidated','deposit invalidated','account invalidated','inventory invalidated'])assert.ok(slow.calls.includes(label),label);
  receiptSeen();
}}).then(value=>{finished=true;return value;});
await seen;
assert.equal(finished,false);
for(const label of ['deposit p','account p','stock refresh'])assert.ok(slow.calls.includes(label),label);
slow.releaseStock();
assert.equal((await deletion).refreshPending,false);
assert.equal(slow.calls.filter(Array.isArray).length,1);
console.log('PASS confirmed modal-ready receipt precedes delayed secondary GET, invalidations precede confirmation, independent reads start concurrently');
const finance=Function(`
let financeState={operations:[{operationId:'payment',source:{type:'record',id:'paid'}},{operationId:'fund',source:{type:'deposit',id:'d'}},{operationId:'other',source:{type:'record',id:'other'}}],settlements:[{source:{type:'record',id:'paid'}},{source:{type:'record',id:'other'}}],ledger:[{operationId:'payment'},{operationId:'fund',source:{type:'record',id:'paid'}},{operationId:'other'}]};
const readFinanceState=()=>structuredClone(financeState);
${actualFinance}
return applyConfirmedFinanceRecordDeletion('paid');`)();
assert.deepEqual(finance.operations.map(r=>r.operationId),['fund','other']);
assert.deepEqual(finance.ledger.map(r=>r.operationId),['fund','other']);
assert.equal(finance.settlements.length,1);
console.log('PASS paid record authoritative single-delete acknowledgement, reject/partial response, refresh failure and independent finance preservation');
