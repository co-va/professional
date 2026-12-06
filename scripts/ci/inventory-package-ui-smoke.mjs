import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inventoryStockThresholdInput, inventoryStockThresholdStored } from '../../core/inventory/completeness.js';
const read=path=>readFileSync(path,'utf8');
const stock=read('core/inventory/inventory.js');
const editor=read('core/inventory/stock-item-editor.js');
const sale=read('core/sale/sale.js');
const options=stock.match(/const UNIT_OPTIONS = \[[\s\S]*?\n\];/);
assert.ok(options);
const stockUnits=new Function(options[0]+'\nreturn UNIT_OPTIONS;')();
assert.deepEqual(stockUnits.map(row=>row.value),['г','мл','шт.','уп.']);
assert.match(stock,/\['шт\.', 'уп\.'\]\.includes\(inputUnit\)/);
assert.match(stock,/quantityUnit: inputUnit/);
assert.match(sale,/\['шт\.', 'уп\.'\]\.includes\(product\.unit\)/);
const begin=editor.indexOf('export function stockPackPieces(');
const end=editor.indexOf('function supplierLinkedText(',begin);
assert.ok(begin>=0&&end>begin);
const {stockPackPieces:packPieces,consumptionContents,netContents,stockContentPatch,stockConsumptionAmount}=new Function(editor.slice(begin,end).replace(/^export /gm,'')+'\nreturn {stockPackPieces,consumptionContents,netContents,stockContentPatch,stockConsumptionAmount};')();
assert.equal(packPieces({receiptUnit:'уп.',unit:'шт.',packageQuantity:10}),10);
assert.equal(packPieces({receiptUnit:'уп.',unit:'мл',packageQuantity:50,conversionRules:[{unit:'шт.',stockPerUnit:5}]}),10);
assert.equal(packPieces({receiptUnit:'уп.',unit:'мл',packageQuantity:50}), '');
assert.equal(packPieces({receiptUnit:'шт.',unit:'мл',packageQuantity:80}), '');
assert.deepEqual(consumptionContents({receiptUnit:'уп.',unit:'шт.',packageQuantity:100}),{quantity:100,unit:'шт.',tare:''});
assert.deepEqual(consumptionContents({receiptUnit:'шт.',nominalUnit:'г',grossWeight:100,tareWeight:15}),{quantity:100,unit:'г',tare:15});
assert.deepEqual(consumptionContents({receiptUnit:'шт.',nominalUnit:'мл',nominalQuantity:80}),{quantity:80,unit:'мл',tare:''});
assert.equal(netContents(100,15,'г'),85);
assert.equal(netContents(80,15,'мл'),80,'Never subtract grams from millilitres');
assert.equal(netContents(null,null,'г'),null);
assert.equal(netContents(10,12,'г'),null);
assert.match(editor,/compactCheck\(\{ label: 'Шт\.'/);
assert.match(editor,/compactCheck\(\{ label: 'Уп\.'/);
assert.match(editor,/box\.checked = box\.dataset\.stockReceipt === unit/);
assert.match(editor,/name="receiptUnit"/);
assert.match(editor,/patch\.saleUnit = receiptNow/);
assert.match(editor,/patch\.saleQuantity = 1/);
assert.deepEqual(stockContentPatch({unit:'г'},100,15,'г'),{nominalQuantity:85,nominalUnit:'г',grossWeight:100,tareWeight:15});
assert.deepEqual(stockContentPatch({unit:'мл'},80,15,'мл'),{nominalQuantity:80,nominalUnit:'мл'});
assert.throws(()=>stockContentPatch({unit:'г'},10,12,'г'),/Масса тары/);
assert.match(editor,/Object\.assign\(patch,stockContentPatch\(item,gross,tare,unit\)\)/);
assert.match(stock,/Object\.assign\(patch,stockContentPatch\(item,gross,tare,unit\)\)/);
assert.equal(inventoryStockThresholdInput({},1.05),1.05);
assert.equal(inventoryStockThresholdStored({},1.05),1.05);
const dateStart=stock.indexOf('function inventoryOccurredAt(');
const dateEnd=stock.indexOf('export function openItemEditor(',dateStart);
const date=new Function(stock.slice(dateStart,dateEnd)+'\nreturn inventoryOccurredAt;')();
const recorded=date('2026-11-16');
assert.ok(recorded);
assert.equal(new Date(recorded).getDate(),16);
assert.equal(date('2026-02-30'),null);
assert.equal(date(''),null);
const unitsStart=stock.indexOf('const movementUnitLabel='),unitsEnd=stock.indexOf('function movementItemName(',unitsStart);
assert.ok(unitsStart>=0&&unitsEnd>unitsStart);
const movementUnits=new Function(stock.slice(unitsStart,unitsEnd)+';return movementInputUnits;')();
const measuredTube={unit:'г',receiptUnit:'шт.',consumeUnit:'г',packageQuantity:85};
assert.deepEqual(movementUnits(measuredTube,'RECEIPT'),['шт.','г']);
assert.deepEqual(movementUnits(measuredTube,'CONSUMPTION'),['г','шт.']);
assert.deepEqual(movementUnits({...measuredTube,packageQuantity:null},'RECEIPT'),['г'],'Unknown pack conversion cannot be offered');
assert.deepEqual(movementUnits(measuredTube,'RECEIPT',true),['г'],'Correction uses recorded stock unit');
assert.match(stock,/\(consume \|\| receipt\) && inputUnit !== item\.unit/);
assert.match(stock,/const receivedContainers = receipt && isWeighedInventoryItem\(item\)/);
assert.match(stock,/const knownPieces = receipt && inputUnit === 'уп\.'/);
assert.match(stock,/receipt && inputUnit === 'шт\.' \? 1 : 0/);
assert.match(stock,/isWeighedInventoryItem\(item\)&&\(item.receiptUnit==='шт\.'\|\|Boolean\(inventoryPackPieceCount\(item\)\)\)/);
console.log('PASS: current receipt/consumption/price contract, no guessed pack conversion, historical dates and thresholds');


// Execute the shared balance and stocktake converters, including old ledger
// aliases; no browser or real warehouse data is required for these cases.
const stripStockModule=source=>source.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*/gm,'').replace(/^export /gm,'');
const targetSource=read('core/inventory/stock-targets.js');
const targetStart=targetSource.indexOf('export function inventoryDisplayBalance(');
const targetEnd=targetSource.indexOf('export function inventoryDisplayTarget(',targetStart);
const balanceFactory=new Function('stockPackPieces','isWeighedInventoryItem','INVENTORY_TOTAL_SCOPE','itemLocationBalance',
  stripStockModule(targetSource.slice(targetStart,targetEnd))+'\n'+stripStockModule(read('core/inventory/stock-table-values.js'))+'\nreturn {stockTableBalanceValues,stockTableUnitFactor,stockTableReceiptUnit};');
const balanceHelpers=balanceFactory(packPieces,item=>['г','гр','гр.','грамм','граммы'].includes(String(item.unit).toLocaleLowerCase('ru-RU')),'total',(item,scope)=>Number(item.locationBalances?.find(row=>row.locationId===scope)?.balance||0));
const {stockTableBalanceValues:balanceValues,stockTableUnitFactor:unitFactor,stockTableReceiptUnit:receiptUnit}=balanceHelpers;
const oldTube={unit:'Гр',receiptUnit:'шт.',consumeUnit:'г',balance:155,packageQuantity:85};
const exact=balanceValues(oldTube);
assert.deepEqual(exact,{quantity:155,unit:'г',count:2,countUnit:'шт.',estimated:false});
assert.equal(balanceValues({...oldTube,unit:'гр.'}).count,2);
assert.equal(balanceValues({...oldTube,containerCount:3}).count,2,'Calculated minimum is separate from observed physical tare');
assert.equal(balanceValues({...oldTube,balance:0}).count,0);
for(const [mass,count] of [[0,0],[0.001,1],[10,1],[24,1],[67,1],[85,1],[85.001,2],[137,2],[155,2],[170,2],[170.001,3]]){
  const converted=balanceValues({...oldTube,balance:mass});
  assert.equal(converted.count,count,'Minimum physical capacity at '+mass+' g');
  assert.equal(converted.quantity,mass,'Net mass never changes');
}
assert.equal(balanceValues({...oldTube,packageQuantity:null,conversionRules:[{unit:'Шт.',stockPerUnit:85}]}).count,2);
assert.equal(balanceValues({...oldTube,packageQuantity:null}).count,null,'Unknown capacity never invents a piece count');
assert.equal(balanceValues({...oldTube,locationBalances:[{locationId:'a',balance:70}]},'a').count,1);
const nominalTube={unit:'шт.',receiptUnit:'шт.',consumeUnit:'г',nominalUnit:'г',nominalQuantity:85,balance:155/85};
assert.ok(Math.abs(balanceValues(nominalTube).quantity-155)<1e-9);
assert.equal(balanceValues(nominalTube).count,2);
assert.ok(Math.abs(155*unitFactor(nominalTube,'г')-nominalTube.balance)<1e-9);
const explicitRule={...nominalTube,conversionRules:[{unit:'Гр.',stockPerUnit:0.01}],balance:1.55};
assert.ok(Math.abs(balanceValues(explicitRule).quantity-155)<1e-9);
assert.equal(balanceValues(explicitRule).count,2);
const measure=new Function('netStocktakeGrams','stockTableReceiptUnit','stockTableUnitFactor',stripStockModule(read('core/inventory/stocktake-units.js'))+'\nreturn {stocktakeMeasure,stocktakeBalanceLabel,stockTransferMeasure};')(({gross,containers,tareWeight})=>gross-containers*tareWeight,receiptUnit,unitFactor);
assert.equal(measure.stocktakeBalanceLabel(oldTube,exact),'2 шт · 155 г');
assert.equal(measure.stocktakeBalanceLabel(oldTube,balanceValues({...oldTube,containerCount:2})),'2 шт · 155 г');
assert.equal(measure.stocktakeMeasure({...nominalTube,tareWeight:10},{count:'2',amount:'175'}).actual,Math.round(nominalTube.balance*1000)/1000);
console.log('PASS: shared stock balance, legacy gram aliases, exact/estimated counts, bidirectional conversions and stocktake display');

const ownerTube={itemId:'owner-example',name:'Краска',unit:'г',receiptUnit:'шт.',consumeUnit:'г',packageQuantity:85,grossWeight:100,tareWeight:15,containerCount:6};
let ownerMass=85;
const ownerBalance=()=>balanceValues({...ownerTube,balance:ownerMass});
assert.equal(ownerBalance().count,1);
ownerMass+=5*unitFactor(ownerTube,'шт.');
assert.equal(ownerMass,510);
assert.equal(ownerBalance().count,6);
for(const [spent,expected,count] of [[10,500,6],[33,467,6],[60,407,5],[12,395,5]]){
  ownerMass-=spent;
  assert.equal(ownerBalance().quantity,expected);
  assert.equal(ownerBalance().count,count);
}
const observed=measure.stocktakeMeasure({...ownerTube,balance:ownerMass},{count:'5',amount:'469'});
assert.equal(observed.actual,394);
assert.equal(observed.containers,5);
assert.equal(observed.actual-ownerMass,-1);
assert.equal(balanceValues({...ownerTube,balance:observed.actual,containerCount:observed.containers}).count,5);
assert.equal(measure.stocktakeBalanceLabel(ownerTube,ownerBalance()),'5 шт · 395 г');
console.log('PASS: owner exact receipt/consumption/stocktake chain, 5 actual containers, 5 calculated minimum containers, -1 g');

for(const [count,amount,expected] of [[1,'',85],[5,'',425],[1,39,24],[2,167,137],[5,469,394]]){
  const result=measure.stockTransferMeasure(ownerTube,{count,amount});
  assert.equal(result.actual,expected);
  assert.equal(result.containers,count);
  assert.deepEqual(result.line,{itemId:ownerTube.itemId,unit:'г',expectedStockQuantity:expected,measurement:{count,...(amount===''?{}:{grossWeight:amount})}});
}
for(const [count,amount] of [[0,''],[1,15],[1,101],[1.5,''],['',39],['','']])
  assert.throws(()=>measure.stockTransferMeasure(ownerTube,{count,amount}));
assert.throws(()=>measure.stocktakeMeasure(ownerTube,{count:1,amount:''}),'Nominal-only interpretation belongs only to transfer');
console.log('PASS: whole units and weighed partial transfer, actual tare count, net product and invalid observations');

// Transfer refuses an unrecorded or insufficient balance without silently changing inventory.
const transferSource=read('core/inventory/movement-transfer.js');
const shortageStart=transferSource.indexOf('const EPS =');
const shortageEnd=transferSource.indexOf('const locations =',shortageStart);
const shortage=new Function(transferSource.slice(shortageStart,shortageEnd)+'\nreturn {transferStockProblem,transferMissingHint};')();
assert.equal(shortage.transferStockProblem(24,24),'');
assert.equal(shortage.transferStockProblem(0.001,0.001),'');
assert.match(shortage.transferStockProblem(85,24),/Сначала проведите инвентаризацию/);
assert.match(shortage.transferStockProblem(2,0),/Сначала проведите инвентаризацию/);
assert.match(shortage.transferMissingHint,/Нет учтённого остатка/);
assert.match(transferSource,/missing\.hidden=!\(noStockMatch/);
console.log('PASS: insufficient or missing source stock directs to recount, no zero-stock membership');

// Cost calculation uses the real shared stock-card content/price functions.
// Missing unitsPerOffer in an otherwise identified receipt is not a missing
// physical mass when the card already documents its contents.
const expenseStockHelpers=new Function('stockPackPieces','isWeighedInventoryItem','stockConsumptionAmount',stripStockModule(read('core/inventory/stock-table-values.js'))+
  '\nreturn {stockTableCatalogQuote,stockTableCostReceiptQuantity,stockTableStockUnitCost,stockTablePricingUnitFactor,stockTableReplacementUnitCost,stockTablePackPriceConflict,stockTableCurrentPurchasePrice};')(packPieces,item=>['г','мл'].includes(item.unit),stockConsumptionAmount);
const expenseSource=read('core/service/procedures/consumables.js');
const expenseBegin=expenseSource.indexOf('const number = value =>');
const expenseEnd=expenseSource.indexOf('// Group norms and concrete stock items',expenseBegin);
assert.ok(expenseBegin>=0&&expenseEnd>expenseBegin);
const expenseHelpers=new Function('stockTableStockUnitCost','stockTablePricingUnitFactor','stockTablePackPriceConflict',
  stripStockModule(expenseSource.slice(expenseBegin,expenseEnd))+
  '\nreturn {procedureConsumableCost,procedureConsumableSummary,procedureConsumableFactor,procedureConsumablePackPriceConflict};')(
  expenseStockHelpers.stockTableStockUnitCost,expenseStockHelpers.stockTablePricingUnitFactor,expenseStockHelpers.stockTablePackPriceConflict);
const {procedureConsumableCost:expenseUnitCost,procedureConsumableSummary:expenseSummary,procedureConsumablePackPriceConflict:packConflict}=expenseHelpers;
const expenseTube={itemId:'X7A',unit:'г',receiptUnit:'шт.',consumeUnit:'г',grossWeight:100,tareWeight:15,
  primaryOfferId:'supplier',supplierOffers:[{offerId:'supplier',listPrice:1600,effectivePrice:1360,unitsPerOffer:null}],basePrice:1360,baseUnitPrice:null};
assert.equal(expenseUnitCost(expenseTube,'г'),16);
const tableCost=expenseStockHelpers.stockTableReplacementUnitCost;
const actualOnly={...expenseTube,supplierOffers:[{offerId:'supplier',effectivePrice:1360,unitsPerOffer:null}],basePriceSource:'primary-offer'};
assert.deepEqual(tableCost(actualOnly),{value:16,unit:'г'},'Actual purchase only: stock table must not be blank');
assert.equal(stockConsumptionAmount(1360,1,netContents(100,15,'г')),tableCost(actualOnly).value,'Card and stock table agree');
assert.equal(expenseUnitCost(actualOnly,'г'),tableCost(actualOnly).value,'Journal and table use one rate');
const overviewSource=read('core/inventory/product-overview.js');
const overviewStart=overviewSource.indexOf('function consumptionUnitCost('),overviewEnd=overviewSource.indexOf('function actualInventoryConsumption(',overviewStart);
assert.ok(overviewStart>=0&&overviewEnd>overviewStart);
const cardCost=new Function('stockTableReplacementUnitCost','money',
  overviewSource.slice(overviewStart,overviewEnd)+'\nreturn consumptionUnitCost;')(
  tableCost,value=>Number(value).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽');
assert.equal(cardCost(actualOnly),'16 ₽/г','Current calculated price is not approximate');
assert.equal(cardCost({...actualOnly,lastPurchasePrice:12}),'16 ₽/г','Current field never mixes old purchase and current quote');
assert.equal(cardCost({...actualOnly,supplierOffers:[],basePrice:null}), '');
assert.match(overviewSource,/\['baseUnitPrice', 'Себестоимость', consumptionUnitCost\(item\)\]/);
assert.match(overviewSource,/\['basePrice', 'Закупка', money\(stockTableCurrentPurchasePrice\(item\)\)\]/);
assert.doesNotMatch(overviewSource,/function inventoryReceiptCost\(|≈/);
const liquid={...actualOnly,itemId:'CHI11N',grossWeight:107,tareWeight:20,packageQuantity:87,
  basePrice:1075.25,supplierOffers:[{offerId:'supplier',listPrice:1265,discountPercent:15,effectivePrice:1075.25,unitsPerOffer:null}],lastPurchasePrice:1054/87};
assert.equal(expenseStockHelpers.stockTableCurrentPurchasePrice(liquid),1075.25);
assert.equal(cardCost(liquid),'12,36 ₽/г');
assert.equal(Math.round(expenseUnitCost(liquid,'г')*10*100)/100,123.59);
assert.equal(tableCost({...actualOnly,supplierOffers:[],basePrice:null,basePriceSource:'unset',referencePrice:1360}),null,'Unpriced locked primary is not guessed');

assert.deepEqual(tableCost({...actualOnly,supplierOffers:[]}),{value:16,unit:'г'},'Confirmed card base price even if offer detail is absent');
assert.deepEqual(tableCost({...actualOnly,supplierOffers:[{offerId:'supplier',actualPrice:1360,unitsPerOffer:null}]}),{value:16,unit:'г'});
assert.deepEqual(tableCost({...actualOnly,baseUnitPrice:12.5}),{value:12.5,unit:'г'});
assert.deepEqual(tableCost({...actualOnly,grossWeight:85,tareWeight:null}),{value:16,unit:'г'},'Same content calculation as card when tare is not specified');
assert.deepEqual(tableCost({...actualOnly,grossWeight:null,tareWeight:null,packageQuantity:85}),{value:16,unit:'г'});
assert.deepEqual(tableCost({...actualOnly,unit:'шт.',nominalUnit:'г',nominalQuantity:85,packageQuantity:1}),{value:16,unit:'г'},'Piece ledger with documented grams');
assert.equal(tableCost({...actualOnly,grossWeight:null,tareWeight:null,packageQuantity:null}),null);
assert.equal(tableCost({...actualOnly,consumeUnit:'мл'}),null,'No inferred density');
assert.deepEqual(tableCost({...actualOnly,supplierOffers:[{offerId:'supplier',effectivePrice:2720,unitsPerOffer:170}]}),{value:16,unit:'г'});
assert.deepEqual(tableCost({unit:'шт.',receiptUnit:'шт.',referencePrice:120}),{value:120,unit:'шт.'});
assert.deepEqual(tableCost({unit:'шт.',receiptUnit:'уп.',packageQuantity:10,referencePrice:120}),{value:12,unit:'шт.'});
assert.deepEqual(tableCost({unit:'мл',receiptUnit:'шт.',packageQuantity:1000,referencePrice:1355}),{value:1.355,unit:'мл'});
assert.match(editor,/const expense = stockConsumptionAmount\(price,quantity,denominator\)/);
assert.match(stock,/baseUnitPrice:null/);

assert.equal(expenseSummary([{itemId:'X7A',quantity:30,unit:'г'}],[expenseTube]).total,480);
assert.equal(expenseUnitCost({...expenseTube,packageQuantity:85},'шт.'),1360);
assert.equal(expenseUnitCost({...expenseTube,unit:'мл',consumeUnit:'мл',nominalUnit:'мл',nominalQuantity:1000},'мл'),1.36);
assert.equal(expenseUnitCost({...expenseTube,baseUnitPrice:12.5},'г'),12.5,'Verified server rate wins');
assert.equal(expenseUnitCost({...expenseTube,supplierOffers:[{offerId:'supplier',listPrice:3200,effectivePrice:2720,unitsPerOffer:170}]},'г'),16,'Explicit two-tube offer');
assert.equal(expenseUnitCost({...expenseTube,grossWeight:null,tareWeight:null},'г'),null);
assert.equal(expenseUnitCost(expenseTube,'мл'),null,'No guessed g/ml conversion');
assert.equal(expenseUnitCost({unit:'шт.',receiptUnit:'шт.',consumeUnit:'шт.',referencePrice:120},'шт.'),120);
assert.equal(expenseUnitCost({unit:'шт.',receiptUnit:'уп.',consumeUnit:'шт.',packageQuantity:10,referencePrice:120},'шт.'),12);
assert.equal(packConflict(expenseTube,{unit:'г',quantity:30,unitCost:1360,amount:40800}),true);
assert.equal(packConflict(expenseTube,{unit:'г',quantity:30,unitCost:16,amount:480}),false);
assert.equal(packConflict(undefined,{unit:'г',quantity:30,unitCost:1360,amount:40800}),false);

const recordSource=read('core/records/consumables.js');
const markupStart=recordSource.indexOf('function expenseCostMarkup('),markupEnd=recordSource.indexOf('export function openRecordConsumptionEditor(',markupStart);
const costMarkup=new Function('money','escapeHtml',recordSource.slice(markupStart,markupEnd)+'\nreturn expenseCostMarkup;')(v=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽',String);
assert.match(costMarkup([473.78,123.59,35.7,35.7]),/668,77/);
assert.match(costMarkup([473.778,157.926,92.65]),/724,36/);
assert.match(costMarkup([473.778,123.592,35.7,35.7,473.778,157.926,92.65]),/1\s393,13/);
assert.match(costMarkup([12.3591954*10]),/123,59/);
assert.match(costMarkup([null]),/—/);
assert.match(costMarkup([12.36,null]),/12,36 ₽\*/);

const viewBegin=recordSource.indexOf('export function recordExpenseViewCosts('),viewEnd=recordSource.indexOf('function expenseQuantityTotals(',viewBegin);
assert.ok(viewBegin>=0&&viewEnd>viewBegin);
const viewCosts=new Function('text','procedureConsumableSummary','procedureConsumableFactor','procedureConsumablePackPriceConflict',
  stripStockModule(recordSource.slice(viewBegin,viewEnd))+'\nreturn recordExpenseViewCosts;')(
  x=>String(x??'').trim(),expenseHelpers.procedureConsumableSummary,expenseHelpers.procedureConsumableFactor,packConflict);
const fixtures=[['X7A',30,1360,85,40800],['Жид–11I',10,1075.25,85,10752.5],['10 Vol.',20,1355,1000,27100],
  ['30 Vol.',20,1355,1000,27100],['COFFEE DIVA',30,1390,85,41700],['SOFT TRUFFLE',10,1390,85,13900],['5 Vol.',60,1355,1000,81300]];
const itemsForExpense=fixtures.map(([itemId,qty,price,capacity])=>({itemId,unit:'г',receiptUnit:'шт.',consumeUnit:'г',
  grossWeight:capacity+15,tareWeight:15,primaryOfferId:'supplier',supplierOffers:[{offerId:'supplier',effectivePrice:price,unitsPerOffer:null}],basePrice:price,baseUnitPrice:null}));
const rowsForExpense=fixtures.map(([itemId,quantity])=>({itemId,quantity,unit:'г'}));
const serviceForExpense={id:'color',groups:[{items:rowsForExpense.slice(0,4)},{items:rowsForExpense.slice(4)}]};
const expenseMovement={sourceType:'record-consumption',sourceId:'visit',procedureKey:'color',
  lines:fixtures.map(([itemId,quantity,price,capacity,amount])=>({itemId,quantity,unit:'г',direction:'OUT',unitCost:price,amount}))};
const estimate=viewCosts('visit',true,[serviceForExpense],itemsForExpense,[expenseMovement],{changes:[],unresolved:[
  {itemId:'X7A',reason:'ambiguous-pack-conversion'},{itemId:'30 Vol.',reason:'ambiguous-pack-conversion'},{itemId:'Жид–11I',reason:'ambiguous-pack-conversion'}]});
assert.equal(estimate.estimated,true);
for(let i=0;i<fixtures.length;i++){
  const [id,quantity,price,capacity]=fixtures[i];
  assert.ok(Math.abs(estimate(serviceForExpense,rowsForExpense[i])-quantity*price/capacity)<1e-8,id);
}
assert.equal(estimate(serviceForExpense,rowsForExpense[0]),480);
assert.ok(rowsForExpense.reduce((sum,row)=>sum+estimate(serviceForExpense,row),0)<2000);
assert.equal(rowsForExpense.reduce((sum,row)=>sum+row.quantity,0),180);
const historical=viewCosts('visit',true,[{id:'color',groups:[{items:[rowsForExpense[0]]}]}],[expenseTube],
  [{...expenseMovement,lines:[{itemId:'X7A',unit:'г',quantity:30,amount:360,unitCost:12,direction:'OUT'}]}]);
assert.equal(historical.estimated,false);
assert.equal(historical({id:'color'},rowsForExpense[0]),360,'Good historical FIFO cost is not replaced by current price');
assert.equal(viewCosts('visit',true,[serviceForExpense],itemsForExpense,[expenseMovement]).estimated,true,'Exact pack conflict detected without repair endpoint');
console.log('PASS: shared current package estimate, seven historical error rows, 180 g unchanged, valid historical cost preserved and no invented conversion');
