import assert from 'node:assert/strict';
import { currentWarehouseQuote, quoteWarehousePurchase, catalogPurchaseFact, purchasePeriods, purchaseAt } from '../../core/inventory/warehouse-pricing.js';
import { resolveInventoryPurchaseDisplay } from '../../core/inventory/data.js';
import { readFileSync } from 'node:fs';
import { inventoryStockThresholdInput, inventoryStockThresholdStored } from '../../core/inventory/completeness.js';
const primary={offerId:'main',supplier:'Поставщик',effectivePrice:900,unitsPerOffer:null};
const secondary={offerId:'secondary',supplier:'Другой',effectivePrice:770};
const facts={primaryOfferId:'main',referencePrice:950,baseUnitPrice:3.6,supplierOffers:[primary,secondary],basePrice:1};
const get=patch=>resolveInventoryPurchaseDisplay({...facts,...patch});
const current=get({});
assert.deepEqual([current.basePrice,current.basePriceSource,current.primarySupplier,current.baseUnitPrice],[900,'primary-offer','Поставщик',3.6]);
assert.equal(get({supplierOffers:[primary,{...secondary,effectivePrice:500}]}).basePrice,900);
assert.equal(get({primaryOfferId:'secondary'}).basePrice,770);
assert.equal(get({supplierOffers:[{...primary,isActive:false},secondary]}).basePrice,950);
assert.equal(get({supplierOffers:[{...primary,effectivePrice:0}]}).basePrice,0);
assert.equal(get({supplierOffers:[],referencePrice:null}).basePrice,null);
assert.equal(get({baseUnitPrice:null}).baseUnitPrice,null);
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
const {stockPackPieces:packPieces,consumptionContents,netContents,stockContentPatch}=new Function(editor.slice(begin,end).replace(/^export /gm,'')+'\nreturn {stockPackPieces,consumptionContents,netContents,stockContentPatch};')();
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
const {movementDocumentUnit,receiptDocumentQuantity,inventoryCardReceiptUnit,writeOffDocumentUnits,writeOffDocumentLine}=await import('../../core/inventory/stock-movement-quantity.js');
const {normalizePhysicalLines}=await import('../../backend/inventory/physical-movement-plan.mjs');
const measuredTube={itemId:'tube',unit:'г',receiptUnit:'шт.',consumeUnit:'г',packageQuantity:85};
assert.equal(movementDocumentUnit(measuredTube,'RECEIPT'),'шт.');
assert.equal(movementDocumentUnit(measuredTube,'CONSUMPTION'),'г');
assert.equal(movementDocumentUnit({...measuredTube,receiptUnit:'уп.'},'RECEIPT'),'уп.');
assert.equal(movementDocumentUnit({...measuredTube,receiptUnit:'г'},'RECEIPT'),'шт.','Show the same unit as the card, not the legacy stock unit');
assert.equal(movementDocumentUnit({...measuredTube,consumeUnit:'мл'},'CONSUMPTION'),'мл','Use the expense unit, not the stock unit');
assert.equal(movementDocumentUnit({...measuredTube,consumeUnit:'шт.'},'CONSUMPTION'),'шт.');
assert.equal(movementDocumentUnit(measuredTube,'RECEIPT',true),'г','Correction uses recorded stock unit');
assert.equal(normalizePhysicalLines('RECEIPT',[{itemId:'tube',quantity:2,quantityUnit:'шт.'}],[measuredTube])[0].quantity,170,'Backend converts two pieces to documented stock grams');

