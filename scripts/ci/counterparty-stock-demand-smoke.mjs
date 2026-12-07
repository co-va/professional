import assert from 'node:assert/strict';
import {inventoryPurchaseStockLabels} from '../../core/inventory/completeness.js';
import {inventoryThresholdStockFactor, inventoryStockBalanceInThresholdUnits} from '../../core/inventory/stock-threshold.js';
import {applyInventorySnapshot, inventoryOrderSuggestions} from '../../core/inventory/data.js';
import {stockIdentifierPairs} from '../../core/inventory/stock-identity.js';
assert.deepEqual(inventoryPurchaseStockLabels(null),{balance:'—',minimum:'—',target:'—',thresholdBalance:'—'});
const labels=inventoryPurchaseStockLabels({unit:'г',balance:157,minStock:1,targetStock:3,thresholdUnit:'шт.',packageQuantity:100,balanceInThresholdUnit:999});
assert.equal(labels.balance,'157 г');assert.equal(labels.minimum,'1 шт.');assert.equal(labels.target,'3 шт.');assert.equal(labels.thresholdBalance,'1,57 шт.');
assert.equal(inventoryPurchaseStockLabels({unit:'шт.',balance:0,minStock:0,targetStock:null}).minimum,'0 шт.');
assert.equal(inventoryPurchaseStockLabels({unit:'шт.',balance:0,minStock:0,targetStock:null}).target,'—');
const cases = [
  [{unit:'г',balance:157,grossWeight:108,tareWeight:8,containerCount:4},100,1.57],
  [{unit:'г',balance:80,receiptUnit:'мл',nominalUnit:'мл',nominalQuantity:100,packageQuantity:80},0.8,100],
  [{unit:'г',balance:250,thresholdUnit:'кг'},1000,0.25],
  [{unit:'шт.',balance:12,thresholdUnit:'пара',conversionRules:[{unit:'пары',stockPerUnit:2}]},2,6],
  [{unit:'шт.',balance:20,receiptUnit:'уп.',packageQuantity:100},100,0.2],
  [{unit:'г',balance:25,receiptUnit:'мл',nominalUnit:'мл',nominalQuantity:100,containerCount:4},null,null],
  [{unit:'г',balance:0},null,0],
  [{unit:'г',balance:-5,packageQuantity:85},85,null],
];
for (const [facts,factor,balance] of cases) {
  const item={...facts,balanceInThresholdUnit:999,thresholdStockFactor:999};
  assert.equal(inventoryThresholdStockFactor(item),factor);
  assert.equal(inventoryStockBalanceInThresholdUnits(item),balance);
}
assert.equal(inventoryStockBalanceInThresholdUnits({unit:'г',balance:null}),null);
globalThis.window={dispatchEvent(){}};
applyInventorySnapshot({items:[
  {itemId:'grams',unit:'г',balance:157,packageQuantity:100,minStock:1,targetStock:3,thresholdStockFactor:999,balanceInThresholdUnit:999},
  {itemId:'pieces',unit:'шт.',balance:20,thresholdUnit:'уп.',packageQuantity:100,minStock:1.05,targetStock:2},
  {itemId:'unconverted',unit:'г',balance:0,minStock:1},
]});
assert.deepEqual(inventoryOrderSuggestions().map(({itemId,suggestedQuantity})=>[itemId,suggestedQuantity]),[['grams',143],['pieces',180]]);
assert.deepEqual(inventoryOrderSuggestions('minimum').map(({itemId})=>itemId),['pieces']);
delete globalThis.window;
console.log('PASS: confirmed stock balance and thresholds retain separate units, null and zero');

