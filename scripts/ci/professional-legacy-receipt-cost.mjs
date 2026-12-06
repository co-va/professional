import assert from 'node:assert/strict';
import {
  catalogPurchaseFact, currentWarehouseQuote, purchaseAt, purchasePeriods,
  quoteWarehousePurchase, warehouseReceiptUnit,
} from '../../core/inventory/warehouse-pricing.js';

// Legacy stock can display a valid piece receipt unit even when the row
// predates persistence of receiptUnit. All physical and price facts are known.
const item={itemId:'demo',unit:'г',consumeUnit:'г',nominalUnit:'г',nominalQuantity:85,
  grossWeight:100,tareWeight:15,primaryOfferId:'p',
  supplierOffers:[{offerId:'p',catalogItemId:'r',supplierSku:'X',effectivePrice:1020}]};
const supplier={id:'supplier',name:'Test'};
const offer=item.supplierOffers[0];
const previous=catalogPurchaseFact(item,offer,supplier,{effectiveFrom:'2025-11-01'},[{id:'r',effectivePrice:850}]);
const later=catalogPurchaseFact(item,offer,supplier,{effectiveFrom:'2026-02-01'},[{id:'new-r',supplierSku:'X',effectivePrice:1020}]);
const history=purchasePeriods([later,previous]);
assert.equal(warehouseReceiptUnit(item),'шт.');
assert.equal(currentWarehouseQuote(item).amount,12);
assert.equal(quoteWarehousePurchase(item,purchaseAt(history,'2026-01-05'),13,'г').amount,130);
assert.equal(quoteWarehousePurchase(item,purchaseAt(history,'2026-02-05'),13,'г').amount,156);
assert.equal(purchaseAt(history,'2025-10-31'),null);
assert.equal(currentWarehouseQuote({...item,receiptUnit:'unexpected'}).amount,null);
assert.equal(currentWarehouseQuote({...item,tareWeight:101}).amount,null);
assert.equal(currentWarehouseQuote({...item,primaryOfferId:'missing'}).amount,null);
console.log('PASS: legacy receipt unit, current quote and dated expense use the same physical facts');
