import assert from 'node:assert/strict';
import {
  normalizeStockUnit,stockUnitFacts,stockReceiptContents,stockUnitFactor,convertStockQuantity,purchasePrice,calculateStockPrice,
  normalizePriceHistory,priceAt,planPriceChange,quoteStockConsumption,stockBalances,
  planStockTransfer,planStocktake,planStockOut,
} from '../../backend/inventory/warehouse-engine.mjs';

const tube={itemId:'11N',unit:'г',receiptUnit:'шт.',consumeUnit:'г',grossWeight:107,tareWeight:20,
  packageQuantity:1,nominalUnit:'мл',nominalQuantity:100,referencePrice:1075.25,
  conversionRules:[{unit:'шт.',stockPerUnit:1}]};
const price=calculateStockPrice(tube,purchasePrice(tube).value);
assert.equal(price.stockUnitCost,12.3592);
assert.equal(price.expenseUnitCost,12.3592);
assert.equal(stockUnitFacts(tube).netWeight,87);
assert.equal(stockUnitFacts(tube).contentsPerReceipt,87);
assert.equal(stockUnitFactor(tube,'шт.'),87,'A stale 1-piece factor must not override net contents');
assert.equal(convertStockQuantity(tube,2,'шт.','г'),174);
assert.equal(convertStockQuantity(tube,174,'г','шт.'),2);
assert.equal(convertStockQuantity(tube,43.5,'г','шт.'),0.5);
assert.equal(convertStockQuantity(tube,0,'г','шт.'),0);
assert.throws(()=>convertStockQuantity(tube,0.5,'шт.','г',{wholeReceipt:true}));
assert.equal(stockUnitFactor(tube,'мл'),null,'Do not infer density');
assert.equal(calculateStockPrice({...tube,grossWeight:20,tareWeight:20},1075.25).stockUnitCost,null);
assert.equal(calculateStockPrice({...tube,grossWeight:null,tareWeight:null,conversionRules:[],nominalUnit:null,nominalQuantity:null},1075.25).stockUnitCost,null);
assert.equal(calculateStockPrice({...tube,grossWeight:null,tareWeight:null,conversionRules:[],packageQuantity:85},1360).stockUnitCost,null,'Pack count is not net mass');
assert.equal(calculateStockPrice({...tube,grossWeight:100,tareWeight:15},1389.75).stockUnitCost,16.35);
assert.equal(calculateStockPrice({...tube,grossWeight:87,tareWeight:null},1075.25).stockUnitCost,12.3592);
assert.equal(calculateStockPrice(tube,0).stockUnitCost,0);
assert.equal(calculateStockPrice(tube,null).stockUnitCost,null);
const piece={itemId:'piece',unit:'шт.',receiptUnit:'шт.',consumeUnit:'г',grossWeight:100,tareWeight:15,packageQuantity:1,
  conversionRules:[{unit:'г',stockPerUnit:1}]};
assert.equal(calculateStockPrice(piece,1360).stockUnitCost,1360);
assert.equal(calculateStockPrice(piece,1360).expenseUnitCost,16);
assert.equal(convertStockQuantity(piece,85,'г','шт.'),1);
assert.equal(convertStockQuantity(piece,2,'шт.','г'),170);
assert.equal(calculateStockPrice({unit:'мл',receiptUnit:'шт.',nominalUnit:'мл',nominalQuantity:250,packageQuantity:1},1000).stockUnitCost,4);
assert.equal(calculateStockPrice({unit:'шт.',receiptUnit:'уп.',packageQuantity:12},1200).stockUnitCost,100);
assert.equal(calculateStockPrice({unit:'шт.',receiptUnit:'уп.',packageQuantity:1.5},1200).stockUnitCost,null);
assert.equal(purchasePrice({...tube,primaryOfferId:'supplier'},[{offerId:'supplier',agreementPriced:true,listPrice:1635,discountPercent:15,unitsPerOffer:170}]).value,1389.75);
assert.equal(calculateStockPrice(tube,purchasePrice({...tube,primaryOfferId:'supplier'},[{offerId:'supplier',actualPrice:1075.25,unitsPerOffer:170}]).value).stockUnitCost,12.3592,'Supplier packaging is not the stock card');
assert.equal(normalizeStockUnit('ГРАММОВ'),'г');

