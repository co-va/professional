import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync('core/inventory/product-overview.js','utf8');
const body=source.slice(source.indexOf('const historyDate ='),source.indexOf('export function openInventoryStockAnalyticsQ(')).replace(/^export /gm,'');
const {itemAnalyticsMarkup,purchaseAnalyticsRows,itemHistoryAt}=new Function('num','escapeHtml','inventoryTable','inventoryRowButton',body+'\nreturn {itemAnalyticsMarkup,purchaseAnalyticsRows,itemHistoryAt};')(
  (v,d)=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:d}),String,
  (rows,columns)=>'<table>'+rows.map(r=>columns.map(c=>c.render(r)).join('|')).join('\n')+'</table>',
  (label,attribute,value)=>'<button '+attribute+'="'+value+'">'+label+'</button>');
const fixture={today:'2026-12-07',purchaseHistory:[
  {effectiveFrom:'2026-12-07',purchasePrice:1075.25,receiptUnit:'шт.',supplier:'Поставщик Б'},
  {effectiveFrom:'2012-01-01',purchasePrice:500,receiptUnit:'шт.',supplier:'Поставщик А'},
  {effectiveFrom:'2027-01-01',purchasePrice:1300,receiptUnit:'шт.',supplier:'Поставщик Б'},
]};
const html=itemAnalyticsMarkup({referencePrice:9999},fixture,'','2012-01-01');
assert.match(html,/500 ₽ \/ шт/);
assert.match(html,/01\.01\.2012/);
assert.match(html,/01\.01\.2027/);
assert.match(html,/data-item-history-date/);
assert.match(html,/data-purchase-row-date/);
assert.equal((html.match(/data-history-bar=/g)||[]).length,3);
assert.doesNotMatch(html,/9[\s\u00a0]?999\s*₽|Единица учёта|Единица расхода|Расчётная себестоимость/);
assert.equal(itemHistoryAt(purchaseAnalyticsRows(fixture),'2026-12-07').purchasePrice,1075.25);
assert.equal(itemHistoryAt(purchaseAnalyticsRows(fixture),'2011-01-01'),null);
assert.match(itemAnalyticsMarkup({referencePrice:9999},{today:fixture.today,purchaseHistory:[]},'',''),/Нет подтверждённых записей/);
assert.match(source,/className:'inventory-stock-analytics-q'/);
assert.match(source,/openInventoryStockAnalyticsQ\(itemId\);/);
assert.match(source,/money\(item.warehousePrice\?\.currentPurchase\?\.purchasePrice\)/);
assert.match(source,/productCardStrip\(\{\.\.\.item,warehousePrice\}\)/);
const editor=readFileSync('core/inventory/stock-item-editor.js','utf8');
const readCost=new Function(editor.slice(editor.indexOf('export function stockCardCurrentExpense('),editor.indexOf('// One owner for coupled content quantities')).replace('export ','')+'\nreturn stockCardCurrentExpense;')();
assert.deepEqual(readCost({warehousePrice:{accountingUnit:'г',unitCost:12.3592},baseUnitPrice:999,consumeUnitPrice:999}),{value:12.3592,unit:'г'});
assert.equal(readCost({baseUnitPrice:999,consumeUnitPrice:999}).value,null);
assert.equal(readCost({warehousePrice:{accountingUnit:'шт.',unitCost:0}}).value,0);
assert.match(readFileSync('core/inventory/service.js','utf8'),/\/api\/professional\/inventory\/unit-prices/);
assert.doesNotMatch(source,/analyticsOpen|analyticsRevision/);
assert.match(readFileSync('core/inventory/service.js','utf8'),/\/purchase-history/);
console.log('PASS: one history for dates, chart, table, and current card projection; no card-price fallback');