const writeOffTube={...measuredTube,grossWeight:100,tareWeight:15};
assert.deepEqual(writeOffDocumentUnits(writeOffTube),{stock:'г',receipt:'шт.',expense:'г'});
for(const legacyReceipt of ['',null,'г','штук']){
  const legacy={...writeOffTube,receiptUnit:legacyReceipt,consumeUnit:'граммов'};
  assert.equal(inventoryCardReceiptUnit(legacy),'шт.');
  assert.deepEqual(writeOffDocumentUnits(legacy),{stock:'г',receipt:'шт.',expense:'г'},'Card and write-off use the same fixed labels');
}
assert.deepEqual(receiptDocumentQuantity(writeOffTube,2),{quantity:2,quantityUnit:'шт.'});
assert.deepEqual(receiptDocumentQuantity({...writeOffTube,receiptUnit:null,packageQuantity:1},2),{quantity:170},'Two units use the saved gross minus tare once');
assert.deepEqual(receiptDocumentQuantity({unit:'уп.',receiptUnit:null},2),{quantity:2},'Use the card’s package unit');
assert.throws(()=>receiptDocumentQuantity({...measuredTube,receiptUnit:'г',packageQuantity:1},1),/содержимое/,'Never record one gram for an unconfigured piece');
assert.deepEqual(writeOffDocumentLine({...writeOffTube,receiptUnit:'г',packageQuantity:1},{receipt:'1'}),{quantity:85,containerDelta:-1},'Use saved net contents, not a legacy package placeholder');
assert.throws(()=>writeOffDocumentLine({...measuredTube,receiptUnit:'г',packageQuantity:1},{receipt:'1'}),/содержимое/);
assert.deepEqual(writeOffDocumentLine(writeOffTube,{receipt:'1',expense:'20'}),{quantity:5,containerDelta:-1});
assert.deepEqual(writeOffDocumentLine(writeOffTube,{receipt:'',expense:'20'}),{quantity:20});
assert.deepEqual(writeOffDocumentLine(writeOffTube,{receipt:'1',expense:''}),{quantity:1,quantityUnit:'шт.',containerDelta:-1});
assert.throws(()=>writeOffDocumentLine({...writeOffTube,tareWeight:null},{receipt:'1',expense:'20'}),/вес тары/);
const gloves={itemId:'gloves',unit:'шт.',receiptUnit:'уп.',consumeUnit:'шт.',packageQuantity:100};
assert.deepEqual(writeOffDocumentLine(gloves,{receipt:'1',expense:''}),{quantity:1,quantityUnit:'уп.'});
assert.deepEqual(writeOffDocumentLine(gloves,{receipt:'',expense:'20'}),{quantity:20});
assert.equal(normalizePhysicalLines('WRITE_OFF',[{itemId:'gloves',...writeOffDocumentLine(gloves,{receipt:'1'})}],[gloves])[0].quantity,100);
assert.deepEqual(writeOffDocumentLine(gloves,{receipt:'1',expense:'20'}),{quantity:120},'One 100-piece box and 20 loose gloves are added');
assert.deepEqual(writeOffDocumentLine({...writeOffTube,receiptUnit:'уп.'},{receipt:'1',expense:'40'}),{quantity:25,containerDelta:-1},'Gross weight of one discarded package includes its tare');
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

// Core is the only owner of the saved price. Exercise the real card, stock
// table and service helpers against both confirmed and absent server rates.
const cardHelperBegin=editor.indexOf('export function stockCardCurrentExpense(');
const cardHelperEnd=editor.indexOf('// One owner for coupled content quantities',cardHelperBegin);
assert.ok(cardHelperBegin>=0&&cardHelperEnd>cardHelperBegin);
const cardRate=new Function('currentWarehouseQuote',stripStockModule(editor.slice(cardHelperBegin,cardHelperEnd))+'\nreturn stockCardCurrentExpense;')(currentWarehouseQuote);
const expenseStockHelpers=new Function('stockPackPieces','isWeighedInventoryItem','stockCardCurrentExpense',stripStockModule(read('core/inventory/stock-table-values.js'))+
  '\nreturn {stockTableCatalogQuote,stockTableCostReceiptQuantity,stockTableStockUnitCost,stockTablePricingUnitFactor,stockTableReplacementUnitCost,stockTablePackPriceConflict,stockTableCurrentPurchasePrice};')(packPieces,item=>['г','мл'].includes(item.unit),cardRate);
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
  primaryOfferId:'supplier',supplierOffers:[{offerId:'supplier',listPrice:1600,effectivePrice:1360,unitsPerOffer:null}],basePrice:1360,baseUnitPrice:16,consumeUnitPrice:16};
