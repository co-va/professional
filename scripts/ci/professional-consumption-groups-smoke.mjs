import assert from 'node:assert/strict';
import {planRecordConsumption} from '../../backend/inventory/record-consumption.mjs';
import {projectConsumptionGroups} from '../../backend/inventory/consumption-group-plan.mjs';

const shampoo={groupId:'shampoo',name:'Шампуни',unit:'г',itemIds:['a','b']};
const dye={groupId:'dye',name:'Краситель',unit:'г',itemIds:['c']};
const products=[{itemId:'a',unit:'г',balance:600,unitCostPeriods:[{effectiveFrom:'2026-01-01',unitCost:2}]},
  {itemId:'b',unit:'г',balance:400,unitCostPeriods:[{effectiveFrom:'2026-01-01',unitCost:3}]},
  {itemId:'c',unit:'г',balance:100,unitCostPeriods:[{effectiveFrom:'2026-01-01',unitCost:5}]}];
const facts={record:{id:'ci',date:'2026-02-01',from:'12:00',procedures:[{id:'cut'},{id:'colour'}]},
  timeZone:'Europe/Moscow',stockVersion:'fixture',items:products,movements:[],
  consumptionGroups:[shampoo,dye],consumptionGroupStock:products,procedureGroupNorms:[
    {procedureId:'colour',norms:[{groupId:'shampoo',unit:'г',quantity:6},{groupId:'dye',unit:'г',quantity:50}]},
    {procedureId:'cut',norms:[{groupId:'shampoo',unit:'г',quantity:120}]}]};
const line=(procedureId,itemId,quantity,extra={})=>({procedureId,groups:[{items:[{itemId,quantity,unit:'г',...extra}]}]});
const plan=(templates,phase='posted',f=facts)=>planRecordConsumption(f,{templates},{phase});
const one=plan([line('colour','c',20)]);
assert.deepEqual(one.movements.map(m=>[m.procedureKey,m.lines.map(l=>[l.itemId,l.quantity])]),[['colour',[['c',20]]]]);
assert.deepEqual(one.recipe.consumptionGroupExpenses.map(g=>[g.procedureId,g.groupId,g.quantity,g.unitCost,g.amount]),
  [['cut','shampoo',120,2.4,288]]);
assert.equal(plan([line('colour','c',20),line('cut','a',null,{used:true})]).recipe.consumptionGroupExpenses.length,0);
assert.deepEqual(plan([],'draft').recipe.consumptionGroupExpenses,[]);
assert.equal(plan([], 'reverse').recipe,null);
assert.equal(plan([], 'posted').recipe.posted,true);
const repeated=plan([line('colour','c',20)],'posted',{...facts,record:{...facts.record,consumptionGroupExpenses:one.recipe.consumptionGroupExpenses},
  procedureGroupNorms:facts.procedureGroupNorms.map(p=>({...p,norms:p.norms.map(n=>({...n,quantity:999}))}))});
assert.equal(repeated.recipe.consumptionGroupExpenses[0].quantity,120);
const [view]=projectConsumptionGroups({groups:[shampoo],stock:products,
  estimates:one.recipe.consumptionGroupExpenses}).groups;
assert.equal(view.physicalBalance,1000);
assert.equal(view.estimatedBalance,880);
assert.equal(view.estimatedUse,120);
console.log('PASS per-procedure fallback, dated weighted cost, actual stock separation and repeat posting');

import {consumptionGroupTotals} from '../../core/inventory/consumption-group-totals.js';
const tube=(price,balance)=>({unit:'гр',receiptUnit:'шт.',consumeUnit:'г',grossWeight:100,tareWeight:15,
  referencePrice:price,balance,baseUnitPrice:999});
