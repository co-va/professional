import assert from 'node:assert/strict';
import './ci/ui-geometry-guard.mjs';
import './verify-personal-account-debt.mjs';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { dataTable, tableGroupSection, compactTableList, compactTableListRow } from '../ui/page/page.js';
import { mobileInlineTableMarkup } from '../ui/lists/inline-editor.js';
import { v2Shell } from '../ui/v2/shell.js';
import { catalogDisclosure, mobileCatalogTable, mobileCatalogRow } from '../core/inventory/catalog-ui.js';
import { compactCheck } from '../ui/selection/check-list.js';
import { list } from '../ui/lists/list.js';

const css=(await Promise.all(['ui/page/page.css','ui/v2/v2.css'].map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')))).join('\n');
const expected={"select":32,"date":84,"title":108,"person":216,"workplace":120,"article":130,"amount":96};
const order=['select','date','title','person','workplace','amount'];
const labels={select:'',date:'Дата',title:'Операция',code:'Код',person:'Клиент / контрагент',workplace:'Рабочее пространство',article:'Статья',amount:'Сумма',bonus:'Бонусы'};
const headings={date:['Дата','Время'],title:['Операция','Источник'],person:['Клиент / контрагент','Контакт'],workplace:['Рабочее','пространство']};
const columns=keys=>keys.map(key=>({key,label:labels[key],sortable:false,narrow:['select','date','code','amount','bonus'].includes(key),...(headings[key]?{header:()=>headings[key].map(v=>'<div>'+v+'</div>').join('')}:{} )}));
const rows=Array.from({length:24},(_,i)=>({select:'',date:'27.11.2026',title:i?'Приход':'Транзакция с длинным источником',code:'0001',person:i?'Иван':'Очень длинное имя клиента для проверки ширины',workplace:'Рабочее пространство',article:'Оплата услуг',amount:'50 000 ₽',bonus:'2 000'}));
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 await page.setContent('<style>'+css+'\n.fixture{position:relative;width:var(--fixture-width)!important;height:300px;overflow:hidden}.fixture [data-dds-history]{width:100%;height:100%}.fixture [data-wallet-history-host]{width:100%;height:230px}.fixture .ui-data-table--compact{max-height:200px}</style><div class="v2-app--workspace" data-v2-desktop-surface="list"><div class="v2-front"><div class="v2-z fixture" style="--fixture-width:570px"><div data-dds-history><div data-wallet-history-host></div></div></div></div></div>');
 const host=page.locator('[data-wallet-history-host]');
 const measure=()=>host.locator('thead th').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.dataset.tableColumn,Math.round(n.getBoundingClientRect().width)])));
 const mount=async keys=>host.evaluate((node,html)=>{node.innerHTML=html;},dataTable({columns:columns(keys),rows,caption:'ДДС',compact:true}));
 const table=host.locator('table');
 const viewport=host.locator('.ui-data-table--compact');
 const geometry=()=>viewport.evaluate(node=>({frame:node.getBoundingClientRect().width,host:node.parentElement.getBoundingClientRect().width,available:node.clientWidth,table:node.querySelector('table').getBoundingClientRect().width,scroll:node.scrollWidth}));
 const check=async keys=>{
   const g=await geometry(),sizes=await measure(),minimum=keys.reduce((sum,key)=>sum+expected[key],0);
   assert.ok(Math.abs(g.frame-g.host)<=1,'DDS frame must fill the working area: '+JSON.stringify(g));
   assert.ok(Math.abs(g.table-Math.max(g.available,minimum))<=1,'DDS must fill the available table width: '+JSON.stringify(g));
   for(const key of keys)assert.ok(Math.abs(sizes[key]-g.table*expected[key]/minimum)<=1,key+' unexpected proportion');
   return sizes;
 };
 await mount(order);
 assert.ok((await geometry()).available<656,'Narrow fixture must actually be narrower than the DDS minimum');
 const narrow=await check(order);
 assert.equal(Math.round((await table.boundingBox()).width),656);
 await host.locator('tbody').evaluate(body=>{const group=body.insertRow(0);group.dataset.tableGroupLevel='group';const td=group.insertCell();td.colSpan=body.closest('table').tHead.rows[0].cells.length;td.textContent='Длинная системная группа';for(const row of [...body.rows].slice(1))row.hidden=true;});
 assert.deepEqual(await check(order),narrow,'Collapse must not redistribute columns');
 await host.locator('tbody').evaluate(body=>{for(const row of [...body.rows].slice(1))row.hidden=false;});
 assert.deepEqual(await check(order),narrow);
 await page.locator('.fixture').evaluate(node=>node.style.setProperty('--fixture-width','1000px'));
 assert.ok((await geometry()).available>786,'Wide fixture must actually exceed both DDS minimum widths');
 const wide=await check(order);
 assert.equal(await viewport.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true,'No redundant horizontal scrolling');
 await host.locator('tbody').evaluate(body=>{for(const row of [...body.rows].slice(1))row.hidden=true;});
 assert.deepEqual(await check(order),wide,'Wide table stable when scrollbar disappears');
 await host.locator('tbody').evaluate(body=>{for(const row of [...body.rows].slice(1))row.hidden=false;});
 await page.locator('.fixture').evaluate(node=>node.style.setProperty('--fixture-width','570px'));
 assert.deepEqual(await check(order),narrow);
 const flat=[...order.slice(0,-1),'article',order.at(-1)];
 await mount(flat);await check(flat);
 assert.equal(Math.round((await table.boundingBox()).width),786);
 await page.locator('.fixture').evaluate(node=>node.style.setProperty('--fixture-width','1000px'));
 await check(flat);

 // Exercise the real shell with the actual viewport controller. A laptop
 // browser may become shorter while the search field retains focus.
 const fullCss=(await Promise.all(['css/style.css','ui/page/page.css','ui/v2/v2.css','ui/inputs/keyboard.css'].map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')))).join('\n');
 const keyboardSource=await readFile(new URL('../ui/inputs/keyboard-runtime.js',import.meta.url),'utf8');
 const long='Очень длинное наименование депозита и услуги для проверки переноса строки';
 const richColumns=columns(flat).map(c=>['date','title','person','article'].includes(c.key)?{...c,render:row=>'<div><div class="people-table-person__name">'+row[c.key]+'</div><div class="people-table-person__phone">'+long+'</div></div>'}:c);
 const longRows=rows.map((row,i)=>({...row,title:long,workplace:long,person:long,article:long,code:String(i+1)}));
 const markup=dataTable({columns:richColumns,rows:longRows,caption:'ДДС',compact:true});
 const shell=v2Shell({className:'v2-app--workspace',header:'<header class="v2-header">Кабинет</header>',desktopCalendar:true,deck:'<div>Меню</div>',body:'<section class="v2-workspace-surface" data-v2-workspace-surface><div data-dds-history><section><div class="v2-desktop-tool-row">24</div><div data-wallet-history-host>'+markup+'</div></section></div></section>'});
 const real=await browser.newPage({viewport:{width:1440,height:900}});
 await real.setContent('<!doctype html><style>'+fullCss+'</style><div class="app-shell">'+shell+'</div>');
 await real.evaluate(()=>{document.querySelector('[data-v2-app]').dataset.v2DesktopSurface='list';document.querySelector('[data-h-title]').textContent='Движения денежных средств';document.querySelector('[data-v2-z-header-content]').innerHTML='<section data-people-desktop-toolbar><input type="search" aria-label="Поиск"></section>';document.querySelector('[data-v2-desktop-calendar]').innerHTML='<div style="height:320px">Календарь</div>';});
 await real.addScriptTag({content:keyboardSource});
 const fullGeometry=()=>real.evaluate(()=>{
   const app=document.querySelector('[data-v2-app]'),frame=document.querySelector('[data-wallet-history-host]>.ui-data-table--compact'),last=frame.querySelector('tbody tr:last-child');
   frame.scrollTop=frame.scrollHeight;
   const box=frame.getBoundingClientRect();
   return {viewport:innerHeight,appBottom:app.getBoundingClientRect().bottom,frameBottom:box.bottom,lastBottom:last.getBoundingClientRect().bottom,frameTop:box.top,scrollTop:frame.scrollTop,max:frame.scrollHeight-frame.clientHeight,radius:getComputedStyle(frame).borderBottomLeftRadius,heights:[...frame.querySelectorAll('tbody tr')].map(tr=>tr.getBoundingClientRect().height),widths:[...frame.querySelectorAll('thead th')].map(th=>th.getBoundingClientRect().width)};
 });
 const verifyVertical=g=>{
   assert.ok(g.frameBottom<=g.viewport-20,'Frame must end inside visible H: '+JSON.stringify(g));
   assert.ok(g.appBottom<=g.viewport+1,'App must fit current laptop viewport: '+JSON.stringify(g));
   assert.ok(g.lastBottom<=g.frameBottom+1 && g.lastBottom>g.frameTop,'Last row must be visible at scroll end');
   assert.ok(Math.abs(g.max-g.scrollTop)<=1,'Reach maximum scroll');
   assert.ok(parseFloat(g.radius)>0,'Rounded frame is retained');
   assert.ok(g.heights.every(h=>Math.abs(h-44)<=1),'All data rows must be 44px: '+JSON.stringify(g.heights));
 };
 const tall=await fullGeometry();verifyVertical(tall);
 await real.locator('input[type=search]').focus();
 await real.setViewportSize({width:1440,height:640});
 await real.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--app-stable-vh').trim()==='640px');
 const short=await fullGeometry();verifyVertical(short);
 assert.deepEqual(short.widths,tall.widths,'Height-only resize must not change DDS column widths');
 await real.close();
 console.log('PASS: DDS fills work area, stable column proportions across collapse and resize; 44px rows and fully visible rounded frame after laptop resize');

 // The common compact table must work in isolation on Desktop and iPhone.
 const canonical=await browser.newPage({viewport:{width:390,height:844}});
 const canonicalMarkup=dataTable({compact:true,caption:'Общая таблица',columns:[{key:'name',label:'Наименование',sortable:false},{key:'quantity',label:'Кол-во',sortable:false}],rows:[{name:'Позиция',quantity:'−24 г'}]});
 // Use the actual stylesheet order, including :root palette and disclosure/list CSS.
 const index=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const stylePaths=[...index.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map(match=>match[1]);
 assert.ok(stylePaths.includes('css/style.css')&&stylePaths.includes('ui/forms/forms.css')&&stylePaths.includes('ui/v2/v2.css'));
 const actualCss=(await Promise.all(stylePaths.map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')))).join('\n');
 await canonical.setContent('<style>'+actualCss+'</style><div class="v2-app--workspace">'+canonicalMarkup+'</div>');
 await canonical.evaluate(()=>{const body=document.querySelector('tbody');for(const level of ['system','group','value']){const row=body.insertRow(0);row.dataset.tableGroupLevel=level;const cell=row.insertCell();const count=row.insertCell();cell.innerHTML='<details class="dds-table-disclosure"><summary class="inventory-editor-summary">Группа</summary></details>';count.setAttribute('data-table-group-count','');count.textContent='1';}});
 const contract=()=>canonical.evaluate(()=>Array.from(document.querySelectorAll('tbody tr')).map(row=>({level:row.dataset.tableGroupLevel||'item',height:row.getBoundingClientRect().height,background:getComputedStyle(row.cells[0]).backgroundColor,align:getComputedStyle(row.cells[0]).verticalAlign,countAlign:getComputedStyle(row.cells[1]).verticalAlign})));
 const phone=await contract();
 await canonical.setViewportSize({width:1280,height:900});const computer=await contract();
 for(const [a,b] of phone.map((value,i)=>[value,computer[i]])){assert.equal(a.level,b.level);assert.ok(Math.abs(a.height-(a.level==='item'?44:30))<=1,JSON.stringify(a));assert.ok(Math.abs(a.height-b.height)<=1,JSON.stringify([a,b]));assert.equal(a.align,'middle');assert.equal(a.countAlign,'middle');assert.equal(a.background,b.background);assert.notEqual(a.background,'rgba(0, 0, 0, 0)');}
 assert.equal(phone.find(row=>row.level==='item').background,'rgb(255, 255, 255)');
 assert.equal(new Set(phone.map(row=>row.background)).size,4);
 assert.ok(!css.split('\n').some(line=>line.includes('.inventory-movement-detail-q [data-movement-detail-table]')&&/tr\[data-table-group-level\]>td\{|tbody tr:not\(\[data-table-group-level\]\)>td\{|\.ui-data-table\{/.test(line)),'Movement must not redefine canonical table appearance');
 // Exercise the existing mobile stock renderer (including selection and nested groups).
 const stockCheck=compactCheck({aria:'Выбрать'});
 // Inventory is a consumer, not the owner of the view table renderers.
 assert.equal(catalogDisclosure('Группа','Содержимое',true,1,stockCheck),tableGroupSection('Группа','Содержимое',true,1,stockCheck));
 assert.equal(mobileCatalogTable,compactTableList);
 assert.equal(mobileCatalogRow,compactTableListRow);
 const compactView=compactTableList([{}],'data-view',()=>compactTableListRow({attribute:'data-row',check:stockCheck,identity:'Позиция',cells:'157 г'}));
 assert.ok(!compactView.includes('data-stock-mobile-table-scroll'),'View must not use inline editor rail');
 assert.ok(mobileInlineTableMarkup(canonicalMarkup).includes('data-stock-mobile-table-scroll'),'Editor keeps its separate horizontal rail');
 const product='<div class="list-entries" data-stock-mobile-position-list><div class="inventory-counterparty-product-row">'+stockCheck+list({className:'ui-list--dense',items:[{title:'Позиция',secondary:'123',right:'157 г'}]})+'</div></div>';
 const nested=catalogDisclosure('Значение',product,true,1,stockCheck,'','value').replace('<details>','<details open>');
 const stock=catalogDisclosure('Группа',nested,false,1,stockCheck,'','group').replace('<details>','<details open>');
 await canonical.setContent('<style>'+actualCss+'</style><div class="v2-app--workspace"><div data-test-native>'+canonicalMarkup+'</div><div class="inventory-stock-category-sequence">'+stock+'</div></div>');
 await canonical.evaluate(()=>{const body=document.querySelector('[data-test-native] tbody');const row=body.insertRow(0);row.dataset.tableGroupLevel='group';row.insertCell().innerHTML='<details class="dds-table-disclosure"><summary class="inventory-editor-summary">Группа</summary></details>';row.insertCell().textContent='1';});
 const stockGeometry=()=>canonical.evaluate(()=>({
   native:[...document.querySelectorAll('[data-test-native] thead tr,[data-test-native] tbody tr')].map(e=>e.getBoundingClientRect().height),
   group:[...document.querySelectorAll('.inventory-stock-category-sequence summary')].map(e=>e.getBoundingClientRect().height),
   count:[...document.querySelectorAll('.inventory-stock-category-sequence .inventory-editor-heading__controls')].map(e=>e.getBoundingClientRect().height),
   row:document.querySelector('[data-stock-mobile-position-list] .inventory-counterparty-product-row').getBoundingClientRect().height,
   item:document.querySelector('[data-stock-mobile-position-list] .ui-list__item').getBoundingClientRect().height
 }));
 const verify=(g,row,group)=>{assert.ok(g.native.every((h,i)=>Math.abs(h-[row,group,row][i])<1.01),JSON.stringify(g));assert.ok(g.group.every(h=>Math.abs(h-group)<1.01),JSON.stringify(g));assert.ok(g.count.every(h=>Math.abs(h-group)<1.01),JSON.stringify(g));assert.ok(Math.abs(g.row-row)<1.01&&Math.abs(g.item-row)<1.01,JSON.stringify(g));};
 for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
   await canonical.setViewportSize(viewport);
   verify(await stockGeometry(),44,30);
   // A temporary token change in the isolated fixture proves both renderers
   // inherit the same source, rather than coincidentally matching literals.
   await canonical.evaluate(()=>{document.documentElement.style.setProperty('--h-list-row','50px');document.documentElement.style.setProperty('--desktop-table-disclosure-row','34px');});
   verify(await stockGeometry(),50,34);
   await canonical.evaluate(()=>{document.documentElement.style.removeProperty('--h-list-row');document.documentElement.style.removeProperty('--desktop-table-disclosure-row');});
 }
 for(const token of ['--h-list-row','--desktop-table-disclosure-row']){assert.equal((actualCss.match(new RegExp(token+'\\s*:','g'))||[]).length,1,'One source of '+token);}
 console.log('PASS: native table and stock disclosure share a single stockGeometry source, including nested groups and counters');
 // A view/select table is not an inline editor. A popup may constrain width
 // and choose columns, but must inherit the same row and group geometry.
 const pickMarkup=dataTable({compact:true,caption:'Выбор позиции',columns:[{key:'select',label:'',sortable:false,render:()=>stockCheck},{key:'title',label:'Позиция',sortable:false,render:()=>'<label class="desktop-table-picker-item"><span class="desktop-table-picker-copy"><strong>Позиция с длинным названием</strong><small>12345</small></span></label>'}],rows:[{}]});
 const contexts=['data-people-list-host','data-dds-history','data-personal-account-list-host'];
 await canonical.setContent('<style>'+actualCss+'</style><div class="v2-app--workspace">'+contexts.map(attr=>'<div '+attr+'>'+canonicalMarkup+'</div>').join('')+'<div class="desktop-table-popup service-consumable-picker" style="width:280px">'+pickMarkup+'</div><div class="people-documents-popup">'+canonicalMarkup+'</div></div>');
 await canonical.evaluate(()=>{const body=document.querySelector('.service-consumable-picker tbody');const row=body.insertRow(0);row.dataset.tableGroupLevel='group';row.insertCell().textContent='1';row.insertCell().innerHTML='<details class="dds-table-disclosure"><summary class="inventory-editor-summary">Очень длинное название группы, которое не должно переноситься на другую строку или изменять высоту таблицы</summary></details>';});
 for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
   await canonical.setViewportSize(viewport);
   const views=await canonical.evaluate(()=>[...document.querySelectorAll('.ui-data-table--compact')].map(table=>({caption:table.getAttribute('aria-label'),header:table.querySelector('thead tr').getBoundingClientRect().height,rows:[...table.querySelectorAll('tbody tr')].map(row=>({height:row.getBoundingClientRect().height,group:row.hasAttribute('data-table-group-level'),background:getComputedStyle(row.cells[0]).backgroundColor}))})));
   for(const view of views){assert.ok(Math.abs(view.header-44)<=1,JSON.stringify(view));for(const row of view.rows){assert.ok(Math.abs(row.height-(row.group?30:44))<=1,JSON.stringify(view));assert.equal(row.background,row.group?'rgb(205, 186, 186)':'rgb(255, 255, 255)',JSON.stringify(view));}}
 }
 console.log('PASS: common read-only tables across Clients, Finance, Programs and picker/document contexts; inline editors remain separate');
 await canonical.close();
 console.log('PASS: shared compact table row stockGeometry, palette and vertical alignment on both viewports; no local movement table styling');

 // Exercise the same editor used by stock and mobile DDS, with isolated data.
 const groups=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const serviceWrites=[],peopleWrites=[];
 let verifyOrphanFixture=false;
 const orphanVisit={person:{key:'paid-owner',name:'Клиент'},id:'paid-17',date:'2026-11-17',from:'19:00',to:'20:00',procedures:[{id:'cut',name:'Стрижка',price:9000}]};
 await groups.route('https://groups.test/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(verifyOrphanFixture && route.request().method()==='GET'){
     if(path==='/api/loyalty/personal-accounts/person/paid-owner')return route.fulfill({json:{
       personKey:'paid-owner',memberKeys:['paid-owner'],balance:0,movements:[],debtTotal:2000,debts:[{id:'orphan-18',sourceType:'record',sourceId:'old-18',outstandingAmount:2000}],
     }});
     if(path==='/api/finance')return route.fulfill({json:{articles:[],operations:[],settlements:[],ledger:[]}});
     if(path==='/api/history' && new URL(route.request().url()).searchParams.get('personKeys')==='paid-owner')return route.fulfill({json:[
       {entityType:'record',entityId:'paid-17',recordId:'paid-17',status:'active',data:{after:orphanVisit}},
       {entityType:'finance-settlement',entityId:'paid-17',recordId:'paid-17',data:{after:{planTotal:9000}}},
       {entityType:'finance-operation',entityId:'paid-op',recordId:'paid-17',data:{after:{operationId:'paid-op',kind:'payment',status:'completed',data:{serviceAmount:9000,total:9000}}}},
     ]});
   }
   if(path==='/api/auxiliary-state/products'&&route.request().method()==='PUT'){
     const payload=route.request().postDataJSON();serviceWrites.push(payload.value);
     return route.fulfill({json:{ok:true}});
   }
   if(path.startsWith('/api/business-state/people/')&&route.request().method()==='PUT'){
     const payload=route.request().postDataJSON();peopleWrites.push(payload.person);
     return route.fulfill({json:{ok:true}});
   }
   if(path.startsWith('/api/'))return route.fulfill({json:[]});
   if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div class="app-shell">'+shell+'</div>'});
   if(!/^\/[\w/.-]+\.js$/.test(path)||path.includes('..'))return route.abort();
   try{return await route.fulfill({contentType:'text/javascript',body:await readFile(new URL('..'+path,import.meta.url),'utf8')});}
   catch{return route.abort();}
 });
 await groups.goto('https://groups.test/');
 await groups.addStyleTag({content:actualCss});
 await groups.evaluate(async()=>{
   const {openGroupTableEditor}=await import('/ui/groups/group-table-editor.js');
   let rows=[
     {id:'system',name:'Оказание услуг',locked:true,values:[{id:'payment',name:'Оплата услуг',locked:true}]},
     {id:'empty',name:'Инструменты',values:[]},
   ];
   let serial=0;
   const update=(group,patch)=>{rows=rows.map(g=>g.id===group.id?{...g,...patch}:g);return rows;};
   window.readGroups=()=>rows;
   const q=openGroupTableEditor({
     getGroups:()=>rows,headerless:true,toolsClass:'ui-table-totals inventory-group-table-tools',totalsAlign:'start',
     canEditGroup:g=>!g.locked,canEditValue:v=>!v.locked,
     defaultColor:g=>g.color||'#DCE5EC',
     draftOptions:g=>g?[{value:'owner',label:'Приход'}]:[{value:'IN',label:'Приход'},{value:'OUT',label:'Расход'}],
     createGroup:async(name,color,direction)=>{rows=[...rows,{id:'group-'+(++serial),name,color,direction,values:[]}];return rows;},
     updateGroup:async(g,name,color)=>update(g,{name,...(color?{color}:{})}),
     createValue:async(g,name,owner)=>update(g,{values:[...g.values,{id:'value-'+(++serial),name,owner}]}),
     updateValue:async(g,v,name)=>update(g,{values:g.values.map(x=>x.id===v.id?{...x,name}:x)}),
     updateColor:async(g,color)=>update(g,{color}),
     deleteValue:async(g,v)=>update(g,{values:g.values.filter(x=>x.id!==v.id)}),
     deleteGroup:async(g)=>{rows=rows.filter(x=>x.id!==g.id);return rows;},
    sections:[['system','Системные'],['custom','Пользовательские']],newGroupSection:'custom',
    groupReorderScope:g=>g.locked?'system':'custom',
    reorderGroups:async(ids,current,scope)=>{const reordered=ids.map(id=>rows.find(g=>g.id===id));rows=rows.map(g=>(g.locked?'system':'custom')===scope?reordered.shift():g);return rows;},
    reorderValues:async(id,ids)=>{const group=rows.find(g=>g.id===id);return update(group,{values:ids.map(key=>group.values.find(v=>v.id===key))});},
     removeMessage:()=> 'Операции останутся в истории.',
   });
   if(!q)throw new Error('Group editor failed to mount');
 });
 const q=groups.locator('.inventory-classification-q');
 const row=id=>q.locator('tr').filter({has:groups.locator('[data-criterion-disclosure="'+id+'"]')});
 const add=id=>q.locator('[data-criterion-add-value="'+id+'"]');
 const save=q.locator('[data-inventory-group-save]');
 const remove=async(target)=>{
   await target.click();
   await groups.locator('[data-service-group-confirm-delete]').click();
 };
 assert.equal(await q.locator('[data-inventory-criteria-table] thead').count(),0);
 const edges=await q.locator('[data-table-totals-align="start"]').evaluate(row=>{
   const range=document.createRange(),counter=row.querySelector('output');
   range.selectNodeContents(counter);
   return {left:range.getBoundingClientRect().left-row.getBoundingClientRect().left,
     right:row.getBoundingClientRect().right-row.querySelector('button').getBoundingClientRect().right};
 });
 assert.ok(Math.abs(edges.left)<=1&&Math.abs(edges.right)<=1,JSON.stringify(edges));
 assert.deepEqual(await q.locator('[data-group-section-heading] button span:last-child').allTextContents(),['Системные','Пользовательские']);
 assert.deepEqual(await q.locator('[data-group-section-heading] button span').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color)),Array(4).fill('rgb(255, 255, 255)'));
 const systemHeading=q.locator('[data-group-section-heading="system"] button');
 await systemHeading.click();
 await row('system').waitFor({state:'hidden'});
 assert.ok(await row('empty').isVisible());
 await systemHeading.click();
 await row('system').waitFor();
 await q.locator('[data-criterion-disclosure="empty"] summary').click();
 await add('empty').click();
 await q.getByRole('textbox',{name:'Значение',exact:true}).fill('Ножницы');
 await save.click();
 await q.getByRole('textbox',{name:'Значение',exact:true}).waitFor();
 assert.equal(await groups.evaluate(()=>window.readGroups()[1].values[0].name),'Ножницы');
 await q.locator('[data-criterion-disclosure="system"] summary').click();
 assert.equal(await row('system').locator('[data-criterion-input],[data-criterion-remove]').count(),0);
 await q.getByText('Оплата услуг',{exact:true}).waitFor();
 await add('system').click();
 await q.getByRole('textbox',{name:'Значение',exact:true}).first().fill('Дополнительное');
 // Draft must stay in the same Q; editing never opens a form sheet.
 assert.equal(await groups.locator('[data-v2-layer-kind="bottom"]').count(),0);
 await save.click();
 await q.getByRole('textbox',{name:'Значение',exact:true}).first().waitFor();
 assert.equal(await groups.evaluate(()=>window.readGroups()[0].values[1].owner),'owner');
 await q.locator('[data-reorder-id="payment"] [data-reorder-handle]').press('ArrowDown');
 await groups.waitForFunction(()=>window.readGroups()[0].values.at(-1).id==='payment');
 await q.getByRole('textbox',{name:'Значение',exact:true}).first().fill('Дополнение');
 await save.click();
 await q.getByRole('textbox',{name:'Значение',exact:true}).first().waitFor();
 assert.equal(await groups.evaluate(()=>window.readGroups()[0].values[0].name),'Дополнение');
 await remove(q.locator('[data-criterion-remove]').first());
 await groups.waitForFunction(()=>window.readGroups()[0].values.length===1);
 await q.getByText('Оплата услуг',{exact:true}).waitFor();
 assert.deepEqual(await groups.evaluate(()=>window.readGroups()[0].values.map(v=>v.name)),['Оплата услуг']);
 await row('empty').getByRole('textbox',{name:'Наименование',exact:true}).fill('Инструменты и техника');
 await q.locator('[data-criterion-color="empty"]').click();
 const color=groups.locator('[data-shared-color-option]').nth(1);
 const selected=await color.getAttribute('data-shared-color-option');
 await color.click();
 await save.click();
 assert.deepEqual(await groups.evaluate(()=>({name:window.readGroups()[1].name,color:window.readGroups()[1].color})),{name:'Инструменты и техника',color:selected});
 await q.locator('[data-group-section-heading="custom"] button').click();
 await row('empty').waitFor({state:'hidden'});
 await q.locator('[data-inventory-group-add]').click();
 await row('empty').waitFor();
 await q.getByRole('textbox',{name:'Наименование',exact:true}).last().fill('Курсы');
 assert.ok(await save.isDisabled());
 await q.locator('[data-group-draft-direction] [data-ui-select-trigger]').click();
 await groups.locator('[data-ui-select-option][data-value="IN"]').click();
 await save.click();
 assert.equal(await groups.evaluate(()=>window.readGroups().at(-1).direction),'IN');
 const last=await groups.evaluate(()=>window.readGroups().at(-1).id);
 await row(last).locator('[data-reorder-handle]').press('ArrowUp');
 await groups.waitForFunction(id=>window.readGroups()[1].id===id,last);
 await remove(row(last).locator('[data-criterion-remove]'));
 await row(last).waitFor({state:'detached'});
 assert.equal(await groups.evaluate(()=>window.readGroups().length),2);
 await groups.setViewportSize({width:1280,height:900});
 await groups.reload();
 await groups.addStyleTag({content:actualCss});
 await groups.evaluate(async()=>{
   const {openGroupTableEditor}=await import('/ui/groups/group-table-editor.js');
   const sheet=openGroupTableEditor({
     getGroups:()=>[{id:'desktop',name:'Группа',values:[]}],headerless:false,
     sections:[['system','Системные'],['custom','Пользовательские']],newGroupSection:'custom',
     groupReorderScope:()=> 'custom',
   });
   if(!sheet)throw new Error('Desktop group editor failed to mount');
 });
 const desktopQ=groups.locator('.inventory-classification-q');
 assert.equal(await desktopQ.locator('thead').count(),1);
 assert.deepEqual(await desktopQ.locator('[data-group-section-heading] button span:last-child').allTextContents(),['Системные','Пользовательские']);
 assert.deepEqual(await desktopQ.locator('[data-group-section-heading] button span').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).color)),Array(4).fill('rgb(255, 255, 255)'));
 await desktopQ.locator('[data-inventory-group-add]').click();
 await desktopQ.locator('[data-criterion-input][aria-label="Наименование"]').last().waitFor();
 assert.equal(await desktopQ.locator('[data-group-section-member="custom"][data-table-group-level]').count(),2);
 await desktopQ.locator('[data-criterion-remove]').last().click();
 await desktopQ.locator('[data-criterion-disclosure="desktop"] summary').click();
 await desktopQ.locator('[data-criterion-add-value="desktop"]').click();
 await desktopQ.locator('[data-criterion-input][aria-label="Значение"]').waitFor();
 assert.equal(await desktopQ.locator('[data-member-of-group="desktop"]').count(),1);
 assert.equal(await groups.locator('[data-v2-layer-kind="bottom"]').count(),0);

 // Actual DDS binder on a narrow Z. Exercise the same controls/selection
 // used by Desktop without making operations or exporting a real account.
 await groups.setViewportSize({width:390,height:844});
 await groups.reload();
 await groups.addStyleTag({content:actualCss});
 const openDDS=mobile=>groups.evaluate(async mobile=>{
   const {walletHistoryBody,bindWalletHistory}=await import('/core/finance/cash/wallet-history.js');
   const root=document.querySelector('[data-v2-workspace-surface]');
   const rows=Array.from({length:36},(_,i)=>({
     id:'op'+i,documentId:'doc'+i,date:'18.12.26 10:30',localDate:'2026-12-18',
     occurredAt:'2026-12-18T10:30:00Z',title:'Приход',wallet:'Наличные',direction:'in',
     code:i===0?'0092':'0664',person:i===0?'Елена Тестовая':'Имя и длинная фамилия клиента',
     personFilter:i===0?'0092 · Елена Тестовая':'0664 · Имя и длинная фамилия клиента',contact:'+7 900 000-00-00',
     workplace:'Студия',position:'Стрижка',article:'Услуги',articles:['Услуги'],articleValue:'Оплата',
     amount:i===1?'':'+250 ₽',value:i===1?0:250,bonus:i===0?'−10':'+15',bonusValue:i===0?-10:15,canonicalArticle:true,
   }));
   root.ddsHistoryState={query:'',filters:{},sort:'dateDesc',groupArticles:false,groupValues:false,selected:new Set()};
   root.innerHTML='<div data-dds-history'+(mobile?' data-dds-mobile-history':'')+'>'+walletHistoryBody(true)+'</div>';
   bindWalletHistory(root,{name:'ДДС'},rows,{dds:true,mobile,open:id=>window.opened=id,actions:[
      {label:'⇅',aria:'Excel — загрузка и выгрузка',run:(anchor,selected)=>{window.exported=selected.map(row=>row.id);}},
      {label:'±',aria:'Доход / расход',run:()=>{}},
   ]});
 },mobile);
 await openDDS(true);
 const z=groups.locator('[data-v2-z-header-content]');
 for(const control of ['[data-wallet-search]','[data-wallet-filter]','[data-wallet-sort]'])assert.ok(await z.locator(control).isVisible());
 assert.ok(await z.getByRole('button',{name:'Доход / расход'}).isVisible());
 const ledger=groups.locator('[data-dds-mobile-history]');
 const ledgerRail=ledger.locator('[data-stock-mobile-table-scroll]');
 assert.equal(await ledger.locator('thead th[data-table-column="code"],thead th[data-table-column="bonus"]').count(),0);
 const op=ledger.locator('tr').filter({has:groups.locator('[data-finance-history-row="op0"]')});
 assert.equal(await op.locator('[data-table-column="person"] .people-table-person__name').textContent(),'0092 Елена Тестовая');
 assert.equal(await op.locator('strong[data-wallet-amount-sign="plus"]').textContent(),'+250 ₽');
 assert.equal(await op.locator('small[data-wallet-amount-sign="minus"]').textContent(),'−10 б.');
 const totalsGap=count=>count.evaluate(node=>{
   const totals=node.parentElement;
   const table=totals.nextElementSibling.querySelector('.ui-data-table')||totals.nextElementSibling;
   return table.getBoundingClientRect().top-totals.getBoundingClientRect().bottom;
 });
 assert.equal(await ledger.locator('[data-wallet-count]').textContent(),'36');
 assert.ok(Math.abs(await totalsGap(ledger.locator('[data-wallet-count]')))<=1);
 await op.locator('[data-wallet-select]').check();
 assert.equal(await ledger.locator('[data-wallet-count]').textContent(),'36 / 1');
 await z.getByRole('button',{name:'Excel — загрузка и выгрузка'}).click();
 assert.deepEqual(await groups.evaluate(()=>window.exported),['op0']);
 const box=()=>ledgerRail.evaluate(r=>{
   const box=selector=>r.querySelector(selector).getBoundingClientRect();
   const select=box('thead [data-table-column=select]'),date=box('thead [data-table-column=identity]'),title=box('thead [data-table-column=title]');
   return {select:select.left,date:date.left,top:date.top,title:title.left,height:date.height,maxX:r.scrollWidth-r.clientWidth,maxY:r.scrollHeight-r.clientHeight};
 });
 const initial=await box();
 assert.ok(initial.maxX>0&&initial.maxY>0,JSON.stringify(initial));
 assert.ok(Math.abs(initial.height-44)<=1,JSON.stringify(initial));
 await ledgerRail.evaluate(e=>{e.scrollLeft=e.scrollWidth;e.scrollTop=220;});
 const scrolled=await box();
 for(const key of ['select','date','top'])assert.ok(Math.abs(initial[key]-scrolled[key])<=1,key);
 assert.ok(initial.title-scrolled.title>100);
 await ledger.locator('.stock-mobile-table-more').waitFor({state:'hidden'});
 await ledger.locator('.stock-mobile-table-progress').waitFor({state:'visible'});
 await z.locator('[data-wallet-search]').fill('0092');
 assert.equal(await ledger.locator('[data-wallet-count]').textContent(),'1 / 1');
 assert.equal(await ledger.locator('[data-finance-history-row]').count(),1);
 await groups.setViewportSize({width:1280,height:900});
 await groups.reload();
 await groups.addStyleTag({content:actualCss});
 await openDDS(false);
 const desktopDDS=groups.locator('[data-dds-history]');
 const desktopCount=desktopDDS.locator('.ui-table-totals[data-table-totals-align="start"] > [data-wallet-count]');
 assert.equal(await desktopCount.textContent(),'36');
 assert.ok(Math.abs(await totalsGap(desktopCount))<=1);
 assert.equal(await groups.locator('[data-v2-z-header] [data-wallet-count]').count(),0);
 await desktopDDS.locator('[data-wallet-select="op0"]').check();
 assert.equal(await desktopCount.textContent(),'36 / 1');
 assert.ok(await desktopCount.evaluate(node=>node.parentElement.nextElementSibling.matches('[data-wallet-history-host]')));
 console.log('PASS: actual DDS binder on both widths, selection count at table, pinned phone date/selection and selected export');

 // Open the real Service directory at both widths with an isolated, acknowledged
 // product configuration. No real catalogue or assignments are modified.
 const initService=async(desktop)=>{
   await groups.setViewportSize({width:desktop?1280:390,height:900});
   await groups.reload();
   await groups.addStyleTag({content:actualCss});
   await groups.evaluate(async desktop=>{
     globalThis.__PROFESSIONAL_API_BASE__='/api';
     const {setBusinessServerReady}=await import('/core/business-persistence.js');
     const {hydrateProductsFromServer,getServiceGroupEntries}=await import('/core/service/products/data.js');
     const {openServiceGroupingQ}=await import('/core/service/catalog-grouping.js');
     setBusinessServerReady(true);
     hydrateProductsFromServer({products:[
       {id:'__service:catalog-groups__',kind:'service-catalog-config',levels:{procedures:[{id:'p',name:'Стрижки',values:[]}],products:[{id:'t',name:'Уход',values:[]}]}},
       {id:'__stock:sample__',kind:'inventory-retail-overlay',groupValues:{t:'existing-value'}},
     ]});
     window.readServiceGroups=getServiceGroupEntries;
     const root=document.querySelector('[data-v2-workspace-surface]');
     if(!openServiceGroupingQ({root,desktop,kind:desktop?'procedures':'products'}))throw Error('Service group editor did not open');
   },desktop);
 };
 for(const desktop of [false,true]){
   await initService(desktop);
   const srv=groups.locator('.inventory-classification-q');
   assert.equal(await srv.locator('thead').count(),desktop?1:0);
   assert.deepEqual(await srv.locator('[data-group-section-heading] button span:last-child').allTextContents(),['Услуги','Товары']);
   await srv.locator('[data-inventory-group-add]').click();
   const section=desktop?'procedures':'products',save=srv.locator('[data-inventory-group-save]');
   const draft=srv.locator('[data-group-section-member="'+section+'"]').filter({has:groups.locator('[data-group-draft-direction]')}).last();
   await draft.getByRole('textbox',{name:'Наименование',exact:true}).fill('Новая группа');
   assert.equal(await groups.locator('[data-v2-layer-kind="bottom"]').count(),0);
   await save.click();
   await groups.waitForFunction(section=>window.readServiceGroups().some(g=>g.kind===section&&g.name==='Новая группа'),section);
   const created=await groups.evaluate(()=>window.readServiceGroups().find(g=>g.name==='Новая группа').id);
   await srv.locator('[data-criterion-disclosure="'+created+'"] summary').click();
   await srv.locator('[data-criterion-add-value="'+created+'"]').click();
   await srv.getByRole('textbox',{name:'Значение',exact:true}).fill('Первое значение');
   assert.equal(await groups.locator('[data-v2-layer-kind="bottom"]').count(),0);
   await save.click();
   await groups.waitForFunction(id=>window.readServiceGroups().find(g=>g.id===id)?.values.some(v=>v.name==='Первое значение'),created);
   if(desktop){
     const createdRow=srv.locator('tr').filter({has:groups.locator('[data-criterion-disclosure="'+created+'"]')});
     await createdRow.getByRole('textbox',{name:'Наименование',exact:true}).fill('Переименованная группа');
     await createdRow.locator('[data-ui-select-trigger]').click();
     await groups.locator('[data-ui-select-option][data-value="products"]').click();
     await srv.locator('[data-criterion-color="'+created+'"]').click();
     const option=groups.locator('[data-shared-color-option="#927D7D"]').last();
     const color=await option.getAttribute('data-shared-color-option');
     await option.click();
     await save.click();
     await groups.waitForFunction(id=>window.readServiceGroups().some(g=>g.id===id&&g.kind==='products'&&g.name==='Переименованная группа'),created);
     const moved=await groups.evaluate(id=>window.readServiceGroups().find(g=>g.id===id),created);
     assert.equal(moved.color,color);
     assert.equal(moved.values[0].name,'Первое значение');
   }
   const snapshot=serviceWrites.at(-1);
   assert.deepEqual(snapshot.find(entry=>entry.id==='__stock:sample__').groupValues,{t:'existing-value'});
   await srv.evaluate(node=>node.closest('[data-modal]')?.v2Close?.());
   await srv.waitFor({state:'detached'});
   await groups.evaluate(async()=>{
     const {serviceGroupFields,bindServiceGroupFields}=await import('/core/service/catalog-grouping.js');
     const host=document.querySelector('[data-v2-workspace-surface]');
     host.innerHTML=serviceGroupFields('procedures');
     bindServiceGroupFields(host);
   });
   await groups.locator('[data-service-group-info]').click();
   const help=groups.locator('[data-v2-layer-kind="technical"]').getByText(/Без выбора группировка не применяется/);
   await help.waitFor({state:'visible'});
   assert.equal(await groups.locator('[data-v2-layer-kind="top"]').getByText(/Без выбора группировка не применяется/).count(),0);
 }
 console.log('PASS: real Service groups edit inline on both widths, preserve assignments and open technical help');

 // Contacts use the stock-style header action: a menu stages edits, and only
 // the subsequently revealed Save calls the existing Person persistence.
 for(const desktop of [false,true]){
   await groups.setViewportSize({width:desktop?1280:390,height:900});
   await groups.reload();
   await groups.addStyleTag({content:actualCss});
   await groups.evaluate(async()=>{
     globalThis.__PROFESSIONAL_API_BASE__='/api';
     const {setBusinessServerReady}=await import('/core/business-persistence.js');
     const {hydratePeopleFromServer,getPeople}=await import('/core/people/data.js');
     const {renderPeople}=await import('/core/people/people.js');
     setBusinessServerReady(true);
     hydratePeopleFromServer([{key:'p1',name:'Алена',gender:'male'},{key:'p2',name:'Борис',gender:'male'},{key:'p3',name:'Вера',gender:'male'}]);
     window.readPeople=getPeople;
     renderPeople(document.querySelector('[data-v2-workspace-surface]'));
   });
   const people=groups.locator('[data-v2-workspace-surface]'),top=groups.locator('[data-v2-z-header-content]');
   const action=top.locator('[data-people-table-edit]');
   await action.evaluate(node=>node.dataset.testOriginalControl='1');
   assert.equal(await people.locator('[data-people-count]').textContent(),'3');
   assert.equal(await action.getAttribute('aria-label'),'Редактор');
   const stationary=async()=>{
     const parts=[top.locator('.ui-inline-editor-action-slot'),top.locator('[data-people-desktop-excel]'),top.locator('[data-people-search]'),people.locator('[data-people-count]')];
     const back=groups.locator('[data-v2-z-header]>[data-v2-z-dismiss]:visible');
     if(await back.count())parts.push(back);
     return Promise.all(parts.map(locator=>locator.boundingBox()));
   };
   const beforeSelection=await stationary();
   const assertStationary=async()=>{
     const after=await stationary();
     assert.equal(after.length,beforeSelection.length);
     for(const [index,box] of beforeSelection.entries())for(const key of ['x','y','width','height']){
       assert.ok(Math.abs(box[key]-after[index][key])<=1,'Contacts header moved: '+JSON.stringify({beforeSelection,after}));
     }
   };
   if(!desktop){
     assert.ok(Math.abs(beforeSelection[0].y-beforeSelection[1].y)<=2&&beforeSelection[1].y<beforeSelection[2].y);
   }
   assert.equal(await groups.locator('[data-h-accessory] [data-people-count], [data-inline-editor-bulk]').count(),0);
   await people.locator('[data-people-select="p1"]').check();
   await assertStationary();
   await people.locator('[data-people-select="p1"]').uncheck();
   await assertStationary();
   assert.equal(await action.getAttribute('aria-label'),'Редактор','The same button returns to Editor');
   await people.locator('[data-people-select="p1"]').check();
   await people.locator('[data-people-select="p3"]').check();
   assert.equal(await people.locator('[data-people-count]').textContent(),'3 / 2');
   if(!desktop){
     const result=await people.evaluate(root=>{
       const list=root.querySelector('[data-people-list-host]');
       const counter=root.querySelector('[data-people-count]');
       const first=list.querySelector('.people-mobile-entry');
       const spacer=document.createElement('div');spacer.style.height='1200px';list.append(spacer);
       const top=counter.getBoundingClientRect().top,row=first.getBoundingClientRect().top;
       list.scrollTop=180;
       const result={scroll:list.scrollTop,shift:counter.getBoundingClientRect().top-top,rowShift:row-first.getBoundingClientRect().top,text:counter.textContent};
       list.scrollTop=0;spacer.remove();
       return result;
     });
     assert.ok(result.scroll>=170&&Math.abs(result.shift)<=1&&result.rowShift>=170&&result.text==='3 / 2',JSON.stringify(result));
   }
   await assertStationary();
   assert.equal(await action.textContent(),'Применить');
   assert.equal(await action.getAttribute('data-test-original-control'),'1');
   assert.equal(await top.locator('[data-people-table-edit]').count(),1);
   const appearance=await action.evaluate((el,desktop)=>{
     const probe=document.createElement('span');
     probe.style.backgroundColor='var(--desktop-h-secondary-ink)';
     el.parentElement.append(probe);
     const expected=getComputedStyle(probe).backgroundColor;probe.remove();
     const rect=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);
     return {color:getComputedStyle(el).backgroundColor,expected,extra:rect.width-range.getBoundingClientRect().width};
   },desktop);
   assert.equal(appearance.color,appearance.expected);
   assert.ok(appearance.extra>8&&appearance.extra<48,'Apply fits its label, without stretching: '+JSON.stringify(appearance));
   if(!desktop){
     const y=async locator=>(await locator.boundingBox()).y;
     assert.ok(Math.abs(await y(action)-await y(top.locator('[data-people-desktop-excel]')))<2);
     assert.ok(await y(top.locator('[data-people-desktop-excel]'))<await y(top.locator('[data-people-search]')));
   }
   const before=peopleWrites.length;
   await action.click();
   const menu=groups.locator('[data-people-selection-menu]');
   await menu.getByRole('button',{name:'Изменить характеристику'}).click();
   await menu.getByRole('button',{name:'Пол',exact:true}).click();
   await menu.getByRole('button',{name:'Женский',exact:true}).click();
   await groups.waitForFunction(()=>document.querySelector('[data-people-table-save]')?.textContent==='Сохранить');
   assert.equal(peopleWrites.length,before);
   assert.ok(await people.locator('[data-people-table-editing]').isVisible());
   assert.equal(await groups.locator('[data-inline-editor-actions]').count(),0);
   await action.click();
   await groups.waitForFunction(()=>document.querySelector('[data-people-table-save]')?.textContent==='Применить');
   assert.deepEqual(peopleWrites.slice(before).map(p=>[p.key,p.gender]),[['p1','female'],['p3','female']]);
   assert.equal(await groups.evaluate(()=>window.readPeople().find(p=>p.key==='p2').gender),'male');
 }
 console.log('PASS: Contacts use one stock-style header action, pinned count, staged bulk changes and save only selected contacts at both widths');
 // Run the real Personal Account view and drill into a debt that was
 // posted on the day after the stored visit. Opening the trace cannot pay it.
 await groups.evaluate(async()=>{
   const {hydrateRecordStateFromServer}=await import('/core/record/data.js');
   const {openPersonalAccountForPerson}=await import('/core/loyalty/personal-account/index.js');
   const owner={key:'owner',name:'Клиент'};
   const {hydratePeopleFromServer}=await import('/core/people/data.js');
   hydratePeopleFromServer([owner]);
   hydrateRecordStateFromServer({records:[{id:'visit-17',person:owner,date:'2026-11-17',from:'19:00',to:'20:00'}]});
   await openPersonalAccountForPerson(document.querySelector('[data-v2-workspace-surface]'),owner,{
     personKey:'owner',debtTotal:2000,debts:[{id:'debt',sourceType:'record',sourceId:'visit-17',
       outstandingAmount:2000,occurredAt:'2026-11-18T17:00:00Z'},{id:'missing',sourceType:'record',sourceId:'unknown',outstandingAmount:1}]
   });
 });
 const account=groups.locator('.loyalty-personal-account-q');
 await account.locator('[data-personal-account-debt="debt"]').getByText('Долг с 17.11.26 20:00').waitFor();
 await account.locator('[data-personal-account-debt="debt"]').click();
 const debtTrace=groups.locator('.personal-account-debt-details');
 await debtTrace.getByText('Дата проводки').waitFor();
 assert.match(await debtTrace.innerText(),/18\.11\.26/);
 assert.equal(await debtTrace.locator('[data-personal-debt-open-record]').count(),1);
 assert.equal(await groups.locator('[data-personal-account-debt-form]').count(),0);
 await debtTrace.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
 await account.locator('[data-personal-account-debt="missing"]').click();
 await debtTrace.getByText('Связанная запись не найдена').waitFor();
 assert.equal(await debtTrace.locator('[data-personal-debt-open-record]').count(),0);
 assert.equal(await debtTrace.locator('[data-personal-debt-pay]').count(),0,'Unlinked debt cannot open a new payment');
 await debtTrace.getByRole('button',{name:'История визитов'}).click();
 const visitHistory=debtTrace.locator('[data-personal-debt-visits]');
 await visitHistory.getByText('17.11.26 19:00',{exact:true}).waitFor();
 assert.equal(await groups.locator('[data-personal-account-debt-form]').count(),0);
 console.log('PASS: debt trace distinguishes posting and service dates; unlinked debt shows read-only client history, not a repayment action');
 verifyOrphanFixture=true;
 await groups.reload();
 await groups.addStyleTag({content:actualCss});
 const projected=await groups.evaluate(async visit=>{
   globalThis.__PROFESSIONAL_API_BASE__='/api';
   const {hydratePeopleFromServer}=await import('/core/people/data.js');
   const {hydrateRecordStateFromServer}=await import('/core/record/data.js');
   const {loadPersonalAccount}=await import('/core/loyalty/personal-account/data.js');
   const {openPersonalAccountForPerson}=await import('/core/loyalty/personal-account/index.js');
   hydratePeopleFromServer([visit.person]);
   hydrateRecordStateFromServer({records:[visit]});
   const snapshot=await loadPersonalAccount(visit.person.key);
   await openPersonalAccountForPerson(document.querySelector('[data-v2-workspace-surface]'),visit.person,snapshot);
   return {total:snapshot.debtTotal,debtRows:snapshot.debts.length,audit:snapshot.debtAudit?.length};
 },orphanVisit);
 assert.deepEqual(projected,{total:0,debtRows:0,audit:1});
 assert.equal(await groups.locator('.loyalty-personal-account-q [data-personal-account-debt]').count(),0);
 console.log('PASS: a paid-only customer loses the orphan row and debt balance in the actual account screen');
 await groups.close();
 console.log('PASS: shared group editor; iPhone without column headings, Desktop with headings; inline create/rename/color/delete and system protection');
}finally{await browser.close();}
