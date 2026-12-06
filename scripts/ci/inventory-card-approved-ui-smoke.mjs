import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const form = readFileSync('core/inventory/stock-item-editor.js', 'utf8');
const inventory=readFileSync('core/inventory/inventory.js','utf8');
const layout = readFileSync('ui/forms/forms.css', 'utf8');
const sharedCheck = readFileSync('ui/selection/check-list.css', 'utf8');
const disclosure = readFileSync('core/inventory/orders.js', 'utf8');
const counterparties = readFileSync('core/inventory/counterparties.js', 'utf8');
const classification = readFileSync('core/inventory/classification.js', 'utf8');
const storage = readFileSync('core/inventory/storage.js', 'utf8');
// Owner contract 20.11, superseding the 16.11 Q, plus accounting section 22.11.
assert.match(inventory,/return openStockItemQEditor\(/);
assert.doesNotMatch(inventory,/function advancedItemFields\(/);
assert.match(form,/function receiptMarkup\(/);
assert.match(form,/function quantityPriceMarkup\(/);
assert.match(form,/label: 'Шт\. в упаковке'/);
assert.match(form,/label: 'Закупка, ₽'/);
assert.match(form,/disabled: receipt !== 'уп\.'/);
assert.match(form,/disabled: locked/);
assert.match(form,/label: 'Производитель'/);
assert.match(form,/field\(\{label:'Код',name:'code',value:original\.code,autocomplete:'off'/);
assert.match(form,/if\(read\('code'\)!==original\.code\)patch\.code=read\('code'\)/);
assert.doesNotMatch(form,/name:'code'[^}]*readonly:true/);
assert.doesNotMatch(form,/label: '№ позиции'/);
assert.match(form,/data-stock-groups/);
assert.match(form,/select\(\{label:'Артикул',name:'skuPair',value:String\(selectedPair\)/);
// Latest owner contract: barcode belongs to the stock card, not to the
// supplier offer editor. Duplicate physical identities must be rejected.
assert.match(form,/select\(\{label:'Штрихкод',name:'barcodePair',value:String\(selectedPair\)/);
assert.match(form,/selectedPair=index;\}[\s\S]*drawIdentifiers\(\);/);
assert.match(form,/patch\.sku=read\('sku'\);patch\.barcode=read\('barcode'\);/);
assert.match(form,/if\(barcode&&\(creating\|\|barcode!==original\.barcode\)&&getInventoryItems\(\)\.some\(row=>row\.itemId!==item\.itemId&&stockIdentifierPairs\(row\)\.some\(pair=>pair\.barcode===barcode\)\)\)/);
assert.match(inventory,/stockTableLinkedBarcode/);
assert.match(inventory,/label:'Артикул \/ Штрихкод'/);
const sections=['Позиция','Классификация','Расход','Продажа','Запас и контроль','Учёт'];
const indices=sections.map(label=>form.indexOf("panel('"+label+"'"));
assert.ok(indices.every((index,i)=>index>=0&&(!i||index>indices[i-1])), 'Six approved sections in order');
assert.match(form,/checked: original\.consumeOn/);
assert.match(form,/checked: original\.saleOn/);
assert.match(form,/numberField\('Количество расхода'/);
assert.match(form,/numberField\('Себестоимость'/);
assert.match(form,/numberField\('Цена продажи'/);
assert.match(form,/numberField\('Критический остаток'/);
assert.match(form,/numberField\('Желаемый остаток'/);
assert.doesNotMatch(form,/label: 'Поставщик'|data-inventory-conversion/);
assert.match(disclosure,/<details data-inventory-order-excluded/);
assert.match(sharedCheck,/border-radius:8px/);
assert.match(sharedCheck,/color:var\(--text\);font-size:19px/);
assert.doesNotMatch(layout,/\.ui-compact-check__mark|\.accordion-chevron/);
// Supplier row opens a data-only Q; only its independent compact check chooses it.
assert.match(counterparties, /if \(row\) openCatalogProductDetails\(row, catalogLinkStatuses\.get/);
assert.doesNotMatch(counterparties, /if \(check\) check\.click\(\);/);
const details = counterparties.slice(counterparties.indexOf('function openCatalogProductDetails('),
  counterparties.indexOf('function catalogItemList('));
assert.match(details, /\['Артикул',/);
assert.match(details, /\['Краткое название', stockItem\?\.name \|\| row\.shortName/);
assert.doesNotMatch(details, /data-company-selection-card|data-company-product-check/);
assert.match(counterparties, /catalog\/link-status/);
assert.match(counterparties, /label: 'Скидка по договору', name: 'discountPercent'/,
  'Agreement discount belongs to the canonical Counterparty editor, not Stock card');
assert.match(counterparties, /input\.discountPercent = discount/);
assert.match(counterparties, /counterpartyFieldMismatch\(input, stored\)/);
assert.doesNotMatch(counterparties, /function openSupplierBatchPrices\(/);
assert.match(counterparties, /catalog\/bulk/);
assert.match(counterparties, /function openSupplierProductEditor\(/);
assert.match(counterparties, /data-company-product-edit/);
assert.match(counterparties, /\['Стоимость', money\(supplierEffectivePrice\(row, company\)\)\]/);
const supplierQ = counterparties.slice(counterparties.indexOf('function openCatalogProductDetails('),
  counterparties.indexOf('function catalogItemList('));
assert.doesNotMatch(supplierQ, /row\.actualPrice|inventoryItem\.update/);
assert.match(counterparties, /value: 'discountPercent', label: 'Скидка по позиции, %'/);
assert.match(counterparties, /openCompanyEditor\(\s*company,\s*saved\s*=>/);
assert.match(counterparties, /unitsPerOffer/);
assert.match(classification, /createInventoryCriterion\(name,color\)/);
assert.match(classification, /updateInventoryCriterion\(d\.groupId,\{name,\.\.\.\(color\?\{color\}:\{\}\)\}\)/);
const transfer = readFileSync('core/inventory/movement-transfer.js','utf8');
assert.match(transfer, /await transferInventoryStock\(/);
assert.doesNotMatch(storage, /transferInventoryStock|reconcileLegacyInventoryStorage|legacyInventoryLocations/);
assert.doesNotMatch(transfer, /assignmentItemIds|unassignInventoryStorageItems|emptyAssignment/);
assert.match(transfer, /quantityValid/);
const transferMeasure=readFileSync('core/inventory/stocktake-units.js','utf8');
assert.match(transferMeasure,/Укажите положительное количество/);
assert.match(transfer,/stockTransferMeasure\(item,draft\)/);
assert.doesNotMatch(transfer,/quantityUnit|transferUnits|tableMode/);
assert.match(storage, /updateInventoryStorageLocation/);
console.log('PASS: compact inventory receipt/nominal/consumption UI and Core group/storage/supplier Q controls');

// Regression: the bulk editor and the Q use the exact same price/lock
// contract, including a linked supplier with an absent or zero price.
const purchaseCode=form.slice(form.indexOf('function supplierPurchase('),form.indexOf('export function stockPackPieces('));
const purchase=new Function(purchaseCode+'\nreturn supplierPurchase;')();
assert.deepEqual(purchase({referencePrice: 120}),{locked:false,value:120});
assert.deepEqual(purchase({referencePrice:120,primaryOfferId:'o',basePriceSource:'primary-offer',basePrice:0}),{locked:true,value:0});
assert.deepEqual(purchase({referencePrice:120,primaryOfferId:'o'}),{locked:true,value:''});
assert.deepEqual(purchase({referencePrice:120,primaryOfferId:'o',basePriceSource:'primary-offer',basePrice:90}),{locked:true,value:90});
assert.match(inventory,/supplierPurchase\(item\)\.value/);
// The new inline price cell must retain the same supplier lock as the
// three data-audit paths, including per-row and mass assignment protection.
assert.match(inventory,/if\(edit\?\.active&&!supplierPurchase\(item\)\.locked\)return stockTableCellEditor/);
assert.match(inventory,/const locked = definition\.value === 'referencePrice' && supplierPurchase\(item\)\.locked/);
assert.match(inventory,/items\.filter\(item => supplierPurchase\(item\)\.locked\)/);
assert.match(inventory,/if \(perItem && definition\.value === 'referencePrice' && supplierPurchase\(item\)\.locked\) continue/);
assert.doesNotMatch(inventory,/itemPrimaryPrice\(/);
console.log('PASS: stock and bulk editor share one supplier price/lock mechanism');

/* Owner-approved stock mobile field order: use the actual picker function. */
const pickerCode=inventory.slice(inventory.indexOf('function stockMobileEditFields('),inventory.indexOf('function openStockMobileEditor('));
const pickerCriteria=[{id:'criterion',name:'Критерий'},{id:'value',name:'Значение'},{id:'manufacturer',legacyField:'manufacturer',name:'Производитель'}];
const pickerColumns=['position','code','name','catalogName','receiptUnit','packageQuantity','tareWeight','consumeQuantity','supplierNames','price','targetStock','minStock','classification','sku','unit','grossWeight','salePrice','canConsume'].map(key=>({key,label:key}));
const picker=new Function('inventoryCriterionGroups','stockDesktopColumns','stockTableField','stockTableDraftContext',pickerCode+'\nreturn stockMobileEditFields;')(()=>pickerCriteria,()=>pickerColumns,(item,key)=>key!=='tareWeight'||item.tare, item=>item);
const expectedPickerKeys=['position','code','name','catalogName','sku','barcode','criterion:manufacturer','criterion:criterion','criterion:value','supplierNames','receiptUnit','packageQuantity','consumeUnit','contentAmount','canConsume','consumeQuantity','price','canSell','saleMarkup','saleMarkupMode','minStock','targetStock'];
const pickerEdit={changes:new Map()};
assert.deepEqual(picker([{itemId:'a'}],pickerEdit).map(x=>x.key),expectedPickerKeys);
assert.deepEqual(picker([{itemId:'a',tare:true}],pickerEdit).map(x=>x.key),[...expectedPickerKeys.slice(0,16),'tareWeight',...expectedPickerKeys.slice(16)]);
assert.deepEqual(picker([{itemId:'a'}],pickerEdit).map(x=>x.section),[0,0,0,0,0,0,1,1,1,1,2,2,2,2,2,2,3,3,3,3,4,4]);
assert.match(inventory,/stock-mobile-edit-fields/);
assert.match(inventory,/inlineEditorMenuFooter\(\{disabled:true\}\)/);
const pickerCSS=readFileSync('ui/v2/v2.css','utf8');
assert.match(pickerCSS,/\[data-inline-editor-menu-footer\]>button\{[^}]*flex:0 0 auto;width:auto;[^}]*height:var\(--ui-button-height\)/);
assert.match(pickerCSS,/stock-mobile-edit-fields\{grid-template-columns:minmax\(0,1fr\);gap:12px\}/);
console.log('PASS: stock mobile editor ordered groups, conditional tare and compact shared action');

const desktopFieldsCode=inventory.slice(inventory.indexOf('function stockDesktopEditColumns('),inventory.indexOf('function stockDesktopItemTable('));
const desktopFields=new Function('stockTableClassificationGroups',desktopFieldsCode+'\nreturn stockDesktopEditColumns;')(()=>[{id:'category',name:'Категория'},{id:'productType',name:'Тип'}]);
const mergedKeys=['sku','name','classification','unit','grossWeight','canConsume','salePrice','position','minStock','targetStock'];
const splitKeys=desktopFields(mergedKeys.map(key=>({key,label:key})),[{id:'category'},{id:'productType'}]).map(x=>x.key);
assert.deepEqual(splitKeys,['position','name','sku','barcode','criterion:category','criterion:productType','consumeUnit','contentAmount','netWeight','canConsume','canSell','saleMarkup','saleMarkupMode','minStock','targetStock']);
const widthCode=inventory.slice(inventory.indexOf('function stockEditorColumnWidth('),inventory.indexOf('function stockEditorColumnHeader('));
const editorWidth=new Function(widthCode+'\nreturn stockEditorColumnWidth;')();
assert.equal(editorWidth('identity'),110);
assert.equal(editorWidth('position'),56);
assert.equal(editorWidth('canConsume'),72);
assert.equal(editorWidth('saleMarkupMode'),72);
assert.ok(editorWidth('catalogName')>editorWidth('consumeUnit'));
console.log('PASS: independent edit fields, compact stock table widths and stable order');

/* The stock overview and named warehouse list must share one positive-balance rule. */
const targetSource=readFileSync('core/inventory/stock-targets.js','utf8');
const overviewSource=readFileSync('core/inventory/product-overview.js','utf8');
const balanceSource=targetSource.slice(targetSource.indexOf('export const itemLocationBalance'),targetSource.indexOf('export function inventoryDisplayBalance')).replaceAll('export ','');
const scopeSource=overviewSource.slice(overviewSource.indexOf('function itemCardScopes('),overviewSource.indexOf('// Use the existing shared horizontal card rail'));
const cardScopes=new Function('inventoryLocations','const INVENTORY_TOTAL_SCOPE="total";'+balanceSource+'\n'+scopeSource+'\nreturn itemCardScopes;')(()=>[{locationId:'primary',isPrimary:true},{locationId:'beauty'},{locationId:'anapa'},{locationId:'tiny'},{locationId:'negative'}]);
assert.deepEqual(cardScopes({balance:0,locationBalances:[],assignedStorageLocations:['beauty']}),['total']);
assert.deepEqual(cardScopes({balance:157,locationBalances:[{locationId:'beauty',balance:0},{locationId:'anapa',balance:157},{locationId:'tiny',balance:0},{locationId:'negative',balance:-1}]}),['total','anapa']);
assert.deepEqual(cardScopes({balance:0.001,locationBalances:[{locationId:'tiny',balance:0.001}]}),['total','tiny']);
assert.deepEqual(cardScopes({balance:0,locationBalances:[{locationId:'primary',balance:0},{locationId:'anapa',balance:0}],locationTargets:[{locationId:'beauty',targetStock:20}]}),['total']);
assert.deepEqual(cardScopes({balance:10,locationBalances:[{locationId:'primary',balance:10}]}),['total','primary']);
console.log('PASS: aggregate card survives zero; only actual positive named warehouse balances create cards');

/* Z2 operation scope is identical for order, stocktake and transfer. */
const operationSource=readFileSync('core/inventory/stock-catalog.js','utf8');
const operationCode=operationSource.slice(operationSource.indexOf('export function stockOperationItems('),operationSource.indexOf('export function buildStockCatalogGroups(')).replaceAll('export ','');
const scoped=new Function('stockRootCriterion','stockNestedCriteria',operationCode+'\nreturn {stockOperationItems,stockOperationLevels,stockOperationCompanies};')(criteria=>criteria[0],criteria=>criteria.slice(1));
const operationItems=[{itemId:'a',manufacturer:'CHI',supplierOffers:[{counterpartyId:'1'},{counterpartyId:'3',isActive:false}]},{itemId:'b',manufacturer:'Other',supplierOffers:[{counterpartyId:'2'}]},{itemId:'c',manufacturer:'',supplierOffers:[]}];
const operationCriteria=[{id:'manufacturer'},{id:'category'},{id:'type'}];
assert.deepEqual(scoped.stockOperationItems(operationItems,'CHI').map(x=>x.itemId),['a']);
assert.deepEqual(scoped.stockOperationItems(operationItems,'CHI',['a','b']).map(x=>x.itemId),['a']);
assert.deepEqual(scoped.stockOperationItems(operationItems,'Без производителя').map(x=>x.itemId),['c']);
assert.deepEqual(scoped.stockOperationItems(operationItems).map(x=>x.itemId),['a','b','c']);
assert.deepEqual(scoped.stockOperationLevels(operationCriteria,'CHI').map(x=>x.id),['category','type']);
assert.deepEqual(scoped.stockOperationLevels(operationCriteria).map(x=>x.id),['manufacturer','category','type']);
assert.deepEqual(scoped.stockOperationCompanies([{id:'1'},{id:'2'},{id:'3'}],operationItems,'CHI').map(x=>x.id),['1']);
assert.match(inventory,/openInventoryOrderFromStock\(root,selected,onSaved,\{manufacturer\}\)/);
assert.match(inventory,/stockOperationLevels\(criteria,manufacturer,stockDisplayLevels/);
assert.match(transfer,/stockOperationItems\(stock,manufacturer,selectedItemIds\)/);
assert.match(transfer,/stockOperationLevels\(criteria,manufacturer\)/);
const orderSource=readFileSync('core/inventory/orders.js','utf8');
assert.match(orderSource,/stockOperationItems\(getInventoryItems\(\),manufacturerScope\)/);
assert.match(orderSource,/stockOperationCompanies\(companies,stock,manufacturerScope\)/);
console.log('PASS: common manufacturer scope for order, stocktake, transfer and linked supplier IDs');

assert.doesNotMatch(inventory,/function openInventoryAuditSelection\(|data-inventory-movement-next|function openDesktopMovementDocument\(/);
assert.match(inventory,/function openMovementDocument\(/);
assert.match(inventory,/openStockTableAudit\(root,\{scope:INVENTORY_TOTAL_SCOPE,onSaved:refresh\}\)/);
assert.match(inventory,/mobileCatalogTable\(rendered,'data-movement-mobile-list'/);
assert.match(inventory,/openMovementOperations\(event.currentTarget,root,refresh\)/);
assert.match(inventory,/movementJournalMarkup\(rows,Boolean\(term/);
console.log('PASS: movement register common filter, plus dispatch and shared document owner');

const movementOwner=inventory.slice(inventory.indexOf('function openMovementDocument('),inventory.indexOf('function openMovementEditor('));
assert.doesNotMatch(movementOwner,/name:'movementKind'|syncDirection/);
assert.match(movementOwner,/if\(!tr\|\|busy\|\|!\(target.matches/);
assert.match(movementOwner,/visibleIds.has\(String\(item.itemId\)\)\|\|activeRows\(\).has/);


// Product analytics must display the actual server timeline and not mask an
// absent rate. Exercise the exact rendering/selection functions used in Q.
const analyticsSource=overviewSource.slice(overviewSource.indexOf('const historyDate ='),overviewSource.indexOf('export function openInventoryProductOverview(')).replace(/^export /gm,'');
const analytics=new Function('num','escapeHtml','stockTableCurrentPurchasePrice','stockTableReplacementUnitCost','inventoryTable',
  analyticsSource+'\nreturn {itemAnalyticsMarkup,itemHistoryAt};')(
  (v,d)=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:d}),String,i=>i.basePrice,
  i=>i.consumeUnitPrice==null?null:{value:i.consumeUnitPrice},
  (rows,columns)=>rows.map(r=>columns.map(c=>c.render(r)).join('|')).join('\n'));
const analyticsItem={itemId:'11N',receiptUnit:'шт.',consumeUnit:'г',basePrice:1075.25,grossWeight:107,tareWeight:20,netPackageWeight:87,consumeUnitPrice:null};
const analyticsData={itemId:'11N',today:'2026-12-06',unit:'г',receiptUnit:'шт.',purchasePrice:1075.25,gross:107,tare:20,net:87,contents:87,unitCost:null,status:'missing-period',periods:[]};
const missingAnalytics=analytics.itemAnalyticsMarkup(analyticsItem,analyticsData,'','');
assert.match(missingAnalytics,/Core не сформировал период/);
assert.match(missingAnalytics,/Не рассчитано/);
assert.match(missingAnalytics,/87 г/);
assert.match(missingAnalytics,/1\s075,25/);
const periods=[{effectiveFrom:'2012-01-01',effectiveTo:'2026-01-01',unitCost:8,receiptEquivalent:696},{effectiveFrom:'2026-01-01',effectiveTo:null,unitCost:12.3592,receiptEquivalent:1075.2504}];
assert.equal(analytics.itemHistoryAt(periods,'2011-01-01').unitCost,8);
assert.equal(analytics.itemHistoryAt(periods,'2025-12-31').unitCost,8);
assert.equal(analytics.itemHistoryAt(periods,'2026-01-01').unitCost,12.3592);
const knownAnalytics=analytics.itemAnalyticsMarkup(analyticsItem,{...analyticsData,status:'known',periods,unitCost:12.3592},'','2015-04-04');
assert.match(knownAnalytics,/8 ₽ \/ г/);
assert.match(knownAnalytics,/12,3592 ₽/);
assert.match(knownAnalytics,/04\.04\.2015/);
assert.match(knownAnalytics,/type="range"/);
const failedAnalytics=analytics.itemAnalyticsMarkup(analyticsItem,null,'История недоступна (HTTP 404).','');
assert.match(failedAnalytics,/HTTP 404/);
assert.match(failedAnalytics,/87 г/);
assert.match(failedAnalytics,/Не рассчитано/);
assert.match(overviewSource,/button\(ANALYTICS_ICON/);
console.log('PASS: item analytics date selection, known and missing rate, retained source facts and HTTP failure');