const pricedDyes=[tube(1075.25,85),tube(1389.75,85),tube(null,0)];
const completeDyes=consumptionGroupTotals(pricedDyes,'г');
assert.equal(completeDyes.quantity,170);
assert.equal(completeDyes.averageUnitCost,14.5);
assert.equal(completeDyes.pricePartial,false);
const partialDyes=consumptionGroupTotals([...pricedDyes,tube(null,85),undefined],'г');
assert.equal(partialDyes.quantity,255);
assert.equal(partialDyes.averageUnitCost,14.5,'Unpriced grams cannot dilute the average');
assert.equal(partialDyes.pricePartial,true);
assert.equal(partialDyes.quantityPartial,true);
const weightedDyes=consumptionGroupTotals([tube(1075.25,85),tube(1389.75,42.5)],'г');
assert.ok(Math.abs(weightedDyes.averageUnitCost-(1075.25+1389.75/2)/127.5)<1e-8);
assert.equal(consumptionGroupTotals([tube(0,85)],'г').averageUnitCost,0);
console.log('PASS group cost shares stock-card purchase facts, uses mass weights and excludes unpriced grams from cost');
const [currentDyeProjection]=projectConsumptionGroups({groups:[{...dye,itemIds:['first','second']}],
  stock:pricedDyes.slice(0,2).map((item,i)=>({...item,itemId:['first','second'][i]}))}).groups;
assert.equal(currentDyeProjection.averageUnitCost,completeDyes.averageUnitCost);
assert.equal(currentDyeProjection.knownStockValue,2465);
console.log('PASS stage and server group projection use one current and dated weighted format');

import {priceForExpenseAt} from '../../core/inventory/warehouse-pricing.js';
const datedPrices=[{effectiveFrom:'2026-03-01',unitCost:1.75},{effectiveFrom:'2026-06-01',unitCost:2.5}];
assert.equal(priceForExpenseAt(datedPrices,'2026-04-01',()=>({unitCost:3})).unitCost,1.75);
assert.equal(priceForExpenseAt(datedPrices,'2026-02-01',()=>({unitCost:3})).unitCost,3);
assert.equal(priceForExpenseAt(datedPrices,'2026-02-01').unitCost,2.5);
assert.equal(priceForExpenseAt([],'2026-02-01',()=>({unitCost:0})).unitCost,0);
assert.equal(priceForExpenseAt([],'2026-02-01'),null);
const futurePrices=products.map(item=>({...item,unitCostPeriods:[{effectiveFrom:'2026-03-01',unitCost:4}]}));
const fallbackFacts={...facts,items:futurePrices,consumptionGroupStock:futurePrices};
const fallbackPlan=plan([line('colour','c',20)],'posted',fallbackFacts);
assert.equal(fallbackPlan.movements[0].lines[0].unitCost,4);
assert.equal(fallbackPlan.recipe.consumptionGroupExpenses[0].unitCost,4);
console.log('PASS new concrete and group expenses take the last known price only without an applicable period');

import {planWarehouseTimeline} from '../../backend/inventory/warehouse-timeline-plan.mjs';
const onArrival=planWarehouseTimeline({
  item:{unit:'г',receiptUnit:'шт.',grossWeight:100,tareWeight:15,referencePrice:850},
  today:'2026-03-01',expenseFacts:[
    {id:'missing',recordDate:'2026-02-01',quantity:10,costKnown:false,unitCost:0,amount:0},
    {id:'already-known',recordDate:'2026-02-01',quantity:10,costKnown:true,unitCost:8,amount:80},
    {id:'genuine-zero',recordDate:'2026-02-01',quantity:10,costKnown:true,unitCost:0,amount:0},
  ],
});
assert.deepEqual(onArrival.lines,[
  {id:'missing',unitCost:10,amount:100},
  {id:'already-known',unitCost:10,amount:100},
  {id:'genuine-zero',unitCost:10,amount:100},
]);
const initiallyUnpriced={...facts,record:{...facts.record,consumptionGroupExpenses:[{
  procedureId:'cut',groupId:'shampoo',name:'Шампуни',unit:'г',quantity:120,unitCost:null,amount:null,
}]}};
assert.equal(plan([line('colour','c',20)],'posted',initiallyUnpriced).recipe.consumptionGroupExpenses[0].amount,288);
const historicalZero=planWarehouseTimeline({
  item:{unit:'г',receiptUnit:'шт.',grossWeight:100,tareWeight:15,referencePrice:850},
  today:'2026-03-01',periods:[{effectiveFrom:'2026-01-01',unitCost:0}],
  expenseFacts:[{id:'confirmed-free',recordDate:'2026-02-01',quantity:10,costKnown:true,unitCost:0,amount:0}],
});
assert.equal(historicalZero.lines[0].unitCost,0);
console.log('PASS current prices fill dates without a catalog, while a confirmed historical zero remains zero');