const tableCost=expenseStockHelpers.stockTableReplacementUnitCost;
assert.equal(expenseUnitCost(expenseTube,'г'),16);
const owner={...expenseTube,baseUnitPrice:null,consumeUnitPrice:null,supplierOffers:[{offerId:'supplier',effectivePrice:1075.25}]};
assert.deepEqual(tableCost(owner),{value:12.65,unit:'г'});
assert.equal(expenseUnitCost(owner,'г'),12.65);
assert.equal(quoteWarehousePurchase(owner,{purchasePrice:1075.25,receiptUnit:'шт.'},10,'г').amount,126.5);
const light={itemId:'lighter',unit:'шт.',receiptUnit:'шт.'};
assert.equal(catalogPurchaseFact(owner,{catalogItemId:'confirmed',supplierSku:'A'}, {id:'supplier',name:'Поставщик'}, {effectiveFrom:'2026-01-01',revision:1},[{id:'confirmed',effectivePrice:1000}]).purchasePrice,1000,'Dated original price is not replaced by active offer');
const periods=purchasePeriods([{effectiveFrom:'2026-01-01',purchasePrice:50,receiptUnit:'шт.'},{effectiveFrom:'2026-03-01',purchasePrice:150,receiptUnit:'шт.'},{effectiveFrom:'2026-02-01',purchasePrice:75,receiptUnit:'шт.'},{effectiveFrom:'2026-04-01',purchasePrice:150,receiptUnit:'шт.'}]);
assert.equal(periods.length,3);
assert.equal(quoteWarehousePurchase(light,purchaseAt(periods,'2026-02-15')).amount,75);
assert.equal(quoteWarehousePurchase(light,purchaseAt(periods,'2026-03-15')).amount,150);
assert.deepEqual(tableCost(expenseTube),{value:16,unit:'г'});
const {warehouseReceiptUnitCost}=await import('../../core/inventory/warehouse-pricing.js');
assert.equal(warehouseReceiptUnitCost(1360,netContents(100,15,'г')),tableCost(expenseTube).value,
  'The catalog and the stock card use the same receipt rate');
