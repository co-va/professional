import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planPhysicalMovement } from '../../backend/inventory/physical-movement-plan.mjs';

// A stocktake can recover a negative book balance. The database compares
// expectedQuantity to the signed ledger before writing the movement.
const bookBalance = -120;
const physicalInput = {kind:'ADJUSTMENT',rows:[{itemId:'audit',quantity:120,expectedQuantity:bookBalance,
  actualQuantity:0,expectedContainerCount:null,actualContainerCount:0}],items:[{itemId:'audit',unit:'г',containerCount:null}]};
const [recount] = planPhysicalMovement(physicalInput).lines;
assert.equal(recount.expectedQuantity,bookBalance,'Preserve the expected signed ledger balance for the transaction guard');
assert.equal(bookBalance + recount.quantity,0);
assert.deepEqual([recount.direction,recount.actualQuantity,recount.nextContainers],['IN',0,0]);
assert.throws(()=>planPhysicalMovement({...physicalInput,rows:[{...physicalInput.rows[0],expectedQuantity:'invalid'}]}),
  /Некорректный учётный остаток/);


import {canonicalInventoryUnit,movementDocumentUnit,receiptDocumentQuantity,writeOffDocumentLine} from '../../core/inventory/stock-movement-quantity.js';
const inventory=readFileSync('core/inventory/inventory.js','utf8');
const range=(start,end)=>{
  const a=inventory.indexOf(start),b=inventory.indexOf(end,a);
  assert.ok(a>=0&&b>a,'Missing current shared owner: '+start);
  return inventory.slice(a,b);
};
const doc=range('function openMovementDocument(','function openMovementEditor(');
assert.equal((inventory.match(/function openMovementDocument\(/g)||[]).length,1);
assert.doesNotMatch(inventory,/function openMovementKind\(|function openDesktopMovementDocument\(|function openInventoryAuditSelection\(|data-inventory-movement-next/);
assert.match(inventory,/openMovementOperations\(event.currentTarget,root,refresh\)/,'Plus delegates to the single operation menu');
assert.match(doc,/variant:'q'/);
assert.match(doc,/mobileCatalogTable\(rendered,'data-movement-mobile-list'/);
assert.match(doc,/openMovementItemPicker\(layer,\{kind:actualKind/);
assert.match(doc,/mountStockDocumentQuery\(layer,\{desktop,searchData:'data-movement-document-search'/);
assert.match(doc,/openInventoryItemFilters\(anchor,mobileFilters,mobileValues/);
assert.match(doc,/inventoryDesktopSort\(event.currentTarget,stockSortOptions\('items'\)/);
assert.match(doc,/visibleIds.has\(String\(item.itemId\)\)\|\|activeRows\(\).has/,'Selected draft survives filter');
assert.match(doc,/selectMobile\(id,check.checked\)/);
assert.match(doc,/bindMovementSubmit\(\{form,saveButton:save/);
assert.doesNotMatch(doc,/name:'movementKind'|syncDirection/,'Type is selected before entering a document');

const routeCode=range('function movementOperationChoices(','function renderMovements(');
function routes(allowed=true){
  const calls=[],controls=[];
  let closed=false;
  const root={},anchor={},refresh=()=>{};
  const deps={
    canUseCapability:()=>allowed,
    movementTitle:({kind})=>kind,
    button:(label,{data})=>{controls.push({dataset:{movementOperation:label},addEventListener(_,fn){this.select=fn;}});return data;},
    modal:(content,options)=>{assert.equal(options.variant,'x');return content;},
    mountModal:(target)=>{assert.equal(target,anchor);return {querySelectorAll:()=>controls,v2Close:()=>{closed=true;}};},
    openInventoryTransfer:fn=>{assert.equal(fn,refresh);calls.push('TRANSFER');},
    openStockTableAudit:(target,options)=>{assert.equal(target,root);assert.equal(options.scope,'total');assert.equal(options.onSaved,refresh);calls.push('ADJUSTMENT');},
    openMovementEditor:(target,id,kind,options)=>{assert.equal(target,root);assert.equal(id,'');assert.equal(options.onSaved,refresh);calls.push(kind);},
    INVENTORY_TOTAL_SCOPE:'total'
  };
  new Function('deps','const {'+Object.keys(deps).join(',')+'}=deps;'+routeCode+';return openMovementOperations;')(deps)(anchor,root,refresh);
  const expected=['RECEIPT','CONSUMPTION','TRANSFER','WRITE_OFF',...(allowed?['ADJUSTMENT']:[])];
  assert.deepEqual(controls.map(c=>c.dataset.movementOperation),expected);
  for(const control of controls){closed=false;control.select();assert.equal(closed,true,'Menu closes before selected operation');}
  assert.deepEqual(calls,expected);
}
routes();routes(false);

const submitCode=range('function bindMovementSubmit(','// One desktop movement document.');
async function run(kind,{quantity='7',unit=kind==='RECEIPT'?'шт.':'г',containers='',receipt='2',expense='37',warehouse='primary',canConsume=true,selected=true,correcting=false,fail=false}={}){
  const item={itemId:'A',name:'Краска',unit:'г',receiptUnit:'шт.',consumeUnit:kind==='CONSUMPTION'?unit:'г',packageQuantity:85,tareWeight:15,grossWeight:100,canConsume};
  const calls=[],busy=[],errorHost={textContent:''},saveButton={disabled:false};
  const movement=correcting?{movementId:'old'}:null;
  const row={dataset:{itemId:'A',quantityUnit:unit,rowDirection:''},querySelector:selector=>({value:selector.includes('writeoff-receipt')?receipt:selector.includes('writeoff-expense')?expense:selector.includes('quantity')?quantity:containers})};
  const form={addEventListener(name,fn){assert.equal(name,'submit');this.submit=fn;},querySelectorAll:()=>selected?[row]:[]};
  const deps={
    movementDocumentUnit,canonicalInventoryUnit,receiptDocumentQuantity,writeOffDocumentLine,movementUnitLabel:canonicalInventoryUnit,
    getInventoryItem:id=>id==='A'?item:null,
    inventoryPackPieceCount:()=>1,
    isWeighedInventoryItem:x=>x.unit==='г',
    FormData:class{get(name){return {note:'Тест',supplier:'Поставщик',storageLocationId:warehouse,occurredDate:'2026-11-24'}[name]||'';}},
    inventoryLocations:()=>[{locationId:'primary'}],
    inventoryOccurredAt:date=>date==='2026-11-24'?'2026-11-24T12:00:00.000Z':null,
    createInventoryMovement:async value=>{if(fail)throw Error('Network failed');calls.push(value);},
    correctInventoryMovement:async(id,value)=>calls.push({id,...value}),
    renderMovements:()=>{throw Error('Explicit onSaved must own refresh');}
  };
  const bind=new Function('deps','const {'+Object.keys(deps).join(',')+'}=deps;'+submitCode+';return bindMovementSubmit;')(deps);
  let closed=0,refreshed=0,prevented=0;
  bind({form,saveButton,errorHost,root:{},movement,record:null,movementRequestId:'unique-request',getKind:()=>kind,close:()=>closed++,onSaved:()=>refreshed++,setBusy:x=>busy.push(x)});
  await form.submit({preventDefault:()=>prevented++});
  assert.equal(prevented,1);
  return {calls,busy,error:errorHost.textContent,closed,refreshed,saveButton};
}
for(const kind of ['RECEIPT','CONSUMPTION','WRITE_OFF']){
  const result=await run(kind);
  assert.equal(result.error,'',kind);
  assert.equal(result.calls.length,1,kind);
  const created=result.calls[0];
  assert.equal(created.kind,kind);
  assert.equal(created.movementId,'unique-request');
  assert.equal(created.sourceType,'manual');
  assert.equal(created.occurredAt,'2026-11-24T12:00:00.000Z');
  assert.equal(created.lines.length,1);
  const line=created.lines[0];
  assert.equal(line.itemId,'A');
  assert.equal(line.quantity,7);
  assert.equal(line.storageLocationId,'primary');
  if(kind==='CONSUMPTION')assert.equal(line.containerDelta,undefined,'Ordinary grams do not count physical tubes');
  else assert.equal(line.containerDelta,kind==='RECEIPT'?7:kind==='WRITE_OFF'?-2:2);
  if(kind==='RECEIPT'){assert.equal(line.quantityUnit,'шт.');assert.equal(created.supplier,'Поставщик');}
  else assert.equal(line.quantityUnit,undefined);
  assert.equal(result.closed,1);assert.equal(result.refreshed,1);
}
const whole=await run('CONSUMPTION',{quantity:'2',unit:'шт.'});
assert.deepEqual(whole.calls[0].lines[0],{itemId:'A',quantity:2,quantityUnit:'шт.',containerDelta:-2,storageLocationId:'primary'});
for(const [kind,options] of [['CONSUMPTION',{quantity:''}],['CONSUMPTION',{quantity:'-1'}],['CONSUMPTION',{canConsume:false}],['CONSUMPTION',{selected:false}],['RECEIPT',{quantity:'1.5'}],['WRITE_OFF',{receipt:'1.5'}],['CONSUMPTION',{warehouse:'unknown'}]]){
  const result=await run(kind,options);
  assert.equal(result.calls.length,0);assert.ok(result.error);assert.equal(result.closed,0);
}
const failed=await run('RECEIPT',{fail:true});
assert.equal(failed.error,'Network failed');assert.equal(failed.saveButton.disabled,false);assert.deepEqual(failed.busy,[true,false]);assert.equal(failed.closed,0);
const correction=await run('CONSUMPTION',{correcting:true});
assert.equal(correction.calls[0].id,'old');assert.equal(correction.calls[0].lines[0].quantity,7);assert.equal(correction.calls[0].lines[0].storageLocationId,undefined);
console.log('PASS: operation menu dispatch, one shared document, real submit of three standalone movement kinds, units, validation, error recovery and correction');