const correctedGroup={...facts,record:{...facts.record,consumptionGroupExpenses:[{
  procedureId:'cut',groupId:'shampoo',name:'Шампуни',unit:'г',quantity:120,unitCost:4,amount:480,
}]}};
assert.equal(plan([line('colour','c',20)],'posted',correctedGroup).recipe.consumptionGroupExpenses[0].amount,288);
const laterPrice=products.map(item=>({...item,unitCostPeriods:[{effectiveFrom:'2026-03-01',unitCost:6}]}));
assert.equal(plan([line('colour','c',20)],'posted',{...correctedGroup,
  items:laterPrice,consumptionGroupStock:laterPrice}).recipe.consumptionGroupExpenses[0].amount,720);
console.log('PASS a backdated catalog replaces the temporary price in a group expense for its period');


import {catalogPurchaseFact,currentWarehousePurchase,purchasePeriods,quoteWarehousePurchase,warehouseExpensePurchase} from '../../core/inventory/warehouse-pricing.js';
const datedTube={...tube(1000,85),itemId:'dated',primaryOfferId:'linked',
  supplierOffers:[{offerId:'linked',counterpartyId:'supplier',catalogItemId:'row-1000',supplierSku:'10B',effectivePrice:null}]};
const supplier={id:'supplier',name:'Поставщик'};
const edition=(id,date,price)=>catalogPurchaseFact(datedTube,datedTube.supplierOffers[0],supplier,
  {id,effectiveFrom:date},[{id:'row-'+price,supplierSku:'10B',effectivePrice:price}]);
const baseline=edition('base','2026-03-01',1000);
const next=edition('next','2026-05-01',1500);
const earlier=edition('earlier','2026-01-01',500);
const today='2026-04-01';
const noHistory=warehouseExpensePurchase(datedTube,[],'2025-12-01',today);
assert.equal(noHistory.purchasePrice,1000,'An empty offer price does not hide a known current price');
assert.equal(warehouseExpensePurchase(datedTube,purchasePeriods([baseline,next]),'2026-02-01',today).purchasePrice,1000);
const chronological=purchasePeriods([baseline,next,earlier]);
assert.equal(currentWarehousePurchase(datedTube,chronological,today).purchasePrice,1000);
assert.deepEqual(['2026-02-01','2026-04-01','2026-06-01'].map(date=>{
  const purchase=warehouseExpensePurchase(datedTube,chronological,date,today);
  return [purchase.catalogId,quoteWarehousePurchase(datedTube,purchase,8.5,'г').amount];
}),[['earlier',50],['base',100],['next',150]]);
assert.equal(quoteWarehousePurchase(datedTube,earlier,8.5,'г').stockQuantity,8.5);
console.log('PASS dated catalog correction, source identity and shared current fallback');
const fractionalRate=planWarehouseTimeline({
  item:{unit:'г',receiptUnit:'шт.',grossWeight:100,tareWeight:15,referencePrice:500},
  today:'2026-03-01',
  expenseFacts:[{id:'170',recordDate:'2026-02-01',quantity:170,costKnown:false}],
});
assert.equal(fractionalRate.lines[0].unitCost,5.8824);
assert.equal(fractionalRate.lines[0].amount,quoteWarehousePurchase(datedTube,earlier,170,'г').amount);
assert.equal(fractionalRate.lines[0].amount,1000);
console.log('PASS precise expense amount on screen and in the historical projection');

