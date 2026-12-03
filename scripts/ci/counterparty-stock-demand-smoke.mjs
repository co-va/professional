import assert from 'node:assert/strict';
import {inventoryPurchaseStockLabels} from '../../core/inventory/completeness.js';
assert.deepEqual(inventoryPurchaseStockLabels(null),{balance:'—',minimum:'—',target:'—',thresholdBalance:'—'});
const labels=inventoryPurchaseStockLabels({unit:'г',balance:157,minStock:1,targetStock:3,thresholdUnit:'шт.',balanceInThresholdUnit:1.57});
assert.equal(labels.balance,'157 г');assert.equal(labels.minimum,'1 шт.');assert.equal(labels.target,'3 шт.');assert.equal(labels.thresholdBalance,'1,57 шт.');
assert.equal(inventoryPurchaseStockLabels({unit:'шт.',balance:0,minStock:0,targetStock:null}).minimum,'0 шт.');
assert.equal(inventoryPurchaseStockLabels({unit:'шт.',balance:0,minStock:0,targetStock:null}).target,'—');
console.log('PASS: confirmed stock balance and thresholds retain separate units, null and zero');