const history=[{effectiveFrom:'2012-01-01',unitCost:8,catalogId:'old'},{effectiveFrom:'2026-01-01',unitCost:12.3592,catalogId:'new'}];
assert.equal(priceAt(history,'2011-01-01').unitCost,8);
assert.equal(priceAt(history,'2025-12-31').unitCost,8);
assert.equal(priceAt(history,'2026-01-01').unitCost,12.3592);
assert.throws(()=>priceAt(history,'2026-02-31'));
assert.throws(()=>normalizePriceHistory([...history,history[0]]));
assert.equal(quoteStockConsumption(tube,history,{date:'2012-03-01',quantity:16,unit:'г'}).amount,128);
assert.equal(quoteStockConsumption(tube,history,{date:'2026-12-06',quantity:16,unit:'г'}).amount,197.7472);
assert.equal(quoteStockConsumption(tube,[],{date:'2026-12-06',quantity:16,unit:'г'}).amount,null);
assert.equal(quoteStockConsumption(tube,[{effectiveFrom:'2012-01-01',unitCost:0}],{date:'2026-12-06',quantity:16,unit:'г'}).amount,0);
assert.equal(quoteStockConsumption(piece,[{effectiveFrom:'2012-01-01',unitCost:1360}],{date:'2026-12-06',quantity:16,unit:'г'}).amount,256);
const next=planPriceChange(tube,history,{effectiveFrom:'2027-01-01',receiptPrice:1740,catalogId:'future',today:'2026-12-06'});
assert.equal(next.currentUnitCost,12.3592);
assert.equal(next.periods.length,3);
assert.equal(priceAt(next.periods,'2027-01-01').unitCost,20);
assert.equal(priceAt(next.periods,'2012-03-01').unitCost,8);
assert.equal(planPriceChange(tube,history,{effectiveFrom:'2026-12-06',receiptPrice:1075.25,today:'2026-12-06'}).changed,false);
assert.throws(()=>planPriceChange(tube,history,{effectiveFrom:'2026-01-01',receiptPrice:1740,today:'2026-12-06'}));
assert.equal(planPriceChange(tube,history,{effectiveFrom:'2026-01-01',receiptPrice:1740,today:'2026-12-06',correct:true}).currentUnitCost,20);
assert.deepEqual(history,[{effectiveFrom:'2012-01-01',unitCost:8,catalogId:'old'},{effectiveFrom:'2026-01-01',unitCost:12.3592,catalogId:'new'}]);

const complete=(lines,kind='RECEIPT')=>({kind,status:'completed',lines});
const line=(storageLocationId,direction,quantity)=>({itemId:'11N',storageLocationId,direction,quantity});
const ledger=[complete([line('primary','IN',174)]),{status:'planned',lines:[line('primary','OUT',87)]}];
const before=stockBalances(ledger);
assert.deepEqual(before.items,[{itemId:'11N',balance:174}]);
const transfer=planStockTransfer({item:tube,balances:before,from:'primary',to:'travel',value:1,unit:'шт.'});
assert.deepEqual(transfer.lines,[line('primary','OUT',87),line('travel','IN',87)]);
assert.throws(()=>planStockTransfer({item:tube,balances:before,from:'primary',to:'travel',value:3,unit:'шт.'}),/Недостаточно/);
assert.throws(()=>planStockTransfer({item:tube,balances:before,from:'primary',to:'primary',value:1,unit:'шт.'}));
const after=stockBalances([...ledger,complete(transfer.lines,'TRANSFER')]);
assert.equal(after.items[0].balance,174);
assert.equal(after.locations.find(x=>x.locationId==='travel').balance,87);
assert.equal(planStocktake({item:tube,balances:after,location:'travel',actual:'',unit:'г'}),null);
const zero=planStocktake({item:tube,balances:after,location:'travel',actual:0,unit:'г'});
assert.equal(zero.actualQuantity,0);
assert.deepEqual(zero.lines,[{...line('travel','OUT',87),expectedQuantity:87,actualQuantity:0}]);
const observed=planStocktake({item:tube,balances:after,location:'travel',grossWeight:63.5,containers:1});
assert.equal(observed.actualQuantity,43.5);
assert.equal(observed.lines[0].quantity,43.5);
assert.throws(()=>planStocktake({item:tube,balances:after,location:'travel',grossWeight:108,containers:1}));
assert.equal(planStocktake({item:tube,balances:after,location:'travel',grossWeight:107,containers:1}).lines.length,0);
const exhausted=stockBalances([...ledger,complete(transfer.lines,'TRANSFER'),complete(zero.lines,'STOCKTAKE')]);
assert.ok(!exhausted.locations.some(x=>x.locationId==='travel'));
assert.throws(()=>stockBalances([complete([line('primary','OUT',1)])]),/Отрицательный/);
const expense=planStockOut({item:tube,balances:after,location:'travel',value:16,unit:'г',kind:'CONSUMPTION',date:'2026-12-06',history});
assert.equal(expense.quote.amount,197.7472);
assert.equal(expense.lines[0].quantity,16);
assert.throws(()=>planStockOut({item:tube,balances:after,location:'travel',value:88,unit:'г',kind:'CONSUMPTION',date:'2026-12-06',history}));
assert.equal(planStockOut({item:tube,balances:after,location:'travel',value:16,unit:'г',kind:'CONSUMPTION',date:'2026-12-06',history:[]}).lines[0].costKnown,false);
console.log('PASS: new Professional warehouse engine: units, receipt price, cost, dated history, ledger balances, transfer, stocktake and expense plans; no Core calculation dependency');