// Actual save and intake paths on a synthetic account.
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../core/inventory/counterparties.js',import.meta.url),'utf8');
const segment=(a,b)=>{const lo=source.indexOf(a),hi=source.indexOf(b,lo+1);assert.ok(lo>=0&&hi>lo);return source.slice(lo,hi);};
const helper=segment('function stockSupplierCatalogPatchValue(', 'function stockSupplierTable(');
const writes=[];
const catalogRows=new Map([['a',{id:'a',name:'Оригинал',shortName:'',unit:'',packageQuantity:null}]]);
const save=new Function('getAuthToken','urlId','json',helper+'\nreturn saveStockSupplierCatalogEdits;')(()=> 'session',String,async(path,req)=>{
  writes.push({path,...req});
  return {...catalogRows.get('a'),...req.body};
});
const edits=new Map([['a',{shortName:'Кр-1N'}]]);
await save({id:'c'},edits,catalogRows);
assert.deepEqual(writes,[{path:'/c/catalog/a',method:'PUT',body:{shortName:'Кр-1N'}}]);
assert.equal(catalogRows.get('a').name,'Оригинал');
assert.equal(catalogRows.get('a').unit,'');
assert.equal(edits.size,0);
edits.set('a',{unit:'уп.'});await save({id:'c'},edits,catalogRows);
assert.deepEqual(writes[1].body,{unit:'уп.'});
edits.set('a',{packageQuantity:'3'});await save({id:'c'},edits,catalogRows);
assert.deepEqual(writes[2].body,{packageQuantity:3});
assert.equal(catalogRows.get('a').shortName,'Кр-1N');
assert.equal(catalogRows.get('a').packageQuantity,3);
const stock=[], created=[];
const intakeSource=segment('function stockSupplierOrderQuantity(', 'function stockSupplierLineTotal(')+segment('function stockSupplierUnit(', 'function groupStockSupplierTable(');
const knownFields=new Function(segment('function stockSupplierUnit(', 'async function applyStockSupplierSelection(')+'\nreturn {catalogStockDefaults,catalogStockManufacturer};')();
assert.deepEqual(knownFields.catalogStockDefaults({name:'CHI 4N',brand:'CHI',manufacturer:'',supplierSku:'CHI-4N',barcode:'000123',unit:'уп.',packageQuantity:5}),{name:'CHI 4N',catalogName:'CHI 4N',manufacturer:'CHI',sku:'CHI-4N',barcode:'000123',receiptUnit:'уп.',packageQuantity:5});
assert.equal(knownFields.catalogStockManufacturer({brand:'  ',manufacturer:'CHI'}),'CHI');
assert.equal(knownFields.catalogStockManufacturer({brand:'',manufacturer:''}),'');
assert.ok(!Object.hasOwn(knownFields.catalogStockDefaults({brand:'CHI',category:'Красители',productType:'Краска'}),'category'),'Supplier category must not become stock group automatically');
const intake=new Function('getAuthToken','loadInventory','json','urlId','getInventoryItems','supplierMatchKey','supplierEffectivePrice','crypto','createInventoryItem','confirmSupplierCatalogLink','updateInventoryItem','getInventoryOrders','createInventoryPurchaseOrder','stockIdentifierPairs',intakeSource+'\nreturn applyStockSupplierSelection;')(
  ()=> 'session',async()=>{},async()=>({statuses:[{catalogItemId:'a',status:'unlinked'}]}),String,()=>stock,v=>String(v||'').toLowerCase(),()=>null,{randomUUID:()=> 'item'},
  async value=>{created.push(value);stock.push({...value,supplierOffers:[]});},
  async (company,row,itemId)=>{const item=stock.find(x=>x.itemId===itemId);item.supplierOffers.push({counterpartyId:company.id,catalogItemId:row.id,offerId:'offer'});return item;},
  async()=>{throw Error('Unexpected rename');},()=>[],async()=>{throw Error('Unexpected purchase order');},stockIdentifierPairs);
await intake({id:'c',name:'Поставщик'},[{id:'a',name:'Оригинал',shortName:'Кр-1N',brand:'CHI',manufacturer:'',unit:'',packageQuantity:null}],new Map(),new Map(),()=>{},()=>{throw Error('Unexpected order');});
assert.equal(created.length,1);assert.equal(created[0].name,'Кр-1N');assert.equal(created[0].unit,'шт.');assert.equal(created[0].packageQuantity,null);assert.equal(created[0].quantity,0);assert.equal(created[0].manufacturer,'CHI','Catalog brand must not disappear during stock intake');
console.log('PASS: independent catalog edits, no stock side effects, new stock card defaults blank unit to pieces');

const linked=new Map([['a',{code:'CHI-10G'}]]);
const linkBatch=new Function('getAuthToken','urlId','json',helper+'\nreturn saveStockSupplierCatalogEdits;')(()=> 'session',String,async(path,req)=>{
  assert.equal(path,'/c/catalog/link-codes');
  assert.deepEqual(req.body,{links:[{rowId:'a',code:'CHI-10G'}]});
  return {links:[{rowId:'a',code:'CHI-10G',itemId:'item',offerId:'offer'}]};
});
assert.equal((await linkBatch({id:'c'},linked,catalogRows))[0].itemId,'item');
assert.equal(linked.size,0);
console.log('PASS: code editor uses atomic Core catalog link and verifies acknowledgement');
const tableSource=segment('const STOCK_SUPPLIER_COLUMNS','function openStockSupplierInfo');
const renderTable=new Function('getInventoryItems','inventoryTable','escapeHtml','compactCheck','field','select','inventoryRowButton','inventoryPurchaseStockLabels','money','supplierEffectivePrice',tableSource+'\nreturn stockSupplierTable;')(()=>stock,(rows,cols)=>cols.map(c=>({key:c.key,html:c.render(rows[0])})),String,()=>'',()=>'',()=>'',(label,attr,id)=>'<button '+attr+'="'+id+'">'+label+'</button>',inventoryPurchaseStockLabels,String,()=>null);
const linkedStatus=new Map([['a',{status:'linked',itemId:'item',code:'',shortName:'Кр-1N'}]]);
const rendered=renderTable({},new Map([['',[{id:'a',name:'Different supplier name',shortName:'Wrong short name',supplierSku:'A'}]]]),new Set(),new Set(['a']),new Map(),linkedStatus,new Map(),{shortName:true,sku:true,code:true});
assert.match(rendered.find(c=>c.key==='shortName').html,/data-company-linked-stock="a"/);
assert.match(rendered.find(c=>c.key==='shortName').html,/CHI · Кр-1N/);
assert.doesNotMatch(rendered.find(c=>c.key==='shortName').html,/Wrong short name/);
assert.match(rendered.find(c=>c.key==='sku').html,/data-company-linked-stock="a"/);
console.log('PASS: linked stock title and indicator expose exact stored identity even without personal code');


