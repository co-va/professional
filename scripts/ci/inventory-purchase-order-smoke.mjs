import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const orderSource = readFileSync('core/inventory/orders.js', 'utf8');
const counterpartySource = readFileSync('core/inventory/counterparties.js', 'utf8');
const inventoryUI = readFileSync('core/inventory/inventory.js', 'utf8');
const service = readFileSync('core/inventory/service.js', 'utf8');
const excel = readFileSync('core/inventory/excel-v2.js', 'utf8');
const inventoryEntrypoint = readFileSync('core/inventory/index.js', 'utf8');
const thresholdHelpers = readFileSync('core/inventory/completeness.js', 'utf8');
const layoutCss = readFileSync('ui/layout/layout.css', 'utf8');
const data=await import('../../core/inventory/data.js');
globalThis.window={dispatchEvent:()=>true};
data.applyInventorySnapshot({ items: [
  { itemId:'target-only',name:'1', balance: 100, minStock: 1.5, targetStock: 4, unit: 'г', packageQuantity: 60 },
  { itemId:'needed',name:'2', balance: 50, minStock: 1, targetStock: 3, unit: 'г', packageQuantity: 60 },
  { itemId:'irrelevant',name:'3', balance: 0, minStock: 0, targetStock: 0, unit: 'г', packageQuantity: 60 },
  { itemId:'manual',name:'4', balance: 300, minStock: 30, targetStock: 100, unit: 'шт.' },
] });
assert.deepEqual(data.inventoryOrderSuggestions('target').map(x => x.itemId), ['target-only', 'needed']);
assert.deepEqual(data.inventoryOrderSuggestions('minimum').map(x => x.itemId), ['needed']);
assert.ok(!data.inventoryOrderSuggestions('target').some(x => x.itemId === 'irrelevant'));
assert.deepEqual(data.getInventoryOrders(), []);

// People enter whole tubes and fractions, not grams of minimum/target stock.
const threshold = new Function(thresholdHelpers.replace(/^export /gm, '')
  + '\nreturn { inventoryStockThresholdInput, inventoryStockThresholdStored, inventoryStockBalanceInThresholdUnits };')();
const colour = { unit: 'г', packageQuantity: 60 };
assert.equal(threshold.inventoryStockThresholdStored(colour, 0.5), 0.5);
assert.equal(threshold.inventoryStockThresholdStored(colour, 1), 1);
assert.equal(threshold.inventoryStockThresholdStored(colour, 1.5), 1.5);
assert.equal(threshold.inventoryStockThresholdInput(colour, 0.5), 0.5);
assert.equal(threshold.inventoryStockThresholdInput(colour, 1), 1);
assert.equal(threshold.inventoryStockThresholdStored({ unit: 'шт.', packageQuantity: 1 }, 3), 3);
assert.equal(threshold.inventoryStockThresholdStored({unit:'г'}, 0.5), 0.5);
assert.equal(threshold.inventoryStockBalanceInThresholdUnits({unit:'г',balance:30,packageQuantity:60}), 0.5);
assert.equal(threshold.inventoryStockBalanceInThresholdUnits({unit:'г',balance:0,packageQuantity:null}), 0);
assert.equal(threshold.inventoryStockBalanceInThresholdUnits({unit:'г',balance:20,packageQuantity:null,netPackageWeight:50}), 0.4);