assert.equal(priceAt([{effectiveFrom:'2012-01-01',unitCost:8},{effectiveFrom:'2026-01-01',unitCost:null}],'2026-12-06').unitCost,null);

// Exact owner-reported card, including contradictory obsolete values.
const owner11N={itemId:'owner-11N-fixture',unit:'Гр',receiptUnit:null,consumeUnit:'г',grossWeight:100,tareWeight:15,
  nominalQuantity:100,nominalUnit:'г',packageQuantity:1,conversionRules:[{unit:'шт.',stockPerUnit:1}],referencePrice:1075.25};
assert.equal(stockUnitFacts(owner11N).receiptUnit,'шт.');
assert.equal(stockUnitFacts(owner11N).netWeight,85);
assert.equal(stockUnitFacts(owner11N).contentsPerReceipt,85);
assert.equal(calculateStockPrice(owner11N,1075.25).stockUnitCost,12.65);
assert.equal(calculateStockPrice(owner11N,1075.25).expenseUnitCost,12.65);
assert.equal(convertStockQuantity(owner11N,2,'шт.','г'),170);
assert.equal(convertStockQuantity(owner11N,170,'г','шт.'),2);
assert.equal(calculateStockPrice({...owner11N,grossWeight:15,tareWeight:15},1075.25).stockUnitCost,null);
assert.equal(calculateStockPrice({...owner11N,grossWeight:null,tareWeight:null,nominalQuantity:null,packageQuantity:85},1075.25).stockUnitCost,null);
console.log('PASS: 11N 100-15=85; 1075.25/85=12.65; stale nominal/pack/factor cannot override net mass');

const gramNominal={unit:'шт.',receiptUnit:'шт.',consumeUnit:'г',grossWeight:100,tareWeight:null,nominalQuantity:75,nominalUnit:'г',packageQuantity:99};
assert.deepEqual(stockReceiptContents(gramNominal),{mode:'nominal',unit:'г',quantity:100,grossWeight:null,tareWeight:null,netWeight:null});
assert.equal(calculateStockPrice(gramNominal,1000).expenseUnitCost,10);
assert.deepEqual(stockReceiptContents({...gramNominal,tareWeight:15}),{mode:'mass',unit:'г',quantity:85,grossWeight:100,tareWeight:15,netWeight:85});
const liquid={...gramNominal,consumeUnit:'мл',nominalQuantity:250,nominalUnit:'мл',grossWeight:100,tareWeight:15};
assert.deepEqual(stockReceiptContents(liquid),{mode:'nominal',unit:'мл',quantity:250,grossWeight:null,tareWeight:null,netWeight:null});
assert.equal(calculateStockPrice(liquid,1000).expenseUnitCost,4);
assert.equal(stockUnitFactor(liquid,'г'),null);
assert.deepEqual(stockReceiptContents({...gramNominal,receiptUnit:'уп.',packageQuantity:12}),{mode:'pack',unit:'шт.',quantity:12,grossWeight:null,tareWeight:null,netWeight:null});
assert.equal(stockReceiptContents({...gramNominal,consumeUnit:'шт.'}).quantity,1);
console.log('PASS: one receipt amount, grams without tare are nominal, weighed net derived, ml ignores stale mass, pack count only for pack');

for(const alias of ['г','г.','гр','Гр.','грамм','граммы','граммов','gr','g'])assert.equal(normalizeStockUnit(alias),'г');
