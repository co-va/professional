import assert from 'node:assert/strict';
import {financeArticleCatalog,classifyFinanceLedger,financeArticleRoute,RETIRED_SYSTEM_ARTICLE_KEYS,registeredFinanceArticle,resolveManualArticle,planFinanceArticleClassification} from '../../backend/finance/article-classification-plan.mjs';
const raw=[{articleId:'legacy-other',parentArticleId:'',name:'Прочие расходы',direction:'OUT',economicType:'OPERATING_EXPENSE',systemKey:'OTHER_EXPENSE'},{articleId:'custom',parentArticleId:'',name:'Моя статья',direction:'OUT',economicType:'OPERATING_EXPENSE',systemKey:''},{articleId:'custom-v',parentArticleId:'custom',name:'Моё значение',direction:'OUT',economicType:'OPERATING_EXPENSE',systemKey:''},{articleId:'material',parentArticleId:'',name:'Материалы',direction:'OUT',economicType:'OPERATING_EXPENSE',systemKey:'MATERIALS'}];
const c=financeArticleCatalog(raw);
const route=k=>financeArticleRoute(c,k);
assert.deepEqual(c.filter(a=>a.capability).map(a=>a.name),['Оказание услуг','Продажа товаров','Закупка','Депозит','Личный счёт','Перевод между кошельками']);
assert.equal(route('DEPOSIT_RECEIVED').articleId,route('DEPOSIT_SPEND').articleId);
assert.equal(route('DEPOSIT_SPEND').valueId,route('DEPOSIT_BENEFIT_GRANTED').valueId);
assert.equal(route('DEPOSIT_RETURN').valueId,route('DEPOSIT_BENEFIT_REVERSED').valueId);
assert.equal(route('MATERIALS').articleId,route('MATERIALS_REFUND').articleId);
assert.equal(classifyFinanceLedger({articleId:'material',economicType:'OPERATING_EXPENSE',component:'materials-refund'},{kind:'inventory-supplier-refund'},raw,c).valueId,'purchase-refund');
assert.equal(classifyFinanceLedger({economicType:'TIPS'},{kind:'payment',data:{settlement:{items:[{sourceType:'product'}]}}},raw,c).valueId,'products-tips');
assert.equal(classifyFinanceLedger({economicType:'SERVICE_REFUND'},{kind:'refund',data:{settlement:{items:[{sourceType:'procedure'}]}}},raw,c).valueId,'services-refund');
assert.equal(classifyFinanceLedger({economicType:'SERVICE_REVENUE'},{kind:'payment',data:{settlement:{items:[{sourceType:'procedure'},{sourceType:'product'}]}}},raw,c),null);
assert.equal(classifyFinanceLedger({articleId:'custom-v'},null,raw,c).articleId,'custom');
assert.ok(c.find(a=>a.articleId==='legacy-other').archived);
assert.equal(RETIRED_SYSTEM_ARTICLE_KEYS.size,4);
console.log('PASS finance article catalogue');

const serviceRaw={articleId:'s',parentArticleId:'',name:'Услуги',direction:'IN',economicType:'OPERATING_REVENUE',systemKey:'SERVICE_REVENUE'};
const withService=financeArticleCatalog([...raw,serviceRaw]);

assert.equal(financeArticleRoute(withService,'SERVICE_PREPAYMENT').valueName,'Предоплата');
assert.equal(resolveManualArticle([...raw,serviceRaw],withService,'mechanism-services','','IN').identity.valueId,'');
assert.equal(resolveManualArticle([...raw,serviceRaw],withService,'mechanism-services','services-payment','IN').rawId,'s');
assert.equal(resolveManualArticle([...raw,serviceRaw],withService,'mechanism-services','services-prepayment','IN'),null);
assert.equal(resolveManualArticle([...raw,serviceRaw],withService,'mechanism-services','','OUT'),null);
assert.equal(registeredFinanceArticle(withService,'mechanism-services','').valueName,'');

const alias = {articleId:'a0',parentArticleId:'',direction:'OUT',economicType:'OPERATING_EXPENSE',systemKey:'',archived:false};
const projected=planFinanceArticleClassification({mode:'snapshot',raw:[alias],ledger:[
 {ref:'e0',entry:{articleId:'a0'}},
 {ref:'e1',entry:{economicType:'TIPS'},operation:{kind:'payment',types:['product']}},
 {ref:'e2',entry:{economicType:'SERVICE_REVENUE'},operation:{kind:'payment',types:['product','procedure']}},
]});
assert.equal(projected.classified[0].result.articleId,'a0');
assert.equal(projected.classified[1].result.valueId,'products-tips');
assert.equal(projected.classified[2].result,null);

const rawManual = planFinanceArticleClassification({mode:'manual',raw:[
  {...alias,articleId:'a0',direction:'IN',economicType:'DEPOSIT_RECEIVED',systemKey:'DEPOSIT_RECEIVED'},
  {...alias,articleId:'a1',direction:'IN',archived:true},
  {...alias,articleId:'a2',direction:'IN'},
],manual:{articleId:'a2',valueId:'',direction:'IN'}});
assert.deepEqual(rawManual.status.map(row=>row.status),['mechanism','unavailable','eligible']);
assert.equal(rawManual.resolved.rawId,'a2');