import {readFileSync as readProcedureSource} from 'node:fs';
const procedureSource=readProcedureSource(new URL('../../core/service/procedures/consumables.js', import.meta.url),'utf8');
const numberStart=procedureSource.indexOf('const number =');
const groupStart=procedureSource.indexOf('export function normalizeProcedureGroupNorms');
const parseGroupNorms=new Function(
  procedureSource.slice(numberStart,procedureSource.indexOf('const money =',numberStart))+
  procedureSource.slice(groupStart,procedureSource.indexOf('export function openConsumablePicker',groupStart)).replace('export function','function')+
  'return normalizeProcedureGroupNorms;'
)();
const shampooMarker={groupId:'shampoo',name:'Шампунь',unit:'г'};
for (const quantity of [null,undefined,'',' ']) {
  const saved=parseGroupNorms([{...shampooMarker,quantity}]);
  assert.deepEqual(JSON.parse(JSON.stringify(saved)),[{...shampooMarker,quantity:null}]);
}
assert.deepEqual(parseGroupNorms([{...shampooMarker,quantity:'12'}]),[{...shampooMarker,quantity:12}]);
assert.throws(()=>parseGroupNorms([{...shampooMarker,quantity:0}]));
assert.throws(()=>parseGroupNorms([{...shampooMarker,quantity:-10}]));
const markerFacts={...facts,procedureGroupNorms:[{procedureId:'cut',norms:[{...shampooMarker,quantity:null}]}]};
assert.deepEqual(plan([],'posted',markerFacts).recipe.consumptionGroupExpenses,[]);
assert.deepEqual(plan([],'posted',markerFacts).movements,[]);
console.log('PASS group selection survives with no quantity and does not change stock');

// Raw Core piece facts must produce the exact same group balance and cost as
// the Professional read projection, even with one stale conversion and one absent.
import {stockQuantityForUnit} from '../../core/inventory/stock-movement-quantity.js';
import {planConsumptionGroup} from '../../backend/inventory/consumption-group-plan.mjs';
const rawPieceFacts=[
  {itemId:'raw-a',name:'A',unit:'шт.',receiptUnit:'шт.',consumeUnit:'г',balance:1,grossWeight:'1000',tareWeight:'150',referencePrice:8000,conversionRules:[{unit:'г',stockPerUnit:1}]},
  {itemId:'raw-b',name:'B',unit:'шт.',receiptUnit:'шт.',consumeUnit:'г',balance:1,grossWeight:'1000',tareWeight:'150',referencePrice:12000},
];
const rawGroup={groupId:'raw',name:'Краситель',unit:'г',itemIds:['raw-a','raw-b']};
assert.deepEqual(planConsumptionGroup({body:rawGroup,stock:rawPieceFacts}),{name:rawGroup.name,unit:'г',itemIds:rawGroup.itemIds});
const verifyRawWeighted=(stock,quantity,value,cost)=>{
  const [server]=projectConsumptionGroups({groups:[rawGroup],stock}).groups;
  const ui=consumptionGroupTotals(stock,'г');
  assert.equal(server.physicalBalance,quantity);
  assert.equal(server.knownStockValue,value);
  assert.equal(server.averageUnitCost,cost);
  assert.deepEqual(server.incompatibleItemIds,[]);
  assert.equal(server.costComplete,true);
  assert.equal(Number(ui.quantity.toFixed(3)),quantity);
  assert.equal(Number(ui.knownStockValue.toFixed(2)),value);
  assert.equal(Number(ui.averageUnitCost.toFixed(4)),cost);
  assert.equal(ui.quantityPartial,false);assert.equal(ui.pricePartial,false);
};
verifyRawWeighted(rawPieceFacts,1700,20000,11.7647);
verifyRawWeighted([{...rawPieceFacts[0],referencePrice:10000},rawPieceFacts[1]],1700,22000,12.9412);
verifyRawWeighted([{...rawPieceFacts[0],balance:0,referencePrice:10000},rawPieceFacts[1]],850,12000,14.1176);
assert.equal(stockQuantityForUnit(rawPieceFacts[0],850,'г'),1,'Documented gross−tare beats stale conversion');
assert.equal(stockQuantityForUnit({...rawPieceFacts[0],netPackageWeight:800},800,'г'),1,'Explicit net preserved');
assert.equal(stockQuantityForUnit({...rawPieceFacts[1],tareWeight:0},1000,'г'),1,'Explicit zero tare is known');
assert.equal(stockQuantityForUnit({...rawPieceFacts[1],grossWeight:null,tareWeight:null,nominalUnit:'г',nominalQuantity:750},750,'г'),1,'Explicit measured nominal preserved');
assert.throws(()=>stockQuantityForUnit({...rawPieceFacts[1],tareWeight:null},1,'г',false));
assert.throws(()=>planConsumptionGroup({body:rawGroup,stock:[rawPieceFacts[0],{...rawPieceFacts[1],tareWeight:null}]}));
assert.throws(()=>stockQuantityForUnit({...rawPieceFacts[1],unit:'мл',nominalUnit:'мл',nominalQuantity:1000},1,'г',false));
console.log('PASS raw weighed pieces, current prices, actual consumption and one weighted API/UI projection; no guessed tare or mass-volume conversion');

