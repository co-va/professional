import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startProfessionalBackend } from '../../backend/server.mjs';
import { projectStockAnalytics } from '../../backend/inventory/stock-analytics.mjs';
const facts={item:{itemId:'11N',unit:'г',receiptUnit:'шт.',consumeUnit:'г',grossWeight:'107',tareWeight:'20',packageQuantity:'87',nominalQuantity:'87',nominalUnit:'г',referencePrice:'1075.25',baseUnitPrice:'12.3592',conversionRules:[{unit:'шт.',stockPerUnit:87}]},
  primaryOffer:{supplier:'Поставщик'},catalogs:[{id:'p1',filename:'Прайс.xlsx',counterparty:{name:'Поставщик'}}],
  periods:[{effectiveFrom:'2026-01-01',unitCost:'12.3592',catalogId:'p1'},{effectiveFrom:'2012-01-01',unitCost:'8',catalogId:null}]};
const current=projectStockAnalytics(facts,'2026-12-06');
assert.equal(current.net,87);
assert.equal(current.unitCost,12.3592);
assert.equal(current.unit,'г');
assert.equal(current.facts.receiptUnit,'шт.');
assert.equal(current.facts.consumeUnit,'г');
assert.deepEqual(current.periods.map(p=>[p.effectiveFrom,p.effectiveTo,p.unitCost]),[['2012-01-01','2026-01-01',8],['2026-01-01',null,12.3592]]);
const beforeFirst=projectStockAnalytics(facts,'2011-01-01');
assert.equal(beforeFirst.unitCost,null,'A price cannot apply before its effective date');
assert.equal(beforeFirst.status,'missing-period');
assert.equal(beforeFirst.periods[0].unitCost,8,'Future facts remain visible in history');
assert.equal(projectStockAnalytics(facts,'2012-01-01').unitCost,8);
assert.equal(projectStockAnalytics(facts,'2025-12-31').unitCost,8);
assert.equal(projectStockAnalytics({...facts,periods:[]},'2026-12-06').unitCost,null);
assert.equal(projectStockAnalytics({...facts,item:{...facts.item,tareWeight:null}},'2026-12-06').net,null);
assert.equal(projectStockAnalytics({...facts,periods:[{effectiveFrom:'2026-01-01',unitCost:'0'}]},'2026-12-06').unitCost,0);
assert.equal(projectStockAnalytics({...facts,item:{...facts.item,unit:'шт.',consumeUnit:'г'},periods:[{effectiveFrom:'2026-01-01',unitCost:'1075.25'}]},'2026-12-06').unitCost,1075.25,'Stored piece rate must never be labelled a gram rate');
assert.throws(()=>projectStockAnalytics({...facts,periods:[...facts.periods,facts.periods[0]]}));
const calls=[];
const backend=await startProfessionalBackend({port:0,coreOrigin:'http://127.0.0.1:9000',fetchImpl:async(url,opts)=>{
  calls.push({url:String(url),token:opts.headers.authorization});
  return opts.headers.authorization==='Bearer foreign'?new Response('{}',{status:404}):new Response(JSON.stringify(facts),{status:200});
}});
try{
  const path='http://127.0.0.1:'+backend.address().port+'/inventory/items/11N/cost-history';
  assert.equal((await fetch(path)).status,401);
  assert.equal(calls.length,0);
  assert.equal((await fetch(path,{headers:{Authorization:'Bearer foreign'}})).status,404);
  const response=await fetch(path,{headers:{Authorization:'Bearer owner'}});
  assert.equal(response.status,200);
  assert.equal((await response.json()).unitCost,12.3592);
  assert.equal((await fetch(path,{method:'POST',headers:{Authorization:'Bearer owner'}})).status,405);
  assert.ok(calls.every(c=>c.url==='http://127.0.0.1:9000/inventory/items/11N/stock-facts'));
}finally{await new Promise(resolve=>backend.close(resolve));}
const overview=readFileSync('core/inventory/product-overview.js','utf8');
const body=overview.slice(overview.indexOf('const historyDate ='),overview.indexOf('export function openInventoryProductOverview(')).replace(/^export /gm,'');
const markup=new Function('num','escapeHtml','inventoryTable','inventoryRowButton','datePicker',body+'\nreturn {itemAnalyticsMarkup,itemHistoryAt,purchaseAnalyticsRows};')(
  (v,d)=>Number(v).toLocaleString('ru-RU',{maximumFractionDigits:d}),String,
  (rows,columns)=>rows.map(r=>columns.map(c=>c.render(r)).join('|')).join('\n'),label=>label,opts=>'<div data-date-picker data-analytics-anchored="'+opts.anchored+'"></div>');
const history={today:'2026-12-06',purchaseHistory:[
  {effectiveFrom:'2026-01-01',purchasePrice:1075.25,receiptUnit:'шт.',supplier:'Поставщик'},
  {effectiveFrom:'2012-01-01',purchasePrice:500,receiptUnit:'шт.',supplier:'Поставщик'},
  {effectiveFrom:'2027-01-01',purchasePrice:1200,receiptUnit:'шт.',supplier:'Поставщик'},
]};
const html=markup.itemAnalyticsMarkup(facts.item,history,'','2015-04-04');
assert.match(html,/500 ₽ \/ шт/);
assert.match(html,/01\.01\.2012/);
assert.match(html,/01\.01\.2027/);
assert.match(html,/settings-overview-panel stock-purchase-analytics__card/);
assert.match(html,/stock-purchase-analytics__history/);
assert.match(html,/data-date-picker data-analytics-anchored="true"/);
assert.doesNotMatch(html,/type="date"|#79624e|#c6b6a4/);
assert.match(overview,/className:'inventory-product-analytics-q'/);
assert.doesNotMatch(overview.slice(overview.indexOf('export function openInventoryProductOverview(')),/itemAnalyticsMarkup\(/);
const single=markup.itemAnalyticsMarkup(facts.item,{today:history.today,purchaseHistory:[history.purchaseHistory[0]]},'','');
assert.match(single,/История закупочных цен/);
assert.doesNotMatch(single,/data-history-bar=/);
assert.equal((html.match(/data-history-bar=/g)||[]).length,3);
assert.doesNotMatch(html,/Единица учёта|Единица расхода|12,3592 ₽/);
assert.match(markup.itemAnalyticsMarkup(facts.item,{today:history.today,purchaseHistory:[]},'',''),/Нет подтверждённых записей/);
assert.equal(markup.purchaseAnalyticsRows(current).length,0,'A legacy cost timeline is never purchase history');
assert.equal(markup.itemHistoryAt(markup.purchaseAnalyticsRows(history),'2011-01-01'),null);
assert.match(overview,/moveDesktopQTool\(analyticsControl,\{compactHeader:true\}\)/);
assert.match(overview,/transferControl\.hidden=!\(Number\.isFinite\(available\)&&available>0\)/);
assert.doesNotMatch(overview,/actionBlock\(button\(ANALYTICS_ICON/);
assert.doesNotMatch(readFileSync('core/inventory/counterparties.js','utf8'),/data-item-analytics|data-item-history-slider/);
console.log('PASS: Professional stock analytics, dated persisted rates, missing versus zero, stock/expense unit distinction, tenant API, stock-card purchase history UI and original price facts');