// 0.5 tube is already urgent; above 0.5 but below 1 is recommended;
// every suggestion replenishes to target and buys whole packages.
data.applyInventorySnapshot({ items: [
  { itemId:'half-tube',name:'5',unit:'г',packageQuantity:60,balance:30,minStock:0.5,targetStock:1 },
  { itemId:'three-quarter',name:'6',unit:'г',packageQuantity:60,balance:45,minStock:0.5,targetStock:1 },
  { itemId:'full-tube',name:'7',unit:'г',packageQuantity:60,balance:60,minStock:0.5,targetStock:1 },
  { itemId:'no-threshold',name:'8',unit:'г',packageQuantity:60,balance:0,minStock:0,targetStock:0 },
  { itemId:'never-configured-absent-colour',name:'9',unit:'г',packageQuantity:60,balance:0,minStock:null,targetStock:null },
  { itemId:'one-sided-min-zero',name:'10',unit:'г',packageQuantity:60,balance:0,minStock:0,targetStock:null },
  { itemId:'known-net-weight',name:'11',unit:'г',packageQuantity:null,netPackageWeight:50,balance:20,minStock:0.5,targetStock:1 },
  { itemId:'zero-without-size',name:'12',unit:'г',packageQuantity:null,balance:0,minStock:0.5,targetStock:1 },
  { itemId:'large-stock',name:'13',unit:'г',packageQuantity:60,balance:90,minStock:1.5,targetStock:3 },
] });
assert.deepEqual(data.inventoryOrderSuggestions('minimum').map(x=>x.itemId), ['half-tube','never-configured-absent-colour','one-sided-min-zero','known-net-weight','large-stock']);
assert.deepEqual(data.inventoryOrderSuggestions('target').map(x=>x.itemId), ['half-tube','three-quarter','never-configured-absent-colour','one-sided-min-zero','known-net-weight','large-stock']);
assert.equal(data.inventoryOrderSuggestions('minimum')[0].suggestedQuantity, 30);
assert.equal(data.inventoryOrderSuggestions('target')[1].urgency, 'normal');
assert.equal(data.inventoryOrderSuggestions('target')[0].urgency, 'urgent');
assert.ok(!data.inventoryOrderSuggestions('target').some(item=>item.itemId==='zero-without-size'));
assert.deepEqual(data.getInventoryOrders(), []);


