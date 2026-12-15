import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const orders = readFileSync('core/inventory/orders.js', 'utf8');
const service = readFileSync('core/inventory/service.js', 'utf8');
assert.doesNotMatch(orders,/openInventoryOrderInvoice/,'A second order editor must not return');
assert.match(orders,/data-order-z-total/,'Inline order shows its line total');
assert.match(service, /verifySnapshot: payload => verifyPurchaseOrderLines\(payload, orderId, value\)/);

const quoteSource = orders.slice(orders.indexOf('const orderSupplierQuote ='), orders.indexOf('const headSearch ='));
const { orderSupplierQuote, orderPriceInput, orderLineWithSupplierPrice } = new Function('getInventoryItem',quoteSource + '\nreturn {orderSupplierQuote,orderPriceInput,orderLineWithSupplierPrice}')(()=>product);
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

const missing={itemId:'paint',packages:2,packPrice:0,offerId:'a'};
assert.equal(orderLineWithSupplierPrice(missing,'CHI').packPrice,1200);
assert.equal(orderLineWithSupplierPrice({...missing,packPrice:350},'CHI').packPrice,350,'Previously stored prices are not overwritten');
assert.equal(orderLineWithSupplierPrice(missing,'Missing').packPrice,0,'Quotes from unrelated suppliers are not used');
const verifierStart = service.indexOf('function verifyPurchaseOrderLines(');
const verifierEnd = service.indexOf('export function legacyOrderAssociationPayload(', verifierStart);
assert.ok(verifierStart > 0 && verifierEnd > verifierStart);
const verify = new Function('verifyOrderState', service.slice(verifierStart, verifierEnd) +
  '\nreturn verifyPurchaseOrderLines;')(
    (payload,id) => payload.orders.find(order => order.orderId === id),
  );
const requested={supplier:'CHI',note:'keep-original',lines:[
  {itemId:'paint',packages:2,packPrice:800,offerId:'a',sku:'',barcode:''},
  {itemId:'oxidant',packages:1,packPrice:410,offerId:'b',sku:'',barcode:''},
]};
verify({orders:[{orderId:'abc',status:'formed',supplier:requested.supplier,lines:requested.lines}]}, 'abc', requested);
assert.throws(() => verify({orders:[{orderId:'abc',status:'formed',supplier:'other-supplier',lines:requested.lines}]}, 'abc', requested), /не подтвердил контрагента/);
assert.throws(() => verify({orders:[{orderId:'abc',status:'formed',supplier:requested.supplier,lines:[
  {...requested.lines[0],packPrice:1200},requested.lines[1],
]}]}, 'abc', requested), /не подтвердил/);
assert.throws(() => verify({orders:[{orderId:'abc',status:'formed',supplier:requested.supplier,lines:[
  requested.lines[0],
]}]}, 'abc', requested), /неполный состав/);
console.log('PASS: inline order pricing, stored price preservation, full line persistence and server verification');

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