const actualOnly={...expenseTube,supplierOffers:[{offerId:'supplier',effectivePrice:1360,unitsPerOffer:null}],basePriceSource:'primary-offer'};
assert.deepEqual(tableCost(actualOnly),{value:16,unit:'г'});
assert.equal(expenseUnitCost(actualOnly,'г'),tableCost(actualOnly).value);
const overviewSource=read('core/inventory/product-overview.js');
const overviewStart=overviewSource.indexOf('function consumptionUnitCost('),overviewEnd=overviewSource.indexOf('function actualInventoryConsumption(',overviewStart);
assert.ok(overviewStart>=0&&overviewEnd>overviewStart);
const cardCost=new Function('stockTableReplacementUnitCost','money',
  overviewSource.slice(overviewStart,overviewEnd)+'\nreturn consumptionUnitCost;')(
  tableCost,value=>Number(value).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽');
assert.equal(cardCost(actualOnly),'16 ₽/г');
assert.equal(cardCost({...actualOnly,lastPurchasePrice:12}),'16 ₽/г');
const unpriced={...actualOnly,supplierOffers:[],baseUnitPrice:null,consumeUnitPrice:null};
assert.equal(cardCost(unpriced),'','No local fallback to a purchase price');
assert.equal(tableCost(unpriced),null);
assert.equal(expenseUnitCost(unpriced,'г'),null);
assert.match(overviewSource,/\['baseUnitPrice', 'Себестоимость', consumptionUnitCost\(item\)\]/);
assert.match(overviewSource,/\['basePrice', 'Закупка', money\(stockTableCurrentPurchasePrice\(item\)\)\]/);
assert.doesNotMatch(overviewSource,/function inventoryReceiptCost\(|≈/);
const liquid={...actualOnly,itemId:'CHI11N',grossWeight:107,tareWeight:20,packageQuantity:87,
  basePrice:1075.25,baseUnitPrice:12.3592,consumeUnitPrice:12.3592,
  supplierOffers:[{offerId:'supplier',listPrice:1265,discountPercent:15,effectivePrice:1075.25,unitsPerOffer:null}],lastPurchasePrice:1054/87};
assert.equal(expenseStockHelpers.stockTableCurrentPurchasePrice(liquid),1075.25);
assert.equal(cardCost(liquid),'12,36 ₽/г');
assert.equal(Math.round(expenseUnitCost(liquid,'г')*10*100)/100,123.59);
assert.equal(tableCost({...actualOnly,supplierOffers:[]}),null);
assert.deepEqual(tableCost({...actualOnly,baseUnitPrice:12.5,consumeUnitPrice:12.5}),{value:16,unit:'г'});
assert.deepEqual(tableCost({...actualOnly,unit:'шт.',baseUnitPrice:1360,nominalUnit:'г',nominalQuantity:85,packageQuantity:1}),{value:16,unit:'г'});
assert.equal(tableCost({...unpriced,consumeUnit:'мл'}),null,'No inferred density');
assert.deepEqual(tableCost({unit:'шт.',consumeUnit:'шт.',receiptUnit:'уп.',packageQuantity:10,referencePrice:120,baseUnitPrice:999}),{value:12,unit:'шт.'});
assert.deepEqual(tableCost({unit:'мл',consumeUnit:'мл',receiptUnit:'шт.',nominalUnit:'мл',nominalQuantity:1000,referencePrice:1355,baseUnitPrice:999}),{value:1.355,unit:'мл'});
assert.equal(tableCost({unit:'шт.',consumeUnit:'г',baseUnitPrice:1360}),null,'Legacy mismatched unit is not a gram rate');
assert.equal(tableCost({unit:'г',baseUnitPrice:16,consumeUnitPrice:null}),null,'Explicit unknown consumption rate is authoritative');
assert.equal(tableCost({unit:'шт.',receiptUnit:'шт.',referencePrice:0,baseUnitPrice:999}).value,0,'Zero and unknown are distinct');
assert.equal(expenseSummary([{itemId:'X7A',quantity:30,unit:'г'}],[expenseTube]).total,480);
assert.equal(expenseUnitCost({...expenseTube,packageQuantity:85},'шт.'),1360);
assert.equal(expenseUnitCost(expenseTube,'мл'),null);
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
const viewBegin=recordSource.indexOf('const finiteAmount='),viewEnd=recordSource.indexOf('function expenseQuantityTotals(',viewBegin);
assert.ok(viewBegin>=0&&viewEnd>viewBegin);
const viewCosts=new Function('text',stripStockModule(recordSource.slice(viewBegin,viewEnd))+'\nreturn recordExpenseViewCosts;')(x=>String(x??'').trim());
const fixtures=[['X7A',30,1360,85,40800],['Жид–11I',10,1075.25,85,10752.5],['10 Vol.',20,1355,1000,27100],
  ['30 Vol.',20,1355,1000,27100],['COFFEE DIVA',30,1390,85,41700],['SOFT TRUFFLE',10,1390,85,13900],['5 Vol.',60,1355,1000,81300]];
const entries=fixtures.map(([itemId,quantity],i)=>({k:String(i),procedureId:'color',itemId,quantity,unit:'г',norm:false}));
const quotes=fixtures.map(([itemId,quantity,price,capacity])=>({itemId,amount:quantity*price/capacity}));
const result=viewCosts(entries,quotes);
assert.equal(result.get('0'),480);
assert.equal(entries.reduce((sum,row)=>sum+row.quantity,0),180);
assert.ok([...result.values()].reduce((sum,amount)=>sum+amount,0)<2000);
assert.equal(viewCosts([entries[0]],[{itemId:'wrong',amount:999}]).get('0'),null,'Wrong product reply is not accepted');
assert.equal(viewCosts([entries[0]],[{itemId:'X7A',amount:null}]).get('0'),null);
assert.equal(viewCosts([entries[0]],[]).get('0'),null);
const repeated=[{...entries[0],k:'a',quantity:12},{...entries[0],k:'b',quantity:20}];
const saved=[{procedureId:'color',itemId:'X7A',unit:'г',quantity:32,amount:523.2}];
const allocated=viewCosts(repeated,[{itemId:'X7A',amount:196.2},{itemId:'X7A',amount:327}]);
assert.equal(allocated.get('a'),196.2);
assert.equal(allocated.get('b'),327);
const screenshot=[32,null,24,8,6,35,13,13,13,60].map((quantity,i)=>({k:String(i),procedureId:'color',itemId:'item'+i,unit:'г',quantity,norm:false}));
const screenQuotes=screenshot.map((entry,i)=>({itemId:entry.itemId,amount:i===0?523.2:null}));
const screenResult=viewCosts(screenshot,screenQuotes);
assert.equal(screenshot.reduce((sum,row)=>sum+(row.quantity??0),0),204);
assert.equal(screenResult.get('0'),523.2);
assert.equal(screenResult.get('1'),null);
assert.notEqual(screenResult.get('0'),43520,'Old package amount must not appear in the editor');
assert.match(recordSource,/quoteInventoryConsumption\(date,rows,pricing\)/);
assert.doesNotMatch(recordSource,/procedureConsumableSummary\(|getInventoryMovements\(|cost-repair\//);
console.log('PASS: confirmed Core rate only, saved server amounts, dated quote, 180 g and 204 g partial recipe, no purchase-price substitution');

const {default:ExcelJS}=await import('exceljs');
const {planSupplierCatalogFile}=await import('../../backend/inventory/supplier-catalog-parser.mjs');
const {planSupplierCatalogEdit}=await import('../../backend/inventory/supplier-catalog-edit-plan.mjs');
const supplierWorkbook=new ExcelJS.Workbook(), supplierSheet=supplierWorkbook.addWorksheet('Прайс');
supplierSheet.addRow(['Артикул','Наименование','Цена','Единица','Масса брутто, г','Масса тары','Масса нетто, кг']);
supplierSheet.addRow(['A','Позиция поставщика',1890,'шт.',112,'12 г',0.1]);
supplierSheet.addRow(['B','Краска 80 г по названию',500,'шт.',null,3,null]);
const supplierBase64=Buffer.from(await supplierWorkbook.xlsx.writeBuffer()).toString('base64');
const importArgs={base64:supplierBase64,filename:'supplier.xlsx'};
const catalogWithWeights=await planSupplierCatalogFile({...importArgs,catalogWeights:true});
assert.equal(catalogWithWeights.status,'READY');
const [supplierA,supplierB]=catalogWithWeights.rows;
assert.deepEqual([supplierA.grossWeight,supplierA.tareWeight,supplierA.netWeight],[112,12,100]);
assert.ok(!['grossWeight','tareWeight','netWeight'].some(key=>Object.hasOwn(supplierB,key)),
  'Weights without explicit units or only mentioned in the title are not inferred');
assert.ok(!(await planSupplierCatalogFile(importArgs)).rows.some(row=>Object.hasOwn(row,'grossWeight')),
  'Older Core catalog storage does not receive unsupported columns');
const savedWeight=planSupplierCatalogEdit({operation:'edit',input:{grossWeight:'112,5',netWeight:null},
  rows:[{id:'supplier-a',name:'Позиция'}]});
assert.deepEqual(savedWeight.patch,{grossWeight:112.5,netWeight:null});
assert.equal(savedWeight.writes[0].offer,null,'Weights alone do not trigger price/offer updates');
const supplierUI=read('core/inventory/counterparties.js');
const defaultsSource=supplierUI.slice(supplierUI.indexOf('function stockSupplierUnit('),supplierUI.indexOf('async function applyStockSupplierSelection('));
const supplierStockDefaults=new Function(defaultsSource+';return catalogStockDefaults;')();
const declaredDefaults=supplierStockDefaults(supplierA),missingDefaults=supplierStockDefaults(supplierB);
assert.deepEqual([declaredDefaults.receiptUnit,declaredDefaults.grossWeight,declaredDefaults.tareWeight,
  declaredDefaults.nominalQuantity,declaredDefaults.nominalUnit],['шт.',112,12,100,'г']);
assert.ok(!['grossWeight','tareWeight','nominalQuantity'].some(key=>Object.hasOwn(missingDefaults,key)));
console.log('PASS: supplier weights import from explicit Excel data and seed stock intake without guessing or repricing');
