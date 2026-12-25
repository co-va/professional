import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sortItems} from '../../core/people/sort.js';
import {queryPeople} from '../../core/records/person-query.js';
import {personHistoryTypes} from '../../core/people/history.js';
import {matchesServiceRanges} from '../../core/service/desktop-catalog.js';
import {financeTablePersonFilter} from '../../core/finance/desktop.js';
import {visibleWalletRows} from '../../core/finance/cash/wallet-history.js';
import {deliveryReportFilters} from '../../settings/notifications/delivery-report.js';
const source=p=>readFileSync(p,'utf8');
const section=(p,a,b)=>{const s=source(p),start=s.indexOf(a),end=s.indexOf(b,start);assert.ok(start>=0&&end>start,p);return s.slice(start,end);};
const ids=rows=>rows.map(r=>r.id);
const people=[{key:'a',uei:'0018',name:'Алёна',surname:'Ким',phone:'+79995550123'},{key:'b',uei:'0920',name:'Алёна',surname:'Ким',phone:'+79995550124'},{key:'c',name:'Борис'}];
for(const [text,filter,sort,expected] of [['ким 0018 алена','all','default',['a']],['0920','all','name',['b']],['95550124','phone','code',['b']],['','no-code','name',['c']],['','code','code',['a','b']],['','no-phone','name',['c']]])assert.deepEqual(queryPeople(people,{text,filter,sort}).map(p=>p.key),expected);
const linkedPeople=[...people,{key:'old-a',name:'Старое имя',emails:['old@example.invalid'],phones:['+79995550888']}];
const linkedKeys=key=>['a','old-a'].includes(key)?['a','old-a']:[key];
const searchContacts=new Function('getAllPeople','getIdentityMemberKeys','personDisplay',section('core/people/people.js','function filterPeople(items','const PEOPLE_EDIT_COLUMNS')+'\nreturn filterPeople;')(()=>linkedPeople,linkedKeys,p=>({name:[p.name,p.surname].filter(Boolean).join(' '),uei:p.uei,phone:p.phone}));
assert.deepEqual(searchContacts(people,'ким 0018 алена').map(p=>p.key),['a']);
assert.deepEqual(searchContacts(people,'old@example.invalid').map(p=>p.key),['a']);
assert.deepEqual(searchContacts(people,'95550888').map(p=>p.key),['a']);
const metrics=new Map([['a',{visitCount:2,paidTotal:100,debt:200,lastAttended:'2026-01-03'}],['b',{visitCount:10,paidTotal:1000,debt:0,lastAttended:'2026-01-01'}],['c',{visitCount:0,paidTotal:null,debt:null}]]);
for(const [mode,want] of [['visitCountDesc',['b','a','c']],['paidTotalAsc',['a','b','c']],['debtDesc',['a','b','c']],['lastDesc',['a','b','c']]])assert.deepEqual(sortItems(people,mode,metrics).map(p=>p.key),want);
const history=new Function('personHistoryTypes','money','shortDateTime',section('core/people/people.js','const PERSON_HISTORY_SORTS','function openPersonHistoryFilters')+'\nreturn {historyItems,emptyPersonHistoryFilters};')(personHistoryTypes,String,String);
const visits=[
 {id:'a',kind:'record',title:'Окраска, Стрижка',procedures:['Окраска','Стрижка'],products:[],subtitle:'Завершена',consumptionCoverage:'all',occurredAt:'2026-01-03T11:00:00Z',appointmentDate:'2026-01-03',durationMinutes:90,amount:5000},
 {id:'b',kind:'record',title:'Стрижка',procedures:['Стрижка'],products:['Шампунь'],subtitle:'Отменена',consumptionCoverage:'none',occurredAt:'2026-01-02T11:00:00Z',appointmentDate:'2026-01-02',durationMinutes:30,amount:1000},
 {id:'c',kind:'finance',title:'Пополнение',subtitle:'',amount:2000,occurredAt:'2026-01-01T11:00:00Z'}
];
for(const [filter,expected] of [[{kind:'operation'},['c']],[{kind:'sale'},['b']],[{procedure:'Окраска'},['a']],[{product:'Шампунь'},['b']],[{status:'Отменена'},['b']],[{coverage:'all'},['a']],[{amountMin:'2000',amountMax:'5000'},['a','c']],[{from:'2026-01-02',to:'2026-01-02'},['b']],[{procedure:'Стрижка',coverage:'none',status:'Отменена'},['b']],[{procedure:'Окраска',product:'Шампунь'},[]]]) assert.deepEqual(ids(history.historyItems(visits,'',filter)),expected);
assert.deepEqual(ids(history.historyItems(visits,'стрижка окраска')),['a']);
assert.deepEqual(ids(history.historyItems(visits,'',{},'amountAsc')),['b','c','a']);
assert.deepEqual(ids(history.historyItems(visits,'',{},'durationDesc')),['a','b','c']);
const catalog=new Function('supplierEffectivePrice',section('core/inventory/counterparties.js','const stockSupplierPresent','function stockSupplierFilterFields')+'\nreturn {stockSupplierMatchesFilters,stockSupplierSortRows,stockSupplierVisibleCategories};')(row=>row.effectivePrice??null);
const supplies=[
 {id:'a',name:'Крем',brand:'Марка А',productType:'Краситель',unit:'г',supplierSku:'A',barcode:'123',packageQuantity:100,listPrice:120,effectivePrice:90,supplierAvailable:true,supplierNote:'проверено'},
 {id:'b',name:'Гель',brand:'Марка Б',productType:'Уход',unit:'шт.',supplierSku:'B',packageQuantity:20,listPrice:200,effectivePrice:150,supplierAvailable:false},
 {id:'c',name:'Крем',brand:'Марка А',productType:'Уход',unit:'шт.',supplierAvailable:null}
];
const linked=new Set(['a']),matched=new Map([['b','x']]),statuses=new Map([['a',{code:'1000',status:'linked',itemId:'stock-a'}]]);
const supplierMatches=filters=>ids(supplies.filter(r=>catalog.stockSupplierMatchesFilters(r,r.brand,filters,linked,matched,{},statuses)));
for(const [f,want] of [[{category:'Марка Б'},['b']],[{manufacturer:'Марка А'},['a','c']],[{productType:'Уход'},['b','c']],[{unitValue:'г'},['a']],[{priceMin:'100'},['b']],[{priceMax:'100'},['a']],[{code:'filled'},['a']],[{sku:'empty'},['c']],[{barcode:'filled'},['a']],[{unit:'filled'},['a','b','c']],[{packageQuantity:'filled'},['a','b']],[{price:'empty'},['c']],[{purchase:'empty'},['c']],[{note:'filled'},['a']],[{availability:'no'},['b']],[{availability:'unknown'},['c']],[{link:'matched'},['b']],[{manufacturer:'Марка А',productType:'Уход',priceMin:'1'},[]]])assert.deepEqual(supplierMatches(f),want);
assert.deepEqual(ids(catalog.stockSupplierSortRows(supplies,'packageQuantity-asc',r=>r.name,{},statuses)),['b','a','c']);
assert.deepEqual(ids(catalog.stockSupplierSortRows(supplies,'price-desc',r=>r.name,{},statuses)),['b','a','c']);
const visible=catalog.stockSupplierVisibleCategories(new Map([['Марка А',[supplies[0],supplies[2]]],['Марка Б',[supplies[1]]]]),{needle:'марка крем 1000',nameFor:r=>r.name,company:{},linked,matched,statuses});
assert.deepEqual(ids([...visible.values()].flat()),['a']);
const first=financeTablePersonFilter({person:{key:'person-a'}},{person:'Алёна',contact:'111'}),second=financeTablePersonFilter({person:{key:'person-b'}},{person:'Алёна',contact:'222'});
assert.notEqual(first.personFilter,second.personFilter);
const wallet=[
 {id:'a',person:'Алёна',code:'0018',...first,contact:'111',title:'Приход',direction:'in',workplace:'А',wallets:['Касса'],articles:['Услуги'],articleValues:['Окраска'],positions:['Стрижка'],status:'Активна',value:1000,localDate:'2026-01-01',occurredAt:'2026-01-01T10:00:00Z'},
 {id:'b',person:'Алёна',code:'0920',...second,contact:'222',title:'Расход',direction:'out',workplace:'Б',wallets:['Банк'],articles:['Товары'],articleValue:'Уход',position:'Шампунь',status:'Отменена',value:-5000,localDate:'2026-01-02',occurredAt:'2026-01-02T10:00:00Z'}
];
for(const [f,want] of [[{title:'Приход'},['a']],[{person:first.personFilter},['a']],[{workplace:'Б'},['b']],[{direction:'out'},['b']],[{wallet:'Касса'},['a']],[{article:'Услуги'},['a']],[{articleValue:'Окраска'},['a']],[{position:'Стрижка'},['a']],[{status:'Отменена'},['b']],[{amountMin:'4000',amountMax:'5000'},['b']],[{from:'2026-01-01',to:'2026-01-01'},['a']],[{person:first.personFilter,article:'Товары'},[]]])assert.deepEqual(ids(visibleWalletRows(wallet,'',f)),want);
assert.deepEqual(ids(visibleWalletRows(wallet,'алена 0018',{})),['a']);
for(const metric of ['price','duration','workplaces','count','minutes','revenue']){
 assert.equal(matchesServiceRanges({[metric]:20},{[metric]:{min:'10',max:'20'}}),true);
 assert.equal(matchesServiceRanges({[metric]:5},{[metric]:{min:'10'}}),false);
 assert.equal(matchesServiceRanges({},{[metric]:{min:'0'}}),false);
}
assert.equal(matchesServiceRanges({price:100,workplaces:2,count:1},{price:{min:'50'},workplaces:{max:'3'},count:{min:'2'}}),false);
assert.deepEqual(deliveryReportFilters({client:' 0018 ',eventType:'booking.reminder',channel:'PUSH',status:'failed',sort:'oldest'}),{client:'0018',eventType:'booking.reminder',channel:'PUSH',status:'failed',sort:'oldest',dateFrom:'',dateTo:''});
console.log('PASS filter contract: every history and supplier criterion, client identity, all finance criteria, six service ranges, delivery query');
