import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const orders = readFileSync('core/inventory/orders.js', 'utf8');
const service = readFileSync('core/inventory/service.js', 'utf8');
assert.match(orders, /id:'edit',label:'Редактор',onSelect:\(\)=>openInventoryOrderInvoice\(layer,orderId,saveAndRefresh,null,true\)/);
assert.match(orders, /if\(replacePrice\|\|!\(Number\(line.packPrice\)>0\)\)/,
  'Supplier quotes only fill missing invoice prices unless deliberately replaced');
assert.match(orders, /data-inventory-invoice-total/);
assert.match(orders, /Известная сумма:/);
assert.match(service, /verifySnapshot: payload => verifyPurchaseOrderLines\(payload, orderId, value\)/);

const quoteSource = orders.slice(orders.indexOf('const orderSupplierQuote ='), orders.indexOf('const headSearch ='));
const { orderSupplierQuote, orderPriceInput } = new Function(quoteSource + '\nreturn {orderSupplierQuote,orderPriceInput}')();
const product = { itemId:'paint', unit:'г', receiptUnit:'шт.', packageQuantity:85,
  primaryOfferId:'a', supplierOffers:[
    { offerId:'a', supplier:'CHI', listPrice:1389.75, actualPrice:1200, unitsPerOffer:85 },
    { offerId:'b', supplier:'Other', listPrice:100, actualPrice:85, unitsPerOffer:85 },
  ] };
assert.equal(orderSupplierQuote(product, 'CHI').price, 1389.75);
assert.equal(orderSupplierQuote(product, 'CHI').expectedPrice, 1200);
assert.equal(orderSupplierQuote(product, 'Other').price, 100);
assert.equal(orderSupplierQuote(product, 'Missing'), null);
assert.equal(orderPriceInput('1245,50'), 1245.5);
assert.equal(orderPriceInput(''), null);
assert.ok(Number.isNaN(orderPriceInput('-5')));

const invoiceStart = orders.indexOf('function openInventoryOrderInvoice(');
const invoiceEnd = orders.indexOf('function openInventoryOrderZ(', invoiceStart);
assert.ok(invoiceStart > 0 && invoiceEnd > invoiceStart);
const invoiceSource = orders.slice(invoiceStart, invoiceEnd);
const inputs = [{value:'900'}, {value:'350'}];
const rowTotals = [{textContent:''}, {textContent:''}];
const differences = [{textContent:''}, {textContent:''}];
const grand = {textContent:''}, error = {textContent:''};
let onSave = null, onInput = null, request = null, didClose = false, didRefresh = false;
let markup = '';
const packages=[{value:'2'},{value:'1'}];
const save = {disabled:false, addEventListener: (type, fn) => {
  if (type === 'click') onSave = fn;
}};
const rowHosts = [0,1].map(i => ({querySelector: name =>
  name.includes('data-inventory-invoice-line-total') ? rowTotals[i] : differences[i],
}));
const layer = {
  isConnected:true,
  v2Close() { this.isConnected = false; didClose = true; },
  querySelector(name) {
    if (name === '[data-inventory-invoice-total]') return grand;
    if (name === '[data-inventory-invoice-error]') return error;
    if (name === '[data-inventory-invoice-save]') return save;
    if (name === '[data-inventory-order-invoice]') return {
      querySelector:()=>null,
      addEventListener(type, fn) { if (type === 'input') onInput = fn; },
    };
    const count=/invoicePackages-(\d+)/.exec(name);
    if(count) return packages[Number(count[1])];
    const price = /invoicePrice-(\d+)/.exec(name);
    if (price) return inputs[Number(price[1])];
    const metric = /data-inventory-invoice-(line-total|difference)="(\d+)"/.exec(name);
    if(metric) return (metric[1]==='line-total'?rowTotals:differences)[Number(metric[2])];
    const row = /invoice-row="(\d+)"/.exec(name);
    if (row) return rowHosts[Number(row[1])];
    return null;
  },
};
const purchase = { orderId:'abc', status:'formed', supplier:'CHI', note:'keep-original',
  lines:[
    { itemId:'paint', name:'Краска', packages:2, packPrice:0, offerId:'a' },
    { itemId:'oxidant', name:'Оксид', packages:1, packPrice:350, offerId:'b' },
  ],
};
const mocks = {
  getInventoryOrder: () => purchase,
  getInventoryItem: id => ({itemId:id,unit:'шт.',packageQuantity:1,supplierOffers:[{offerId:id==='paint'?'a':'b',supplier:'CHI',listPrice:id==='paint'?1000:400,actualPrice:id==='paint'?900:350}]}),
  orderSupplierQuote,
  select:opts=>'<input name="'+opts.name+'" value="'+opts.value+'">',
  compactButton:()=>'<button></button>',
  inventoryDesktop:()=>false,
  inventoryTable:(rows,columns)=>rows.map(row=>columns.map(col=>col.render(row)).join('')).join(''),
  orderPriceInput,
  field: opts => '<input name="' + opts.name + '" value="'+opts.value+'">',
  actionBlock: markup => markup,
  button: label => '<button>' + label + '</button>',
  rubles: value => Number(value).toFixed(2) + ' ₽',
  escapeHtml: value => String(value ?? ''),
  mountModal: (_root, content) => { markup = content; return layer; },
  modal: content => content,
  openNotice: () => { throw new Error('Unexpected warning'); },
  updateInventoryPurchaseOrder: async (id, payload) => { request = {id, payload}; },
};
const openInvoice = new Function(...Object.keys(mocks), invoiceSource +
  '\nreturn openInventoryOrderInvoice;')(...Object.values(mocks));