// Catalog intake appends a row to the manufacturer; grouped dragging must
// remove it and insert it, never reuse the sparse group's old rank slots.
const stockOrderSource=readFileSync(new URL('../../core/inventory/inventory.js',import.meta.url),'utf8');
const insertSource=stockOrderSource.slice(stockOrderSource.indexOf('function stockTableInsertOrder('),stockOrderSource.indexOf('function stockTablePatch('));
const insertOrder=new Function(insertSource+'\nreturn stockTableInsertOrder;')();
const fullOrder=Array.from({length:247},(_,i)=>String(i+1));
const creamOrder=[...fullOrder.slice(0,91),'247'];
const movedCream=['1','2','247',...fullOrder.slice(2,91)];
const moved=insertOrder(fullOrder,movedCream,creamOrder,()=> 'cream',{movedId:'247',targetId:'3',before:true});
assert.equal(moved.indexOf('247')+1,3);
assert.equal(moved.indexOf('91')+1,92);
assert.equal(moved.at(-1),'246');
assert.deepEqual(moved.filter(id=>id!=='247'),fullOrder.filter(id=>id!=='247'));
const back=insertOrder(moved,creamOrder,movedCream,()=> 'cream',{movedId:'247',targetId:'91',before:false});
assert.equal(back.indexOf('247')+1,92);
assert.deepEqual(back.filter(id=>id!=='247'),fullOrder.filter(id=>id!=='247'));
assert.throws(()=>insertOrder(fullOrder,movedCream,creamOrder,id=>id==='247'?'other':'cream',{movedId:'247',targetId:'3',before:true}),/другую группу/);
console.log('PASS: grouped catalog intake rank 247 to 3 shifts all intervening stock ranks, preserving other products');

{
/* Stock intake must hide every existing identity, even with zero balance. */
const intakeSource=source.slice(source.indexOf('function stockIntakeBrandMatches('),source.indexOf('async function stockIntakeStatuses('));
const intakeFilter=new Function('catalogStockManufacturer','supplierMatchKey','stockIdentifierPairs',intakeSource+'\nreturn stockIntakeAvailableRows;')(row=>String(row.brand||row.manufacturer||'').trim(),value=>String(value||'').trim().toUpperCase(),stockIdentifierPairs);
const intakeRows=[{id:'new',brand:'CHI',supplierSku:'NEW'},{id:'other',brand:'Other'},{id:'linked',brand:'CHI'},{id:'matched',brand:'CHI'},{id:'conflict',brand:'CHI'},{id:'sku',brand:'CHI',supplierSku:'A'},{id:'barcode',brand:'CHI',barcode:'123'},{id:'local-link',brand:'CHI'},{id:'unknown',brand:'CHI'}];
const intakeStatuses=new Map(intakeRows.slice(0,-1).map(row=>[row.id,{status:({linked:'linked',matched:'matched',conflict:'conflict'})[row.id]||'unlinked'}]));
const intakeStock=[{balance:0,sku:'a',identifierPairs:[{barcode:'123'}],supplierOffers:[{counterpartyId:'supplier',catalogItemId:'local-link'}]}];
assert.deepEqual(intakeFilter({id:'supplier'},intakeRows,intakeStatuses,intakeStock,'CHI').map(row=>row.id),['new']);
assert.deepEqual(intakeFilter({id:'supplier'},intakeRows,intakeStatuses,intakeStock).map(row=>row.id),['new','other']);
assert.deepEqual(intakeFilter({id:'supplier'},intakeRows,intakeStatuses,[...intakeStock,{balance:0,sku:'NEW'}],'CHI'),[]);
console.log('PASS: scoped stock intake hides linked, matched, conflicting, unknown and existing zero-balance identities');

}