// Z1 must be a list of persisted order documents, not the automatic
// replenishment suggestions from InventoryItem. Test the rendered result.
const listStart = orderSource.indexOf('function orderListMarkup(');
const listEnd = orderSource.indexOf('function refreshOrderList(', listStart);
assert.ok(listStart >= 0 && listEnd > listStart, 'Missing Orders Z1 document list');
const makeOrderList = (orders) => new Function(
  'getInventoryOrders', 'emptyState', 'v2ListEntries', 'v2ListEntry',
  'dateLabel', 'statusLabel', 'orderNumber', 'escapeHtml', 'inventoryTable', 'inventoryRowButton', 'rubles',
  orderSource.slice(listStart, listEnd) + '\nreturn orderListMarkup;',
)(
  () => orders,
  (title, description) => `EMPTY: ${title} | ${description}`,
  items => items.join('\n'),
  row => JSON.stringify(row),
  value => String(value || ''),
  value => ({ formed:'Сформирован', paid:'Оплачен', received:'Получен' })[value] || value,
  value => String(value || '').replaceAll('-', '').slice(0, 12).toUpperCase(),
  value => String(value),
  (rows,columns)=>rows.map(row=>columns.map(col=>col.render?col.render(row):row[col.key]).join('|')).join('\n'),
  (label,data,id)=>[label,data,id].join(':'),
  value=>value+' ₽',
);
const emptyOrderList = makeOrderList([])({dataset:{}});
assert.match(emptyOrderList, /Заказов пока нет/);
assert.doesNotMatch(emptyOrderList, /Осталось|Жид–8C|Купить/);
const orderRows=[{
  orderId:'test-order-1',supplier:'Поставщик',status:'formed',
  createdAt:'2026-11-15T10:00:00Z',lines:[{itemId:'colour-1'}],total:2500,
}];
const orderDocument=makeOrderList(orderRows)({dataset:{}});
assert.match(makeOrderList(orderRows)({dataset:{}},true),/2500 ₽/);
assert.match(makeOrderList(orderRows)({dataset:{inventoryOrdersStatus:'paid'}}),/Заказы не найдены/);
assert.match(makeOrderList(orderRows)({dataset:{inventoryOrdersQuery:'поставщик'}}),/TESTORDER1/);
assert.match(orderDocument, /Поставщик/);
assert.match(orderDocument, /Сформирован/);
assert.match(orderDocument, /Заказ № TESTORDER1/);
assert.doesNotMatch(orderDocument, /2500 ₽/);
assert.match(orderDocument, /data-inventory-order/);
assert.doesNotMatch(orderDocument, /Осталось 0/);
assert.match(orderSource,/button\('\+',\{data:'data-inventory-add-order',aria:'Сформировать заказ'\}\)/,'Mobile Orders Z1 has an actual header plus');
assert.match(orderSource,/\{label:'\+',className:'v2-desktop-tool-primary',data:'data-inventory-add-order'/,'Desktop has the same creation action');
assert.match(orderSource,/\?\.addEventListener\('click',createOrder\)/,'The header plus invokes the shared order workflow');
assert.match(orderSource,/const createOrder=\(\)=>openInventoryOrderReview\(root,\{[^}]*combined:true/);

// Q1 is only criteria; Q2 immediately shows checked lines and the collapsed
// full catalog. No third selection step and no filtering to recommended-only.
assert.match(orderSource, /title: 'Параметры заказа'/);
assert.match(orderSource,/data-inventory-order-criteria/);
assert.match(orderSource, /name: 'orderReviewMode'/);
assert.match(orderSource, /const ORDER_MODES = \[/);
assert.match(orderSource, /\{ value: 'minimum', label: 'Минимум' \}/);
assert.match(orderSource, /\{ value: 'all', label: 'Весь каталог' \}/);
assert.doesNotMatch(orderSource, /label: 'Срочно'/);
assert.match(orderSource, /data-inventory-order-active/);
assert.match(orderSource, /data-inventory-order-excluded-list/);
assert.match(orderSource, /data-inventory-order-include/);
assert.doesNotMatch(orderSource, /name: 'orderScope'/);
assert.match(layoutCss, /:is\(\[data-inventory-audit-criteria\],\[data-inventory-order-review\]\) \.field-inline-label>\.ui-compact-check/);
assert.match(layoutCss, /:is\(\[data-inventory-audit-result\],\[data-inventory-order-balance\]\)/);
assert.match(orderSource, /data-inventory-order-balance/);
assert.match(orderSource, /const orderItemLabel =/);
assert.match(orderSource, /const orderItemBalance =/);
assert.match(orderSource, /class="data-edit-row"/);
assert.match(orderSource, /data-inventory-order-fields/);
assert.match(orderSource, /class="data-edit-row__name"/);
assert.ok(orderSource.indexOf('<details data-inventory-order-excluded') <
  orderSource.indexOf('<div data-inventory-order-active'), 'Catalog above order rows');
assert.doesNotMatch(orderSource, /'Купить ' \+ suggestedPacks\(item\)/);
const headingStart = orderSource.indexOf('const orderItemLabel =');
const headingEnd = orderSource.indexOf('const dateLabel =', headingStart);
assert.ok(headingStart >= 0 && headingEnd > headingStart);
const presentation = new Function('isTube',
  orderSource.slice(headingStart, headingEnd)
  + '\nreturn { orderItemLabel, orderItemBalance };')(
  row => ['г', 'гр', 'гр.', 'грамм', 'граммы'].includes(String(row.unit || '').toLocaleLowerCase('ru-RU')),
);
assert.equal(presentation.orderItemLabel({position:7,name:'Кр–5N'}), '№ 7 · Кр–5N');
assert.equal(presentation.orderItemBalance({unit:'Гр',balance:0,containerCount:null}), '— тюб. · 0 Гр');
assert.equal(presentation.orderItemBalance({unit:'Гр',balance:88,containerCount:2}), '2 тюб. · 88 Гр');
const planStart = orderSource.indexOf('function initialOrderLines(');
const planEnd = orderSource.indexOf('function openInventoryOrderReview(', planStart);
const plan = new Function('manufacturer', 'suggestedPacks',
  orderSource.slice(planStart, planEnd) + '\nreturn initialOrderLines;')(
  row => row.manufacturer || 'Без производителя',
  row => Math.max(1, Math.ceil(row.suggestedQuantity / (row.packageQuantity || 1))),
);
const planCatalog = [
  {itemId:'colour',manufacturer:'CHI',name:'57R',unit:'г',packageQuantity:60},
  {itemId:'lacquer',manufacturer:'Other',name:'Лак',unit:'шт.',packageQuantity:1},
];
const chosen = plan(planCatalog, [{itemId:'colour',suggestedQuantity:30,packageQuantity:60}], '', null);
assert.equal(chosen.selected.get('colour'), 1);
assert.equal(chosen.selected.has('lacquer'), false);
assert.equal(planCatalog.length, 2, 'Hidden catalog must retain all nonrecommended products');
const existingPlan = plan(planCatalog, [], '', {lines:[{itemId:'lacquer',packages:2}]});
assert.equal(existingPlan.selected.get('lacquer'), 2);
assert.equal(existingPlan.selected.has('colour'), false);

const before = orderSource.indexOf('const packSize =');
const after = orderSource.indexOf('// Q1 owns selection criteria', before);
assert.ok(before > 0 && after > before);
const packs = new Function(orderSource.slice(before, orderSource.indexOf('const isTube =', before)) + orderSource.slice(orderSource.indexOf('function suggestedPacks('), after)
  + '\nreturn suggestedPacks;')();
assert.equal(packs({ suggestedQuantity: 5, packageQuantity: 60, unit: 'г' }), 1);
assert.equal(packs({ suggestedQuantity: 61, packageQuantity: 60, unit: 'г' }), 2);
assert.equal(packs({ suggestedQuantity: 0.8, packageQuantity: 0.5, unit: 'г' }), 2);
assert.equal(packs({ suggestedQuantity: 4, unit: 'шт.' }), 4);

for (const name of [
  'workspaceHeaderContext', 'modal', 'mountModal', 'v2ZLayer', 'mountV2ZLayer',
  'v2ListEntries', 'v2ListEntry', 'list', 'compactCheck', 'setV2ZHeaderRows',
]) assert.ok(orderSource.includes(name), 'Shared UI missing: ' + name);
assert.doesNotMatch(orderSource, /<style|\.css'|\.css"/, 'Orders must not invent styles');
assert.match(orderSource,/const title='Заказы';/);
assert.match(orderSource, /variant: 'q'/);
assert.match(orderSource, /status === 'formed'/);
const supplierStart = orderSource.indexOf('const orderNumber =');
const supplierEnd = orderSource.indexOf('const headSearch =', supplierStart);
assert.ok(supplierStart >= 0 && supplierEnd > supplierStart);
const supplierFormat = new Function('getInventoryItem','getInventoryOrder',
  orderSource.slice(supplierStart, supplierEnd)
  + '\nreturn {orderNumber,supplierOrderLine};')(
  id => id === 'colour' ? {sku:'57-R',barcode:'123456789'} : null, id=>id==='linked'?{displayNumber:'12-01'}:null,
);
assert.equal(supplierFormat.orderNumber('11db0e0a-dc41-4cc0-aa77-bc99aa001122'), '11DB0E0ADC41');
assert.equal(supplierFormat.orderNumber('linked'),'000012-01');
// The Q editor must keep supplier list price and actual invoice price distinct.
const priceStart = orderSource.indexOf('const orderSupplierQuote =');
const priceEnd = orderSource.indexOf('const headSearch =', priceStart);
assert.ok(priceStart >= 0 && priceEnd > priceStart);
const { orderSupplierQuote, orderPriceInput } = new Function(
  orderSource.slice(priceStart, priceEnd) +
  '\nreturn { orderSupplierQuote, orderPriceInput };'
)();
const product = { itemId:'p', unit:'г', receiptUnit:'шт.', packageQuantity:85,
  primaryOfferId:'offer-a', supplierOffers:[
    { offerId:'offer-a', supplier:'CHI', listPrice:1389.75, actualPrice:1200, unitsPerOffer:85 },
    { offerId:'offer-b', supplier:'Other', listPrice:390, actualPrice:375, unitsPerOffer:85 },
  ],
};
assert.equal(orderSupplierQuote(product, 'CHI').price, 1389.75);
assert.equal(orderSupplierQuote(product, 'CHI').expectedPrice, 1200);
assert.equal(orderSupplierQuote(product, 'Other').price, 390);
assert.equal(orderSupplierQuote(product, 'Unknown'), null, 'Do not use wrong supplier prices');
assert.equal(orderPriceInput('1245,50'), 1245.5);
assert.equal(orderPriceInput(''), null);
assert.ok(Number.isNaN(orderPriceInput('-20')));
assert.match(orderSource, /packPrice: price \?\? 0/,
  'Invoice line price must persist on the saved purchase order');
assert.match(orderSource, /packPrice=!\(Number\(line.packPrice\)>0\)&&price>0\?price:line.packPrice/,
  'Editing a saved order must not silently replace its previous invoice price');
assert.match(orderSource, /data-inventory-order-refresh-prices/,
  'Only explicit action may refresh invoice numbers from the supplier price list');
assert.match(orderSource, /data-inventory-order-total/,
  'Q editor must show a calculated total');

assert.deepEqual(supplierFormat.supplierOrderLine({itemId:'colour',name:'Кр–57R',packages:2}), {
  title:'Арт. 57-R',secondary:'Кр–57R',right:['2 шт.'],interactive:false,
});
assert.deepEqual(supplierFormat.supplierOrderLine({itemId:'removed',name:'8A',packages:1}), {
  title:'8A',secondary:'',right:['1 шт.'],interactive:false,
});
const z2Code = orderSource.slice(orderSource.indexOf('function openInventoryOrderZ('),
  orderSource.indexOf('export async function renderInventoryOrders'));
assert.match(z2Code, /displayLines.map\(supplierOrderLine\)/);
assert.match(z2Code, /className:\s*'ui-list--dense'/);
assert.match(z2Code, /orderNumber\(orderId\)/);
assert.match(z2Code, /displayLines.reduce\(\(total, line\) => total \+ Number\(line.packages/);
assert.doesNotMatch(z2Code, /openInventoryOrderInvoice|id:'edit',label:'Редактор'/);
assert.match(z2Code, /mobileInlineTableMarkup/);
assert.match(z2Code, /id:'pay',label:'Оплатить'/);
assert.match(z2Code, /current\(\)\?\.status!=='formed'\|\|!allOrderLinesSelected\(\)\)return;/);
assert.match(z2Code, /data-order-selection-delete-confirm/);
assert.match(z2Code, /id:'receive',label:'Получен'/);
assert.doesNotMatch(z2Code, /data-inventory-order-z-add|data-inventory-order-z-actions|data-inventory-order-z-search/);
assert.doesNotMatch(z2Code, /v2ListEntry\(/);
assert.match(z2Code, /rubles\(displayTotal\)/, 'Saved order shows its total');
assert.match(z2Code, /deleteInventoryPurchaseOrder\(orderId\)/);
assert.doesNotMatch(orderSource, /не указан вес содержимого одного тюбика/);
assert.doesNotMatch(orderSource, /не указан объём упаковки/);
assert.doesNotMatch(service, /completeKnownPurchaseSizes|updateInventoryItem\(id, \{ packageQuantity:/,
  'Forming an order must never mutate inventory master data');
assert.match(service, /body: JSON\.stringify\(value\)/);
assert.match(orderSource, /data-inventory-order-receive-save/);
assert.match(inventoryUI, /renderInventoryOrders\(root\)/);
assert.doesNotMatch(inventoryUI, /function orderMarkup\(/, 'Old flat suggestion screen is removed');
// Regression: Excel used to overwrite real Orders Z1 with a flat list of
// InventoryItem suggestions, destroying the creation + and saved documents.
assert.doesNotMatch(excel, /function enhanceOrders\(|function orderListMarkup\(/,
  'Obsolete Excel Order renderer must not return');
assert.doesNotMatch(excel, /inventoryOrderSuggestions/,
  'Excel extensions must never treat stock suggestions as saved Orders');
assert.match(inventoryEntrypoint, /if \(target !== 'orders'\)/,
  'Orders must bypass the Excel extender completely');
assert.equal((inventoryUI.match(/function openStockTableAudit\(/g)||[]).length,1,'One shared stocktake document owner');
assert.doesNotMatch(inventoryUI,/function openInventoryAuditSelection\(/,'Obsolete selection modal must not return');
assert.match(inventoryUI,/if\(kind==='ADJUSTMENT'\)return openStockTableAudit\(root,\{scope:INVENTORY_TOTAL_SCOPE,onSaved:refresh\}\)/,'Movement delegates to canonical total-stock inventory document');
assert.match(inventoryUI,/openStockTableAudit\(root,\{ids:selected,manufacturer,onSaved\}\)/,'Stock operations use the accepted unified stocktake table with selection');
assert.match(inventoryUI,/await stockTableSaveAudit\(draft,String\(note.value\|\|''\).trim\(\)\)/,'Stocktake Q uses the same canonical stock-table save owner');
assert.match(inventoryUI,/stocktakeMeasure\(\{\.\.\.fresh,\.\.\.patches.get\(id\)\},draft\)/,'Physical quantity measurement uses the canonical helper');
assert.match(inventoryUI,/canUseCapability\('inventory.stocktake.access'\)\?\['ADJUSTMENT'\]:\[\]/,'Stocktake operation is capability gated');
for (const route of ['/orders', '/pay', '/receive'])
  assert.ok(service.includes(route), 'Missing persisted Core action: ' + route);
assert.match(service, /verifyOrderState/);
// Regression: first + on an empty counterparty directory passes null into
// the shared Q editor. The form must render and wire its submit action.
const newCompanyStart = counterpartySource.indexOf('function companyForm(');
const newCompanyEnd = counterpartySource.indexOf('// Stock can start with a supplier catalog', newCompanyStart);
assert.ok(newCompanyStart >= 0 && newCompanyEnd > newCompanyStart);
const newCompanyCode = counterpartySource.slice(newCompanyStart, newCompanyEnd).replace(/^export /gm, '');
let createdCompanyForm = '';
let onSubmit = null;
let savedCompany = null;
let companyName='';
const saveControl={disabled:false,closest:()=>({hidden:false}),setAttribute(){}};
let closedCompanyEditor = false;
const companyFormNode = {
  ownerDocument:{getElementById:()=>companyFormNode},
  querySelector: selector => selector === '[data-counterparty-apply]'
    ? saveControl
    : selector === '[data-counterparty-error]' ? { textContent: '' } : null,
  addEventListener: (type, fn) => { if (type === 'submit') onSubmit = fn; },
};
const companyLayer = {
  querySelector: selector => selector === '[data-counterparty-form]' ? companyFormNode : null,
  v2Close: () => { closedCompanyEditor = true; },
};
const newCompanyHelpers = {
  TYPES: [{ value: 'SUPPLIER', label: 'Поставщик' }],
  inventoryDesktop:()=>false,
  getAuthToken:()=> 'synthetic',
  moveDesktopQTool:()=>{},
  companyDiscountOptions:()=>[],
  companyContactFields:()=> '',
  collectCompanyForm:()=>({name:companyName,kind:'SUPPLIER',phone:'',email:'',website:'',discountPercent:''}),
  v2Section:(_,content)=>content,
  textareaField:options=>'<textarea name="'+options.name+'"></textarea>',
  field: options => '<input name="' + options.name + '">',
  select: options => '<select name="' + options.name + '"></select>',
  actionBlock: value => value,
  button: () => '<button type="submit">Применить</button>',
  modal: value => value,
  mountModal: (_, value) => { createdCompanyForm = value; return companyLayer; },
  document: { body: {} },
  json: async (url, options) => {
    if(url==='/contact-fields')return {multiple:false};
    if (!options) return [{id:'supplier-1',...savedCompany.options.body}];
    savedCompany = {url,options};
    return {id:'supplier-1',...options.body};
  },
  openNotice: ({message}) => {throw Error(message);},
  urlId: value => value,
  errText: value => String(value?.message || ''),
  FormData: class {
    entries() { return [['name', 'CHI'], ['kind', 'SUPPLIER']][Symbol.iterator](); }
  },
};
const createCompanyQ = new Function(...Object.keys(newCompanyHelpers),
  newCompanyCode + '\nreturn openCompanyEditor;')(...Object.values(newCompanyHelpers));
await createCompanyQ(null);
assert.equal(saveControl.hidden,true,'Empty draft cannot be submitted');
companyName='CHI';
assert.match(createdCompanyForm, /name="name"/);
assert.ok(typeof onSubmit === 'function', 'The create company Q must attach submit');
await onSubmit({ preventDefault() {} });
assert.ok(closedCompanyEditor, 'Submitted company Q must close');
assert.equal(savedCompany?.url, '');
assert.equal(savedCompany?.options?.method, 'POST');
assert.equal(savedCompany?.options?.body?.name, 'CHI');

console.log('PASS: order Z1/Q/Z2 reuse, minimum/target, no zero clutter, whole packs, single stocktake');


const {planOrderDisposition}=await import('../../backend/inventory/order-disposition.mjs');
const orderForUndo={orderId:'base',supplier:'Supplier',status:'formed',lines:[
  {id:'r-a',itemId:'a',name:'A',unit:'шт.',sku:'S',packages:3,packPrice:47},
  {id:'r-b',itemId:'b',name:'B',unit:'шт.',packages:1,packPrice:12},
]};
const initialDeferral=planOrderDisposition({stage:'before-payment',order:orderForUndo,entries:[{lineId:'r-a',packages:3},{lineId:'r-b',packages:1}]});
const linkedAfterDeferral={...initialDeferral.followUp,orderId:'child',status:'formed',
  lines:initialDeferral.followUp.lines.map((row,i)=>({...row,id:'c-'+i}))};
const projection={stage:'adjust-follow-up',order:{...orderForUndo,lines:initialDeferral.remaining},followUp:linkedAfterDeferral,details:initialDeferral.differences};
const restored=planOrderDisposition({...projection,mode:'restore',entries:[{lineId:'c-0'}]});
assert.deepEqual(restored.remaining.map(row=>[row.itemId,row.packages,row.packPrice]),[['a',3,47]]);
assert.deepEqual(restored.followUpLines.map(row=>row.itemId),['b']);
const removed=planOrderDisposition({...projection,mode:'remove',entries:[{lineId:'c-0'},{lineId:'c-1'}]});
assert.deepEqual(removed.followUpLines,[]);
assert.deepEqual(removed.remaining,[]);
assert.throws(()=>planOrderDisposition({...projection,mode:'restore',details:[],entries:[{lineId:'c-0'}]}),/Нет сохранённых/);
assert.throws(()=>planOrderDisposition({...projection,order:{...projection.order,status:'paid'},mode:'restore',entries:[{lineId:'c-0'}]}),/уже оплачен/);
console.log('PASS: linked deletion and exact transfer undo stay distinct; a legacy transfer cannot invent a price');

const aggregateOnly=initialDeferral.differences.map(({undoSource,...detail})=>detail);
const reviewed=[{lineId:'c-0',reviewed:{packages:3,packPrice:47}}];
const reviewedResult=planOrderDisposition({...projection,details:aggregateOnly,mode:'restore-reviewed',entries:reviewed});
assert.deepEqual(reviewedResult.remaining.map(row=>[row.itemId,row.packages,row.packPrice]),[['a',3,47]]);
assert.deepEqual(reviewedResult.followUpLines.map(row=>row.itemId),['b']);
assert.equal(reviewedResult.deferredDetails.length,1);
assert.throws(()=>planOrderDisposition({...projection,mode:'restore-reviewed',entries:reviewed}),/Состав или цена/);
assert.throws(()=>planOrderDisposition({...projection,details:[{...aggregateOnly[0],kind:'shortage'},aggregateOnly[1]],mode:'restore-reviewed',entries:reviewed}),/Состав или цена/);
assert.throws(()=>planOrderDisposition({...projection,details:aggregateOnly,mode:'restore-reviewed',entries:[{lineId:'c-0',reviewed:{packages:2,packPrice:47}}]}),/Состав или цена/);
assert.throws(()=>planOrderDisposition({...projection,order:{...projection.order,status:'paid'},details:aggregateOnly,mode:'restore-reviewed',entries:reviewed}),/уже оплачен/);
console.log('PASS: aggregate-only deferrals use a reviewed price atomically; shortages, paid orders and invented quantities remain blocked');

const withoutPrice=[{lineId:'c-0',reviewed:{packages:3,packPrice:0}}];
const noPriceReturn=planOrderDisposition({...projection,details:aggregateOnly,mode:'restore-reviewed',entries:withoutPrice});
assert.deepEqual(noPriceReturn.remaining.map(row=>[row.itemId,row.packages,row.packPrice]),[['a',3,0]]);
const mergePriced=planOrderDisposition({...projection,order:{...projection.order,lines:[{...orderForUndo.lines[0],packages:1}]},
  details:aggregateOnly,mode:'restore-reviewed',entries:withoutPrice});
assert.deepEqual(mergePriced.remaining.map(row=>[row.packages,row.packPrice]),[[4,47]]);
console.log('PASS: an unpaid order can recover quantities with no price, without rewriting an existing line’s price');