// A historical import repeating a saved expense with metadata only must not
// recompute its materialized amount from a rounded unit rate.
import {planWarehouseImport} from '../../backend/inventory/warehouse-import-plan.mjs';
const importedExpense={operation:'movement',item:{id:'historical-piece'},input:{quantity:3,occurredAt:'2026-01-03T11:00:00Z',kind:'CONSUMPTION',direction:'OUT',note:'changed note'},
  current:{kind:'CONSUMPTION',occurredAt:'2026-01-03T10:00:00Z',lines:[{inventoryItemId:'historical-piece',quantity:'3.000',unitCost:'10.5882',costKnown:true,amount:'31.7647',direction:'OUT'}]},
  periods:[{effectiveFrom:'2026-01-04',unitCost:12.5}]};
const repeatImport=(input={},line={})=>planWarehouseImport({...importedExpense,input:{...importedExpense.input,...input},
  current:{...importedExpense.current,lines:[{...importedExpense.current.lines[0],...line}]}});
assert.equal(repeatImport().amount,31.7647,'Retain exact historical 900/85 × 3, not 10.5882 × 3');
assert.equal(repeatImport().unitCost,10.5882);
assert.equal(repeatImport().costKnown,true);
assert.equal(repeatImport({quantity:4}).amount,42.3528);
assert.equal(repeatImport({occurredAt:'2026-01-04T10:00:00Z'}).amount,37.5);
assert.equal(repeatImport({unitCost:12}).amount,36);
assert.equal(repeatImport({unitCost:10.5882}).amount,31.7646,'Explicit cost uses existing calculation');
assert.equal(repeatImport({}, {amount:null}).amount,31.7646,'Missing historical amount uses existing calculation');
assert.equal(repeatImport({}, {amount:-1}).amount,31.7646,'Invalid historical amount is never reused');
const unknownImport=repeatImport({}, {unitCost:0,costKnown:false,amount:0});
assert.equal(unknownImport.amount,0);assert.equal(unknownImport.costKnown,false);
assert.equal(repeatImport({}, {direction:'IN'}).amount,31.7646);
console.log('PASS metadata-only historical consumption import preserves exact saved amount and unknown state; changed facts recalculate');