openInvoice({}, 'abc', () => { didRefresh = true; });
assert.match(markup, /name="invoicePrice-0" value="900"/);
assert.match(markup, /name="invoicePrice-1" value="350"/,'Previously stored prices are not overwritten');
assert.equal(grand.textContent,'Итого: 2150.00 ₽','Missing price is populated from the matching supplier quote');
assert.equal(typeof onSave, 'function');
assert.equal(typeof onInput, 'function');
inputs[0].value = '-12';
onInput({target:{name:'invoicePrice-0'}});
assert.equal(save.disabled, true, 'Invalid price must disable saving');
inputs[0].value = '800';
inputs[1].value = '410';
onInput({target:{name:'invoicePrice-0'}});
assert.equal(grand.textContent, 'Итого: 2010.00 ₽');
assert.equal(rowTotals[0].textContent, '1600.00 ₽');
assert.match(differences[0].textContent, /20%/);
assert.equal(save.disabled, false);
await onSave();
assert.deepEqual(request, {id:'abc',payload:{
  supplier:'CHI', note:'keep-original',
  lines:[
    {itemId:'paint', packages:2, packPrice:800, offerId:'a',sku:'',barcode:''},
    {itemId:'oxidant', packages:1, packPrice:410, offerId:'b',sku:'',barcode:''},
  ],
}});
assert.equal(error.textContent, '');
assert.equal(didClose, true);
assert.equal(didRefresh, true);

const verifierStart = service.indexOf('function verifyPurchaseOrderLines(');
const verifierEnd = service.indexOf('export function legacyOrderAssociationPayload(', verifierStart);
assert.ok(verifierStart > 0 && verifierEnd > verifierStart);
const verify = new Function('verifyOrderState', service.slice(verifierStart, verifierEnd) +
  '\nreturn verifyPurchaseOrderLines;')(
    (payload,id) => payload.orders.find(order => order.orderId === id),
  );
const requested = request.payload;
verify({orders:[{orderId:'abc',status:'formed',supplier:requested.supplier,lines:requested.lines}]}, 'abc', requested);
assert.throws(() => verify({orders:[{orderId:'abc',status:'formed',supplier:'other-supplier',lines:requested.lines}]}, 'abc', requested), /не подтвердил контрагента/);
assert.throws(() => verify({orders:[{orderId:'abc',status:'formed',supplier:requested.supplier,lines:[
  {...requested.lines[0],packPrice:1200},requested.lines[1],
]}]}, 'abc', requested), /не подтвердил/);
assert.throws(() => verify({orders:[{orderId:'abc',status:'formed',supplier:requested.supplier,lines:[
  requested.lines[0],
]}]}, 'abc', requested), /неполный состав/);
console.log('PASS: invoice Q, supplier quote, live totals, full line persistence, server verification');

const multiple={itemId:'10G',sku:'A',barcode:'01',unit:'г',packageQuantity:60,supplierOffers:[
 {offerId:'a',supplier:'CHI',supplierSku:'A',barcode:'01',listPrice:500,unitsPerOffer:60},
 {offerId:'b',supplier:'CHI',supplierSku:'B',barcode:'02',listPrice:550,unitsPerOffer:60}
]};
assert.equal(orderSupplierQuote(multiple,'CHI').expectedPrice,500);
assert.equal(orderSupplierQuote(multiple,'CHI','b').barcode,'02');
assert.equal(orderSupplierQuote(multiple,'CHI','b').expectedPrice,550);
assert.equal(orderSupplierQuote(multiple,'other','b'),null);
const split=[{itemId:'10G',offerId:'a',packages:4,packPrice:500},{itemId:'10G',offerId:'b',packages:6,packPrice:550}];
verify({orders:[{orderId:'abc',status:'formed',supplier:'CHI',lines:split}]},'abc',{supplier:'CHI',lines:split});
assert.throws(()=>verify({orders:[{orderId:'abc',status:'formed',supplier:'CHI',lines:[split[0],{...split[1],offerId:'a'}]}]},'abc',{supplier:'CHI',lines:split}));
console.log('PASS: split offer identity, exact price and wrong supplier/offer rejection');

