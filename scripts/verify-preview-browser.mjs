import { planConsumptionGroup } from '../backend/inventory/consumption-group-plan.mjs';
import { planPhysicalMovement } from '../backend/inventory/physical-movement-plan.mjs';
import { planStockTransfer } from '../backend/inventory/stock-transfer-plan.mjs';
import { planSupplierReturn } from '../backend/inventory/purchase-order-plan.mjs';
import { planOrderDisposition } from '../backend/inventory/order-disposition.mjs';
import './ci/desktop-table-enter-smoke.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { button, compactButton, STORAGE_ICON, ADD_ICON } from '../ui/buttons/index.js';
import { miniCard } from '../ui/cards/mini-card.js';
import { dataTable, initTableTotalsAlignment, createTableGroupDisclosure, syncTableGroupVisibility, nestedTableRows, applyNestedTableHierarchy } from '../ui/page/page.js';

const target=process.argv[2];
if(!target) throw Error('Preview URL required');
const local=process.argv.includes('--local');
const previewDockerOrigin = 'http://professional-volokovykh.msk1.amvera.tech:3000';
// The Docker-only fixture maps this exact HTTP origin to loopback. Mirror
// the deployed HTTPS context so real client UUID generation is exercised.
if(local&&new URL(target).origin!==previewDockerOrigin)throw Error('Local preview must use the loopback fixture host');
const browser=await chromium.launch({headless:true,args:local?[
  '--host-resolver-rules=MAP professional-volokovykh.msk1.amvera.tech 127.0.0.1',
  '--no-proxy-server',
  '--unsafely-treat-insecure-origin-as-secure='+previewDockerOrigin,
]:[]});
try {

  // Scoped archive choice: the real selector handler, no tenant data or network requests.
  const archivedPicker=await browser.newPage({viewport:{width:390,height:844}});
  await archivedPicker.setContent('<div id="archive-choice-fixture"></div>');
  const pickerModule=readFileSync('ui/selectors/index.js','utf8').replace(/^import .*;\r?\n/gm,'');
  await archivedPicker.addScriptTag({type:'module',content:"  const escapeHtml = value => String(value).replaceAll('&','&amp;').replaceAll('\"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');\n  const modal = content => content;\n  function mountModal(_anchor,content) {\n    const layer=document.createElement('div');\n    layer.setAttribute('data-modal','');\n    layer.innerHTML=content;\n    layer.v2Close=()=>layer.remove();\n    document.body.append(layer);\n    return layer;\n  }"+'\n'+pickerModule+'\n'+`
    document.querySelector('#archive-choice-fixture').innerHTML=select({
      name:'fakeArchive',searchable:true,data:'data-ui-select-explicit-choice',
      options:[{value:'',label:'Выбрать'},
        {value:'alice-one',label:'Татьяна',meta:'15.10.26 15:00 · Бьюти · Окраска'},
        {value:'alice-two',label:'Татьяна',meta:'15.10.26 15:00 · Дом · Стрижка'}],
    });
  `});
  await archivedPicker.locator('[data-ui-select-trigger]').click();
  const archiveSearch=archivedPicker.locator('[data-ui-selector-search]');
  await archiveSearch.fill('Татьяна');
  await archiveSearch.press('Enter');
  assert.equal(await archivedPicker.locator('[name="fakeArchive"]').inputValue(),'','Identical names cannot be chosen through search Enter');
  const explicitArchive=archivedPicker.locator('[data-ui-select-option][data-value="alice-two"]');
  assert.match(await explicitArchive.innerText(),/Дом · Стрижка/);
  await explicitArchive.click();
  assert.equal(await archivedPicker.locator('[name="fakeArchive"]').inputValue(),'alice-two');
  await archivedPicker.close();
  console.log('PASS: identical archived names show visit context and require an explicit choice');
  // Independent Shared geometry regression, before any domain-specific smoke
  // can fail. Exercise actual button/miniCard renderers with real CSS.
  const geometryPage=await browser.newPage({viewport:{width:1280,height:900}});
  const styles=['css/style.css','ui/buttons/buttons.css','ui/selection/check-list.css','ui/cards/mini-card.css','ui/page/page.css','ui/v2/v2.css','ui/inputs/keyboard.css'].map(p=>readFileSync(p,'utf8')).join('\n');
  const xStyles=styles+'\n'+readFileSync('ui/modals/modal.css','utf8');
  const storage=button(STORAGE_ICON,{variant:'secondary',className:'desktop-q-action-slot',data:'data-inventory-position-transfer'});
  const plus=button(ADD_ICON,{className:'desktop-q-action-slot',data:'data-inventory-supplier-add'});
  const plain=button(STORAGE_ICON,{variant:'secondary',className:'desktop-q-action-slot',data:'data-geometry-generic'});
  const textButton=button('Сохранить',{className:'desktop-q-action-slot',data:'data-geometry-text'});
  const mini=miniCard({interactive:true,data:'data-geometry-card',detailsLayout:{heading:'Контрагент с длинным названием',subheading:'Артикул: 12345',selection:{checked:true,data:'data-geometry-check'},leftAction:{label:'⚙',icon:'settings',data:'data-geometry-settings'}}});
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    await geometryPage.setViewportSize(viewport);
    const desktop=viewport.width>=768;
    await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace"><div class="v2-layer-portal is-q"><div class="v2-layer-backdrop" data-v2-q="true"><div class="v2-layer--standard inventory-product-overview-q '+(desktop?'desktop-q-fixed-tools':'')+'" '+(desktop?'':'data-q-compact-header')+'><div data-v2-q-header><div data-v2-q-header-content><div class="desktop-q-toolbar ui-header-actions">'+storage+plus+plain+textButton+'</div></div></div>'+mini+'</div></div></div></div>');
    for(const selector of ['[data-inventory-position-transfer]','[data-inventory-supplier-add]','[data-geometry-generic]']){
      const box=await geometryPage.locator(selector).evaluate(node=>({w:node.getBoundingClientRect().width,h:node.getBoundingClientRect().height}));
      assert.ok(Math.abs(box.w-36)<0.05&&Math.abs(box.h-36)<0.05,'Shared Q icon 36x36 '+selector+' '+viewport.width+': '+JSON.stringify(box));
    }
    const colors=await geometryPage.locator('[data-inventory-position-transfer], [data-inventory-supplier-add]').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).backgroundColor));
    assert.deepEqual(colors,['rgb(255, 255, 255)','rgb(47, 51, 56)'],'Q: white secondary and H-colored primary on light surface');
    const gear=await geometryPage.locator('[data-geometry-settings]').evaluate(node=>({bg:getComputedStyle(node).backgroundColor,border:getComputedStyle(node).borderTopWidth,mid:node.getBoundingClientRect().top+node.getBoundingClientRect().height/2}));
    const check=await geometryPage.locator('[data-geometry-check]').evaluate(node=>node.getBoundingClientRect().top+node.getBoundingClientRect().height/2);
    assert.equal(gear.bg,'rgba(0, 0, 0, 0)');assert.equal(gear.border,'0px');assert.ok(Math.abs(gear.mid-check)<1,'Centered independent mini-card actions');
    const zAdd=button(ADD_ICON,{className:'people-desktop-icon people-desktop-add',data:'data-inventory-add-item'});
    await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace" data-v2-desktop-surface="list"><div class="v2-front"><div class="v2-z inventory-manufacturer-z"><div data-v2-z-header><section data-people-desktop-toolbar><div class="people-desktop-tools"><div class="people-desktop-actions people-desktop-actions--right">'+zAdd+'</div></div></section></div></div></div></div>');
    const zGeometry=await geometryPage.locator('[data-inventory-add-item]').evaluate(node=>({w:node.getBoundingClientRect().width,h:node.getBoundingClientRect().height,bg:getComputedStyle(node).backgroundColor}));
    assert.ok(Math.abs(zGeometry.w-36)<0.05&&Math.abs(zGeometry.h-36)<0.05,'Z icon 36x36');assert.equal(zGeometry.bg,desktop?'rgb(224, 214, 214)':'rgb(47, 51, 56)','Z add: contrast against H desktop / light mobile header');
  }
  // Shared X footer and text-only destructive dropdown item: exercise both
  // widths independently of the Journal/Finance fixture.
  for(const viewport of [{width:1280,height:900},{width:390,height:844},{width:320,height:700}]){
    await geometryPage.setViewportSize(viewport);
    const xButton=button('Вернуть',{variant:'danger',data:'data-x-test-right'});
    const safe=button('Не отменять',{variant:'secondary',data:'data-x-test-safe'});
    const destructive=button('Отменить без удержания',{variant:'danger',data:'data-x-test-left'});
    const menu=button('Возврат оплаты',{variant:'secondary',data:'data-x-test-refund'})+button('Удалить оплату',{variant:'secondary',className:'ui-action-delete-text',data:'data-x-test-delete'});
    await geometryPage.setContent('<style>'+xStyles+'</style><div class="v2-app v2-app--workspace"><div data-v2-x-role="editor"><div class="v2-layer--bottom" style="position:relative;width:'+Math.min(440,viewport.width)+'px;max-height:none;animation:none"><div class="modal-actions">'+destructive+safe+'</div><div class="modal-actions">'+xButton+'</div><div class="people-action-menu">'+menu+'</div></div></div></div>');
    const box=key=>geometryPage.locator('[data-x-test-'+key+']').boundingBox();
    const left=await box('left'),right=await box('safe'),single=await box('right');
    assert.ok(Math.abs(left.y-right.y)<1&&left.x+left.width<=right.x&&left.height===36&&right.height===36,'Shared X pair remains horizontal at '+viewport.width);
    assert.ok(Math.abs(single.x+single.width-right.x-right.width)<1&&single.height===36,'Shared X single action stays at the right');
    const menuStyles=await geometryPage.locator('[data-x-test-refund],[data-x-test-delete]').evaluateAll(nodes=>nodes.map(node=>{const c=getComputedStyle(node);return [c.color,c.backgroundColor,c.borderLeftWidth,c.borderRightWidth]}));
    assert.deepEqual(menuStyles,[['rgb(65, 72, 79)','rgba(0, 0, 0, 0)','0px','0px'],['rgb(235, 76, 66)','rgba(0, 0, 0, 0)','0px','0px']]);
    assert.ok((await box('delete')).y>(await box('refund')).y,'Dropdown remains vertical');
  }
  console.log('PASS: shared X horizontal footer and text-only destructive dropdown action at three widths');
  // Native Movement/Record hierarchy must remain a single table with independent folds.
  const nestedGroups=[{name:'Стрижка',level:'system',rows:[],children:[{name:'Мытьё',level:'group',rows:[{name:'Шампунь',usage:12}]},{name:'Укладка',level:'group',rows:[{name:'Лак',usage:5}]}]},{name:'Окраска',level:'system',rows:[],children:[{name:'Корни',level:'group',rows:[{name:'Краситель',usage:30}]},{name:'Длина',level:'group',rows:[{name:'Краситель',usage:60}]}]}];
  for(const viewport of [{width:1280,height:900},{width:390,height:844},{width:320,height:700}]){
    await geometryPage.setViewportSize(viewport);
    const markup=dataTable({compact:true,columnLayout:true,columns:[{key:'name',label:'Наименование',sortable:false},{key:'usage',label:'Расход',sortable:false,render:row=>'<input style="box-sizing:border-box;height:28px;width:56px" type="number" value="'+row.usage+'">'}],rows:nestedGroups.flatMap(nestedTableRows)});
    await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace"><div id="nested-test">'+markup+'</div></div>');
    await geometryPage.evaluate(({functions,groups})=>{
      const apply=new Function(functions.join('\n')+'\nreturn applyNestedTableHierarchy;')();
      apply(document.querySelector('#nested-test'),groups,{openGroup:()=>true});
    },{functions:[createTableGroupDisclosure,syncTableGroupVisibility,nestedTableRows,applyNestedTableHierarchy].map(fn=>fn.toString()),groups:nestedGroups});
    const h=geometryPage.locator('#nested-test');
    assert.equal(await h.locator('table').count(),1);
    assert.deepEqual(await h.locator('[data-table-group-level] [data-table-group-count]').allTextContents(),['2','1','1','2','1','1']);
    assert.equal(await h.locator('tbody input:visible').count(),4);
    await h.locator('[data-table-group-level="group"] summary').first().click();
    await geometryPage.waitForFunction(()=>document.querySelectorAll('#nested-test tbody tr[hidden]').length===1);
    assert.equal(await h.locator('tbody input:visible').count(),3);
    await h.locator('[data-table-group-level="system"] summary').first().click();
    await geometryPage.waitForFunction(()=>document.querySelectorAll('#nested-test tbody tr[hidden]').length===4);
    assert.equal(await h.locator('tbody input:visible').count(),2);
  }
  console.log('PASS: shared native table with editable cells, two service groups, nested recipes, counts and independent collapse');
  // Table totals are distinct from the title counter and use the Compact add owner.
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    await geometryPage.setViewportSize(viewport);
    const add=compactButton({kind:'add',data:'data-totals-test-add',aria:'Добавить'});
    await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace" style="width:'+Math.min(520,viewport.width-36)+'px"><div class="inventory-classification-q"><div class="inventory-group-table-tools"><output data-service-group-count>128 / 12</output>'+add+'</div></div><div class="ui-table-totals"><output>128 / 12</output><output>24 560 ₽</output></div><div class="inventory-manufacturer-z"><output class="stock-table-selection-count">128 / 12</output></div></div>');
    const totals=geometryPage.locator('.inventory-group-table-tools,.ui-table-totals,.stock-table-selection-count');
    const readTotals=()=>totals.evaluateAll(nodes=>nodes.map(node=>({height:node.getBoundingClientRect().height,border:getComputedStyle(node).borderTopWidth,background:getComputedStyle(node).backgroundColor})));
    const expectedTotals=await readTotals();
    assert.ok(expectedTotals.every(r=>Math.abs(r.height-30)<0.1&&r.border==='0px'&&r.background==='rgba(0, 0, 0, 0)'),'Table totals rows are transparent and 30px '+viewport.width+': '+JSON.stringify(expectedTotals));
    const metrics=await geometryPage.locator('.inventory-group-table-tools output,.ui-table-totals output,.stock-table-selection-count').evaluateAll(nodes=>nodes.map(node=>{const c=getComputedStyle(node);return [c.fontSize,c.fontWeight,c.textAlign,c.whiteSpace]}));
    assert.ok(metrics.every(m=>JSON.stringify(m)===JSON.stringify(['16px','700','center','nowrap'])),'Table count and sum typography '+JSON.stringify(metrics));
    const plus=geometryPage.locator('[data-totals-test-add]');
    const plusStyle=await plus.evaluate(node=>{const r=node.getBoundingClientRect(),c=getComputedStyle(node);return [r.width,r.height,c.borderTopWidth,c.backgroundColor]});
    assert.deepEqual(plusStyle,[28,28,'0px','rgba(0, 0, 0, 0)'],'Borderless table Compact add');
    await plus.evaluate(node=>node.hidden=true);
    assert.deepEqual(await readTotals(),expectedTotals,'Hiding add never changes totals row size');
  }
  console.log('PASS: shared table totals 30px, centered 16px bold, borderless Compact add 28px');

  // Actual count text follows the current column, not the table or count box.
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    await geometryPage.setViewportSize(viewport);
    const columns=[{key:'order',label:'№',narrow:true,render:()=>1},{key:'name',label:'Наименование',render:()=> 'Производитель'}];
    const rendered=dataTable({compact:true,columnLayout:true,columns,rows:[{}]});
    const add=compactButton({kind:'add',data:'data-anchor-test-add',aria:'Добавить'});
    await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace" style="width:'+Math.min(520,viewport.width-36)+'px"><div class="inventory-classification-q"><div class="inventory-group-table-tools"><output data-service-group-count>3</output>'+add+'</div><div data-desktop-group-content data-inventory-criteria-table>'+rendered+'</div></div></div>');
    await geometryPage.evaluate(source=>{window.stopTotals=(0,eval)('('+source+')')();},initTableTotalsAlignment.toString());
    const aligned=async key=>{
      await geometryPage.waitForFunction(column=>{
        const count=document.querySelector('[data-service-group-count]');
        const cell=document.querySelector('thead [data-table-column="'+column+'"]');
        if(!count?.hasAttribute('data-ui-table-count-anchor')||!cell)return false;
        const range=document.createRange();range.selectNodeContents(count);
        const a=range.getBoundingClientRect(),b=cell.getBoundingClientRect();
        return Math.abs(a.left+a.width/2-b.left-b.width/2)<1;
      },key);
    };
    await aligned('order');
    const plusBefore=await geometryPage.locator('[data-anchor-test-add]').boundingBox();
    const edited=dataTable({compact:true,columnLayout:true,columns:[{key:'drag',label:'',narrow:true,render:()=> '⋮⋮'}, {key:'select',label:'',narrow:true,header:()=>'<span style="display:inline-block;width:28px"></span>',render:()=> '□'}, ...columns],rows:[{}]});
    await geometryPage.locator('[data-desktop-group-content]').evaluate((host,html)=>{host.innerHTML=html;},edited);
    await geometryPage.locator('[data-service-group-count]').evaluate(node=>node.textContent='247/5');
    await aligned('select');
    const plusAfter=await geometryPage.locator('[data-anchor-test-add]').boundingBox();
    assert.ok(Math.abs(plusBefore.x-plusAfter.x)<0.1&&Math.abs(plusBefore.width-plusAfter.width)<0.1,'Anchoring the count does not move or resize the plus');
    assert.equal(await geometryPage.locator('.inventory-group-table-tools').evaluate(node=>node.getBoundingClientRect().height),30);
    await geometryPage.evaluate(()=>window.stopTotals?.());
  }
  console.log('PASS: counts centered on actual number/selection cell on desktop and mobile, including a changed column layout');

  await geometryPage.setViewportSize({width:1280,height:900});
  const long='Очень длинное наименование производителя '.repeat(30);
  const table=dataTable({compact:true,columns:[{key:'name',label:'Название',render:()=>'<span>'+long+'</span>'},{key:'amount',label:'Остаток',render:()=>'<div><strong style="display:block">157 г</strong><span style="display:block">3 шт.</span></div>'}],rows:[{},{}]});
  await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace" style="width:340px;--h-list-row:44px">'+table+'</div>');
  for(const size of [340,620]){await geometryPage.locator('.v2-app').evaluate((node,w)=>node.style.width=w+'px',size);assert.ok((await geometryPage.locator('tbody tr').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().height))).every(h=>Math.abs(h-44)<1),'Shared compact rows remain 44px under long content');assert.equal(await geometryPage.locator('tbody td[data-table-column="name"] span').first().evaluate(node=>getComputedStyle(node).whiteSpace),'nowrap');}
  // Inventory directory: the same native table and existing row tokens on both screens.
  const criteriaGeometry=dataTable({compact:true,columnLayout:true,columns:[
    {key:'order',label:'№',narrow:true,render:row=>row.group?'1':''},
    {key:'name',label:'Наименование',render:row=>row.group?'<details class="dds-table-disclosure"><summary class="inventory-editor-summary">'+long+'</summary></details>':'<span class="desktop-group-table-name">'+long+'</span>'},
    {key:'values',label:'Кол-во',render:row=>row.group?'1':''}
  ],rows:[{group:true},{group:false}]});
  for(const viewport of [{width:1280,height:900},{width:390,height:844},{width:320,height:700}]){
    await geometryPage.setViewportSize(viewport);
    await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace" style="width:'+Math.min(520,viewport.width-36)+'px"><div class="inventory-classification-q"><div data-inventory-criteria-table>'+criteriaGeometry+'</div></div></div>');
    const directory=geometryPage.locator('[data-inventory-criteria-table]');
    await directory.locator('tbody tr').first().evaluate(node=>node.dataset.tableGroupLevel='group');
    const result=await directory.evaluate(node=>({
      header:getComputedStyle(node.querySelector('thead')).display,
      heights:[...node.querySelectorAll('thead tr,tbody tr')].map(tr=>tr.getBoundingClientRect().height),
      radius:parseFloat(getComputedStyle(node.querySelector('.ui-data-table')).borderTopLeftRadius),
      nowrap:[...node.querySelectorAll('tbody summary,tbody .desktop-group-table-name')].map(el=>getComputedStyle(el).whiteSpace)
    }));
    assert.equal(result.header,'table-header-group','Groups header visible at '+viewport.width);
    assert.ok(result.heights.every((h,i)=>Math.abs(h-[44,30,44][i])<1),'Fixed header/group/value heights '+viewport.width+': '+JSON.stringify(result));
    assert.deepEqual(result.nowrap,['nowrap','nowrap'],'Long group and value labels remain one line');
    assert.ok(viewport.width>=768?result.radius>0:result.radius===0,'Rounded Desktop and straight mobile table corners');
  }
  console.log('PASS: Inventory Groups header, fixed 44/30/44 rows and viewport corners');
  const alignTable=dataTable({compact:true,columnLayout:true,columns:[
    {key:'name',label:'Наименование'},{key:'quantity',label:'Кол-во',sortable:false},{key:'price',label:'Стоимость'}
  ],rows:[{name:'Тестовая позиция',quantity:5,price:'1 250'}]});
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    await geometryPage.setViewportSize(viewport);
    await geometryPage.setContent('<style>'+styles+'</style><div class="v2-app v2-app--workspace" style="width:'+Math.min(520,viewport.width-36)+'px">'+alignTable+'</div>');
    const alignment=await geometryPage.locator('.ui-data-table').evaluate(node=>({
      heads:[...node.querySelectorAll('thead th')].map(th=>{const style=getComputedStyle(th);return {align:style.textAlign,upper:style.textTransform,height:th.getBoundingClientRect().height,left:style.paddingLeft,right:style.paddingRight,divider:style.boxShadow};}),
      buttons:[...node.querySelectorAll('thead button[data-table-sort]')].map(el=>getComputedStyle(el).textAlign),
      data:[...node.querySelectorAll('tbody td')].map(td=>getComputedStyle(td).textAlign)
    }));
    assert.ok(alignment.heads.every(th=>th.align==='center'&&th.upper==='uppercase'&&Math.abs(th.height-44)<1&&th.left===th.right),'Unified header alignment and 44px geometry '+JSON.stringify(alignment));
    assert.ok(alignment.heads.slice(0,-1).every(th=>th.divider!=='none'),'Header-only column separators');
    assert.deepEqual(alignment.buttons,['center','center']);
    assert.deepEqual(alignment.data,['left','center','right'],'Data alignment remains independent of headers');
  }
  console.log('PASS: Shared table headers uppercase, centered, separated and 44px; data aligned by meaning');

  // The keyboard inset is sufficient for the group table; the ordinary Q
  // bottom padding must not consume a second strip of the visible body.
  await geometryPage.setViewportSize({width:390,height:844});
  await geometryPage.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+styles+'</style><div class="v2-app v2-app--workspace" data-v2-app><div class="v2-layer-portal is-q" style="position:absolute;inset:0;width:390px;height:844px"><div class="v2-layer-backdrop v2-layer-backdrop--contained" data-v2-q="true"><section class="v2-layer v2-layer--standard inventory-classification-q" style="animation:none"><header data-v2-q-header style="height:46px">Группы</header><div data-v2-q-body><div style="height:1300px">Группы и значения</div></div></section></div></div></div>');
  const gapState=()=>geometryPage.evaluate(()=>{
    const q=document.querySelector('.inventory-classification-q'),body=q.querySelector('[data-v2-q-body]'),header=q.querySelector('[data-v2-q-header]');
    const a=q.getBoundingClientRect(),b=body.getBoundingClientRect();
    const inset=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-keyboard-inset'))||0;
    return {q:[a.x,a.y,a.width,a.height],header:header.getBoundingClientRect().top,bodyTop:b.top,bodyBottom:b.bottom,gap:a.bottom-b.bottom-inset,padding:parseFloat(getComputedStyle(q).paddingBottom),paper:getComputedStyle(q).backgroundColor,canvas:getComputedStyle(document.body).backgroundColor};
  });
  const gapBefore=await gapState();
  assert.equal(gapBefore.padding,24,'Normal Q bottom padding remains 24px');
  await geometryPage.evaluate(()=>{document.documentElement.style.setProperty('--ui-keyboard-inset','390px');document.documentElement.classList.add('keyboard-open');});
  const gapOpen=await gapState();
  assert.equal(gapOpen.padding,0,'Remove duplicate bottom padding only with keyboard open');
  assert.ok(Math.abs(gapOpen.gap)<1,'Scrollable Q body reaches actual keyboard inset: '+JSON.stringify(gapOpen));
  assert.deepEqual(gapOpen.q,gapBefore.q,'Q surface remains stationary');
  assert.equal(gapOpen.header,gapBefore.header,'Q header remains stationary');
  assert.equal(gapOpen.bodyTop,gapBefore.bodyTop,'Q body top remains stationary');
  assert.equal(gapOpen.paper,gapBefore.paper,'Q paper color does not change');
  assert.equal(gapOpen.canvas,gapOpen.paper,'Native keyboard canvas keeps Q paper color');
  await geometryPage.evaluate(()=>{document.documentElement.style.removeProperty('--ui-keyboard-inset');document.documentElement.classList.remove('keyboard-open');});
  assert.deepEqual(await gapState(),gapBefore,'Closing keyboard restores the normal Q geometry and colors');
  console.log('PASS: Groups Q keyboard uses its full visible body, no extra bottom strip, stationary paper and warm native canvas');

  await geometryPage.close();
  const transferSource=readFileSync('core/inventory/movement-transfer.js','utf8');
  const declaration=transferSource.slice(transferSource.indexOf('export function positionTransferLocations'),transferSource.indexOf('// A single position has its own compact X'));
  const locationHelpers=new Function('const displayUnit=v=>v; const stockAt=(item,id)=>Number(item.locationBalances.find(row=>row.locationId===id)?.balance||0); const quantityLabel=v=>String(v);'+declaration.replace('export function','function')+';return positionTransferLocations;')();
  const allocation=locationHelpers({unit:'г',balance:150,locationBalances:[{locationId:'primary',balance:50},{locationId:'beauty',balance:100}]},[{locationId:'primary',isPrimary:true},{locationId:'beauty',name:'Beautyтория'},{locationId:'other',name:'Другой склад'}]);
  assert.deepEqual(allocation.map(row=>[row.label,row.primary]),[['Не распределено — 50 г',true],['Beautyтория — 100 г',false],['Другой склад — 0 г',false]]);
  console.log('PASS: location allocation uses per-location amounts, not aggregate stock');
  console.log('PASS: shared Q icon square 36x36 desktop/mobile; stock colors; centered outline mini-card gear');
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1280,height:900}});
  // The local Docker host is intentionally HTTP. Expose only the UUID
  // primitive that production HTTPS already provides, using browser entropy.
  const installLocalUuid = async fixturePage => {
    if (!local || new URL(target).origin !== previewDockerOrigin) return;
    await fixturePage.addInitScript(origin=>{
      if (location.origin !== origin || typeof crypto.randomUUID === 'function') return;
      Object.defineProperty(crypto,'randomUUID',{configurable:true,value() {
        const bytes=crypto.getRandomValues(new Uint8Array(16));
        bytes[6]=(bytes[6]&15)|64;
        bytes[8]=(bytes[8]&63)|128;
        const h=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
        return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
      }});
    },previewDockerOrigin);
  };
  await installLocalUuid(page);
  const errors=[];
  const isApi=url=>new URL(url).pathname.startsWith('/api/')||new URL(url).hostname==='api.va-tools.ru';
  page.on('requestfailed',r=>{if(!isApi(r.url()))errors.push(r.url()+' '+r.failure()?.errorText);});
  page.on('response',r=>{
    if(r.status()===429)console.log('Preview throttled:',new URL(r.url()).pathname);
    if(r.status()>=400&&!isApi(r.url()))errors.push(r.status()+' '+r.url());
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',message=>{if(message.type()==='error')console.log('BROWSER ERROR:',message.text());});
  // Hold the operational response to exercise the initial Desktop render.
  let releaseOperational;
  const operationalReady = new Promise(resolve => { releaseOperational = resolve; });
  // All account calls are synthetic. Never send a real token or mutate Core.
  const smokeWallets=Array.from({length:6},(_,i)=>({id:'smoke-wallet-'+i,name:'Тестовый кошелёк '+(i+1),photo:''}));
  // Dedicated inventory fixture. No real account data or Core writes.
  let groupPickerFixture=false;
  const smokeStock={items:[
    {itemId:'smoke-stock-a',name:'Тестовый краситель',manufacturer:'Тест',code:'CHI-BL-2026-454RUS',unit:'г',balance:120,position:1,supplier:'Тестовый контрагент',minStock:1,targetStock:3,canConsume:true,receiptUnit:'шт.',consumeUnit:'г',containerCount:2,packageQuantity:60,grossWeight:70,tareWeight:10,conversionRules:[{unit:'шт.',stockPerUnit:60}],consumeQuantity:1,primaryOfferId:'smoke-cost-offer',basePriceSource:'primary-offer',basePrice:960,baseUnitPrice:null,consumeUnitPrice:null,supplierOffers:[{offerId:'smoke-cost-offer',supplier:'Тестовый контрагент',counterpartyId:'smoke-company',catalogItemId:'smoke-cost-catalog',supplierSku:'SMOKE-COST',effectivePrice:960,unitsPerOffer:null}],locationBalances:[{locationId:'smoke-storage',balance:120,containerCount:2}]},
    {itemId:'smoke-stock-b',name:'Тестовый оксидант',manufacturer:'Тест',unit:'мл',balance:200,position:2,supplier:'Второй контрагент',minStock:2,targetStock:4,canConsume:false,consumeUnit:'мл',locationBalances:[{locationId:'smoke-storage',balance:200}]}
  ],movements:[{movementId:'smoke-record-movement',kind:'CONSUMPTION',sourceType:'record-consumption',sourceId:'smoke-recipe-record',recordId:'smoke-recipe-record',personKey:'smoke-movement-person',personUei:'T003',procedureKey:'smoke-movement-procedure',occurredAt:'2026-01-02T10:00:00Z',lines:[{itemId:'smoke-stock-a',name:'Тестовый краситель',unit:'г',direction:'OUT',quantity:30}],note:'Расход по записи'},{movementId:'smoke-haircut-movement',kind:'CONSUMPTION',sourceType:'record-consumption',sourceId:'smoke-recipe-record',recordId:'smoke-recipe-record',personKey:'smoke-movement-person',personUei:'T003',procedureKey:'smoke-haircut',occurredAt:'2026-01-02T10:00:00Z',lines:[{itemId:'smoke-stock-b',name:'Тестовый оксидант',unit:'мл',direction:'OUT',quantity:5}],note:'Расход по записи'},{movementId:'smoke-order-receipt',kind:'RECEIPT',sourceType:'inventory-purchase-order',sourceId:'12345678-9abc-4def-8123-123456789abc',occurredAt:'2026-01-01T10:00:00Z',lines:[{itemId:'smoke-stock-a',direction:'IN',quantity:60}],note:'Приход по заказу'}],lots:[],orders:[{orderId:'12345678-9abc-4def-8123-123456789abc',supplier:'Тестовый контрагент',status:'received',createdAt:'2026-01-01T10:00:00Z',receiptMovementId:'smoke-order-receipt',lines:[]}],storageLocations:[{locationId:'primary',name:'Не распределено',isPrimary:true},{locationId:'smoke-storage',name:'Тестовый склад',isPrimary:false}],classificationGroups:[]};
  const legacyTransferNote='Восстановление исходного склада «Тестовый склад» из карточек товаров';
  const transferFixture=(movementId,itemId,quantity,unit,note,seconds)=>({
    movementId,kind:'TRANSFER',sourceType:'inventory-storage-transfer',sourceId:movementId,
    occurredAt:'2026-01-03T10:00:'+seconds+'Z',note,
    lines:['OUT','IN'].map(direction=>({itemId,quantity,unit,direction,storageLocationId:direction==='OUT'?'primary':'smoke-storage'})),
  });
  // This visit originally consumed 35 g. The ledger returned 9 g and
  // later consumed 4 g more, leaving the same posted 30 g recipe.
  const expenseOriginal=smokeStock.movements.find(m=>m.movementId==='smoke-record-movement');
  expenseOriginal.lines[0].quantity=35;
  smokeStock.movements.push(
    {...expenseOriginal,movementId:'smoke-record-correction',kind:'CORRECTION',note:'Корректировка расхода по записи',
      lines:[{...expenseOriginal.lines[0],unit:'Гр',direction:'IN',quantity:9}]},
    {...expenseOriginal,movementId:'smoke-record-additional',
      lines:[{...expenseOriginal.lines[0],quantity:4}]},
  );
  smokeStock.movements.push(transferFixture('smoke-restore-a','smoke-stock-a',30,'г',legacyTransferNote,'03'),
    transferFixture('smoke-restore-b','smoke-stock-b',40,'мл',legacyTransferNote,'12'),
    transferFixture('smoke-manual-transfer','smoke-stock-a',10,'г','Перемещение: Не распределено → Тестовый склад · Проверено','20'));
  smokeStock.movements.push(
    {movementId:'smoke-audit-mixed',kind:'ADJUSTMENT',sourceType:'inventory-count',occurredAt:'2026-01-04T10:00:00Z',lines:[
      {itemId:'smoke-stock-a',unit:'г',direction:'IN',quantity:5,expectedQuantity:20,actualQuantity:25,expectedContainerCount:1,actualContainerCount:2,containerDelta:1},
      {itemId:'smoke-stock-b',unit:'мл',direction:'OUT',quantity:3,expectedQuantity:20,actualQuantity:17},
      {itemId:'smoke-stock-a',unit:'г',direction:'IN',quantity:0,expectedQuantity:10,actualQuantity:10},
    ]},
    {movementId:'smoke-audit-plus',kind:'ADJUSTMENT',sourceType:'inventory-count',occurredAt:'2026-01-04T10:00:00Z',lines:[
      {itemId:'smoke-stock-a',unit:'г',direction:'IN',quantity:0,expectedQuantity:20,actualQuantity:20,expectedContainerCount:2,actualContainerCount:3,containerDelta:1},
    ]});
  smokeStock.movements.push({movementId:'smoke-audit-estimate',kind:'ADJUSTMENT',sourceType:'inventory-count',occurredAt:'2026-01-04T10:01:00Z',lines:[
      {itemId:'smoke-stock-a',unit:'г',direction:'IN',quantity:1,expectedQuantity:59,actualQuantity:60,actualContainerCount:1}
    ]});
  smokeStock.orders.push(...Array.from({length:7},(_,i)=>({orderId:'smoke-band-order-'+i,supplier:'Тестовый контрагент',status:'formed',createdAt:'2026-01-'+String(i+10).padStart(2,'0')+'T10:00:00Z',total:100+i,lines:[]})),
    {orderId:'smoke-other-order',supplier:'Второй контрагент',status:'formed',createdAt:'2026-01-20T10:00:00Z',total:900,lines:[]});
  smokeStock.orders.push({orderId:'smoke-legacy-order',supplier:'',status:'formed',createdAt:'2026-01-21T10:00:00Z',total:200,lines:[{itemId:'smoke-stock-a',name:'Тестовый краситель',manufacturer:'Тест',unit:'г',packageSize:60,packages:2,packPrice:100,offerId:''}]});
  const companyCatalogRows=[{id:'smoke-catalog-a',name:'Крем',brand:'Марка А',category:'Красители',unit:'шт.',listPrice:100},
    {id:'smoke-catalog-b',name:'Гель',brand:'Марка А',category:'Уход',productType:'Гель для ухода',unit:'',listPrice:200},
    {id:'smoke-catalog-c',name:'Крем другой марки',brand:'Марка Б',category:'Красители',unit:'шт.',listPrice:300}];
  const journalWorkplaceFixture=[{key:'smoke-day-a',name:'Тестовое пространство A',from:'09:00',to:'12:00',timeZone:'Europe/Moscow',color:'#AB80DE'},{key:'smoke-day-b',name:'Тестовое пространство B',from:'10:00',to:'13:00',timeZone:'Europe/Moscow',color:'#6CA57C'}];
  let journalWorkplaces=[],journalDays=[],journalTestProcedures=[],journalTestRecords=[],journalTestEvents=[],journalDepositFailure=false,enableJournalList=false;
  let standaloneReportFixture=null;
  let journalProgramAssignment=null;
  let desktopJournalReadFailure=false;
  let depositDeleteFixture=null;
  let journalCreditTransfer=null;
  let journalAccountBalance=0, journalAccountLimit=100, journalAccountDebt=0;
  const journalAccountWrites=[];
  let holdJournalAccount=null;
  let journalMorePrograms=false;
  let journalTestEventDeleted=false;
  let journalTestPeople=[{key:'smoke-deposit-form-person',name:'Клиент оформления',uei:'DP01',phones:[]}];
  let depositEditorFixture=true;
  let previewDepositPrograms=Array.from({length:4},(_,i)=>({id:'smoke-program-'+i,name:'Тестовый депозит '+(i+1),amount:10000,amountMode:'fixed',status:'active',termMode:'indefinite'}));
  const previewIssuedDeposits=[{depositId:'smoke-issued-1',programId:'smoke-program-0',programName:'Тестовый депозит 1',person:{key:'smoke-person',name:'Тестовый клиент',uei:'T001'},status:'active',balance:10000,fundedAmount:10000,canRefund:true,refundableAmount:10000,principalBalance:10000,cardSequence:1,fundedAt:'2026-01-01T10:00:00Z',terms:{amount:10000,amountMode:'fixed',termMode:'indefinite'},history:[{operationId:'smoke-funding',kind:'deposit-funding',direction:'in',amount:10000,occurredAt:'2026-01-01T10:00:00Z',recordedAt:'2026-01-02T10:00:00Z',origin:'application',walletId:'smoke-wallet-0',walletName:'Наличные',recordId:'smoke-record'}]},{depositId:'smoke-issued-debt',programId:'smoke-program-0',programName:'Тестовый депозит 1',person:{key:'smoke-debt-person',name:'Долг'},status:'active',balance:20000,fundedAmount:20000,cardSequence:2,fundedAt:'2025-01-01T10:00:00Z',terms:{amount:50000,amountMode:'fixed',termMode:'dated',termStartDate:'2025-01-01',termEndDate:'2099-12-31'},history:[]},{depositId:'smoke-issued-future',programId:'smoke-program-0',programName:'Тестовый депозит 1',person:{key:'smoke-future-person',name:'Будущая карта'},status:'active',balance:20000,fundedAmount:20000,cardSequence:3,fundedAt:'2025-01-01T10:00:00Z',terms:{amount:50000,amountMode:'fixed',termMode:'dated',termStartDate:'2099-01-01',termEndDate:'2099-12-31'},history:[]}];
  let previewFundingWrite=null;
  let registrySource=null,registryOverride=null;
  const journalRegistry=()=>{
    if(registrySource!==journalTestPeople){registrySource=journalTestPeople;registryOverride=null;}
    return registryOverride??{
      relations:Object.fromEntries(journalTestPeople.filter(p=>p.uei).map(p=>['person:'+p.key,p.uei])),
      entities:Object.fromEntries(journalTestPeople.filter(p=>p.uei).map(p=>[p.uei,{uei:p.uei,owner:{type:'person',id:p.key},members:['person:'+p.key],history:[],reserved:true}])),
      revoked:[]
    };
  };
  const stockCorrectionRevision='a'.repeat(64),nextStockCorrectionRevision='b'.repeat(64);
  let correctionFixture=null,correctionWrite=null;
  let journalTestNotes=[];
  let desktopSalePosting=null;
  let quickSaleUiFixture=false, journalClosedPriceFixture=false, journalPaidSaleFixture=false, journalSaleOutOfStock=false, journalRecordReadsForSale=0;
  let desktopCounterFixture=false;
  let mobileSettingsFixture=false,workplaceModeFixture=false;
  let mobileSettingsTags=[{id:'smoke-tag-delete',name:'Пробный ярлык',color:'#F6D32D'},{id:'smoke-tag-keep',name:'Оставить ярлык',color:'#BBAAFF'}];
  const mobileSettingsTagWrites=[];
  let profileCommercialMode='admin';
  const journalConfirmationEvents=[];
  const priceRecordEvents=()=>[
    ...journalConfirmationEvents,
    ...(desktopCounterFixture?[{id:'desktop-confirmation-event',recordId:'desktop-journal-list-3',type:'confirmed',at:'2026-01-05T11:00:00Z'}]:[]),
    ...(journalClosedPriceFixture?[{id:'smoke-closing-event',recordId:'smoke-price-record',type:'completed',createdAt:'2026-01-05T10:00:00Z'}]:[]),
    ...(desktopCounterFixture?[{id:'desktop-closing-event',recordId:'desktop-journal-a',type:'completed',createdAt:'2026-01-05T11:00:00Z'}]:[]),
  ];
  const journalProcedureCorrectionWrites=[];
  let journalPriceFixture=false, journalPriceSettlement=null, journalPrepaymentFixture=false, prepaymentWrites=0, journalPaidFixture=0, journalSplitAdvance=false, twoReceiptAt='', receiptCorrectionWrites=[];
  let consumptionGroupReads=0,consumptionGroupWrite=null,consumptionGroupWrites=0;
  let smokeConsumptionGroups=[
          {groupId:'ci-pool-a',name:'Оксиды',unit:'г',itemIds:['smoke-stock-a','retired-no-longer-in-stock','smoke-stock-b'],physicalBalance:150,averageUnitCost:2.4},
          {groupId:'ci-pool-b',name:'Лаки',unit:'шт.',itemIds:[],physicalBalance:null,averageUnitCost:null},
        ];
  let movementWrite=null,orderAssociationWrite=null,smokeCriteria=[{id:'manufacturer',legacyField:'manufacturer',name:'Производитель',position:0,color:null,values:[]},{id:'category',legacyField:'category',name:'Группа',position:1,color:null,values:[]},{id:'productType',legacyField:'productType',name:'Значение',position:2,color:null,values:[]}],counterpartyCreated=null,bulkStockWrites=[];
  const massWrites=[], stockUnitWrites=[];
  const hiddenFixture={id:'smoke-hidden-catalog',name:'Скрытый краситель',brand:'Марка А',category:'Красители',unit:'г',listPrice:100,supplierAvailable:false};
  const untouchedHidden={id:'smoke-hidden-other',name:'Скрытый контроль',brand:'Марка А',category:'Красители',unit:'г',listPrice:200};
  let hiddenFlag=true,hiddenOrder=null,combinedFixture=false;
  const combinedWrites=[],editedOrderWrites=[],orderNoteWrites=[],orderPaymentWrites=[];
  const orderReceiptWrites=[];
  let rejectNextOrderReceipt=false;
  const receivedCancellationWrites=[];
  const orderReturnWrites=[];
  const hiddenWrites=[];
  let repairWrites=0,repairReads=0;
  let timelineFixture=false,uploadedBackdatedFixture=false,costReads=0,quoteReads=0;const datedQuotes=[];
  const sourceLists=()=>[
    {id:'smoke-price-2012',filename:'2012.xlsx',effectiveFrom:'2012-01-01',revision:1,parserStatus:'READY'},
    {id:'smoke-price-2025',filename:'2025.xlsx',effectiveFrom:'2025-11-01',revision:2,parserStatus:'READY'},
    ...(uploadedBackdatedFixture?[{id:'smoke-price-backdated',filename:'backdated.xlsx',effectiveFrom:'2025-12-01',revision:4,parserStatus:'READY'}]:[]),
    ...(timelineFixture?[{id:'smoke-price-later',filename:'2026.xlsx',effectiveFrom:'2026-02-01',revision:3,parserStatus:'READY'}]:[]),
  ];
  const criteriaWrites=[];
  const catalogWrites=[],supplierCodeWrites=[];
  const previewRecords=()=>[{id:'smoke-recipe-record',date:'2026-01-02',from:'10:00',to:'11:00',person:{key:'smoke-movement-person',uei:'T003',name:'Тестовый клиент'},procedures:[{id:'smoke-movement-procedure',name:'Тестовая процедура'},{id:'smoke-haircut',name:'Стрижка'}],consumablesPosted:true,consumableTemplates:[{procedureId:'smoke-movement-procedure',groups:[{name:'Корни',items:[{itemId:'smoke-stock-a',quantity:10,unit:'г'}]},{name:'Своя формула',items:[{itemId:'smoke-stock-a',quantity:20,unit:'г'}]}]}]},...journalTestRecords];
  let packingFixture=false,packingPlans=[],packingWriteViolations=[];
  let recipeWarehouseUnavailable=false,recipeCatalogReads=0,recipeCatalogFailures=0;
  const previewAssets=new Map();
  const routeFixture=async r=>{
    const url=new URL(r.request().url());
    if(isApi(url.href)) {
      if(url.pathname.endsWith('/inventory/consumables-catalog')&&r.request().method()==='GET'){
        if(!url.searchParams.has('pricing')){
          recipeCatalogReads++;
          if(recipeCatalogFailures>0){recipeCatalogFailures--;return r.fulfill({status:500,json:{message:'Catalogue temporarily unavailable'}});}
        }
        return r.fulfill({status:200,json:{items:smokeStock.items}});
      }
      if(recipeWarehouseUnavailable&&url.pathname.endsWith('/inventory')&&r.request().method()==='GET')return r.fulfill({status:500,json:{message:'Internal server error'}});
      if(packingFixture&&['POST','PUT','PATCH','DELETE'].includes(r.request().method())&&/\/(?:business-state\/records|inventory\/(?:movements|items))\b/.test(url.pathname)){packingWriteViolations.push(url.pathname);return r.fulfill({status:400,json:{message:'Packing must not write actual facts'}})}
      if(packingFixture&&/\/inventory\/packing-plans(?:\/[^/]+)?$/.test(url.pathname)){
        const method=r.request().method(),id=url.pathname.split('/').at(-1);
        if(method==='PUT'){const plan={...packingPlans.find(p=>p.id===id),...r.request().postDataJSON(),updatedAt:'2026-12-27T00:01:00Z'};packingPlans=packingPlans.map(p=>p.id===id?plan:p);return r.fulfill({status:200,json:{plan}})}
        if(method==='DELETE'){packingPlans=packingPlans.filter(p=>p.id!==id);return r.fulfill({status:200,json:{id,deleted:true}})}
        if(r.request().method()==='POST'){const plan={...r.request().postDataJSON(),updatedAt:'2026-12-27T00:00:00Z',createdAt:'2026-12-27T00:00:00Z'};packingPlans.push(plan);return r.fulfill({status:200,json:{plan}})}
        return r.fulfill({status:200,json:{plans:packingPlans}});
      }
      if(mobileSettingsFixture&&url.pathname.endsWith('/auxiliary-state/tags')&&r.request().method()==='PUT'){
        mobileSettingsTags=r.request().postDataJSON().value;
        mobileSettingsTagWrites.push(mobileSettingsTags);
        return r.fulfill({status:200,json:{value:mobileSettingsTags}});
      }
      if(url.pathname.endsWith('/inventory/items/bulk-update')&&r.request().method()==='POST'){
        const {updates}=r.request().postDataJSON();bulkStockWrites.push(updates);
        for(const row of updates){const item=smokeStock.items.find(item=>item.itemId===row.itemId);assert.ok(item);Object.assign(item,row.patch);}
        return r.fulfill({status:200,json:{updatedItemIds:updates.map(row=>row.itemId)}});
      }
      const massItemId=url.pathname.match(/\/inventory\/items\/(smoke-stock-a|smoke-stock-mass)$/)?.[1];
      if(massItemId&&r.request().method()==='PUT'&&'grossWeight' in r.request().postDataJSON()){
        const patch=r.request().postDataJSON();
        massWrites.push({itemId:massItemId,patch});
        Object.assign(smokeStock.items.find(item=>item.itemId===massItemId),patch);
        // Simulate the connection dropping after the server saved the first item.
        if(massWrites.length===1)return r.abort('failed');
        return r.fulfill({status:200,json:smokeStock});
      }
      if(massItemId&&r.request().method()==='PUT'&&'consumeUnit' in r.request().postDataJSON()){
        const patch=r.request().postDataJSON();
        stockUnitWrites.push({itemId:massItemId,patch});
        Object.assign(smokeStock.items.find(item=>item.itemId===massItemId),patch);
        return r.fulfill({status:200,json:smokeStock});
      }
      const datedCatalog=url.pathname.match(/\/inventory\/counterparties\/smoke-company\/pricelists\/([^/]+)$/);
      if(datedCatalog){
        const id=datedCatalog[1];
        const list=sourceLists().find(value=>value.id===id);
        if(!list)return r.fulfill({status:404,contentType:'application/json',body:'{}'});
        quoteReads++;datedQuotes.push({id,date:list.effectiveFrom});
        const price=id==='smoke-price-2012'?500:id==='smoke-price-backdated'?850:id==='smoke-price-later'?1700:timelineFixture?1389.75:960;
        const row={id:id==='smoke-price-2025'&&!timelineFixture||id==='smoke-price-later'?'smoke-cost-catalog':'smoke-cost-'+id,supplierSku:'SMOKE-COST',unit:'шт.',listPrice:price,effectivePrice:price};
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({priceList:list,items:[row],count:1,pageSize:500})});
      }
      if(/\/inventory\/records\/[^/]+\/consumption-costs$/.test(url.pathname)){
        costReads++;
        const rows=timelineFixture?[
          {procedureId:'smoke-journal-service',itemId:'smoke-stock-a',unit:'г',quantity:32,unitCost:16.35,amount:523.2},
          {procedureId:'smoke-journal-service',itemId:'smoke-stock-b',unit:'мл',quantity:10,unitCost:null,amount:null}
        ]:[];
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({rows})});
      }
      if(url.pathname.endsWith('/inventory/cost-repair/preview')||url.pathname.endsWith('/inventory/cost-repair/apply')){
        if(url.pathname.endsWith('/preview'))repairReads++;else repairWrites++;
        return r.fulfill({status:410,contentType:'application/json',body:'{}'});
      }
      if(/\/events\/[^/]+$/.test(url.pathname)&&r.request().method()==='PUT'){
        const {event}=r.request().postDataJSON();
        journalTestEvents=[...journalTestEvents.filter(row=>row.id!==event.id),event];
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(event)});
      }
      if(/\/events\/[^/]+$/.test(url.pathname)&&r.request().method()==='DELETE'){
        const id=decodeURIComponent(url.pathname.split('/').at(-1));
        journalTestEvents=journalTestEvents.filter(row=>row.id!==id);
        journalTestEventDeleted=true;
        return r.fulfill({status:200,contentType:'application/json',body:'{}'});
      }
      if(/\/notes\/[^/]+$/.test(url.pathname)&&r.request().method()==='PUT'){
        const {note}=r.request().postDataJSON();
        journalTestNotes=[...journalTestNotes.filter(row=>row.id!==note.id),note];
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(note)});
      }
      if(url.pathname.endsWith('/events')&&r.request().method()==='GET'){
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(journalTestEvents)});
      }
      if(url.pathname.endsWith('/business-state/operational/days')&&r.request().method()==='PUT'){journalDays=r.request().postDataJSON().value;return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({value:journalDays})});}
      if(url.pathname.endsWith('/business-state/operational/procedures')&&r.request().method()==='PUT'){const value=r.request().postDataJSON().value;journalTestProcedures=value.filter(item=>item.id!=='smoke-movement-procedure');return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({value})});}
      if(depositDeleteFixture){
        const f=depositDeleteFixture,method=r.request().method(),path=url.pathname;
        const reply=(body,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
        const finance=()=>({articles:[],articleCatalog:[{articleId:'mechanism-services',values:[{valueId:'services-prepayment',routes:['SERVICE_PREPAYMENT']}]}],settlements:f.settlements,operations:f.operations,ledger:f.ledger});
        const deposit=()=>({depositId:'delete-chain-deposit',programId:'delete-chain-program',programName:'Депозит для проверки',person:{key:'smoke-picker-a',name:'Анна'},status:'active',balance:f.balance,fundedAmount:3000,fundedAt:'2026-01-01T10:00:00Z',terms:{termMode:'indefinite',amount:3000,amountMode:'fixed',benefitType:'none'},history:[{operationId:'delete-chain-funding',kind:'deposit-funding',direction:'in',amount:3000,occurredAt:'2026-01-01T10:00:00Z',walletName:'Касса'},...f.operations.filter(op=>op.source?.id===f.id).map(op=>({operationId:op.operationId,kind:'payment',direction:'out',amount:op.data.serviceAmount,recordId:f.id,occurredAt:op.occurredAt}))]});
        if(method==='GET'&&(path.endsWith('/business-state/journal')||path.endsWith('/business-state')))return reply({records:f.records,recordEvents:f.events,events:[],notes:f.notes,people:journalTestPeople,uei:journalRegistry()});
        if(method==='GET'&&path.endsWith('/business-state/records')){if(f.deleteWrites&&f.holdRecordsRead){f.heldReads=(f.heldReads||0)+1;await f.holdRecordsRead;}return reply({records:f.records,recordEvents:f.events});}
        if(method==='GET'&&path.endsWith('/history'))return reply(f.history);
        if(method==='GET'&&path.endsWith('/notes'))return reply(f.notes);
        if(method==='GET'&&/^(?:\/api)?\/finance$/.test(path))return reply(finance());
        if(method==='GET'&&path.endsWith('/loyalty/deposits/person/smoke-picker-a'))return reply([deposit()]);
        if(method==='GET'&&path.endsWith('/loyalty/deposits'))return reply([deposit()]);
        if(method==='GET'&&path.endsWith('/loyalty/personal-accounts/person/smoke-picker-a'))return reply({personKey:'smoke-picker-a',balance:0,debtTotal:0,movements:[],debts:[]});
        if(method==='PUT'&&/\/business-state\/records\/[^/]+$/.test(path)){
          const id=decodeURIComponent(path.split('/').at(-1)),{record}=r.request().postDataJSON();assert.equal(record.id,id);
          assert.equal(record.person.key,'smoke-picker-a');assert.equal(record.procedures[0].id,'delete-haircut');
          f.id=id;f.records=[...f.records.filter(row=>row.id!==id),record];f.recordWrites++;
          f.history.push({entityType:'record',entityId:id,recordId:id,status:'created',eventType:'create',recordedAt:record.createdAt,data:{after:record}});
          return reply(record);
        }
        if(method==='PUT'&&/\/business-state\/record-events\/[^/]+$/.test(path)){
          const {event}=r.request().postDataJSON();assert.equal(event.recordId,f.id);f.events=[...f.events.filter(row=>row.id!==event.id),event];return reply(event);
        }
        if(method==='PUT'&&/\/finance\/settlements\/record\/[^/]+$/.test(path)){
          const id=decodeURIComponent(path.split('/').at(-1));assert.equal(id,f.id);
          const {settlement}=r.request().postDataJSON();f.settlements=[...f.settlements.filter(row=>row.source.id!==id),{source:{type:'record',id},settlement}];return reply(finance());
        }
        if(method==='POST'&&path.endsWith('/finance/operations/payment')){
          const body=r.request().postDataJSON();
          assert.deepEqual(body.source,{type:'record',id:f.id});assert.equal(body.person.key,'smoke-picker-a');assert.equal(body.settlement.planTotal,1000);assert.equal(body.serviceAmount,1000);assert.equal(body.tips,0);assert.equal(body.paymentTiming,'settlement');assert.deepEqual(body.allocations,[]);assert.equal(body.personalAccountAmount,0);assert.deepEqual(body.depositAllocations.map(({depositId,amount})=>({depositId,amount})),[{depositId:'delete-chain-deposit',amount:1000}]);
          assert.equal(f.balance,3000);assert.equal(f.paymentWrites,0);f.paymentWrites++;f.balance=2000;
          const operation={operationId:'delete-chain-payment',kind:'payment',status:'completed',source:body.source,occurredAt:body.occurredAt,data:{...body,total:1000,depositAllocations:body.depositAllocations.map(row=>({...row,principalAmount:row.amount,benefitAmount:0}))}};
          const settlement={source:body.source,settlement:body.settlement};f.operations.push(operation);f.settlements=[...f.settlements.filter(row=>row.source.id!==f.id),settlement];
          f.events.push({id:'delete-chain-completed',recordId:f.id,type:'completed',at:body.occurredAt});
          return reply({payment:{state:'paid',due:0},financePatch:{operation,settlement}});
        }
        if(method==='DELETE'&&/\/business-state\/records\/[^/]+$/.test(path)){
          const id=decodeURIComponent(path.split('/').at(-1));assert.equal(id,f.id);
          const record=f.records.find(row=>row.id===id);assert.ok(record);assert.equal(f.balance,2000);assert.equal(f.paymentWrites,1);
          f.deleteAttempts++;
          if(f.deleteAttempts===1)return reply({message:'Тестовый отказ: запись не удалена.'},409);
          assert.equal(f.deleteAttempts,2);const deletedEvents=f.events.filter(row=>row.recordId===id).length;
          const deletedFinanceOperations=f.operations.filter(row=>row.source?.type==='record'&&row.source.id===id).length;
          const deletedSettlements=f.settlements.filter(row=>row.source?.type==='record'&&row.source.id===id).length;
          f.records=f.records.filter(row=>row.id!==id);f.events=f.events.filter(row=>row.recordId!==id);
          f.operations=f.operations.filter(row=>row.source?.type!=='record'||row.source.id!==id);
          f.settlements=f.settlements.filter(row=>row.source?.type!=='record'||row.source.id!==id);f.balance=3000;
          f.notes=f.notes.map(note=>note.targetType==='record'&&note.targetId===id?{...note,context:{...note.context,targetSnapshot:{type:'record',id,date:record.date,from:record.from,to:record.to,workplaceId:record.workplaceId,status:'completed',person:record.person}}}:note);
          f.history.unshift({entityType:'record',entityId:id,recordId:id,status:'deleted',eventType:'delete',recordedAt:new Date().toISOString(),data:{deleted:record}});
          f.deleteWrites++;
          return reply({recordId:id,deleted:1,deletedEvents,deletedFinanceOperations,deletedSettlements,preservedNotes:1,affectedPersonKeys:['smoke-picker-a'],affectedDepositIds:['delete-chain-deposit']});
        }
        if(method!=='GET'&&(/\/finance\/operations\/(refund|payment-credits)/.test(path)||/\/business-state\/records\/[^/]+\/events$/.test(path)||/\/notes\/[^/]+$/.test(path)||/\/inventory\/(movements|transfers)/.test(path))){
          f.forbiddenWrites.push(path);return reply({message:'Unexpected secondary mutation during confirmed delete'},409);
        }
      }
      if(journalDepositFailure&&url.pathname.endsWith('/loyalty/deposits/person/smoke-journal-person'))return r.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Synthetic discount request failed'})});
      if(journalPrepaymentFixture&&/^(?:\/api)?\/finance$/.test(url.pathname)&&r.request().method()==='GET'){
        const articleCatalog=[{articleId:'mechanism-services',values:[{valueId:'services-prepayment',routes:['SERVICE_PREPAYMENT']}]}];
        const settlement={items:[{sourceType:'procedure',sourceId:'smoke-journal-service',name:'Тестовая услуга записи',price:1000,planAmount:1000}],serviceTotal:1000,planTotal:1000};
        const settlements=[{source:{type:'record',id:'smoke-journal-record-a'},settlement}];
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({articles:[],articleCatalog,settlements,operations:[],ledger:[]})});
      }
      if(journalPrepaymentFixture&&url.pathname.endsWith('/loyalty/deposits/person/smoke-journal-person'))
        return r.fulfill({status:200,contentType:'application/json',body:'[]'});
      if(desktopSalePosting&&url.pathname.endsWith('/finance/sale-persistence')){
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({version:1})});
      }
      if(desktopSalePosting&&url.pathname.endsWith('/finance/operations/payment')&&r.request().method()==='POST'){
        const data=r.request().postDataJSON();
        desktopSalePosting.requests.push(data);
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
          payment:{state:'paid',due:0},
          financePatch:{settlement:{source:data.source,settlement:data.settlement},operation:{operationId:'desktop-standalone-smoke-payment',kind:'payment',status:'completed',source:data.source,
            occurredAt:data.occurredAt,data:{...data,total:data.serviceAmount+data.tips}}},
        })});
      }
      if(journalPrepaymentFixture&&url.pathname.endsWith('/finance/operations/payment')&&r.request().method()==='POST'){
        prepaymentWrites++;
        return r.fulfill({status:409,contentType:'application/json',body:'{}'});
      }
      if(journalCreditTransfer&&url.pathname.endsWith('/finance/payment-credits/smoke-existing-advance')){
        const operationId='smoke-existing-advance';
        if(r.request().method()==='GET') return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
          operationId,targets:[{value:'program:deposit:smoke-price-program',label:'Тестовый депозит'}],
        })});
        if(r.request().method()==='POST'){
          const {destination,requestId}=r.request().postDataJSON();
          journalCreditTransfer={destination,requestId};
          journalPaidFixture=0;
          return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({operationId,destination,amount:1000})});
        }
      }
      if(journalProgramAssignment&&url.pathname.endsWith('/loyalty/deposits/assign')&&r.request().method()==='POST'){
        journalProgramAssignment.payload=r.request().postDataJSON();
        const {programId,personKey}=journalProgramAssignment.payload;
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
          depositId:'smoke-unfunded-deposit',programId,person:{key:personKey},status:'pending',balance:0,fundedAmount:0,terms:{amountMode:'fixed',amount:10000},history:[]
        })});
      }
      if(desktopJournalReadFailure&&/^(?:\/api)?\/finance$/.test(url.pathname)&&r.request().method()==='GET'){
        return r.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Synthetic Journal read failure'})});
      }
      if(standaloneReportFixture&&/^(?:\/api)?\/finance$/.test(url.pathname)&&r.request().method()==='GET'){
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({articles:[],settlements:[],...standaloneReportFixture})});
      }
      if(journalPriceFixture){
        const reply=body=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
        const source={type:'record',id:'smoke-price-record'};
        const finance=()=>({articles:[],articleCatalog:[{articleId:'mechanism-services',values:[{valueId:'services-prepayment',routes:['SERVICE_PREPAYMENT']}]}],settlements:[{source,settlement:journalPriceSettlement}],
          operations:journalPaidFixture?[{operationId:'smoke-existing-advance',kind:'payment',status:'completed',source,
            occurredAt:'2026-01-04T12:00:00Z',data:{paymentTiming:'prepayment',total:journalPaidFixture,serviceAmount:journalPaidFixture,
              settlement:journalPriceSettlement,allocations:journalSplitAdvance?[{walletId:'smoke-wallet-0',amount:400},{walletId:'smoke-wallet-1',amount:600}]:[{walletId:'smoke-wallet-0',amount:journalPaidFixture}]}},
            ...(twoReceiptAt?[{operationId:'smoke-second-advance',kind:'payment',status:'completed',source,
              occurredAt:twoReceiptAt,data:{paymentTiming:'prepayment',total:500,serviceAmount:500,
              settlement:journalPriceSettlement,allocations:[{walletId:'smoke-wallet-1',amount:500}]}}]:[])]:[],ledger:[]});
        if(url.pathname.endsWith('/auxiliary-state/finance'))return reply({wallets:smokeWallets,investments:[],loans:[]});
        if(r.request().method()==='PUT'&&/\/finance\/operations\/smoke-(existing|second)-advance$/.test(url.pathname)){
          const id=url.pathname.split('/').at(-1), patch=r.request().postDataJSON();
          receiptCorrectionWrites.push({id,patch});
          if(id==='smoke-second-advance')twoReceiptAt=patch.occurredAt;
          return reply(finance());
        }
        if(url.pathname.endsWith('/finance')&&r.request().method()==='GET')return reply(finance());
        if(url.pathname.endsWith('/finance/settlements/record/smoke-price-record')&&r.request().method()==='PUT'){journalPriceSettlement=r.request().postDataJSON().settlement;return reply(finance());}
        if(url.pathname.endsWith('/business-state/records')&&r.request().method()==='GET'){
          if(journalPaidSaleFixture)journalRecordReadsForSale++;
          return reply({records:journalTestRecords,recordEvents:priceRecordEvents()});
        }
        if(url.pathname.endsWith('/business-state/records/smoke-price-record/procedure-correction')&&r.request().method()==='PUT'){
          const cmd=r.request().postDataJSON();journalProcedureCorrectionWrites.push(cmd);
          const old=journalTestRecords[0],before=old.procedures.map(item=>item.id),after=cmd.procedureIds;
          assert.deepEqual(cmd.expectedProcedureIds,before);
          const removed=before.filter(id=>!after.includes(id)),added=after.filter(id=>!before.includes(id));
          const archived=(old.historicalProcedures||[]).filter(item=>!after.includes(item.id));
          const pair=removed.length===1&&added.length===1&&!(old.historicalProcedures||[]).some(item=>item.id===added[0]);
          const oldProcedure=pair?old.procedures.find(item=>item.id===removed[0]):null;
          const catalog=new Map(journalTestProcedures.map(item=>[item.id,item]));
          const procedures=after.map(id=>{
            const retained=old.procedures.find(item=>item.id===id);if(retained)return retained;
            const item=catalog.get(id);assert.ok(item,'Selected service is in catalog');
            return {...item,duration:pair?oldProcedure.duration:item.duration};
          });
          let templates=old.consumableTemplates||[];
          if(pair)templates=templates.map(template=>template.procedureId===removed[0]?{...template,procedureId:added[0]}:template);
          else for(const item of old.procedures.filter(item=>removed.includes(item.id))){
            if(templates.some(template=>template.procedureId===item.id))archived.push(item);
          }
          journalTestRecords=[{...old,procedureCorrectionRevision:cmd.requestId,procedures,consumableTemplates:templates,historicalProcedures:archived}];
          const prior=journalPriceSettlement;
          const items=procedures.map(item=>{
            const retained=prior.items.find(line=>line.sourceType==='procedure'&&line.sourceId===item.id);if(retained)return retained;
            const price=Number(item.cost)||0;return {sourceType:'procedure',sourceId:item.id,name:item.name,price,correctedPrice:price,pricePercent:20,pricePercentMoney:price*0.2,planAmount:price*0.8};
          });
          journalPriceSettlement={...prior,items,serviceTotal:items.reduce((sum,item)=>sum+item.price,0),
            planTotal:items.reduce((sum,item)=>sum+item.planAmount,0),pricePercentTotal:items.reduce((sum,item)=>sum+(item.pricePercentMoney||0),0)};
          return reply({record:journalTestRecords[0],settlement:journalPriceSettlement,event:{id:cmd.requestId,recordId:old.id,type:'procedure-corrected',at:'2026-01-05T14:00:00Z',payload:{beforeProcedureIds:before,afterProcedureIds:after}}});
        }
        if(url.pathname.endsWith('/business-state/records/smoke-price-record')&&r.request().method()==='PUT'){const payload=r.request().postDataJSON().record;
          if(journalSaleOutOfStock && payload.products?.length)
            return r.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Недостаточный остаток: Тестовый шампунь'})});
          journalTestRecords=[payload];
          if(journalPaidSaleFixture && journalTestRecords[0].products?.length){
            const items=journalTestRecords[0].products.map(product=>({sourceType:'product',sourceId:product.id,name:product.name,price:product.cost,planAmount:product.cost}));
            const total=items.reduce((sum,item)=>sum+item.price,0);
            journalPriceSettlement={...journalPriceSettlement,items:[...journalPriceSettlement.items.filter(item=>item.sourceType!=='product'),...items],serviceTotal:19000+total,planTotal:15200+total};
          }
          return reply(journalTestRecords[0]);}
        if(/\/loyalty\/personal-accounts\/(?:person\/smoke-journal-person(?:\/(?:fund|withdraw))?|debts\/smoke-account-debt\/settle)$/.test(url.pathname)){
          if(holdJournalAccount) await holdJournalAccount;
          const method=r.request().method();
          if(method==='PUT'||method==='POST'){
            const values=r.request().postDataJSON(); const operation=url.pathname.split('/').at(-1);
            journalAccountWrites.push({operation,values});
            if(method==='PUT') journalAccountLimit=values.spendLimitPercent;
            else if(operation==='fund') journalAccountBalance+=values.amount;
            else if(operation==='withdraw') journalAccountBalance-=values.amount;
            else if(operation==='settle') journalAccountDebt-=values.amount;
          }
          return reply({personKey:'smoke-journal-person',balance:journalAccountBalance,spendLimitPercent:journalAccountLimit,debtTotal:journalAccountDebt,movements:[],
            debts:journalAccountDebt>0?[{id:'smoke-account-debt',sourceType:'sale',originalAmount:750,outstandingAmount:journalAccountDebt,occurredAt:'2026-01-05T12:00:00Z'}]:[]});
        }
        if(url.pathname.endsWith('/loyalty/deposits/person/smoke-journal-person')){
          const deposit={depositId:'smoke-price-deposit',programId:'smoke-price-program',programName:'Тестовая скидка 20%',person:{key:'smoke-journal-person'},status:'active',balance:journalCreditTransfer?.destination ? 36000 : 35000,fundedAt:'2026-01-01T10:00:00Z',terms:{termMode:'indefinite',benefitType:'discount',benefitValue:20},history:[]};
          return reply(journalMorePrograms ? [deposit,
            {...deposit,depositId:'smoke-second-card',programName:'Вторая карта',terms:{termMode:'indefinite'}},
            {...deposit,depositId:'smoke-expired-card',programName:'Истекла',status:'expired',terms:{termMode:'dated',termStartDate:'2020-01-01',termEndDate:'2020-12-31'}},
          ] : [deposit]);
        }
      }
      if(/\/business-state\/record-events\/[^/]+$/.test(url.pathname)&&r.request().method()==='PUT'){
        const {event}=r.request().postDataJSON();
        if(event.recordId==='smoke-journal-record-b1'&&['confirmed','unconfirmed'].includes(event.type)){
          journalConfirmationEvents.push(event);
          return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({event})});
        }
      }
      if(url.pathname.endsWith('/business-state/records')&&r.request().method()==='GET'){
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({records:previewRecords(),recordEvents:priceRecordEvents()})});
      }
      if(groupPickerFixture&&url.pathname.endsWith('/inventory/criteria')&&r.request().method()==='GET')
        return r.fulfill({status:200,json:[{id:'manufacturer',name:'Производитель',legacyField:'manufacturer',values:[]},{id:'category',name:'Группа',legacyField:'category',values:[{id:'Краситель',name:'Краситель'}]}]});
      if(url.pathname.includes('/inventory/criteria')&&r.request().method()!=='GET')criteriaWrites.push(r.request().method());
      if(url.pathname.endsWith('/inventory/counterparties/smoke-company/catalog/link-codes')&&r.request().method()==='POST'){
        const {links}=r.request().postDataJSON();supplierCodeWrites.push(...links);
        assert.deepEqual(links,[{rowId:'smoke-catalog-b',code:'CHI-BL-2026-454RUS'}]);
        return r.fulfill({status:200,json:{links:links.map(link=>({...link,itemId:'smoke-stock-a',offerId:'smoke-check-supplier-link'}))}});
      }
      if(/\/inventory\/counterparties\/smoke-company\/catalog\/smoke-catalog-[abc]$/.test(url.pathname)&&r.request().method()==='PUT'){
        const patch=r.request().postDataJSON();catalogWrites.push(patch);
        const row=companyCatalogRows.find(item=>item.id===url.pathname.split('/').at(-1));Object.assign(row,patch);
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(row)});
      }
      if(url.pathname.endsWith('/inventory/orders/smoke-legacy-order')&&r.request().method()==='PUT'){
        const order=smokeStock.orders.find(row=>row.orderId==='smoke-legacy-order');
        const payload=r.request().postDataJSON();
        assert.equal(payload.lines[0].packPrice,100,'Linking the article cannot rewrite a recorded price.');
        order.lines=payload.lines.map(line=>({...order.lines.find(row=>row.itemId===line.itemId),...line}));
        return r.fulfill({status:200,json:smokeStock});
      }
      if(url.pathname.endsWith('/inventory/orders/smoke-legacy-order/counterparty')&&r.request().method()==='POST'){
        orderAssociationWrite=r.request().postDataJSON();
        assert.deepEqual(orderAssociationWrite,{counterpartyId:'smoke-company'});
        smokeStock.orders.find(row=>row.orderId==='smoke-legacy-order').supplier='Тестовый контрагент';
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(smokeStock)});
      }
      if(url.pathname.endsWith('/inventory/excel/movements/export')&&r.request().method()==='GET'){
        return r.fulfill({status:200,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',headers:{'content-disposition':'attachment; filename="dvizheniya.xlsx"'},body:'synthetic workbook response'});
      }
      if(url.pathname.endsWith('/business-state/uei')&&r.request().method()==='PUT'){
        const {uei,expectedUEI}=r.request().postDataJSON();const current=journalRegistry();
        const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
        const eq=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
        if(expectedUEI!==undefined&&!eq(current,uei)&&!eq(current,expectedUEI))return r.fulfill({status:409,json:{message:'Связи клиентов изменились. Откройте редактор заново.'}});
        registryOverride=uei;return r.fulfill({status:200,json:uei});
      }
      if(url.pathname.endsWith('/inventory')&&url.searchParams.has('correctionMovementId')){
        assert.equal(url.searchParams.get('correctionMovementId'),'fixture-correction-root');
        return r.fulfill({status:200,json:{...correctionFixture,revision:stockCorrectionRevision,facts:[...correctionFixture.lines,{...correctionFixture.lines[0],quantity:3}]}});
      }
      if(url.pathname.endsWith('/inventory/movements/fixture-correction-root/correct')&&r.request().method()==='POST'){
        correctionWrite=r.request().postDataJSON();
        assert.equal(correctionWrite.expectedCorrectionRevision,stockCorrectionRevision);
        return r.fulfill({status:200,json:{...smokeStock,correction:{rootMovementId:'fixture-correction-root',movementId:'fixture-correction-delta',applied:true,revision:nextStockCorrectionRevision}}});
      }
      if(url.pathname.endsWith('/inventory/transfers')&&r.request().method()==='POST'){
        const command=r.request().postDataJSON();
        const balances=smokeStock.items.flatMap(item=>(item.locationBalances||[]).filter(row=>row.locationId===command.fromLocationId).map(row=>({itemId:item.itemId,direction:'IN',quantity:row.balance,containerDelta:row.containerCount??0})));
        const plan=planStockTransfer({source:command,items:smokeStock.items,balances,clock:'2026-01-03T12:00:00Z'});
        const movement={movementId:command.transferId,sourceId:command.transferId,kind:'TRANSFER',sourceType:'inventory-storage-transfer',status:'completed',occurredAt:plan.occurredAt,lines:plan.lines.flatMap(row=>['OUT','IN'].map(direction=>({itemId:row.itemId,direction,quantity:row.quantity,storageLocationId:direction==='OUT'?plan.from:plan.to,containerDelta:row.containers==null?null:direction==='OUT'?-row.containers:row.containers})))};
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...smokeStock,movements:[movement,...smokeStock.movements]})});
      }
      if(url.pathname.endsWith('/inventory/stocktake/reconcile')&&r.request().method()==='POST'){
        smokeStock.items.find(row=>row.itemId==='smoke-stock-a').stocktakeTotals={surplus:20,shortage:0,observations:1,containerObservations:1,containerDiscrepancy:1};
        return r.fulfill({status:200,json:smokeStock});
      }
      if(url.pathname.endsWith('/inventory/movements')&&r.request().method()==='POST'){
        movementWrite=r.request().postDataJSON();
        if(movementWrite.note==='Тестовое списание'&&!correctionFixture){
          correctionFixture={movementId:'fixture-correction-root',sourceType:'manual',kind:'CONSUMPTION',status:'completed',occurredAt:new Date().toISOString(),note:'Проверка исправления',lines:[{itemId:'smoke-stock-a',direction:'OUT',quantity:10,unitCost:16,storageLocationId:'primary'}]};
          smokeStock.movements.push(correctionFixture);
        }
        const stocktake=movementWrite.kind==='ADJUSTMENT'&&movementWrite.sourceType==='inventory-count';
        const movements=stocktake?[{movementId:movementWrite.movementId,kind:movementWrite.kind,sourceType:movementWrite.sourceType,status:'completed',lines:movementWrite.lines.map(line=>({...line,direction:line.quantity<0?'OUT':'IN',quantity:Math.abs(line.quantity)}))},...smokeStock.movements]:[{...movementWrite,status:'completed',lines:planPhysicalMovement({kind:movementWrite.kind,rows:movementWrite.lines,items:smokeStock.items}).lines.map(row=>({...row,containerDelta:row.plannedContainerDelta}))},...smokeStock.movements];
        return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...smokeStock,movements})});
      }
      if(url.pathname.endsWith('/inventory/counterparties/smoke-company/catalog/selection')&&r.request().method()==='POST'){
        const data=r.request().postDataJSON();hiddenWrites.push(data);
        assert.deepEqual(data.rowIds,[hiddenFixture.id]);
        hiddenFlag=data.excluded;
        return r.fulfill({status:200,json:{updated:1,excluded:hiddenFlag}});
      }
      if(url.pathname.endsWith('/inventory/counterparties/smoke-company/catalog/smoke-hidden-catalog')&&r.request().method()==='PUT'){
        assert.equal(hiddenFlag,false);
        Object.assign(hiddenFixture,r.request().postDataJSON());
        return r.fulfill({status:200,json:hiddenFixture});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+\/export\/(xlsx|pdf)$/.test(url.pathname)&&r.request().method()==='GET'){
        const format=url.pathname.split('/').at(-1);
        return r.fulfill({status:200,contentType:format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf',
          headers:{'content-disposition':'attachment; filename="order.'+format+'"'},body:'synthetic order export'});
      }
      if(combinedFixture&&url.pathname.endsWith('/inventory/orders/77881234-9abc-4def-8123-123456789ab90/correct')&&r.request().method()==='POST'){
        const order=smokeStock.orders.find(row=>row.orderId==='77881234-9abc-4def-8123-123456789ab90');
        const payload=r.request().postDataJSON();
        assert.equal(order.status,'paid');
        assert.equal(payload.actualPaidTotal,order.total,'Same-price substitution does not change payment');
        assert.match(payload.reason,/Вместо .*оксид.* получен Позиция для заказа/i);
        order.lines=payload.lines.map(line=>({...line,lineId:'receipt-line-'+line.itemId,name:smokeStock.items.find(row=>row.itemId===line.itemId)?.name}));
        order.updatedAt=new Date(Date.parse(order.updatedAt)+1000).toISOString();
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&url.pathname.endsWith('/inventory/orders/77881234-9abc-4def-8123-123456789ab90')&&r.request().method()==='PUT'){
        const order=smokeStock.orders.find(row=>row.orderId===url.pathname.split('/').at(-1));
        const payload=r.request().postDataJSON();
        order.note=payload.note;
        order.lines=payload.lines.map(line=>({...order.lines.find(row=>row.itemId===line.itemId),
          name:smokeStock.items.find(row=>row.itemId===line.itemId)?.name,...line}));
        order.total=order.lines.reduce((sum,line)=>sum+line.packages*line.packPrice,0);
        order.updatedAt=new Date(Date.parse(order.updatedAt)+1000).toISOString();
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+\/note$/.test(url.pathname)&&r.request().method()==='PATCH'){
        const order=smokeStock.orders.find(row=>row.orderId===url.pathname.split('/').at(-2));
        const body=r.request().postDataJSON();orderNoteWrites.push(body);
        assert.equal(body.expectedUpdatedAt,order.updatedAt);
        order.note=body.note;order.updatedAt='2026-01-03T11:00:00Z';
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&url.pathname.endsWith('/inventory/orders/77881234-9abc-4def-8123-123456789ab92/line-availability')&&r.request().method()==='PATCH'){
        const order=smokeStock.orders.find(row=>row.orderId==='77881234-9abc-4def-8123-123456789ab92');
        const command=r.request().postDataJSON();
        assert.equal(command.expectedUpdatedAt,order.updatedAt);
        assert.ok(command.changes.length);
        for(const change of command.changes){
          assert.deepEqual(Object.keys(change).sort(),['availability','lineId']);
          const line=order.lines.find(row=>row.lineId===change.lineId);
          assert.ok(line);line.availability=change.availability;
        }
        order.updatedAt=new Date(Date.parse(order.updatedAt)+1000).toISOString();
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&url.pathname.endsWith('/inventory/orders/linked-follow-up-91/adjust-follow-up')&&r.request().method()==='POST'){
        const child=smokeStock.orders.find(row=>row.orderId==='linked-follow-up-91');
        const source=smokeStock.orders.find(row=>row.orderId===child.parentOrderId);
        const body=r.request().postDataJSON();
        assert.equal(body.expectedUpdatedAt,child.updatedAt);assert.equal(body.parentOrderId,source.orderId);
        const plan=planOrderDisposition({stage:'adjust-follow-up',order:source,followUp:child,mode:body.mode,
          entries:body.lineIds.map(lineId=>({lineId})),details:child.deferredDetails});
        assert.equal(body.mode,'remove');
        if(plan.followUpLines.length){
          child.lines=plan.followUpLines;child.deferredDetails=plan.deferredDetails;
          child.updatedAt=new Date(Date.parse(child.updatedAt)+1000).toISOString();
          child.total=child.lines.reduce((sum,row)=>sum+row.packages*row.packPrice,0);
        }else{
          source.followUpOrderId='';smokeStock.orders=smokeStock.orders.filter(row=>row!==child);
        }
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+\/receive$/.test(url.pathname)&&r.request().method()==='POST'){
        const order=smokeStock.orders.find(row=>row.orderId===url.pathname.split('/').at(-2));
        const body=r.request().postDataJSON();
        assert.equal(order.status,'paid');
        if(rejectNextOrderReceipt){
          rejectNextOrderReceipt=false;
          return r.fulfill({status:400,json:{message:'Professional не подтвердил недовоз. Приёмка не сохранена.'}});
        }
        orderReceiptWrites.push(body);
        if(body.discrepancies?.length){
          const followUp=smokeStock.orders.find(row=>row.orderId===order.followUpOrderId);
          const plan=planOrderDisposition({stage:'receipt',order,followUp,entries:body.discrepancies,stockItems:smokeStock.items});
          const linked=followUp||{orderId:'linked-follow-up-91',parentOrderId:order.orderId,status:'formed',
            supplier:order.supplier,displayNumber:'001-01',createdAt:order.createdAt,updatedAt:order.updatedAt,linkedOrderActionsSupported:true,deferredDetails:[]};
          if(!followUp){order.followUpOrderId=linked.orderId;smokeStock.orders.push(linked);}
          const lines=plan.followUp.lines.map((row,i)=>({...row,id:'receipt-linked-'+i,lineId:'receipt-linked-'+i}));
          Object.assign(linked,{lines,deferredDetails:[...linked.deferredDetails,...plan.differences],
            total:lines.reduce((sum,line)=>sum+Number(line.packages)*Number(line.packPrice||0),0)});
          Object.assign(order,{receiptDetails:{actual:plan.actual,differences:plan.differences}});
          smokeStock.supplierClaims=plan.claims.map((row,index)=>({...row,claimId:'mock-shortage-'+index,
            orderId:order.orderId,orderLineId:row.lineId,outstanding:row.amount,settledAmount:0,sourceKind:'receipt-shortage'}));
        }
        const movementId='mock-receipt-'+order.orderId+'-'+orderReceiptWrites.length;
        Object.assign(order,{status:'received',receiptMovementId:movementId,receivedAt:body.receivedAt,receiptCommandSignature:JSON.stringify([String(body.receivedAt||'').trim(),String(body.storageLocationId||'').trim(),body.allocations??null,body.rejections??null,body.discrepancies??null])});
        return r.fulfill({status:200,json:{...smokeStock,receipt:{orderId:order.orderId,stage:body.stage??null,receivedAt:body.receivedAt,movementId,applied:true}}});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+\/supplier-returns$/.test(url.pathname)&&r.request().method()==='POST'){
        const order=smokeStock.orders.find(row=>row.orderId===url.pathname.split('/').at(-2));
        const body=r.request().postDataJSON();orderReturnWrites.push(body);
        assert.equal(order.status,'received');
        const plan=planSupplierReturn({order:{...order,lines:(order.receiptDetails?.actual||order.lines).map(l=>({...l,id:l.lineId||l.id}))},items:smokeStock.items,claims:(smokeStock.supplierClaims||[]).filter(c=>c.orderId===order.orderId&&c.sourceKind!=='receipt-shortage'),balances:body.lines.map(l=>({itemId:l.itemId,direction:'IN',quantity:10000,containerDelta:100})),command:body,clock:'2026-01-03T11:00:00Z'});
        const movementId='inventory-supplier-return-'+body.returnId;
        const movement={movementId,kind:'SUPPLIER_RETURN',sourceType:'inventory-supplier-return',sourceId:order.orderId,occurredAt:plan.occurredAt,note:plan.note,lines:plan.lines};
        const claims=plan.claims.map((row,i)=>({...row,claimId:'mock-return-'+body.returnId+'-'+i,orderId:order.orderId,sourceKind:'supplier-return',movementId,settledAmount:0,outstanding:row.amount}));
        smokeStock.movements.push(movement);smokeStock.supplierClaims=[...(smokeStock.supplierClaims||[]),...claims];
        return r.fulfill({status:200,json:{...smokeStock,supplierReturn:{orderId:order.orderId,returnId:body.returnId,movementId,storageLocationId:body.storageLocationId,claimIds:claims.map(c=>c.claimId),applied:true}}});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+\/cancel-receipt-and-payment$/.test(url.pathname)&&r.request().method()==='POST'){
        const id=url.pathname.split('/').at(-2),order=smokeStock.orders.find(row=>row.orderId===id);
        const body=r.request().postDataJSON();receivedCancellationWrites.push(body);
        assert.equal(order.status,'received');
        assert.equal(body.financeOperationId,order.financeOperationId);
        assert.equal(body.receiptMovementId,order.receiptMovementId);
        Object.assign(order,{supplierInvoiceNumber:'',paymentAllocations:[],financeOperationId:'',receiptMovementId:'',
          status:'formed',paidAt:null,receivedAt:null,updatedAt:'2026-01-03T13:00:00Z'});
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+\/cancel-payment$/.test(url.pathname)&&r.request().method()==='POST'){
        const id=url.pathname.split('/').at(-2);
        const order=smokeStock.orders.find(row=>row.orderId===id);
        const body=r.request().postDataJSON();
        assert.equal(body.financeOperationId,order?.financeOperationId);
        assert.equal(order.status,'paid');
        Object.assign(order,{supplierInvoiceNumber:'',paymentAllocations:[],financeOperationId:'',status:'formed',paidAt:null,updatedAt:'2026-01-03T13:00:00Z'});
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+\/pay$/.test(url.pathname)&&r.request().method()==='POST'){
        const order=smokeStock.orders.find(row=>row.orderId===url.pathname.split('/').at(-2));
        const body=r.request().postDataJSON();orderPaymentWrites.push(body);
        assert.equal(order.status,'formed');
        Object.assign(order,{supplierInvoiceNumber:body.supplierInvoiceNumber||'',paymentAllocations:body.paymentAllocations||[],financeOperationId:'mock-expense-'+order.orderId,status:'paid',paidAt:body.paidAt,updatedAt:'2026-01-03T12:00:00Z'});
        return r.fulfill({status:200,json:smokeStock});
      }
      if(combinedFixture&&/\/inventory\/orders\/77881234-9abc-4def-8123-123456789ab\d+$/.test(url.pathname)&&r.request().method()==='PUT'){
        const order=smokeStock.orders.find(row=>row.orderId===url.pathname.split('/').at(-1));
        const body=r.request().postDataJSON();editedOrderWrites.push(body);
        const lines=order.orderId==='77881234-9abc-4def-8123-123456789ab91'?body.lines.map((line,index)=>{
          const previous=order.lines.find(row=>row.itemId===line.itemId);
          assert.ok(previous,'Core returns complete persisted line metadata after saving a suggested quote');
          const lineId='persisted-reconciliation-'+index;
          return {...previous,...line,id:lineId,lineId};
        }):body.lines;
        Object.assign(order,body,{lines,total:lines.reduce((sum,line)=>sum+line.packages*line.packPrice,0)});
        return r.fulfill({status:200,json:smokeStock});
      }
      if(url.pathname.endsWith('/inventory/orders')&&r.request().method()==='POST'&&combinedFixture){
        const body=r.request().postDataJSON();combinedWrites.push(body);
        smokeStock.orders.push({orderId:'77881234-9abc-4def-8123-123456789ab'+combinedWrites.length,status:'formed',createdAt:'2026-01-03T10:00:00Z',updatedAt:'2026-01-03T10:00:00Z',supplierInvoiceNumber:'',paymentAllocationsSupported:true,paymentCancellationSupported:true,receivedOrderCancellationSupported:true,total:body.lines.reduce((sum,line)=>sum+line.packages*line.packPrice,0),...body});
        return r.fulfill({status:200,json:smokeStock});
      }
      if(url.pathname.endsWith('/inventory/orders')&&r.request().method()==='POST'&&!hiddenFlag){
        hiddenOrder=r.request().postDataJSON();
        assert.equal(hiddenOrder.lines.length,1);
        assert.equal(hiddenOrder.lines[0].offerId,'smoke-hidden-offer');
        smokeStock.orders.push({orderId:'77881234-9abc-4def-8123-123456789abc',status:'formed',createdAt:'2026-01-02T10:00:00Z',...hiddenOrder});
        return r.fulfill({status:200,json:smokeStock});
      }
      if(url.pathname.endsWith('/inventory/consumption-groups')&&r.request().method()==='GET'){
        consumptionGroupReads++;
        return r.fulfill({status:200,json:{groups:smokeConsumptionGroups}});
      }
      if(url.pathname.endsWith('/inventory/consumption-groups')&&r.request().method()==='POST'){
        const body=r.request().postDataJSON();consumptionGroupWrite=body;consumptionGroupWrites++;
        const plan=planConsumptionGroup({body,stock:smokeStock.items.filter(item=>body.itemIds.includes(item.itemId))});
        smokeConsumptionGroups.push({groupId:'ci-created-pool',...plan});
        return r.fulfill({status:503,json:{message:'Смоделирован потерянный ответ после сохранения'}});
      }
      if(url.pathname.endsWith('/inventory/counterparties/contact-fields')){
        return r.fulfill({status:200,json:{multiple:true}});
      }
      if(url.pathname.endsWith('/inventory/counterparties')&&r.request().method()==='POST'){
        counterpartyCreated={id:'smoke-new-company',...r.request().postDataJSON()};
        return r.fulfill({status:201,json:counterpartyCreated});
      }
      if(url.pathname.endsWith('/notifications/routing/booking.smoke')&&r.request().method()==='PUT')return r.fulfill({status:200,json:{eventType:'booking.smoke',enabled:r.request().postDataJSON().enabled}});
      const body=url.pathname.endsWith('/inventory/counterparties')?[{id:'smoke-company',name:'Тестовый контрагент',kind:'SUPPLIER',phone:'+79990000000',email:'orders@example.com',website:'https://example.com',extraPhones:['+79990000001'],extraEmails:['accounts@example.com'],extraLinks:[{type:'Instagram',url:'https://www.instagram.com/supplier/'},{type:'Telegram',url:'@supplier'},{type:'Telegram',url:'https://t.me/supplier_orders'}],priceLists:sourceLists()},{id:'smoke-company-2',name:'Второй контрагент',kind:'SUPPLIER'},{id:'smoke-company-3',name:'Без заказов',kind:'STORE'},...(counterpartyCreated?[counterpartyCreated]:[])]:
        url.pathname.endsWith('/inventory/counterparties/smoke-company/catalog')?(()=>{
          const items=url.searchParams.get('excluded')==='true'?[...(hiddenFlag?[hiddenFixture]:[]),untouchedHidden]:[...companyCatalogRows,...(!hiddenFlag?[hiddenFixture]:[])];
          if(combinedFixture&&url.searchParams.get('excluded')!=='true')items[0]={...items[0],unit:'г'};
          return {items,count:items.length,pageSize:500};
        })():
        url.pathname.endsWith('/inventory/counterparties/smoke-company/catalog/link-status')?{statuses:[{catalogItemId:'smoke-catalog-a',status:'linked',itemId:'smoke-stock-a'},{catalogItemId:'smoke-catalog-b',status:'unlinked'},{catalogItemId:'smoke-catalog-c',status:'unlinked'},...(!hiddenFlag?[{catalogItemId:hiddenFixture.id,status:'linked',itemId:'smoke-stock-a'}]:[])]}:
        url.pathname.endsWith('/inventory/counterparties/smoke-company-2/catalog')?{items:[{id:'smoke-catalog-d',name:'Оксидант компании 2',brand:'Марка В',category:'Оксиданты',unit:combinedFixture?'мл':'шт.',listPrice:150},...(combinedFixture?[{id:'smoke-order-alternate',name:'Крем у второго поставщика',brand:'Марка А',category:'Красители',unit:'г',listPrice:130}]:[])],count:combinedFixture?2:1,pageSize:500}:
        url.pathname.endsWith('/inventory/counterparties/smoke-company-2/catalog/link-status')?{statuses:[{catalogItemId:'smoke-catalog-d',status:'linked',itemId:'smoke-stock-b'},...(combinedFixture?[{catalogItemId:'smoke-order-alternate',status:'linked',itemId:'smoke-stock-a'}]:[])]}:
        url.pathname.endsWith('/inventory/counterparties/smoke-company-3/catalog/link-status')?{statuses:[]}:
        url.pathname.endsWith('/inventory')?(quickSaleUiFixture?{...smokeStock,items:[
          {...smokeStock.items[0],itemId:'smoke-sale-shampoo',name:'Тестовый шампунь',canSell:true,saleUnit:'шт.',salePrice:750,saleQuantity:1,supplierOffers:[]},
          ...smokeStock.items,
        ]}:smokeStock):
        url.pathname.endsWith('/inventory/criteria')?smokeCriteria:
        url.pathname.endsWith('/auth/me')?{account:{id:'preview-smoke',email:'preview@example.invalid'},tenantId:'preview-smoke'}:
        url.pathname.endsWith('/profile')?{profile:{id:'preview-smoke-profile',platformAccountId:'preview-smoke'},workplaces:journalWorkplaces}:
        url.pathname.endsWith('/saas-commercial/me')?{tenantId:'preview-smoke',access:{commercialMode:'LIVE'},selfServiceManaged:profileCommercialMode==='self',tariffOffers:{professional:[{key:'tariff.start',name:'Start',purchasable:true}],periods:[{months:1,accessDays:30,bonusDays:0}]}}:
        url.pathname.endsWith('/saas-access/me')?{tenantId:'preview-smoke',status:'ACTIVE',commercialMode:'LIVE',capabilities:['profile.access','workplaces.access','journal.day.access','journal.month.access',...(enableJournalList ? ['journal.list.access'] : []),...(desktopCounterFixture ? ['people.access','services.access','finance.dds.access'] : depositDeleteFixture ? ['people.access'] : []),...(mobileSettingsFixture?['online_booking.access','notifications.access','integrations.access','documents.access','tags.access']:[]),'timetable.access','loyalty.deposit.access','loyalty.personal_account.access','finance.cash.access','finance.income_expense.access','inventory.stock.access','inventory.movements.access','inventory.counterparties.access','inventory.order.access','inventory.stocktake.access','inventory.consumption_groups.access',...(packingFixture?['inventory.packing.access']:[])].map(key=>({key,valueType:'BOOLEAN',enabled:true}))}:
        mobileSettingsFixture&&url.pathname.endsWith('/tenant-document-archive/platform-bases')?[]:
        mobileSettingsFixture&&url.pathname.endsWith('/tenant-document-archive/initialize')?{
          documents:[
            {id:'pdn-agreement',title:'Политика обработки персональных данных',version:1,text:'Текст политики'},
            {id:'pdn-consent',title:'Согласие на обработку персональных данных',version:2,text:'Текст согласия'},
            {id:'smoke-other-doc-a',title:'Первый документ',text:'Текст'},
            {id:'smoke-other-doc-b',title:'Второй документ',text:'Текст'},
          ],
          consents:[
            {id:'smoke-consent-new',subjectType:'CONTACT_POINT',subjectKey:'phone-a',contactType:'PHONE',contactValue:'+79995550123',documentId:'pdn-agreement',documentVersion:1,status:'accepted',eventAt:'2026-03-02T10:00:00Z'},
            {id:'smoke-consent-old',subjectType:'CONTACT_POINT',subjectKey:'phone-b',contactType:'PHONE',contactValue:'+79995550456',documentId:'pdn-consent',documentVersion:2,status:'revoked',eventAt:'2026-03-01T10:00:00Z'},
            ...[4,3,2,1].map(n=>({id:'smoke-consent-archive-'+n,subjectType:'CONTACT_POINT',subjectKey:'archive-phone-'+n,contactType:'PHONE',contactValue:'+7999555070'+n,documentId:'pdn-agreement',documentVersion:1,status:'accepted',eventAt:'2026-02-0'+n+'T10:00:00Z'})),
          ],
        }:
        mobileSettingsFixture&&url.pathname.endsWith('/auxiliary-state/tags')?{tags:mobileSettingsTags}:
        mobileSettingsFixture&&url.pathname.endsWith('/communications/integrations/telegram')?{connected:true,botUsername:'preview_test_bot',inboundActive:true}:
        mobileSettingsFixture&&url.pathname.endsWith('/communications/integrations/email')?{connected:false,suggestedEmail:'preview@example.com'}:
        url.pathname.endsWith('/notifications/catalog')?[
          {type:'booking.smoke',title:'Тестовая запись',group:'Запись',defaultTitle:'Запись',defaultBody:'Подтверждена'},
          {type:'finance.smoke',title:'Тестовая оплата',group:'Финансы',defaultTitle:'Оплата',defaultBody:'Получена'},
          {type:'deposit.smoke',title:'Личный счёт или задолженность изменены',description:'После изменения личного счёта или задолженности клиента',group:'Лояльность',defaultTitle:'Программа лояльности',defaultBody:'Для вас изменена программа лояльности {{program}}.',variables:['program','date','person.name','person.surname']},
          {type:'investment.smoke',title:'Участие в инвестиции',description:'После предложения участия или решения участника',group:'Лояльность',defaultTitle:'Инвестиция',defaultBody:'Участие изменено'},
          {type:'documents.smoke',title:'Тестовый документ',group:'Документы и согласия',defaultTitle:'Документ',defaultBody:'Готов'},
        ]:
        url.pathname.endsWith('/notifications/routing')?[
          {eventType:'booking.smoke',enabled:false,mode:'always',channels:['PUSH'],titleTemplate:'Запись',bodyTemplate:'Подтверждена',delayMinutes:0},
          {eventType:'finance.smoke',enabled:false,mode:'always',channels:['PUSH'],titleTemplate:'Оплата',bodyTemplate:'Получена',delayMinutes:0},
          {eventType:'deposit.smoke',enabled:false,mode:'always',channels:['PUSH'],titleTemplate:'Программа лояльности',bodyTemplate:'Для вас изменена программа лояльности {{program}}.',delayMinutes:0},
          {eventType:'investment.smoke',enabled:false,mode:'always',channels:['PUSH'],titleTemplate:'Инвестиция',bodyTemplate:'Участие изменено',delayMinutes:0},
          {eventType:'documents.smoke',enabled:false,mode:'always',channels:['PUSH'],titleTemplate:'Документ',bodyTemplate:'Готов',delayMinutes:0},
        ]:
        url.pathname.endsWith('/notifications/routing/__delivery__')?{eventType:'__delivery__',mode:'always',channels:['PUSH']}:
        /^(?:\/api)?\/finance$/.test(url.pathname)?{articles:[],settlements:[],operations:[],ledger:[]}:
        url.pathname.endsWith('/auxiliary-state/wallets/recover')?{wallets:smokeWallets,recovered:[]}:
        url.pathname.endsWith('/auxiliary-state/finance')||url.pathname.endsWith('/auxiliary-state')?{wallets:smokeWallets,investments:[],loans:[]}:
        url.pathname.endsWith('/auxiliary-state/loyalty')?{wallets:smokeWallets,depositPrograms:previewDepositPrograms}:
        /\/loyalty\/deposits\/smoke-issued-[^/]+\/settings$/.test(url.pathname)?(()=>{
          const item=previewIssuedDeposits.find(deposit=>deposit.depositId===url.pathname.split('/').at(-2));
          item.visibleToPersonOverride=r.request().postDataJSON().visibleToPerson;
          return item;
        })():
        /\/loyalty\/deposits\/person\/[^/]+$/.test(url.pathname)?[]:
        /\/loyalty\/personal-accounts\/person\/[^/]+$/.test(url.pathname)?{personKey:decodeURIComponent(url.pathname.split('/').at(-1)),memberKeys:[],balance:0,debtTotal:0,movements:[],debts:[]}:
        url.pathname.endsWith('/auxiliary-state/depositPrograms')?{depositPrograms:(previewDepositPrograms=r.request().postDataJSON()?.value||previewDepositPrograms)}:
        url.pathname.endsWith('/loyalty/deposits/fund')&&r.request().method()==='POST'?(()=>{
          previewFundingWrite=r.request().postDataJSON();
          const item={depositId:'smoke-issued-new',programId:previewFundingWrite.programId,programName:'Тестовый депозит 1',person:previewFundingWrite.person,status:'active',balance:previewFundingWrite.amount,fundedAmount:previewFundingWrite.amount,cardSequence:4,fundedAt:previewFundingWrite.occurredAt,terms:{amount:10000,amountMode:'fixed',termMode:'indefinite'},history:[]};
          previewIssuedDeposits.push(item);
          return item;
        })():
        url.pathname.endsWith('/loyalty/deposits')?previewIssuedDeposits:
        url.pathname.endsWith('/loyalty/personal-accounts')?[{personKey:'smoke-person',hasActivity:true,balance:0,debtTotal:0,movements:[{id:'smoke-event',kind:'funding',amount:100,occurredAt:'2026-01-01T10:00:00Z'}],debts:[]}]:
        (url.pathname.endsWith('/business-state/journal') || (enableJournalList && (journalTestEvents.length || journalTestEventDeleted) && url.pathname.endsWith('/business-state')))?{records:previewRecords(),recordEvents:priceRecordEvents(),events:journalTestEvents,notes:journalTestNotes,people:journalTestPeople,uei:journalRegistry()}:
        depositEditorFixture&&url.pathname.endsWith('/business-state')?{people:journalTestPeople,uei:journalRegistry()}:
        url.pathname.endsWith('/business-state/operational')?{procedures:packingFixture?journalTestProcedures:[{id:'smoke-movement-procedure',name:'Тестовая процедура'},...journalTestProcedures],days:journalDays,...(workplaceModeFixture?{bookingSettings:{workplaceRules:{[journalWorkplaces[0]?.key]:{preliminaryEnabled:true,preliminaryFrom:'2027-01-06',preliminaryTo:'2027-01-15',preferredSlotStep:15}}}}:{})}:
        url.pathname.endsWith('/auth/email-verification/status')?{email:'preview@example.invalid',verified:true}:{};
      if (!packingFixture && url.pathname.endsWith('/business-state/operational')) await operationalReady;
      return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    }
    if(url.protocol==='blob:') return r.continue();
    if(url.origin!==new URL(target).origin) return r.abort();
    // Playwright routing disables the browser HTTP cache. Reuse only successful
    // immutable preview assets across reloads; HTML and API responses never use this cache.
    // The local Docker host is mapped by Chromium only. Route.fetch uses the
    // Node network stack and would try the public host before falling back.
    if(!local && r.request().method()==='GET' && /^\/assets\/[a-z\d]{12,}\//i.test(url.pathname)){
      if(!previewAssets.has(url.href)){
        const asset=(async()=>{
          const response=await r.fetch();
          const headers={...response.headers()};
          delete headers['content-encoding'];
          delete headers['content-length'];
          const status=response.status();
          return {status,headers,body:await response.body()};
        })();
        previewAssets.set(url.href,asset);
      }
      try {
        const response=await previewAssets.get(url.href);
        if(response.status!==200)previewAssets.delete(url.href);
        return r.fulfill(response);
      } catch {
        previewAssets.delete(url.href);
      }
    }
    return r.continue();
  };

  // Real historical Record entry, not a synthetic Q. Native touch runs in
  // both engines; the OS keyboard itself is simulated via VisualViewport.
  if(process.argv.includes('--record-keyboard-only')){
    // The full smoke deliberately holds operational hydration until its
    // desktop calendar assertion. This standalone real Record requires it.
    releaseOperational();
    journalWorkplaces=[journalWorkplaceFixture[0]];
    journalDays=[{date:'2026-01-05',workplaceId:'smoke-day-a',from:'09:00',to:'12:00'}];
    journalTestPeople=[{key:'smoke-journal-person',name:'Тестовый клиент',uei:'T003',phones:[]}];
    journalTestProcedures=[{id:'smoke-journal-service',name:'Окраска',workplaces:[{workplaceId:'smoke-day-a'}]}];
    journalTestRecords=[{id:'smoke-keyboard-record',workplaceId:'smoke-day-a',date:'2026-01-05',from:'10:00',to:'11:00',
      person:{key:'smoke-journal-person',name:'Тестовый клиент'},procedures:[{id:'smoke-journal-service',name:'Окраска',cost:9000}],
      consumablesNote:'Примечание исторического рецепта',consumableTemplates:[{procedureId:'smoke-journal-service',groups:Array.from({length:14},(_,index)=>({name:index%2?'Длина':'Корни',items:[{itemId:'smoke-stock-b',quantity:10+index,unit:'мл'},{itemId:'smoke-stock-a',quantity:20+index,unit:'г'}]}))}]}];
    const original=JSON.stringify(journalTestRecords),stockBefore=JSON.stringify(smokeStock);
    const engines=[['chromium',browser]];
    if(process.argv.includes('--record-keyboard-webkit')){const {webkit}=await import('playwright');engines.push(['webkit',await webkit.launch()]);}
    for(const [name,engine] of engines){
      const pg=await engine.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true,
        userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'});
      const failures=[],writes=[];
      pg.on('pageerror',error=>failures.push(error.message));
      await installLocalUuid(pg);
      await pg.addInitScript(()=>{
        localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token');
        // Real browser layout remains 844px; deliver WebKit's keyboard
        // resize and transient pan signals without changing that layout.
        const visual=window.visualViewport;
        window.__keyboardViewport=(height,top=0)=>{
          Object.defineProperty(visual,'height',{configurable:true,value:height});
          Object.defineProperty(visual,'offsetTop',{configurable:true,value:top});
          visual.dispatchEvent(new Event('resize'));visual.dispatchEvent(new Event('scroll'));
        };
      });
      await pg.route('**/*',route=>{
        if(/\/(consumables|inventory\/movements)(?:\?|$)/.test(route.request().url())&&['PUT','POST','DELETE'].includes(route.request().method()))writes.push(route.request().url());
        return routeFixture(route);
      });
      await pg.goto(target,{waitUntil:'domcontentloaded'});
      const shell=pg.locator('[data-v2-app].v2-app--workspace');await shell.waitFor({timeout:30000});
      await pg.locator('[data-v2-workspace-surface]').waitFor({state:'attached',timeout:20000});
      for(const node of (await pg.locator('[data-modal][data-v2-layer-kind="top"]').all()).reverse())await node.evaluate(n=>n.v2Close?.());
      if(!await pg.locator('[data-journal-view]').first().isVisible()){
        const edge=shell.locator('[data-v2-edge-swipe].is-active');
        if(!await shell.evaluate(n=>n.classList.contains('is-deck-open'))){
          for(let attempt=0;attempt<3;attempt++){
            await edge.waitFor({state:'visible',timeout:20000});const box=await edge.boundingBox(),x=box.x+Math.min(8,box.width/2),y=box.y+box.height/2;
            await pg.mouse.move(x,y);await pg.mouse.down();await pg.mouse.move(x+240,y,{steps:12});await pg.mouse.up();
            try{await pg.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-deck-open'),null,{timeout:2000});break}catch(e){if(attempt===2)throw e}
          }
        }
        await shell.locator('[data-v2-root-item="journal"]').click({timeout:20000});
      }
      await pg.locator('[data-journal-view]').first().waitFor({state:'attached',timeout:20000}).catch(async cause=>{throw Error('Journal fixture failed: '+(await pg.locator('[data-v2-app]').innerText()).slice(0,800)+'; '+cause.message)});
      await pg.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
      await pg.locator('[data-journal-timeline-host] [data-time-usage="smoke-keyboard-record"]').click({timeout:30000});
      await pg.locator('.record-view-q [data-record-view-consumables]').click();
      const q=pg.locator('.record-consumption-q'),header=q.locator('[data-v2-q-header]'),body=q.locator('[data-v2-q-body]');
      await q.waitFor();await q.locator('[data-record-consumption-action]').click();
      const last=q.locator('[data-record-consumption-quantity="0:13:1"]'),previous=q.locator('[data-record-consumption-quantity="0:13:0"]');
      await last.waitFor({state:'attached'});
      await pg.waitForFunction(()=>{const q=document.querySelector('.record-consumption-q'),r=q?.getBoundingClientRect();return r&&Math.abs(r.right-innerWidth)<=1});
      const snapshot=()=>q.evaluate(node=>{
        const area=node.querySelector('[data-v2-q-body]'),h=node.querySelector('[data-v2-q-header]');
        const field=node.querySelector('[data-record-consumption-quantity="0:13:1"]'),r=field.getBoundingClientRect();
        return {q:node.getBoundingClientRect().toJSON(),header:h.getBoundingClientRect().toJSON(),body:area.getBoundingClientRect().toJSON(),scroll:area.scrollTop,
          outer:node.scrollTop,document:window.scrollY,field:r.toJSON(),active:document.activeElement?.dataset.recordConsumptionQuantity||'',inset:parseFloat(document.documentElement.style.getPropertyValue('--ui-keyboard-inset'))||0};
      });
      await body.evaluate(node=>{node.scrollTop=node.scrollHeight});
      const before=await snapshot();
      assert.ok(before.scroll>500&&before.field.bottom>520,'Tall historical recipe lower row starts near keyboard area '+JSON.stringify(before));
      await pg.screenshot({path:'record-keyboard-before-'+name+'.jpg',type:'jpeg',quality:70,animations:'disabled'});
      await pg.evaluate(()=>{window.__recordFocusAt=[];document.addEventListener('focusin',(event)=>{if(event.target.matches('[data-record-consumption-quantity]'))window.__recordFocusAt.push({key:event.target.dataset.recordConsumptionQuantity,bottom:event.target.getBoundingClientRect().bottom});},true);});
      await last.tap();
      assert.equal(await last.evaluate(node=>node===document.activeElement),true,'Real touch focuses actual gram field');
      const tapped=await pg.evaluate(()=>window.__recordFocusAt.at(-1));
      assert.ok(tapped.bottom<=448,'Low last row revealed in body before native focus '+JSON.stringify(tapped));
      await pg.evaluate(()=>window.__keyboardViewport(460,140));
      await pg.waitForFunction(()=>document.documentElement.classList.contains('keyboard-open'));
      await pg.waitForFunction(()=>{const r=document.querySelector('[data-record-consumption-quantity="0:13:1"]').getBoundingClientRect();return r.bottom<=458&&r.top>160});
      const after=await snapshot();
      assert.ok(Math.abs(after.q.top-before.q.top)<1&&Math.abs(after.q.bottom-before.q.bottom)<1&&Math.abs(after.header.top-before.header.top)<1,'Physical sheet and title remain fixed '+JSON.stringify({before,after}));
      assert.equal(after.document,0);assert.equal(after.outer,0);
      assert.equal(after.inset,384);assert.ok(after.field.bottom<=460&&after.field.top>=after.body.top);
      await last.fill('71');
      await pg.screenshot({path:'record-keyboard-after-'+name+'.jpg',type:'jpeg',quality:70,animations:'disabled'});
      assert.equal(await last.inputValue(),'71');
      assert.equal(await last.evaluate(node=>node===document.activeElement),true);
      const typed=await snapshot();
      // WebKit can make a small native in-body adjustment on fill. The
      // actual failure is a jump of the paper/header or loss of the row.
      console.log('Record gram input local scroll adjustment '+name+': '+(typed.scroll-after.scroll)+'px');
      assert.ok(typed.scroll>500&&Math.abs(typed.scroll-after.scroll)<=12&&
        Math.abs(typed.header.top-before.header.top)<1&&typed.outer===0&&typed.document===0&&
        typed.field.top>=typed.body.top&&typed.field.bottom<=460,
        'Typing keeps the same lower recipe, fixed header, and field above keyboard '+JSON.stringify({after,typed}));
      await previous.tap();await previous.fill('72');
      assert.equal(await previous.evaluate(node=>node===document.activeElement),true);
      assert.equal(await last.inputValue(),'71');
      // Native keyboard next/previous is a focus transition without a tap.
      await last.focus();await pg.waitForFunction(()=>document.activeElement?.dataset.recordConsumptionQuantity==='0:13:1');
      await previous.focus();await pg.waitForFunction(()=>document.activeElement?.dataset.recordConsumptionQuantity==='0:13:0');
      await pg.evaluate(()=>window.__keyboardViewport(844,0));await pg.waitForTimeout(100);
      await pg.evaluate(()=>window.__keyboardViewport(460,80));await pg.waitForFunction(()=>document.documentElement.classList.contains('keyboard-open'));
      const during=await snapshot();
      assert.ok(Math.abs(during.header.top-before.header.top)<1,'Transient focus rebound does not move title');
      // Close keyboard, then continue adding a row and using the product
      // picker at a lower recipe without resetting the body's scroll.
      await previous.blur();await pg.evaluate(()=>window.__keyboardViewport(844,0));
      await pg.waitForFunction(()=>!document.documentElement.classList.contains('keyboard-open'));
      const add=q.locator('[data-record-consumption-pick="0:13"]');await add.scrollIntoViewIfNeeded();
      const position=await body.evaluate(node=>node.scrollTop);assert.ok(position>500);
      await add.tap();
      assert.equal(await q.locator('[data-record-consumption-replace="0:13:2"]').count(),1);
      assert.ok(await body.evaluate(node=>node.scrollTop)>500,'Group add preserves lower recipe scroll');
      await q.locator('[data-record-consumption-replace="0:13:2"]').tap();
      const chooser=q.locator('[data-record-consumption-chooser]'),query=chooser.locator('[data-record-consumption-search]');
      await query.waitFor();await query.tap();await pg.evaluate(()=>window.__keyboardViewport(460,80));await query.fill('краситель');
      const pickerBounds=await chooser.boundingBox(),headerBounds=await header.boundingBox();assert.ok(pickerBounds&&headerBounds&&pickerBounds.y>=headerBounds.y+headerBounds.height-1&&pickerBounds.y+pickerBounds.height<=460,'Product picker fits below fixed header and above keyboard '+JSON.stringify({pickerBounds,headerBounds}));
      await pg.screenshot({path:'record-keyboard-picker-'+name+'.jpg',type:'jpeg',quality:70,animations:'disabled'});
      await pg.evaluate(()=>{document.activeElement.blur();window.__keyboardViewport(844,0)});
      await q.locator('[data-v2-q-header] [data-v2-z-dismiss]').tap();
      await q.waitFor({state:'detached'});
      assert.deepEqual(writes,[]);assert.equal(JSON.stringify(journalTestRecords),original);assert.equal(JSON.stringify(smokeStock),stockBefore);
      assert.deepEqual(failures,[]);
      await pg.close();if(engine!==browser)await engine.close();
      console.log('PASS: historical Record long recipe, native touch, stationary keyboard Q, adjacent grams, lower group add and product picker '+name);
    }
    await browser.close();process.exit(0);
  }

  // Packing uses the actual shared Record expense editor in draft-only mode.
  {
    packingFixture=true;
    const previousPackingPeople=journalTestPeople,previousPackingRecords=journalTestRecords,previousPackingPlaces=journalWorkplaces,previousPackingProcedures=journalTestProcedures,previousPackingRegistrySource=registrySource,previousPackingRegistryOverride=registryOverride;
    journalTestPeople=[{key:'smoke-movement-person',name:'Тестовый клиент',uei:'T003',phones:[]},{key:'packing-linked-person',name:'Связанный клиент',uei:'T003',phones:[]},{key:'packing-new-person',name:'Новый клиент',uei:'T004',phones:[]}];
    registrySource=journalTestPeople;registryOverride={relations:{'person:smoke-movement-person':'T003','person:packing-linked-person':'T003','person:packing-new-person':'T004'},entities:{T003:{uei:'T003',owner:{type:'person',id:'smoke-movement-person'},members:['person:smoke-movement-person','person:packing-linked-person'],history:[],reserved:true},T004:{uei:'T004',owner:{type:'person',id:'packing-new-person'},members:['person:packing-new-person'],history:[],reserved:true}},revoked:[]};
    journalWorkplaces=[{key:'packing-space-a',name:'Анапа',from:'10:00',to:'18:00'},{key:'packing-space-b',name:'Москва',from:'10:00',to:'18:00'}];
    journalTestProcedures=[{id:'smoke-movement-procedure',name:'Тестовая процедура',workplaces:[{workplaceId:'packing-space-a'}]},{id:'packing-b-service',name:'Московская услуга',workplaces:[{workplaceId:'packing-space-b'}]},{id:'packing-overlap',name:'Общая услуга',workplaces:[{workplaceId:'packing-space-a'},{workplaceId:'packing-space-b'}]}];
    journalTestRecords=[
      {id:'smoke-linked-old',workplaceId:'packing-space-a',date:'2025-12-01',from:'10:00',to:'11:00',person:{key:'packing-linked-person',name:'Связанный клиент'},procedures:[{id:'smoke-movement-procedure',name:'Тестовая процедура'}],consumableTemplates:[{procedureId:'smoke-movement-procedure',groups:[{name:'Предыдущая',items:[{itemId:'smoke-stock-a',quantity:25,unit:'г'}]}]}]},
      {id:'smoke-packing-visit',workplaceId:'packing-space-a',date:'2027-12-29',from:'10:00',to:'11:00',person:{key:'smoke-movement-person',name:'Тестовый клиент'},procedures:[{id:'smoke-movement-procedure',name:'Тестовая процедура'}],consumableTemplates:[{procedureId:'smoke-movement-procedure',groups:[{name:'Будущая',items:[{itemId:'smoke-stock-a',quantity:99,unit:'г'}]}]}]},
      {id:'smoke-past-other-space',workplaceId:'packing-space-b',date:'2026-12-01',from:'10:00',to:'11:00',person:{key:'smoke-movement-person',name:'Тестовый клиент'},procedures:[{id:'packing-b-service',name:'Московская услуга'},{id:'packing-historical-only',name:'Старая процедура'}],consumableTemplates:[{procedureId:'packing-b-service',groups:[{name:'Другая услуга',items:[{itemId:'smoke-stock-a',quantity:80,unit:'г'}]}]},{procedureId:'packing-historical-only',groups:[{name:'Архив',items:[{itemId:'smoke-stock-a',quantity:10,unit:'г'}]}]}]},
    ];
    const packingDye=smokeStock.items.find(i=>i.itemId==='smoke-stock-a'),originalPackingDye=JSON.parse(JSON.stringify(packingDye));
    const liquid={itemId:'smoke-packing-liquid',shortName:'Жид-6V',name:'Полное название жидкого красителя',catalogName:'Название из каталога',code:'PACK-LIQUID',manufacturer:'Тест',position:3,balance:0,unit:'г',consumeUnit:'г',receiptUnit:'шт.',grossWeight:107,tareWeight:20,locationBalances:[]};smokeStock.items.push(liquid);
    const chooseStorage=async(pg,value)=>{
      await pg.locator('[data-packing-storage]').click();
      await pg.locator('[data-packing-storage-choice="'+value+'"]').click();
    };
    const screenshot=async(pg,label,width,selector='[data-packing-editor]')=>{
      await pg.waitForFunction(selector=>{const el=document.querySelector(selector);const r=el?.closest('.v2-layer--standard')?.getBoundingClientRect();return r&&Math.abs(r.right-innerWidth)<=1},selector);
      await pg.screenshot({path:'packing-'+label+'-'+width+'.jpg',type:'jpeg',quality:65,animations:'disabled'});
    };
    for(const viewport of [{width:1280,height:900},{width:390,height:844},{width:320,height:844}]){
      packingPlans=[];packingWriteViolations=[];
      const pg=await browser.newPage({serviceWorkers:'block',viewport});
      const width=viewport.width;
      // Same recipe in grams on a stock card accounted in pieces (Кр-6V case).
      if(width===390)Object.assign(packingDye,{unit:'шт.',consumeUnit:'г',balance:2,conversionRules:[{unit:'г',stockPerUnit:1/60}],locationBalances:[{locationId:'smoke-storage',balance:2,containerCount:2}]});
      const stockBefore=JSON.stringify(smokeStock);
      const packingErrors=[];
      pg.on('pageerror',e=>packingErrors.push(e.message));
      await installLocalUuid(pg);
      await pg.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
      await pg.route('**/*',routeFixture);
      await pg.goto(target,{waitUntil:'domcontentloaded'});
      const shell=pg.locator('[data-v2-app].v2-app--workspace');
      await shell.waitFor({timeout:30000});
      await pg.locator('[data-v2-workspace-surface]').waitFor({state:'attached',timeout:20000});
      if(width>=768)await shell.locator('[data-v2-root-item="inventory"]').waitFor({state:'visible',timeout:20000});
      else await shell.locator('[data-v2-edge-swipe].is-active').waitFor({state:'visible',timeout:20000});
      const welcome=pg.locator('[data-modal][data-v2-layer-kind="top"]');
      for(const node of (await welcome.all()).reverse())await node.evaluate(n=>n.v2Close?.());
      if(width<768){
        const edge=shell.locator('[data-v2-edge-swipe].is-active');
        for(let attempt=0;attempt<3;attempt++){
          if(await shell.evaluate(n=>n.classList.contains('is-deck-open')))break;
          await edge.waitFor({state:'visible'});
          const box=await edge.boundingBox(),x=box.x+Math.min(8,box.width/2),y=box.y+box.height/2;
          await pg.mouse.move(x,y);await pg.mouse.down();await pg.mouse.move(x+Math.min(240,width-x-12),y,{steps:12});await pg.mouse.up();
          try{await pg.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-deck-open'),null,{timeout:2000});break}catch(e){if(attempt===2)throw e}
        }
      }
      const sentinel=shell.locator('[data-v2-secondary-item="packing"]');
      if(!await sentinel.isVisible())await shell.locator('[data-v2-root-item="inventory"]').click();
      await sentinel.click();
      await pg.getByText('Планы не найдены',{exact:true}).waitFor();
      await pg.locator('[data-packing-new]:visible').click();
      const editor=pg.locator('[data-packing-editor]');
      await editor.waitFor();
      assert.equal(await pg.locator('[data-packing-save]').evaluate(node=>Boolean(node.closest('[data-v2-q-header]'))),true);
      assert.equal(await editor.locator('[name="packingFrom"],[name="packingTo"],[name="packingProcedure"],[name="packingWorkplace"],[name="packingStorage"]').count(),0);
      assert.equal(await editor.locator('[data-packing-add-client]').isDisabled(),false);
      // Wait until the Q slide-in is actually within the viewport, then take all
      // coordinates together in one layout read (not during three animation frames).
      await pg.waitForFunction(()=>{const n=document.querySelector('[data-packing-save]');if(!n)return false;const r=n.getBoundingClientRect();return r.left>=0&&r.right<=window.innerWidth+1;});
      const {saveBox,storageBox,toolbarBox}=await pg.locator('[data-packing-save]').evaluate(node=>{const box=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};return {saveBox:box(node),storageBox:box(node.parentElement.querySelector('[data-packing-storage]')),toolbarBox:box(node.parentElement)}});
      assert.ok(storageBox&&saveBox&&storageBox.x+storageBox.width<=saveBox.x+1&&Math.abs(storageBox.y+storageBox.height/2-saveBox.y-saveBox.height/2)<=2,'Warehouse left of Apply on the same second header row '+width+': '+JSON.stringify({saveBox,storageBox}));
      assert.equal(await pg.locator('[data-packing-storage]').evaluate(node=>Boolean(node.closest('[data-v2-q-header]'))),true);
      if(width<768){
        assert.ok(saveBox.width>=85&&saveBox.width<=140&&Math.abs(toolbarBox.x+toolbarBox.width-saveBox.x-saveBox.width)<=2&&Math.abs(storageBox.x-toolbarBox.x)<=2,'Compact right-aligned Apply and left-edge warehouse '+width+': '+JSON.stringify({saveBox,storageBox,toolbarBox}));
      }
      await screenshot(pg,'empty',width);
      await editor.locator('[name="packingName"]').fill('Анапа - тест');
      await editor.locator('[data-packing-add-client]').click();
      const picker=pg.locator('[data-packing-client-picker]');
      await picker.waitFor();
      assert.equal(await pg.locator('[name="packingProcedure"]').count(),0);
      const query=picker.locator('[data-packing-client-search]');
      await query.fill('T003');
      await picker.locator('[data-packing-person-check="smoke-movement-person"]').check();
      await query.fill('Новый');
      await picker.locator('[data-packing-person-check="packing-new-person"]').check();
      await query.fill('');
      assert.match(await picker.locator('[data-packing-client-picker-count]').innerText(),/2 \/ 2/);
      if(width===390)await pg.screenshot({path:'packing-client-picker-'+width+'.jpg',type:'jpeg',quality:65,animations:'disabled'});
      await pg.locator('[data-packing-confirm-people]:visible').click();
      await editor.locator('[data-packing-client-row]').first().waitFor();
      assert.equal(await editor.locator('[data-packing-client-row]').count(),2);
      assert.match(await editor.locator('[data-packing-totals]').innerText(),/90 г/);
      assert.match(await editor.locator('[data-packing-client-row]').filter({hasText:'Тестовый клиент'}).innerText(),/Московская услуга.*Старая процедура/);
      await chooseStorage(pg,'smoke-storage');
      assert.equal(await editor.locator('[data-packing-collect="smoke-stock-a"]').textContent(),'0 г','Existing destination stock reduces required packing');
      await chooseStorage(pg,'');
      assert.equal(await editor.locator('[data-packing-collect="smoke-stock-a"]').textContent(),'90 г');
      await chooseStorage(pg,'primary');
      assert.equal(await editor.locator('[data-packing-collect="smoke-stock-a"]').textContent(),'90 г');
      assert.equal(await editor.locator('[data-packing-client-row]').filter({hasText:'Новый клиент'}).getByText('Рецепта пока нет',{exact:true}).count(),1);
      assert.equal(await editor.locator('[data-packing-totals]').getByText(/рецепт не рассчитан/i).count(),0);
      await pg.locator('[data-packing-save]:visible').click();
      await pg.locator('[data-packing-open]').waitFor();
      assert.equal(packingPlans.length,1);assert.equal(packingPlans[0].from,null);assert.equal(packingPlans[0].to,null);assert.equal(packingPlans[0].workplaceId,null);assert.equal(packingPlans[0].storageLocationId,'primary');
      const old=packingPlans[0].clients.find(c=>c.personKey==='smoke-movement-person');
      assert.equal(old.recipeRecordId,'smoke-past-other-space');
      assert.deepEqual(old.recipeItems.map(i=>i.groupName),['Другая услуга']);
      assert.equal(packingPlans[0].clients.find(c=>c.procedureId==='packing-historical-only').recipeItems[0].quantity,10);
      const placeholder=packingPlans[0].clients.find(c=>c.personKey==='packing-new-person');
      assert.equal(placeholder.procedureId,'');assert.equal(placeholder.recipeItems.length,0);
      assert.ok(packingPlans[0].clients.every(c=>!c.recordId));
      await pg.locator('[data-packing-open]').click();await editor.waitFor();
      assert.equal(await pg.locator('[data-packing-storage]').getAttribute('aria-label'),'Склад назначения: Не распределено');
      const openClient=async name=>editor.locator('[data-packing-client-row]').filter({hasText:name}).locator('[data-packing-client-expenses]').click();
      const recipeEditor=pg.locator('[data-record-consumption-services]');
      await openClient('Тестовый клиент');
      assert.equal(await pg.locator('[data-packing-recipe-date]').count(),3,'All past dates, including another space and linked contact, no future');
      await pg.locator('[data-packing-recipe-date="smoke-linked-old"]').click();
      await recipeEditor.waitFor();
      assert.equal(await recipeEditor.locator('[data-record-consumption-name="0:0"]').inputValue(),'Предыдущая');
      await pg.locator('[data-record-consumption-action]:visible').click();await recipeEditor.waitFor({state:'detached'});
      assert.match(await editor.locator('[data-packing-totals]').innerText(),/25 г/);
      await openClient('Тестовый клиент');
      await pg.locator('[data-packing-recipe-date="smoke-recipe-record"]').click();await recipeEditor.waitFor();
      assert.equal(await recipeEditor.locator('[data-record-consumption-name="0:0"]').inputValue(),'Корни');
      assert.equal(await recipeEditor.locator('[data-record-consumption-name="0:1"]').inputValue(),'Своя формула');
      assert.equal(await pg.locator('[data-record-expense-visibility]:visible').count(),0);
      assert.equal(await pg.locator('[data-record-expense-note]').count(),0,'Plan-only editor has no unpersisted note field');
      assert.equal(await recipeEditor.getByText('Московская услуга',{exact:true}).count(),1);
      assert.equal(await pg.locator('[data-record-consumption-history]:visible').count(),0);
      await screenshot(pg,'history-editor',width,'[data-record-consumption-services]');
      await recipeEditor.locator('[data-record-consumption-quantity="0:0:0"]').fill('15');
      await pg.locator('[data-record-consumption-action]:visible').click();await recipeEditor.waitFor({state:'detached'});
      assert.match(await editor.locator('[data-packing-totals]').innerText(),/35 г/);
      const addRecipeItem=async(si,gi,quantity)=>{
        await recipeEditor.locator('[data-record-consumption-pick="'+si+':'+gi+'"]').click();
        await recipeEditor.locator('[data-record-consumption-replace="'+si+':'+gi+':0"]').click();
        await pg.locator('[data-record-consumption-search]').fill('Тестовый краситель');
        await pg.locator('[data-record-consumption-choice="smoke-stock-a"]').click();
        await recipeEditor.locator('[data-record-consumption-quantity="'+si+':'+gi+':0"]').fill(String(quantity));
      };
      await openClient('Новый клиент');await recipeEditor.waitFor();
      assert.equal(await recipeEditor.locator('[data-record-consumption-quantity]').count(),0);
      assert.equal(await recipeEditor.getByText('Московская услуга',{exact:true}).count(),1);
      await screenshot(pg,'empty-history-editor',width,'[data-record-consumption-services]');
      await recipeEditor.locator('[data-record-consumption-add="0"]').click();
      await recipeEditor.locator('[data-record-consumption-name="0:0"]').fill('Корни');
      await addRecipeItem(0,0,5);
      await screenshot(pg,'manual-editor',width,'[data-record-consumption-services]');
      await pg.locator('[data-record-consumption-action]:visible').click();await recipeEditor.waitFor({state:'detached'});
      assert.match(await editor.locator('[data-packing-totals]').innerText(),/40 г/);
      const chooseProduct=async(id,query)=>{await editor.locator('button[data-packing-add-extra]').click();assert.equal(await pg.locator('[data-ui-selector] [data-ui-select-option] small').count(),0,'Short names only, identifier search hidden');await pg.locator('[data-ui-selector-search]').fill(query);await pg.locator('[data-ui-selector] [data-ui-select-option][data-value="'+id+'"]').click();};
      await chooseProduct('smoke-stock-a','CHI-BL');
      await chooseProduct('smoke-packing-liquid','PACK-LIQUID');
      assert.deepEqual(await editor.locator('[data-packing-replace-product]').evaluateAll(nodes=>nodes.map(n=>n.dataset.packingReplaceProduct)),['smoke-stock-a','smoke-packing-liquid'],'Manual warehouse position, not alphabetic product name');
      await editor.locator('[data-packing-remove-reserve="smoke-packing-liquid"]').click();
      const count=editor.locator('[data-packing-packed-count="smoke-stock-a"]'),loose=editor.locator('[data-packing-packed-loose="smoke-stock-a"]');
      const coverage=editor.locator('[data-packing-coverage="smoke-stock-a"]');
      assert.equal(await coverage.textContent(),'-40 г');assert.equal(await coverage.getAttribute('data-coverage-state'),'short');
      await loose.fill('20');assert.equal(await coverage.textContent(),'-20 г');assert.equal(await coverage.getAttribute('data-coverage-state'),'short');
      await loose.fill('40');assert.equal(await coverage.textContent(),'40 г');assert.equal(await coverage.getAttribute('data-coverage-state'),'exact');
      await count.fill('1');await loose.fill('45');
      assert.equal(await coverage.textContent(),'-5 г');assert.equal(await coverage.getAttribute('data-coverage-state'),'short');
      await count.fill('2');await loose.fill('80');
      assert.equal(await loose.evaluate(node=>document.activeElement===node),true);
      assert.equal(await coverage.textContent(),'60 г');assert.equal(await coverage.getAttribute('data-coverage-state'),'surplus');
      assert.equal(await editor.locator('[data-packing-collect="smoke-stock-a"]').textContent(),'40 г');
      assert.equal(await editor.locator('[data-packing-totals] thead').count(),0);
      assert.equal(await editor.locator('[data-packing-client-icon]').count(),2);
      await chooseProduct('smoke-stock-a','краситель');
      assert.equal(await editor.locator('[data-packing-total-row]').count(),1);
      assert.equal(await count.inputValue(),'2');assert.equal(await loose.inputValue(),'80');
      await count.fill('-1');
      assert.match(await editor.locator('[data-packing-error]').innerText(),/Проверьте количество взятого продукта/);
      await chooseProduct('smoke-stock-b','оксидант');
      assert.equal(await editor.locator('[data-packing-error]').isVisible(),false);
      assert.equal(await count.inputValue(),'2');
      assert.equal(await editor.locator('[data-packing-packed-count="smoke-stock-b"]').count(),0);
      await editor.locator('[data-packing-packed-loose="smoke-stock-b"]').fill('7');
      assert.equal(await editor.locator('[data-packing-coverage="smoke-stock-b"]').textContent(),'7 мл');
      for(const field of await editor.locator('[data-packing-packed-count],[data-packing-packed-loose]').all()){
        await field.scrollIntoViewIfNeeded();
        const geometry=await field.evaluate(node=>{const r=node.getBoundingClientRect(),cell=node.closest('td').getBoundingClientRect(),panel=node.closest('.v2-layer--standard').getBoundingClientRect();const hit=(x,y)=>document.elementFromPoint(x,y)===node;return {r:{left:r.left,right:r.right,top:r.top,bottom:r.bottom},cell:{left:cell.left,right:cell.right,top:cell.top,bottom:cell.bottom},panel:{left:panel.left,right:panel.right},contained:r.left>=cell.left-1&&r.right<=cell.right+1&&r.top>=cell.top-1&&r.bottom<=cell.bottom+1&&r.left>=panel.left&&r.right<=panel.right&&hit(r.left+3,r.top+3)&&hit(r.right-3,r.bottom-3)};});
        assert.ok(geometry.contained,'Packing field clipped '+width+': '+JSON.stringify(geometry));
      }
      for(const row of await editor.locator('[data-packing-total-row],[data-packing-client-row]').all()){const h=(await row.boundingBox()).height;assert.ok(h>=43&&h<=45,'Packing 44px standard row '+width+': '+h);}
      assert.equal(await editor.locator('[data-packing-product-count]').textContent(),'2 поз.');
      assert.equal(await editor.locator('[data-packing-piece-count]').textContent(),'2 шт.');
      const counters=await editor.locator('[data-packing-product-count]').evaluate(node=>{const a=node.getBoundingClientRect(),b=node.nextElementSibling.getBoundingClientRect(),r=node.parentElement.getBoundingClientRect();return {left:a.left-r.left,right:r.right-b.right}});
      assert.ok(Math.abs(counters.left)<=2&&Math.abs(counters.right)<=2,'Counters on opposite edges '+width+': '+JSON.stringify(counters));
      const drag=editor.locator('tr[data-reorder-id="smoke-stock-b"] [data-reorder-handle]');
      const drop=editor.locator('tr[data-reorder-id="smoke-stock-a"] [data-reorder-handle]');
      await drag.scrollIntoViewIfNeeded();await drop.scrollIntoViewIfNeeded();
      const from=await drag.boundingBox(),to=await drop.boundingBox();
      await pg.mouse.move(from.x+from.width/2,from.y+from.height/2);await pg.mouse.down();await pg.mouse.move(to.x+to.width/2,to.y+3,{steps:10});await pg.mouse.up();
      assert.deepEqual(await editor.locator('[data-packing-total-row]').evaluateAll(nodes=>nodes.map(n=>n.dataset.reorderId)),['smoke-stock-b','smoke-stock-a']);
      if(width===390){
        const sticky=await editor.evaluate(root=>{
          const body=root.closest('[data-v2-q-body]'),sections=[...root.querySelectorAll('[data-q-sticky-section]')];
          const headers=sections.map(s=>s.querySelector('[data-q-sticky-section-heading]'));
          const clones=[];for(const section of sections){const tbody=section.querySelector('tbody'),row=tbody.firstElementChild;for(let i=0;i<20;i++){const copy=row.cloneNode(true);tbody.append(copy);clones.push(copy);}}
          const top=()=>body.getBoundingClientRect().top;
          body.scrollTop=0;const gap=sections[1].getBoundingClientRect().top-sections[0].getBoundingClientRect().bottom;
          body.scrollTop+=sections[0].getBoundingClientRect().top-top()+60;
          const clientsTop=headers[0].getBoundingClientRect().top-top();
          body.scrollTop+=sections[1].getBoundingClientRect().top-top()+60;
          const productsTop=headers[1].getBoundingClientRect().top-top(),previousBottom=headers[0].getBoundingClientRect().bottom-top();
          clones.forEach(n=>n.remove());body.scrollTop=0;
          return {gap,clientsTop,productsTop,previousBottom};
        });
        assert.ok(sticky.gap>=8&&Math.abs(sticky.clientsTop)<=2&&Math.abs(sticky.productsTop)<=2&&sticky.previousBottom<=2,'Section heading sticks and yields to next section '+JSON.stringify(sticky));
      }
      await screenshot(pg,'two-products',width);
      await loose.blur();
      await pg.locator('[data-packing-save]:visible').click();await pg.locator('[data-packing-open]').waitFor();
      assert.equal(packingPlans.length,1);assert.equal(packingPlans[0].clients.length,2);
      assert.equal(packingPlans[0].clients.find(c=>c.personKey==='smoke-movement-person').recipeItems[0].quantity,15);
      assert.equal(packingPlans[0].clients.find(c=>c.personKey==='packing-new-person').recipeItems[0].groupName,'Корни');
      assert.equal(packingPlans[0].extras.length,0);
      assert.deepEqual(packingPlans[0].packed,[{itemId:'smoke-stock-b',quantity:7,unit:'мл'},{itemId:'smoke-stock-a',quantity:2,unit:'шт.'},{itemId:'smoke-stock-a',quantity:80,unit:'г'}]);
      assert.equal(previewRecords()[0].consumableTemplates[0].groups[0].items[0].quantity,10,'Historical recipe remains unchanged');
      await pg.locator('[data-packing-open]').click();await editor.waitFor();
      assert.equal(await editor.locator('[data-packing-packed-count="smoke-stock-a"]').inputValue(),'2');
      assert.equal(await editor.locator('[data-packing-packed-loose="smoke-stock-a"]').inputValue(),'80');
      assert.equal(await editor.locator('[data-packing-coverage="smoke-stock-a"]').textContent(),'60 г');
      assert.deepEqual(await editor.locator('[data-packing-total-row]').evaluateAll(nodes=>nodes.map(n=>n.dataset.reorderId)),['smoke-stock-b','smoke-stock-a'],'Plan custom order persists');
      const header=await pg.locator('[data-packing-delete]').evaluate(node=>{const row=node.parentElement;const a=row.querySelector('[data-packing-storage]').getBoundingClientRect(),s=row.querySelector('[data-packing-save]').getBoundingClientRect(),d=node.getBoundingClientRect(),r=row.getBoundingClientRect();return {left:a.left-r.left,right:r.right-d.right,buttonWidth:s.width,order:s.right<=d.left+1,color:getComputedStyle(node).color,svg:!!node.querySelector('svg')}});
      assert.ok(header.order&&header.svg&&header.color==='rgb(255, 17, 17)'&&Math.abs(header.left)<=2&&Math.abs(header.right)<=2,'Left warehouse, right Apply and red delete '+width+': '+JSON.stringify(header));
      await editor.locator('[data-packing-remove-reserve="smoke-stock-b"]').click();
      assert.equal(await editor.locator('[data-packing-total-row]').count(),1);
      await screenshot(pg,'aggregate',width);
      assert.equal(await editor.locator('[data-packing-client-row]').count(),2);
      await editor.locator('[data-packing-replace-product="smoke-stock-a"]').click();
      assert.equal(await pg.locator('[data-ui-selector] [data-ui-select-option] small').count(),0);
      await pg.locator('[data-ui-selector-search]').fill('PACK-LIQUID');
      const replacement=pg.locator('[data-ui-selector] [data-ui-select-option][data-value="smoke-packing-liquid"]');
      assert.equal((await replacement.innerText()).trim(),'Жид-6V');
      await replacement.click();
      assert.equal(await editor.locator('[data-packing-replace-product="smoke-stock-a"]').count(),0);
      assert.equal(await editor.locator('[data-packing-collect="smoke-packing-liquid"]').textContent(),'40 г');
      assert.equal(await editor.locator('[data-packing-coverage="smoke-packing-liquid"]').textContent(),'-40 г');
      assert.equal(await editor.locator('[data-packing-packed-count="smoke-packing-liquid"]').inputValue(),'');
      await editor.locator('[data-packing-packed-loose="smoke-packing-liquid"]').fill('40');
      assert.equal(await editor.locator('[data-packing-coverage="smoke-packing-liquid"]').getAttribute('data-coverage-state'),'exact');
      await pg.locator('[data-packing-save]:visible').click();await pg.locator('[data-packing-open]').waitFor();
      assert.ok(packingPlans[0].clients.every(c=>c.recipeItems.every(i=>i.itemId==='smoke-packing-liquid')));
      assert.equal(packingPlans[0].clients.find(c=>c.personKey==='smoke-movement-person').recipeItems[0].groupName,'Корни');
      assert.deepEqual(packingPlans[0].packed,[{itemId:'smoke-packing-liquid',quantity:40,unit:'г'}]);
      assert.equal(previewRecords()[0].consumableTemplates[0].groups[0].items[0].itemId,'smoke-stock-a');
      await pg.locator('[data-packing-open]').click();await editor.waitFor();
      assert.equal(await editor.locator('[data-packing-packed-loose="smoke-packing-liquid"]').inputValue(),'40');
      await editor.locator('[data-packing-remove-reserve="smoke-packing-liquid"]').click();
      assert.equal(await editor.locator('[data-packing-total-row]').count(),0,'Forecast product may be removed');
      assert.equal(await editor.locator('[data-packing-client-row]').count(),2);
      assert.equal(await editor.locator('[data-packing-product-count]').textContent(),'0 поз.');
      await pg.locator('[data-packing-save]:visible').click();await pg.locator('[data-packing-open]').waitFor();
      await pg.locator('[data-packing-open]').click();await editor.waitFor();
      assert.equal(await editor.locator('[data-packing-total-row]').count(),0);
      assert.equal(previewRecords()[0].consumableTemplates[0].groups[0].items[0].itemId,'smoke-stock-a');
      pg.once('dialog',d=>d.dismiss());await pg.locator('[data-packing-delete]').click();assert.equal(packingPlans.length,1);
      pg.once('dialog',d=>d.accept());await pg.locator('[data-packing-delete]').click();await pg.getByText('Планы не найдены',{exact:true}).waitFor();
      assert.equal(packingPlans.length,0);assert.equal(JSON.stringify(smokeStock),stockBefore);
      assert.deepEqual(packingWriteViolations,[],'No actual record or warehouse write');
      assert.deepEqual(packingErrors,[]);
      await pg.close();
      Object.assign(packingDye,originalPackingDye);
      console.log('PASS: Packing client list, all-workplace date selection, destination header picker, no-history/manual shared editor, compact two-field packing, coverage, product replacement, short labels and no actual mutation '+width+'px');
    }
    smokeStock.items.splice(smokeStock.items.indexOf(liquid),1);
    journalTestPeople=previousPackingPeople;journalTestRecords=previousPackingRecords;journalWorkplaces=previousPackingPlaces;journalTestProcedures=previousPackingProcedures;registrySource=previousPackingRegistrySource;registryOverride=previousPackingRegistryOverride;packingFixture=false;packingPlans=[];
    if(process.argv.includes('--packing-only')){await browser.close();process.exit(0)}
  }

  await page.route('**/*',routeFixture);
  await page.goto(target,{waitUntil:'domcontentloaded',timeout:60000});
  await page.locator('#app').getByText('Вход в Кабинет',{exact:true}).waitFor({timeout:30000});
  console.log('PASS: preview login rendered');
  await page.evaluate(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await page.locator('[data-v2-app].v2-app--workspace').waitFor({timeout:30000});
  await page.locator('[data-v2-workspace-surface]').waitFor({state:'attached',timeout:10000});
  assert.equal(await page.locator('[data-workspace-load-error]').count(),0);
  const shell=page.locator('.v2-app--workspace');
  const sidebar=shell.locator('[data-v2-desktop-calendar]');
  const navigation=shell.locator('[data-v2-fe]');
  await sidebar.locator('.calendar__grid').waitFor({state:'visible'});
  assert.equal(await sidebar.getAttribute('aria-busy'),'true','Dates exist before server response');
  assert.equal(await sidebar.evaluate(node=>node.inert),true,'Loading dates do not accept actions');
  assert.equal(await navigation.isVisible(),false,'F must not appear at an incorrect initial position');
  const separator=await shell.locator('[data-v2-header]').evaluate(node=>({
    start:parseFloat(getComputedStyle(node,'::after').insetInlineStart),
    width:parseFloat(getComputedStyle(node.closest('[data-v2-app]')).getPropertyValue('--v2-desktop-sidebar-width')),
    background:getComputedStyle(node).borderBottomColor,
    end:parseFloat(getComputedStyle(node,'::after').insetInlineEnd),
  }));
  assert.equal(separator.start,separator.width,'Separator starts at F boundary');
  assert.equal(separator.end,0);
  assert.equal(separator.background,'rgba(0, 0, 0, 0)','No full-width header border');
  releaseOperational();
  await navigation.waitFor({state:'visible'});
  assert.equal(await sidebar.getAttribute('aria-busy'),null);
  assert.equal(await sidebar.evaluate(node=>node.inert),false);
  const sidebarBounds=await sidebar.boundingBox();
  const navBounds=await navigation.boundingBox();
  assert.ok(navBounds.y>=sidebarBounds.y+sidebarBounds.height-1,'F follows the fully rendered calendar');
  console.log('PASS: Desktop dates before hydration, stable first F reveal and H-only divider');
  const surface=page.locator('[data-v2-front]>[data-v2-z]');
  const geometry=()=>surface.evaluate(node=>({background:getComputedStyle(node).backgroundColor,radius:getComputedStyle(node).borderTopLeftRadius}));
  await shell.locator('[data-v2-root-item="journal"]').waitFor({state:'attached'});
  assert.equal(await shell.getAttribute('data-v2-desktop-surface'),'journal');
  const journalBody=surface.locator(':scope > [data-v2-z-body]');
  assert.equal(await journalBody.evaluate(node=>getComputedStyle(node).borderTopLeftRadius),'34px','Journal retains full Z body');
  assert.equal((await geometry()).background,'rgb(47, 51, 56)','Journal controls on H');
  assert.equal(await shell.locator('[data-v2-root-item="profile"]').count(),0,'Desktop F excludes Profile');
  // Owner-approved Desktop header; do not restore the retired F entry.
  assert.equal(await shell.locator('[data-v2-root-item="workplaces"]').count(),0,'Desktop F excludes workplaces');
  assert.equal(await shell.locator('[data-desktop-profile]').isVisible(),true,'Profile in right toolbar');
  const workplaces= shell.locator('[data-v2-header] [data-desktop-workplaces]');
  assert.equal(await workplaces.count(),1,'One workplace control in Header');
  assert.equal(await workplaces.isVisible(),true,'Desktop workplaces accessible in Header');
  await workplaces.click();
  await page.waitForFunction(()=>document.querySelector('.v2-app--workspace')?.dataset.v2DesktopSurface==='list');
  assert.deepEqual(await geometry(),{background:'rgb(47, 51, 56)',radius:'0px'},'Desktop profile is on H, not white Z');
  await page.setViewportSize({width:390,height:844});
  assert.equal((await geometry()).radius,'34px','Phone keeps original Z');
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>{location.hash='journal';});
  await page.waitForFunction(()=>document.querySelector('.v2-app--workspace')?.dataset.v2DesktopSurface==='journal');
  assert.equal(await journalBody.evaluate(node=>getComputedStyle(node).borderTopLeftRadius),'34px','Return to Journal restores Z body');
  console.log('PASS: Journal-only Desktop Z; non-Journal H; Mobile Z preserved');
  // Run the real compiled movement UI before unrelated finance assertions.
  await shell.locator('[data-v2-root-item="inventory"]').click({timeout:15000});
  await shell.locator('[data-v2-secondary-item="stock"]').click({timeout:15000});
  const stockBrand=page.locator('[data-inventory-stock-group-list] [data-stock-brand="Тест"]');
  await stockBrand.waitFor({state:'visible',timeout:20000});
  const verifyBrandCount=async view=>{
    const counter=view.locator('.ui-table-totals[data-table-totals-align="edges"] > [data-inventory-brand-count]');
    const brands=view.locator('[data-inventory-stock-group-list] [data-stock-brand]');
    assert.equal(await counter.textContent(),String(await brands.count()));
    const placement=await counter.evaluate(node=>{
      const totals=node.parentElement,host=totals.nextElementSibling;
      const frame=host.querySelector('.ui-data-table,.list-entries')||host;
      const range=document.createRange();range.selectNodeContents(node);
      const table=frame.getBoundingClientRect();
      return {offset:table.top-totals.getBoundingClientRect().bottom,right:table.right-range.getBoundingClientRect().right,height:totals.getBoundingClientRect().height};
    });
    assert.ok(Math.abs(placement.offset)<=1&&Math.abs(placement.right)<=2&&placement.height===30,JSON.stringify(placement));
  };
  await verifyBrandCount(page);
  const checkStockMenus=async(z2=false)=>{
    assert.equal(await page.locator('[data-stock-order-open]').count(),0,'No standalone stock order action');
    const add=page.locator('[data-inventory-add-item]:visible').last();
    const operations=page.locator('[data-stock-operations]:visible').last();
    const selectors=z2?['[data-stock-selected-action]','[data-stock-operations]','[data-inventory-add-item]']:['[data-inventory-desktop-view]','[data-inventory-desktop-groups]','[data-inventory-desktop-excel]','[data-stock-operations]','[data-inventory-add-item]'];
    await Promise.all(selectors.map(selector=>page.locator(selector+':visible').last().waitFor({state:'visible'})));
    // A mobile deck transition moves the entire toolbar. Read all rectangles
    // in the same rendering frame, never compare positions from different frames.
    const coordinates=await page.evaluate(selectors=>selectors.map(selector=>{
      const node=Array.from(document.querySelectorAll(selector)).filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden').at(-1);
      const r=node.getBoundingClientRect();
      return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right};
    }),selectors);
    const geometry=coordinates.at(-2),addRect=coordinates.at(-1);
    assert.ok(Math.abs(geometry.width-36)<1&&Math.abs(geometry.height-36)<1,'Actions is a standard 36px square');
    assert.ok(addRect.x>=geometry.right&&Math.abs(addRect.y-geometry.y)<1,'Actions immediately before plus in same row '+JSON.stringify(coordinates));
    assert.ok(coordinates.every((r,i)=>r&&Math.abs(r.y-addRect.y)<1&&(!i||r.x>coordinates[i-1].x)),'Approved action order '+JSON.stringify(coordinates));
    await add.click();
    const menu=page.locator('[data-stock-create-manual]').locator('..');
    await menu.waitFor({state:'visible'});
    assert.deepEqual(await menu.locator('button').allTextContents(),['Позиция','Каталог'],'Plus creates a position only');
    await menu.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await menu.waitFor({state:'detached'});
    await operations.click();
    const actions=page.locator('[data-stock-operation="order"]').locator('..');
    await actions.waitFor({state:'visible'});
    assert.deepEqual(await actions.locator('button').allTextContents(),['Заказ','Инвентаризация','Перемещение']);
    return actions;
  };

  // Both actual group + actions, before unrelated domain scenarios.
  // All API responses are intercepted; no Core data can be modified.
  const checkGroupAdds=async mobile=>{
    smokeCriteria=[
      {id:'manufacturer',legacyField:'manufacturer',name:'Производитель',position:0,values:[{id:'maker-a',name:'Тест'}]},
      {id:'category',legacyField:'category',name:'Критерий',position:1,values:Array.from({length:16},(_,i)=>({id:'value-'+i,name:'Значение '+(i+1)}))}
    ];
    const open=async()=>{
      await page.locator('[data-inventory-desktop-groups]:visible').last().click();
      const q=page.locator('.inventory-classification-q');
      await q.waitFor({state:'visible'});
      await q.locator('[data-criterion-disclosure="category"]').waitFor({state:'visible'});
      await page.waitForFunction(()=>!document.querySelector('[data-inventory-group-add]')?.disabled);
      await page.waitForTimeout(350);
      return q;
    };
    const close=async q=>{
      await q.evaluate(node=>{document.activeElement?.blur();node.closest('[data-v2-layer]')?.v2Close?.();});
      await q.waitFor({state:'detached'});
    };
    const bounds=()=>page.evaluate(()=>{
      const nodes=[document.querySelector('[data-v2-app]'),document.querySelector('.v2-app--workspace > .v2-header'),document.querySelector('.inventory-classification-q'),document.querySelector('.inventory-classification-q [data-v2-q-header]')];
      return nodes.map(node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});
    });
    const checkBounds=async before=>{
      const after=await bounds();
      assert.ok(after.every((rect,i)=>rect.every((n,j)=>Math.abs(n-before[i][j])<1.5)),'Group input must not move H / Q / header '+JSON.stringify({before,after}));
      assert.equal(await page.evaluate(()=>window.visualViewport?.scale||1),1);
    };
    const verifyDraft=async(q,aria)=>{
      const input=q.locator('[data-criterion-input]:focus');
      await input.waitFor({state:'visible'});
      assert.equal(await input.getAttribute('aria-label'),aria);
      if(mobile)assert.ok(await input.evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=16),'No sub-16px text field in mobile group editor');
      await input.fill('Черновик '+aria);
      assert.equal(await input.inputValue(),'Черновик '+aria);
      await input.blur();
    };
    let q=await open();
    let before=await bounds();
    await q.locator('[data-inventory-group-add]').click();
    await verifyDraft(q,'Наименование');
    await checkBounds(before);
    await q.evaluate(node=>{window.__retainedGroupTable=node.querySelector('table');window.__retainedGroupInput=node.querySelector('[data-criterion-input][aria-label="Наименование"]');});
    await q.locator('[data-inventory-group-add]').click();
    await verifyDraft(q,'Наименование');
    assert.ok(await q.evaluate(node=>window.__retainedGroupTable===node.querySelector('table')&&window.__retainedGroupInput.isConnected),'Second + must not recreate table or existing fields');
    await checkBounds(before);
    await close(q);
    q=await open();
    await q.locator('[data-criterion-disclosure="category"] > summary').click();
    before=await bounds();
    await q.locator('[data-criterion-add-value="category"]').click();
    await verifyDraft(q,'Значение');
    await checkBounds(before);
    await q.evaluate(node=>{window.__retainedGroupTable=node.querySelector('table');window.__retainedGroupInput=node.querySelector('[data-criterion-input][aria-label="Значение"]');});
    await q.locator('[data-criterion-add-value="category"]').click();
    await verifyDraft(q,'Значение');
    assert.ok(await q.evaluate(node=>window.__retainedGroupTable===node.querySelector('table')&&window.__retainedGroupInput.isConnected),'Second value + must preserve the table and existing inputs');
    await checkBounds(before);
    await close(q);
    assert.deepEqual(criteriaWrites,[],'Draft additions and closing do not write to Core');
    smokeCriteria=[{id:'manufacturer',legacyField:'manufacturer',name:'Производитель',position:0,color:null,values:[]},{id:'category',legacyField:'category',name:'Группа',position:1,color:null,values:[]},{id:'productType',legacyField:'productType',name:'Значение',position:2,color:null,values:[]}];
    console.log('PASS: actual inventory group and value additions, stable outer geometry, repeated additions preserve DOM, no implicit writes '+(mobile?'mobile':'desktop'));
  };
  await checkGroupAdds(false);


  const checkDesktopStockGroupBand=async(q,tableSelector,sample)=>{
    const rows=q.locator(tableSelector+' tbody tr[data-table-group-level]');
    assert.ok(await rows.count(),'The desktop catalogue has group rows');
    const result=await rows.evaluateAll((groups,sample)=>groups.map((row,index)=>{
      const band=row.querySelector('.stock-document-group-band');
      const name=band?.querySelector('summary'),count=band?.querySelector('[data-stock-group-count]');
      if(!name||!count)return {missing:true};
      const nameText=name.textContent,countText=count.textContent,indent=name.style.paddingLeft;
      if(index===0&&sample){
        name.textContent='КРАСИТЕЛЬ';
        name.style.paddingLeft='52px';
        count.textContent=sample;
      }
      const box=row.getBoundingClientRect(),value=count.getBoundingClientRect(),title=name.getBoundingClientRect();
      const range=document.createRange();range.selectNodeContents(count);
      const valueText=range.getBoundingClientRect();
      const result={right:box.right-value.right>=0&&box.right-value.right<=10,
        complete:valueText.width<=value.width+1&&valueText.height<=box.height+1,
        name:name.scrollWidth<=name.clientWidth+1&&title.right<=value.left,
        height:Math.abs(box.height-30)<=1,pixels:box.height,nameWidth:title.width,nameScroll:name.scrollWidth,countWidth:value.width,countTextWidth:valueText.width,countTextHeight:valueText.height};
      if(index===0&&sample){name.textContent=nameText;name.style.paddingLeft=indent;count.textContent=countText;}
      return result;
    }),sample);
    assert.ok(result.every(row=>row.right&&row.complete&&row.name&&row.height),tableSelector+': '+JSON.stringify(result));
  };
  const checkMobileMovementInputs=async(q,rowSelector,expectedFields)=>{
    const row=q.locator(rowSelector);
    const geometry=await row.evaluate(node=>{
      const r=node.getBoundingClientRect();
      const slots=[...node.querySelectorAll('.inventory-order-mobile-quantity')].map(slot=>slot.getBoundingClientRect().width);
      const fields=[...node.querySelectorAll('input[type="number"]')].map(input=>{
        const b=input.getBoundingClientRect(),s=getComputedStyle(input);
        return {width:Math.round(b.width*1000)/1000,height:Math.round(b.height*1000)/1000,centered:Math.abs((b.top+b.bottom-r.top-r.bottom)/2)<=1,
          fits:b.left>=r.left&&b.right<=r.right&&b.top>=r.top&&b.bottom<=r.bottom,
          borders:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],radius:s.borderTopLeftRadius,
          font:s.fontSize,align:s.textAlign,
          inset:Math.round(b.left-input.closest('.inventory-order-mobile-quantity').getBoundingClientRect().left)};
      });
      const checkboxBox=(mark,from,label)=>{
        const b=mark.getBoundingClientRect();
        const c=from.getBoundingClientRect();
        const nameRange=document.createRange();if(label.matches('summary'))nameRange.selectNodeContents(label);
        return {inset:Math.round((b.left-c.left)*1000)/1000,width:Math.round(b.width*1000)/1000,height:Math.round(b.height*1000)/1000,centered:Math.abs((b.top+b.bottom-c.top-c.bottom)/2)<=1,
          fits:b.top>=c.top&&b.bottom<=c.bottom&&b.right<=(label.matches('summary')?nameRange.getBoundingClientRect().left:label.getBoundingClientRect().left)};
      };
      const checkbox=checkboxBox(node.querySelector('.ui-compact-check__mark'),node,node.querySelector('.ui-list'));
      const groups=[];
      for(let group=node.closest('.inventory-editor-panel--catalog-choice');group;group=group.parentElement.closest('.inventory-editor-panel--catalog-choice')){
        const heading=group.querySelector(':scope > details > summary');
        const mark=group.querySelector(':scope > .inventory-editor-heading__selection .ui-compact-check__mark');
        groups.push(checkboxBox(mark,heading,heading));
      }
      return {rowHeight:Math.round(r.height*1000)/1000,slots,fields,checkbox,groups};
    });
    const expectedCheck={inset:4,width:28,height:28,centered:true,fits:true};
    assert.deepEqual(geometry.checkbox,expectedCheck,JSON.stringify(geometry));
    assert.ok(geometry.groups.length>0,JSON.stringify(geometry));
    for(const group of geometry.groups)assert.deepEqual(group,expectedCheck,JSON.stringify(geometry));
    assert.equal(geometry.rowHeight,44,JSON.stringify(geometry));
    assert.equal(geometry.slots.length,2,JSON.stringify(geometry));
    assert.ok(geometry.slots.every(width=>Math.abs(width-76)<0.01),JSON.stringify(geometry));
    assert.deepEqual(geometry.fields,Array.from({length:expectedFields},()=>({
      width:70,height:36,centered:true,fits:true,borders:['1px','1px','1px','1px'],radius:'0px',font:'16px',align:'center',inset:3
    })),JSON.stringify(geometry));
  };
  const checkWarehouseScroll=async (q,{desktop,noteSelector,countSelector,tableSelector})=>{
    if(desktop){
      const shape=await q.evaluate((sheet,{noteSelector,countSelector,tableSelector})=>{
        const query=sheet.querySelector('[data-stock-document-query]');
        const search=query.querySelector('input');
        const icons=query.querySelectorAll('button');
        const sr=search.getBoundingClientRect(),qr=query.getBoundingClientRect();
        const nr=sheet.querySelector(noteSelector).getBoundingClientRect();
        const cr=sheet.querySelector(countSelector).getBoundingClientRect();
        const frame=sheet.querySelector(tableSelector);
        const headers=[...frame.querySelectorAll('thead th:not([data-table-column="select"])')];
        const cutHeaders=headers.filter(th=>{
          const cell=th.getBoundingClientRect();
          // Measure text nodes, not the full-width child block, within its actual column.
          const inner=document.createTreeWalker(th,NodeFilter.SHOW_TEXT);
          const range=document.createRange();
          for(let node=inner.nextNode();node;node=inner.nextNode()){
            if(!node.textContent.trim())continue;
            range.selectNodeContents(node);
            if([...range.getClientRects()].some(r=>r.width>0&&(r.left<cell.left-1||r.right>cell.right+1)))return true;
          }
          return false;
        }).map(th=>th.textContent.trim());
        const checkMark=frame.querySelector('[data-table-column="select"] .ui-compact-check__mark');
        const select=checkMark.closest('[data-table-column="select"]');
        const mark=checkMark.getBoundingClientRect();
        const sc=select.getBoundingClientRect();
        return [sr.width<=271&&sr.width<qr.width-65,
          [icons[0].getBoundingClientRect().left-sr.right,icons[1].getBoundingClientRect().left-icons[0].getBoundingClientRect().right].every(gap=>gap>=-1&&gap<=12),
          nr.top-qr.bottom>=8,cr.top-nr.bottom>=6,cutHeaders,
          sc.width>=43&&mark.width>20&&mark.left>=sc.left&&mark.right<=sc.right&&getComputedStyle(select).textOverflow==='clip',
          [...frame.querySelectorAll('[data-stock-measure-heading]')].every(node=>{
            const [mass,volume]=node.children;
            return mass.textContent==='Масса'&&volume.textContent==='Объём'&&mass.getBoundingClientRect().bottom<=volume.getBoundingClientRect().top+1;
          })];
      },{noteSelector,countSelector,tableSelector});
      assert.deepEqual(shape,[true,true,true,true,[],true,true],'Compact search, spacing, complete headings and a full checkbox');
    }
    const sticky=await q.evaluate((sheet,{noteSelector,countSelector,tableSelector})=>{
      const body=sheet.querySelector('[data-v2-q-body]');
      const search=sheet.querySelector('[data-stock-document-query] input[type="search"]');
      const summary=sheet.querySelector(countSelector);
      const note=sheet.querySelector(noteSelector);
      const catalog=sheet.querySelector(tableSelector);
      const alignedWidth=Math.abs(note.getBoundingClientRect().width-catalog.getBoundingClientRect().width)<=2;
      const tbody=catalog.querySelector('tbody');
      const tail=[];
      // Keep padding rows inside the native table so the sticky header
      // is tested while table rows, not a trailing spacer, are scrolling.
      if(tbody){
        for(let i=0;i<30;i++){
          const row=tbody.insertRow();
          const cell=row.insertCell();
          cell.colSpan=4;cell.textContent='Длинный список';
          tail.push(row);
        }
      }else{
        const spacer=document.createElement('div');
        spacer.style.height='1000px';
        catalog.append(spacer);tail.push(spacer);
      }
      const top=node=>node.getBoundingClientRect().top;
      const head=catalog.querySelector('thead');
      const cornerShape=()=>{
        if(!head)return null;
        const tableFrame=getComputedStyle(catalog.querySelector('.ui-data-table'));
        return [
          getComputedStyle(head.querySelector('th:first-child')).borderTopLeftRadius,
          getComputedStyle(head.querySelector('th:last-child')).borderTopRightRadius,
          tableFrame.borderTopLeftRadius,tableFrame.overflowY,
          getComputedStyle(head).backgroundColor,
        ];
      };
      const initialCorners=cornerShape();
      body.scrollTop=Math.max(0,top(summary)-top(body)+30);
      const before=[top(summary),top(note),top(search),body.scrollTop];
      body.scrollTop+=70;
      const after=[top(summary),top(note),top(search),body.scrollTop];
      const nativeHeader=catalog.querySelector('thead th');
      const clipped=top(summary)-top(body)<=1;
      const headerBelow=nativeHeader ? Math.abs(top(nativeHeader)-summary.getBoundingClientRect().bottom)<=2 : true;
      const opaque=getComputedStyle(summary).backgroundColor==='rgb(245, 245, 243)';
      const scrolledCorners=cornerShape();
      const rounded=initialCorners&&scrolledCorners&&initialCorners.every((value,index)=>value===scrolledCorners[index])&&
        parseFloat(scrolledCorners[2])>0&&scrolledCorners[0]===scrolledCorners[2]&&scrolledCorners[1]===scrolledCorners[2]&&
        scrolledCorners[3]==='clip'&&scrolledCorners[4]==='rgb(245, 245, 243)';
      body.scrollTop=0;tail.forEach(row=>row.remove());
      return [Math.abs(before[0]-after[0])<1,after[1]<before[1]-50,Math.abs(before[2]-after[2])<1,after[3]>before[3],clipped,headerBelow,opaque,rounded,alignedWidth];
    },{noteSelector,countSelector,tableSelector});
    assert.deepEqual(desktop?sticky:sticky.slice(0,4),desktop?[true,true,true,true,true,true,true,true,true]:[true,true,true,true],'Pinned counter and native header stay clipped, opaque and rounded during scrolling');
  };
  const checkStocktake=async mobile=>{
    const menu=await checkStockMenus();
    await menu.locator('[data-stock-operation="audit"]').click();
    const q=page.locator('.inventory-stocktake-q');
    await q.waitFor({state:'visible'});
    await q.locator('[data-stock-audit-difference]').first().waitFor({state:'visible'});
    assert.equal(await q.locator('[data-inventory-audit-selection]').count(),0,'No legacy selection stage');
    assert.equal(await q.locator('[data-stock-audit-table] table').count(),mobile?0:1,'Desktop native table; mobile compact operation list');
    assert.equal(await q.locator('[data-stock-mobile-table-scroll]').count(),0,'Stocktake never uses the horizontal editor');
    assert.equal(await q.locator('[name="stockAuditNote"]').count(),1,'Document note');
    if(!mobile){
      const shape=await q.locator('[data-stock-audit-table] input[type="number"]').first().evaluate(input=>{
        const field=input.getBoundingClientRect(),cell=input.closest('td').getBoundingClientRect();
        return [Math.round(field.height),field.top>=cell.top,field.bottom<=cell.bottom];
      });
      assert.deepEqual(shape,[28,true,true],'The complete numeric input border fits the stocktake row');
    }
    if(!mobile)await checkDesktopStockGroupBand(q,'[data-stock-audit-table]','246 поз. / 120 шт · 2 345 уп');
    if(!mobile)assert.ok(await q.locator('[data-stock-audit-table] .ui-data-table').evaluate(frame=>{
      const table=frame.querySelector('table');
      return table.getBoundingClientRect().width<=frame.clientWidth+1&&frame.scrollWidth<=frame.clientWidth+1;
    }),'The wider desktop count sheet fits the whole table without horizontal scrolling');
    await checkWarehouseScroll(q,{desktop:!mobile,noteSelector:'[name="stockAuditNote"]',countSelector:'[data-stock-audit-summary]',tableSelector:'[data-stock-audit-table]'});
    if(mobile){
      assert.equal(await q.locator('[data-stock-audit-mobile-list]').count(),1);
      await checkMobileMovementInputs(q,'[data-stock-audit-row="smoke-stock-a"] [data-stock-audit-count-row]',2);
      assert.equal(await q.locator('[data-stock-audit-row]').count(),2);
      assert.ok(await q.locator('[data-stock-audit-count-row]').evaluateAll(nodes=>nodes.every(node=>Math.abs(node.getBoundingClientRect().height-44)<1)));
      assert.ok(await q.locator('.stocktake-reconciliation-summary').evaluateAll(nodes=>nodes.every(node=>node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1)),'Every reconciliation summary fits its own row');
    }else assert.deepEqual(await q.locator('thead th').evaluateAll(nodes=>nodes.map(n=>n.dataset.tableColumn)),['select','name','auditDifference','auditCount','auditWeight']);
    assert.equal(await q.locator('[data-stock-audit-search],[data-stock-audit-filter],[data-stock-audit-sort]').count(),3);
    assert.ok(await q.locator('[data-table-group-level="manufacturer"]').count()>0,'Manufacturer grouping retained');
    assert.equal(await q.locator('[data-stock-audit-save]').isVisible(),false,'No save without facts');
    assert.equal(await q.locator('[data-stock-audit-count]').textContent(),'2 / 0');
    // Expand existing group disclosures only; no synthetic writes.
    await q.locator('[data-table-group-level="manufacturer"] details').first().evaluate(node=>node.open=true);
    const cell=q.locator('[data-stock-audit-id="smoke-stock-b"][data-stock-audit-kind="amount"] input');
    await cell.fill('190');
    assert.equal(await q.locator('[data-stock-audit-count]').textContent(),'2 / 1');
    assert.equal(await q.locator('[data-stock-audit-recount]').textContent(),'0','Volume is not added to receipt counts');
    const countField=q.locator('[data-stock-audit-id="smoke-stock-a"][data-stock-audit-kind="count"] input');
    const identity=mobile?q.locator('[data-stock-audit-row="smoke-stock-a"] .ui-list__secondary'):countField.locator('xpath=ancestor::tr').locator('[data-stock-audit-balance]');
    assert.match(await identity.textContent(),/2 шт · 120 г/);
    assert.equal(await identity.evaluate(node=>getComputedStyle(node).fontWeight),'400');
    assert.ok(await identity.evaluate(node=>{const sample=document.createElement('span');sample.style.color='var(--text)';node.append(sample);const same=getComputedStyle(node).color===getComputedStyle(sample).color;sample.remove();return same;}),'Balance uses normal readable text color');
    await countField.fill('3');
    assert.equal(await q.locator('[data-stock-audit-recount]').textContent(),'3 шт');
    const groupCounter=mobile?q.locator('[data-table-group-level="manufacturer"] > .inventory-editor-heading__controls > .ui-list__secondary'):q.locator('[data-table-group-level="manufacturer"] [data-stock-group-count]');
    assert.match(await groupCounter.first().textContent(),/\/ 3 шт/);
    await q.locator('[data-stock-item-check="smoke-stock-a"]').uncheck();
    assert.equal(await q.locator('[data-stock-audit-recount]').textContent(),'0');
    await q.locator('[data-stock-item-check="smoke-stock-a"]').check();
    assert.equal(await q.locator('[data-stock-audit-recount]').textContent(),'3 шт');
    assert.equal(await cell.getAttribute('placeholder'),'мл');
    assert.equal(await q.locator('[data-stock-audit-id="smoke-stock-a"][data-stock-audit-kind="count"] input').getAttribute('placeholder'),'шт');
    assert.equal(await q.locator('[data-stock-audit-id="smoke-stock-a"][data-stock-audit-kind="amount"] input').getAttribute('placeholder'),'г');
    assert.ok(await q.locator('[data-stock-audit-difference]').filter({hasText:'+20 г'}).count()>0,'One current discrepancy visible in inventory');
    assert.match(await q.textContent(),/Учёт: 1 шт\. · 100 г/);
    assert.match(await q.locator('[data-stock-audit-difference]').filter({hasText:'+20 г'}).first().textContent(),/\+1 шт\./);
    if(!mobile){const overflow=await q.locator('td[data-table-column="auditDifference"]').evaluateAll(nodes=>nodes.filter(node=>node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1).map(node=>({text:node.textContent,width:node.clientWidth,scrollWidth:node.scrollWidth,height:node.clientHeight,scrollHeight:node.scrollHeight})));assert.deepEqual(overflow,[],'Every reconciliation value fits the desktop cell');}
    await q.locator('[data-stock-audit-search]').fill('оксидант');
    assert.equal(await q.locator('[data-stock-audit-id="smoke-stock-b"][data-stock-audit-kind="amount"] input').inputValue(),'190','Draft persists through search');
    await q.locator('[data-stock-audit-search]').fill('');
    await q.evaluate(node=>{document.activeElement?.blur();node.closest('[data-v2-layer]')?.v2Close?.();});
    await q.waitFor({state:'detached'});
    assert.equal(movementWrite,null,'Closing stocktake without saving never writes inventory');
    // A real save request against intercepted fixture data only.
    const zeroMenu=await checkStockMenus();
    await zeroMenu.locator('[data-stock-operation="audit"]').click();
    await q.waitFor({state:'visible'});
    await q.locator('[data-table-group-level="manufacturer"] details').first().evaluate(node=>node.open=true);
    const zeroCount=q.locator('[data-stock-audit-id="smoke-stock-a"][data-stock-audit-kind="count"] input');
    const zeroAmount=q.locator('[data-stock-audit-id="smoke-stock-a"][data-stock-audit-kind="amount"] input');
    const untouched=q.locator('[data-stock-item-check="smoke-stock-b"]');
    await untouched.check();
    await zeroCount.fill('0');
    assert.equal(await zeroAmount.inputValue(),'','No implicit companion zero');
    assert.equal(await q.locator('[data-stock-audit-save]').isVisible(),true);
    await zeroCount.fill('');
    assert.equal(await q.locator('[data-stock-audit-save]').isVisible(),false,'Clearing the only zero restores a blank observation');
    await zeroCount.fill('0');
    await q.locator('[data-stock-audit-save]').click();
    await q.waitFor({state:'detached'});
    assert.equal(movementWrite?.kind,'ADJUSTMENT');
    assert.equal(movementWrite?.sourceType,'inventory-count');
    assert.equal(movementWrite?.lines?.length,1,'Blank selected positions are omitted from the document');
    assert.equal(movementWrite.lines[0].itemId,'smoke-stock-a');
    assert.equal(movementWrite.lines[0].actualQuantity,0);
    assert.equal(movementWrite.lines[0].quantity,-120);
    assert.equal(movementWrite.lines[0].actualContainerCount,0);
    movementWrite=null;
    console.log('PASS: Stocktake compact/native layout, recount, current balance, explicit zero save and untouched blank positions '+(mobile?'mobile':'desktop'));
  };
  await checkStocktake(false);

  const checkStockTransfer=async mobile=>{
    const menu=await checkStockMenus();
    await menu.locator('[data-stock-operation="transfer"]').click();
    const q=page.locator('.inventory-transfer-table-q');
    await q.waitFor({state:'visible'});
    assert.equal(await q.locator('[name="itemId"]').count(),0,'No single-position selector from stock');
    assert.equal(await q.locator('[data-transfer-filter],[data-transfer-sort],[name="transferSearch"]').count(),3);
    assert.equal(await q.locator('[data-inventory-transfer-rows] table').count(),mobile?0:1);
    if(!mobile)await checkDesktopStockGroupBand(q,'[data-inventory-transfer-rows]','246 поз. / 120 шт · 2 345 г');
    await checkWarehouseScroll(q,{desktop:!mobile,noteSelector:'[name="transferNote"]',countSelector:'[data-transfer-summary]',tableSelector:'[data-inventory-transfer-rows]'});
    assert.equal(await q.locator('[data-transfer-check]').count(),2,'No prior selection opens all positive stock rows');
    assert.equal(await q.locator('[data-transfer-unassign]').count(),0,'No virtual membership removal action');
    assert.ok(await q.locator('input[name^="transfer-count-"]').count()>0,'Transfer exposes receipt counts');
    assert.ok(await q.locator('input[name^="transfer-amount-"]').count()>0,'Transfer exposes gross weight / amount');
    if(mobile)await checkMobileMovementInputs(q,'[data-transfer-mobile-row="smoke-stock-a"]',2);
    assert.ok(await q.locator('[data-table-group-level="manufacturer"]').count()>0);
    await q.locator('[data-table-group-level="manufacturer"] details').first().evaluate(node=>node.open=true);
    const transferRow=mobile?q.locator('[data-transfer-mobile-row="smoke-stock-a"]'):
      q.locator('[data-transfer-check="smoke-stock-a"]').locator('xpath=ancestor::tr');
    const transferCount=transferRow.locator('input[name^="transfer-count-"]');
    const transferWeight=transferRow.locator('input[name^="transfer-amount-"]');
    await transferCount.fill('1');
    assert.equal(await transferWeight.inputValue(),'','Whole count leaves weight blank');
    assert.equal(await q.locator('[data-transfer-total]').textContent(),'1 шт · 60 г','Whole unit uses nominal contents');
    await transferWeight.fill('34');
    assert.equal(await q.locator('[data-transfer-total]').textContent(),'1 шт · 24 г','Gross weight subtracts the actual container tare');
    if(!mobile){
      assert.match(await q.locator('[data-inventory-transfer-rows] [data-stock-group-count]').first().textContent(),/поз\. \/ 1 шт · 24 г/);
      await checkDesktopStockGroupBand(q,'[data-inventory-transfer-rows]',null);
    }
    await transferWeight.fill('');
    assert.equal(await q.locator('[data-transfer-total]').textContent(),'1 шт · 60 г','Clearing weight restores the nominal calculation');
    if(!mobile){
      const selectPlace=async(name,value)=>{
        await q.locator('[name="'+name+'"]').locator('..').locator('[data-ui-select-trigger]').click();
        await page.locator('[data-ui-selector] [data-ui-select-option][data-value="'+value+'"]').click({timeout:10000});
      };
      await selectPlace('fromLocationId','smoke-storage');
      await selectPlace('toLocationId','primary');
      await transferCount.fill('1');
      await q.locator('[name="transferNote"]').fill('Перенос для инвентаризации');
      const [request]=await Promise.all([
        page.waitForRequest(r=>new URL(r.url()).pathname.endsWith('/inventory/transfers')&&r.method()==='POST'),
        q.getByRole('button',{name:'Применить',exact:true}).click(),
      ]);
      const payload=request.postDataJSON();
      assert.equal(payload.note,'Перенос для инвентаризации');
      assert.equal(payload.fromLocationId,'smoke-storage');
      assert.equal(payload.toLocationId,'primary');
      await page.waitForFunction(()=>{const note=document.querySelector('[name="transferNote"]');return !note||note.value==='';},null,{timeout:15000});
    }
    if(await q.count())await q.evaluate(node=>{document.activeElement?.blur();node.closest('[data-v2-layer]')?.v2Close?.();});
    await q.waitFor({state:'detached'});
    assert.equal(movementWrite,null,'Closing transfer without applying does not write');
    console.log('PASS: shared transfer table from overall Stock '+(mobile?'mobile':'desktop'));
  };
  await checkStockTransfer(false);
  let stockMenu=await checkStockMenus();
  await stockMenu.locator('[data-stock-operation="order"]').click();
  const stockOrderQ=page.locator('.inventory-order-seed-q');
  await stockOrderQ.waitFor({state:'visible'});
  assert.equal(await stockOrderQ.locator('tbody tr:not([data-table-group-level])').count(),2,'Z1 starts a stock order');
  await stockOrderQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await stockOrderQ.waitFor({state:'detached'});
  await stockBrand.click();
  const stockZ2=page.locator('.inventory-manufacturer-z[data-v2-z-layer]');
  const checkStockIndicators=async mobile=>{
    const trigger=stockZ2.getByRole('button',{name:'Информация об индикаторах',exact:true});
    await trigger.waitFor({state:'visible'});
    assert.equal(await trigger.innerText(),'i');
    assert.deepEqual(await trigger.evaluate(node=>{
      const style=getComputedStyle(node);
      return [style.borderTopWidth,style.backgroundColor,getComputedStyle(node.firstElementChild).color];
    }),['0px','rgba(0, 0, 0, 0)',mobile?'rgb(17, 17, 17)':'rgb(224, 214, 214)'],'Stock information is unframed and uses the desktop beige ink');
    await trigger.click();
    const modal=page.locator('body > [data-v2-layer-kind="technical"]').filter({has:page.locator('.stock-indicators-info')});
    const sheet=modal.locator('.modal--technical');
    await sheet.getByRole('heading',{name:'Индикаторы',exact:true}).waitFor({state:'visible'});
    assert.match(await sheet.innerText(),/Заполненность карточки/);
    if(!mobile)assert.deepEqual(await sheet.evaluate(node=>{
      const style=getComputedStyle(node);
      return [style.borderRadius,style.right,Math.round(node.getBoundingClientRect().height)===window.innerHeight];
    }),['0px','0px',true],'Desktop information is a flat, full-height right panel');
    await modal.locator('[data-modal-close]').click();
    await modal.waitFor({state:'detached'});
    assert.ok(await trigger.isVisible());
    console.log('PASS: plain stock information and shared technical modal '+(mobile?'mobile':'desktop'));
  };
  await stockZ2.waitFor({state:'visible'});
  await checkStockIndicators(false);
  await stockZ2.locator('[data-stock-selected-action]').click();
  const costColumnChoice=page.locator('[data-stock-column="basePrice"]');
  await costColumnChoice.waitFor({state:'visible'});
  await costColumnChoice.check();
  await costColumnChoice.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await costColumnChoice.waitFor({state:'detached'});
  const costStockRow=stockZ2.locator('tbody tr').filter({has:page.locator('[data-stock-item-check="smoke-stock-a"]')});
  const stockCost=costStockRow.locator('[data-stock-calculated="cost"]');
  await stockCost.waitFor({state:'visible'});
  assert.match(await stockCost.innerText(),/^16\s*(?:₽|р\.?)\/г$/);
  await costStockRow.locator('[data-inventory-item="smoke-stock-a"]').first().click();
  const costOverview=page.locator('.inventory-product-overview-q');
  await costOverview.waitFor({state:'visible'});
  const analyticsButton=costOverview.locator('[data-inventory-product-analytics]');
  assert.equal(await analyticsButton.count(),1);
  assert.ok(await analyticsButton.isVisible());
  assert.equal(await analyticsButton.evaluate(node=>!!node.closest('[data-v2-q-header]')),true,'Analytics belongs to fixed card header');
  assert.ok(await costOverview.locator('[data-inventory-position-transfer]').isVisible());
  const sourceCard=costOverview.locator('[data-inventory-product-card][data-inventory-card-scope="total"]');
  const settledBounds=async card=>{
    await card.evaluate(async node=>{
      const animations=[];
      for(let element=node;element;element=element.parentElement){
        animations.push(...element.getAnimations().filter(animation=>
          animation.playState==='running'&&Number.isFinite(animation.effect?.getComputedTiming().endTime)));
      }
      await Promise.allSettled(animations.map(animation=>animation.finished));
    });
    return card.boundingBox();
  };
  const sourceBounds=await settledBounds(sourceCard);
  await analyticsButton.click();
  const analyticsQ=page.locator('.inventory-product-analytics-q');
  await analyticsQ.waitFor({state:'visible'});
  assert.equal(await analyticsQ.evaluate(node=>!!node.closest('[data-v2-q="true"]')),true,'Analytics uses a separate Q');
  assert.equal(await costOverview.locator('[data-item-analytics]').count(),0,'No analytics markup in the product card');
  assert.deepEqual(await settledBounds(sourceCard),sourceBounds,'Analytics does not resize or displace the product card');
  await analyticsQ.locator('[data-item-history-rate]').filter({hasText:'960'}).waitFor({state:'visible'});
  assert.equal(await analyticsQ.locator('[data-history-bar]').count(),2);
  const analyticsCard=analyticsQ.locator('.stock-purchase-analytics__card');
  const analyticsHistory=analyticsQ.locator('.stock-purchase-analytics__history');
  assert.equal(await analyticsCard.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 255, 255)');
  assert.ok(await analyticsCard.locator('[data-item-purchase-chart]').isVisible());
  assert.equal(await analyticsCard.locator('[data-inventory-table]').count(),0);
  assert.ok(await analyticsHistory.locator('[data-inventory-table]').isVisible());
  assert.deepEqual(await analyticsQ.locator('.stock-purchase-chart__bar').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).fill)),['none','none']);
  const dateControl=analyticsQ.locator('[data-date-picker-open]');
  const dateControlRadius=await dateControl.evaluate(node=>getComputedStyle(node).borderTopLeftRadius);
  assert.ok(parseFloat(dateControlRadius)>0,'Date picker has rounded corners');
  await dateControl.click();
  const analyticsCalendar=page.locator('[data-date-picker-calendar]');
  await analyticsCalendar.locator('.calendar__grid').waitFor({state:'visible'});
  await analyticsCalendar.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await analyticsCalendar.waitFor({state:'detached'});
  await analyticsQ.locator('[data-purchase-row-date="2012-01-01"]').click();
  await analyticsQ.locator('[data-item-history-rate]').filter({hasText:'500'}).waitFor({state:'visible'});
  await analyticsQ.locator('[data-purchase-date="2025-11-01"]').click();
  await analyticsQ.locator('[data-item-history-rate]').filter({hasText:'960'}).waitFor({state:'visible'});
  await analyticsQ.locator('[data-v2-q-close]').click();
  await analyticsQ.waitFor({state:'detached'});
  assert.deepEqual(await settledBounds(sourceCard),sourceBounds,'Closing analytics returns to the unchanged product card');
  console.log('PASS: independent stock analytics Q, fixed product card, shared calendar, neutral chart and dated table');
  await costOverview.locator('[data-inventory-product-card][data-inventory-card-scope="total"]').click();
  const costEditor=page.locator('[data-stock-full-position]');
  await costEditor.waitFor({state:'visible'});
  assert.equal(await costEditor.locator('[name="consumeCost"]').inputValue(),'16');
  assert.equal(await costEditor.locator('[name="purchasePrice"]').inputValue(),'960');
  await costEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await costEditor.waitFor({state:'detached'});
  await costOverview.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await costOverview.waitFor({state:'detached'});
  assert.equal(movementWrite,null,'Viewing the stock price and card never creates a movement');
  console.log('PASS: actual-only purchase in real stock table and opened Q, 16 per g, no writes');
  await stockZ2.locator('[data-stock-item-check="smoke-stock-a"]').check();
  const desktopStockApply=stockZ2.locator('[data-stock-table-save]');
  await desktopStockApply.waitFor({state:'visible'});
  assert.equal(await desktopStockApply.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(224, 214, 214)');
  assert.equal(await desktopStockApply.getAttribute('data-inline-editor-mode'),'apply');
  assert.equal(await stockZ2.locator('[data-stock-selected-action][data-stock-table-save]').count(),1,'Desktop Apply is the Editor in the same slot');
  stockMenu=await checkStockMenus(true);
  await stockMenu.locator('[data-stock-operation="order"]').click();
  await stockOrderQ.waitFor({state:'visible'});
  assert.equal(await stockOrderQ.locator('tbody tr:not([data-table-group-level])').count(),1,'Z2 selection retained when starting order');
  assert.match(await stockOrderQ.locator('tbody tr:not([data-table-group-level])').textContent(),/Тестовый краситель/);
  await stockOrderQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await stockOrderQ.waitFor({state:'detached'});
  await stockZ2.evaluate(node=>node.v2Close?.());
  await stockZ2.waitFor({state:'detached'});
  // Exercise the real mobile navigation gesture, not a hidden desktop F card.
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{location.hash='journal';});
  await page.waitForFunction(()=>location.hash==='#journal' && !document.querySelector('[data-v2-z-layer]') && !document.querySelector('[data-v2-app]').classList.contains('has-v2-modal'));
  const mobileEdge=shell.locator('[data-v2-edge-swipe].is-active');
  await mobileEdge.waitFor({state:'visible'});
  const edgeBox=await mobileEdge.boundingBox();
  assert.ok(edgeBox && edgeBox.width>0,'Mobile navigation edge is available');
  const swipeX=edgeBox.x+Math.min(8,edgeBox.width/2),swipeY=edgeBox.y+edgeBox.height/2;
  await page.mouse.move(swipeX,swipeY);
  await page.mouse.down();
  await page.mouse.move(swipeX+Math.min(240,390-swipeX-12),swipeY,{steps:12});
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-deck-open'));
  await shell.locator('[data-v2-root-item="inventory"]').click({timeout:15000});
  await page.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-e-open'));
  await shell.locator('[data-v2-secondary-item="stock"]').click({timeout:15000});
  await stockBrand.waitFor({state:'visible'});
  await checkGroupAdds(true);
  await checkStocktake(true);
  await checkStockTransfer(true);
  stockMenu=await checkStockMenus();
  await stockMenu.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await stockMenu.waitFor({state:'detached'});
  await stockBrand.click();
  await stockZ2.waitFor({state:'visible'});
  await checkStockIndicators(true);
  await stockZ2.locator('[data-inventory-item="smoke-stock-a"]').first().click();
  await costOverview.waitFor({state:'visible'});
  await costOverview.locator('[data-inventory-product-analytics]').click();
  await analyticsQ.locator('[data-item-history-rate]').filter({hasText:'960'}).waitFor({state:'visible'});
  assert.equal(await analyticsCard.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 255, 255)');
  assert.ok(await analyticsCard.evaluate(node=>parseFloat(getComputedStyle(node).borderRadius)>0),'White graph card is rounded on mobile');
  assert.ok(await analyticsCard.locator('[data-item-purchase-chart]').isVisible());
  assert.equal(await analyticsHistory.locator('[data-inventory-table]').evaluate(node=>parseFloat(getComputedStyle(node).borderRadius)),0,'History table stays flat on mobile');
  await analyticsQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await analyticsQ.waitFor({state:'detached'});
  assert.ok(await costOverview.isVisible());
  await costOverview.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await costOverview.waitFor({state:'detached'});
  console.log('PASS: independent white rounded analytics card and flat table at iPhone width');
  stockMenu=await checkStockMenus(true);
  await stockMenu.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await stockMenu.waitFor({state:'detached'});
  await stockZ2.evaluate(node=>node.v2Close?.());
  await stockZ2.waitFor({state:'detached'});
  // Start the independent supplier scenario with a clean Journal shell.
  // The earlier Stock scenario can leave the deck in the middle of closing.
  await page.evaluate(()=>{location.hash='journal';});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>location.hash==='#journal' && !document.querySelector('[data-v2-z-layer]') && document.querySelector('[data-v2-app]') && !document.querySelector('[data-v2-app]').classList.contains('has-v2-modal'));
  for(let attempt=0;attempt<3;attempt++){
    if(await shell.evaluate(node=>node.classList.contains('is-deck-open')))break;
    await mobileEdge.waitFor({state:'visible'});
    const supplierEdge=await mobileEdge.boundingBox();
    assert.ok(supplierEdge);
    const supplierSwipeX=supplierEdge.x+Math.min(8,supplierEdge.width/2),supplierSwipeY=supplierEdge.y+supplierEdge.height/2;
    await page.mouse.move(supplierSwipeX,supplierSwipeY);
    await page.mouse.down();
    await page.mouse.move(supplierSwipeX+Math.min(240,390-supplierSwipeX-12),supplierSwipeY,{steps:12});
    await page.mouse.up();
    try{await page.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-deck-open'),null,{timeout:2000});break;}catch(error){if(attempt===2)throw error;}
  }
  await page.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-deck-open'));
  await shell.locator('[data-v2-root-item="inventory"]').click({timeout:15000});
  await page.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-e-open'));
  await shell.locator('[data-v2-secondary-item="counterparties"]').click({timeout:15000});
  const checkCardTextColor=async(dialog)=>{
    await dialog.locator('[data-card-tab="card"]').click();
    const text=dialog.locator('[data-card-text-color]');
    const trigger=text.locator('[data-color-open]');
    const value=text.locator('[data-color-value]');
    assert.equal(await trigger.locator('.ui-select__chevron:visible').count(),1);
    await dialog.locator('[data-card-line-select="1"]').click();
    const adjacent=await value.inputValue();
    await dialog.locator('[data-card-line-select="0"]').click();
    const original=await value.inputValue();
    const selected=original==='#FF1111'?'#FFFF00':'#FF1111';
    await trigger.click();
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    await page.locator('[data-color-palette]:visible [data-color-option="'+selected+'"]').click();
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await value.inputValue(),selected);
    await dialog.locator('[data-card-line-select="1"]').click();
    assert.equal(await value.inputValue(),adjacent,'Changing one row does not recolor the next');
    await dialog.locator('[data-card-line-select="0"]').click();
    assert.equal(await value.inputValue(),selected,'Changing rows preserves the selected color');
    await dialog.locator('[data-card-tab="background"]').click();
    assert.equal(await dialog.locator('[data-card-gradient-color] [data-color-open] .ui-select__chevron:visible').count(),3);
    await dialog.locator('[data-card-tab="card"]').click();
    assert.equal(await value.inputValue(),selected,'Switching tabs preserves the text color');
    await dialog.locator('[data-card-line-select="1"]').click();
    assert.equal(await value.inputValue(),adjacent,'Adjacent row retains its own color');
  };
  const checkCounterpartyAppearance=async()=>{
    await page.locator('[data-counterparty-desktop-view]').click();
    const dialog=page.getByRole('dialog',{name:'Вид',exact:true});
    await checkCardTextColor(dialog);
    await dialog.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await dialog.waitFor({state:'detached'});
  };
  const checkCounterpartyToolbar=async(surface)=>{
    const cards=page.locator('[data-counterparties-list] [data-counterparty-open]');
    const search=page.locator('input[data-inventory-counterparty-search]');
    const filter=page.locator('[data-counterparty-list-filter]');
    const sort=page.locator('[data-counterparty-list-sort]');
    const ids=()=>cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.counterpartyOpen));
    await cards.first().waitFor({state:'visible',timeout:20000});
    const [s,f,o,a]=await search.evaluate(node=>[node,...['[data-counterparty-list-filter]','[data-counterparty-list-sort]','[data-counterparty-add]'].map(selector=>[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length))].map(el=>el?.getBoundingClientRect().toJSON()));
    assert.ok(s&&f&&o&&a,surface+' shows search, filter, sort and add');
    assert.ok(s.x<f.x&&f.x<o.x&&Math.abs(s.y+s.height/2-f.y-f.height/2)<=2&&Math.abs(o.y+o.height/2-f.y-f.height/2)<=2,surface+' search controls share one line');
    if(surface==='Mobile')assert.ok(s.y>=a.y+a.height,'Mobile search has its own row below actions');
    await search.fill('БЕЗ заказов');
    assert.deepEqual(await ids(),['smoke-company-3']);
    await filter.click();
    await page.locator('[name="counterpartyListKind"]').locator('..').locator('[data-ui-select-trigger]').click();
    await page.locator('[data-ui-selector] [data-ui-select-option][data-value="SUPPLIER"]').click();
    assert.equal(await filter.getAttribute('aria-pressed'),'true');
    assert.equal(await cards.count(),0,'Type filter combines with name');
    await page.locator('[data-inventory-filter-clear]').click();
    assert.equal(await filter.getAttribute('aria-pressed'),'false');
    assert.deepEqual(await ids(),['smoke-company-3']);
    await page.locator('[data-inventory-filter-fields]').evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await search.fill('');
    await sort.click();
    await page.locator('[data-inventory-sort-choice="name-asc"]').click();
    assert.deepEqual(await ids(),['smoke-company-3','smoke-company-2','smoke-company']);
    await sort.click();
    await page.locator('[data-inventory-sort-choice="name-desc"]').click();
    assert.deepEqual(await ids(),['smoke-company','smoke-company-2','smoke-company-3']);
    await sort.click();
    await page.locator('[data-inventory-sort-choice="original"]').click();
    console.log('PASS: '+surface+' counterparty search, type filter, sort and reset');
  };
  const checkCounterpartyForm=async(surface)=>{
    await page.locator('[data-counterparty-add]').click();
    const form=page.locator('[data-counterparty-form]');
    await form.waitFor({state:'visible'});
    const sheet=form.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," v2-layer--standard ")][1]');
    const save=sheet.locator('[data-v2-q-header] .desktop-q-toolbar [data-counterparty-apply]');
    assert.equal(await save.count(),1,surface+' action is in the Q header');
    assert.equal(await save.isVisible(),false,surface+' action starts hidden');
    assert.equal(await save.getAttribute('form'),await form.getAttribute('id'));
    assert.equal(await form.locator('[data-counterparty-apply]').count(),0);
    assert.ok(await form.getByText('Данные компании',{exact:true}).isVisible());
    assert.ok(await form.getByText('Контактные данные',{exact:true}).isVisible());
    assert.equal(await form.locator('textarea[name="note"]').count(),1);
    assert.equal(await form.locator('[name="manufacturer"]').count(),0);
    assert.equal(await form.locator('[name="contactName"]').count(),1);
    const name=form.locator('[name="name"]');
    await name.fill('Проверка формы');
    await save.waitFor({state:'visible'});
    await name.fill('');
    await save.waitFor({state:'hidden'});
    const discount=form.locator('[name="discountPercent"]');
    const trigger=discount.locator('..').locator('[data-ui-select-trigger]');
    await trigger.click();
    const picker=page.locator('[data-ui-selector]');
    assert.equal(await picker.locator('[data-ui-select-option][data-value="100"]').count(),1);
    await picker.locator('[data-ui-selector-search]').fill('17');
    await picker.locator('[data-ui-select-option][data-value="17"]').click();
    assert.equal(await discount.inputValue(),'17');
    await save.waitFor({state:'visible'});
    const phone=form.locator('[name="companyPhones"]'),email=form.locator('[name="companyEmails"]');
    await form.locator('[data-repeated-add="companyPhones"]').click();
    await form.locator('[data-repeated-add="companyEmails"]').click();
    await form.locator('[data-repeated-add="companyTelegrams"]').click();
    await form.locator('[data-add-link="counterparty-links"]').click();
    assert.equal(await phone.count(),2);
    const phoneGroup=form.locator('[data-repeated-name="companyPhones"]');
    assert.equal(await phoneGroup.getByRole('button',{name:'Страна и код телефона'}).count(),2);
    assert.deepEqual((await phoneGroup.locator('.phone-input__country .ui-select__value').allTextContents()).map(text=>text.trim()),['+7','+7']);
    assert.equal(await phoneGroup.locator('[data-phone-national]:visible').count(),2);
    const telegram=form.locator('[name="companyTelegrams"]');
    assert.equal(await telegram.count(),2);
    assert.equal(await email.count(),2);
    assert.equal(await form.locator('[data-link-row]').count(),2);
    if(surface==='Desktop'){
      await name.fill('Контрагент с контактами');
      const phoneEntry=form.locator('[data-repeated-name="companyPhones"] [data-repeated-row] :is([data-phone-national],input[type="tel"])');
      await phoneEntry.nth(0).fill('+79990000000');
      await phoneEntry.nth(1).fill('+79990000001');
      await email.nth(0).fill('orders@example.com');
      await email.nth(1).fill('accounts@example.com');
      await telegram.nth(0).fill('@supplier');
      await telegram.nth(1).fill('https://t.me/supplier_orders');
      await form.locator('[name="linkUrl"]').nth(0).fill('https://www.instagram.com/supplier/');
      await form.locator('[data-link-row]').nth(1).locator('[data-ui-select-trigger]').click();
      await page.locator('[data-ui-selector] [data-ui-select-option][data-value="Сайт"]').click();
      await form.locator('[name="linkUrl"]').nth(1).fill('https://example.com');
      await save.click();
      await form.waitFor({state:'detached'});
      assert.equal(counterpartyCreated.phone,'+79990000000');
      assert.deepEqual(counterpartyCreated.extraPhones,['+79990000001']);
      assert.deepEqual(counterpartyCreated.extraEmails,['accounts@example.com']);
      assert.equal(counterpartyCreated.website,'https://example.com');
      assert.deepEqual(counterpartyCreated.extraLinks,[{type:'Instagram',url:'https://www.instagram.com/supplier/'},{type:'Telegram',url:'@supplier'},{type:'Telegram',url:'https://t.me/supplier_orders'}]);
    }else{
      await sheet.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
      await form.waitFor({state:'detached'});
    }
    console.log('PASS: '+surface+' counterparty conditional action, discount selector and repeated contacts');
  };
  await checkCounterpartyToolbar('Mobile');
  const openMobileWarehouseSection=async section=>{
    await page.evaluate(()=>{location.hash='journal';});
    await page.reload({waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForFunction(()=>location.hash==='#journal'&&!document.querySelector('[data-v2-z-layer]')&&document.querySelector('[data-v2-app]:not(.has-v2-modal)'));
    for(let attempt=0;attempt<3;attempt++){
      if(await shell.evaluate(node=>node.classList.contains('is-deck-open')))break;
      await mobileEdge.waitFor({state:'visible'});
      const edge=await mobileEdge.boundingBox(),x=edge.x+Math.min(8,edge.width/2),y=edge.y+edge.height/2;
      await page.mouse.move(x,y);await page.mouse.down();
      await page.mouse.move(x+Math.min(240,390-x-12),y,{steps:12});await page.mouse.up();
      try{await page.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-deck-open'),null,{timeout:2000});break;}catch(error){if(attempt===2)throw error;}
    }
    if(!await shell.evaluate(node=>node.classList.contains('is-e-open')))await shell.locator('[data-v2-root-item="inventory"]').click({timeout:15000});
    await shell.locator('[data-v2-secondary-item="'+section+'"]').click({timeout:15000});
  };
  await openMobileWarehouseSection('consumption-groups');
  const consumptionGroupsTable=page.locator('[data-consumption-groups-list] table');
  try{await consumptionGroupsTable.waitFor({state:'visible'});}catch(error){const diagnostic=await page.evaluate(()=>({hash:location.hash,shell:document.querySelector('[data-v2-app]')?.className,view:document.querySelector('[data-consumption-groups-list]')?.innerText,body:document.body.innerText.slice(0,2000),nav:[...document.querySelectorAll('[data-v2-secondary-item]')].map(x=>[x.dataset.v2SecondaryItem,x.getAttribute('aria-current')])}));throw Error('Consumption groups did not render: '+JSON.stringify({diagnostic,consumptionGroupReads,errors:errors.slice(-10)}),{cause:error});}
  assert.equal(await consumptionGroupsTable.locator('tbody tr').count(),2);
  assert.equal(await consumptionGroupsTable.locator('thead').count(),0);
  const mobileGroupsCount=page.locator('[data-consumption-groups-count]:visible');
  assert.equal(await mobileGroupsCount.textContent(),'2 группы');
  assert.equal(await mobileGroupsCount.evaluate(node=>getComputedStyle(node).textAlign),'start');
  const mobileOxides=consumptionGroupsTable.getByRole('row').filter({hasText:'Оксиды'});
  assert.equal(await mobileOxides.locator('td').count(),2);
  assert.match(await mobileOxides.locator('td').first().textContent(),/Оксиды.*2 позиции/);
  assert.match(await mobileOxides.locator('td').last().textContent(),/120 г.*16 ₽\/г/);
  assert.ok(await consumptionGroupsTable.evaluate(table=>table.parentElement.scrollWidth-table.parentElement.clientWidth<2),'Mobile group list fits without sideways scrolling');
  const consumptionSearch=page.locator('[data-consumption-groups-search]:visible');
  await consumptionSearch.fill('Оксиды');
  assert.equal(await consumptionGroupsTable.locator('tbody tr').count(),1);
  assert.equal(await mobileGroupsCount.textContent(),'1 группа');
  await consumptionGroupsTable.getByRole('button',{name:'Оксиды',exact:true}).click();
  const consumptionEditor=page.locator('.inventory-consumption-editor');
  await consumptionEditor.locator('[data-consumption-group-selected] table').waitFor();
  assert.equal(await consumptionEditor.locator('[data-consumption-group-selected] tbody tr').count(),2);
  assert.equal(await consumptionEditor.locator('[data-consumption-group-selected] thead').count(),0);
  const positionRates=consumptionEditor.locator('[data-consumption-group-selected] [data-table-column="price"]:not(col)');
  assert.deepEqual(await positionRates.allTextContents(),['16 ₽/г','—']);
  const composition=consumptionEditor.locator('[data-consumption-group-selected] table');
  assert.ok(await composition.evaluate(table=>table.parentElement.scrollWidth-table.parentElement.clientWidth<2),'Stock and unit cost fit without sideways scrolling');
  assert.equal(await consumptionEditor.locator('[data-consumption-group-count]').textContent(),'2 поз.');
  assert.equal(await consumptionEditor.getByText('Недоступная позиция',{exact:true}).count(),0);
  assert.equal(await consumptionEditor.locator('[data-consumption-group-remove="retired-no-longer-in-stock"]').count(),0);
  await consumptionEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await consumptionEditor.waitFor({state:'hidden'});
  groupPickerFixture=true;
  const previousPickerCategories=smokeStock.items.map(item=>item.category);
  smokeStock.items.forEach(item=>{item.category='Краситель';});
  const basePickerItemCount=smokeStock.items.length;
  const previousPickerPrice=smokeStock.items[0].baseUnitPrice;
  smokeStock.items[0].baseUnitPrice=3;
  smokeStock.items.push(...Array.from({length:600},(_,index)=>({itemId:'smoke-dye-'+index,
    name:'Альфа '+index,manufacturer:'Тест',category:'Краситель',position:100+index,unit:'г',balance:100,receiptUnit:'шт.',grossWeight:100,tareWeight:0,referencePrice:200,baseUnitPrice:999})));
  smokeStock.items.push({itemId:'smoke-dye-empty',name:'Альфа пустой',manufacturer:'Тест',category:'Краситель',unit:'г',balance:0});
  await page.locator('[data-consumption-group-add]:visible').click();
  await consumptionEditor.waitFor();
  const groupBody=consumptionEditor.locator('[data-v2-q-body]');
  const groupHeader=consumptionEditor.locator('[data-v2-q-header]');
  const unitButton=groupBody.getByRole('button',{name:'Единица расхода',exact:true});
  const groupPickerButton=groupHeader.locator('[data-consumption-group-pick]');
  const groupSave=groupHeader.locator('[data-consumption-group-save]');
  assert.equal(await consumptionEditor.locator('.v2-q-title').count(),0);
  assert.equal(await groupBody.getByText('Единица расхода',{exact:true}).isVisible(),true);
  assert.equal(await groupBody.getByText('Складские позиции',{exact:true}).count(),0);
  assert.equal(await groupBody.locator('table').count(),0,'An empty group has no table header');
  assert.match(await groupBody.locator('.empty-state').textContent(),/Пустой список/);
  assert.equal(await groupSave.isVisible(),false);
  const plusBox=await groupPickerButton.boundingBox();
  assert.ok(Math.abs(plusBox.width-36)<1&&Math.abs(plusBox.height-36)<1,'Plus is a standard Q icon');
  const fieldBox=await unitButton.boundingBox();
  const bodyBox=await groupBody.boundingBox();
  assert.ok(fieldBox.width<bodyBox.width/2,'The standard selector is a compact field in the body');
  await unitButton.click();
  const unitMenu=page.locator('[data-ui-selector]');
  await unitMenu.locator('[data-ui-select-option][data-value="г"]').click();
  assert.equal(await groupBody.locator('[name="consumptionGroupUnit"]').inputValue(),'г');
  await groupSave.waitFor();
  await groupPickerButton.click();
  const brandsMenu=page.getByRole('menu',{name:'Производитель',exact:true});
  await brandsMenu.getByRole('menuitem',{name:'Тест',exact:true}).click();
  const groupPicker=page.locator('.inventory-consumption-picker');
  await groupPicker.locator('table').waitFor();
  assert.equal(await groupPicker.locator('thead').count(),0,'The mobile picker has rows without column labels');
  const pickerCounter=groupPicker.locator('[data-consumption-picker-count]');
  assert.equal(await pickerCounter.textContent(),'0 / 603');
  assert.equal(await groupPicker.locator('[data-consumption-picker-item="smoke-dye-empty"]').isDisabled(),false);
  assert.ok(await groupPicker.evaluate(node=>Boolean(node.closest('[data-v2-x-role="editor"]'))));
  assert.equal(await page.locator('.inventory-consumption-editor').count(),1);
  await groupPicker.getByRole('button',{name:'Сортировка',exact:true}).click();
  await page.locator('[data-inventory-sort-choice="name-desc"]:visible').click();
  assert.equal(await groupPicker.locator('tbody [data-consumption-picker-item]').first().getAttribute('data-consumption-picker-item'),'smoke-stock-b');
  await groupPicker.getByRole('button',{name:'Фильтр',exact:true}).click();
  const groupFilter=page.locator('.people-filter-popup:visible');
  const availabilityId=await groupFilter.locator('[name="inventoryFilterAvailability"]').getAttribute('id');
  await groupFilter.locator('[data-input-id="'+availabilityId+'"]').click();
  await page.locator('[data-ui-select-option][data-value="zero"]:visible').click();
  await groupFilter.locator('[data-inventory-stock-filter-action]').click();
  assert.equal(await groupPicker.locator('tbody [data-consumption-picker-item]').count(),1);
  const zeroConditioner=groupPicker.locator('[data-consumption-picker-item="smoke-dye-empty"]');
  await zeroConditioner.check();
  assert.equal(await pickerCounter.textContent(),'1 / 603');
  assert.match(await groupPicker.locator('[data-consumption-picker-balance]').textContent(),/^0 г$/);
  await zeroConditioner.uncheck();
  await groupPicker.getByRole('button',{name:'Фильтр',exact:true}).click();
  await groupFilter.getByRole('button',{name:'Сбросить',exact:true}).click();
  const dyeGroup=groupPicker.locator('tbody tr[data-table-group-level]').filter({has:page.locator('summary').filter({hasText:'Краситель'})});
  const groupControl=dyeGroup.locator('[data-consumption-picker-group]');
  const groupDetails=dyeGroup.locator('details');
  if(await groupDetails.evaluate(node=>node.open))await groupDetails.locator('summary').click();
  const dyeGroupCount=dyeGroup.locator('.mobile-editor-group-count');
  assert.equal(await dyeGroupCount.textContent(),'0 / 603');
  await groupControl.check();
  assert.equal(await dyeGroupCount.textContent(),'603 / 603');
  assert.equal(await groupPicker.locator('tbody [data-consumption-picker-item]:checked').count(),603,'One check selects the entire stock group, including zero stock');
  assert.equal(await pickerCounter.textContent(),'603 / 603');
  assert.match(await groupPicker.locator('[data-consumption-picker-balance]').textContent(),/г.*мл/);
  const pickerApply=groupPicker.locator('[data-consumption-picker-apply]');
  const checkFooter=async()=>{
    const [box,sheet]=await Promise.all([pickerApply.boundingBox(),groupPicker.boundingBox()]);
    assert.ok(box.width<=160.5&&box.x>sheet.x+sheet.width/2,'Apply is compact and aligned right');
    assert.ok(box.y>=sheet.y&&box.y+box.height<=Math.min(sheet.y+sheet.height,844)+1,'Apply stays in view');
    return box.y;
  };
  await checkFooter();
  await groupControl.uncheck();
  assert.equal(await groupPicker.locator('tbody [data-consumption-picker-item]:checked').count(),0);
  await groupDetails.locator('summary').click();
  const scrollRegion=groupPicker.locator('[data-x-table-scroll]');
  await groupPicker.locator('[data-consumption-picker-item="smoke-stock-a"]').waitFor({state:'visible'});
  const mobileBand=await dyeGroup.evaluate(row=>{
    const scroller=row.closest('[data-x-table-scroll]');
    const band=row.querySelector('.mobile-editor-group-band');
    return {width:row.getBoundingClientRect().width, tableWidth:row.closest('table').getBoundingClientRect().width,
      gap:scroller.scrollWidth-scroller.clientWidth,bandWidth:band?.getBoundingClientRect().width||0,
      cellWidth:band?.parentElement.getBoundingClientRect().width||0,
      groupHeight:row.getBoundingClientRect().height,
      itemHeight:scroller.querySelector('[data-consumption-picker-item="smoke-stock-a"]')?.closest('tr').getBoundingClientRect().height,
      searchGap:scroller.previousElementSibling.querySelector('.ui-table-totals').getBoundingClientRect().top-
        scroller.previousElementSibling.querySelector('.ui-header-query').getBoundingClientRect().bottom,
      overflowX:getComputedStyle(scroller).overflowX,touchAction:getComputedStyle(scroller).touchAction,
      ignore:scroller.hasAttribute('data-v2-layer-gesture-ignore')};
  });
  assert.ok(Math.abs(mobileBand.width-mobileBand.tableWidth)<2&&mobileBand.bandWidth>0&&Math.abs(mobileBand.bandWidth-mobileBand.cellWidth)<2,JSON.stringify({message:'Group band spans the stock table',...mobileBand}));
  assert.ok(Math.abs(mobileBand.groupHeight-30)<2&&Math.abs(mobileBand.itemHeight-44)<2,JSON.stringify({message:'Groups are 30 px, products are 44 px',...mobileBand}));
  assert.ok(mobileBand.searchGap>=8,JSON.stringify({message:'Standard gap after search',...mobileBand}));
  assert.ok(mobileBand.gap<2&&mobileBand.ignore&&mobileBand.overflowX==='hidden'&&mobileBand.touchAction==='pan-y',JSON.stringify({message:'Only the table scrolls vertically',...mobileBand}));
  await checkFooter();
  const groupPickerScrollGeometry=await scrollRegion.evaluate(async node=>{
    const sheet=node.closest('.inventory-consumption-picker');
    const counter=sheet.querySelector('[data-consumption-picker-count]');
    const footer=sheet.querySelector('[data-consumption-picker-apply]');
    const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const heights=()=>[counter,footer].map(element=>element.getBoundingClientRect().top-sheet.getBoundingClientRect().top);
    await document.fonts.ready;
    await nextFrame();
    const before=heights();
    node.scrollTop=node.scrollHeight;
    await nextFrame();
    return {before,after:heights(),scrollTop:node.scrollTop,ratio:node.scrollHeight/node.clientHeight};
  });
  assert.ok(groupPickerScrollGeometry.ratio>5&&groupPickerScrollGeometry.scrollTop>0,'600 items scroll inside the table region');
  assert.ok(Math.abs(groupPickerScrollGeometry.after[1]-groupPickerScrollGeometry.before[1])<1,'Apply does not scroll with the table');
  assert.ok(Math.abs(groupPickerScrollGeometry.after[0]-groupPickerScrollGeometry.before[0])<1,'The counter does not scroll with the rows');
  await checkFooter();
  await scrollRegion.evaluate(node=>{node.scrollTop=0;});
  await groupPicker.locator('[data-consumption-picker-item="smoke-stock-a"]').check();
  await groupPicker.locator('[data-consumption-picker-item="smoke-dye-empty"]').check();
  for(let i=0;i<20;i++) await groupPicker.locator('[data-consumption-picker-item="smoke-dye-'+i+'"]').check();
  await groupPicker.locator('[name="consumptionItemSearch"]').fill('оксидант');
  await groupPicker.locator('[data-consumption-picker-item="smoke-stock-b"]').check();
  await groupPicker.locator('[data-consumption-picker-apply]').click();
  await groupPicker.waitFor({state:'detached'});
  assert.equal(await groupBody.locator('tbody tr').count(),23);
  assert.equal(await groupBody.locator('[data-consumption-group-remove="smoke-dye-empty"]').count(),1);
  assert.equal(await groupBody.locator('tbody tr').filter({has:page.locator('[data-consumption-group-remove="smoke-dye-0"]')}).locator('td[data-table-column="price"]').textContent(),'2 ₽/г');
  assert.equal(await groupBody.locator('thead').count(),0,'Group composition shows only rows');
  assert.equal(await groupBody.locator('[data-consumption-group-remove]').count(),23);
  const groupTotals=groupBody.locator('[data-consumption-group-totals]');
  assert.equal(await groupTotals.locator('[data-consumption-group-count]').textContent(),'23 поз.');
  assert.match(await groupTotals.locator('[data-consumption-group-balance]').textContent(),/2\s120 г$/);
  assert.match(await groupTotals.locator('[data-consumption-group-value]').textContent(),/2,79 ₽\/г$/);
  const beforeScroll=(await groupTotals.boundingBox()).y;
  const groupScroll=groupBody.locator('[data-v2-body-scrollport]');
  await groupScroll.evaluate(node=>{node.scrollTop=node.scrollHeight;});
  assert.ok(await groupScroll.evaluate(node=>node.scrollTop>0));
  assert.ok(Math.abs((await groupTotals.boundingBox()).y-beforeScroll)<1,'Group totals stay visible while the composition scrolls');
  await groupBody.locator('[data-consumption-group-remove="smoke-stock-b"]').click();
  assert.equal(await groupTotals.locator('[data-consumption-group-count]').textContent(),'22 поз.');
  assert.match(await groupTotals.locator('[data-consumption-group-value]').textContent(),/2,79 ₽\/г$/);
  console.log('PASS: The mobile group keeps its count, physical mass and weighted unit cost above the scrolling composition');
  assert.equal(await groupPicker.locator('[data-consumption-group-remove]').count(),0);
  await groupBody.locator('[name="consumptionGroupName"]').fill('Тест расхода');
  await groupSave.click();
  await consumptionEditor.waitFor({state:'hidden'});
  assert.equal(consumptionGroupWrite.name,'Тест расхода');
  assert.equal(consumptionGroupWrite.unit,'г');
  assert.equal(consumptionGroupWrite.itemIds.length,22);
  assert.equal(new Set(consumptionGroupWrite.itemIds).size,22);
  assert.equal(consumptionGroupWrites,1,'Confirmed recovery must not submit a second group');
  await consumptionSearch.fill('');
  await consumptionGroupsTable.getByRole('button',{name:'Тест расхода',exact:true}).waitFor();
  console.log('PASS actual consumption group create through canonical planner; lost response reconciled without second write');
  smokeConsumptionGroups=smokeConsumptionGroups.filter(group=>group.groupId!=='ci-created-pool');
  console.log('PASS: Mobile consumption group uses the compact header, manufacturer menu and X table with group selection, filter and sort');
  groupPickerFixture=false;
  smokeStock.items.length=basePickerItemCount;
  smokeStock.items[0].baseUnitPrice=previousPickerPrice;
  smokeStock.items.forEach((item,index)=>{item.category=previousPickerCategories[index];});
  await openMobileWarehouseSection('orders');
  {
    const {default:ExcelJS}=await import('exceljs');
    const excel=page.locator('[data-orders-excel]');
    await excel.click();
    const choices=page.getByRole('menu',{name:'Обмен данными'});
    await choices.waitFor();
    assert.deepEqual(await choices.getByRole('menuitem').allTextContents(),['Выгрузить','Загрузить','Скачать шаблон']);
    const mobileAnchor=await excel.boundingBox(),mobileMenu=await choices.boundingBox();
    assert.ok(mobileMenu.y>=mobileAnchor.y+mobileAnchor.height&&mobileMenu.y-mobileAnchor.y<80);
    assert.equal(await page.locator('[data-v2-layer]:has([data-orders-excel-action])').count(),0);
    await page.keyboard.press('Escape');
    await choices.waitFor({state:'hidden'});
    await excel.click();
    const dl=page.waitForEvent('download');
    await page.locator('[data-orders-excel-action="template"]').click();
    const downloaded=await dl;
    assert.equal(downloaded.suggestedFilename(),'Заказы-шаблон.xlsx');
    const workbook=new ExcelJS.Workbook();
    await workbook.xlsx.readFile(await downloaded.path());
    const sheet=workbook.getWorksheet('Заказы');
    assert.equal(sheet.getCell('C1').value,'Номер счёта');
    assert.equal(sheet.getCell('A5').value,'Артикул');
    assert.equal(sheet.getCell('D5').value,'Цена за ед., ₽');
    assert.equal(sheet.getCell('A5').fill.fgColor.argb,'FF303238');
    assert.equal(sheet.getCell('D5').font.color.argb,'FFFFFFFF');
    assert.equal(sheet.columnCount,4,'The input template has only four columns');
    sheet.getCell('A2').value=new Date('2026-11-12');
    sheet.getCell('B2').value='Поставщик Excel';
    sheet.getCell('C2').value='00081';
    sheet.getCell('A4').value='13.11.2026';
    sheet.getCell('B4').value='Карта';
    sheet.getRow(6).values=['Т-01','',2,950];
    sheet.getRow(7).values=['','Оксид',1];
    sheet.getRow(12).values=['Дата заказа','Поставщик','Номер счёта'];
    sheet.getRow(13).values=['21.11.2026','Второй поставщик'];
    sheet.getRow(14).values=['Дата оплаты','Кошелёк','Примечание'];
    sheet.getRow(16).values=['Артикул','Наименование','Количество','Цена за ед., ₽'];
    sheet.getRow(17).values=['Т-03','',1];
    await excel.click();
    const pick=page.waitForEvent('filechooser');
    await page.locator('[data-orders-excel-action="import"]').click();
    await (await pick).setFiles({name:'История.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await workbook.xlsx.writeBuffer())});
    const review=page.locator('[data-orders-excel-review]');
    await review.getByText('В файле заказов: 2 · позиций: 3',{exact:true}).waitFor();
    assert.match(await review.textContent(),/00081.*Карта/);
    assert.match(await review.textContent(),/Второй поставщик/);
    assert.doesNotMatch(await review.textContent(),/Строк с ошибками/);
    assert.match(await review.textContent(),/не записаны/);
    await page.locator('.v2-layer--standard:has([data-orders-excel-review]) [data-v2-z-dismiss]:visible').click();
    await review.waitFor({state:'hidden',timeout:3000});
    await excel.click();
    const exportDownload=page.waitForEvent('download');
    await page.locator('[data-orders-excel-action="export"]').click();
    const exported=await exportDownload;
    assert.equal(exported.suggestedFilename(),'Заказы.xlsx');
    const orderExport=new ExcelJS.Workbook();
    await orderExport.xlsx.readFile(await exported.path());
    assert.ok(orderExport.getWorksheet('Заказы').rowCount>1,'Excel export includes listed order lines');
    console.log('PASS: Orders Excel uses the shared exchange menu, downloads a valid template and checks compressed order blocks without writing inventory or payments');
  }
  combinedFixture=true;
  const combinedA=smokeStock.items.find(item=>item.itemId==='smoke-stock-a');
  const combinedB=smokeStock.items.find(item=>item.itemId==='smoke-stock-b');
  const combinedOffersA=combinedA.supplierOffers,combinedOffersB=combinedB.supplierOffers,basePrimary=combinedA.primaryOfferId;
  const combinedCategory=combinedA.category,combinedType=combinedA.productType,secondCombinedCategory=combinedB.category;
  combinedA.category='Краситель с длинным названием для проверки одной строки';combinedA.productType='Гель';combinedB.category='Оксиданты';
  combinedA.primaryOfferId='combined-offer-a';
  combinedA.supplierOffers=[{offerId:'combined-offer-a',counterpartyId:'smoke-company',catalogItemId:'smoke-catalog-a',supplier:'Тестовый контрагент',supplierSku:'SUPPLIER-A-123',listPrice:1075.5},{offerId:'combined-offer-alternate',counterpartyId:'smoke-company-2',catalogItemId:'smoke-order-alternate',supplier:'Второй контрагент',supplierSku:'ALT-SUPPLIER-ABC',listPrice:130},{offerId:'combined-offer-alternate-new',counterpartyId:'smoke-company-2',catalogItemId:'smoke-order-alternate-new',supplier:'Второй контрагент',supplierSku:'ALT-SUPPLIER-NEW',listPrice:145}];
  combinedB.supplierOffers=[{offerId:'combined-offer-b',counterpartyId:'smoke-company-2',catalogItemId:'smoke-catalog-d',supplier:'Второй контрагент',supplierSku:'SUPPLIER-B-456',listPrice:150}];
  combinedB.balanceInThresholdUnit=1;
  await page.locator('[data-inventory-add-order]').click();
  const combinedQ=page.locator('[data-combined-order]');
  await combinedQ.waitFor({state:'visible'});
  const combinedTable=combinedQ.locator('[data-order-mobile-list] table');
  const combinedRows=combinedTable.locator('tbody tr:has([data-order-seed-check])');
  await combinedRows.first().waitFor({state:'attached'});
  assert.equal(await combinedTable.locator('tbody tr:visible [data-order-seed-check]').count(),2,
    'Minimum stock products: '+JSON.stringify(await combinedRows.evaluateAll(rows=>rows.map(row=>({hidden:row.hidden,text:row.innerText.slice(0,200)})))));
  assert.equal(await page.locator('[data-inventory-order-criteria]').count(),0);
  assert.equal(await combinedQ.locator('[name="orderCatalogNote"]').count(),1);
  assert.doesNotMatch(await combinedTable.innerText(),/SUPPLIER-/,'Supplier articles are absent before forming the order');
  assert.equal(await combinedQ.locator('[data-order-counterparty-menu],[name="orderSeedSupplier"],[name="orderCatalogMode"]').count(),0);
  assert.equal(await combinedTable.locator('tbody tr:visible').filter({hasText:'Тестовый краситель'}).count(),1,'One row per stock product');
  assert.equal(await combinedTable.locator('tbody tr:visible').filter({hasText:'Тестовый краситель'}).locator('[data-order-unit-price]').textContent(),'1 075,5','Primary supplier price by default');
  assert.equal(await combinedQ.locator('[data-inventory-order-create]').isVisible(),false);
  for(const key of ['settings','search','filter','sort'])assert.ok(await combinedQ.locator('[data-v2-q-header] [data-order-catalog-'+key+']').isVisible());
  assert.ok(await combinedQ.evaluate(node=>node.querySelector('[data-order-catalog-settings]').getBoundingClientRect().right<=node.querySelector('[data-order-catalog-search]').getBoundingClientRect().left),'Settings are to the left of search');
  const checkCombinedGroupBands=async()=>{
    const groups=await combinedTable.locator('tr[data-table-group-level]:visible').evaluateAll(rows=>rows.map(row=>{
      const band=row.querySelector('.stock-document-group-band'),summary=band.querySelector('summary'),count=band.querySelector('[data-stock-group-count]');
      const rect=el=>el.getBoundingClientRect();
      const bounds=rect(row),title=rect(summary),number=rect(count),range=document.createRange();range.selectNodeContents(count);
      return {display:getComputedStyle(band).display,height:bounds.height,midline:Math.abs((title.top+title.bottom-number.top-number.bottom)/2),
        lines:range.getClientRects().length,width:count.clientWidth,scroll:count.scrollWidth,edge:bounds.right-number.right,label:summary.textContent,nameBeforeCount:title.left<number.left};
    }));
    assert.ok(groups.length>=2,'Expected nested product groups');
    for(const group of groups)assert.ok(group.display==='flex'&&Math.abs(group.height-30)<=.5&&group.midline<=2&&group.lines===1&&group.scroll<=group.width+1&&group.edge>=0&&group.edge<=12&&group.nameBeforeCount,'Group title and count share one 30px row '+JSON.stringify(group));
  };
  await checkCombinedGroupBands();
  const orderGroupCounter=(level,title)=>combinedTable.locator('tr[data-table-group-level="'+level+'"]:visible').filter({has:page.locator('summary').filter({hasText:title})}).locator('[data-stock-order-group-key]');
  assert.equal(await orderGroupCounter('system','Тест').textContent(),'2 / 0');
  await page.setViewportSize({width:320,height:844});
  await checkCombinedGroupBands();
  await page.setViewportSize({width:390,height:844});
  assert.deepEqual(await combinedTable.locator('colgroup col').evaluateAll(nodes=>nodes.map(el=>el.dataset.tableColumn)),['identity','order-quantity','total']);
  assert.equal(await combinedTable.locator('thead').count(),0,'No header on mobile');
  const combinedWidth=await combinedTable.evaluate(el=>({table:el.getBoundingClientRect().width,container:el.parentElement.clientWidth,scroll:el.parentElement.scrollWidth,minimum:getComputedStyle(el).minWidth,overflow:getComputedStyle(el.parentElement).overflowX}));
  assert.ok(combinedWidth.table<=combinedWidth.container+1&&combinedWidth.scroll<=combinedWidth.container+1,'Four compact columns without horizontal scroll '+JSON.stringify(combinedWidth));
  const firstPaint=combinedRows.filter({has:page.locator('[data-order-unit-price][title$="Тестовый контрагент"]')}).filter({hasText:'Тестовый краситель'});
  const oxidant=combinedRows.filter({has:page.locator('[data-order-unit-price][title$="Второй контрагент"]')}).filter({hasText:'Тестовый оксидант'});
  const paintQuantity=firstPaint.locator('input[type="number"]'),oxidantQuantity=oxidant.locator('input[type="number"]');
  assert.ok(await firstPaint.locator('[data-order-unit-price]').evaluate(node=>{
    const range=document.createRange();range.selectNodeContents(node);
    return getComputedStyle(node).textOverflow!=='ellipsis'&&range.getBoundingClientRect().width<=node.parentElement.clientWidth;
  }),'A four-digit decimal price is readable without truncation');
  const quantityGeometry=await paintQuantity.evaluate(input=>{
    const css=getComputedStyle(input),box=input.getBoundingClientRect(),cell=input.closest('td').getBoundingClientRect(),control=input.closest('.inventory-order-mobile-quantity').getBoundingClientRect();
    const cols=[...input.closest('table').querySelectorAll('col')].map(col=>[col.dataset.tableColumn,col.getBoundingClientRect().width,getComputedStyle(col).width]);
    return {width:box.width,height:box.height,font:css.fontSize,border:css.borderBottomWidth,fits:box.bottom<=Math.min(cell.bottom,control.bottom),cell:cell.width,control:control.width,cols,row:[...input.closest('tr').cells].map(td=>[td.dataset.tableColumn,td.getBoundingClientRect().width,getComputedStyle(td).display]),bodyDisplay:getComputedStyle(input.closest('tbody')).display};
  });
  assert.ok(Math.abs(quantityGeometry.width-70)<=1&&quantityGeometry.height===36&&quantityGeometry.font==='16px'&&quantityGeometry.border==='1px'&&quantityGeometry.fits,'Same field as mobile movements '+JSON.stringify(quantityGeometry));
  assert.equal(await paintQuantity.inputValue(),'','Suggested quantity is not included');
  assert.equal(await paintQuantity.getAttribute('placeholder'),'1');
  assert.equal(await oxidantQuantity.getAttribute('placeholder'),'3');
  const settingsToggle=combinedQ.locator('[data-order-catalog-settings]');
  const settingsMenu=page.locator('.v2-layer-portal.is-anchored [data-order-catalog-settings-menu]');
  await settingsToggle.click();
  await settingsMenu.waitFor({state:'visible'});
  assert.equal(await settingsMenu.locator('.ui-select__control .ui-select__chevron').count(),3,'Three existing selectors');
  assert.equal(await settingsMenu.locator('select').count(),0,'No system select controls');
  assert.ok(await settingsMenu.locator('.ui-select__control').evaluateAll(nodes=>nodes.every(node=>parseFloat(getComputedStyle(node).borderTopLeftRadius)>0)),'Standard rounded selectors');
  const combinedPick=async(name,value)=>{
    const control=settingsMenu.locator('input[name="'+name+'"]').locator('..').locator('[data-ui-select-trigger]');
    const before=await settingsMenu.evaluate(node=>node.getBoundingClientRect().height);
    await control.click();
    const dropdown=page.locator('.v2-layer-portal.is-anchored [data-v2-x-role="picker"] [data-ui-selector]');
    await dropdown.waitFor({state:'visible'});
    assert.equal(await settingsMenu.locator('[data-ui-selector]').count(),0,'Options are in a separate dropdown, not inside settings');
    assert.equal(await settingsMenu.evaluate(node=>node.getBoundingClientRect().height),before,'Settings do not expand when choosing an option');
    assert.ok(await control.evaluate((node)=>{
      const picker=[...document.querySelectorAll('.v2-layer-portal.is-anchored [data-v2-x-role="picker"]')].at(-1)?.querySelector('.v2-layer--bottom');
      if(!picker)return false;
      const anchor=node.getBoundingClientRect(),box=picker.getBoundingClientRect();
      return Math.min(Math.abs(box.top-anchor.bottom),Math.abs(anchor.top-box.bottom))<=12;
    }),'Picker is anchored below or above its field, not a bottom sheet');
    if(name==='combinedStockMode')assert.deepEqual(await dropdown.locator('.ui-selector__option-label').allTextContents(),['Минимальный','Критический','Каталог']);
    await dropdown.locator('[data-ui-select-option][data-value="'+value+'"]').click();
    await dropdown.waitFor({state:'detached'});
    assert.ok(await settingsMenu.isVisible(),'The parent settings stay open');
  };
  await combinedPick('combinedManufacturer','Тест');
  assert.ok(await combinedQ.locator('[data-order-catalog-settings]').getAttribute('aria-pressed')==='true');
  await combinedPick('combinedManufacturer','');
  await combinedPick('combinedStockMode','minimum');
  assert.equal(await combinedTable.locator('tbody tr:visible [data-order-seed-check]').count(),1,'Critical stock is narrower');
  assert.equal(await oxidantQuantity.getAttribute('placeholder'),'1');
  await combinedPick('combinedStockMode','all');
  assert.equal(await combinedTable.locator('tbody tr:visible [data-order-seed-check]').count(),2,'All suppliers uses the internal stock catalog');
  await combinedPick('combinedSupplier','smoke-company');
  assert.equal(await combinedTable.locator('tbody tr:visible [data-order-seed-check]').count(),1,'A supplier only narrows the stock catalog');
  assert.equal(await combinedRows.filter({hasText:'Гель'}).count(),0,'Supplier-only product is not added here');
  await combinedPick('combinedSupplier','');
  await combinedPick('combinedStockMode','target');
  await combinedPick('combinedSupplier','smoke-company-2');
  assert.equal(await combinedTable.locator('tbody tr:visible [data-order-seed-check]').count(),2);
  assert.equal(await combinedTable.locator('tbody tr:visible').filter({hasText:'Тестовый краситель'}).locator('[data-order-unit-price]').textContent(),'130','Changing supplier uses its exact quote');
  await combinedPick('combinedSupplier','');
  await settingsMenu.evaluate(node=>node.closest('[data-modal]')?.v2Close?.());
  await settingsMenu.waitFor({state:'detached'});
  const combinedSearch=combinedQ.locator('[data-order-catalog-search]');
  await combinedSearch.fill('краситель');
  assert.equal(await combinedTable.locator('tbody tr:visible [data-order-seed-check]').count(),1);
  await combinedSearch.fill('');
  await combinedQ.locator('[name="orderCatalogNote"]').fill('Общий тест');
  await firstPaint.locator('[data-order-seed-check]').check();
  assert.equal(await paintQuantity.inputValue(),'1','Checking confirms the suggestion');
  await paintQuantity.focus();
  await page.evaluate(()=>document.documentElement.classList.add('keyboard-open'));
  await page.setViewportSize({width:390,height:540});
  await page.waitForFunction(()=>{
    const input=document.activeElement,body=input?.closest('[data-v2-q-body]');
    if(!body||!input.name.startsWith('orderPackages-'))return false;
    const field=input.getBoundingClientRect(),scroll=body.getBoundingClientRect();
    return field.top>=scroll.top&&field.bottom<=Math.min(scroll.bottom,window.innerHeight);
  },null,{timeout:5000});
  await paintQuantity.fill('2');
  await paintQuantity.blur();
  await page.evaluate(()=>document.documentElement.classList.remove('keyboard-open'));
  await page.setViewportSize({width:390,height:844});
  assert.equal(await firstPaint.locator('[data-inventory-order-line-total]').textContent(),'2 151');
  assert.equal(await firstPaint.locator('input[name^="orderPrice-"]').getAttribute('type'),'hidden');
  await oxidantQuantity.fill('3');
  assert.equal(await orderGroupCounter('system','Тест').textContent(),'2 / 5');
  assert.equal(await combinedQ.locator('[data-inventory-order-total]').textContent(),'5 / 2 601 ₽','Overall total counts units, not product names');
  assert.ok(await combinedQ.locator('[data-inventory-order-total]').evaluate(node=>node.scrollWidth<=node.clientWidth+1),'Units and price fit in the summary');
  assert.equal(await orderGroupCounter('value','Гель').textContent(),'1 / 2');
  assert.equal(await orderGroupCounter('group','Оксиданты').textContent(),'1 / 3');
  await checkCombinedGroupBands();
  const combinedSubmit=combinedQ.locator('[data-v2-q-header] [data-inventory-order-create]');
  await combinedSubmit.click();
  await combinedQ.waitFor({state:'detached',timeout:20000});
  assert.equal(combinedWrites.length,2);
  assert.deepEqual(combinedWrites.map(order=>[order.supplier,order.note,...order.lines.map(line=>[line.offerId,line.packages,line.sku])]).sort((a,b)=>a[0].localeCompare(b[0],'ru')),
    [['Второй контрагент','Общий тест',['combined-offer-b',3,'SUPPLIER-B-456']],['Тестовый контрагент','Общий тест',['combined-offer-a',2,'SUPPLIER-A-123']]]);
  const formedFixture=smokeStock.orders.find(order=>order.supplier==='Тестовый контрагент'&&order.orderId.startsWith('77881234-9abc-4def-8123-123456789ab'));
  await page.locator('[data-inventory-order="'+formedFixture.orderId+'"]').click();
  const formedDocument=page.locator('[data-v2-z-layer]').filter({has:page.locator('[data-order-document-totals]')});
  const formedSummary=formedDocument.locator('[data-inventory-order-z-summary]');
  await shell.locator('.v2-header__title').filter({hasText:'Тестовый контрагент'}).waitFor({state:'visible'});
  assert.equal(await shell.locator('.v2-header__title').innerText(),'Тестовый контрагент');
  assert.doesNotMatch(await formedSummary.innerText(),/Тестовый контрагент/,'The supplier is not repeated in the body');
  assert.equal(await formedSummary.locator('[data-order-document-number]').textContent(),'№ '+formedFixture.orderId.replaceAll('-','').slice(0,12).toUpperCase());
  assert.equal(await formedSummary.locator('[data-order-document-date]').textContent(),'03.01.2026');
  assert.equal(await formedSummary.locator('[name="orderMobileNote"]').inputValue(),'Общий тест');
  assert.doesNotMatch(await formedSummary.innerText(),/Итог/u);
  const selectAllOrderRows=formedSummary.locator('[data-order-select-all]');
  await selectAllOrderRows.waitFor({state:'visible'});
  const formedTotals=formedSummary.locator('[data-order-document-totals]');
  const checkFormedOrderLayout=async()=>{
    assert.ok(await formedDocument.evaluate(node=>{
      const rect=selector=>node.querySelector(selector).getBoundingClientRect();
      const bounds=rect('[data-order-document-tools]'),primary=rect('[data-order-action="pay"]'),nav=rect('[data-v2-z-dismiss]'),
        supplier=rect('[data-order-action="supplier"]'),plus=rect('[data-order-action="add"]'),share=rect('[data-order-action="export"]');
      const center=box=>(box.top+box.bottom)/2;
      return Math.abs(center(nav)-center(primary))<=2&&primary.bottom<=share.top&&primary.width<bounds.width
        &&Math.abs(center(supplier)-center(share))<=2&&Math.abs(center(plus)-center(share))<=2
        &&Math.abs(supplier.left-bounds.left)<=2&&supplier.right<=plus.left&&plus.left-supplier.right<=16&&plus.right<=share.left
        &&getComputedStyle(node.querySelector('[data-order-action="add"]')).borderTopWidth==='0px'
        &&node.querySelector('[data-order-document-primary] [data-order-action="pay"]')
        &&node.querySelector('[data-order-action="export"]').classList.contains('ui-button--secondary');
    }),'Main action beside Back; supplier at left with Add then Share below');
    assert.ok(await formedSummary.evaluate(node=>{
      const rect=selector=>node.querySelector(selector).getBoundingClientRect();
      const number=rect('[data-order-document-number]'),date=rect('[data-order-document-date]'),note=rect('[data-order-document-note]');
      const totals=rect('.ui-table-totals'),check=rect('.ui-table-totals>.ui-compact-check'),amount=rect('[data-order-document-totals]');
      return Math.abs(number.top-date.top)<=2&&number.right<=date.left&&note.bottom<=number.top&&date.bottom<=totals.top
        &&Math.abs(check.left-totals.left)<=2&&Math.abs(amount.right-totals.right)<=2&&check.right<=amount.left;
    }),'Note comes first, then number/date on one line, then totals');
  };
  await checkFormedOrderLayout();
  await page.setViewportSize({width:320,height:844});
  await checkFormedOrderLayout();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await formedTotals.textContent(),'1 поз. / 2 шт. / 2 151 ₽');
  assert.ok(await formedTotals.evaluate(node=>{
    const range=document.createRange();range.selectNodeContents(node);
    const lines=node.closest('[data-inventory-order-z-summary]').nextElementSibling;
    return range.getClientRects().length===1&&range.getBoundingClientRect().width<=node.clientWidth&&lines.hasAttribute('data-inventory-order-z-lines')&&lines.getBoundingClientRect().top>=node.getBoundingClientRect().bottom;
  }),'One readable totals line immediately above the order rows');
  assert.doesNotMatch(await formedSummary.innerText(),/Всего|Итого:/);
  assert.match(await formedDocument.locator('[data-inventory-order-z-lines]').innerText(),/SUPPLIER-A-123/);
  assert.equal(await formedDocument.locator('[data-order-action="invoice"],[data-order-action="unavailable"]').count(),0);
  await formedDocument.locator('[data-order-action="supplier"]').click();
  const supplierOptions=page.locator('.v2-layer-portal.is-anchored [data-order-supplier-option]');
  await supplierOptions.filter({hasText:'Второй контрагент'}).waitFor({state:'visible'});
  await supplierOptions.filter({hasText:'Тестовый контрагент'}).click();
  await supplierOptions.first().waitFor({state:'detached'});
  await formedDocument.locator('[data-order-action="export"]').click();
  const exportOptions=page.locator('.v2-layer-portal.is-anchored [data-order-export-format]');
  assert.deepEqual(await exportOptions.allTextContents(),['PDF','Excel']);
  await page.evaluate(()=>{
    const NativeClick=HTMLAnchorElement.prototype.click;
    window.__orderExportDelivery=null;
    window.__nativeOrderAnchorClick=NativeClick;
    HTMLAnchorElement.prototype.click=function(){
      if(this.download.startsWith('zakaz_')){
        window.__orderExportDelivery=fetch(this.href).then(r=>r.text()).then(body=>({name:this.download,body}));
        return;
      }
      return NativeClick.call(this);
    };
  });
  const expectedExport=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/inventory/orders/'+formedFixture.orderId+'/export/xlsx'),{timeout:10000});
  await exportOptions.filter({hasText:'Excel'}).click();
  const response=await expectedExport;
  assert.equal(response.status(),200);
  try{await exportOptions.first().waitFor({state:'detached',timeout:6000});}
  catch(error){throw new Error('Order export failed: '+await page.locator('[data-order-export-error]').allTextContents(),{cause:error});}
  const deliveredOrder=await page.evaluate(()=>window.__orderExportDelivery);
  assert.match(deliveredOrder?.name||'',/^zakaz_[A-F0-9]+\.xlsx$/);
  assert.equal(deliveredOrder.body,'synthetic order export');
  await page.evaluate(()=>{
    HTMLAnchorElement.prototype.click=window.__nativeOrderAnchorClick;delete window.__nativeOrderAnchorClick;
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files?.[0]?.type==='application/pdf'});
    Object.defineProperty(navigator,'share',{configurable:true,value:({files,title})=>{
      window.__mockSharedOrder=files[0].text().then(body=>({name:files[0].name,body,title}));
      return Promise.resolve();
    }});
  });
  await formedDocument.locator('[data-order-action="export"]').click();
  const shareOrder=page.locator('.v2-layer-portal.is-anchored [data-order-export-format="pdf"]');
  await shareOrder.click({timeout:12000});
  await shareOrder.waitFor({state:'detached'});
  const sharedOrder=await page.evaluate(()=>window.__mockSharedOrder);
  assert.match(sharedOrder?.name||'',/^zakaz_[A-F0-9]+\.pdf$/);
  assert.equal(sharedOrder.body,'synthetic order export');
  await page.evaluate(()=>{delete navigator.canShare;delete navigator.share;});
  const purchaseOrderFooter=formedDocument.locator('.inventory-order-footer-actions');
  const assertOrderFooter=async (paid=false,doc=formedDocument)=>{
    const expected=paid?'Отменить':'Удалить';
    const action=doc.locator('.inventory-order-footer-actions button');
    if(!paid){
      assert.equal(await action.count(),0,'No permanent Delete below the order');
      assert.equal(await doc.locator('[data-order-action="selection"]').count(),0,'No selection actions without selecting rows');
      return;
    }
    assert.equal(await action.count(),1,'One bottom action, no hidden duplicate');
    assert(await action.isVisible());
    assert.equal(await action.textContent(),expected);
    assert.equal(await doc.locator(paid?'[data-order-z-delete]':'[data-order-z-cancel-payment]').count(),0);
    if(await doc.locator('[data-order-mobile-inline]').count()){
      assert.equal(await action.evaluate(button=>{
        const footer=button.closest('.inventory-order-footer-actions'),rows=footer.previousElementSibling;
        return rows?.hasAttribute('data-inventory-order-z-lines')&&!footer.classList.contains('modal-actions')&&
          getComputedStyle(footer).position==='static'&&
          footer.getBoundingClientRect().top-rows.getBoundingClientRect().bottom>=19;
      }),true,'The mobile destructive action stays in flow with a standard gap after the table');
    }
  };
  const captureFixturePayment=async (number,split=false,doc=formedDocument,desktop=false,browserPage=page)=>{
    await assertOrderFooter(false,doc);
    await doc.locator(desktop?'[data-order-z-pay]':'[data-order-action="pay"]').click();
    const numberField=browserPage.locator('[name="inventoryOrderSupplierInvoiceNumber"]');
    try{await numberField.waitFor({state:'visible'});}catch(error){
      console.error('Order payment diagnostic:',await browserPage.evaluate(()=>({notice:[...document.querySelectorAll('[role="dialog"]')].map(node=>node.innerText.slice(0,600)),payment:document.querySelectorAll('[data-inventory-order-payment]').length})));
      throw error;
    }
    assert.equal(await browserPage.getByLabel('Счёт №',{exact:true}).count(),1);
    assert.equal(await numberField.getAttribute('required'),null);
    if(number)await numberField.fill(number);
    const payment=browserPage.locator('[data-inventory-order-payment]');
    assert.equal(await payment.evaluate(node=>!!node.closest('[data-v2-x-role]')),true);
    const rows=payment.locator('[data-payment-allocation-row]');
    const wallet=async(index,id)=>{
      await rows.nth(index).locator('[data-ui-select-trigger]').click();
      await browserPage.locator('[data-ui-selector] [data-ui-select-option][data-value="wallet:'+id+'"]').click();
    };
    const date=payment.locator('[name="inventoryOrderPaidDate"]');
    assert.match(await date.inputValue(),/^\d{4}-\d{2}-\d{2}$/);
    if(split){
      await payment.locator('[data-date-picker-open]').click();
      const picker=browserPage.locator('.calendar-picker-popup');
      for(const [name,value] of [['sharedDatePickerYear','2012'],['sharedDatePickerMonth','5']]){
        const field=picker.locator('[name="'+name+'"]');
        await field.locator('..').locator('[data-ui-select-trigger]').click();
        await browserPage.locator('[data-ui-select-option][data-value="'+value+'"]').click();
        assert.equal(await field.inputValue(),value);
      }
      await picker.locator('[data-calendar-date="2012-06-15"]').click();
      assert.equal(await date.inputValue(),'2012-06-15');
      await picker.waitFor({state:'detached'});
    }
    const submit=payment.locator('[data-inventory-order-pay-save]');
    const parse=value=>Number(value.replace(/\s/g,'').replace(',','.'));
    const firstAmount=rows.first().locator('[data-payment-allocation-amount]');
    const total=parse(await firstAmount.inputValue());
    assert(total>0);
    assert(await submit.isDisabled());
    await wallet(0,'smoke-wallet-0');
    if(split){
      await firstAmount.fill(String(total+1));
      assert(await submit.isDisabled(),'Overpayment must not be posted');
      await firstAmount.fill('100');
      assert(await submit.isDisabled(),'Partial draft must not be posted');
      assert.equal(await rows.count(),2);
      assert.equal(parse(await rows.nth(1).locator('[data-payment-allocation-amount]').inputValue()),total-100);
      await wallet(1,'smoke-wallet-1');
    }
    await submit.click();
    await numberField.waitFor({state:'detached'});
    await doc.locator(desktop?'[data-order-z-receive]':'[data-order-action="receive"]').waitFor({state:'visible'});
    assert.equal(await doc.locator('[data-order-action="export"],[data-order-action="supplier-return"],[data-order-z-export],[data-order-z-return]').count(),0);
    await assertOrderFooter(true,doc);
  };
  formedFixture.reconciliationSupported=true;
  formedFixture.lines.forEach((line,index)=>{line.lineId='mobile-receipt-original-'+index;});
  await captureFixturePayment('');
  assert.equal(orderPaymentWrites.length,1);
  assert.equal(Object.hasOwn(orderPaymentWrites[0],'supplierInvoiceNumber'),false);
  assert.equal(await formedDocument.locator('[data-order-document-invoice]').count(),0);
  assert(await formedDocument.locator('[data-order-document-paid-date]').isVisible(),'Payment date remains visible without an invoice number');
  const paidNoteField=formedDocument.locator('[name="orderMobileNote"]');
  assert.equal(await formedDocument.locator('[data-order-action="edit"]').count(),0);
  assert.equal(await paidNoteField.inputValue(),'Общий тест');
  const shortHeight=await paidNoteField.evaluate(node=>node.getBoundingClientRect().height);
  assert(shortHeight<=49,'Short note must begin at one-line height');
  await paidNoteField.fill('Первая строка\nВторая строка\nТретья строка');
  assert(await paidNoteField.evaluate(node=>node.getBoundingClientRect().height)>shortHeight,'Long note grows');
  await paidNoteField.fill('Уточнение после оплаты');
  await formedDocument.locator('[data-order-action="save"]').click();
  await formedDocument.locator('[data-order-action="save"]').waitFor({state:'detached'});
  assert.equal(await paidNoteField.inputValue(),'Уточнение после оплаты');
  assert.equal(orderPaymentWrites.length,1,'Note edit is not a payment');
  assert.equal(editedOrderWrites.length,0,'Note edit is not a line edit');
  const replacementHint=formedDocument.locator('[data-order-line-result]');
  const paidRow=formedDocument.locator('[data-order-receipt-row="0"]');
  await paidRow.locator('[data-table-column="order-total"]').click();
  await page.locator('[data-order-stock-choice="smoke-stock-b"]').click();
  assert.match(await replacementHint.textContent(),/Вместо .+ — .+/);
  assert.equal(editedOrderWrites.length,0);
  assert.equal(orderReceiptWrites.length,0);
  await formedDocument.locator('[data-order-mobile-shortage]').click();
  await replacementHint.waitFor({state:'detached'});
  console.log('PASS: tapping a paid mobile order row opens substitution directly, without the editor');
  await formedDocument.evaluate(node=>node.v2Close?.());
  await formedDocument.waitFor({state:'detached'});

  await page.locator('[data-inventory-add-order]').click();
  await combinedQ.waitFor({state:'visible'});
  await paintQuantity.waitFor({state:'visible'});
  assert.equal(await paintQuantity.getAttribute('placeholder'),'1');
  await paintQuantity.fill('5');
  await settingsToggle.click();
  await settingsMenu.waitFor({state:'visible'});
  await combinedPick('combinedSupplier','smoke-company-2');
  const alternatePaint=combinedTable.locator('tbody tr:visible:has([data-order-seed-check])').filter({has:page.locator('[data-order-unit-price][title$="Второй контрагент"]')}).filter({hasText:'Тестовый краситель'});
  const alternateQuantity=alternatePaint.locator('input[type="number"]');
  assert.equal(await alternateQuantity.inputValue(),'','Filtering does not choose an alternate offer');
  assert.equal(await paintQuantity.inputValue(),'5','Filtering retains the first supplier quantity');
  assert.equal(await combinedQ.locator('[data-inventory-order-total]').textContent(),'5 / 5 377,5 ₽');
  await settingsMenu.evaluate(node=>node.closest('[data-modal]')?.v2Close?.());
  await settingsMenu.waitFor({state:'detached'});
  await alternatePaint.locator('[data-order-seed-check]').check();
  assert.equal(await alternateQuantity.inputValue(),'5','Explicit supplier switch retains the entered quantity');
  assert.equal(await paintQuantity.inputValue(),'','The first supplier is no longer in the order');
  assert.equal(await alternatePaint.locator('[data-order-unit-price]').textContent(),'130');
  assert.equal(await combinedQ.locator('[data-inventory-order-total]').textContent(),'5 / 650 ₽');
  await combinedSubmit.click();
  await combinedQ.waitFor({state:'detached',timeout:20000});
  assert.equal(combinedWrites.length,3,'Only one order was created after switching');
  const switchedOrder=combinedWrites.at(-1);
  assert.equal(switchedOrder.supplier,'Второй контрагент');
  assert.deepEqual(switchedOrder.lines.map(line=>[line.offerId,line.packages,line.packPrice,line.sku]),[['combined-offer-alternate',5,130,'ALT-SUPPLIER-ABC']]);
  await formedDocument.waitFor({state:'visible'});
  assert.equal(await formedDocument.locator('[data-order-action="edit"]').count(),0,'No second order editor');
  const inline=formedDocument.locator('[data-order-mobile-inline]');
  const orderNoteField=formedDocument.locator('[name="orderMobileNote"]');
  const editorSave=formedDocument.locator('[data-order-action="save"]');
  assert.equal(await orderNoteField.inputValue(),'','New note can be entered directly');
  const initialPrice=inline.locator('[name="orderZ-packPrice-0"]');
  const displayedPrice=await initialPrice.inputValue();
  await initialPrice.focus();
  await initialPrice.blur();
  assert.equal(await editorSave.count(),0,'Focusing a field does not offer Save');
  await initialPrice.fill('777');
  assert.ok(await editorSave.isVisible(),'An actual edit offers Save');
  assert.equal(await formedDocument.locator('[data-order-action="pay"]').count(),0,'Pay is replaced, not duplicated');
  assert.equal(await formedDocument.locator('[data-order-document-primary] [data-order-action="save"]').count(),1,'Save occupies the primary action slot');
  await initialPrice.fill(displayedPrice);
  assert.equal(await editorSave.count(),0,'Restoring the displayed price removes Save again');
  assert.equal(await formedDocument.locator('[data-order-document-primary] [data-order-action="pay"]').count(),1,'Pay returns to the same slot');
  await orderNoteField.fill('Забрать после обеда');
  await editorSave.click();
  await editorSave.waitFor({state:'detached'});
  assert.deepEqual(orderNoteWrites.map(write=>write.note),['Уточнение после оплаты','Забрать после обеда']);
  assert.equal(await orderNoteField.inputValue(),'Забрать после обеда');
  assert.equal(await inline.locator('table thead').count(),0,'No header band on the mobile order');
  assert.equal(await inline.locator('colgroup col').last().getAttribute('data-table-column'),'actions');
  const purchaseFieldRail=inline.locator('[data-stock-mobile-table-scroll]');
  for(const width of [320,390,430]){
    await page.setViewportSize({width,height:844});
    const result=await purchaseFieldRail.evaluate(view=>{
      view.scrollLeft=0;
      const name=view.querySelector('tbody [data-table-column="identity"]'),field=view.querySelector('tbody [data-table-column="order-price"] input');
      const moving=view.querySelector('tbody [data-table-column="order-quantity"]');
      const visibleRight=view.getBoundingClientRect().right;
      const nameBefore=name.getBoundingClientRect().left,movingBefore=moving.getBoundingClientRect().left;
      const visibleAtOpen=field.getBoundingClientRect().right<=visibleRight+1&&
        moving.querySelector('input').getBoundingClientRect().width>0&&
        name.querySelector('strong').getBoundingClientRect().width>0;
      const cs=getComputedStyle(field),canvas=document.createElement('canvas'),context=canvas.getContext('2d');
      context.font=[cs.fontWeight,cs.fontSize,cs.fontFamily].join(' ');
      const completePrice=context.measureText('1389,75').width<field.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
      view.scrollLeft=64;
      const pinned=Math.abs(name.getBoundingClientRect().left-nameBefore)<1;
      const moves=moving.getBoundingClientRect().left<movingBefore-20;
      const measuredScroll=view.scrollLeft;
      view.scrollLeft=view.scrollWidth;
      const end=view.querySelector('tbody [data-table-column="actions"] button:last-child')?.getBoundingClientRect();
      const wholeRightControl=!end||(end.right<=view.getBoundingClientRect().right+1&&end.width>0);
      view.scrollLeft=Math.max(0,view.scrollLeft-42);
      const output=view.querySelector('tbody [data-table-column="order-total"] output'),range=document.createRange();
      range.selectNodeContents(output);
      const total=range.getBoundingClientRect();
      const wholeTotal=total.width>0&&total.left>=name.getBoundingClientRect().right-1&&total.right<=view.getBoundingClientRect().right;
      view.scrollLeft=0;
      return {pinned,moves,completePrice,wholeRightControl,wholeTotal,measuredScroll,visibleAtOpen};
    });
    assert.ok(result.pinned&&result.moves&&result.completePrice&&result.wholeRightControl&&result.wholeTotal&&result.visibleAtOpen&&result.measuredScroll>20,
      'Sticky name, moving columns, full price and rightmost controls at '+width+'px: '+JSON.stringify(result));
  }
  const editorRows=inline.locator('table tbody tr');
  const orderAdd=formedDocument.locator('[data-order-action="add"]');
  assert.equal(await orderAdd.getAttribute('aria-label'),'Добавить позицию');
  const titleBefore=await editorRows.first().locator('[data-order-mobile-replace] strong').textContent();
  assert.ok(titleBefore&&titleBefore!=='Позиция','Keep the actual product name in the pinned column');
  const articleControl=editorRows.first().locator('td[data-table-column="article"] [data-ui-select-trigger]');
  assert.ok(await articleControl.isVisible());
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    assert.ok(await editorRows.first().evaluate(row=>{
      const title=row.querySelector('[data-order-mobile-replace]').getBoundingClientRect(),cell=row.getBoundingClientRect();
      return title.height>0&&title.top>=cell.top&&title.bottom<=cell.bottom
        &&[...row.querySelectorAll('input[type="number"]')].every(input=>{
          const field=input.getBoundingClientRect(),wrapper=input.closest('.stock-inline-cell').getBoundingClientRect();
          return field.height===36&&field.top>=cell.top&&field.bottom<=Math.min(cell.bottom,wrapper.bottom)+.5;
        });
    }),'Both numeric fields and the name are fully within the compact order row');
  }
  // Simulate the native keyboard's visual inset without shrinking the layout
  // viewport, with an order as long as a real supplier invoice.
  await editorRows.first().evaluate(row=>{
    const body=row.closest('[data-v2-z-body]');
    Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:1});
    Object.defineProperty(window.visualViewport,'height',{configurable:true,value:500});
    for(let i=0;i<15;i++){
      const extra=row.cloneNode(true);
      extra.setAttribute('data-keyboard-test-row','');
      extra.querySelectorAll('input,button,select').forEach(node=>node.replaceWith(document.createTextNode('1')));
      row.before(extra);
    }
    body.scrollTop=0;
    row.querySelector('[name="orderZ-packages-0"]').focus({preventScroll:true});
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  try{
    await page.waitForFunction(()=>{
      const body=document.querySelector('[data-table-document-scroll]'),field=document.activeElement;
      if(!body?.contains(field)||!field.name.startsWith('orderZ-packages-'))return false;
      const rail=field.closest('[data-stock-mobile-table-scroll]'),bounds=body.getBoundingClientRect();
      const f=field.getBoundingClientRect();
      const note=body.querySelector('[name="orderMobileNote"]').getBoundingClientRect();
      const totals=body.querySelector('[data-table-scroll-totals]').getBoundingClientRect();
      const visibleRows=[...rail.querySelectorAll('tbody tr')].filter(row=>{
        const r=row.getBoundingClientRect();
        return r.top>=totals.bottom-1&&r.bottom<=bounds.bottom+1;
      });
      return document.documentElement.classList.contains('keyboard-open')&&body.scrollTop>0&&
        rail.scrollHeight<=rail.clientHeight+1&&rail.scrollTop===0&&
        note.bottom<=totals.top&&Math.abs(totals.top-bounds.top)<=2&&visibleRows.length>=3&&
        f.top>=totals.bottom-1&&f.bottom<=Math.min(bounds.bottom,window.visualViewport.height)&&window.scrollY===0;
    },null,{timeout:5000});
  }catch(error){
    const geometry=await page.evaluate(()=>{
      const body=document.querySelector('[data-table-document-scroll]'),field=document.activeElement;
      const rect=node=>node?.getBoundingClientRect().toJSON();
      const rail=body?.querySelector('[data-stock-mobile-table-scroll]');
      return {keyboard:document.documentElement.classList.contains('keyboard-open'),inset:document.documentElement.style.getPropertyValue('--ui-keyboard-inset'),
        body:rect(body),bodyScroll:body?.scrollTop,field:field?.name,fieldRect:rect(field),
        note:rect(body?.querySelector('[name="orderMobileNote"]')),totals:rect(body?.querySelector('[data-table-scroll-totals]')),
        rail:[rail?.scrollTop,rail?.scrollHeight,rail?.clientHeight],scrollY:window.scrollY,viewport:window.visualViewport.height,
        rows:[...rail?.querySelectorAll('tbody tr')||[]].map(row=>[row.getBoundingClientRect().top,row.getBoundingClientRect().bottom])};
    });
    throw new Error('Mobile order keyboard geometry: '+JSON.stringify(geometry),{cause:error});
  }finally{
    await page.evaluate(()=>{
      document.activeElement?.blur();
      document.querySelectorAll('[data-keyboard-test-row]').forEach(row=>row.remove());
      delete navigator.maxTouchPoints;
      delete window.visualViewport.height;
      window.visualViewport.dispatchEvent(new Event('resize'));
      document.querySelector('[data-table-document-scroll]').scrollTop=0;
    });
    await page.waitForFunction(()=>!document.documentElement.classList.contains('keyboard-open'));
  }
  await articleControl.click();
  const newArticle=page.locator('[data-ui-selector] [data-ui-select-option][data-value="combined-offer-alternate-new"]');
  assert.match(await newArticle.innerText(),/ALT-SUPPLIER-NEW/);
  assert.match(await newArticle.innerText(),/145 ₽/);
  await newArticle.click();
  assert.equal(await editorRows.first().locator('[data-order-mobile-replace] strong').textContent(),titleBefore);
  assert.match(await editorRows.first().locator('[data-order-article-label]').textContent(),/ALT-SUPPLIER-NEW/);
  assert.equal(await inline.locator('[name="orderZ-packages-0"]').inputValue(),'5');
  assert.equal(await inline.locator('[name="orderZ-packPrice-0"]').inputValue(),'145');
  assert.ok(await editorSave.isVisible());
  const addOrderStock=async()=>{
    await orderAdd.click();
    const pick=page.locator('[data-order-stock-picker]');
    await pick.locator('[data-order-stock-search]').fill('оксидант');
    assert.equal(await pick.locator('thead').count(),0);
    await pick.locator('[data-order-stock-choice="smoke-stock-b"]').click();
    assert.equal(await editorRows.count(),2);
  };
  await addOrderStock();
  assert.equal(await inline.locator('[data-order-mobile-remove]').count(),0,'No row-level delete X');
  const selectionMenu=formedDocument.locator('[data-order-action="selection"]');
  const mobilePrimary=await formedDocument.locator('[data-order-document-primary] .ui-button').evaluate(node=>{
    const {width,right}=node.getBoundingClientRect();
    return {width,right,background:getComputedStyle(node).backgroundColor};
  });
  const mobileOrderMenuDelete=page.locator('[data-order-selection-delete].ui-action-delete-text');
  const mobileOrderMenuTransfer=page.locator('[data-order-selection-transfer]');
  await editorRows.last().locator('[data-order-document-select]').check();
  assert.ok(await selectionMenu.evaluate((node,previous)=>{
    const {width,right}=node.getBoundingClientRect();
    return width<=54&&width<previous.width&&Math.abs(right-previous.right)<=1&&getComputedStyle(node).backgroundColor===previous.background;
  },mobilePrimary),'Selection action keeps the same aligned primary color, but shrinks to the ellipsis');
  await selectionMenu.click();
  await mobileOrderMenuDelete.click();
  await page.locator('[data-order-selection-delete-back]').click();
  assert.equal(await editorRows.count(),2,'Cancelling a partial delete leaves both rows');
  await selectionMenu.click();
  await mobileOrderMenuDelete.click();
  await page.locator('[data-order-selection-delete-confirm]').click();
  await editorRows.nth(1).waitFor({state:'detached'});
  assert.equal(await editorRows.count(),1);
  await addOrderStock();
  await inline.locator('[name="orderZ-packages-0"]').fill('6');
  await inline.locator('[name="orderZ-packPrice-0"]').fill('140');
  await inline.locator('[name="orderZ-packPrice-1"]').fill('155');
  assert.match(await editorRows.first().locator('[data-table-column="order-total"] output').textContent(),/840/);
  assert.equal(await editorRows.first().locator('[data-table-column="order-total"] input').count(),0);
  assert.equal(await editorRows.first().locator('[data-table-column="order-quantity"] input').inputValue(),'6');
  await editorSave.click();
  await editorSave.waitFor({state:'detached'});
  assert.deepEqual(editedOrderWrites.at(-1).lines.map(line=>[line.itemId,line.packages,line.packPrice]),[['smoke-stock-a',6,140],['smoke-stock-b',1,155]]);
  assert.equal(editedOrderWrites.at(-1).lines[0].sku,'ALT-SUPPLIER-NEW');
  const lineChecks=formedDocument.locator('[data-order-document-select]');
  assert.equal(await lineChecks.count(),2);
  const mobileArrows=formedDocument.locator('[data-order-mobile-defer]');
  assert.equal(await mobileArrows.count(),0,'No legacy transfer without the single-list contract');
  assert.equal(await selectionMenu.count(),0);
  await lineChecks.last().check();
  assert.ok(await selectAllOrderRows.evaluate(node=>node.indeterminate));
  assert.equal(await mobileOrderMenuDelete.count(),0,'Delete is not exposed outside the actions menu');
  await selectAllOrderRows.check();
  assert.deepEqual(await lineChecks.evaluateAll(nodes=>nodes.map(node=>node.checked)),[true,true]);
  await selectionMenu.click();
  await mobileOrderMenuDelete.click();
  const confirmDelete=page.locator('[data-inventory-order-delete-confirm]');
  await confirmDelete.waitFor({state:'visible'});
  await confirmDelete.evaluate(node=>node.closest('[data-modal]')?.v2Close?.());
  await confirmDelete.waitFor({state:'detached'});
  await selectAllOrderRows.uncheck();
  assert.deepEqual(await lineChecks.evaluateAll(nodes=>nodes.map(node=>node.checked)),[false,false]);
  assert.equal(await selectionMenu.count(),0);
  await lineChecks.last().check();
  assert.equal(await formedDocument.locator('[data-order-action="pay"]').count(),0);
  await selectionMenu.click();
  assert.equal(await mobileOrderMenuTransfer.count(),0);
  await mobileOrderMenuDelete.click();
  await page.locator('[data-order-selection-delete-confirm]').click();
  await editorRows.nth(1).waitFor({state:'detached'});
  assert.equal(combinedWrites.length,3,'Editing never creates a second document');
  assert.equal(await formedDocument.locator('[data-order-action="pay"]').isVisible(),true);
  await captureFixturePayment('0007/Б-26',true);
  assert.equal(orderPaymentWrites.length,2);
  assert.equal(orderPaymentWrites[1].supplierInvoiceNumber,'0007/Б-26');
  assert.match(orderPaymentWrites[1].paidAt,/^2012-06-15T/);
  assert.deepEqual(orderPaymentWrites[1].paymentAllocations.map(row=>[row.walletId,row.amount]),
    [['smoke-wallet-0',100],['smoke-wallet-1',740]]);
  assert.equal(await formedDocument.locator('[data-order-document-invoice]').textContent(),'Счёт № 0007/Б-26');
  const billPayment=formedDocument.locator('[data-order-document-payment]');
  assert.equal(await billPayment.locator('[data-order-document-paid-date]').textContent(),'15.06.2012');
  assert.equal(await formedDocument.locator('[data-order-document-date]').textContent(),'03.01.2026');
  assert(await billPayment.evaluate(node=>{
    const bill=node.querySelector('[data-order-document-invoice]').getBoundingClientRect();
    const paid=node.querySelector('[data-order-document-paid-date]').getBoundingClientRect();
    return bill.left<paid.left&&Math.abs(bill.top-paid.top)<5;
  }),'Invoice left and paid date right on the same row');
  assert.match(await formedDocument.locator('[name="orderMobileNote"]').inputValue(),/Забрать после обеда/);
  // Cancel the test payment from the order (not from the wallet) and pay the same order again.
  const undo=formedDocument.locator('[data-order-z-cancel-payment]');
  await undo.click();
  await page.locator('[data-cancel-payment-back]').click();
  assert(await formedDocument.locator('[data-order-action="receive"]').isVisible());
  await assertOrderFooter(true);
  await undo.click();
  await page.locator('[data-cancel-payment-confirm]').click();
  await formedDocument.locator('[data-order-action="pay"]').waitFor({state:'visible'});
  await assertOrderFooter();
  assert.equal(await formedDocument.locator('[data-order-document-invoice]').count(),0);
  assert.equal(await formedDocument.locator('[data-order-document-paid-date]').count(),0);
  assert.match(await formedDocument.locator('[name="orderMobileNote"]').inputValue(),/Забрать после обеда/);
  await captureFixturePayment('0008/Б-26');
  assert.equal(orderPaymentWrites.length,3);
  assert.equal(await formedDocument.locator('[data-order-document-invoice]').textContent(),'Счёт № 0008/Б-26');
  await formedDocument.locator('[data-order-action="receive"]').click();
  const receiptDate=page.locator('[data-order-receive-date]');
  await receiptDate.waitFor({state:'visible'});
  assert(await receiptDate.evaluate(node=>!!node.closest('[data-v2-x-role]')));
  assert.equal(await receiptDate.locator('input,select,[data-order-receipt-item]').count(),0);
  assert.equal(orderReceiptWrites.length,0);
  await receiptDate.locator('[data-calendar-prev]').click();
  const historicalDay=receiptDate.locator('[data-calendar-current-month="true"]:not([disabled])').first();
  const actualDate=await historicalDay.getAttribute('data-calendar-date');
  await historicalDay.click();
  assert.equal(await historicalDay.getAttribute('aria-pressed'),'true');
  assert.equal(orderReceiptWrites.length,0,'Choosing a date does not post stock before confirmation');
  rejectNextOrderReceipt=true;
  await receiptDate.locator('[data-inventory-order-receive-save]').click();
  const receiptError=receiptDate.locator('[role="alert"]');
  await receiptError.waitFor({state:'visible'});
  assert.equal(await receiptError.textContent(),'Приёмка не сохранена. Заказ остаётся оплаченным.');
  const notice=await receiptError.boundingBox(), calendar=await receiptDate.locator('[data-order-receive-calendar]').boundingBox();
  assert.ok(notice&&calendar&&notice.y>=0&&notice.y+notice.height<=calendar.y&&notice.y+notice.height<=page.viewportSize().height,
    'Receipt error must be fully visible above the calendar on the phone');
  assert.equal(orderReceiptWrites.length,0,'Failed receipt does not post stock');
  await receiptDate.locator('[data-inventory-order-receive-save]').click();
  await receiptDate.waitFor({state:'detached'});
  await formedDocument.locator('[data-order-action="supplier-return"]').waitFor({state:'visible'});
  assert.equal(orderReceiptWrites.length,1);
  assert.equal(await formedDocument.locator('[data-order-mobile-inline], [data-order-action="edit"]').count(),0,'Received order cannot edit line items');
  assert(orderReceiptWrites[0].receivedAt.startsWith(actualDate+'T'));
  assert.deepEqual(orderReceiptWrites[0].allocations,[{itemId:'smoke-stock-a',storageLocationId:'primary',packages:6}]);
  assert.deepEqual(orderReceiptWrites[0].rejections,[]);
  const receiveUndo=formedDocument.locator('[data-order-z-cancel-receipt]');
  assert(await receiveUndo.isVisible());
  assert.equal(await purchaseOrderFooter.locator('button').count(),1);
  await receiveUndo.click();
  await page.locator('[data-cancel-payment-back]').click();
  assert.equal(receivedCancellationWrites.length,0);
  const linesBeforeUndo=await formedDocument.locator('[data-inventory-order-z-lines] .ui-list__item').count();
  await receiveUndo.click();
  assert(await page.getByText('Отменить получение и оплату?',{exact:true}).isVisible());
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.locator('[data-cancel-payment-confirm]').evaluate(confirm=>{
      const left=confirm.getBoundingClientRect();
      const right=confirm.parentElement.querySelector('[data-cancel-payment-back]').getBoundingClientRect();
      return left.width>0&&right.width>0&&left.right<right.left&&Math.abs(left.top-right.top)<1;
    }),'Confirm is left of Cancel on the same row at '+width+'px');
  }
  await page.locator('[data-cancel-payment-confirm]').click();
  await formedDocument.locator('[data-order-action="pay"]').waitFor({state:'visible'});
  await assertOrderFooter();
  assert.equal(receivedCancellationWrites.length,1);
  assert.equal(await formedDocument.locator('[data-order-mobile-inline] tbody tr').count(),linesBeforeUndo);
  assert.equal(await formedDocument.locator('[data-order-document-payment]').count(),0);
  assert.match(await formedDocument.locator('[name="orderMobileNote"]').inputValue(),/Забрать после обеда/);
  console.log('PASS: confirmed rollback keeps the same order and its lines, dropping payment and receipt state');
  await captureFixturePayment('0009/Б-26');
  await formedDocument.locator('[data-order-action="receive"]').click();
  await page.locator('[data-inventory-order-receive-save]').click();
  await formedDocument.locator('[data-order-z-cancel-receipt]').waitFor({state:'visible'});
  assert.equal(orderReceiptWrites.length,2);
  const returnTool=formedDocument.locator('[data-order-document-tools-right] [data-order-action="supplier-return"].ui-button--secondary');
  assert(await returnTool.isVisible(),'Return replaces Share in the lower outlined slot');
  assert.equal(await formedDocument.locator('[data-order-action="export"]').count(),0);
  assert.ok(await formedDocument.locator('[data-order-document-received-date]').isVisible());
  assert.equal(await formedDocument.locator('[data-order-document-primary] button').count(),0);
  await returnTool.click();
  const returnForm=page.locator('[data-supplier-return-form]');
  const returnSheet=page.locator('[data-v2-q="true"]').filter({has:returnForm});
  const returnTable=returnForm.locator('[data-inventory-table] table');
  await returnTable.waitFor({state:'visible'});
  assert.equal(await returnTable.count(),1);
  assert.equal(await returnTable.locator('tbody tr').count(),1);
  const returnRow=returnTable.locator('tbody tr').first();
  assert.match(await returnRow.textContent(),/Доступно: 6 шт\./);
  assert(await returnRow.evaluate(row=>{
    const height=row.getBoundingClientRect().height, table=row.closest('table').getBoundingClientRect(), host=row.closest('[data-supplier-return-form]').getBoundingClientRect();
    return Math.abs(height-44)<=1&&table.width<=host.width+1&&[...row.querySelectorAll('input')].every(input=>Math.abs(input.getBoundingClientRect().height-36)<=1);
  }),'The shared mobile row and both complete inputs fit at 44/36px');
  const returnSave=returnSheet.locator('[data-v2-q-header] [data-supplier-return-save]');
  assert(await returnSave.isVisible());
  await returnForm.locator('[name="returnLocation"]').locator('..').locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="primary"]').click();
  await returnRow.locator('[name="returnPackages-0"]').fill('1');
  await returnSave.click();
  assert.match(await returnForm.locator('[data-supplier-return-error]').textContent(),/причину/);
  assert.equal(orderReturnWrites.length,0);
  await returnRow.locator('[name="returnReason-0"]').fill('Не тот товар');
  await returnSave.click();
  await returnForm.waitFor({state:'detached'});
  assert.equal(orderReturnWrites.length,1);
  assert.equal(orderReturnWrites[0].storageLocationId,'primary');
  assert.deepEqual(orderReturnWrites[0].lines.map(({itemId,packages,reason})=>({itemId,packages,reason})),[{itemId:'smoke-stock-a',packages:1,reason:'Не тот товар'}]);
  console.log('PASS: received order replaces Share with Return and posts one selected line from the shared table');
  console.log('PASS: selected receipt date posts all saved items into general stock and changes the order to received');
  console.log('PASS: optional invoice, split payment and cancellation followed by repayment for the same order');
  console.log('PASS: one mobile order editor, two anchored menus, and the selected line moves to a new unpaid order');
  await formedDocument.evaluate(node=>node.v2Close?.());
  await formedDocument.waitFor({state:'detached'});
  console.log('PASS: explicitly switching a supplier retains five selected packages and writes only the replacement quote');

  // The same mock purchase lifecycle from the desktop sidebar, never the owner's records.
  const desktopOrderId='77881234-9abc-4def-8123-123456789ab90';
  const desktopExtra={...smokeStock.items[1],itemId:'smoke-order-extra',name:'Позиция для заказа',position:Math.max(...smokeStock.items.map(item=>Number(item.position)||0))+1};
  smokeStock.items.push(desktopExtra);
  combinedA.supplierOffers.push({offerId:'desktop-article-new',counterpartyId:'smoke-company',supplier:'Тестовый контрагент',supplierSku:'DESKTOP-NEW',listPrice:145});
  smokeStock.orders.push({
    orderId:desktopOrderId,status:'formed',supplier:'Тестовый контрагент',createdAt:'2026-01-03T10:00:00Z',
    updatedAt:'2026-01-03T10:00:00Z',supplierInvoiceNumber:'',paymentAllocationsSupported:true,
    paymentCancellationSupported:true,receivedOrderCancellationSupported:true,note:'Проверка десктопа',total:155,
    lines:[{itemId:'smoke-stock-a',name:'Тестовый краситель',packages:2,packPrice:0,offerId:'combined-offer-a',sku:''},
      {itemId:'smoke-stock-b',name:'Тестовый оксид',packages:1,packPrice:155}],
  });
  const desktopPage=await browser.newPage({serviceWorkers:'block',viewport:{width:1280,height:900}});
  await installLocalUuid(desktopPage);
  await desktopPage.route('**/*',routeFixture);
  const desktopErrors=[];
  desktopPage.on('pageerror',error=>desktopErrors.push(error.message));
  await desktopPage.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await desktopPage.goto(target,{waitUntil:'domcontentloaded',timeout:60000});
  const desktopShell=desktopPage.locator('.v2-app--workspace');
  const ordersNav=desktopShell.locator('[data-v2-secondary-item="orders"]');
  await desktopShell.locator('[data-v2-root-item="inventory"]').waitFor({state:'visible',timeout:15000});
  if(!await ordersNav.isVisible())await desktopShell.locator('[data-v2-root-item="inventory"]').click({timeout:15000});
  await ordersNav.click({timeout:15000}).catch(async error=>{
    const overlays=await desktopPage.locator('[data-modal][data-v2-layer-kind="top"]').allTextContents();
    throw new Error('Opening desktop Orders: '+JSON.stringify(overlays),{cause:error});
  });
  await desktopPage.locator('[data-inventory-order="12345678-9abc-4def-8123-123456789abc"]').click({timeout:15000});
  const receivedWithoutNote=desktopPage.locator('[data-order-document-desktop]');
  await receivedWithoutNote.waitFor({state:'visible'});
  assert.equal(await receivedWithoutNote.locator('[data-order-desktop-note]').count(),0);
  await receivedWithoutNote.evaluate(node=>node.v2Close?.());
  await receivedWithoutNote.waitFor({state:'detached'});
  await desktopPage.locator('[data-inventory-order="'+desktopOrderId+'"]').click({timeout:15000});
  const desktopOrder=desktopPage.locator('[data-v2-z-layer]').filter({has:desktopPage.locator('[data-inventory-order-z-lines][data-inventory-desktop-table]')});
  const desktopLines=desktopOrder.locator('[data-inventory-order-z-lines]');
  await desktopLines.waitFor({state:'visible'});
  const firstPrice=desktopLines.locator('[name="orderZ-packPrice-0"]');
  assert.equal(await firstPrice.inputValue(),'1075.5','Exact supplier offer is shown without selecting the supplier again');
  assert.equal(await desktopLines.locator('[data-order-z-offer] .ui-select__value').textContent(),'SUPPLIER-A-123');
  assert.equal(await desktopLines.locator('[name="orderZ-packPrice-1"]').inputValue(),'155','Keep the manual price');
  assert.deepEqual(smokeStock.orders.find(row=>row.orderId===desktopOrderId).lines.map(line=>line.packPrice),[0,155],'Opening does not rewrite a stored order');
  await Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith(desktopOrderId)),(async()=>{await firstPrice.fill('130');await firstPrice.press('Enter');})()]);
  assert.deepEqual((await desktopLines.locator('thead th').allTextContents()).map(text=>text.trim()),['','Наименование','Артикул','Кол-во','Цена','Сумма']);
  assert.equal(await desktopLines.locator('tbody tr').count(),2);
  assert.deepEqual(await desktopOrder.locator('[data-order-column-total]').allTextContents(),['2 поз.','3 шт.','415 ₽']);
  assert.equal(await desktopOrder.locator('[name="orderDesktopNote"]').inputValue(),'Проверка десктопа');
  assert.equal(await desktopOrder.locator('[data-order-z-edit],[data-order-z-save],[data-order-document-totals-label]').count(),0);
  const documentLayout=await desktopOrder.evaluate(node=>{
    const rect=selector=>node.querySelector(selector).getBoundingClientRect();
    const share=rect('[data-order-z-export]'),pay=rect('[data-order-z-pay]'),add=rect('[data-order-z-add]'),supplier=rect('[data-order-link-open]');
    const cells=[...node.querySelectorAll('[data-order-desktop-meta-cell]:not([hidden])')];
    const pairs=cells.map(cell=>cell.firstElementChild.getBoundingClientRect().top);
    const widths=cells.map(cell=>cell.getBoundingClientRect().width);
    const note=node.querySelector('[name="orderDesktopNote"]');
    const noteRow=rect('[data-order-desktop-note]'),metaRow=rect('[data-order-desktop-meta]');
    const shortDate=cells[1].firstElementChild;
    const captionIsSmall=shortDate.textContent==='Оформлен'&&parseFloat(getComputedStyle(shortDate).fontSize)<parseFloat(getComputedStyle(shortDate.nextElementSibling).fontSize);
    const aligned=['quantity','total'].every(key=>{
      const a=rect('[data-order-column-total="'+key+'"]'),b=rect('thead [data-table-column="'+key+'"]');
      return Math.abs(a.left-b.left)<2&&Math.abs(a.width-b.width)<2&&a.bottom<=b.top;
    });
    const center=box=>(box.top+box.bottom)/2;
    return {sameLine:Math.abs(center(share)-center(pay))<=3&&Math.abs(center(add)-center(pay))<=4,
      order:supplier.right<=add.left&&add.left-supplier.right<=16&&add.right<=pay.left&&pay.right<=share.left,
      unframed:getComputedStyle(node.querySelector('[data-order-z-add]')).borderTopWidth==='0px',
      beige:node.querySelector('[data-order-z-pay]').classList.contains('ui-button--pearl'),meta:cells.map(cell=>cell.dataset.orderDesktopMetaCell).join(',')==='order,created'&&pairs.every(top=>Math.abs(top-pairs[0])<2),
      countAtLeft:Math.abs(rect('[data-order-column-total="name"]').left-rect('[data-inventory-order-z-lines]').left)<2&&getComputedStyle(node.querySelector('[data-order-column-total="name"]')).textAlign==='left'&&parseFloat(getComputedStyle(node.querySelector('[data-order-column-total="name"]')).paddingLeft)===0,
      noteRow:noteRow.bottom<=metaRow.top&&Math.abs(noteRow.left-metaRow.left-12)<1&&Math.abs(metaRow.right-noteRow.right-12)<1,
      even:Math.max(...widths)-Math.min(...widths)<1,captionIsSmall,
      compactNote:note.tagName==='INPUT'&&Math.abs(note.getBoundingClientRect().height-36)<1,aligned};
  });
  assert.ok(Object.values(documentLayout).every(Boolean),JSON.stringify(documentLayout));
  assert.ok(await desktopOrder.locator('[data-order-z-pay].ui-button--pearl').isVisible());
  const desktopNote=desktopOrder.locator('[name="orderDesktopNote"]');
  const noteChange=async value=>Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PATCH'&&response.url().endsWith(desktopOrderId+'/note')),
    (async()=>{await desktopNote.fill(value);await desktopNote.blur();})()]);
  await noteChange('');
  assert.ok(await desktopNote.isVisible());
  assert.deepEqual(await desktopOrder.locator('[data-order-desktop-meta-cell]:visible').evaluateAll(cells=>cells.map(cell=>cell.dataset.orderDesktopMetaCell)),['order','created']);
  await noteChange('Проверка десктопа');
  assert.equal(await desktopNote.isVisible(),true);
  assert.equal(await desktopOrder.locator('[data-order-z-add-note]').count(),0);

  const qty=desktopLines.locator('[name="orderZ-packages-0"]'),unitPrice=desktopLines.locator('[name="orderZ-packPrice-0"]');
  const draftFixture=()=>smokeStock.orders.find(row=>row.orderId===desktopOrderId);
  await Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith(desktopOrderId)),(async()=>{await qty.fill('3');await qty.press('Enter');})()]);
  assert.equal(draftFixture().lines[0].packages,3);
  assert.equal(await desktopOrder.locator('[data-order-column-total="quantity"]').textContent(),'4 шт.');
  const chooseArticle=async offer=>{
    await desktopLines.locator('button[data-order-z-offer]').click();
    const option=desktopPage.locator('[data-ui-selector] [data-ui-select-option][data-value="'+offer+'"]');
    await option.waitFor({state:'visible'});
    if(offer==='desktop-article-new')assert.match(await option.innerText(),/DESKTOP-NEW.*145/s);
    await Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith(desktopOrderId)),option.click()]);
  };
  await chooseArticle('desktop-article-new');
  assert.equal(draftFixture().lines[0].sku,'DESKTOP-NEW');
  assert.equal(draftFixture().lines[0].packPrice,145);
  await chooseArticle('combined-offer-a');

  await Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith(desktopOrderId)),(async()=>{await unitPrice.fill('140');await unitPrice.press('Enter');})()]);
  assert.equal(draftFixture().lines[0].packPrice,140);
  await desktopOrder.locator('[data-order-z-add]').click();
  const desktopPicker=desktopPage.locator('[data-order-stock-picker]');
  const addSearch=desktopPicker.locator('[data-order-stock-search]');
  await addSearch.waitFor({state:'visible'});
  await desktopPicker.locator('[data-order-stock-filter]').click();
  const pickerFilter=desktopPage.locator('.people-filter-popup').last();
  await pickerFilter.locator('[name="manufacturer"]').locator('..').locator('[data-ui-select-trigger]').click();
  await desktopPage.locator('[data-ui-select-option]:not([data-value=""]):visible').first().click();
  const pickerReset=pickerFilter.locator('[data-inventory-filter-clear]');
  await pickerReset.waitFor({state:'visible'});
  assert.equal(await pickerReset.evaluate(button=>{
    const row=button.parentElement,css=getComputedStyle(row);
    return css.backgroundColor==='rgba(0, 0, 0, 0)'&&css.boxShadow==='none'&&
      button.getBoundingClientRect().width<row.getBoundingClientRect().width*.8;
  }),true,'The order picker reset is compact and has no modal-action underlay');
  await pickerReset.click();
  await pickerFilter.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await addSearch.fill('Позиция для заказа');
  const extraOption=desktopPicker.locator('[data-order-stock-choice="smoke-order-extra"]');
  assert.ok(await extraOption.isVisible());
  assert.ok(await desktopPicker.locator('thead').isVisible());
  assert.ok(await desktopPicker.locator('[data-order-stock-sort]').isVisible());
  await Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith(desktopOrderId)),extraOption.click()]);
  assert.equal(draftFixture().lines.length,3);
  assert.equal(await desktopLines.locator('[data-order-z-remove]').count(),0,'No row-level delete X in a formed order');
  const desktopSelection=desktopOrder.locator('[data-order-action="selection"]');
  const desktopAll=desktopOrder.locator('[data-order-select-all]');
  await desktopAll.check();
  assert.deepEqual(await desktopLines.locator('[data-order-document-select]').evaluateAll(nodes=>nodes.map(node=>node.checked)),[true,true,true]);
  await desktopAll.uncheck();
  await desktopLines.locator('[data-order-document-select]').last().check();
  await desktopSelection.click();
  await desktopPage.locator('[data-order-selection-delete]').click();
  await desktopPage.locator('[data-order-selection-delete-back]').click();
  assert.equal(draftFixture().lines.length,3,'Desktop requires confirmation too');
  await desktopSelection.click();
  await desktopPage.locator('[data-order-selection-delete]').click();
  await Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith(desktopOrderId)),
    desktopPage.locator('[data-order-selection-delete-confirm]').click()]);
  assert.equal(draftFixture().lines.length,2);
  await unitPrice.fill('130');await qty.fill('2');
  await Promise.all([desktopPage.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith(desktopOrderId)),qty.press('Enter')]);
  await desktopOrder.locator('[data-order-z-export]').click();
  const desktopShare=desktopPage.locator('[data-order-export-format="pdf"]');
  await desktopShare.waitFor({state:'visible'});
  assert.equal(await desktopPage.locator('[data-order-export-format="xlsx"]').count(),1);
  await desktopShare.evaluate(node=>node.closest('[data-modal]')?.v2Close?.());
  const desktopSelect=desktopLines.locator('[data-order-document-select]').first();
  await desktopSelect.click();
  assert.equal(await desktopOrder.locator('[data-order-z-pay]').count(),0);
  await desktopSelection.click();
  assert.equal(await desktopPage.locator('[data-order-selection-transfer]').count(),0);
  await desktopPage.locator('[data-order-selection-delete]').evaluate(node=>node.closest('[data-modal]')?.v2Close?.());
  await desktopSelect.click();
  assert(await desktopOrder.locator('[data-order-z-pay]').isVisible());
  await captureFixturePayment('Д-01',false,desktopOrder,true,desktopPage);
  assert.match(await desktopOrder.locator('[data-order-document-invoice]').textContent(),/Д-01/);
  assert.ok(await desktopOrder.locator('[data-order-document-paid-date]').isVisible());
  assert.equal(await desktopOrder.locator('[data-order-document-received-date]').count(),0);
  assert.equal(await desktopOrder.locator('[data-order-z-invoice]').count(),0);
  assert.equal(await desktopOrder.locator('[name="orderDesktopNote"]').inputValue(),'Проверка десктопа');
  assert.equal(await desktopLines.locator('[name="orderZ-packPrice-0"]').inputValue(),'130');
  const paidRemove=desktopLines.locator('td[data-table-column="remove"] [data-order-z-remove]').last();
  assert.ok(await paidRemove.isVisible());
  await paidRemove.click();
  assert.equal(await desktopLines.locator('tbody tr').count(),1);
  await desktopOrder.locator('[data-order-z-add]').click();
  await desktopPicker.locator('[data-order-stock-search]').fill('оксидант');
  await desktopPicker.locator('[data-order-stock-choice="smoke-stock-b"]').click();
  assert.equal(await desktopLines.locator('tbody tr').count(),2);
  await desktopLines.locator('[name="orderZ-packPrice-1"]').fill('155');
  await desktopLines.locator('[data-order-z-replace="1"]').click();
  await desktopPicker.locator('[data-order-stock-search]').fill('Позиция для заказа');
  const correctionResponse=desktopPage.waitForResponse(response=>response.url().endsWith(desktopOrderId+'/correct'),{timeout:8000});
  await desktopPicker.locator('[data-order-stock-choice="smoke-order-extra"]').click();
  const paidCorrectionResult=await correctionResponse.catch(async error=>{
    const state=await desktopOrder.locator('[data-order-z-edit-error]').textContent().catch(()=>null);
    const context=await desktopPage.evaluate(()=>({secure:isSecureContext,uuid:typeof crypto.randomUUID}));
    throw new Error('Paid order did not send correction: '+JSON.stringify({state,context}),{cause:error});
  });
  assert.equal(paidCorrectionResult.ok(),true,'Paid order correction: '+await paidCorrectionResult.text());
  assert.deepEqual(draftFixture().lines.map(line=>line.itemId),['smoke-stock-a','smoke-order-extra']);
  await desktopOrder.locator('[data-order-z-receive]').click();
  await desktopPage.locator('[data-inventory-order-receive-save]').click();
  assert.deepEqual(orderReceiptWrites.at(-1).allocations.map(line=>line.itemId),['smoke-stock-a','smoke-order-extra']);
  const desktopUndo=desktopOrder.locator('[data-order-z-cancel-receipt]');
  await desktopUndo.waitFor({state:'visible'});
  assert.equal(await desktopOrder.locator('[data-order-desktop-meta-cell]').count(),4);
  assert.equal(await desktopOrder.locator('[data-order-document-note]').textContent(),'Проверка десктопа');
  assert.deepEqual(await desktopOrder.locator('[data-order-desktop-meta-cell]').evaluateAll(cells=>cells.map(cell=>cell.dataset.orderDesktopMetaCell)),['order','created','paid','received']);

  assert.ok(await desktopOrder.locator('[data-order-document-received-date]').isVisible());
  assert(await desktopOrder.locator('[data-order-z-return]').isVisible());
  assert.equal(await desktopOrder.locator('[data-order-z-export]').count(),0);
  await desktopUndo.click();
  assert(await desktopPage.locator('[data-cancel-payment-confirm]').evaluate(confirm=>{
    const a=confirm.getBoundingClientRect(),b=confirm.parentElement.querySelector('[data-cancel-payment-back]').getBoundingClientRect();
    return a.right<b.left&&Math.abs(a.top-b.top)<1;
  }));
  await desktopPage.locator('[data-cancel-payment-confirm]').click();
  await desktopOrder.locator('[data-order-z-pay]').waitFor({state:'visible'});
  assert.equal(await desktopOrder.locator('[data-order-document-invoice],[data-order-document-paid-date],[data-order-document-received-date]').count(),0);
  assert.equal(await desktopLines.locator('tbody tr').count(),2);
  assert.equal(await desktopOrder.locator('[name="orderDesktopNote"]').inputValue(),'Проверка десктопа');
  await assertOrderFooter(false,desktopOrder);
  await desktopOrder.evaluate(node=>node.v2Close?.());
  await desktopOrder.waitFor({state:'detached'});
  const reconciliationId='77881234-9abc-4def-8123-123456789ab91';
  const reconciliationFixture={
    orderId:reconciliationId,status:'formed',supplier:'Тестовый контрагент',displayNumber:'001',
    createdAt:'2026-01-03T10:00:00Z',updatedAt:'2026-01-03T10:00:00Z',supplierInvoiceNumber:'',
    paymentAllocationsSupported:true,paymentCancellationSupported:true,receivedOrderCancellationSupported:true,total:415,
    lines:[{id:'p-a',lineId:'p-a',itemId:'smoke-stock-a',name:'Тестовый краситель',unit:'г',packages:2,packPrice:130,offerId:'combined-offer-a',sku:'SUPPLIER-A-123'},
      {id:'p-b',lineId:'p-b',itemId:'smoke-stock-b',name:'Тестовый оксидант',unit:'мл',packages:1,packPrice:155}],
  };
  const oneListFixture={...structuredClone(reconciliationFixture),orderId:'77881234-9abc-4def-8123-123456789ab92',
    draftListSupported:true,displayNumber:'042',lines:reconciliationFixture.lines.map(row=>({...row,availability:'active'}))};
  smokeStock.orders.push(reconciliationFixture,oneListFixture);
  await desktopPage.reload({waitUntil:'domcontentloaded'});
  await desktopShell.locator('[data-v2-root-item="inventory"]').waitFor({state:'visible'});
  if(!await ordersNav.isVisible()&&!await desktopPage.locator('[data-inventory-orders-list]').isVisible())await desktopShell.locator('[data-v2-root-item="inventory"]').click();
  if(!await desktopPage.locator('[data-inventory-orders-list]').isVisible())await ordersNav.click();
  {
    const trigger=desktopPage.locator('[data-orders-excel]');
    await trigger.click();
    const choices=desktopPage.getByRole('menu',{name:'Обмен данными'});
    const rect=await trigger.boundingBox(),menu=await choices.boundingBox();
    assert.ok(menu.y>=rect.y+rect.height&&menu.y-rect.y<80);
    assert.equal(await desktopPage.locator('[data-v2-layer]:has([data-orders-excel-action])').count(),0);
    await desktopPage.keyboard.press('Escape');
    await choices.waitFor({state:'hidden'});
    console.log('PASS: Orders dropdown is anchored to Excel on Desktop and iPhone, with no X layer');
  }
  await desktopPage.locator('[data-inventory-order="'+oneListFixture.orderId+'"]').click();
  const sameListSwitch=desktopOrder.locator('[data-formation-views]');
  await desktopOrder.locator('[data-order-z-defer="0"]').click();
  await sameListSwitch.getByRole('button',{name:'Допзаказ'}).waitFor({state:'visible'});
  assert.deepEqual(oneListFixture.lines.map(row=>[row.lineId,row.availability]),[['p-a','deferred'],['p-b','active']]);
  await desktopOrder.evaluate(node=>node.v2Close?.());
  await desktopOrder.waitFor({state:'detached'});
  const desktopFamily=desktopPage.locator('[data-inventory-order="'+oneListFixture.orderId+'"]');
  assert.equal(await desktopFamily.count(),2);
  await desktopPage.locator('[data-inventory-order="'+oneListFixture.orderId+'"][data-order-list-stage="1"]').click();
  assert.match(await desktopOrder.locator('[data-order-document-number]').textContent(),/000042-01/);
  assert.equal(await desktopOrder.locator('tbody tr').count(),1);
  await desktopOrder.locator('[data-order-z-defer="0"]').click();
  await desktopOrder.locator('[data-order-document-number]').filter({hasText:'000042-02'}).waitFor();
  assert.equal(oneListFixture.lines[0].availability,'deferred:2');
  await desktopOrder.locator('[data-order-z-defer="0"]').click();
  await desktopOrder.locator('[data-order-document-number]').filter({hasText:'000042-03'}).waitFor();
  assert.equal(oneListFixture.lines[0].availability,'deferred:3');
  for(const [suffix,availability] of [['-02','deferred:2'],['-01','deferred']]){
    await desktopOrder.locator('[data-order-document-select]').first().check();
    await desktopOrder.locator('[data-order-action="selection"]').click();
    await desktopPage.getByRole('button',{name:'Вернуть',exact:true}).click();
    await desktopOrder.locator('[data-order-document-number]').filter({hasText:'000042'+suffix}).waitFor();
    assert.equal(oneListFixture.lines[0].availability,availability);
  }
  await desktopOrder.locator('[data-order-document-select]').first().check();
  await desktopOrder.locator('[data-order-action="selection"]').click();
  await desktopPage.getByRole('button',{name:'Вернуть',exact:true}).click();
  await sameListSwitch.waitFor({state:'detached'});
  assert.deepEqual(oneListFixture.lines.map(row=>[row.lineId,row.availability]),[['p-a','active'],['p-b','active']]);
  assert.equal(smokeStock.orders.filter(row=>row.parentOrderId===oneListFixture.orderId).length,0);
  await desktopOrder.evaluate(node=>node.v2Close?.());
  await openMobileWarehouseSection('orders');
  await page.locator('[data-inventory-order="'+oneListFixture.orderId+'"]').click();
  const mobileFormation=formedDocument.locator('[data-formation-views]');
  const mobileRowArrow=formedDocument.locator('[data-order-mobile-defer]').first();
  assert.equal(await mobileRowArrow.evaluate(arrow=>{
    const css=getComputedStyle(arrow),glyph=arrow.querySelector('svg').getBoundingClientRect();
    return css.backgroundColor==='rgba(0, 0, 0, 0)'&&parseFloat(css.borderInlineEndWidth)===0&&glyph.width>0&&glyph.width<=16;
  }),true,'The mobile row arrow is a small glyph, without a frame or fill');
  await mobileRowArrow.click();
  await mobileFormation.getByRole('button',{name:'Допзаказ'}).waitFor();
  await formedDocument.evaluate(node=>node.v2Close?.());
  await formedDocument.waitFor({state:'detached'});
  const mobileFamily=page.locator('[data-inventory-order="'+oneListFixture.orderId+'"]');
  assert.equal(await mobileFamily.count(),2);
  await page.locator('[data-inventory-order="'+oneListFixture.orderId+'"][data-order-list-stage="1"]').click();
  await formedDocument.locator('[data-order-document-number]').filter({hasText:'000042-01'}).waitFor();
  await formedDocument.locator('[data-order-mobile-defer]').first().click();
  await formedDocument.locator('[data-order-document-number]').filter({hasText:'000042-02'}).waitFor();
  assert.equal(oneListFixture.lines[0].availability,'deferred:2');
  await formedDocument.locator('[data-order-document-select]').first().check();
  await formedDocument.locator('[data-order-action="selection"]').click();
  await page.getByRole('button',{name:'Вернуть',exact:true}).click();
  await formedDocument.locator('[data-order-document-number]').filter({hasText:'000042-01'}).waitFor();
  await formedDocument.locator('[data-order-document-select]').first().check();
  await formedDocument.locator('[data-order-action="selection"]').click();
  await page.getByRole('button',{name:'Вернуть',exact:true}).click();
  await mobileFormation.waitFor({state:'detached'});
  assert.deepEqual(oneListFixture.lines.map(row=>[row.lineId,row.availability]),[['p-a','active'],['p-b','active']]);
  assert.equal(smokeStock.orders.filter(row=>row.parentOrderId===oneListFixture.orderId).length,0);
  await formedDocument.evaluate(node=>node.v2Close?.());
  await desktopPage.locator('[data-inventory-order="'+reconciliationId+'"]').click();
  reconciliationFixture.reconciliationSupported=true;
  await captureFixturePayment('Д-02',false,desktopOrder,true,desktopPage);
  await desktopOrder.locator('[data-order-z-remove="0"]').click();
  await desktopOrder.locator('[data-order-z-remove="1"]').click();
  assert.match((await desktopOrder.locator('[data-order-line-result]').allTextContents()).join(' '),/Недовоз/);
  await desktopOrder.locator('[data-order-z-receive]').click();
  await desktopPage.locator('[data-inventory-order-receive-save]').click();
  await desktopOrder.locator('[data-order-document-received-date]').waitFor({state:'visible'});
  const sameDraft=smokeStock.orders.find(row=>row.orderId===reconciliationFixture.followUpOrderId);
  assert.deepEqual(sameDraft.lines.map(line=>line.itemId),['smoke-stock-a','smoke-stock-b']);
  assert.deepEqual(reconciliationFixture.receiptDetails.actual,[]);
  assert.deepEqual(smokeStock.supplierClaims.map(row=>row.amount),[260,155]);
  assert.equal(smokeStock.orders.filter(row=>row.parentOrderId===reconciliationId).length,1);
  console.log('PASS: receipt shortages retain their separate flow after payment');
  await openMobileWarehouseSection('orders');
  await page.locator('[data-inventory-order="'+sameDraft.orderId+'"]').click();
  const mobileLinked=formedDocument.locator('[data-order-mobile-inline]');
  await mobileLinked.waitFor({state:'visible'});
  assert.match(await formedDocument.locator('[data-order-document-number]').textContent(),/000001-01/);
  const mobileOrderSwitch=formedDocument.locator('[data-order-document-switch]');
  await mobileOrderSwitch.getByRole('button',{name:'Допзаказ',pressed:true}).waitFor({state:'visible'});
  assert.equal(await mobileOrderSwitch.evaluate(node=>node.previousElementSibling?.dataset.orderAction),'add','Mobile uses the same switch next to plus');
  await mobileOrderSwitch.getByRole('button',{name:'Заказ',exact:true}).click();
  await mobileOrderSwitch.getByRole('button',{name:'Заказ',pressed:true}).waitFor({state:'visible'});
  await mobileOrderSwitch.getByRole('button',{name:'Допзаказ',exact:true}).click();
  await mobileOrderSwitch.getByRole('button',{name:'Допзаказ',pressed:true}).waitFor({state:'visible'});
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    const switchGeometry=await mobileOrderSwitch.evaluate(node=>{
      const control=node.getBoundingClientRect(),plus=node.previousElementSibling.getBoundingClientRect(),segment=node.firstElementChild.getBoundingClientRect();
      return {width:control.width,height:control.height,centerDelta:(control.top+control.bottom-plus.top-plus.bottom)/2,segmentWidth:segment.width,segmentHeight:segment.height};
    });
    assert.ok(switchGeometry.width<=126&&switchGeometry.height<=29&&switchGeometry.segmentHeight<=29&&Math.abs(switchGeometry.centerDelta)<=2,
      'The linked-order switch fits in the same compact row as plus at '+width+'px: '+JSON.stringify(switchGeometry));
  }
  const linkedQuantity=mobileLinked.locator('input[name^="orderZ-packages-"]').last();
  await linkedQuantity.evaluate(field=>{
    Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:1});
    Object.defineProperty(window.visualViewport,'height',{configurable:true,value:500});
    field.focus({preventScroll:true});
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  try{
    await page.waitForFunction(()=>{
      const field=document.activeElement,body=field?.closest('[data-table-document-scroll]');
      if(!body||!field.name.startsWith('orderZ-packages-'))return false;
      const bounds=body.getBoundingClientRect(),input=field.getBoundingClientRect();
      return document.documentElement.classList.contains('keyboard-open')&&window.scrollY===0&&
        input.top>=bounds.top-1&&input.bottom<=Math.min(bounds.bottom,window.visualViewport.height)+1;
    },null,{timeout:5000});
  }finally{
    await page.evaluate(()=>{
      document.activeElement?.blur();
      delete navigator.maxTouchPoints;
      delete window.visualViewport.height;
      window.visualViewport.dispatchEvent(new Event('resize'));
    });
    await page.waitForFunction(()=>!document.documentElement.classList.contains('keyboard-open'));
  }
  assert.equal(await formedDocument.locator('[data-order-action="save"]').count(),0,'Supplier price suggestions are not user edits');
  assert.equal(await mobileLinked.locator('[data-order-document-select]').count(),2,'Linked rows use real checkboxes, not fallback numbers');
  assert.equal(await formedDocument.locator('[data-order-select-all]').count(),1);
  await mobileLinked.locator('[data-order-document-select]').first().check();
  await formedDocument.locator('[data-order-action="selection"]').click();
  assert.equal(await page.getByRole('button',{name:'Вернуть',exact:true}).count(),0,'No second transfer method in a receipt follow-up');
  await page.locator('[data-order-selection-delete]').click();
  await page.locator('[data-linked-selection-back]').click();
  assert.equal(await mobileLinked.locator('[data-order-document-select]').count(),2,'Cancelling preserves both linked lines');
  await formedDocument.locator('[data-order-action="selection"]').click();
  await page.locator('[data-order-selection-delete]').click();
  await page.locator('[data-linked-selection-confirm]').click();
  await mobileLinked.locator('[data-order-document-select]').nth(1).waitFor({state:'detached'});
  assert.equal(await mobileLinked.locator('[data-order-document-select]').count(),1);
  assert.deepEqual(smokeStock.supplierClaims.map(row=>row.amount),[260,155],'Deleting a line does not forgive supplier debt');
  await formedDocument.evaluate(node=>node.v2Close?.());
  await formedDocument.waitFor({state:'detached'});
  console.log('PASS: mobile linked order uses the same table without an extra origin button or a false Save action');
  smokeStock.supplierClaims=[];
  smokeStock.movements=smokeStock.movements.filter(m=>!m.movementId.startsWith('inventory-supplier-return-'));
  smokeStock.orders=smokeStock.orders.filter(row=>row.orderId!==reconciliationId&&row.parentOrderId!==reconciliationId);
  assert.deepEqual(desktopErrors,[]);
  await desktopPage.close();
  smokeStock.items.splice(smokeStock.items.indexOf(desktopExtra),1);
  combinedA.supplierOffers.pop();
  console.log('PASS: desktop order table, share, transfer controls, payment, receipt and cancellation on the same document');

  combinedFixture=false;combinedA.primaryOfferId=basePrimary;combinedA.category=combinedCategory;combinedA.productType=combinedType;combinedB.category=secondCombinedCategory;combinedA.supplierOffers=combinedOffersA;combinedB.supplierOffers=combinedOffersB;delete combinedB.balanceInThresholdUnit;
  smokeStock.orders=smokeStock.orders.filter(row=>!row.orderId.startsWith('77881234-9abc-4def-8123-123456789ab'));
  await openMobileWarehouseSection('counterparties');
  console.log('PASS: mobile Orders opens a shared supplier table, switches stock and supplier, and creates exact separate orders');
  await checkCounterpartyForm('Mobile');
  await checkCounterpartyAppearance();
  const mobileSupplier=page.locator('[data-counterparty-open="smoke-company"]');
  await mobileSupplier.waitFor({state:'visible',timeout:20000});
  Object.assign(companyCatalogRows[0],{appliedDiscountPercent:15,effectivePrice:85,grossWeight:112,tareWeight:12,netWeight:100});
  await mobileSupplier.click();
  const mobileCatalog=page.locator('[data-v2-z-layer].stock-supplier-catalog-z');
  const mobileCatalogSearch=mobileCatalog.locator('[data-v2-z-header] [name="stockSupplierSearch"]');
  await mobileCatalogSearch.waitFor({state:'visible'});
  assert.equal(await mobileCatalog.locator('[data-company-brand],[data-counterparty-information]').count(),0);
  assert.equal(await mobileCatalog.locator('table').count(),1,'One supplier table immediately on mobile');
  assert.deepEqual(await mobileCatalog.locator('tr[data-table-group-level="system"] summary').allTextContents(),['Марка А','Марка Б']);
  for(const control of ['data-stock-supplier-filter','data-stock-supplier-sort','data-company-catalog-name-editor','data-company-upload','data-company-hidden','data-company-profile'])
    assert.ok(await mobileCatalog.locator('['+control+']').isVisible(),control+' is visible on mobile');
  const catalogOrder=mobileCatalog.locator('[data-stock-supplier-create-selected]');
  assert.equal(await catalogOrder.isVisible(),false,'Order stays hidden until a quantity is selected');
  const actionsGeometry=await mobileCatalog.evaluate(node=>{
    const rect=selector=>node.querySelector(selector).getBoundingClientRect().toJSON();
    return {back:rect('[data-v2-z-dismiss]'),profile:rect('[data-company-profile]'),eye:rect('[data-company-hidden]'),editor:rect('[data-company-catalog-name-editor]'),exchange:rect('[data-company-upload]')};
  });
  const {profile,eye,editor,exchange}=actionsGeometry;
  assert.ok(profile.x<eye.x&&eye.right<editor.x&&editor.x<exchange.x&&profile.top>actionsGeometry.back.top&&Math.abs((profile.top+profile.bottom)-(exchange.top+exchange.bottom))<4,'Header groups and vertical centers '+JSON.stringify(actionsGeometry));
  const supplierGroup=mobileCatalog.locator('tr[data-table-group-level="system"] details').first();
  await supplierGroup.locator('summary').click();
  assert.equal(await supplierGroup.evaluate(node=>node.open),false,'Manufacturer collapses in place');
  await supplierGroup.locator('summary').click();
  const verifySupplierCriteria=async catalogLayer=>{
    const ids=()=>catalogLayer.locator('[data-company-product-check]').evaluateAll(nodes=>nodes.map(node=>node.dataset.companyProductCheck).sort());
    await catalogLayer.locator('[data-stock-supplier-filter]').click();
    const fields=page.locator('[data-inventory-filter-fields]');
    const choose=async(key,value)=>{
      await fields.locator('[name="'+key+'"]').locator('..').locator('[data-ui-select-trigger]').click();
      await page.locator('[data-ui-selector] [data-ui-select-option][data-value="'+value+'"]').click();
    };
    await choose('manufacturer','Марка А');
    assert.deepEqual(await ids(),['smoke-catalog-a','smoke-catalog-b']);
    await choose('productType','Гель для ухода');
    assert.deepEqual(await ids(),['smoke-catalog-b']);
    await fields.locator('[name="priceMin"]').fill('99999');
    await fields.locator('[name="priceMin"]').dispatchEvent('change');
    assert.deepEqual(await ids(),[]);
    await page.locator('[data-inventory-filter-clear]').click();
    assert.equal((await ids()).length,3);
    await fields.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await fields.waitFor({state:'detached'});
    console.log('PASS supplier exact manufacturer, item type, price, combination and reset '+(await page.viewportSize()).width);
  };
  await verifySupplierCriteria(mobileCatalog);
  await mobileCatalogSearch.fill('Гель');
  const mobileCatalogRow=mobileCatalog.locator('tbody tr:not([data-table-group-level]):visible');
  await mobileCatalogRow.waitFor({state:'visible',timeout:5000}).catch(async cause=>{
    const state=await mobileCatalog.evaluate(node=>({text:node.querySelector('[data-stock-supplier-products]').textContent.slice(0,1000),rows:[...node.querySelectorAll('tbody tr')].map(tr=>({hidden:tr.hidden,display:getComputedStyle(tr).display,rect:tr.getBoundingClientRect().toJSON()}))}));
    throw new Error('Supplier search display: '+JSON.stringify(state),{cause});
  });
  assert.equal(await mobileCatalogRow.count(),1);
  assert.equal(await mobileCatalogRow.locator('[data-company-product-check="smoke-catalog-b"]').count(),1);
  const scroll=await mobileCatalog.evaluate(node=>{
    const rail=node.querySelector('[data-stock-mobile-table-scroll]'), row=rail.querySelector('tbody tr:not([hidden]):not([data-table-group-level])');
    const name=row.querySelector('[data-table-column="identity"]'),rest=row.querySelector('[data-table-column="price"]');
    const before=[name.getBoundingClientRect().left,rest.getBoundingClientRect().left];
    rail.scrollLeft=150;
    const after=[name.getBoundingClientRect().left,rest.getBoundingClientRect().left];
    const moved=rail.scrollLeft;rail.scrollLeft=0;
    return {before,after,moved};
  });
  assert.ok(scroll.moved>0&&Math.abs(scroll.after[0]-scroll.before[0])<2&&scroll.after[1]<scroll.before[1],'Name remains fixed as data columns move '+JSON.stringify(scroll));
  await mobileCatalogRow.locator('[data-company-product-check]').check();
  await mobileCatalogSearch.fill('Крем');
  assert.equal(await mobileCatalogRow.locator('[data-company-product-check="smoke-catalog-a"]').count(),1);
  const linkedDot=mobileCatalogRow.locator('.stock-supplier-linked-indicator');
  assert.deepEqual(await linkedDot.evaluate(el=>{const style=getComputedStyle(el);return [style.backgroundColor,style.borderTopWidth];}),['rgba(0, 0, 0, 0)','0px']);
  await mobileCatalogSearch.fill('Гель');
  assert.equal(await mobileCatalogRow.locator('[data-company-product-check]').isChecked(),true,'Selection persists across searches');
  await mobileCatalogRow.locator('[data-company-product-check]').uncheck();
  const catalogName=mobileCatalogRow.locator('[data-company-product="smoke-catalog-b"]');
  assert.deepEqual(await catalogName.evaluate(el=>{const style=getComputedStyle(el);return [style.backgroundColor,style.borderBottomWidth,style.textAlign];}),['rgba(0, 0, 0, 0)','0px','start']);
  const checkCatalogInput=async input=>{
    const report=await input.evaluate(node=>{
      const style=getComputedStyle(node), box=node.getBoundingClientRect(), cell=node.closest('td').getBoundingClientRect();
      return {height:box.height,top:box.top-cell.top,bottom:cell.bottom-box.bottom,borders:[style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth]};
    });
    assert.ok(report.height===36&&report.top>=2&&report.bottom>=2&&report.borders.every(value=>parseFloat(value)>0),'Catalog input has all four borders inside a standard row '+JSON.stringify(report));
  };
  await checkCatalogInput(mobileCatalogRow.locator('[data-stock-supplier-quantity]'));
  const orderQuantity=mobileCatalogRow.locator('[data-stock-supplier-quantity]');
  await orderQuantity.fill('2');
  await catalogOrder.waitFor({state:'visible'});
  assert.equal(await catalogOrder.textContent(),'Заказать');
  assert.equal(await mobileCatalog.locator('[data-company-catalog-bulk]').isVisible(),false,'Order replaces the selection action in the same slot');
  const orderGeometry=await mobileCatalog.evaluate(node=>{
    const rect=selector=>node.querySelector(selector).getBoundingClientRect().toJSON();
    return {order:rect('[data-stock-supplier-create-selected]'),back:rect('[data-v2-z-dismiss]'),exchange:rect('[data-company-upload]'),search:rect('[name="stockSupplierSearch"]'),row:[...node.querySelector('.inventory-counterparty-order-row').children].map(el=>[el.textContent,el.hidden,getComputedStyle(el).display,el.getBoundingClientRect().width])};
  });
  assert.ok(orderGeometry.order.width<140&&Math.abs(orderGeometry.order.right-orderGeometry.exchange.right)<3&&Math.abs(orderGeometry.order.top+orderGeometry.order.bottom-orderGeometry.back.top-orderGeometry.back.bottom)<4&&orderGeometry.order.top<orderGeometry.exchange.top&&orderGeometry.exchange.top<orderGeometry.search.top,'Compact order shares the Back row above actions and search '+JSON.stringify(orderGeometry));
  await orderQuantity.fill('');
  await catalogOrder.waitFor({state:'hidden'});
  await mobileCatalogRow.locator('[data-company-product-check]').uncheck();

  await catalogName.click();
  const mobileProduct=page.getByRole('dialog',{name:'Позиция поставщика',exact:true});
  await mobileProduct.waitFor({state:'visible'});
  const supplierProductFields=dialog=>dialog.locator('[data-company-catalog-edit-form]').evaluate(form=>Object.fromEntries(new FormData(form)));
  const mobileSupplierFields=await supplierProductFields(mobileProduct);
  assert.equal(mobileSupplierFields.name,'Гель');
  assert.equal(mobileSupplierFields.manufacturer,'Марка А','Use the supplier brand in the single Manufacturer field');
  assert.equal(await mobileProduct.locator('[name="brand"]').count(),0);
  assert.equal(await mobileProduct.locator('input[name="code"]').inputValue(),'');
  assert.equal(await mobileProduct.locator('output[name="linkedShortName"]').textContent(),'Не привязано');
  assert.equal(await mobileProduct.locator('[name="supplierNote"]').getAttribute('placeholder'),'Не указано');
  const phoneMass=mobileProduct.getByRole('group',{name:'Масса по данным поставщика',exact:true});
  assert.deepEqual(await phoneMass.locator('input').evaluateAll(nodes=>nodes.map(node=>[node.value,node.placeholder,node.disabled])),[
    ['','—',false],['','—',false],['','—',false],
  ]);
  const packField=mobileProduct.locator('[data-supplier-package-field]');
  const pieces=mobileProduct.locator('[data-supplier-unit-choice="шт."]');
  const packs=mobileProduct.locator('[data-supplier-unit-choice="уп."]');
  assert.equal(await pieces.isChecked(),false);
  assert.equal(await packs.isChecked(),false);
  assert.equal(await packField.isVisible(),false,'Unknown supplier units do not imply a package');
  await packs.check();
  assert.ok(await packField.isVisible());
  assert.equal(await mobileProduct.locator('[name="packageQuantity"]').inputValue(),'');
  await pieces.check();
  assert.equal(await packs.isChecked(),false,'Units are mutually exclusive');
  assert.equal(await packField.isVisible(),false,'A piece is not a package');
  await pieces.uncheck();
  assert.equal(await mobileProduct.locator('input[name="unit"]').inputValue(),'');
  const editsBeforeWeight=catalogWrites.length;
  const mobileGross=mobileProduct.locator('[name="grossWeight"]');
  await mobileGross.fill('112');
  await mobileProduct.locator('[data-supplier-product-apply]').click();
  assert.match(await mobileProduct.locator('[data-company-catalog-edit-error]').textContent(),/Core не обновлён/);
  assert.equal(await mobileGross.inputValue(),'112');
  assert.equal(catalogWrites.length,editsBeforeWeight,'Old storage does not receive a pretend mass save');
  await mobileGross.fill('');
  assert.equal(await mobileProduct.locator('[data-company-catalog-edit-error]').textContent(),'');
  const sameSupplierRow=async(dialog,label)=>dialog.getByRole('group',{name:label,exact:true}).evaluate(group=>{
    const boxes=[...group.children].map(node=>node.getBoundingClientRect());
    return boxes.length===3&&boxes.every((box,index)=>index===0||box.left>boxes[index-1].right-1&&
      Math.abs(box.top-boxes[0].top)<2&&Math.abs(box.width-boxes[0].width)<1);
  });
  assert.ok(await sameSupplierRow(mobileProduct,'Код, артикул и штрихкод'));
  assert.ok(await sameSupplierRow(mobileProduct,'Цена, РРЦ и цена со скидкой'));
  assert.equal(await mobileProduct.locator('[data-supplier-product-apply]').isVisible(),false,'Opening a record never writes or shows an unused submit action');
  assert.doesNotMatch(await mobileProduct.innerText(),/Критический остаток|Желаемый остаток|Карточка склада/);
  assert.equal(await mobileCatalogRow.locator('[data-company-product-check]').isChecked(),false);
  await mobileProduct.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await mobileProduct.waitFor({state:'detached'});
  await mobileCatalog.locator('[data-company-catalog-name-editor]').click();
  await page.locator('[data-stock-supplier-column="sku"]').check();
  await page.locator('[data-inline-editor-enter]').click();
  const mobileSKU=mobileCatalog.locator('[data-stock-supplier-sku="smoke-catalog-b"]');
  await mobileSKU.waitFor({state:'visible'});
  await checkCatalogInput(mobileSKU);
  assert.equal(await mobileSKU.evaluate(node=>getComputedStyle(node.closest('tr').querySelector('[data-table-column="identity"]')).position),'sticky');
  await mobileCatalog.locator('[data-company-catalog-name-editor]').click();
  await mobileSKU.waitFor({state:'detached'});
  await mobileCatalogSearch.fill('');
  await mobileCatalog.locator('[data-company-hidden]').click();
  await mobileCatalog.locator('[data-company-product-check="smoke-hidden-catalog"]').waitFor({state:'visible'});
  assert.equal(await mobileCatalog.locator('[data-company-hidden]').getAttribute('aria-pressed'),'true');
  assert.equal(await mobileCatalog.locator('.supplier-hidden-mode-title:visible').textContent(),'Скрытые позиции');
  assert.ok(await mobileCatalog.locator('[data-company-hidden]').evaluate(node=>parseFloat(getComputedStyle(node).borderTopLeftRadius)>0),'Rounded eye fill');
  const mobileHiddenCheck=mobileCatalog.locator('[data-company-product-check="smoke-hidden-catalog"]');
  await mobileHiddenCheck.check();
  const mobileSelection=mobileCatalog.locator('[data-company-catalog-bulk]');
  assert.equal(await mobileSelection.innerText(),'Восстановить');
  assert.equal(await catalogOrder.isVisible(),false);
  assert.ok(await mobileSelection.evaluate(node=>Boolean(node.closest('.inventory-counterparty-order-row'))),'Selection shares the order slot above the table');
  await mobileHiddenCheck.uncheck();
  await mobileCatalog.locator('[data-company-hidden]').click();
  await mobileCatalog.locator('[data-company-product-check="smoke-catalog-a"]').waitFor({state:'visible'});
  await mobileCatalog.evaluate(node=>node.v2Close?.());
  await mobileCatalog.waitFor({state:'detached'});
  console.log('PASS: mobile supplier opens one hierarchical catalog with fixed name and matching tools');
  await page.setViewportSize({width:1280,height:900});
  console.log('PASS: Stock Z1/Z2 Desktop and Mobile, separate add/operations menus and existing order selection');
  await shell.locator('[data-v2-secondary-item="orders"]').click({timeout:15000});
  const orders=page.locator('[data-inventory-orders-list]');
  const orderSearch=page.locator('input[data-inventory-orders-search]');
  await orders.locator('[data-inventory-order="smoke-other-order"]').waitFor({state:'visible',timeout:20000});
  assert.equal(await page.locator('[data-counterparties-list],[data-inventory-counterparty-search]').count(),0);
  assert.ok(await page.locator('[data-inventory-orders-filter]').isVisible());
  assert.ok(await page.locator('[data-inventory-orders-sort]').isVisible());
  await orderSearch.fill('Второй контрагент');
  assert.deepEqual(await orders.locator('[data-inventory-order]').evaluateAll(nodes=>nodes.map(node=>node.dataset.inventoryOrder)),['smoke-other-order']);
  await orderSearch.fill('Без заказов');
  assert.equal(await orders.locator('[data-inventory-order]').count(),0,'Company name without any orders does not match');
  await orderSearch.fill('');
  await orders.locator('[data-inventory-order="smoke-legacy-order"]').click();
  const legacyDocument=page.locator('[data-inventory-order-z-lines]');
  await legacyDocument.waitFor({state:'visible'});
  assert.equal(await legacyDocument.locator('table').count(),1);
  const orderZ=legacyDocument.locator('xpath=ancestor::*[@data-v2-z-layer][1]');
  assert.equal(await orderZ.locator('[data-order-z-add]').count(),0,'Link a supplier before adding positions');
  assert.equal(await orderZ.locator('[data-order-z-edit],[data-order-z-save]').count(),0);
  await orderZ.locator('[data-order-link-open]').click();
  const supplierOption=page.locator('[data-order-supplier-option]').filter({hasText:'Тестовый контрагент'});
  await supplierOption.click();
  await legacyDocument.locator('[name="orderZ-packages-0"]').waitFor({state:'visible'});
  assert.deepEqual(orderAssociationWrite,{counterpartyId:'smoke-company'});
  assert.equal(await legacyDocument.locator('[name="orderZ-packages-0"]').inputValue(),'2');
  assert.equal(await legacyDocument.locator('[name="orderZ-packPrice-0"]').inputValue(),'100');
  assert.ok(await orderZ.locator('[data-order-z-add]').isVisible());
  assert.ok(await orderZ.locator('[data-order-z-pay]').isEnabled());
  await legacyDocument.evaluate(node=>node.closest('[data-v2-z-layer]')?.v2Close?.());
  await legacyDocument.waitFor({state:'detached'});
  assert.equal(await orders.locator('[data-inventory-order="smoke-legacy-order"]').count(),1);
  await shell.locator('[data-v2-secondary-item="consumption-groups"]').click({timeout:15000});
  await consumptionGroupsTable.locator('thead').waitFor();
  assert.equal(await consumptionGroupsTable.locator('thead th').count(),4);
  const desktopGroupWidths=await consumptionGroupsTable.locator('thead th').evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().width));
  assert.ok(desktopGroupWidths[0]<desktopGroupWidths.reduce((sum,width)=>sum+width,0)*0.43&&desktopGroupWidths.slice(1).every(width=>width>=90),JSON.stringify(desktopGroupWidths));
  const desktopGroupsCount=page.locator('[data-consumption-groups-count]:visible');
  assert.equal(await desktopGroupsCount.textContent(),'2 группы');
  assert.equal(await desktopGroupsCount.evaluate(node=>getComputedStyle(node).textAlign),'start');
  await consumptionGroupsTable.getByRole('button',{name:'Оксиды',exact:true}).click();
  await consumptionEditor.locator('[data-consumption-group-selected] thead').waitFor();
  assert.deepEqual((await consumptionEditor.locator('[data-consumption-group-selected] thead th').allTextContents()).slice(0,3),
    ['Наименование','Остаток','Себестоимость']);
  const desktopMemberWidths=await consumptionEditor.locator('[data-consumption-group-selected] thead th').evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().width));
  assert.ok(desktopMemberWidths[1]>65&&desktopMemberWidths[2]>85&&desktopMemberWidths[0]<desktopMemberWidths[1]*2,JSON.stringify(desktopMemberWidths));
  await consumptionEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await consumptionEditor.waitFor({state:'hidden'});
  await page.locator('[data-consumption-group-add]:visible').click();
  await consumptionEditor.waitFor();
  const desktopHeader=consumptionEditor.locator('[data-v2-q-header]');
  const [desktopHeaderBox,desktopPlusBox,desktopCloseBox]=await Promise.all([
    desktopHeader.boundingBox(),desktopHeader.locator('[data-consumption-group-pick]').boundingBox(),
    desktopHeader.locator('.v2-desktop-q-close').boundingBox(),
  ]);
  assert.ok(desktopHeaderBox.height<=70,'Desktop editor has one standard tool row: '+JSON.stringify(desktopHeaderBox));
  assert.ok(desktopPlusBox.x+desktopPlusBox.width<=desktopCloseBox.x,'Plus does not overlap the standard close control');
  assert.equal(await consumptionEditor.locator('[data-v2-q-body]').getByRole('button',{name:'Единица расхода',exact:true}).isVisible(),true);
  await desktopHeader.locator('[data-consumption-group-pick]').click();
  await page.getByRole('menu',{name:'Производитель',exact:true}).getByRole('menuitem',{name:'Тест',exact:true}).click();
  await groupPicker.locator('thead [data-table-column="name"]').waitFor();
  await groupPicker.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await groupPicker.waitFor({state:'detached'});
  await consumptionEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await consumptionEditor.waitFor({state:'hidden'});
  console.log('PASS: Desktop group editor uses the standard one-row Q header and labelled body selector');
  await shell.locator('[data-v2-secondary-item="counterparties"]').click({timeout:15000});
  await checkCounterpartyToolbar('Desktop');
  await checkCounterpartyAppearance();
  console.log('PASS: shared card text color selector in Counterparties at both widths');
  const companyCards=page.locator('[data-counterparties-list] [data-counterparty-open]');
  const companySearch=page.locator('[data-inventory-counterparty-search]');
  await companyCards.first().waitFor({state:'visible',timeout:20000});
  assert.equal(await companyCards.count(),3);
  assert.equal(await page.locator('[data-inventory-orders-list],[data-inventory-orders-filter],[data-inventory-orders-sort]').count(),0);
  await companySearch.fill('Без заказов');
  assert.deepEqual(await companyCards.evaluateAll(nodes=>nodes.map(node=>node.dataset.counterpartyOpen)),['smoke-company-3']);
  await companySearch.fill('Тестовый контрагент');
  assert.deepEqual(await companyCards.evaluateAll(nodes=>nodes.map(node=>node.dataset.counterpartyOpen)),['smoke-company']);
  console.log('PASS: independent Desktop orders and counterparties; a supplier without orders is found');
  await companyCards.first().click();
  const catalog=page.locator('[data-v2-z-layer].stock-supplier-catalog-z');
  await catalog.waitFor({state:'visible',timeout:20000});
  assert.equal(await catalog.locator('[data-h-accessory] :is([data-company-profile],[data-company-hidden],[data-company-catalog-main-action])').count(),0);
  assert.equal(await catalog.locator('[data-people-desktop-toolbar] [data-company-profile]').evaluate(node=>getComputedStyle(node).borderTopWidth),'0px');
  const assertCatalogToolbar=async hidden=>{
    const layout=await catalog.evaluate(root=>{
      const rect=selector=>root.querySelector(selector).getBoundingClientRect();
      const tools=['[data-company-profile]','[data-company-hidden]','[name="stockSupplierSearch"]','[data-stock-supplier-filter]','[data-stock-supplier-sort]'].map(rect);
      const totals=rect('.ui-table-totals'),count=rect('[data-stock-supplier-count]'),amount=rect('[data-stock-supplier-total]');
      const label=root.querySelector('.ui-table-totals .supplier-hidden-mode-title');
      return {order:tools.every((r,i)=>!i||tools[i-1].right<=r.left),
        aligned:tools.every(r=>Math.abs(r.top+r.height/2-tools[0].top-tools[0].height/2)<=2),
        edges:[count.left-totals.left,totals.right-amount.right],
        alignment:[getComputedStyle(root.querySelector('[data-stock-supplier-count]')).textAlign,getComputedStyle(root.querySelector('[data-stock-supplier-total]')).textAlign],
        label:label.hidden?null:label.textContent,aboveTable:totals.bottom<=rect('[data-stock-supplier-products]').top};
    });
    assert.ok(layout.order&&layout.aligned&&layout.aboveTable,JSON.stringify(layout));
    assert.ok(layout.edges.every(edge=>Math.abs(edge)<=2),JSON.stringify(layout));
    assert.deepEqual(layout.alignment,['start','end']);
    assert.equal(layout.label,hidden?'Скрытые позиции':null);
  };
  await assertCatalogToolbar(false);

  for(const kind of ['filter','sort']){
    const control=catalog.locator('[data-stock-supplier-'+kind+']');
    assert.equal(await control.evaluate(node=>getComputedStyle(node).borderTopWidth),'0px','Desktop '+kind+' has no outline');
  }
  assert.equal(await catalog.locator('[data-stock-supplier-products] table').count(),1);
  assert.equal(await catalog.locator('[data-company-product-check]').count(),3);
  await verifySupplierCriteria(catalog);
  assert.deepEqual(await catalog.locator('tr[data-table-group-level="system"] summary').allTextContents(),['Марка А','Марка Б']);
  assert.deepEqual(await catalog.locator('tr[data-table-group-level="group"] summary').allTextContents(),['Красители','Уход','Красители']);
  assert.deepEqual(await catalog.locator('tr[data-table-group-level="value"] summary').allTextContents(),['Гель для ухода']);
  assert.equal(await page.locator('.stock-supplier-catalog-q').count(),0,'Company catalog is Z, not Q');
  assert.equal(await catalog.locator('[data-company-z-actions],[data-company-actions]:visible').count(),0);
  assert.ok(await catalog.locator('[data-company-profile]').isVisible());
  assert.ok(await catalog.locator('[data-company-hidden]').isVisible());
  assert.equal(await catalog.locator('[data-stock-supplier-view]').count(),0,'Unified catalog editor owns column selection');
  for(const key of ['filter','sort']){
    const tool=catalog.locator('[data-stock-supplier-'+key+']');
    assert.ok(await tool.isVisible(),key+' visible in Z2');
    assert.equal(await tool.evaluate(node=>getComputedStyle(node).color),'rgb(224, 214, 214)',key+' has contrast against H');
  }
  const catalogSearch=catalog.locator('[name="stockSupplierSearch"]');
  assert.ok(await catalogSearch.isVisible());
  assert.equal(await catalogSearch.evaluate(node=>getComputedStyle(node,'::placeholder').color),'rgb(65, 72, 79)');
  assert.ok(await catalog.locator('[data-company-upload]').isVisible());

  const linkedFixture=smokeStock.items.find(item=>item.itemId==='smoke-stock-a');
  // Keep the valid primary dated-price offer for the later Journal checks.
  linkedFixture.supplierOffers=[...linkedFixture.supplierOffers,{offerId:'smoke-catalog-offer-a',counterpartyId:'smoke-company',catalogItemId:'smoke-catalog-a',supplier:'Тестовый контрагент',supplierSku:'A',isActive:true}];
  const desktopProduct=page.getByRole('dialog',{name:'Позиция поставщика',exact:true});
  const supplierCheck=catalog.locator('[data-company-product-check="smoke-catalog-a"]');
  const supplierRow=supplierCheck.locator('xpath=ancestor::tr');
  await supplierCheck.check();
  assert.equal(await desktopProduct.count(),0,'The checkbox only selects the row');
  await supplierCheck.uncheck();
  for(const entry of [catalog.locator('[data-company-product="smoke-catalog-a"]').first(),
    catalog.locator('[data-company-product-indicator="smoke-catalog-a"]'),supplierRow.locator('td[data-table-column="code"]')]){
    await entry.click();
    await desktopProduct.waitFor({state:'visible'});
    assert.equal((await supplierProductFields(desktopProduct)).name,'Крем');
    assert.equal(await desktopProduct.locator('input[name="code"]').inputValue(),'CHI-BL-2026-454RUS');
    assert.equal(await desktopProduct.locator('output[name="linkedShortName"]').textContent(),'Тестовый краситель');
    assert.equal(await desktopProduct.locator('input[name="linkedShortName"]').count(),0);
    const codeTrigger=desktopProduct.getByRole('button',{name:'Код привязки',exact:true});
    assert.equal(await codeTrigger.locator('.ui-select__value').textContent(),'CHI-BL-2026-454RUS');
    assert.equal(await codeTrigger.locator('.ui-select__meta').isVisible(),false,'Only the code is shown in the closed selector');
    assert.doesNotMatch(await desktopProduct.innerText(),/Критический остаток|Желаемый остаток|Карточка склада/);
    assert.match(await desktopProduct.locator('[data-supplier-product-net]').locator('xpath=..').locator('span').textContent(),/^Скидка 15%$/);
    assert.ok(await sameSupplierRow(desktopProduct,'Код, артикул и штрихкод'));
    assert.ok(await sameSupplierRow(desktopProduct,'Цена, РРЦ и цена со скидкой'));
    const suppliedMass=desktopProduct.getByRole('group',{name:'Масса по данным поставщика',exact:true});
    assert.deepEqual(await suppliedMass.locator('input').evaluateAll(nodes=>nodes.map(node=>[node.value,node.disabled])),[['112',false],['12',false],['100',false]]);
    const netPrice=desktopProduct.locator('[data-supplier-product-net]');
    assert.equal(await netPrice.isEnabled(),false);
    assert.match(await netPrice.inputValue(),/^85\s*₽/);
    const editedPrice=desktopProduct.locator('[name="listPrice"]');
    await editedPrice.fill('200');
    assert.match(await netPrice.inputValue(),/^170\s*₽/,'The total updates using the already applied 15%');
    await editedPrice.fill('100');
    assert.equal(await desktopProduct.locator('[data-supplier-product-apply]').isVisible(),false,'Derived fields never dirty the supplier record');
    assert.equal(await page.locator('.inventory-product-overview-q').count(),0,'The linked supplier row does not open a stock card');
    assert.equal(await supplierCheck.isChecked(),false,'Clicking the row does not select it');
    await desktopProduct.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await desktopProduct.waitFor({state:'detached'});
  }
  await catalog.locator('[data-company-product="smoke-catalog-a"]').first().click();
  await desktopProduct.waitFor({state:'visible'});
  await desktopProduct.locator('[name="grossWeight"]').fill('114');
  const weightWrite=page.waitForRequest(request=>request.method()==='PUT'&&new URL(request.url()).pathname.endsWith('/catalog/smoke-catalog-a'));
  await desktopProduct.locator('[data-supplier-product-apply]').click();
  assert.deepEqual((await weightWrite).postDataJSON(),{grossWeight:114});
  await desktopProduct.waitFor({state:'detached'});
  await catalog.locator('[data-company-product="smoke-catalog-b"]').first().click();
  await desktopProduct.waitFor({state:'visible'});
  assert.deepEqual(await supplierProductFields(desktopProduct),mobileSupplierFields,'Both widths open the same supplier editor');
  const directSave=desktopProduct.locator('[data-supplier-product-apply]');
  assert.equal(await directSave.isVisible(),false);
  await desktopProduct.locator('input[name="code"]').locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ui-select ")][1]').locator('[data-ui-select-trigger]').click();
  const supplierEditorPicker=page.locator('[data-ui-selector]');
  await supplierEditorPicker.locator('[data-ui-selector-search]').fill('Тестовый краситель');
  await supplierEditorPicker.locator('[data-ui-select-option][data-value="CHI-BL-2026-454RUS"]').click();
  assert.equal(await desktopProduct.locator('output[name="linkedShortName"]').textContent(),'Тестовый краситель');
  assert.equal(supplierCodeWrites.length,0,'Choosing the code remains a draft until Apply');
  await desktopProduct.locator('[name="supplierNote"]').fill('Проверено в редакторе позиции');
  await directSave.waitFor({state:'visible'});
  assert.ok(await directSave.evaluate(node=>Boolean(node.closest('[data-v2-q-header]'))),'Apply uses the shared Q header');
  const directWrite=page.waitForRequest(request=>request.method()==='PUT'&&new URL(request.url()).pathname.endsWith('/catalog/smoke-catalog-b'));
  await directSave.click();
  const savedSupplierRequest=await directWrite;
  assert.deepEqual(savedSupplierRequest.postDataJSON(),{supplierNote:'Проверено в редакторе позиции'});
  await desktopProduct.waitFor({state:'detached'});
  assert.deepEqual(supplierCodeWrites,[{rowId:'smoke-catalog-b',code:'CHI-BL-2026-454RUS'}]);
  console.log('PASS: compact supplier form keeps paired fields on one line, uses the saved discount, and saves the selected stock code through the same link owner as the table');
  const companyAction=catalog.locator('[data-company-catalog-bulk]');
  const catalogApply=catalog.locator('[data-stock-supplier-create-selected]');
  assert.equal(await companyAction.isVisible(),false);
  assert.equal(await catalogApply.isVisible(),false);
  assert.equal(await catalog.locator('[data-stock-supplier-name]').count(),0,'View mode has no editable short names');
  const fullCode=catalog.locator('[data-stock-supplier-code-text]:visible').filter({hasText:'CHI-BL-2026-454RUS'}).first();
  assert.equal(await fullCode.textContent(),'CHI-BL-2026-454RUS');
  const codeLayout=await fullCode.evaluate(node=>{
    const cell=node.closest('td'),table=cell.closest('table'),style=getComputedStyle(cell);
    return {room:cell.getBoundingClientRect().right-parseFloat(style.paddingRight)-node.getBoundingClientRect().right,
      cell:cell.clientWidth,text:node.scrollWidth,preferred:style.getPropertyValue('--catalog-code-width'),
      heading:table.tHead.querySelector('[data-table-column="code"]').clientWidth};
  });
  assert.ok(codeLayout.room>=-1,'The entire stock code fits: '+JSON.stringify(codeLayout));
  const nameEditor=catalog.locator('[data-company-catalog-name-editor]');
  const setCatalogColumns=async keys=>{
    const checks=page.locator('[data-stock-supplier-column]');
    // Enable requested names before removing the old name selection.
    for(const key of keys)await page.locator('[data-stock-supplier-column="'+key+'"]').check();
    for(const key of await checks.evaluateAll(nodes=>nodes.map(node=>node.dataset.stockSupplierColumn)))if(!keys.includes(key))await page.locator('[data-stock-supplier-column="'+key+'"]').uncheck();
  };
  await nameEditor.click();
  const originalColumns=await page.locator('[data-stock-supplier-column]:checked').evaluateAll(nodes=>nodes.map(node=>node.dataset.stockSupplierColumn));
  await setCatalogColumns(['code','name']);
  await page.locator('[data-inline-editor-enter]').click();
  assert.deepEqual(await catalog.locator('thead th').evaluateAll(nodes=>nodes.map(node=>node.dataset.tableColumn)),['select','code','name']);
  const focusedWidths=await catalog.locator('thead tr').evaluate(row=>{const name=row.querySelector('[data-table-column="name"]'),table=row.closest('table'),rail=table.parentElement;return {name:name.getBoundingClientRect().width,table:table.getBoundingClientRect().width,viewport:rail.clientWidth};});
  assert.ok(focusedWidths.name>focusedWidths.table*.6,'Supplier name takes remaining width '+JSON.stringify(focusedWidths));
  assert.ok(focusedWidths.table<=focusedWidths.viewport+2,'Two columns fit the viewport '+JSON.stringify(focusedWidths));
  await nameEditor.click();
  assert.deepEqual(await catalog.locator('thead th').evaluateAll(nodes=>nodes.map(node=>node.dataset.tableColumn)),['select','code','name'],
    'Chosen columns stay visible after exiting the editor');
  await nameEditor.click();
  const checkedCatalogEditorColumns=()=>page.locator('[data-stock-supplier-column]:checked').evaluateAll(nodes=>nodes.map(node=>node.dataset.stockSupplierColumn));
  assert.deepEqual(await checkedCatalogEditorColumns(),['code','name'],'Reopening keeps the chosen columns');
  await page.locator('[data-stock-supplier-column="note"]').check();
  await page.locator('[data-stock-supplier-column="note"]').evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await page.locator('[data-stock-supplier-column]').first().waitFor({state:'detached'});
  assert.deepEqual(await catalog.locator('thead th').evaluateAll(nodes=>nodes.map(node=>node.dataset.tableColumn)),['select','code','name','note'],
    'A checkbox updates the view even without entering editing');
  await nameEditor.click();
  assert.deepEqual(await checkedCatalogEditorColumns(),['code','name','note'],'Checkbox changes are remembered without entering editing');
  await setCatalogColumns(['code','shortName','name','sku','barcode','unit','packageQuantity','availability','price','note',...originalColumns.filter(key=>['balance','thresholds','quantity','total'].includes(key))]);
  await page.locator('[data-inline-editor-enter]').click();
  const bulkApply=catalog.locator('[data-company-catalog-bulk]');
  const checkA=catalog.locator('[data-company-product-check="smoke-catalog-a"]'),checkB=catalog.locator('[data-company-product-check="smoke-catalog-b"]');
  assert.equal(await bulkApply.isVisible(),false);
  await checkA.check();await checkB.check();
  assert.ok(await bulkApply.isVisible(),'Selection enabled in editor');
  assert.equal(await catalog.locator('[data-v2-z-header-content] [data-company-catalog-bulk]').count(),1,'One header action slot');
  assert.equal(await bulkApply.textContent(),'Применить');
  await bulkApply.click();
  const bulkField=page.locator('[name="catalogBulkField"]');
  assert.deepEqual(await bulkField.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['','unit','supplierAvailable','stock']);
  await bulkField.selectOption('supplierAvailable');
  await page.locator('[name="catalogBulkValue"]').selectOption('false');
  assert.equal(await page.locator('[data-ui-selector]').count(),0,'No nested selector modal');
  const spacing=await page.locator('[data-catalog-bulk-apply]').evaluate(node=>node.getBoundingClientRect().top-node.closest('form').querySelector('[name="catalogBulkValue"]').getBoundingClientRect().bottom);
  assert.ok(spacing>=12,'Visible spacing before Apply: '+spacing);
  const writesBeforeBulk=catalogWrites.length;
  await page.locator('[data-catalog-bulk-apply]').click();
  assert.equal(await catalog.locator('input[data-stock-supplier-available="smoke-catalog-a"]').isChecked(),false);
  assert.equal(await catalog.locator('input[data-stock-supplier-available="smoke-catalog-b"]').isChecked(),false);
  assert.equal(catalogWrites.length,writesBeforeBulk,'Bulk application stays in editor draft');
  const editorAction=catalog.locator('[data-v2-z-header-content] button[data-company-catalog-main-action]');
  assert.equal(await editorAction.count(),1);
  assert.equal(await editorAction.textContent(),'Сохранить');
  await editorAction.evaluate(button=>{button.dataset.smokeSameCatalogAction='yes';});
  await checkA.check();
  assert.equal(await editorAction.count(),1);
  assert.equal(await editorAction.textContent(),'Применить');
  assert.equal(await catalog.locator('[data-company-catalog-name-save]').count(),0,'No simultaneous Save while rows are selected');
  await editorAction.click();
  await bulkField.selectOption('stock');
  const transferCheck=page.waitForRequest(request=>request.method()==='GET'&&new URL(request.url()).pathname.endsWith('/inventory/counterparties/smoke-company/catalog/link-status'));
  await page.locator('[data-catalog-bulk-apply]').click();
  await transferCheck;
  await catalog.locator('[data-company-catalog-name-save]').waitFor({state:'visible'});
  assert.equal(await editorAction.getAttribute('data-smoke-same-catalog-action'),'yes','Same physical button handles the next step');
  assert.equal(await editorAction.textContent(),'Сохранить');
  assert.equal(await checkA.isChecked(),false);
  assert.equal(catalogWrites.length,writesBeforeBulk,'Adding a selected position must not save its catalog edits or any unrelated draft');
  assert.equal(await catalog.locator('input[data-stock-supplier-available="smoke-catalog-a"]').isChecked(),false);
  assert.equal(await catalog.locator('input[data-stock-supplier-available="smoke-catalog-b"]').isChecked(),false);
  // Only Save posts those drafts.
  await editorAction.click();
  await catalog.locator('[data-stock-supplier-editing]').waitFor({state:'detached'});
  assert.ok(catalogWrites.slice(writesBeforeBulk).length>=1);
  assert.ok(catalogWrites.slice(writesBeforeBulk).every(p=>p.supplierAvailable===false));
  console.log('PASS: one supplier catalog header button, selection intake first and explicit Save preserves both drafts');
  catalogWrites.length=0;
  await nameEditor.click();
  assert.ok((await checkedCatalogEditorColumns()).includes('note'),'Saving catalog rows keeps the selected editor columns');
  assert.ok((await checkedCatalogEditorColumns()).includes('availability'));
  await setCatalogColumns(['code','shortName','name','sku','barcode','unit','packageQuantity','availability','price','note',...originalColumns.filter(key=>['balance','thresholds','quantity','total'].includes(key))]);
  await page.locator('[data-inline-editor-enter]').click();
  assert.equal(await catalog.locator('[data-stock-supplier-name="smoke-catalog-a"]').count(),0,'Linked product name is owned by stock card');
  assert.equal(await catalog.locator('input[data-stock-supplier-code="smoke-catalog-a"]').inputValue(),'CHI-BL-2026-454RUS','Linked supplier row projects permanent stock code');
  // Code is a searchable existing-only stock selector; stock name is a read-only projection.
  const beforeEnterWrites=catalogWrites.length;
  assert.equal(await catalog.locator('input[data-stock-supplier-code]:not([type="hidden"])').count(),0);
  assert.equal(await catalog.locator('input[data-stock-supplier-name]').count(),0);
  const codeSelector=catalog.locator('button[data-stock-supplier-code="smoke-catalog-b"]');
  await codeSelector.click();
  const codePicker=page.locator('[data-ui-selector]');
  await codePicker.locator('[data-ui-selector-search]').fill('nonexistent-code');
  assert.equal(await codePicker.locator('[data-ui-select-option]:visible').count(),0,'Unknown codes are not selectable');
  await codePicker.locator('[data-ui-selector-search]').press('Enter');
  assert.ok(await codePicker.isVisible(),'Typing unknown code cannot commit');
  await codePicker.locator('[data-ui-selector-search]').fill('Тестовый краситель');
  await codePicker.locator('[data-ui-select-option][data-value="CHI-BL-2026-454RUS"]').click();
  assert.equal(await catalog.locator('input[data-stock-supplier-code="smoke-catalog-b"]').inputValue(),'CHI-BL-2026-454RUS');
  const draftRow=catalog.locator('tr').filter({has:page.locator('input[data-stock-supplier-code="smoke-catalog-b"]')});
  assert.equal(await draftRow.locator('[data-stock-supplier-stock-name]').textContent(),'Тестовый краситель');
  assert.equal(catalogWrites.length,beforeEnterWrites,'Selection is a draft until Save');
  assert.ok(await catalog.locator('[data-company-catalog-name-save]').isVisible());
  await codeSelector.click();
  await page.locator('[data-ui-selector] [data-ui-select-option][data-value=""]').click();
  assert.equal(await draftRow.locator('[data-stock-supplier-stock-name]').textContent(),'—');
  assert.equal(await catalog.locator('[data-company-catalog-name-save]').isVisible(),false);
  const firstName=catalog.locator('input[data-stock-supplier-supplier-name]:visible').nth(0),secondName=catalog.locator('input[data-stock-supplier-supplier-name]:visible').nth(1);
  const oldName=await firstName.inputValue();
  await firstName.fill(oldName+' уточнение');
  await firstName.press('Enter');
  assert.equal(await secondName.evaluate(node=>node===document.activeElement),true,'Enter advances one row in the same editable text column');
  assert.equal(catalogWrites.length,beforeEnterWrites,'Enter does not save to Core');
  await firstName.fill(oldName);
  assert.equal(await catalog.locator('[data-company-catalog-name-save]').isVisible(),false);
  await nameEditor.click();
  const catalogStockBefore=JSON.stringify(smokeStock.items);
  await nameEditor.click();
  await setCatalogColumns(['code','shortName','name','sku','barcode','unit','packageQuantity','availability','price','note',...originalColumns.filter(key=>['balance','thresholds','quantity','total'].includes(key))]);
  await page.locator('[data-inline-editor-enter]').click();
  const newName=catalog.locator('input[data-stock-supplier-supplier-name="smoke-catalog-b"]');
  await newName.fill('Гель поставщика');
  const unitInput=catalog.locator('input[data-stock-supplier-unit="smoke-catalog-b"]');
  assert.equal(await unitInput.inputValue(),'');
  const rowGeometry=await newName.evaluate(node=>{const row=node.closest('tr'),pack=row.querySelector('input[data-stock-supplier-pack]'),unit=row.querySelector('button[data-stock-supplier-unit]'),code=row.querySelector('button[data-stock-supplier-code]');return {height:row.getBoundingClientRect().height,packBottom:pack.getBoundingClientRect().bottom,cellBottom:pack.closest('td').getBoundingClientRect().bottom,unitHeight:unit.getBoundingClientRect().height,codeHeight:code.getBoundingClientRect().height,inputHeight:node.getBoundingClientRect().height,radius:getComputedStyle(node).borderRadius,split:pack.closest('td')!==unit.closest('td')};});
  assert.equal(rowGeometry.split,true,'Unit and packaging are separate columns');
  assert.equal(rowGeometry.unitHeight,30,'Use the compact table selector height');
  assert.equal(rowGeometry.codeHeight,30);
  assert.equal(rowGeometry.inputHeight,30);
  assert.equal(rowGeometry.radius,'0px');
  for(const key of ['code','shortName','name','sku','barcode','unit','packageQuantity','availability','price','note'])assert.equal(await catalog.locator('thead [data-table-column="'+key+'"]').count(),1,key+' is a separate editor column');
  for(const key of ['balance','thresholds','quantity','total'])assert.equal(await catalog.locator('thead [data-table-column="'+key+'"]').count(),0,key+' is not an editor field');
  assert.ok(Math.abs(rowGeometry.height-44)<=1,'Catalog editor must retain 44px rows '+JSON.stringify(rowGeometry));
  assert.ok(rowGeometry.packBottom<=rowGeometry.cellBottom+1,'Pack field must remain visible '+JSON.stringify(rowGeometry));
  await catalog.locator('[data-company-catalog-name-save]').click();
  await newName.waitFor({state:'detached'});
  assert.deepEqual(catalogWrites,[{name:'Гель поставщика'}],'Supplier name only save without unit or selection');
  await nameEditor.click();
  await setCatalogColumns(['code','shortName','name','sku','barcode','unit','packageQuantity','availability','price','note',...originalColumns.filter(key=>['balance','thresholds','quantity','total'].includes(key))]);
  await page.locator('[data-inline-editor-enter]').click();
  await catalog.locator('button[data-stock-supplier-unit="smoke-catalog-b"]').click();
  await page.locator('[data-ui-selector] [data-ui-select-option]').filter({hasText:'шт.'}).click();
  await catalog.locator('[data-company-catalog-name-save]').click();
  await newName.waitFor({state:'detached'});
  assert.deepEqual(catalogWrites,[{name:'Гель поставщика'},{unit:'шт.'}]);
  await nameEditor.click();
  await setCatalogColumns(['code','shortName','name','sku','barcode','unit','packageQuantity','availability','price','note',...originalColumns.filter(key=>['balance','thresholds','quantity','total'].includes(key))]);
  await page.locator('[data-inline-editor-enter]').click();
  await catalog.locator('input[data-stock-supplier-sku="smoke-catalog-b"]').fill('0007-A');
  await catalog.locator('input[data-stock-supplier-barcode="smoke-catalog-b"]').fill('000123456789');
  await catalog.locator('input[data-stock-supplier-pack="smoke-catalog-b"]').fill('3');
  const availableField=catalog.locator('input[data-stock-supplier-available="smoke-catalog-b"]');
  const newAvailable=!(await availableField.isChecked());
  await availableField.setChecked(newAvailable);
  await catalog.locator('input[data-stock-supplier-price="smoke-catalog-b"]').fill('123.45');
  await catalog.locator('input[data-stock-supplier-note="smoke-catalog-b"]').fill('Уточнение');
  await catalog.locator('[data-company-catalog-name-save]').click();
  await newName.waitFor({state:'detached'});
  assert.deepEqual(catalogWrites.at(-1),{supplierSku:'0007-A',barcode:'000123456789',packageQuantity:3,supplierAvailable:newAvailable,listPrice:123.45,supplierNote:'Уточнение'});

  assert.equal(JSON.stringify(smokeStock.items),catalogStockBefore,'Catalog edits do not mutate stock');
  await catalog.locator('[data-company-product-check]').first().check();
  assert.ok(await companyAction.isVisible());
  assert.equal(await catalogApply.isVisible(),false,'Order requires positive quantity');
  assert.equal(await companyAction.textContent(),'Применить');
  assert.ok(await companyAction.evaluate(node=>Boolean(node.closest('[data-v2-z-header-content]'))),'Selection action belongs to the single header container');
  assert.equal(await catalog.locator('[data-company-catalog-bulk]').count(),1,'One Apply in both modes');
  assert.equal(await catalog.locator('[data-company-catalog-hide]').count(),0);
  await companyAction.click();
  const menuChoices=page.locator('[data-company-catalog-choice]');
  assert.deepEqual(await menuChoices.allTextContents(),['Добавить в остатки','Скрыть']);
  const hideControl=page.locator('[data-company-catalog-choice="hide"]');
  const linkedDemand=catalog.locator('tr').filter({has:page.locator('[data-company-product-check="smoke-catalog-a"]')});
  assert.equal(await linkedDemand.locator('[data-table-column="balance"]').textContent(),'120 г');
  assert.match(await linkedDemand.locator('[data-table-column="thresholds"]').textContent(),/3 шт\.1 шт\./);
  const unlinkedDemand=catalog.locator('tr').filter({has:page.locator('[data-company-product-check="smoke-catalog-b"]')});
  assert.equal(await unlinkedDemand.locator('[data-table-column="balance"]').textContent(),'—');
  await hideControl.click();
  const confirmation=page.locator('[data-company-exclude-apply]');
  await confirmation.waitFor({state:'visible'});
  await confirmation.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await catalog.locator('[data-company-product-check]').first().uncheck();
  assert.equal(await companyAction.isVisible(),false);
  assert.equal(await hideControl.isVisible(),false);
  await catalog.locator('[data-stock-supplier-filter]').click();
  await page.locator('[name="demand"]').locator('..').locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-selector] [data-ui-select-option]').filter({hasText:'К заказу'}).click();
  assert.equal(await catalog.locator('[data-company-product-check]').count(),1,'Demand filter keeps confirmed linked stock needing purchase');
  await page.locator('[data-inventory-filter-clear]').click();
  assert.equal(await catalog.locator('[data-company-product-check]').count(),3);
  await page.locator('[data-inventory-filter-fields]').evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await catalog.locator('[data-company-profile]').click();
  const profileEditor=page.locator('[data-counterparty-form]');
  await profileEditor.waitFor({state:'visible'});
  assert.equal(await profileEditor.locator('[name="name"]').inputValue(),'Тестовый контрагент');
  assert.deepEqual(await profileEditor.locator('[name="companyPhones"]').evaluateAll(nodes=>nodes.map(node=>node.value)),['+79990000000','+79990000001']);
  assert.deepEqual(await profileEditor.locator('[name="companyEmails"]').evaluateAll(nodes=>nodes.map(node=>node.value)),['orders@example.com','accounts@example.com']);
  assert.deepEqual(await profileEditor.locator('[name="companyTelegrams"]').evaluateAll(nodes=>nodes.map(node=>node.value)),['@supplier','https://t.me/supplier_orders']);
  assert.deepEqual(await profileEditor.locator('[data-link-row]').evaluateAll(nodes=>nodes.map(node=>[node.querySelector('[name="linkType"]').value,node.querySelector('[name="linkUrl"]').value])),[['Сайт','https://example.com'],['Instagram','https://www.instagram.com/supplier/']]);
  await profileEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await profileEditor.waitFor({state:'detached'});
  const hiddenMode=catalog.locator('[data-company-hidden]');
  await catalog.locator('[data-company-catalog-name-editor]').evaluate(node=>node.dataset.testPreserved='true');
  await hiddenMode.click();
  const hiddenCheck=catalog.locator('[data-company-product-check="smoke-hidden-catalog"]');
  await hiddenCheck.waitFor({state:'visible'});
  assert.equal(await hiddenMode.getAttribute('aria-pressed'),'true');
  await assertCatalogToolbar(true);
  assert.equal(await catalog.locator('[data-company-catalog-name-editor]').getAttribute('data-test-preserved'),'true','Same toolbar DOM');
  assert.equal(await page.locator('.stock-supplier-catalog-q').count(),0);
  await catalog.locator('[data-company-catalog-name-editor]').click();
  await page.locator('[data-stock-supplier-column="availability"]').check();
  await page.locator('[data-inline-editor-enter]').click();
  await catalog.locator('[data-stock-supplier-available="smoke-hidden-catalog"]').check();
  await catalog.locator('[data-company-catalog-name-save]').click();
  await page.waitForFunction(()=>document.querySelector('[data-company-hidden]')?.getAttribute('aria-pressed')==='true'&&!document.querySelector('[data-stock-supplier-editing]'));
  assert.equal(hiddenFixture.supplierAvailable,true);
  assert.deepEqual(hiddenWrites.map(write=>write.excluded),[false,true],'Saving availability leaves the row hidden');
  smokeStock.items[0].supplierOffers.push({offerId:'smoke-hidden-offer',counterpartyId:'smoke-company',catalogItemId:hiddenFixture.id,supplier:'Тестовый контрагент'});
  await catalog.locator('[data-stock-supplier-quantity="smoke-hidden-catalog"]').fill('2');
  assert.equal(await companyAction.isVisible(),false,'Hidden order also replaces selection action');
  await catalog.locator('[data-stock-supplier-create-selected]').click();
  await hiddenCheck.waitFor({state:'detached'});
  assert.equal(hiddenOrder.lines[0].packages,2);
  assert.deepEqual(hiddenWrites.map(write=>write.excluded),[false,true,false],'Ordering restores only the ordered row');
  assert.equal(await catalog.locator('[data-company-product-check="smoke-hidden-other"]').count(),1);
  await hiddenMode.click();
  await hiddenCheck.waitFor({state:'visible'});
  assert.equal(await hiddenMode.getAttribute('aria-pressed'),'false');
  console.log('PASS: hidden supplier table keeps the toolbar, saves availability and restores only the ordered row');
  // Reset the isolated hidden-order fixture before the existing catalog/order scenarios.
  hiddenFlag=true;
  smokeStock.orders=smokeStock.orders.filter(row=>row.orderId!=='77881234-9abc-4def-8123-123456789abc');
  smokeStock.items[0].supplierOffers=smokeStock.items[0].supplierOffers.filter(offer=>offer.offerId!=='smoke-hidden-offer');
  await hiddenMode.click();
  await catalog.locator('[data-company-product-check="smoke-hidden-other"]').waitFor({state:'visible'});
  await catalog.evaluate(node=>node.v2Close?.());
  await catalog.waitFor({state:'detached'});
  console.log('PASS: split counterparties opens the full grouped catalog Z');
  await checkCounterpartyForm('Desktop');

  // Order creation on Desktop shares the stock/offer draft and submit flow with mobile.
  {
  const desktopOffers=[combinedA.supplierOffers,combinedB.supplierOffers];
  const desktopStockCount=smokeStock.items.length;
  for(let i=0;i<24;i++)smokeStock.items.push({itemId:'smoke-order-scroll-'+i,name:'Запас '+i,manufacturer:'Тест',unit:'шт.',balance:20,minStock:1,targetStock:2,canConsume:false,position:30+i});
  combinedFixture=true;
  const beforeDesktopWrites=combinedWrites.length;
  combinedA.supplierOffers=[{offerId:'desktop-offer-a',counterpartyId:'smoke-company',catalogItemId:'smoke-catalog-a',supplier:'Тестовый контрагент',supplierSku:'DESKTOP-A',listPrice:1075.5}];
  combinedB.supplierOffers=[{offerId:'desktop-offer-b',counterpartyId:'smoke-company-2',catalogItemId:'smoke-catalog-d',supplier:'Второй контрагент',supplierSku:'DESKTOP-B',listPrice:150}];
  combinedB.balanceInThresholdUnit=1;
  await shell.locator('[data-v2-secondary-item="orders"]').click({timeout:15000});
  const plus=page.locator('[data-inventory-add-order]');
  await plus.click();
  const orderQ=page.locator('[data-combined-order="desktop"]');
  const orderTable=orderQ.locator('[data-inventory-order-seed-table] table');
  const orderRows=orderTable.locator('tbody tr:visible:has([data-order-seed-check])');
  const orderSubmit=orderQ.locator('[data-v2-q-header] [data-inventory-order-create]');
  const orderSearch=orderQ.locator('[data-order-catalog-search]');
  const stockPaint=orderRows.filter({hasText:'Тестовый краситель'});
  const stockOxidant=orderRows.filter({hasText:'Тестовый оксидант'});
  await stockPaint.waitFor({state:'visible',timeout:15000});
  assert.equal(await orderRows.count(),2,'Starts with minimum stock across suppliers');
  assert.deepEqual(await orderTable.locator('thead th').allTextContents(),['','Наименование','Остаток','Мин.Крит.','Кол-во','Цена, ₽','Сумма, ₽']);
  const checkThreshold=async(row,expected)=>assert.deepEqual(await row.locator('[data-order-threshold]').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).fontWeight)),expected);
  await checkThreshold(stockPaint,['700','400']);
  const spacing=await orderQ.evaluate(node=>{
    const rect=selector=>node.querySelector(selector).getBoundingClientRect();
    const note=rect('[name="orderCatalogNote"]'),count=rect('[data-inventory-order-seed-summary]'),table=rect('[data-v2-body-scrollport]');
    return [count.top-note.bottom,table.top-count.bottom];
  });
  assert.ok(spacing.every(gap=>gap>=10),'Space around order counter: '+spacing);
  assert.equal(await orderQ.locator('[name="orderSeedSupplier"],[name="orderCatalogMode"],[data-order-manufacturer-host]').count(),0);
  assert.equal(await orderQ.locator('[name="orderCatalogNote"]').count(),1);
  assert.equal(await orderSubmit.isVisible(),false);
  assert.equal(await orderQ.locator('[data-inventory-order-total]').textContent(),'0 / 0 ₽');
  const toolbar=await orderQ.evaluate(node=>{
    const rect=selector=>node.querySelector(selector).getBoundingClientRect();
    const tools=['[data-order-catalog-settings]','[data-order-catalog-search]','[data-order-catalog-filter]','[data-order-catalog-sort]'].map(rect);
    const table=node.querySelector('[data-inventory-order-seed-table] .ui-data-table');
    return {gaps:tools.slice(1).map((part,i)=>part.left-tools[i].right),
      onRow:tools.every(part=>Math.abs(part.top+part.height/2-tools[0].top-tools[0].height/2)<=2),
      tableFits:table.scrollWidth<=table.clientWidth+1};
  });
  assert.ok(toolbar.onRow&&toolbar.tableFits&&toolbar.gaps.every(gap=>gap>=0&&gap<=12),JSON.stringify(toolbar));
  await orderSearch.fill('оксидант');
  assert.equal(await orderRows.count(),1);
  await orderSearch.fill('');
  await orderQ.locator('[data-order-catalog-filter]').click();
  await page.locator('[data-inventory-filter-fields]').waitFor({state:'visible'});
  await page.locator('[data-inventory-filter-fields]').evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await page.locator('[data-inventory-filter-fields]').waitFor({state:'detached'});
  await orderQ.locator('[data-order-catalog-sort]').click();
  assert.ok(await page.locator('[data-order-grouping-groups]').isChecked());
  await page.locator('[data-inventory-sort-choice="position-asc"]').click();
  const group=orderTable.locator('tr[data-table-group-level="system"] summary').first();
  await group.click();
  await orderRows.first().waitFor({state:'hidden'});
  await group.click();
  await stockPaint.waitFor({state:'visible'});
  const desktopSettings=orderQ.locator('[data-order-catalog-settings]');
  const desktopMenu=page.locator('.v2-layer-portal.is-anchored [data-order-catalog-settings-menu]');
  const desktopPick=async(name,value)=>{
    await desktopMenu.locator('input[name="'+name+'"]').locator('..').locator('[data-ui-select-trigger]').click();
    const picker=page.locator('.v2-layer-portal.is-anchored [data-v2-x-role="picker"] [data-ui-selector]');
    await picker.locator('[data-ui-select-option]').filter({hasText:value}).first().click();
    await picker.waitFor({state:'detached'});
  };
  assert.equal(await desktopSettings.evaluate(node=>getComputedStyle(node).borderTopWidth),'0px');
  await desktopSettings.click();
  await desktopMenu.waitFor({state:'visible'});
  await desktopPick('combinedStockMode','Критический');
  assert.equal(await orderRows.count(),1);
  await checkThreshold(stockOxidant,['400','700']);
  await desktopPick('combinedStockMode','Каталог');
  assert.equal(await orderRows.count(),26);
  await checkThreshold(stockPaint,['700','700']);
  const scrolling=await orderQ.evaluate(async node=>{
    const rail=node.querySelector('[data-v2-body-scrollport]'),summary=node.querySelector('[data-inventory-order-seed-summary]');
    const head=rail.querySelector('thead th'),body=node.querySelector('[data-v2-q-body]');
    const top=el=>el.getBoundingClientRect().top;
    const before=[top(head),top(summary)];
    rail.scrollTop=155;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const moved=[top(head)-before[0],top(summary)-before[1]];
    const state={scrolled:rail.scrollTop,body:body.scrollTop,moved,radius:parseFloat(getComputedStyle(rail).borderBottomLeftRadius)};
    rail.scrollTop=0;return state;
  });
  assert.ok(scrolling.scrolled>100&&scrolling.body===0&&scrolling.radius>0&&scrolling.moved.every(d=>Math.abs(d)<2),JSON.stringify(scrolling));
  assert.equal(await orderQ.getByText('Крем другой марки',{exact:true}).count(),0,'No unlinked supplier products in Orders');
  await desktopPick('combinedSupplier','Второй контрагент');
  assert.equal(await orderRows.count(),1);
  assert.ok(await stockOxidant.isVisible());
  await desktopPick('combinedSupplier','Все поставщики');
  await desktopPick('combinedStockMode','Минимальный');
  await desktopMenu.evaluate(node=>node.closest('[data-modal]')?.v2Close?.());
  await desktopMenu.waitFor({state:'detached'});
  const desktopQty=stockPaint.locator('input[name^="orderPackages-"]');
  assert.equal(await desktopQty.inputValue(),'');
  assert.equal(await desktopQty.getAttribute('placeholder'),'1');
  await stockPaint.locator('[data-order-seed-check]').check();
  assert.equal(await desktopQty.inputValue(),'1');
  assert.ok(await orderSubmit.isVisible(),'The fixed primary action appears on selecting a single row');
  await desktopQty.fill('2');
  await stockOxidant.locator('input[name^="orderPackages-"]').fill('3');
  assert.equal(await orderQ.locator('[data-inventory-order-total]').textContent(),'5 / 2 601 ₽');
  assert.equal(await orderSubmit.textContent(),'Заказать');
  assert.ok(await orderSubmit.isVisible());
  assert.equal(combinedWrites.length,beforeDesktopWrites,'Draft has no side effects');
  await orderQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await orderQ.waitFor({state:'detached'});
  await plus.click();
  await stockPaint.waitFor({state:'visible'});
  assert.equal(await desktopQty.inputValue(),'2','Quantity survives closing the order draft');
  await orderQ.locator('[name="orderCatalogNote"]').fill('Тестовый заказ с компьютера');
  await orderSubmit.click();
  await orderQ.waitFor({state:'detached',timeout:20000});
  assert.deepEqual(combinedWrites.slice(beforeDesktopWrites).map(o=>[o.supplier,o.note,o.lines[0].packages,o.lines[0].sku]),
    [['Тестовый контрагент','Тестовый заказ с компьютера',2,'DESKTOP-A'],['Второй контрагент','Тестовый заказ с компьютера',3,'DESKTOP-B']]);
  combinedFixture=false;[combinedA.supplierOffers,combinedB.supplierOffers]=desktopOffers;delete combinedB.balanceInThresholdUnit;
  smokeStock.items.splice(desktopStockCount);
  console.log('PASS: desktop order builder shares stock thresholds, draft and supplier split; compact native table and adjacent tools');
  }
  await shell.locator('[data-v2-secondary-item="movements"]').click({timeout:15000});
  const movementRegister=page.locator('[data-inventory-movement-register]');
  await movementRegister.locator('tbody tr').first().waitFor({timeout:20000});
  const checkMovementExcel=async mobile=>{
    const action=page.getByRole('button',{name:'Excel движений',exact:true});
    await action.waitFor({state:'visible'});
    if(mobile)assert.equal(await action.evaluate(node=>!!node.closest('.ui-header-actions')),true,'Mobile Excel is a visible header action');
    await action.click();
    const exportOption=page.locator('[data-inventory-excel-action="export"]');
    await exportOption.waitFor({state:'visible'});
    assert.equal(await page.locator('[data-inventory-excel-action]').count(),1,'No import action');
    await exportOption.click();
    const form=page.locator('[data-inventory-export-period]');
    await form.waitFor({state:'visible'});
    await form.locator('[name="from"]').fill('2026-01-01');
    await form.locator('[name="to"]').fill('2026-01-31');
    const matchExport=request=>new URL(request.url()).pathname.endsWith('/inventory/excel/movements/export');
    const [response]=await Promise.all([
      page.waitForResponse(response=>matchExport(response.request()),{timeout:8000}),
      form.getByRole('button',{name:'Выгрузить',exact:true}).click(),
    ]);
    assert.ok(response.ok(),'Movement export response: '+response.status());
    const url=new URL(response.url());
    assert.equal(response.request().method(),'GET');
    assert.equal(url.searchParams.get('from'),'2026-01-01');
    assert.equal(url.searchParams.get('to'),'2026-01-31');
    await form.waitFor({state:'detached',timeout:8000});
    const workbookLink=page.locator('a[download="dvizheniya.xlsx"]');
    assert.equal(await workbookLink.evaluate(async a=>(await fetch(a.href)).text()),'synthetic workbook response');
    await workbookLink.evaluate(a=>a.remove());
    console.log('PASS: movement Excel period and workbook handoff '+(mobile?'mobile':'desktop'));
  };
  const checkSelectedMovements=async mobile=>{
    const check=page.locator('[data-movement-document-check="smoke-record-movement"]');
    const total=page.locator('[data-movement-selection-total]');
    assert.equal(await total.innerText(),'5 / 0');
    await check.check();
    assert.equal(await total.innerText(),'5 / 1');
    assert.equal(await page.locator('.inventory-movement-detail-q').count(),0,'Checking does not open the document');
    if(mobile){
      const entry=check.locator('xpath=ancestor::div[contains(@class,"list-entry")][1]');
      const geometry=await entry.evaluate(node=>{
        const date=node.querySelector('.list-entry__right strong').getBoundingClientRect();
        const time=node.querySelector('.list-entry__right small').getBoundingClientRect();
        const mark=node.querySelector('.ui-compact-check').getBoundingClientRect();
        return [mark.left>=date.right,date.top<time.top];
      });
      assert.deepEqual(geometry,[true,true],'Date above time, checkbox to their right');
    }else{
      assert.equal(await check.evaluate(input=>input.closest('td').cellIndex),0);
      assert.equal(await page.locator('[data-movement-document-all]').evaluate(input=>input.indeterminate),true);
    }
    await page.getByRole('button',{name:'Excel движений',exact:true}).click();
    await page.locator('[data-inventory-excel-action="selected"]').click();
    const csvLink=page.locator('a[download="dvizheniya-vybrannye.csv"]');
    const csv=await csvLink.evaluate(async a=>(await fetch(a.href)).text());
    assert.match(csv,/Тестовый клиент/);
    assert.equal(csv.trim().split('\r\n').length,4,'Header and three positions of the single selected document');
    await csvLink.evaluate(a=>a.remove());
    await check.uncheck();
    assert.equal(await total.innerText(),'5 / 0');
    console.log('PASS: movement document selection, count and selected CSV '+(mobile?'mobile':'desktop'));
  };
  await checkMovementExcel(false);
  await checkSelectedMovements(false);
  assert.deepEqual(await movementRegister.locator('thead th').evaluateAll(nodes=>nodes.map(n=>n.dataset.tableColumn)),['select','date','person','movement','status','count','note']);
  const registerWidths=await movementRegister.locator('thead th:not([data-table-column="select"])').evaluateAll(nodes=>{
    const total=nodes.reduce((sum,node)=>sum+node.getBoundingClientRect().width,0);
    return nodes.map(node=>({key:node.dataset.tableColumn,share:node.getBoundingClientRect().width/total,padding:parseFloat(getComputedStyle(node).paddingLeft)}));
  });
  const expectedShares=[.11,.24,.17,.17,.09,.22];
  registerWidths.forEach((column,index)=>{
    assert.ok(Math.abs(column.share-expectedShares[index])<.025,'Proportional register column '+column.key+': '+column.share);
    assert.equal(column.padding,4,'Shared 44px table header uses uniform 4px inline padding '+column.key);
  });
  assert.equal(await movementRegister.locator('tbody tr').first().locator('[data-table-column="date"] .inventory-movement-cell-line').count(),2);
  const bodySpacing=await movementRegister.locator('tbody tr').first().locator('td:not([data-table-column="select"])').evaluateAll(nodes=>nodes.map(n=>({key:n.dataset.tableColumn,left:parseFloat(getComputedStyle(n).paddingLeft),right:parseFloat(getComputedStyle(n).paddingRight)})));
  assert.ok(bodySpacing.every(c=>c.left>=12&&c.right>=12),'Movement register keeps readable body spacing independently from the shared compact header');
  // The earlier register contract requires at least 12px of readable
  // spacing; shared alignment may normalize the optional wider end padding.
  const expenseRow=movementRegister.locator('tbody tr').filter({has:page.locator('[data-inventory-movement="smoke-record-movement"]')});
  assert.equal(await movementRegister.locator('[data-inventory-movement="smoke-record-correction"],[data-inventory-movement="smoke-record-additional"]').count(),0);
  assert.equal(await movementRegister.locator('[data-inventory-movement="smoke-order-receipt"]').textContent(),'Приход');
  assert.doesNotMatch(await expenseRow.innerText(),/Корректировка расхода по записи/);
  assert.equal(await expenseRow.locator('[data-table-column="person"] .inventory-movement-cell-line').first().textContent(),'T003');
  assert.equal(await movementRegister.locator('tbody tr').count(),5,'Three separate stocktakes, one record and one receipt');
  assert.equal(await expenseRow.locator('[data-table-column="count"]').textContent(),'3','Count displayed recipe positions including both procedures');
  assert.equal(await expenseRow.locator('[data-table-column="status"]').textContent(),'Запись');
  const internalMoves='[data-inventory-movement="smoke-restore-a"],[data-inventory-movement="smoke-restore-b"],[data-inventory-movement="smoke-manual-transfer"]';
  assert.equal(await movementRegister.locator(internalMoves).count(),0,'Internal transfers are not business documents');
  const workingSearch=page.locator('[data-inventory-movement-search]');
  await workingSearch.fill('Перемещение');
  assert.equal(await movementRegister.locator('[data-inventory-movement]').count(),0,'Search cannot resurrect hidden allocations');
  await workingSearch.fill('');
  const verifyMovementFilters=async mobile=>{
    const ids=()=>page.locator('[data-inventory-movement-register] [data-inventory-movement]').evaluateAll(nodes=>nodes.map(node=>node.dataset.inventoryMovement));
    const filter=page.locator('[data-inventory-movement-filter]');
    await filter.click();
    const fields=page.locator('[data-inventory-filter-fields]');
    const open=key=>fields.locator('[name="'+key+'"]').locator('..').locator('[data-ui-select-trigger]').click();
    const picker=page.locator('[data-ui-selector]');
    await open('client');
    await picker.locator('[data-ui-selector-search]').fill('T003');
    const chosen=picker.locator('[data-ui-select-option]:visible');
    assert.equal(await chosen.count(),1,'Client search by exact code');
    await picker.locator('[data-ui-selector-search]').fill('клиент тестовый');
    assert.equal(await chosen.count(),1,'Client search by words in either order');
    await chosen.click();
    assert.deepEqual(await ids(),['smoke-record-movement']);
    await open('procedure');
    await picker.locator('[data-ui-selector-search]').fill('Стрижка');
    await picker.locator('[data-ui-select-option]:visible').click();
    assert.deepEqual(await ids(),['smoke-record-movement'],'Nested procedure stays in one business document');
    for(const [key,value] of [['status','Запись'],['item','smoke-stock-a'],['count','3'],['store','Не распределено']]){
      await open(key);
      await picker.locator('[data-ui-select-option][data-value="'+value+'"]').click();
      assert.deepEqual(await ids(),['smoke-record-movement'],key+' combines with the exact client');
    }
    await open('kind');
    await picker.locator('[data-ui-select-option][data-value="Приход"]').click();
    assert.deepEqual(await ids(),[],'Independent criteria combine');
    await page.locator('[data-inventory-filter-clear]').click();
    assert.equal((await ids()).length,5);
    await fields.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await fields.waitFor({state:'detached'});
    await page.locator('[data-inventory-movement-sort]').click();
    await page.locator('[data-inventory-sort-choice="count"]').click();
    assert.equal((await ids())[0],'smoke-record-movement','Sort by real position count');
    await page.locator('[data-inventory-movement-sort]').click();
    await page.locator('[data-inventory-sort-choice="recent"]').click();
    console.log('PASS: movement client code/name, nested procedure, combined filter, reset and sort '+(mobile?'mobile':'desktop'));
  };
  await verifyMovementFilters(false);
  assert.ok(smokeStock.movements.some(m=>m.movementId==='smoke-manual-transfer'&&m.kind==='TRANSFER'),'Ledger facts are untouched');
  console.log('PASS: working register hides internal transfer documents while period export remains available');
  const auditRow=id=>movementRegister.locator('tbody tr').filter({has:page.locator('[data-inventory-movement="'+id+'"]')});
  for(const id of ['smoke-audit-mixed','smoke-audit-plus']){
    assert.equal(await auditRow(id).locator('[data-table-column="movement"]').textContent(),'Корректировка');
    assert.equal(await auditRow(id).locator('[data-table-column="status"]').textContent(),'Инвентаризация');
  }
  assert.equal(await auditRow('smoke-audit-mixed').locator('[data-table-column="count"]').textContent(),'2');
  await auditRow('smoke-audit-mixed').locator('[data-inventory-movement]').click();
  const auditQ=page.locator('.inventory-movement-desktop-q');
  await auditQ.waitFor({state:'visible'});
  assert.equal(await auditQ.locator('table').count(),1);
  assert.deepEqual(await auditQ.locator('thead th').evaluateAll(nodes=>nodes.map(n=>n.dataset.tableColumn)),['name','expected','actual','quantity']);
  assert.deepEqual(await auditQ.locator('summary').allTextContents(),['Излишки','Недостача']);
  assert.deepEqual(await auditQ.locator('[data-movement-group-count]').allTextContents(),['1','1']);
  assert.deepEqual(await auditQ.locator('thead th').allTextContents(),['Наименование','Остаток до','Остаток после','Разница']);
  const auditValues=auditQ.locator('tbody [data-table-column="quantity"] .inventory-audit-value-line');
  assert.deepEqual(await auditValues.allTextContents(),['+5 г','−3 мл']);
  assert.deepEqual(await auditQ.locator('tbody [data-table-column="actual"] .inventory-audit-value-line').allTextContents(),['25 г','1 шт.','17 мл']);
  assert.deepEqual(await auditQ.locator('tbody [data-table-column="expected"] .inventory-audit-value-line').allTextContents(),['20 г','1 шт.','20 мл']);
  const auditNameHeader=auditQ.locator('thead th[data-table-column="name"]');
  assert.equal(await auditNameHeader.evaluate(node=>getComputedStyle(node).whiteSpace),'nowrap');
  assert.ok(await auditNameHeader.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'Entire name heading fits');
  await auditQ.locator('summary').first().click();
  await auditValues.first().waitFor({state:'visible'});
  assert.equal(await auditValues.first().evaluate(node=>getComputedStyle(node).display),'block');
  assert.equal(await auditValues.first().evaluate(node=>getComputedStyle(node.closest('td')).textOverflow),'clip');
  assert.equal(await auditQ.locator('[data-movement-detail-count]').textContent(),'2\u00a0поз.');
  await auditQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await auditQ.waitFor({state:'detached'});
  await auditRow('smoke-audit-plus').locator('[data-inventory-movement]').click();
  await auditQ.waitFor({state:'visible'});
  assert.deepEqual(await auditQ.locator('summary').allTextContents(),['Излишки']);
  assert.deepEqual(await auditQ.locator('tbody [data-table-column="quantity"]').allTextContents(),['+1 шт. тары']);
  await auditQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await auditQ.waitFor({state:'detached'});
  await auditRow('smoke-audit-estimate').locator('[data-inventory-movement]').click();
  await auditQ.waitFor({state:'visible'});
  assert.deepEqual(await auditQ.locator('tbody [data-table-column="expected"] .inventory-audit-value-line').allTextContents(),['59 г','1 шт.']);
  assert.deepEqual(await auditQ.locator('tbody [data-table-column="actual"] .inventory-audit-value-line').allTextContents(),['60 г','1 шт.']);
  assert.deepEqual(await auditQ.locator('tbody [data-table-column="quantity"] .inventory-audit-value-line').allTextContents(),['+1 г']);
  await auditQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await auditQ.waitFor({state:'detached'});
  console.log('PASS: independent stocktake documents, discrepancy-only groups, unchanged rows omitted and container-only difference');
  const orderRow=movementRegister.locator('tbody tr').filter({has:page.locator('[data-inventory-movement="smoke-order-receipt"]')});
  assert.deepEqual(await orderRow.locator('[data-table-column="person"] .inventory-movement-cell-line').allTextContents(),['№ 123456789ABC','Тестовый контрагент']);
  await page.locator('[data-inventory-movement-search]').fill('123456789ABC');
  assert.equal(await movementRegister.locator('tbody tr').count(),1);
  await page.locator('[data-inventory-movement-search]').fill('Тестовый контрагент');
  assert.equal(await movementRegister.locator('tbody tr').count(),1);
  await page.locator('[data-inventory-movement-search]').fill('Тестовая процедура');
  assert.equal(await movementRegister.locator('tbody tr').count(),1);
  await page.locator('[data-inventory-movement-search]').fill('Стрижка');
  assert.equal(await movementRegister.locator('tbody tr').count(),1,'Find nested procedure');
  await page.locator('[data-inventory-movement-search]').fill('');
  await movementRegister.locator('[data-inventory-movement="smoke-record-movement"]').click();
  const detailQ=page.locator('.inventory-movement-desktop-q');
  const recipe=detailQ.locator('[data-movement-recipe-groups]');
  await recipe.waitFor({state:'visible'});
  assert.equal(await recipe.locator('table').count(),1,'One table for all recipe groups');
  assert.equal(await recipe.locator('thead').count(),1,'One header for all recipe groups');
  assert.deepEqual(await recipe.locator('tbody tr[data-table-group-level] summary').allTextContents(),['Тестовая процедура','Корни','Своя формула','Стрижка']);
  assert.equal(await recipe.locator('[data-table-column="storage"]').count(),0);
  assert.deepEqual(await recipe.locator('tbody [data-table-column="quantity"]').allTextContents(),['−10 г','−20 г','−5 мл']);
  assert.equal(await detailQ.locator('[data-movement-detail-count]').textContent(),'3\u00a0поз.');
  assert.deepEqual(await recipe.locator('[data-movement-group-count]').allTextContents(),['2','1','1','1']);
  assert.deepEqual(await recipe.locator('details').evaluateAll(nodes=>nodes.map(node=>node.open)),[true,false,false,true],'Procedures open, recipe subgroups closed initially');
  const materialRows=recipe.locator('tbody tr:not([data-table-group-level])');
  assert.equal(await materialRows.first().isVisible(),false);
  assert.equal(await materialRows.nth(1).isVisible(),false);
  assert.equal(await materialRows.last().isVisible(),true);
  await recipe.locator('summary').nth(1).click();
  await materialRows.first().waitFor({state:'visible'});
  assert.equal(await materialRows.nth(1).isVisible(),false);
  await recipe.locator('summary').nth(1).click();
  await materialRows.first().waitFor({state:'hidden'});
  await recipe.locator('summary').nth(2).click();
  await materialRows.nth(1).waitFor({state:'visible'});
  await recipe.locator('summary').first().click();
  await recipe.locator('tbody tr:not([data-table-group-level])').nth(1).waitFor({state:'hidden'});
  assert.equal(await recipe.locator('summary').nth(1).isVisible(),false);
  assert.equal(await recipe.locator('tbody tr:not([data-table-group-level])').last().isVisible(),true);
  await recipe.locator('summary').first().click();
  await recipe.locator('tbody tr:not([data-table-group-level])').nth(1).waitFor({state:'visible'});
  assert.equal(await recipe.locator('tbody tr:not([data-table-group-level])').first().isVisible(),false);
  console.log('PASS: one expense per record, one table, nested procedure and custom recipe groups, counts and independent collapse');
  await detailQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await detailQ.waitFor({state:'detached'});
  // The Mobile view must consume the identical document projection.
  await page.setViewportSize({width:390,height:844});
  const mobileMovement=page.locator('.list-entry [data-inventory-movement="smoke-record-movement"]');
  await mobileMovement.waitFor({state:'visible',timeout:20000});
  await checkMovementExcel(true);
  await checkSelectedMovements(true);
  assert.equal(await page.locator('.list-entry [data-inventory-movement]').count(),5,'Same five business documents on Mobile');
  assert.equal(await page.locator('.list-entry [data-inventory-movement="smoke-haircut-movement"]').count(),0,'Visit consumption is not split on Mobile');
  assert.equal(await page.locator('[data-inventory-movement="smoke-record-correction"],[data-inventory-movement="smoke-record-additional"]').count(),0,'Phone also shows one net expense, not service movements');
  assert.equal(await page.locator(internalMoves).count(),0,'Internal transfers are also hidden on Mobile');
  const mobileText=await mobileMovement.textContent();
  assert.match(mobileText,/Списание/);
  assert.match(mobileText,/Запись/);
  assert.match(mobileText,/T003/);
  assert.match(mobileText,/Тестовый клиент/);
  assert.match(mobileText,/3 поз\./);
  assert.doesNotMatch(mobileText,/smoke-movement-procedure|smoke-haircut|Расход по записи/);
  await mobileMovement.click();
  const mobileDetail=page.locator('[data-movement-mobile-detail]');
  await mobileDetail.waitFor({state:'visible'});
  const mobileQ=mobileDetail.locator('xpath=ancestor::*[@role="dialog"][1]');
  assert.equal(await mobileQ.locator('[data-movement-detail-count]').textContent(),'3\u00a0поз.');
  assert.deepEqual(await mobileDetail.locator('summary').allTextContents(),['Тестовая процедура','Корни','Своя формула','Стрижка']);
  assert.deepEqual(await mobileDetail.locator('details').evaluateAll(nodes=>nodes.map(node=>node.open)),[true,false,false,true]);
  assert.equal(await mobileDetail.locator('table').count(),1,'One shared native movement table on Mobile');
  assert.deepEqual(await mobileDetail.locator('tbody [data-table-column="quantity"]').allTextContents(),['−10 г','−20 г','−5 мл']);
  assert.deepEqual(await mobileDetail.locator('[data-movement-group-count]').allTextContents(),['2','1','1','1']);
  assert.equal(await mobileQ.locator('[data-movement-detail-document] .form-grid').count(),0,'Read-only document is not a form');
  assert.match(await mobileQ.locator('.v2-q-title').textContent(),/Списание · Запись/);
  assert.match(await mobileQ.locator('[data-movement-detail-person]').textContent(),/Тестовый клиент/);
  assert.ok(Math.abs((await mobileDetail.locator('tbody tr[data-table-group-level]').first().boundingBox()).height-30)<=1,'Compact group height');
  assert.ok(Math.abs((await mobileDetail.locator('tbody tr:not([data-table-group-level])').last().boundingBox()).height-44)<=1,'Compact item height');
  const mobileCount=mobileQ.locator('[data-movement-detail-count]');
  const countGeometry=await mobileCount.evaluate(node=>{const r=document.createRange();r.selectNodeContents(node);const rects=[...r.getClientRects()];return {lines:rects.length,height:rects[0]?.height||0,nowrap:getComputedStyle(node).whiteSpace,weight:getComputedStyle(node).fontWeight};});
  assert.equal(countGeometry.lines,1,'Count and unit must remain on one line');
  assert.equal(countGeometry.nowrap,'nowrap');
  assert.equal(countGeometry.weight,'700');
  const palette=await mobileDetail.evaluate(node=>{
    const groups=[...node.querySelectorAll('tr[data-table-group-level]')];
    const colors=groups.map(row=>({level:row.dataset.tableGroupLevel,bg:getComputedStyle(row.cells[0]).backgroundColor,countBg:getComputedStyle(row.cells[row.cells.length-1]).backgroundColor,expected:getComputedStyle(row).getPropertyValue('--desktop-table-'+row.dataset.tableGroupLevel+'-bg').trim()}));
    const normalize=value=>{const probe=document.createElement('span');probe.style.color=value;node.append(probe);const result=getComputedStyle(probe).color;probe.remove();return result;};
    return {colors:colors.map(x=>({...x,expected:normalize(x.expected)})),leaf:getComputedStyle(node.querySelector('tbody tr:not([data-table-group-level]) td')).backgroundColor};
  });
  assert.deepEqual(palette.colors.map(x=>x.level),['system','group','group','system']);
  assert.ok(palette.colors.every(x=>x.bg===x.expected&&x.countBg===x.expected&&x.bg!=='rgba(0, 0, 0, 0)'),'Full-width canonical hierarchy colors');
  assert.equal(palette.leaf,'rgb(255, 255, 255)','Stock detail leaf is white');
  assert.equal(await mobileQ.locator('[data-inventory-movement-correct]').count(),0,'No independent correction of aggregated record consumption');
  await mobileDetail.locator('summary').nth(1).click();
  assert.equal(await mobileDetail.locator('details').nth(1).evaluate(node=>node.open),true);
  await mobileQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await mobileQ.waitFor({state:'detached'});
  const journalSearch=page.locator('[data-inventory-movement-search]');
  await journalSearch.fill('Тестовый клиент');
  assert.equal(await mobileMovement.isVisible(),true);
  assert.ok(await page.locator('.list-entry [data-inventory-movement]').count()<5);
  await journalSearch.fill('');
  assert.equal(await page.locator('.list-entry [data-inventory-movement]').count(),5);
  await verifyMovementFilters(true);
  await page.locator('[data-inventory-add-movement]').click();
  await page.locator('[data-movement-operation="WRITE_OFF"]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-movement-operation="RETURN"]').count(),0,'No standalone stock return on mobile');
  await page.locator('[data-movement-operation="WRITE_OFF"]').click();
  const phoneMovement=page.locator('.inventory-movement-document-q');
  await phoneMovement.waitFor({state:'visible'});
  assert.equal(await phoneMovement.locator('[name="movementKind"], [data-inventory-movement-next], [data-movement-document-add]').count(),0);
  await checkMobileMovementInputs(phoneMovement,'[data-movement-mobile-item="smoke-stock-a"]',2);
  const phoneRow=phoneMovement.locator('[data-movement-mobile-item="smoke-stock-a"]');
  await phoneRow.waitFor({state:'visible'});
  await phoneRow.locator('[data-writeoff-expense]').fill('30');
  assert.equal(await phoneRow.locator('[data-movement-mobile-check]').isChecked(),true);
  const phoneSearch=phoneMovement.locator('[data-movement-document-search]');
  await phoneSearch.fill('zzzz-unmatched');
  await phoneRow.waitFor({state:'hidden'});
  assert.equal(await phoneRow.locator('[data-writeoff-expense]').inputValue(),'30');
  await phoneSearch.fill('');
  await phoneRow.waitFor({state:'visible'});
  await phoneRow.locator('[data-movement-mobile-check]').locator('..').click();
  assert.equal(await phoneRow.locator('[data-movement-mobile-check]').isChecked(),false);
  assert.equal(await phoneMovement.locator('[data-inventory-movement-save]').isDisabled(),true);
  await phoneMovement.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await phoneMovement.waitFor({state:'detached'});
  console.log('PASS: Mobile Z1 query, direct operation menu, common table selection and filtered draft retention');
  const checkInlineMovementCatalog=async (receipt,{desktop=false,unit='шт.',writeOff=false}={})=>{
    const search=receipt.locator('[data-movement-document-search]');
    await search.waitFor({state:'visible'});
    assert.equal(await receipt.locator('[data-movement-document-add]').count(),0,'No intermediate picker');
    if(desktop){
      await checkDesktopStockGroupBand(receipt,'[data-movement-document-table]','246 поз.');
      const headers=receipt.locator('[data-movement-document-table] thead th');
      assert.deepEqual(await headers.allTextContents(),['','Наименование',...(writeOff?['Приёмка','Расход']:['Кол-во','Ед.'])]);
      assert.equal(await headers.nth(1).evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(224, 214, 214)');
      const rows=await receipt.evaluate(sheet=>{
        const save=sheet.querySelector('[data-inventory-movement-save]').getBoundingClientRect();
        const query=sheet.querySelector('[data-desktop-q-secondary-tools]').getBoundingClientRect();
        return [save.bottom<=query.top,query.height>0];
      });
      assert.deepEqual(rows,[true,true],'Save and query are in separate, non-overlapping rows');
    }else{
      assert.equal(await receipt.locator('[data-movement-document-table] thead').count(),0,'Keep mobile catalog presentation');
    }
    const count=receipt.locator('[data-movement-document-count]');
    assert.match(await count.textContent(),/^\d+ \/ 0$/);
    const tube=receipt.locator('[data-movement-catalog-item="smoke-stock-a"]');
    if(unit==='шт.'&&!writeOff){
      const legacy=receipt.locator('[data-movement-catalog-item="smoke-stock-b"]');
      assert.equal(await legacy.locator('[data-movement-input-unit]').textContent(),'шт.','An older card uses the same fixed receipt unit as its card');
      assert.equal(await legacy.locator('[data-movement-quantity]').getAttribute('placeholder'),'шт.');
      assert.equal(await legacy.locator('[data-ui-select-trigger]').count(),0);
    }
    if(writeOff){
      assert.equal(await tube.locator('[data-writeoff-receipt]').getAttribute('placeholder'),'шт.');
      assert.equal(await tube.locator('[data-writeoff-expense]').getAttribute('placeholder'),unit);
      assert.equal(await tube.locator('[data-ui-select-trigger],[data-movement-containers]').count(),0,'No unit selector or tare field');
    }else{
      assert.equal(await tube.locator('[data-movement-input-unit]').textContent(),unit,'Use the configured unit for this operation');
      assert.equal(await tube.locator('[data-ui-select-trigger]').count(),0,'The unit is read-only');
    }
    await checkWarehouseScroll(receipt,{desktop,noteSelector:'[name="note"]',countSelector:'[data-movement-document-summary]',tableSelector:'[data-movement-document-table]'});
    await search.fill('Тестовый краситель');
    assert.equal(await receipt.locator('[data-movement-catalog-item="smoke-stock-b"]').count(),0);
    await receipt.locator('[data-movement-mobile-check="smoke-stock-a"]').check();
    assert.match(await count.textContent(),/^\d+ \/ 1$/);
    assert.equal(await tube.locator(writeOff?'[data-writeoff-expense]':'[data-movement-quantity]').count(),1);
    await search.fill('');
    assert.equal(await receipt.locator('[data-movement-mobile-check="smoke-stock-a"]').isChecked(),true);
  };
  await page.locator('[data-inventory-add-movement]').click({timeout:20000});
  await page.locator('[data-movement-operation="RECEIPT"]').click();
  const phoneReceipt=page.locator('.inventory-inline-movement-catalog-q');
  await phoneReceipt.waitFor({state:'visible'});
  await checkMobileMovementInputs(phoneReceipt,'[data-movement-mobile-item="smoke-stock-a"]',1);
  await checkInlineMovementCatalog(phoneReceipt);
  await phoneReceipt.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await phoneReceipt.waitFor({state:'detached'});
  console.log('PASS: receipt inline search, selection and sticky counter mobile');
  await page.locator('[data-inventory-add-movement]').click({timeout:20000});
  await page.locator('[data-movement-operation="CONSUMPTION"]').click();
  const phoneExpense=page.locator('.inventory-inline-movement-catalog-q');
  await phoneExpense.waitFor({state:'visible'});
  await checkMobileMovementInputs(phoneExpense,'[data-movement-mobile-item="smoke-stock-a"]',1);
  await phoneExpense.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await phoneExpense.waitFor({state:'detached'});
  console.log('PASS: matching mobile numeric fields in all five stock movement editors');
  await page.setViewportSize({width:1280,height:900});
  await movementRegister.locator('tbody tr').first().waitFor({state:'visible',timeout:20000});
  console.log('PASS: identical Mobile movement documents, resolved names, counts, nested groups, quantities and correction restrictions');
  await page.locator('[data-inventory-add-movement]').click({timeout:20000});
  await page.locator('[data-movement-operation="RECEIPT"]').click();
  const movementQ=page.locator('.inventory-movement-document-q');
  const movementAdd=movementQ.locator('[data-movement-document-add]');
  const movementSave=movementQ.locator('[data-inventory-movement-save]');
  await movementQ.waitFor({state:'visible'});
  assert.equal(await movementSave.isDisabled(),true,'Empty document cannot be saved');
  await checkInlineMovementCatalog(movementQ,{desktop:true});
  console.log('PASS: receipt inline search, selection and sticky counter desktop');
  assert.equal(await movementQ.locator('[data-movement-status-host], [name="movementStatus"]').count(),0,'No purpose selector');
  const selectMovement=async(name,value)=>{
    await movementQ.locator('[name="'+name+'"]').locator('..').locator('[data-ui-select-trigger]').click();
    await page.locator('[data-ui-selector] [data-ui-select-option][data-value="'+value+'"]').click({timeout:10000});
  };
  assert.equal(await movementQ.locator('[name="movementKind"]').count(),0,'Operation is selected in plus menu');
  await movementQ.locator('[data-movement-create-supplier]').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('[data-movement-create-supplier]')?.disabled===false);
  await selectMovement('supplier','Тестовый контрагент');
  assert.equal(await movementQ.locator('[name="supplier"]').inputValue(),'Тестовый контрагент');
  await movementQ.locator('[data-movement-create-supplier]').click();
  const companyQ=page.locator('[data-counterparty-form]');
  await companyQ.waitFor({state:'visible'});
  await companyQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await movementQ.locator('[data-date-picker-open]').click();
  const movementCalendar=page.locator('[data-date-picker-calendar]');
  await movementCalendar.locator('.calendar__grid').waitFor({state:'visible'});
  await movementCalendar.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await movementQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await movementQ.waitFor({state:'detached'});
  await page.setViewportSize({width:1024,height:768});
  await page.locator('[data-inventory-add-movement]').click();
  await page.locator('[data-movement-operation="CONSUMPTION"]').click();
  await movementQ.waitFor({state:'visible'});
  await checkInlineMovementCatalog(movementQ,{desktop:true,unit:'г'});
  await movementQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await movementQ.waitFor({state:'detached'});
  console.log('PASS: consumption inline search, selection, desktop native header and sticky counter at tablet width');
  await page.setViewportSize({width:1280,height:900});
  await page.locator('[data-inventory-add-movement]').click();
  await page.locator('[data-movement-operation="WRITE_OFF"]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-movement-operation="RETURN"]').count(),0,'No standalone stock return on desktop');
  for(const kind of ['RECEIPT','CONSUMPTION','TRANSFER','WRITE_OFF','ADJUSTMENT'])
    assert.equal(await page.locator('[data-movement-operation="'+kind+'"]').count(),1,'Keep available stock operation: '+kind);
  console.log('PASS: stock operation menu excludes standalone returns on desktop and mobile');
  await page.locator('[data-movement-operation="WRITE_OFF"]').click();
  await movementQ.waitFor({state:'visible'});
  await checkInlineMovementCatalog(movementQ,{desktop:true,unit:'г',writeOff:true});
  assert.equal(await movementQ.locator('[data-movement-status-host], [name="movementStatus"], [name="movementKind"]').count(),0,'No repeated operation selector');
  const legacyWriteOff=movementQ.locator('[data-movement-catalog-item="smoke-stock-b"]');
  assert.equal(await legacyWriteOff.locator('[data-writeoff-receipt]').getAttribute('placeholder'),'шт.','Legacy purchase units match the default shown on the card');
  assert.equal(await legacyWriteOff.locator('[data-writeoff-expense]').getAttribute('placeholder'),'мл');
  const second=movementQ.locator('[data-movement-mobile-check="smoke-stock-b"]');
  await second.check();
  assert.match(await movementQ.locator('[data-movement-document-count]').textContent(),/ \/ 2$/);
  await second.uncheck();
  assert.match(await movementQ.locator('[data-movement-document-count]').textContent(),/ \/ 1$/);
  await selectMovement('storageLocationId','smoke-storage');
  await movementQ.locator('[name="writeoff-receipt-smoke-stock-a"]').fill('1');
  await movementQ.locator('[name="writeoff-expense-smoke-stock-a"]').fill('20');
  await movementQ.locator('[name="note"]').fill('Тестовое списание');
  await movementSave.click();
  await movementQ.waitFor({state:'detached',timeout:15000});
  assert.equal(movementWrite?.kind,'WRITE_OFF');
  assert.equal(movementWrite?.sourceType,'manual');
  assert.ok(!movementWrite?.recordId,'Manual write-off has no record linkage');
  assert.equal(movementWrite?.note,'Тестовое списание');
  assert.equal(movementWrite?.lines?.length,1);
  assert.equal(movementWrite?.lines?.[0]?.quantity,10,'Gross 20 g less 10 g of tare');
  assert.equal(movementWrite?.lines?.[0]?.quantityUnit,undefined,'Already in stock grams');
  assert.equal(movementWrite?.lines?.[0]?.containerDelta,-1);
  assert.equal(movementWrite?.lines?.[0]?.storageLocationId,'smoke-storage');
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS: Desktop movement direction, counterparty and calendar, inline write-off selection and synthetic save');
  const correctionRow=page.locator('[data-inventory-movement="fixture-correction-root"]');
  await correctionRow.waitFor({state:'visible',timeout:15000});
  await correctionRow.click();
  const correctionAction=page.locator('[data-inventory-movement-correct]');
  await correctionAction.waitFor({state:'visible'});
  await correctionAction.click();
  await movementQ.waitFor({state:'visible'});
  const correctionQuantity=movementQ.locator('[data-inventory-movement-row][data-item-id="smoke-stock-a"] [data-movement-quantity]');
  assert.equal(Number(await correctionQuantity.inputValue()),13,'Editor uses full authoritative facts, including descendant absent from the limited snapshot');
  await correctionQuantity.fill('14');
  await movementQ.locator('[data-inventory-movement-save]').click();
  await movementQ.waitFor({state:'detached',timeout:15000});
  assert.equal(correctionWrite.expectedCorrectionRevision,stockCorrectionRevision);
  assert.equal(Number(correctionWrite.lines[0].quantity),14);
  console.log('PASS: correction editor reads complete authoritative root and submits exact revision');
  await shell.locator('[data-v2-root-item="journal"]').click({timeout:15000});
  await page.waitForFunction(()=>document.querySelector('.v2-app--workspace')?.dataset.v2DesktopSurface==='journal');
  await page.setViewportSize({width:1024,height:768});
  await shell.locator('[data-v2-root-item="finance"]').click({timeout:15000});
  const cashTools=surface.locator('[data-v2-z-header] [data-cash-desktop-tools]');
  await cashTools.waitFor({timeout:20000});
  assert.equal(await surface.locator('[data-cash-settings]').count(),0,'Desktop Cash has no legacy V');
  assert.equal(await cashTools.locator('button').count(),3,'Three Cash tools in H');
  assert.equal(await surface.locator('[data-cash-create]').count(),0,'No duplicate legacy Desktop C');
  const walletRail=surface.locator('.cash-wallet-rail');
  const walletPrev=surface.locator('[data-cash-wallet-rail-prev]');
  const walletNext=surface.locator('[data-cash-wallet-rail-next]');
  await walletNext.waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('[data-cash-wallet-rail-prev]')?.disabled===true && document.querySelector('[data-cash-wallet-rail-next]')?.disabled===false);
  assert.ok(await walletRail.evaluate(node=>node.scrollWidth>node.clientWidth),'Wallet rail overflows');
  await walletNext.click();
  await page.waitForFunction(()=>document.querySelector('.cash-wallet-rail')?.scrollLeft>1);
  await walletPrev.click();
  await page.waitForFunction(()=>document.querySelector('.cash-wallet-rail')?.scrollLeft<=1);
  assert.equal(await walletPrev.isDisabled(),true,'Wallet rail returned to start');
  const cashView=cashTools.locator('[data-cash-desktop-view]');
  const cashOp=cashTools.locator('[data-cash-desktop-operations]');
  assert.equal(await cashView.getAttribute('aria-label'),'Вид','Canonical appearance action');
  assert.equal(await cashView.textContent(),'','Appearance uses the approved icon');
  assert.equal(await cashView.locator('svg').count(),1);
  assert.equal(await cashOp.textContent(),'','Finance operations remains icon-only');
  const viewStyle=node=>{const r=node.getBoundingClientRect();const s=getComputedStyle(node);return {width:r.width,height:r.height,border:s.border,borderRadius:s.borderRadius,background:s.backgroundColor,color:s.color,fontSize:s.fontSize,padding:s.padding};};
  const cashViewStyle=await cashView.evaluate(viewStyle);
  const cashAdd=cashTools.locator('[data-cash-desktop-add]');
  const cashAddStyle=await cashAdd.evaluate(viewStyle);
  assert.equal(cashAddStyle.width,36);assert.equal(cashAddStyle.height,36);
  assert.equal(await cashAdd.textContent(),'','Add is icon-only');
  assert.equal(await cashAdd.getAttribute('aria-label'),'Добавить');
  assert.equal(await cashAdd.locator('svg path').getAttribute('d'),'M12 5v14M5 12h14','Canonical plus glyph');
  const cashCenters=await cashTools.locator('button').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return r.top+r.height/2;}));
  assert.ok(Math.max(...cashCenters)-Math.min(...cashCenters)<0.5,'Cash H tools share center axis');
  const cashGeometry=await cashOp.evaluate(node=>{const r=node.getBoundingClientRect();const icon=node.querySelector('svg').getBoundingClientRect();const view=node.parentElement.querySelector('[data-cash-desktop-view]').getBoundingClientRect();return {width:r.width,height:r.height,dy:r.top+r.height/2-(view.top+view.height/2),iconX:icon.left+icon.width/2-(r.left+r.width/2),iconY:icon.top+icon.height/2-(r.top+r.height/2)};});
  assert.equal(cashGeometry.width,36);assert.equal(cashGeometry.height,36);
  assert.ok(Math.abs(cashGeometry.iconX)<1&&Math.abs(cashGeometry.iconY)<1,'Centered H icon');
  assert.ok(Math.abs(cashGeometry.dy)<0.5,'Shared H axis');
  await cashTools.locator('[data-cash-desktop-view]').click();
  const cashAppearance=page.getByRole('dialog',{name:'Вид',exact:true});
  await cashAppearance.locator('[name="entityCardAppearanceType"]').waitFor({state:'attached'});
  await cashAppearance.locator('[data-v2-q-close]').click();
  await cashTools.locator('[data-cash-desktop-operations]').click();
  const cashOperations=page.getByRole('dialog',{name:'Финансовые операции',exact:true});
  await cashOperations.locator('[data-finance-operation-action="manual-income"]').waitFor();
  await cashOperations.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await cashAdd.click();
  const cashCreate=page.locator('.desktop-q-action-popup .desktop-q-action-menu [data-cash-create-wallet]');
  await cashCreate.waitFor({state:'visible'});
  assert.equal(await cashCreate.textContent(),'Кошелёк','Desktop uses short picker labels');
  await cashCreate.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  console.log('PASS: Desktop Cash H toolbar opens existing appearance, operations and create menu');
  await shell.locator('[data-v2-root-item="loyalty"]').click({timeout:15000});
  const programs=surface.locator('[data-loyalty-program-section="deposit"]');
  await programs.locator('[data-deposit-program]').first().waitFor({timeout:20000});
  assert.equal(await programs.locator('[data-deposit-program]').count(),4,'All synthetic deposit programs rendered');
  assert.equal(await shell.locator('[data-v2-secondary-item="programs"]').count(),1);
  assert.equal(await surface.locator('[data-h-title]').textContent(),'Программы');
  assert.deepEqual(await surface.locator('[data-program-view]').evaluate(viewStyle),cashViewStyle,'Cash and Loyalty use identical View button styles');
  assert.deepEqual(await surface.locator('[data-program-add]').evaluate(viewStyle),cashAddStyle,'Cash and Loyalty use identical add button geometry and colors');
  await surface.locator('[data-program-view]').click({timeout:10000});
  const appearance=page.locator('.desktop-appearance-q');
  await appearance.locator('[name="entityCardAppearanceType"]').waitFor({state:'attached'});
  assert.equal(await appearance.locator('[name="entityCardAppearanceType"]').inputValue(),'deposit');
  const targetSelector=appearance.locator('button[data-entity-card-appearance-target]');
  await targetSelector.click();
  await page.locator('[data-ui-select-option][data-value="smoke-program-1"]').click();
  assert.equal(await appearance.locator('[name="entityCardAppearanceTarget"]').inputValue(),'smoke-program-1');
  assert.match(await appearance.locator('[data-card-preview]').textContent(),/Тестовый депозит 2/);
  const geometryOf=locator=>locator.evaluate(node=>({height:node.getBoundingClientRect().height,border:getComputedStyle(node).borderTopWidth}));
  const typeSelector=appearance.locator('button[data-entity-card-appearance-type]');
  const fieldSelector=appearance.locator('button[data-card-line-field]');
  const line=appearance.locator('[data-card-line-select="0"]');
  const format=appearance.locator('[data-card-tool="italic"]');
  assert.deepEqual(await geometryOf(typeSelector),{height:36,border:'1px'});
  for(const control of [targetSelector,fieldSelector,line,format])assert.deepEqual(await geometryOf(control),await geometryOf(typeSelector));
  assert.equal(await fieldSelector.locator('.ui-select__text').evaluate(node=>getComputedStyle(node).display),'flex');
  const sectionGaps = await appearance.evaluate(node => {
    const rect = selector => node.querySelector(selector).getBoundingClientRect();
    const gap = (above, below) => Math.round(rect(below).top - rect(above).bottom);
    return {
      header: gap('.entity-card-appearance-q__selectors', '.entity-card-editor__preview'),
      preview: gap('.entity-card-editor__preview', '.entity-card-editor__tabs'),
      tabs: gap('.entity-card-editor__tabs', '.entity-card-editor__section--placement'),
      placement: gap('.entity-card-editor__section--placement', '.entity-card-editor__section--data'),
      field: gap('.entity-card-editor__section--data', '.entity-card-editor__section--format'),
    };
  });
  assert.ok(sectionGaps.header >= 24, JSON.stringify(sectionGaps));
  for (const key of ['preview','tabs','placement','field']) {
    assert.equal(sectionGaps[key],24, key + ' must use the common View section gap');
  }
  assert.equal(await appearance.locator('[data-card-q-save]').isVisible(),false);
  await format.click();
  assert.equal(await appearance.locator('[data-v2-q-header] [data-card-q-save]').isVisible(),true);
  await format.click();
  assert.equal(await appearance.locator('[data-card-q-save]').isVisible(),false);
  await appearance.locator('button[data-card-line-field]').click({timeout:10000});
  const fieldOption=page.locator('.people-card-field-selector [data-ui-select-option][data-value="uei"]');
  await fieldOption.waitFor({timeout:10000});
  assert.match(await fieldOption.textContent(),/Код программы/);
  assert.equal(await fieldOption.locator('.ui-selector__option-main').evaluate(node=>getComputedStyle(node).display),'flex');
  await fieldOption.click();
  await appearance.locator('[data-v2-q-close]').click();
  await surface.locator('[data-program-add]').click({timeout:10000});
  await page.locator('[data-program-choice="deposit"]').click({timeout:10000});
  const create=page.locator('[data-deposit-program-form]');
  await create.waitFor({timeout:10000});
  assert.match(await create.textContent(),/Код/);
  assert.doesNotMatch(await create.textContent(),/UEI/);
  assert.equal(await create.locator('input[name="name"]').evaluate(node=>node.getBoundingClientRect().height),46,'Text input retains 46px');
  for(const selector of await create.locator('.ui-select__control:visible').all()){
    assert.equal(await selector.evaluate(node=>node.getBoundingClientRect().height),36,'Shared Desktop form selector is 36px');
  }
  await page.locator('.v2-layer--standard:has([data-deposit-program-form]) [data-v2-q-close]').click();
  await programs.locator('[data-deposit-program]').first().click();
  const programDetail=page.locator('.loyalty-deposit-program-z');
  await programDetail.locator('[data-deposit-program-toolbar]').waitFor({timeout:15000});
  assert.equal(await programDetail.locator('[data-deposit-program-settings]').count(),0,'Desktop program has no V source');
  for(const action of ['code','copy','fund','delete']) assert.equal(await programDetail.locator(`[data-deposit-program-action="${action}"]`).count(),1);
  assert.equal(await programDetail.locator('[data-deposit-program-visible]').count(),0,'Visibility is per issued card, not a Desktop toolbar switch');
  const programDelete=programDetail.locator('.v2-desktop-danger-footer [data-deposit-program-action="delete"]');
  assert.equal(await programDelete.count(),1,'Delete belongs to the single bottom danger footer');
  assert.equal(await programDelete.textContent(),'Удалить','Delete uses the approved text action');
  assert.equal(await programDetail.locator('[data-v2-z-header] [data-deposit-program-action="delete"]').count(),0,'No delete in the top toolbar');
  assert.equal(await programDetail.locator('[data-deposit-program-action="delete"]').getAttribute('aria-label'),'Удалить программу');
  assert.equal(await programDetail.locator('.v2-section__title').count(),0,'No duplicate issued deposits subtitle');
  const issuedHeaders=programDetail.locator('.ui-data-table th');
  assert.ok(await issuedHeaders.count(),'Synthetic issued deposit table exists');
  assert.equal(await issuedHeaders.first().evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(224, 214, 214)');
  assert.equal(await issuedHeaders.first().evaluate(node=>getComputedStyle(node).textTransform),'uppercase');
  assert.equal(await programDetail.locator('[data-deposit-row-visible]').count(),await programDetail.locator('.ui-data-table tbody tr').count());
  const depositCount=programDetail.locator('.ui-table-totals[data-table-totals-align="edges"] > [data-deposit-count]');
  assert.ok(await depositCount.evaluate(node=>['right','end'].includes(getComputedStyle(node).textAlign)));
  assert.equal(await depositCount.textContent(),'3 / 3','Issued / visible count');
  assert.equal(await programDetail.locator('[data-v2-z-header] [data-deposit-count],.v2-section__accessory [data-deposit-count]').count(),0);
  assert.ok(await depositCount.evaluate(node=>node.parentElement.nextElementSibling.matches('[data-v2-body-scrollport]')));
  const firstVisibility=programDetail.locator('[data-deposit-row-visible="smoke-issued-1"]');
  await firstVisibility.uncheck();
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='3 / 2');
  await firstVisibility.check();
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='3 / 3');
  assert.equal(await page.locator('[data-v2-q="true"]').count(),0,'Visibility does not open a Q');
  const debtStatus=programDetail.locator('[data-deposit-open-row="smoke-issued-debt"] .deposit-list-status');
  const futureStatus=programDetail.locator('[data-deposit-open-row="smoke-issued-future"] .deposit-list-status');
  assert.equal(await debtStatus.locator('span').first().textContent(),'Задолженность');
  assert.equal(await futureStatus.locator('span').first().textContent(),'К оплате');
  assert.match(await debtStatus.locator('.deposit-list-status__amount').textContent(),/30\s*000/);
  assert.ok(await debtStatus.locator('span').last().evaluate(node=>node.getBoundingClientRect().top>node.previousElementSibling.getBoundingClientRect().top),'Debt amount on a separate line');
  assert.equal(await programDetail.locator('[data-deposit-open-row="smoke-issued-1"] .deposit-list-status').textContent(),'Оплачено');
  await programDetail.locator('[data-deposit-open-row="smoke-issued-1"] [data-table-column="balance"]').click();
  const issuedQ=page.locator('.loyalty-deposit-instance-q');
  await issuedQ.locator('.entity-visual-card').waitFor({timeout:15000});
  await issuedQ.locator('[data-deposit-history-entry]').first().waitFor({timeout:10000});
  assert.equal(await issuedQ.locator('.v2-section__title').filter({hasText:'История'}).count(),1);
  assert.equal(await issuedQ.locator('[data-v2-q-header] .v2-q-title').textContent(),'Депозит','Desktop uses only the surface type as heading');
  await issuedQ.locator('[data-v2-q-close]').click();
  // Open the same issued deposit through the Mobile rendering path.
  await programDetail.locator('[data-h-back]').click();
  await page.setViewportSize({width:390,height:844});
  await programs.locator('[data-deposit-program]').first().click();
  const programMobileTools=programDetail.locator('[data-v2-z-header] [data-deposit-program-toolbar]');
  await programMobileTools.waitFor({state:'visible'});
  assert.equal(await programDetail.locator('[data-deposit-program-settings]').count(),0,'No floating program menu on iPhone');
  for(const action of ['copy','fund']) {
    const control=programMobileTools.locator(`[data-deposit-program-action="${action}"]`);
    assert.equal(await control.locator('svg').count(),1);
    assert.ok(await control.evaluate(node=>{const r=node.getBoundingClientRect();return Math.abs(r.width-36)<0.1&&Math.abs(r.height-36)<0.1;}),'Icon remains 36×36, allowing subpixel rounding');
  }
  assert.ok(await programDetail.locator('.ui-table-totals [data-deposit-program-visible]').isVisible());
  for(const viewport of [{width:320,height:568},{width:375,height:667},{width:390,height:844}]) {
    await page.setViewportSize(viewport);
    const geometry=await programDetail.evaluate(z=>{
      const rect=selector=>z.querySelector(selector).getBoundingClientRect().toJSON();
      const code=z.querySelector('[data-deposit-program-action="code"]');
      const style=getComputedStyle(code), range=document.createRange();
      range.selectNodeContents(code);
      const naturalWidth=range.getBoundingClientRect().width+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth);
      return {back:rect('[data-v2-z-dismiss]'),copy:rect('[data-deposit-program-action="copy"]'),code:rect('[data-deposit-program-action="code"]'),fund:rect('[data-deposit-program-action="fund"]'),remove:rect('[data-deposit-program-action="delete"]'),footer:rect('[data-z-footer-end]'),body:rect('[data-v2-z-body]'),layer:z.getBoundingClientRect().toJSON(),header:rect('[data-v2-z-header]'),check:rect('.ui-table-totals .ui-compact-check'),count:rect('[data-deposit-count]'),naturalWidth,subtitle:z.querySelectorAll('.v2-section__title').length};
    });
    const center=rect=>(rect.top+rect.bottom)/2;
    const {back,copy,code,fund,remove,footer,body,layer,naturalWidth,subtitle}=geometry;
    assert.ok(Math.max(...[back,copy,code,fund].map(center))-Math.min(...[back,copy,code,fund].map(center))<2 &&
      back.right<=copy.left&&copy.right<=code.left&&code.right<=fund.left&&
      Math.abs(code.width-naturalWidth)<2&&[code.height,copy.width,fund.width].every(size=>Math.abs(size-36)<0.1),
      'Mobile program: Back, copy, natural-width code and add on exactly one axis at '+viewport.width+': '+JSON.stringify(geometry));
    assert.ok(Math.abs(remove.right-footer.right)<2&&Math.abs(remove.right-body.right)<2&&
      remove.width<footer.width&&body.bottom<=footer.top+2&&Math.abs(layer.bottom-footer.bottom-parseFloat(await programDetail.evaluate(z=>getComputedStyle(z).paddingBottom)))<2,
      'Mobile program: separate bottom-right delete aligned to body at '+viewport.width+': '+JSON.stringify(geometry));
    assert.ok(geometry.header.height<=62&&Math.abs(footer.height-36)<0.1&&Math.abs(center(geometry.check)-center(geometry.count))<2&&geometry.check.right<=geometry.count.left,'No extra header/footer height or extra visibility row: '+JSON.stringify(geometry));
    assert.equal(subtitle,0,'No issued deposits subtitle on phone');
  }
  console.log('PASS: Mobile deposit program has one compact header row and bottom-right delete at 320, 375 and 390 CSS pixels; no subtitle');
  const mobileVisibility=programDetail.locator('[data-deposit-row-visible]');
  const master=programDetail.locator('[data-deposit-program-visible]');
  assert.equal(await mobileVisibility.count(),3);
  assert.equal(await master.isChecked(),true);
  await mobileVisibility.first().uncheck();
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='3 / 2');
  assert.equal(await master.evaluate(node=>node.indeterminate),true);
  assert.equal(await page.locator('.loyalty-deposit-instance-q').count(),0,'Visibility click does not open a deposit');
  await master.check();
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='3 / 3');
  await master.uncheck();
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='3 / 0');
  await mobileVisibility.first().check();
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='3 / 1');
  await master.check();
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='3 / 3');
  assert.ok(previewIssuedDeposits.every(item=>item.visibleToPersonOverride==null),'Master restores default even after individual override');
  console.log('PASS: Mobile individual visibility, mixed master, all/none and live counter are persisted without opening cards');

  const assertDepositEditorFooter=async (form,action,title)=>{
    const sheet=page.locator('.v2-layer--standard').filter({has:form});
    await action.waitFor({state:'visible'});
    const m=await sheet.evaluate(q=>{
      const rect=selector=>q.querySelector(selector).getBoundingClientRect().toJSON();
      return {title:q.querySelector('.v2-q-title').textContent,heading:rect('.v2-q-title'),back:rect('[data-v2-z-dismiss]'),footer:rect('[data-q-footer-end]'),button:rect('[data-q-footer-end] .ui-button'),body:rect('[data-v2-q-body]')};
    });
    const center=r=>(r.top+r.bottom)/2;
    assert.equal(m.title,title);
    assert.ok(Math.abs(center(m.heading)-center(m.back))<2&&m.heading.left>=m.back.right&&Math.abs(m.button.right-m.footer.right)<2&&m.button.width<m.footer.width/1.5&&Math.abs(m.footer.height-36)<0.1&&m.body.bottom<=m.footer.top+2,'Q heading beside Back, compact lower right action outside content: '+JSON.stringify(m));
  };
  await programMobileTools.locator('[data-deposit-program-action="code"]').click();
  const codeForm=page.locator('[data-deposit-code-form]');
  const codeSave=codeForm.locator('[type="submit"]');
  await codeForm.waitFor({state:'visible'});
  assert.equal(await codeSave.isVisible(),false,'Unchanged code has no Save');
  await codeForm.locator('[name="uei"]').fill('P001');
  await codeSave.waitFor({state:'visible'});
  assert.ok(await codeSave.evaluate(node=>{const a=node.getBoundingClientRect(),b=node.closest('.modal-actions').getBoundingClientRect();return Math.abs(a.right-b.right)<2&&a.width<b.width/1.5;}),'X Save at bottom right');
  await codeSave.click();
  await codeForm.waitFor({state:'detached'});
  await page.waitForFunction(()=>document.querySelector('[data-deposit-program-action="code"]')?.textContent==='P001');

  await programMobileTools.locator('[data-deposit-program-action="copy"]').click();
  const mobileCopy=page.locator('[data-deposit-program-form]');
  const copySave=page.locator('[data-deposit-program-save]');
  await mobileCopy.waitFor({state:'visible'});
  assert.equal(await copySave.isVisible(),false,'Unchanged copy has no Save');
  await mobileCopy.locator('[name="name"]').fill('Копия программы UI');
  assert.equal(await copySave.isVisible(),false,'Copy with missing code has no Save');
  await mobileCopy.locator('[name="programUei"]').fill('P002');
  await assertDepositEditorFooter(mobileCopy,copySave,'Создать копию');
  await copySave.click();
  await mobileCopy.waitFor({state:'detached'});
  assert.ok(previewDepositPrograms.some(program=>program.name==='Копия программы UI'),'Copy saved through actual form');

  await programMobileTools.locator('[data-deposit-program-action="fund"]').click();
  const mobileFund=page.locator('[data-deposit-fund-form]');
  const fundSave=page.locator('[data-deposit-fund-save]');
  await mobileFund.waitFor({state:'visible'});
  assert.equal(await fundSave.isVisible(),false,'Missing contact and wallet: no Fund');
  for(const [name,value] of [['personKey','smoke-deposit-form-person'],['walletId','smoke-wallet-0']]) {
    await mobileFund.locator('.ui-select').filter({has:page.locator('[name="'+name+'"]')}).locator('[data-ui-select-trigger]').click();
    if (name==='personKey') {
      const search=page.locator('[data-ui-selector-search]:visible');
      const contact=page.locator('[data-ui-select-option][data-value="'+value+'"]');
      await search.waitFor({state:'visible'});
      for(const query of ['dp01','КЛИЕНТ ОФОРМЛЕНИЯ']) {
        await search.fill(query);
        assert.ok(await contact.isVisible(),'Existing contact found by '+query);
      }
      await search.fill('несуществующий контакт');
      assert.equal(await contact.isVisible(),false,'Nonmatching contact hidden');
      assert.equal(await mobileFund.locator('[name="personKey"]').inputValue(),'','Searching never creates a contact');
      await search.fill('DP01');
      assert.ok(await contact.isVisible());
    }
    await page.locator('[data-ui-select-option][data-value="'+value+'"]').click();
  }
  await assertDepositEditorFooter(mobileFund,fundSave,'Оформить депозит');
  await fundSave.click();
  await mobileFund.waitFor({state:'detached'});
  assert.equal(previewFundingWrite?.person?.key,'smoke-deposit-form-person');
  assert.equal(previewFundingWrite?.walletId,'smoke-wallet-0');
  assert.equal(previewFundingWrite?.amount,10000);
  const fundedNotice=page.getByText('Депозит оформлен',{exact:true});
  await fundedNotice.waitFor({state:'visible'});
  await fundedNotice.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await page.waitForFunction(()=>document.querySelector('[data-deposit-count]')?.textContent==='4 / 4');
  console.log('PASS: Mobile code, copy and funding: correct footer readiness and actual saved result');
  const mobileProgramDelete=programDetail.locator('[data-deposit-program-action="delete"]');
  assert.ok(await mobileProgramDelete.isVisible());
  assert.equal(await programMobileTools.locator('[data-deposit-program-action="delete"]').count(),0);
  await mobileProgramDelete.click();
  const deleteProgramConfirm=page.locator('[data-cancel-program-delete]');
  await deleteProgramConfirm.waitFor({state:'visible'});
  await deleteProgramConfirm.click();
  await deleteProgramConfirm.waitFor({state:'detached'});
  console.log('PASS: Mobile deposit program uses approved header pictograms, code, visibility and separate confirmed deletion instead of legacy V');
  await programDetail.locator('[data-deposit-instance]').first().click();
  await issuedQ.locator('.entity-visual-card').waitFor({timeout:15000});
  await issuedQ.locator('[data-deposit-history-entry]').first().waitFor({timeout:10000});
  assert.equal(await issuedQ.locator('[data-deposit-card-history]').count(),0,'No second Mobile history Q');
  assert.equal(await issuedQ.locator('[data-deposit-instance-settings]').count(),0,'Mobile deposit has no floating V menu');
  const mobileDepositTools=issuedQ.locator('[data-v2-q-header] [data-deposit-mobile-tools]');
  const mobileDepositPayment=mobileDepositTools.locator('[data-deposit-desktop-payment]');
  assert.ok(await mobileDepositPayment.isVisible(),'The shared payment icon is in the upper Mobile Q row');
  assert.ok(await mobileDepositTools.locator('[data-deposit-desktop-visible]').isVisible(),'Mobile keeps the card visibility control');
  const mobileDepositDelete=issuedQ.locator(':scope > [data-q-footer-end] [data-deposit-instance-delete]');
  assert.ok(await mobileDepositDelete.isVisible(),'Delete stays apart at the bottom of the Q');
  assert.equal(await issuedQ.locator('[data-v2-q-header] .v2-q-title:visible').textContent(),'Депозит','Program name stays on the card');
  const mobileDepositGeometry=await issuedQ.evaluate(q=>{
    const rect=selector=>q.querySelector(selector)?.getBoundingClientRect().toJSON();
    return {back:rect('[data-v2-z-dismiss]'),title:rect('.v2-q-title'),payment:rect('[data-deposit-desktop-payment]'),
      visible:rect('[data-deposit-desktop-visible]'),remove:rect('[data-deposit-instance-delete]'),
      controls:rect('[data-q-control-row]'),footer:rect('.deposit-instance-footer'),body:rect('[data-v2-q-body]'),
      bottomInset:q.getBoundingClientRect().bottom-(rect('.deposit-instance-footer')?.bottom??0),
      sheetPaddingBottom:parseFloat(getComputedStyle(q).paddingBottom),
      footerStyles:['.deposit-instance-footer','[data-deposit-instance-delete]'].map(selector=>{
        const el=q.querySelector(selector),style=getComputedStyle(el);
        return {selector,display:style.display,justifyItems:style.justifyItems,justifySelf:style.justifySelf,marginInlineStart:style.marginInlineStart,marginInlineEnd:style.marginInlineEnd,style:el.getAttribute('style'),inQBody:Boolean(el.closest('[data-v2-q-body]'))};
      })};
  });
  const {back:depositBack,title:depositTitle,payment:depositPay,visible:depositVisible,remove:depositRemove,controls:depositControls,footer:depositFooter}=mobileDepositGeometry;
  assert.ok(Math.abs((depositTitle.top+depositTitle.bottom)-(depositBack.top+depositBack.bottom))<12 &&
    depositPay.top>=Math.max(depositBack.bottom,depositTitle.bottom) && depositVisible.right<depositPay.left &&
    Math.abs(depositVisible.top+depositVisible.height/2-depositPay.top-depositPay.height/2)<4 &&
    Math.abs(depositVisible.left-depositControls.left)<2 && Math.abs(depositPay.right-depositControls.right)<2 &&
    depositRemove.width<depositFooter.width/2 && Math.abs(depositRemove.right-depositFooter.right)<2 &&
    mobileDepositGeometry.body.bottom<=depositFooter.top+2 &&
    Math.abs(mobileDepositGeometry.bottomInset-mobileDepositGeometry.sheetPaddingBottom)<2,
    'Deposit title alongside Back, then left visibility and right payment; compact right-aligned Delete: '+JSON.stringify(mobileDepositGeometry));
  await mobileDepositDelete.click();
  const deleteDepositConfirmation=page.getByRole('alertdialog',{name:'Удалить карту',exact:true});
  await deleteDepositConfirmation.waitFor({state:'visible'});
  await deleteDepositConfirmation.locator('[data-cancel-deposit-delete]').click();
  await deleteDepositConfirmation.waitFor({state:'detached'});
  console.log('PASS: Mobile deposit Delete is pinned to the lower edge outside the history and opens its existing confirmation');
  await mobileDepositPayment.click();
  await page.locator('[data-deposit-desktop-operation="payment"]').click();
  const mobileDepositPaymentForm=page.locator('[data-deposit-payment-host] [data-deposit-payment-form]').first();
  await mobileDepositPaymentForm.waitFor({state:'visible'});
  const depositPaymentSave=mobileDepositPaymentForm.locator('[type="submit"]');
  assert.equal(await depositPaymentSave.isVisible(),false,'Unchanged deposit payment has no Save');
  await mobileDepositPaymentForm.locator('[name="amount"]').fill('9500');
  await depositPaymentSave.waitFor({state:'visible'});
  const loyaltyPaymentActionGeometry=await depositPaymentSave.evaluate(node=>{const a=node.getBoundingClientRect(),b=node.closest('[data-inline-editor-actions]').getBoundingClientRect(),f=node.closest('form').getBoundingClientRect();return {button:a.toJSON(),actions:b.toJSON(),form:f.toJSON(),position:getComputedStyle(node.closest('[data-inline-editor-actions]')).position,align:getComputedStyle(node).justifySelf,width:getComputedStyle(node).width};});
  assert.ok(Math.abs(loyaltyPaymentActionGeometry.button.right-loyaltyPaymentActionGeometry.form.right)<2&&loyaltyPaymentActionGeometry.button.width<loyaltyPaymentActionGeometry.form.width/1.5,'Compact right-aligned payment action: '+JSON.stringify(loyaltyPaymentActionGeometry));
  await mobileDepositPaymentForm.locator('[name="amount"]').fill('10000');
  assert.equal(await depositPaymentSave.isVisible(),false,'Reverted deposit payment has no Save');
  await mobileDepositPaymentForm.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await mobileDepositPaymentForm.waitFor({state:'detached'});
  await mobileDepositPayment.click();
  await page.locator('[data-deposit-desktop-operation="refund"]').click();
  const depositRefundForm=page.locator('[data-deposit-withdraw-form]');
  await depositRefundForm.waitFor({state:'visible'});
  const depositRefundAction=depositRefundForm.locator('[type="submit"]');
  assert.equal(await depositRefundAction.isVisible(),false,'Deposit refund needs wallet');
  await depositRefundForm.locator('.ui-select').filter({has:page.locator('[name="walletId"]')}).locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="smoke-wallet-0"]').click();
  await depositRefundAction.waitFor({state:'visible'});
  assert.ok(await depositRefundAction.evaluate(node=>{const a=node.getBoundingClientRect(),b=node.closest('.modal-actions').getBoundingClientRect();return Math.abs(a.right-b.right)<2&&a.width<b.width/1.5;}),'Compact right-aligned deposit refund action');
  await depositRefundForm.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await depositRefundForm.waitFor({state:'detached'});
  console.log('PASS: Deposit payment correction and refund have compact actions only after changes and valid input');
  assert.equal(await page.locator('[data-v2-q="true"]').count(),1,'One Mobile Q for card and history');
  await issuedQ.locator('[data-deposit-summary]').click();
  const summaryS=page.getByRole('dialog',{name:'Оформление депозита',exact:true});
  await summaryS.locator('[data-read-only-sheet]').waitFor({timeout:10000});
  assert.match(await summaryS.textContent(),/Тестовый клиент/);
  assert.equal(await page.locator('[data-v2-q="true"]').count(),1,'Card receipt does not create another Q');
  await summaryS.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await issuedQ.locator('[data-deposit-history-entry]').first().click();
  const historyS=page.getByRole('dialog',{name:'Внесение',exact:true});
  await historyS.locator('[data-read-only-sheet]').waitFor({timeout:10000});
  assert.match(await historyS.textContent(),/Кошелёк/);
  assert.doesNotMatch(await historyS.textContent(),/Связь с Журналом/);
  assert.equal(await historyS.locator('[data-deposit-history-correct]').count(),1,'Same funding correction action on Mobile');
  assert.equal(await page.locator('[data-v2-q="true"]').count(),1,'Operation receipt does not create another Q');
  await historyS.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await page.evaluate(()=>document.querySelector('.loyalty-deposit-instance-q')?.closest('[data-v2-layer]')?.v2Close?.());
  await page.evaluate(()=>document.querySelector('.loyalty-deposit-program-z')?.v2Close?.());
  // Actual anchored selector on Mobile. Keep repeated taps on the veil, not the underlying screen.
  // Mount a real shared selector via the existing app appearance action.
  const mobileView=page.locator('[data-deposit-desktop-view]').first();
  await mobileView.click();
  const mobileAppearance=page.getByRole('dialog',{name:'Вид',exact:true});
  await mobileAppearance.waitFor({timeout:10000});
  const mobileSelect=mobileAppearance.locator('[data-ui-select-trigger]').first();
  await mobileSelect.click();
  const anchored=page.locator('.v2-layer-portal.is-anchored').last();
  await anchored.locator('[data-ui-selector]').waitFor({timeout:10000});
  const point=await anchored.evaluate(portal=>{
    const veil=portal.querySelector('[data-v2-layer]'),sheet=veil.querySelector('.v2-layer');
    const r=veil.getBoundingClientRect(),s=sheet.getBoundingClientRect();
    const points=[{x:r.left+12,y:r.top+100},{x:r.right-12,y:r.bottom-32},{x:r.left+12,y:r.bottom-32}];
    const p=points.find(p=>document.elementFromPoint(p.x,p.y)===veil && !(p.x>=s.left&&p.x<=s.right&&p.y>=s.top&&p.y<=s.bottom));
    return {p,bg:getComputedStyle(veil).backgroundColor};
  });
  assert.ok(point.p,'Veil has a real outside hit area');
  assert.notEqual(point.bg,'rgba(0, 0, 0, 0)','Anchored veil visibly dims background');
  await page.evaluate(()=>{
    window.__veilBackgroundHits=0;
    window.__veilHitProbe=e=>{if(!e.target.closest('[data-v2-layer]')||e.target.closest('[data-v2-q="true"]'))window.__veilBackgroundHits++;};
    document.addEventListener('click',window.__veilHitProbe);
  });
  await page.mouse.click(point.p.x,point.p.y);
  await anchored.locator('.is-veil-settling').waitFor({state:'attached'});
  await page.mouse.click(point.p.x,point.p.y);
  await page.mouse.click(point.p.x,point.p.y);
  assert.equal(await page.evaluate(()=>window.__veilBackgroundHits),0,'Repeated dismissal clicks never reach underlying Q');
  await anchored.waitFor({state:'detached',timeout:3000});
  assert.equal(await mobileAppearance.isVisible(),true,'Underlying Q remains open');
  await page.evaluate(()=>{document.removeEventListener('click',window.__veilHitProbe);delete window.__veilHitProbe;delete window.__veilBackgroundHits;});
  await mobileAppearance.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  console.log('PASS: Mobile anchored selector dims background and absorbs repeated outside clicks');
  await page.setViewportSize({width:1024,height:768});
  await programs.locator('[data-deposit-program]').first().click();
  await programDetail.locator('[data-deposit-program-toolbar]').waitFor({timeout:15000});
  await programDetail.locator('[data-deposit-program-action="copy"]').click();
  const copyForm=page.locator('[data-deposit-program-form]');
  await copyForm.waitFor({timeout:10000});
  assert.equal(await copyForm.locator('input[name="name"]').evaluate(node=>node.getBoundingClientRect().height),46);
  for(const selector of await copyForm.locator('.ui-select__control:visible').all()){
    assert.equal(await selector.evaluate(node=>node.getBoundingClientRect().height),36,'Copy uses the shared selector height');
  }
  await page.locator('.v2-layer--standard:has([data-deposit-program-form]) [data-v2-q-close]').click();
  await programDetail.locator('[data-h-back]').click();
  const rail=programs.locator('[data-entity-card-rail]');
  await page.waitForFunction(()=>document.querySelector('[data-loyalty-program-section="deposit"] [data-loyalty-rail-next]')?.disabled===false);
  assert.equal(await rail.evaluate(node=>node.scrollWidth>node.clientWidth),true,'Deposit cards overflow horizontally');
  await programs.locator('[data-loyalty-rail-next]').click({timeout:10000});
  await page.waitForFunction(()=>document.querySelector('[data-loyalty-program-section="deposit"] [data-entity-card-rail]')?.scrollLeft>0);
  // Actual click out of the formerly hanging section, not a forced DOM event.
  await shell.locator('[data-v2-secondary-item="personal-account"]').click({timeout:10000});
  await surface.locator('[data-personal-account-person]').first().waitFor({timeout:15000});
  assert.equal(await surface.locator('[data-personal-account-person]').count(),1,'Paid-off account with history remains visible');
  assert.equal(await surface.locator('[data-personal-account-audit]').count(),0,'Technical reconciliation is not an operator action');
  assert.equal(await surface.locator('[data-personal-account-row-visible]').count(),1,'Per-account visibility control');
  await surface.locator('[data-personal-account-open-row] [data-table-column="balance"]').click();
  const personalQ=page.locator('.loyalty-personal-account-q');
  const personalTools=personalQ.locator('[data-personal-account-desktop-tools]');
  await personalTools.waitFor({timeout:10000});
  assert.equal(await personalQ.locator('[data-v2-q-header] .v2-q-title').textContent(),'Личный счёт','Desktop account heading does not duplicate the client name');
  const accountHeading=personalQ.locator('.desktop-q-heading');
  const helpButton=personalTools.locator('[data-personal-account-info]');
  assert.equal(await helpButton.count(),1,'One help symbol in action row');
  assert.equal(await accountHeading.locator('[data-personal-account-fund]').count(),1,'Top-up in title row');
  assert.equal(await personalTools.locator('[data-personal-account-q-visible]').count(),1,'Visibility in action row');
  assert.equal(await personalTools.locator('[data-personal-account-limit] svg circle').count(),3,'Standard ellipsis glyph');
  assert.equal(await helpButton.evaluate(node=>getComputedStyle(node).borderTopWidth),'0px','Unframed information symbol');
  assert.equal(await helpButton.evaluate(node=>getComputedStyle(node).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.ok(await personalTools.evaluate(row=>{
    const v=row.querySelector('.ui-compact-check').getBoundingClientRect();
    const i=row.querySelector('[data-personal-account-info]').getBoundingClientRect();
    const m=row.querySelector('[data-personal-account-limit]').getBoundingClientRect();
    const r=row.getBoundingClientRect();
    return Math.abs(v.left-r.left)<2&&v.right<=i.left&&i.right<=m.left&&Math.abs(m.right-r.right)<2&&Math.abs((v.top+v.bottom)-(m.top+m.bottom))<2&&Math.abs((i.top+i.bottom)-(m.top+m.bottom))<2;
  }),'Checkbox left, i and ellipsis right, same row');
  await helpButton.click();
  const accountHelp=page.getByRole('dialog',{name:'Как работает Личный счёт',exact:true});
  await accountHelp.waitFor({timeout:10000});
  assert.equal(await accountHelp.evaluate(node=>node.closest('[data-v2-layer]')?.dataset.v2LayerKind),'technical');
  assert.equal(await accountHelp.locator('.modal-title h2').textContent(),'Как работает Личный счёт');
  assert.match(await accountHelp.textContent(),/Пополнение и оплата/);
  assert.match(await accountHelp.textContent(),/Долг за обслуживание/);
  assert.equal(await accountHelp.locator('form,input,textarea,select').count(),0,'Read-only help');
  await accountHelp.getByRole('button',{name:'Закрыть'}).click();
  await accountHelp.waitFor({state:'detached'});
  assert.equal(await personalQ.isVisible(),true,'Closing help preserves account Q');
  assert.ok(await personalTools.locator('[data-personal-account-limit]').evaluate(node=>parseFloat(getComputedStyle(node).borderTopWidth)>0),'Standard outline menu');
  assert.equal(await personalTools.locator('[data-personal-account-withdraw]').count(),0,'Refund never in header');
  assert.equal(await personalQ.locator('[data-personal-account-withdraw]').count(),0,'Zero balance has no refund action');
  assert.equal(await personalQ.locator('[data-personal-account-summary]').count(),1,'Saved visual card in account Q');
  assert.equal(await personalQ.locator('.v2-section__title').filter({hasText:'Задолженности'}).count(),0,'No empty debt section');
  await personalQ.locator('[data-personal-account-summary]').click();
  const accountSummary=page.getByRole('dialog',{name:'Личный счёт',exact:true}).filter({has:page.locator('.read-only-sheet')});
  await accountSummary.locator('.read-only-sheet').waitFor({timeout:10000});
  await accountSummary.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  assert.equal(await personalQ.locator('[data-personal-account-actions]').count(),0,'Desktop Q has no V');
  await personalTools.locator('[data-personal-account-limit]').click();
  await page.locator('[data-personal-account-settings-form]').waitFor({timeout:10000});
  const accountSettings=page.locator('[data-personal-account-settings-form]');
  assert.equal(await accountSettings.locator('[data-personal-account-info]').count(),0,'No help hidden inside settings');
  const assertCompactAccountAction=async form=>{
    const action=form.locator('button[type="submit"]');
    await action.waitFor({state:'visible'});
    assert.ok(await action.evaluate(node=>{const a=node.getBoundingClientRect(),b=node.closest('.modal-actions').getBoundingClientRect();return Math.abs(a.right-b.right)<2&&a.width<b.width/1.5;}),'Compact right-aligned X action');
  };
  assert.equal(await accountSettings.locator('button[type="submit"]').isVisible(),false,'Unchanged limit has no Save');
  await accountSettings.locator('[name="spendLimitPercent"]').fill('75');
  await assertCompactAccountAction(accountSettings);
  await accountSettings.locator('[name="spendLimitPercent"]').fill('100');
  assert.equal(await accountSettings.locator('button[type="submit"]').isVisible(),false,'Restored limit hides Save');
  await accountSettings.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await accountHeading.locator('[data-personal-account-fund]').click();
  await page.locator('[data-personal-account-money-form]').waitFor({timeout:10000});
  await page.locator('[data-personal-account-money-form]').evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await personalQ.locator('[data-v2-q-close]').click();
  await shell.locator('[data-v2-root-item="journal"]').click({timeout:10000});
  await page.waitForFunction(()=>document.querySelector('.v2-app--workspace')?.dataset.v2DesktopSurface==='journal');
  console.log('PASS: tablet-sized loyalty cards render, overflow controls work, personal-account table and navigation remain responsive');
  const assets=await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname));
  assert.ok(assets.some(p=>p.startsWith('/assets/')&&p.endsWith('.js')));
  assert.ok(!assets.some(p=>p==='/professional.js'||p==='/professional/workspace.js'||p.startsWith('/core/')));
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS: authenticated workspace shell rendered with synthetic account; no raw module requests');
  depositEditorFixture=false;
  // Run schedule mutations after unrelated regression scenarios, with a fresh
  // synthetic fixture, so mutation-driven hydration cannot affect their data.
  journalWorkplaces=journalWorkplaceFixture;
  journalTestPeople=[
    {key:'smoke-picker-b',name:'Борис',uei:'R002',phones:['+79995550002']},
    {key:'smoke-picker-a',name:'Анна',uei:'R001',phones:[]},
    {key:'smoke-picker-v',name:'Вера',phones:[]},
  ];
  journalDays=[{date:'2026-01-05',workplaceId:'smoke-day-a',from:'09:00',to:'12:00'},{date:'2026-01-07',workplaceId:'smoke-day-b',from:'10:00',to:'13:00'},{date:'2026-01-12',workplaceId:'smoke-day-a',from:'06:00',to:'23:00'}];
  journalTestProcedures=[{id:'smoke-journal-service',name:'Тестовая услуга записи',duration:30,cost:1000,workplaces:[{workplaceId:'smoke-day-b'}]},{id:'smoke-airtouch',name:'Тестовая сложная окраска',duration:0,cost:10000,workplaces:[]}];
  await page.setViewportSize({width:1280,height:900});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await shell.waitFor({state:'visible'});
  await shell.locator('[data-v2-fe]').waitFor({state:'visible'});
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('[data-journal-mobile-workplaces]')&& !document.querySelector('[data-v2-app]')?.classList.contains('has-v2-modal'));
  // Journal toolbar and anchored day schedule picker; synthetic account only.
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  const journalTools=shell.locator('[data-journal-mobile-actions]');
  await journalTools.waitFor({state:'visible'});
  assert.equal(await shell.locator('[data-journal-settings]').count(),0,'Mobile Journal no longer uses V');
  assert.equal(await journalTools.locator('button').count(),4);
  for(const size of await journalTools.locator('button').evaluateAll(nodes=>nodes.map(n=>[n.getBoundingClientRect().width,n.getBoundingClientRect().height]))) assert.deepEqual(size,[36,36]);
  const openJournalPicker=async()=>{
    await journalTools.locator('[data-journal-mobile-workplaces]').click();
    const popup=shell.locator('.journal-workplace-popup');
    await popup.waitFor({state:'visible'});
    assert.equal(await popup.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true,'Workplace opens beside icon, not a bottom sheet');
    return popup;
  };
  const mobilePager=page.locator('[data-journal-mobile-day-pager]');
  const mobileDayMetrics=shell.locator('.v2-header__title-subtitle');
  const assertMobileDayMetrics=async(expected)=>{
    const actual=(await mobileDayMetrics.innerText()).split('\n').map(line=>line.replace(/\s+/g,' ').trim()).join('\n');
    assert.match(actual,expected);
    const layout=await mobileDayMetrics.evaluate(node=>{
      const subtitle=node.getBoundingClientRect();
      const header=node.closest('[data-v2-header]').getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents(node);
      const lines=new Set([...range.getClientRects()].filter(rect=>rect.width>0).map(rect=>Math.round(rect.top))).size;
      return {scroll:node.scrollWidth,width:node.clientWidth,bottom:subtitle.bottom,headerBottom:header.bottom,lines};
    });
    assert.ok(layout.lines===2&&layout.scroll<=layout.width+1&&layout.bottom<=layout.headerBottom+1,'Both fixed metric rows fit the mobile H subtitle: '+JSON.stringify(layout));
  };
  const mobileSpace=mobilePager.locator('[data-journal-mobile-day-current]');
  const previousSpace=mobilePager.locator('[data-journal-workplace-step="-1"]');
  const nextSpace=mobilePager.locator('[data-journal-workplace-step="1"]');
  const closeJournalPicker=async popup=>{
    await popup.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await popup.waitFor({state:'detached'});
  };
  const goToMobileDaySpace=async id=>{
    if(await mobileSpace.getAttribute('data-journal-mobile-day-current')===id)return;
    const popup=await openJournalPicker();
    const check=popup.locator('[data-journal-workplace-visible="'+id+'"]');
    if(!(await check.isChecked())){
      await check.click();
      await popup.waitFor({state:'detached'});
    }else await closeJournalPicker(popup);
    while(await previousSpace.count()&&await previousSpace.isEnabled()) await previousSpace.click();
    while(await mobileSpace.getAttribute('data-journal-mobile-day-current')!==id&&await nextSpace.count()&&await nextSpace.isEnabled())await nextSpace.click();
    assert.equal(await mobileSpace.getAttribute('data-journal-mobile-day-current'),id);
  };
  let journalPicker=await openJournalPicker();
  const dayA='[data-journal-workplace-visible="smoke-day-a"]',dayB='[data-journal-workplace-visible="smoke-day-b"]';
  assert.equal(await journalPicker.locator(dayA).isChecked(),true);
  assert.equal(await journalPicker.locator(dayB).isChecked(),false);
  assert.match(await journalPicker.innerText(),/Выходной/);
  assert.equal(await journalPicker.locator('[data-journal-workplace-schedule]').count(),0,'House controls visibility, not schedule');
  assert.equal(await mobilePager.locator('button').count(),0,'No arrows for one space');
  const phoneScheduleBefore=JSON.stringify(journalDays);
  await journalPicker.locator(dayB).click();
  await journalPicker.waitFor({state:'detached'});
  assert.equal(await mobileSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-a','Adding a page does not navigate there');
  assert.match(await mobileSpace.innerText(),/1\/2/);
  await assertMobileDayMetrics(/^3 ч \/ 0 мин \| 0 зп \/ 0 пр\n0 р\. \/ 0 р\.$/);
  assert.equal(await previousSpace.isDisabled(),true);
  const mobileDate=page.locator('[data-journal-period-navigation]');
  const phoneDateBefore=await mobileDate.innerText();
  await nextSpace.click();
  assert.match(await page.locator('[data-journal-timeline-host]').innerText(),/Выходной день/);
  assert.match(await mobileSpace.innerText(),/2\/2/);
  await assertMobileDayMetrics(/^0 мин \/ 0 мин \| 0 зп \/ 0 пр\n0 р\. \/ 0 р\.$/);
  assert.equal(await nextSpace.isDisabled(),true);
  const swipe=async (dx,dy)=>{
    const target=page.locator('[data-journal-timeline-host]');
    await target.evaluate((node,{dx,dy})=>{
      const options={bubbles:true,pointerType:'touch',pointerId:71,isPrimary:true};
      node.dispatchEvent(new PointerEvent('pointerdown',{...options,clientX:130,clientY:100}));
      node.dispatchEvent(new PointerEvent('pointermove',{...options,clientX:130+dx,clientY:100+dy}));
      node.dispatchEvent(new PointerEvent('pointerup',{...options,clientX:130+dx,clientY:100+dy}));
    },{dx,dy});
  };
  await swipe(90,4);
  assert.equal(await mobileSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-b','The workspace pager never handles a swipe');
  assert.equal(await page.locator('[data-journal-timeline-host][data-v2-layer-gesture-ignore]').count(),0,'The timeline does not claim the standard Z gesture');
  await previousSpace.click();
  assert.equal(await mobileSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-a','The bottom arrow changes the visible space');
  assert.equal(await mobileDate.innerText(),phoneDateBefore);
  assert.equal(JSON.stringify(journalDays),phoneScheduleBefore,'Choosing and paging never writes WorkPlan');
  await mobileEdge.waitFor({state:'visible'});
  const journalEdge=await mobileEdge.boundingBox();
  const journalEdgeX=journalEdge.x+Math.min(8,journalEdge.width/2);
  const journalEdgeY=journalEdge.y+journalEdge.height/2;
  await page.mouse.move(journalEdgeX,journalEdgeY);
  await page.mouse.down();
  await page.mouse.move(journalEdgeX+Math.min(240,390-journalEdgeX-12),journalEdgeY,{steps:12});
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('[data-v2-app]').classList.contains('is-deck-open'));
  await shell.locator('[data-v2-root-item="inventory"]').click();
  await shell.locator('[data-v2-secondary-item="stock"]').click();
  await stockBrand.waitFor({state:'visible'});
  await page.evaluate(()=>{location.hash='journal';});
  await mobilePager.waitFor({state:'visible'});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await mobilePager.waitFor({state:'visible'});
  journalPicker=await openJournalPicker();
  assert.equal(await journalPicker.locator(dayB).isChecked(),true,'A selected off-day space is restored after leaving and reopening the Journal');
  await closeJournalPicker(journalPicker);
  assert.match(await mobileSpace.innerText(),/1\/2/);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,12,12)}})));
  const pinnedMobilePager=await mobilePager.evaluate(async nav=>{
    const scroller=nav.previousElementSibling;
    const timeline=scroller.querySelector('[data-journal-timeline-host]');
    const before=[nav.getBoundingClientRect().top,timeline.getBoundingClientRect().top];
    scroller.scrollTop=160;
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const after=[nav.getBoundingClientRect().top,timeline.getBoundingClientRect().top];
    const out={inBody:!nav.closest('[data-v2-z-header]'),navY:after[0]-before[0],gridY:after[1]-before[1],
      scroll:scroller.scrollTop,bottom:nav.getBoundingClientRect().bottom,viewport:window.innerHeight};
    scroller.scrollTop=0;
    return out;
  });
  assert.ok(pinnedMobilePager.inBody&&pinnedMobilePager.bottom<=pinnedMobilePager.viewport
    &&pinnedMobilePager.scroll>100&&Math.abs(pinnedMobilePager.navY)<1
    &&Math.abs(pinnedMobilePager.gridY+pinnedMobilePager.scroll)<1,JSON.stringify(pinnedMobilePager));
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,7,12)}})));
  assert.match(await mobileSpace.innerText(),/2\/2/,'A working space earlier in the pager outranks an off-day space from the catalog');
  await previousSpace.click();
  assert.equal(await mobileSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-b');
  assert.match(await mobileSpace.innerText(),/1\/2/);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  assert.equal(await journalTools.locator('[data-journal-mobile-time]').isEnabled(),true);
  assert.equal(await page.locator('[data-journal-day-columns]').count(),0,'Mobile uses the real single workplace grid');
  assert.equal(await page.locator('[data-time-slot-from="09:00"]').getAttribute('data-time-slot-to'),'09:30','Mobile keeps half-hour slots');
  assert.equal(await journalTools.locator('[data-journal-mobile-report]').isEnabled(),true,'A scheduled empty shift has a Z report');
  await journalTools.locator('[data-journal-mobile-report]').click();
  const singleReport=page.locator('.modal--top [data-read-only-sheet]');
  await singleReport.waitFor({state:'visible'});
  assert.equal(await singleReport.locator('.read-only-sheet__group').count(),1,'One workplace has no duplicate grand total');
  assert.match(await singleReport.innerText(),/Тестовое пространство A/);
  assert.doesNotMatch(await singleReport.innerText(),/Итого/);
  await singleReport.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await singleReport.waitFor({state:'detached'});
  const clock=journalTools.locator('[data-journal-mobile-time]');
  await clock.click();
  const range=page.locator('.modal--time-range-sheet');
  await range.waitFor({state:'visible'});
  assert.equal(await range.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true,'Clock opens compact range beside its icon');
  const clockBox=await clock.boundingBox(),rangeBox=await range.boundingBox();
  assert.ok(rangeBox.width<=240.5&&rangeBox.y>=clockBox.y+clockBox.height-1,'Range is compact and anchored below clock');
  assert.equal(await range.locator('[name="dayWorkplaceFrom"]').inputValue(),'09:00');
  assert.equal(await range.locator('[name="dayWorkplaceTo"]').inputValue(),'12:00');
  const timeButtons=range.locator('[data-time-open]');
  assert.deepEqual(await timeButtons.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).borderTopLeftRadius)),[dateControlRadius,dateControlRadius],'Both time selectors use the same rounded appearance as date');
  assert.equal(await timeButtons.locator('.ui-select__chevron').count(),2);
  await timeButtons.first().click();
  const wheel=page.locator('.modal--time-picker-sheet');
  await wheel.waitFor({state:'visible'});
  assert.equal(await wheel.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true,'Shared time wheel opens beside time field');
  await wheel.locator('[data-time-save]').click();
  await wheel.waitFor({state:'detached'});
  assert.equal(await timeButtons.first().locator('.ui-select__chevron').count(),1,'Saving time preserves the selector appearance');
  assert.equal(await timeButtons.first().locator('[data-time-visible]').innerText(),await range.locator('[name="dayWorkplaceFrom"]').inputValue(),'Displayed and stored times stay synchronized');
  await range.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await range.waitFor({state:'detached'});
  console.log('PASS: clock opens compact existing range and shared anchored TimePicker');
  const actionMenu=page.locator('.journal-create-popup');
  const actionButton=journalTools.locator('[data-journal-create-menu]');
  assert.equal(await journalTools.locator('button').last().getAttribute('data-journal-create-menu'),'');
  assert.equal(await actionButton.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(47, 51, 56)');
  assert.equal(await journalTools.locator('[data-journal-mobile-workplaces]').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 255, 255)','Workspace switcher is white, not a primary H action');
  const openActions=async()=>{
    await actionButton.click();
    await actionMenu.waitFor({state:'visible'});
    assert.equal(await actionMenu.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true);
  };
  await openActions();
  assert.deepEqual(await actionMenu.locator('button').allTextContents(),['Продажа','Запись','Заметки','События']);
  const standaloneSale=actionMenu.locator('[data-journal-create-action="sale"]');
  assert.equal(await standaloneSale.isEnabled(),true,'Sale opens the shared product selector');
  quickSaleUiFixture=true;
  await standaloneSale.click();
  const saleWorkplace=page.locator('.journal-create-popup [data-journal-create-action="smoke-day-a"]');
  if(await saleWorkplace.isVisible())await saleWorkplace.click();
  const sale=page.locator('.sale-x');
  await sale.waitFor({state:'visible'});
  assert.equal(await sale.locator('[data-sale-save]').innerText(),'Применить');
  assert.equal(await sale.locator('[data-sale-client] input[name="salePerson"]').inputValue(),'');
  assert.match(await sale.locator('[data-sale-client]').innerText(),/Без клиента/);
  const product=()=>sale.locator('[data-sale-products] [data-ui-select-trigger]').first();
  const choose=async()=>{
    await product().click();
    await page.locator('[data-ui-select-option]').filter({hasText:'Тестовый шампунь'}).click();
  };
  await choose();
  const selectedRow=sale.locator('tbody tr:has([data-sale-remove-row])').first();
  await selectedRow.locator('[data-sale-quantity-row]').fill('2');
  assert.equal(await selectedRow.locator('[data-sale-quantity-row]').inputValue(),'2');
  await selectedRow.locator('[data-sale-remove-row]').click();
  assert.equal(await sale.locator('[data-sale-save]').isDisabled(),true);
  await choose();
  await sale.locator('tbody tr').first().locator('[data-sale-quantity-row]').fill('2');
  await sale.locator('[data-sale-save]').click();
  const payment=page.locator('[data-standalone-sale-lines]').locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," compact-form ")]');
  await payment.waitFor({state:'visible',timeout:8000}).catch(async cause=>{
    const visibleModal = await sale.count();
    const details = await page.evaluate(()=>({origin:location.origin, secure:isSecureContext,
      nativeUuid:typeof globalThis.crypto?.randomUUID, cryptoRandom:typeof globalThis.crypto?.getRandomValues,
      saleError:document.querySelector('[data-sale-error]')?.textContent,
      activeLayers:[...document.querySelectorAll('[data-v2-layer] .v2-layer')].map(node=>node.getAttribute('aria-label'))}));
    throw new Error('Standalone sale payment failed to open: '+JSON.stringify({visibleModal, details, errors}),{cause});
  });
  assert.match(await payment.locator('[data-standalone-sale-lines]').innerText(),/Тестовый шампунь · 2 шт/);
  assert.equal(await payment.locator('[data-standalone-sale-pay]').isDisabled(),true,'No test write without connected sale API');
  await payment.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await payment.waitFor({state:'detached'});
  assert.equal(await page.locator('[data-record-creation-flow]').count(),0,'No artificial Journal visit');
  await sale.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await sale.waitFor({state:'detached'});
  quickSaleUiFixture=false;
  await openActions();
  await actionMenu.locator('[data-journal-create-action="note"]').click();
  const noteForm=page.locator('[data-professional-note-create]');
  await noteForm.waitFor({state:'visible'});
  const checkJournalSelectors = async form => {
    const color=form.locator('[data-color-open]');
    const times=form.locator('[data-time-open]');
    const date=form.locator('[data-date-picker-open]');
    assert.equal(await color.getAttribute('aria-label'),'Цвет');
    assert.doesNotMatch(await color.innerText(),/Выбор цвета/);
    const [day,swatch,from,to]=await Promise.all([date,color,times.first(),times.last()].map(control=>control.boundingBox()));
    assert.ok(swatch.x+swatch.width<=day.x && Math.abs(swatch.y-day.y)<1
      && day.y+day.height<=from.y && from.x+from.width<=to.x && Math.abs(from.y-to.y)<1,'Color and Date above; From and To together below');
    assert.equal(await date.getAttribute('aria-label'),'Дата');
    assert.equal(await date.locator('..').locator(':scope > span').count(),0,'No duplicate Date label');
    assert.equal(await color.evaluate(node=>getComputedStyle(node).borderRadius),await times.first().evaluate(node=>getComputedStyle(node).borderRadius));
  };
  await checkJournalSelectors(noteForm);
  assert.equal(await noteForm.locator('[data-date-picker-open] .ui-select__value').innerText(),'Дата');
  assert.equal(await noteForm.locator('[data-color-value]').inputValue(),'#CFC3FF');
  const noteColor=noteForm.locator('[data-color-open]');
  await noteColor.click();
  const notePalette=page.locator('.v2-layer-portal.is-anchored .modal--color-dropdown');
  await notePalette.waitFor({state:'visible'});
  assert.equal(await notePalette.evaluate(node=>getComputedStyle(node.parentElement).backgroundColor),'rgba(0, 0, 0, 0)');
  const noteColorOption=notePalette.locator('[data-color-option]').first();
  const noteHex=await noteColorOption.getAttribute('data-color-option');
  await noteColorOption.click();
  assert.equal(await noteForm.locator('[data-color-value]').inputValue(),noteHex);
  assert.equal(await noteColor.getAttribute('aria-expanded'),'false');
  await noteForm.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await noteForm.waitFor({state:'detached'});
  await openActions();
  await actionMenu.locator('[data-journal-create-action="event"]').click();
  const eventForm=page.locator('[data-v2-layer-kind="bottom"][data-v2-x-role="editor"] [data-event-create-form]');
  await eventForm.waitFor({state:'visible'});
  await eventForm.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await eventForm.waitFor({state:'detached'});
  await openActions();
  await actionMenu.locator('[data-journal-create-action="record"]').click();
  const directRecord=page.locator('[data-record-creation-flow]');
  await directRecord.waitFor({state:'visible'});
  await directRecord.locator('[data-records-workplace="smoke-day-b"]').click();
  await directRecord.locator('[data-records-procedure="smoke-journal-service"]').click();
  await page.locator('[name="recordCreationAddChoice"]').locator('..').locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="price"]').click();
  await page.locator('[data-records-price="smoke-airtouch"]').click();
  await page.locator('[data-records-price-add]').click();
  const addedProcedure=directRecord.locator('[data-records-procedure="smoke-airtouch"]');
  await addedProcedure.waitFor({state:'visible'});
  assert.equal(await addedProcedure.getAttribute('aria-pressed'),'true','Added price-list item is selected after ACK');
  assert.equal(await directRecord.locator('[data-records-procedure="smoke-journal-service"]').getAttribute('aria-pressed'),'true');
  assert.equal(await directRecord.locator('[data-records-procedures-next]').isDisabled(),true,'Zero duration cannot create a record');
  const missingDuration=directRecord.locator('[data-records-missing-duration] [data-duration-picker]');
  await missingDuration.locator('[data-duration-open]').click();
  const durationWheel=page.locator('.modal--duration-picker-popover');
  await durationWheel.waitFor({state:'visible'});
  assert.equal(await durationWheel.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true);
  await page.waitForTimeout(100);
  await durationWheel.evaluate(node=>{for(const [type,value] of [['duration-hours',1],['duration-minutes',30]]){const item=node.querySelector('[data-time-wheel-type="'+type+'"][data-value="'+value+'"][data-cycle="2"]');const viewport=item.closest('.time-wheel__viewport');viewport.scrollTop=item.offsetTop-(viewport.clientHeight-item.offsetHeight)/2;}});
  await page.waitForFunction(()=>{const root=document.querySelector('.modal--duration-picker-popover');return root?.querySelector('[data-time-wheel-type="duration-hours"].is-selected')?.dataset.value==='1'&&root?.querySelector('[data-time-wheel-type="duration-minutes"].is-selected')?.dataset.value==='30';});
  await durationWheel.locator('[data-duration-save]').click();
  await durationWheel.waitFor({state:'detached'});
  assert.equal(await missingDuration.locator('[data-duration-value]').inputValue(),'90');
  assert.match(await addedProcedure.innerText(),/1 ч 30 мин/);
  await directRecord.locator('[data-records-procedures-next]').click();
  const bookingCalendar=directRecord.locator('[data-records-calendar]');
  await bookingCalendar.waitFor({state:'visible'});
  for(let i=0;i<12&&!(await bookingCalendar.locator('[data-calendar-date="2026-01-07"][data-calendar-current-month="true"]').count());i++)await bookingCalendar.locator('[data-calendar-prev]').click();
  await bookingCalendar.locator('[data-calendar-date="2026-01-07"][data-calendar-current-month="true"]:not(:disabled)').click();
  await directRecord.locator('[data-records-time]:not(:disabled)').first().waitFor({state:'visible'});
  console.log('PASS: independent full Record flow can select another workplace and date without navigating Journal');
  await directRecord.locator('[data-records-time]:not(:disabled)').first().click();
  const personQuery=directRecord.locator('[data-records-person-query]');
  await personQuery.waitFor({state:'visible'});
  const personSearch=personQuery.locator('[data-records-person-search]');
  const personFilter=personQuery.locator('[data-records-person-filter]');
  const personSort=personQuery.locator('[data-records-person-sort]');
  assert.equal(await personSearch.getAttribute('placeholder'),'Поиск по имени или коду');
  const [searchBox,filterBox,sortBox]=await Promise.all([personSearch,personFilter,personSort].map(control=>control.boundingBox()));
  assert.ok(searchBox.x+searchBox.width<=filterBox.x&&filterBox.x+filterBox.width<=sortBox.x
    &&Math.abs(searchBox.y+searchBox.height/2-sortBox.y-sortBox.height/2)<2,'Search, Filter, Sort appear in one row in that order');
  const personOrder=()=>directRecord.locator('[data-records-person]').evaluateAll(nodes=>nodes.map(node=>node.dataset.recordsPerson));
  await personSearch.fill('R002');
  assert.deepEqual(await personOrder(),['smoke-picker-b']);
  await personSearch.fill('Борис R002');
  assert.deepEqual(await personOrder(),['smoke-picker-b']);
  await personSearch.fill('');
  await personFilter.click();
  const personChoice=value=>page.locator(`[data-records-person-query-choice="${value}"]`);
  await personChoice('code').click();
  assert.deepEqual((await personOrder()).sort(),['smoke-picker-a','smoke-picker-b']);
  await personSort.click();
  await personChoice('name').click();
  assert.deepEqual(await personOrder(),['smoke-picker-a','smoke-picker-b']);
  await directRecord.locator('[data-records-person="smoke-picker-a"]').click();
  assert.equal(await directRecord.getByText('Анна',{exact:false}).count()>0,true,'Original client confirmation step still works');
  console.log('PASS: shared client selection search, Filter, Sort; lookup by code, functional filters and sort, then original selection');
  await directRecord.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await directRecord.waitFor({state:'detached'});
  const freeSlot=page.locator('[data-journal-timeline-host] [data-time-slot-from]:not(:disabled)').first();
  await freeSlot.click();
  const slotCreation=page.locator('[data-record-creation-flow]');
  await slotCreation.waitFor({state:'visible'});
  assert.equal(await slotCreation.locator('[data-journal-start-time]').count()>0,true,'Slot opens Record time chooser directly');
  assert.equal(await page.locator('[data-record-creation-shell-header] .segment-control').count(),0,'No Note/Event navigation in Record');
  await slotCreation.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await slotCreation.waitFor({state:'detached'});
  console.log('PASS: right creation menu, separate Note/Event/Record paths and Record-only time slot');
  await goToMobileDaySpace('smoke-day-b');
  await clock.click();
  await range.waitFor({state:'visible'});
  assert.equal(await range.locator('[name="dayWorkplaceFrom"]').inputValue(),'10:00','The phone clock follows the visible workplace');
  await range.getByRole('button',{name:'Сделать рабочим',exact:true}).click();
  const conflictQ=page.locator('[data-v2-q="true"]').filter({has:page.locator('[data-timetable-conflict-rows]')});
  await conflictQ.waitFor({state:'visible'});
  assert.equal(await conflictQ.locator('[data-timetable-conflict-date]').getAttribute('datetime'),'2026-01-05');
  assert.equal(await conflictQ.locator('[data-date-picker],input[type="date"]').count(),0,'Conflict date is read-only text');
  const conflictParticipants=conflictQ.locator('[data-timetable-conflict-participant]');
  assert.equal(await conflictParticipants.count(),2);
  assert.match((await conflictParticipants.allTextContents()).join(' '),/Тестовое пространство A/);
  assert.match((await conflictParticipants.allTextContents()).join(' '),/Тестовое пространство B/);
  for(const participant of await conflictParticipants.all()){
    assert.equal(await participant.locator('[data-time-open].ui-select__control').count(),2,'Each salon uses the shared time selectors');
  }
  await conflictParticipants.first().evaluate(node=>{
    const [from,to]=node.querySelectorAll('[data-time-value]');
    from.value='10:00';to.value='13:00';
  }); // Explicit overlapping draft: the editor can suggest valid times on open.
  const conflictSave=conflictQ.locator('[data-v2-q-header] .desktop-q-toolbar [data-timetable-conflicts-save].desktop-q-action-slot');
  const saveLayout=await conflictSave.evaluate(node=>{
    const button=node.getBoundingClientRect(), row=node.parentElement.getBoundingClientRect();
    const title=node.closest('[data-v2-q-header]').querySelector('.v2-q-title').getBoundingClientRect();
    return {compact:button.width<row.width/2,rightGap:Math.abs(row.right-button.right),aboveTitle:button.bottom<=title.top+1};
  });
  assert.deepEqual(saveLayout,{compact:true,rightGap:0,aboveTitle:true},'Save is the standard compact action at the right of the top Q row');
  await conflictSave.click();
  assert.match(await conflictQ.locator('[data-timetable-conflict-error]').innerText(),/пересекается/);
  await conflictParticipants.first().locator('[data-time-open]').first().click();
  await wheel.waitFor({state:'visible'});
  await wheel.locator('[data-time-save]').click();
  await wheel.waitFor({state:'detached'});
  await page.locator('[data-timetable-conflict-rows]').evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await page.locator('[data-timetable-conflict-rows]').waitFor({state:'detached'});
  await goToMobileDaySpace('smoke-day-a');
  await clock.click();
  await range.waitFor({state:'visible'});
  await range.getByRole('button',{name:'Сделать выходным',exact:true}).click();
  await page.locator('[data-timetable-column-day-off-confirm]').click();
  await range.waitFor({state:'detached'});
  assert.match(await page.locator('[data-journal-timeline-host]').innerText(),/Выходной день/,'A day off remains on screen');
  await clock.click();
  await range.getByRole('button',{name:'Сделать рабочим',exact:true}).click();
  await range.waitFor({state:'detached'});
  await page.locator('[data-journal-timeline-host] [data-time-slot-from="09:00"]').waitFor({state:'visible'});
  console.log('PASS: Mobile Journal uses a fixed bottom pager without hijacking Z gestures; House visibility, personal hours and mobile overlap Q work');

  // Install a browser clock before a fresh document. The previous regression
  // scenarios use real time; only this isolated display test uses fake time.
  await page.clock.install({time:new Date(2026,0,5,10,22,5)});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  const nowMarker=page.locator('[data-journal-timeline-host] [data-time-now]');
  await nowMarker.waitFor({state:'visible'});
  // Journal can refresh the timeline during a clock tick. Sample the live
  // document atomically rather than evaluating an already detached locator node.
  const readClock=async expected=>{
    const snapshot=await page.waitForFunction(expected=>{
      const node=document.querySelector('[data-journal-timeline-host] [data-time-now]:not([hidden])');
      if(!node?.isConnected||node.textContent!==expected)return null;
      const track=node.parentElement,range=track.getBoundingClientRect(),line=node.getBoundingClientRect(),style=getComputedStyle(node);
      if(range.height<=0||!style.borderTopColor)return null;
      return {text:node.textContent,y:line.y-range.y,height:range.height,percent:parseFloat(node.style.top),pointerEvents:style.pointerEvents,color:style.borderTopColor,minute:new Date().getHours()*60+new Date().getMinutes()};
    },expected,{timeout:10000,polling:100});
    try{return await snapshot.jsonValue();}finally{await snapshot.dispose();}
  };
  const firstClock=await readClock('10:22');
  assert.equal(firstClock.text,'10:22');
  assert.equal(firstClock.color,'rgb(229, 57, 53)');
  assert.equal(firstClock.pointerEvents,'none');
  assert.ok(Math.abs(firstClock.percent-82/180*100)<0.001);
  assert.ok(Math.abs(firstClock.y-firstClock.height*firstClock.percent/100)<1);
  await page.clock.fastForward(60000);
  const nextClock=await readClock('10:23');
  assert.equal(nextClock.text,'10:23');
  assert.ok(firstClock.height>0&&nextClock.height>0,'Current-time track has actual height: '+JSON.stringify({firstClock,nextClock}));
  assert.ok(nextClock.y>firstClock.y,'Current-time marker moves in real geometry: '+JSON.stringify({firstClock,nextClock}));
  assert.ok(Math.abs(nextClock.y-nextClock.height*nextClock.percent/100)<1,'Minute label and marker position stay aligned');
  assert.ok(Math.abs(nextClock.percent-83/180*100)<0.001);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,7,12)}})));
  await goToMobileDaySpace('smoke-day-b');
  await nowMarker.waitFor({state:'attached'});
  assert.equal(await nowMarker.isVisible(),false,'Other dates never show a current-time marker');
  console.log('PASS: red current-time line aligned to minute scale, moves automatically, does not intercept clicks, hides on other dates');

  journalTestPeople.push(
    {key:'smoke-journal-person',name:'Тестовый клиент',phones:[]},
    {key:'smoke-booker',name:'Екатерина',surname:'Ружицкая',uei:'R025',phones:['+79995550025']},
    {key:'smoke-booker-namesake',name:'Екатерина',surname:'Ружицкая',uei:'R026',phones:['+79995550026']},
  );
  // Compare scheduled work, an empty shift, and an off-duty catalog workplace.
  journalWorkplaces=[...journalWorkplaceFixture,
    {key:'smoke-day-c',name:'Тестовая пустая смена',from:'17:00',to:'19:00',timeZone:'Europe/Moscow'},
    {key:'smoke-day-off',name:'Тестовое пространство выходного',from:'09:00',to:'12:00',timeZone:'Europe/Moscow'},
  ];
  journalDays=[
    {date:'2026-01-05',workplaceId:'smoke-day-a',from:'09:00',to:'12:00'},
    {date:'2026-01-05',workplaceId:'smoke-day-b',from:'13:00',to:'17:00'},
    {date:'2026-01-05',workplaceId:'smoke-day-c',from:'17:00',to:'19:00'},
    {date:'2026-01-07',workplaceId:'smoke-day-off',from:'09:00',to:'12:00'},
  ];
  journalTestRecords=[
    ['smoke-journal-record-a','smoke-day-a','10:00','11:00',1000],
    ['smoke-journal-record-b1','smoke-day-b','14:00','15:00',2000],
    ['smoke-journal-record-b2','smoke-day-b','15:00','15:30',3000],
  ].map(([id,workplaceId,from,to,cost])=>({id,workplaceId,date:'2026-01-05',from,to,
    person:{key:'smoke-journal-person',name:'Тестовый клиент'},procedures:[{id:'smoke-journal-service',name:'Тестовая услуга записи',cost}]}));
  journalTestRecords[0].consumableTemplates=[{procedureId:'smoke-journal-service',groups:[
    {name:'Мытьё',items:[{itemId:'smoke-stock-a',quantity:11,unit:'г'},{itemId:'smoke-stock-b',quantity:22,unit:'мл'}]},
    {name:'Укладка',items:[{itemId:'smoke-stock-a',quantity:33,unit:'г'}]},
  ]}];
  const laterRecipe={...structuredClone(journalTestRecords[0]),id:'smoke-journal-later-recipe',
    date:'2028-01-06',consumablesPosted:true};
  laterRecipe.consumableTemplates[0].groups[0].name='Расход более позднего визита';
  laterRecipe.procedures.push({id:'smoke-same-visit-other-service',name:'Укладка'});
  laterRecipe.consumableTemplates.push({procedureId:'smoke-same-visit-other-service',groups:[
    {name:'Только укладка',items:[{itemId:'smoke-stock-b',quantity:91,unit:'мл'}]},
  ]});
  journalTestRecords.push(laterRecipe,{
    ...structuredClone(laterRecipe),id:'smoke-journal-earlier-expense',date:'2023-01-04',
    procedures:[{id:'smoke-journal-service',name:'Окраска'}],consumablesNote:'Примечание прошлого визита',
    consumableTemplates:[{procedureId:'smoke-journal-service',groups:[
      {name:'Расход прежнего визита',items:[{itemId:'smoke-stock-b',quantity:7,unit:'мл'}]},
    ]}],
  },{
    ...structuredClone(laterRecipe),id:'smoke-journal-different-service-expense',date:'2026-01-08',
    procedures:[laterRecipe.procedures[1]],consumableTemplates:[laterRecipe.consumableTemplates[1]],
  },{
    ...structuredClone(laterRecipe),id:'smoke-journal-different-person-recipe',date:'2026-01-07',
    person:{key:'smoke-other-journal-person',name:'Тестовый клиент'},
  });
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  const journalRecordA=page.locator('[data-journal-timeline-host] [data-time-usage="smoke-journal-record-a"]');
  await journalRecordA.waitFor({state:'visible'});
  assert.equal(await page.locator('[data-journal-timeline-host] [data-time-usage]').count(),1);
  journalDepositFailure=true;
  await journalRecordA.click();
  const existingRecordQ=page.locator('.record-view-q');
  await existingRecordQ.waitFor({state:'visible'});
  assert.equal(await existingRecordQ.evaluate(node=>Boolean(node.closest('[data-v2-q="true"]'))),true,'Existing Record opens in Q, not a second Z');
  assert.equal(await page.locator('.record-view-z').count(),0);
  const recordToolbar=existingRecordQ.locator('[data-record-view-toolbar]');
  await recordToolbar.waitFor({state:'visible'});
  const recordActionsWithoutInfo=recordToolbar.locator('button:not([data-record-booking-info])');
  assert.deepEqual(await recordActionsWithoutInfo.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))),['Профиль клиента','Продажа','Расходники','Действия']);
  for(const size of await recordActionsWithoutInfo.evaluateAll(nodes=>nodes.map(n=>[n.getBoundingClientRect().width,n.getBoundingClientRect().height]))) assert.ok(size.every(value=>Math.abs(value-36)<0.1),'Record toolbar requires 36px buttons: '+JSON.stringify(size));
  const assertPlainProfile=async()=>{
    // A viewport change can recreate the toolbar between locating and measuring it.
    await page.waitForFunction(()=>{
      const node=document.querySelector('.record-view-q [data-record-client-profile]');
      if(!node?.isConnected||!node.getClientRects().length)return false;
      const css=getComputedStyle(node);
      return css.backgroundColor==='rgba(0, 0, 0, 0)'&&parseFloat(css.borderTopWidth)===0&&css.boxShadow==='none';
    },null,{timeout:5000});
  };
  await assertPlainProfile();
  const checkToolbarSides=async()=>page.waitForFunction(()=>{
    const node=document.querySelector('.record-view-q [data-record-view-toolbar]');
    const profile=node?.querySelector('[data-record-client-profile]')?.getBoundingClientRect();
    const info=node?.querySelector('[data-record-booking-info]')?.getBoundingClientRect();
    const actions=node?.querySelector('[data-record-operation-tools]')?.getBoundingClientRect();
    const row=node?.getBoundingClientRect();
    if(!profile?.width||!info?.width||!actions?.width||!row?.width)return false;
    const center=rect=>(rect.top+rect.bottom)/2;
    return profile.right<=info.left && info.right<=actions.left
      && Math.abs(center(profile)-center(info))<2 && Math.abs(center(profile)-center(actions))<2
      && Math.abs(profile.left-row.left)<3 && Math.abs(actions.right-row.right)<3;
  },null,{timeout:5000});
  await checkToolbarSides();
  assert.equal(await existingRecordQ.locator('[data-record-owner-settings]').count(),0,'No duplicate V menu');
  assert.equal(await existingRecordQ.locator('.record-consumables-sticker').count(),0,'No legacy consumables sticker');
  assert.equal(await existingRecordQ.locator('[data-v2-q-header] [data-record-view-confirmed]').count(),0);
  assert.equal(await existingRecordQ.locator('[data-v2-q-body] .record-status-controls [data-record-view-confirmed]').count(),1);
  assert.equal(await existingRecordQ.locator('[data-v2-q-body] .record-status-controls [data-record-view-attendance]').count(),2);
  const retryDiscount=existingRecordQ.locator('[data-record-view-retry-discount]:not(:disabled)');
  await retryDiscount.waitFor({state:'visible'});
  assert.equal(await existingRecordQ.locator('.record-confirmation-view__card').count(),1,'Record remains visible on discount failure');
  assert.equal(await existingRecordQ.locator('[data-record-view-payment]').count(),0,'Unverified payment is blocked');
  assert.match(await existingRecordQ.innerText(),/Не удалось проверить скидку/);
  journalDepositFailure=false;
  await page.clock.setSystemTime(new Date(2026,0,4,12,0));
  await retryDiscount.click();
  const prepaymentEntry=existingRecordQ.locator('[data-record-view-payment]');
  await prepaymentEntry.waitFor({state:'visible'});
  assert.match((await prepaymentEntry.innerText()).replace(/\s/g,''),/^Коплате:1000₽$/,'The entry shows outstanding amount, not the internal payment type');
  assert.equal(await prepaymentEntry.evaluate(node=>!!node.closest('[data-v2-q-header]')),true);
  assert.equal(await existingRecordQ.locator('[data-v2-q-body] [data-record-view-payment]').count(),0,'No duplicate bottom payment action');
  const paymentGeometry=await prepaymentEntry.evaluate(node=>{
    const header=node.closest('[data-v2-q-header]'),back=header.querySelector('[data-v2-z-dismiss]'),r=node.getBoundingClientRect(),b=back.getBoundingClientRect();
    return {width:r.width,available:header.clientWidth,r:r.right,left:b.right,centerDelta:Math.abs(r.top+r.height/2-b.top-b.height/2)};
  });
  assert.ok(paymentGeometry.width<paymentGeometry.available*.75&&paymentGeometry.r>paymentGeometry.left&&paymentGeometry.centerDelta<2,'Compact payment action shares the Back row: '+JSON.stringify(paymentGeometry));
  journalPrepaymentFixture=true;
  const advance=page.locator('[data-record-payment-entry-host]');
  const advanceRow=advance.locator('[data-payment-allocation-row="0"]');
  const advanceAmount=advanceRow.locator('[data-payment-allocation-amount]');
  const advanceSubmit=advance.locator('[data-record-payment-entry-submit]');
  const chooseAdvanceWallet=async()=>{
    await advanceRow.locator('[data-ui-select-trigger]').click();
    await page.locator('[data-ui-select-option][data-value="wallet:smoke-wallet-0"]').click();
  };
  const closeAdvance=async()=>{
    await advance.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await advance.waitFor({state:'detached'});
  };
  await prepaymentEntry.click();
  await advance.waitFor({state:'visible'});
  await advanceAmount.waitFor({state:'visible',timeout:8500}).catch(async cause=>{
    throw new Error('Prepayment entry failed to load: '+(await advance.innerText())+'; '+cause.message);
  });
  assert.ok(await advanceAmount.isEditable(),'Amount accepts focus without a selected wallet at iPhone width');
  await advanceAmount.click();
  assert.ok(await advanceAmount.evaluate(node=>node===document.activeElement));
  await advanceAmount.fill('400');
  assert.equal(await advanceAmount.inputValue(),'400','A typed amount is not replaced by the suggested balance');
  assert.ok(await advanceSubmit.isDisabled(),'An amount alone never enables payment');
  await chooseAdvanceWallet();
  assert.equal(await advanceAmount.inputValue(),'400','Selecting the wallet does not overwrite the typed amount');
  const optionalAdvanceRow=advance.locator('[data-payment-allocation-row]').last();
  assert.equal(await advance.locator('[data-payment-allocation-row]').count(),2);
  assert.equal(await optionalAdvanceRow.locator('input[data-payment-allocation-source]').inputValue(),'');
  assert.ok(await advanceSubmit.isEnabled(),'One complete row is enough even with an untouched optional row');
  await optionalAdvanceRow.locator('[data-payment-allocation-amount]').fill('100');
  assert.ok(await advanceSubmit.isDisabled(),'An explicitly drafted second amount cannot be silently ignored');
  await optionalAdvanceRow.locator('[data-payment-allocation-amount]').clear();
  assert.ok(await advanceSubmit.isEnabled(),'A cleared optional row does not block the first');
  await closeAdvance();
  await prepaymentEntry.click();
  await advance.waitFor({state:'visible'});
  await advanceAmount.waitFor({state:'visible',timeout:8500}).catch(async cause=>{
    throw new Error('Prepayment entry failed to load: '+(await advance.innerText())+'; '+cause.message);
  });
  await chooseAdvanceWallet();
  await advanceAmount.fill('500');
  assert.ok(await advanceSubmit.isEnabled(),'Choosing a wallet first still permits partial prepayment');
  await closeAdvance();
  assert.equal(prepaymentWrites,0,'UI entry test posts no money');
  journalPrepaymentFixture=false;
  console.log('PASS: flexible prepayment amount and wallet order on mobile; optional second row; no money posted');

  await page.clock.setSystemTime(new Date(2026,0,5,12,0));
  console.log('PASS: Journal shows only outstanding-to-pay in the compact Back row');
  await existingRecordQ.locator('[data-record-view-service-settings]').click();
  await page.locator('[data-record-view-service-index="0"]').click();
  const adjustmentDuration=page.locator('[data-duration-picker="recordProcedureDuration"]');
  await adjustmentDuration.waitFor({state:'visible'});
  assert.equal(await page.locator('[name="recordProcedureDuration"]').getAttribute('type'),'hidden');
  await adjustmentDuration.locator('[data-duration-open]').click();
  await page.locator('.modal--duration-picker-popover').waitFor({state:'visible'});
  assert.equal(await page.locator('.modal--duration-picker-popover').evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true);
  await page.locator('.modal--duration-picker-popover [data-duration-save]').click();
  await page.locator('.modal--duration-picker-popover').waitFor({state:'detached'});
  await adjustmentDuration.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await adjustmentDuration.waitFor({state:'detached'});
  await recordToolbar.locator('[data-record-view-consumables]').click();
  const expenseQ=page.locator('.record-consumption-q');
  const expenseTable=expenseQ.locator('[data-record-consumption-services]');
  await expenseTable.waitFor({state:'visible'});
  const expenseAction=expenseQ.locator('[data-record-consumption-action]');
  const expenseHistory=expenseQ.locator('[data-record-consumption-history]');
  const expenseVisibility=expenseQ.locator('[data-record-expense-visibility]');
  assert.equal(await expenseAction.getAttribute('aria-label'),'Редактировать','Saved recipe starts in read mode');
  assert.equal(await expenseAction.locator('svg').count(),1,'Edit is a pencil, not a caption');
  assert.equal(await expenseAction.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(47, 51, 56)','Edit has the H background');
  assert.equal(await expenseQ.locator('[data-v2-q-header] [data-record-consumption-action]').count(),1,'Action in shared Q toolbar');
  assert.equal(await expenseHistory.isVisible(),false,'History not visible in saved recipe');
  assert.equal(await expenseVisibility.isVisible(),true,'Price privacy control visible');
  const expenseEditRect=await expenseAction.boundingBox(),expenseEyeRect=await expenseVisibility.boundingBox();
  assert.ok(Math.abs(expenseEditRect.width-36)<1&&Math.abs(expenseEditRect.y-expenseEyeRect.y)<1&&expenseEyeRect.x+expenseEyeRect.width<=expenseEditRect.x+1,'H pencil stays right of eye');
  assert.equal(await expenseTable.locator('[data-record-consumption-template],[data-record-consumption-history]').count(),0,'No history icon in table heading');
  await page.waitForFunction(()=>document.querySelectorAll('.record-consumption-q [data-record-consumption-row]:not([hidden])').length===3);
  assert.equal(await expenseTable.locator('details:not([open])').count(),0,'Initial read mode opens every recipe and service');
  const heights=await expenseTable.locator('tbody tr:visible').evaluateAll(nodes=>nodes.map(node=>({actual:node.getBoundingClientRect().height,expected:node.hasAttribute('data-table-group-level')?30:44})));
  assert.ok(heights.every(h=>Math.abs(h.actual-h.expected)<=1),'Expense read rows use 30/44px: '+JSON.stringify(heights));
  assert.equal(await expenseTable.locator('tbody tr[data-record-consumption-row] td[data-table-column="cost"]').count(),3);
  assert.equal(await expenseTable.locator('[data-record-expense-service]').evaluate(node=>getComputedStyle(node.firstElementChild).backgroundColor),'rgb(245, 245, 243)');
  assert.equal(await expenseTable.locator('tr[data-record-consumption-row] .record-expense-quantity').first().evaluate(node=>getComputedStyle(node).fontSize),'16px');
  assert.equal(await expenseQ.locator('.record-expense-total').count(),0,'No duplicate totals below expense table');
  assert.match(await expenseTable.locator('[data-record-expense-service] [data-table-column="usage"]').first().innerText(),/44\s*г/,'Service heading retains its total');
  const recipeBeforePrivacy=await expenseTable.locator('tr[data-record-consumption-row]').evaluateAll(rows=>rows.map(row=>[row.querySelector('[data-table-column="name"]').textContent,row.querySelector('[data-table-column="usage"]').textContent]));
  await expenseVisibility.click();
  assert.equal(await expenseVisibility.getAttribute('aria-pressed'),'false');
  assert.equal(await expenseTable.locator('[data-table-column="cost"],[data-record-expense-source]').count(),0,'Hidden price removes every cost column, total and source button');
  assert.equal(await expenseQ.locator('.record-expense-cost-note,[data-record-consumption-cost]').count(),0,'No remaining cost footnotes or totals');
  assert.deepEqual(await expenseTable.locator('tr[data-record-consumption-row]').evaluateAll(rows=>rows.map(row=>[row.querySelector('[data-table-column="name"]').textContent,row.querySelector('[data-table-column="usage"]').textContent])),recipeBeforePrivacy);
  await expenseVisibility.click();
  assert.equal(await expenseTable.locator('tbody tr[data-record-consumption-row] td[data-table-column="cost"]').count(),3,'Showing costs restores the same recipe prices');
  const serviceFold=expenseTable.locator('tr[data-table-group-level="group"] summary').first();
  await serviceFold.click();
  await page.waitForFunction(()=>document.querySelectorAll('.record-consumption-q [data-record-consumption-row]:not([hidden])').length===0);
  await expenseTable.locator('[data-record-consumption-add="0"]').click();
  await page.waitForFunction(()=>document.querySelectorAll('.record-consumption-q [data-record-consumption-recipe]:not([hidden])').length===3);
  assert.equal(await expenseTable.locator('[data-record-consumption-row]:visible').count(),3,'Adding a group reopens the parent service');
  assert.equal(await expenseTable.locator('[data-record-consumption-recipe] details:not([open])').count(),0);
  await expenseTable.locator('[data-record-consumption-remove-group="0:2"]').click();
  assert.equal(await expenseTable.locator('col[data-table-column="cost"]').count(),0,'Mobile edit prioritizes material names and grams; costs remain in read mode');
  assert.equal(await expenseHistory.isVisible(),true,'History returns in edit mode');
  assert.equal(await expenseVisibility.isVisible(),false,'Privacy control belongs to the saved recipe');
  const editHistoryRect=await expenseHistory.boundingBox(),editApplyRect=await expenseAction.boundingBox();
  assert.ok(Math.abs(editHistoryRect.width-36)<1&&Math.abs(editHistoryRect.y-editApplyRect.y)<1&&editHistoryRect.x+editHistoryRect.width<=editApplyRect.x+1,'Apply H button stays right of history');
  const recipeNames=()=>expenseTable.locator('input[data-record-consumption-name]').evaluateAll(nodes=>nodes.map(node=>node.value));
  assert.deepEqual(await recipeNames(),['Мытьё','Укладка']);
  const dragTo=async(from,to)=>{
    const start=await from.boundingBox(),end=await to.boundingBox();
    assert.ok(start&&end,'Visible reorder handles');
    await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
    await page.mouse.down();
    await page.mouse.move(end.x+end.width/2,end.y+end.height-2,{steps:10});
    await page.mouse.up();
  };
  const recipeHandles=expenseTable.locator('[data-record-consumption-group-drag]');
  await dragTo(recipeHandles.first(),recipeHandles.last());
  await page.waitForFunction(()=>document.querySelector('.record-consumption-q input[data-record-consumption-name]')?.value==='Укладка');
  assert.deepEqual(await recipeNames(),['Укладка','Мытьё'],'Moving group retains complete recipe');
  assert.deepEqual(await expenseTable.locator('[data-record-consumption-quantity]').evaluateAll(nodes=>nodes.map(node=>node.value)),['33','11','22']);
  const positionHandles=expenseTable.locator('tr[data-record-consumption-row="0:1"] [data-record-consumption-position-drag]');
  await dragTo(positionHandles.first(),positionHandles.last());
  await page.waitForFunction(()=>document.querySelector('.record-consumption-q [data-record-consumption-quantity="0:1:0"]')?.value==='22');
  assert.deepEqual(await expenseTable.locator('[data-record-consumption-quantity]').evaluateAll(nodes=>nodes.map(node=>node.value)),['33','22','11'],'Only selected recipe positions reorder');
  const editHeights=await expenseTable.locator('tbody tr:visible').evaluateAll(nodes=>nodes.map(node=>({actual:node.getBoundingClientRect().height,expected:node.hasAttribute('data-table-group-level')?30:44})));
  assert.ok(editHeights.every(h=>Math.abs(h.actual-h.expected)<=1),'Expense editor rows use 30/44px: '+JSON.stringify(editHeights));
  await expenseQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await expenseQ.waitFor({state:'detached'});
  console.log('PASS: actual Record expense default open, add reopens parent, pointer reorder of full recipes and positions, 30/44px');
  await page.clock.setSystemTime(new Date('2026-01-05T05:30:00Z'));
  await recordToolbar.locator('[data-record-view-actions]').click();
  const recordActions=page.locator('.record-view-actions-popup');
  await recordActions.waitFor({state:'visible'});
  assert.equal(await recordActions.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true);
  const unpaidRecordColumn=recordActions.getByRole('group',{name:'Запись',exact:true});
  assert.equal(await unpaidRecordColumn.getByRole('heading',{name:'Запись',exact:true}).count(),1);
  assert.equal(await recordActions.getByRole('group',{name:'Оплата',exact:true}).count(),0);
  assert.deepEqual(await unpaidRecordColumn.locator('button').allTextContents(),['Изменить','Отменить']);
  const unpaidMenuWidth=(await recordActions.boundingBox()).width;
  assert.ok(unpaidMenuWidth<=160,'Unpaid Record menu fits a single compact column');
  const cancelText=recordActions.locator('.people-action-menu > [data-record-view-cancel]');
  assert.equal(await cancelText.evaluate(node=>getComputedStyle(node).color),'rgb(235, 76, 66)');
  const menuDelete=recordActions.locator('.record-payment-menu-footer > [data-record-view-delete]');
  assert.equal(await menuDelete.evaluate(node=>getComputedStyle(node).color),'rgb(235, 76, 66)');
  assert.equal(await menuDelete.evaluate(node=>node.classList.contains('ui-button--delete-outline')),true);
  assert.equal(await menuDelete.getAttribute('aria-label'),'Удалить запись');
  await menuDelete.click();
  const deleteX=page.locator('[data-v2-delete-confirmation]:has([data-record-view-delete-confirm])');
  await deleteX.waitFor({state:'visible'});
  // Measure both buttons in one frame; the whole confirmation moves as it opens.
  const [deleteLeft,deleteRight]=await deleteX.evaluate(root=>
    ['[data-record-view-delete-confirm]','.v2-confirmation-safe']
      .map(selector=>root.querySelector(selector).getBoundingClientRect().toJSON()));
  assert.ok(Math.abs(deleteLeft.y-deleteRight.y)<1&&deleteLeft.x+deleteLeft.width<=deleteRight.x,'Deletion X uses shared left/right confirmation');
  await deleteX.locator('.v2-confirmation-safe').click();
  await deleteX.waitFor({state:'detached'});
  assert.equal(await existingRecordQ.isVisible(),true,'Safe dismissal keeps Record open and does not delete');
  await recordToolbar.locator('[data-record-view-actions]').click();
  await recordActions.waitFor({state:'visible'});
  await recordActions.locator('[data-record-view-cancel]').click();
  const cancelX=page.locator('[data-v2-layer]:has([data-record-view-cancel-yes])');
  await cancelX.waitFor({state:'visible'});
  const [cancelLeft,cancelRight]=await cancelX.evaluate(root=>
    ['[data-record-view-cancel-yes]','[data-record-view-cancel-no]']
      .map(selector=>root.querySelector(selector).getBoundingClientRect().toJSON()));
  assert.ok(Math.abs(cancelLeft.y-cancelRight.y)<1&&cancelLeft.x+cancelLeft.width<=cancelRight.x,'Record cancellation X uses shared horizontal footer');
  await cancelX.locator('[data-record-view-cancel-no]').click();
  await cancelX.waitFor({state:'detached'});
  await page.clock.setSystemTime(new Date(2026,0,5,12,0));
  await existingRecordQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await existingRecordQ.waitFor({state:'detached'});
  const readReport=async()=>{
    await journalTools.locator('[data-journal-mobile-report]').click();
    const receipt=page.locator('[data-read-only-sheet]');
    await receipt.waitFor({state:'visible'});
    assert.equal(await receipt.evaluate(node=>Boolean(node.closest('[data-v2-q="true"]'))),false,'Journal report is not a full Q');
    assert.equal(await receipt.evaluate(node=>Boolean(node.closest('.modal--top.modal--wide'))),true,'Journal report uses the wider informational S modal');
    assert.equal(await receipt.locator('.read-only-sheet__header').count(),0,'No large duplicate Z-report header');
    const groups=await receipt.locator('.read-only-sheet__group').evaluateAll(nodes=>nodes.map(node=>Object.fromEntries([...node.querySelectorAll('.read-only-sheet__row')].map(row=>[row.querySelector('span').textContent,row.querySelector('strong').textContent]))));
    await receipt.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await receipt.waitFor({state:'detached'});
    return groups;
  };
  await assertMobileDayMetrics(/^3 ч \/ 1 ч \| 1 зп \/ 1 пр\n1 000 р\. \/ 0 р\.$/);
  const reportA=await readReport();
  assert.equal(reportA.length,4,'Exclude the off-duty workplace, retain the empty shift');
  assert.ok('Тестовое пространство A' in reportA[0]);
  assert.ok('Тестовое пространство B' in reportA[1]);
  assert.ok('Тестовая пустая смена' in reportA[2]);
  assert.ok('Итого' in reportA[3]);
  assert.deepEqual(reportA.map(g=>g['Кол-во записей']),['1','2','0','3']);
  assert.deepEqual(reportA.map(g=>g['Сумма']),['1 000 р.','5 000 р.','0 р.','6 000 р.']);
  assert.deepEqual(reportA.map(g=>g['Средний чек записи']),['1 000 р.','2 500 р.','0 р.','2 000 р.']);
  assert.deepEqual(reportA.map(g=>g['Рабочие часы по графику']),['3','4','2','9']);
  await goToMobileDaySpace('smoke-day-b');
  await page.locator('[data-journal-timeline-host] [data-time-usage="smoke-journal-record-b1"]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-journal-timeline-host] [data-time-usage]').count(),2);
  await assertMobileDayMetrics(/^4 ч \/ 1 ч 30 мин \| 2 зп \/ 2 пр\n5 000 р\. \/ 0 р\.$/);
  assert.deepEqual(await readReport(),reportA,'Report includes all workplaces irrespective of the selected one');
  const secondJournalRecord=page.locator('[data-journal-timeline-host] [data-time-usage="smoke-journal-record-b1"]');
  await secondJournalRecord.click();
  await existingRecordQ.waitFor({state:'visible'});
  recipeWarehouseUnavailable=true;
  const catalogReadsBeforeRecipe=recipeCatalogReads;
  recipeCatalogFailures=1;
  let recipeReloaded=false;
  await recordToolbar.locator('[data-record-view-consumables]').click();
  await expenseTable.waitFor({state:'visible'});
  assert.equal(await expenseTable.locator('[data-record-consumption-row]').count(),0,'New visit never copies prior actual expense on open');
  assert.equal(await expenseTable.locator('[data-record-consumption-name]').count(),1,'New visit starts with an empty recipe');
  assert.equal(await expenseAction.isVisible(),false,'No Apply until an expense is selected or entered');
  // A concurrent test snapshot can still be active after the preceding
  // service editor. Reload the server fixture once if History is disabled.
  if (!await expenseHistory.isEnabled()) {
    recipeReloaded=true;
    await page.reload({waitUntil:'domcontentloaded',timeout:60000});
    await journalTools.waitFor({state:'visible'});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
    await goToMobileDaySpace('smoke-day-b');
    await secondJournalRecord.click();
    await existingRecordQ.waitFor({state:'visible'});
    await recordToolbar.locator('[data-record-view-consumables]').click();
    await expenseTable.waitFor({state:'visible'});
    assert.equal(await expenseTable.locator('[data-record-consumption-row]').count(),0);
  }
  await page.waitForFunction(() => Boolean(document.querySelector('.record-consumption-q [data-record-consumption-history]:not(:disabled)')));
  assert.equal(await expenseHistory.isEnabled(),true,'Earlier visit remains selectable');
  if(!recipeReloaded)await page.waitForFunction(()=>document.querySelector('[data-record-consumption-error]')?.textContent?.includes('каталог'));
  const addExpenseSlot=expenseTable.locator('[data-record-consumption-pick="0:0"]');
  const expenseSlots=expenseTable.locator('[data-record-consumption-row="0:0"]');
  const cellDrop=expenseQ.locator('[data-record-consumption-chooser]');
  for(let i=0;i<10;i++)await addExpenseSlot.click();
  assert.equal(await expenseSlots.count(),10,'Ten plus clicks create ten blank rows');
  assert.equal(await expenseQ.locator('[data-record-consumption-quantity]').count(),0,'Blank rows cannot acquire phantom quantities');
  assert.equal(await cellDrop.count(),0,'Plus never opens a selector');
  assert.equal(await page.locator('.service-consumable-picker:visible').count(),0,'Plus must not open the stock XModal');
  assert.equal(await expenseAction.isVisible(),false,'Blank slots never enable Apply');
  // A transient catalog read must be retryable without closing the draft,
  // while the unrelated full warehouse endpoint is still failing.
  await expenseSlots.first().locator('[data-record-consumption-replace]').click();
  await cellDrop.waitFor({state:'visible'});
  assert.ok(recipeCatalogReads>catalogReadsBeforeRecipe,'Recipe reads the dedicated product catalogue while full warehouse is unavailable');
  assert.equal(await page.locator('.service-consumable-picker:visible').count(),0,'The table cell owns a nonmodal selector');
  const expenseSearch=cellDrop.locator('[data-record-consumption-search]');
  await expenseSearch.fill('тестовый-краситель');
  assert.equal(await cellDrop.locator('[data-record-consumption-choice="smoke-stock-a"]').count(),1,'Dash and space are equivalent in product search');
  await page.evaluate(()=>{
    Object.defineProperty(window.visualViewport,'height',{configurable:true,value:420});
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(()=>{
    const panel=document.querySelector('[data-record-consumption-chooser]'),r=panel?.getBoundingClientRect();
    const search=panel?.querySelector('input'),field=search?.getBoundingClientRect();
    const stock=panel?.querySelector('[data-record-consumption-options]')?.getBoundingClientRect();
    const vv=window.visualViewport;
    return r&&field&&stock&&r.bottom<=vv.offsetTop+vv.height&&field.top>=vv.offsetTop&&stock.height>=40&&document.activeElement===search;
  });
  await page.evaluate(()=>{
    const body=document.querySelector('.record-consumption-q [data-v2-q-body]');
    body?.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
    if(body)body.scrollTop+=80;
  });
  assert.equal(await cellDrop.isVisible(),true,'Scrolling does not dismiss the searchable list');
  assert.equal(await expenseSearch.inputValue(),'тестовый-краситель');
  await page.evaluate(()=>{
    delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await cellDrop.locator('[data-record-consumption-search]').fill('No such test product 12345');
  assert.equal(await cellDrop.locator('[data-record-consumption-choice]').count(),0);
  await cellDrop.locator('[data-record-consumption-search]').fill('');
  await cellDrop.locator('[data-record-consumption-choice="smoke-stock-a"]').click();
  await cellDrop.waitFor({state:'detached'});
  assert.equal(await expenseSlots.count(),10,'Choosing a product fills the existing row');
  await expenseSlots.first().locator('[data-record-consumption-quantity]').fill('11');
  await expenseSlots.nth(1).locator('[data-record-consumption-replace]').click();
  await cellDrop.waitFor({state:'visible'});
  assert.equal(await cellDrop.locator('[data-record-consumption-choice="smoke-stock-a"]').count(),0,'Products already assigned in this group remain excluded');
  await expenseSearch.fill('тестовый-краситель');
  assert.match(await cellDrop.innerText(),/Уже выбран в этой группе/);
  await expenseSearch.fill('');
  await cellDrop.locator('[data-record-consumption-choice="smoke-stock-b"]').click();
  assert.equal(await expenseSlots.first().locator('[data-record-consumption-quantity]').inputValue(),'11','Filling another row preserves quantity');
  const nameWidth=await expenseSlots.first().locator('[data-table-column="name"]').evaluate(node=>node.getBoundingClientRect().width);
  assert.ok(nameWidth>=170,'Mobile product name receives remaining table width, not a few letters: '+nameWidth);
  await expenseTable.locator('[data-record-consumption-add="0"]').click();
  await expenseTable.locator('[data-record-consumption-pick="0:1"]').click();
  await expenseTable.locator('[data-record-consumption-row="0:1"] [data-record-consumption-replace]').click();
  await cellDrop.waitFor({state:'visible'});
  await expenseSearch.fill('тестовый-краситель');
  await cellDrop.locator('[data-record-consumption-choice="smoke-stock-a"]').click();
  assert.equal(await expenseTable.locator('[data-record-consumption-row="0:1"] [data-record-consumption-quantity]').count(),1,'The same dye is selectable in a different recipe');
  await expenseTable.locator('[data-record-consumption-remove-group="0:1"]').click();
  for(let i=0;i<10;i++)await expenseSlots.last().locator('[data-record-consumption-remove]').click();
  assert.equal(await expenseAction.isVisible(),false,'Removing all temporary rows restores the unchanged draft');
  console.log('PASS: ten blank expense slots and in-cell search/selection without an XModal');
  const quoteReadsBeforeHistory=quoteReads;
  await expenseHistory.click();
  const expenseHistoryMenu=page.locator('[data-modal]').filter({has:page.locator('[data-record-consumption-template-choice]')}).last();
  await expenseHistoryMenu.waitFor({state:'visible'});
  const recipeChoices=expenseHistoryMenu.locator('[data-record-consumption-template-choice]');
  assert.deepEqual(await recipeChoices.allTextContents(),['06.01.2028 · 10:00','05.01.2026 · 10:00','04.01.2023 · 10:00'],
    'Only date and time, one choice per visit including visits with two expenses; no namesakes');
  await recipeChoices.last().click();
  await expenseHistoryMenu.waitFor({state:'detached'});
  assert.equal(await expenseTable.locator('[data-record-consumption-row]').count(),1,'One click imports the distinct expense for the same service');
  const importedQuantity=expenseTable.locator('[data-record-consumption-quantity]');
  assert.equal(await importedQuantity.inputValue(),'7','Same-service history opens directly in edit mode with its own quantity');
  assert.match(await expenseQ.locator('[data-record-expense-copied-draft]').innerText(),/Проверьте граммы/);
  await expenseHistory.click();
  await expenseHistoryMenu.waitFor({state:'visible'});
  await recipeChoices.first().click();
  await expenseHistoryMenu.waitFor({state:'detached'});
  assert.equal(await expenseTable.locator('[data-record-consumption-row]').count(),3,'Explicit history selection copies the later saved recipe');
  assert.equal(await importedQuantity.first().inputValue(),'11','Choosing the other date switches to its distinct quantity');
  assert.equal(await expenseAction.isVisible(),true);
  assert.equal(await expenseAction.innerText(),'Применить');
  assert.equal(await expenseAction.evaluate(node=>node.classList.contains('ui-button--outline')),false);
  await page.waitForFunction(()=>Boolean(document.querySelector('.record-consumption-q [data-record-consumption-quantity]')));
  for(let attempts=0;quoteReads<=quoteReadsBeforeHistory&&attempts<40;attempts++)await page.waitForTimeout(100);
  assert.ok(quoteReads>quoteReadsBeforeHistory,'Imported expense loads dated purchase facts');
  assert.ok(datedQuotes.some(q=>q.date==='2025-11-01'),'Original historical catalog read');
  let capturedExpense=null;
  const expenseSaveRoute='**/business-state/records/smoke-journal-record-b1/consumables';
  await page.route(expenseSaveRoute,async route=>{
    assert.equal(route.request().method(),'PUT');
    capturedExpense=route.request().postDataJSON();
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({recordId:'smoke-journal-record-b1',...capturedExpense,posted:false})});
  });
  await expenseHistory.click();
  await expenseHistoryMenu.waitFor({state:'visible'});
  await recipeChoices.last().click();
  await expenseHistoryMenu.waitFor({state:'detached'});
  assert.equal(capturedExpense,null,'Copying the suggested grams itself never posts a warehouse movement');
  await importedQuantity.fill('9');
  const expenseNote=expenseQ.locator('[data-record-expense-note]');
  assert.equal(await expenseNote.inputValue(),'','Copying products does not overwrite the current visit’s note');
  const noteHeight=()=>expenseNote.evaluate(node=>node.getBoundingClientRect().height);
  const oneLineHeight=await noteHeight();
  assert.ok(Math.abs(oneLineHeight-await expenseNote.evaluate(node=>parseFloat(getComputedStyle(node).minHeight)))<=1,'Empty note uses the standard input height');
  await expenseNote.fill('Корни');
  assert.equal(await noteHeight(),oneLineHeight,'A short note stays one line');
  await expenseNote.fill('Длинное примечание для проверки переноса строки. '.repeat(8));
  assert.ok(await noteHeight()>oneLineHeight,'Note grows on a soft wrap');
  await expenseNote.fill('');
  assert.equal(await noteHeight(),oneLineHeight,'Clearing the note shrinks it');
  await expenseNote.fill('Корни: новая пропорция\nПроверить при следующей окраске');
  assert.equal(capturedExpense,null,'Choosing and editing history does not save it');
  await expenseAction.click();
  await page.waitForFunction(()=>document.querySelector('.record-consumption-q [data-record-consumption-action]')?.getAttribute('aria-label')==='Редактировать');
  assert.equal(await expenseHistory.isVisible(),false,'Applying a recipe removes History from read mode');
  assert.equal(await expenseVisibility.isVisible(),true,'Applying restores recipe visibility control');
  assert.equal(capturedExpense.templates[0].procedureId,'smoke-journal-service','The copied expense saves under the current procedure');
  assert.equal(capturedExpense.templates[0].groups[0].items[0].quantity,9,'Apply saves the edited quantity on the first press');
  assert.equal(await expenseQ.locator('[data-record-expense-copied-draft]').isVisible(),false);
  assert.equal(capturedExpense.note,'Корни: новая пропорция\nПроверить при следующей окраске');
  assert.equal(await expenseNote.inputValue(),capturedExpense.note);
  assert.equal(await expenseNote.evaluate(node=>node.readOnly),true);

  const {planRecordConsumption}=await import('../backend/inventory/record-consumption.mjs');
  const facts={record:{id:'smoke-journal-record-b1',date:'2026-01-05',from:'10:00',procedures:[{id:'smoke-journal-service'}]},
    timeZone:'Europe/Moscow',stockVersion:'fixture',
    items:[{itemId:'smoke-stock-a',unit:'г',name:'Тестовая краска'},{itemId:'smoke-stock-b',unit:'мл',name:'Тестовый лак'}]};
  const unmeasured={itemId:'smoke-stock-b',quantity:null,unit:'мл',used:true};
  const measured={itemId:'smoke-stock-a',quantity:9,unit:'г'};
  const mixed={templates:[{procedureId:'smoke-journal-service',groups:[{name:'Корни',items:[unmeasured,measured]}]}]};
  const mixedPlan=planRecordConsumption(facts,mixed,{phase:'posted'});
  assert.deepEqual(mixedPlan.recipe.templates[0].groups[0].items,[unmeasured,measured]);
  assert.deepEqual(mixedPlan.movements.flatMap(row=>row.lines.map(line=>[line.itemId,line.quantity])),[['smoke-stock-a',9]]);
  const {unmeasuredUsageCounts}=await import('../core/inventory/unmeasured-usage.js');
  const usageVisit=(date,extra={})=>({...facts.record,date,consumableTemplates:[{procedureId:'smoke-journal-service',groups:[{items:[unmeasured]},{items:[unmeasured]}]}],...extra});
  const writeOff=(movementId,occurredAt,sourceType='manual')=>({movementId,kind:'WRITE_OFF',sourceType,occurredAt,lines:[{itemId:'smoke-stock-b',direction:'OUT',quantity:1}]});
  const usageRecords=[usageVisit('2025-12-30'),usageVisit('2026-01-01'),usageVisit('2026-01-02',{attendance:'no-show'}),
    usageVisit('2026-01-03'),usageVisit('2026-01-05')];
  const writeOffs=[writeOff('previous','2025-12-31'),writeOff('supplier-return','2026-01-02','inventory-supplier-return'),writeOff('current','2026-01-04')];
  assert.equal(unmeasuredUsageCounts(usageRecords,writeOffs,{untilDay:'2026-01-04',throughMovementId:'current'}).get('smoke-stock-b'),2);
  assert.equal(unmeasuredUsageCounts(usageRecords,writeOffs,{untilDay:'2026-01-06'}).get('smoke-stock-b'),1);
  await expenseAction.click();
  await importedQuantity.fill('');
  await expenseAction.click();
  await expenseQ.locator('[data-record-consumption-used]').waitFor({state:'visible'});
  assert.deepEqual(capturedExpense.templates[0].groups[0].items,[unmeasured]);
  assert.equal(planRecordConsumption(facts,capturedExpense,{phase:'posted'}).movements.length,0);
  console.log('PASS: quantity is optional for any product; unmeasured use persists without stock movement; write-off counts distinct procedures');
  await page.unroute(expenseSaveRoute);
  recipeWarehouseUnavailable=false;recipeCatalogFailures=0;
  console.log('PASS: expense selection and save work despite warehouse HTTP 500');
  console.log('PASS: independent multiline expense note is saved with the edited expense');
  await expenseQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await expenseQ.waitFor({state:'detached'});
  await existingRecordQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await existingRecordQ.waitFor({state:'detached'});
  journalTestRecords=journalTestRecords.filter(record=>!['smoke-journal-later-recipe','smoke-journal-earlier-expense','smoke-journal-different-service-expense','smoke-journal-different-person-recipe'].includes(record.id));
  console.log('PASS: dated history only copies the same service; unrelated services and namesakes excluded');
  console.log('PASS: existing Record Q, workplace-specific Day, independent all-workplace Z report, weighted average and schedule hours');


  // Conflicting stock prices and movement snapshots must not affect posted
  // money. Only the dedicated Core record response is authoritative.
  const item=smokeStock.items.find(item=>item.itemId==='smoke-stock-a');
  Object.assign(item,{packageQuantity:1,grossWeight:100,tareWeight:15,basePrice:1700,baseUnitPrice:1389.75,referencePrice:1389.75});
  item.supplierOffers[0].effectivePrice=1700;
  journalTestRecords[0].consumablesPosted=true;
  journalTestRecords[0].consumableTemplates=[{procedureId:'smoke-journal-service',groups:[
    {name:'Корни',items:[{itemId:'smoke-stock-a',quantity:12,unit:'г'}]},
    {name:'Длина',items:[{itemId:'smoke-stock-a',quantity:20,unit:'г'},{itemId:'smoke-stock-b',quantity:10,unit:'мл'}]},
  ]}];
  timelineFixture=true;
  // Three saved visits of one client: complete, partial and empty. Costs
  // are intentionally missing for one row of the complete recipe.
  journalTestRecords[1].procedures.push({id:'smoke-haircut',name:'Стрижка'});
  journalTestRecords[1].consumablesPosted=false;
  journalTestRecords[1].consumableTemplates=[{procedureId:'smoke-journal-service',groups:[
    {name:'Корни',items:[{itemId:'smoke-stock-a',quantity:12,unit:'г'}]},
  ]}];
  journalTestRecords[2].procedures[0].consumables=[{itemId:'smoke-stock-a',quantity:10,unit:'г'}];
  const datedQuoteCountBeforeSaved=datedQuotes.length;
  smokeStock.movements.push({movementId:'conflicting-snapshot',kind:'CONSUMPTION',sourceType:'record-consumption',
    sourceId:'smoke-journal-record-a',procedureKey:'smoke-journal-service',lines:[{itemId:'smoke-stock-a',unit:'г',quantity:32,direction:'OUT',amount:44472,unitCost:1389.75}]});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  await journalRecordA.waitFor({state:'visible'});
  await journalRecordA.click();
  await existingRecordQ.waitFor({state:'visible'});
  await recordToolbar.locator('[data-record-view-consumables]').click();
  const actualCost=expenseTable.locator('tr[data-record-consumption-row] td[data-table-column="cost"]');
  const readMoney=value=>Number(value.replace(/\s|₽|\*/g,'').replace(',','.'));
  await page.waitForFunction(()=>document.querySelector('.record-consumption-q tr[data-record-consumption-row] td[data-table-column="cost"]')?.textContent?.includes('196'));
  assert.equal(await expenseQ.locator('[data-record-cost-repair-open],[data-cost-repair-apply]').count(),0,'No maintenance controls in Journal');
  const amounts=await actualCost.allTextContents();
  assert.equal(readMoney(amounts[0]),196.2);
  assert.equal(readMoney(amounts[1]),327);
  assert.equal(amounts[2],'—','Missing saved price stays unknown, not current quote');
  assert.equal(readMoney(await expenseTable.locator('[data-record-expense-service] [data-table-column="cost"]').innerText()),523.2);
  assert.equal(costReads,0,'Journal has no competing saved-cost path');
  assert.ok(datedQuotes.length>datedQuoteCountBeforeSaved,'Saved expenses load actual purchase history');
  assert.ok(datedQuotes.slice(datedQuoteCountBeforeSaved).some(q=>q.date==='2026-02-01'),'Later price is available but must not change January expense');
  await expenseQ.locator('[data-record-expense-source]').first().click();
  const sourceQ=page.locator('[data-v2-layer]').filter({hasText:'2025.xlsx'}).last();
  await sourceQ.waitFor({state:'visible'});
  assert.match(await sourceQ.innerText(),/01\.11\.2025/);
  await sourceQ.evaluate(node=>node.v2Close?.());
  assert.equal(repairWrites,0,'Journal never writes historical costs on read');
  assert.equal(repairReads,0,'Journal never scans historical repair on read');
  assert.equal(await expenseQ.locator('.record-expense-total').count(),0);
  console.log('PASS: Journal uses original dated purchases and ignores later prices and obsolete rates');
  await expenseQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await expenseQ.waitFor({state:'detached'});
  // The catalog endpoint now reflects a newly uploaded, earlier-effective price.
  uploadedBackdatedFixture=true;
  await recordToolbar.locator('[data-record-view-consumables]').click();
  await page.waitForFunction(()=>document.querySelector('.record-consumption-q tr[data-record-consumption-row] td[data-table-column="cost"]')?.textContent?.trim()==='120 ₽');
  assert.equal(readMoney((await actualCost.allTextContents())[1]),200);
  assert.equal(await repairWrites,0,'Opening the expense uses the new dated catalog without a repair or write operation');
  await expenseAction.click();
  const draftQuantity=expenseTable.locator('[data-record-consumption-quantity="0:0:0"]');
  await draftQuantity.fill('15');
  await page.waitForFunction(()=>document.querySelector('.record-consumption-q [data-record-consumption-cost="0"]')?.textContent?.includes('350 ₽'));
  assert.ok(await draftQuantity.evaluate(node=>document.activeElement===node),'Price refresh must not replace the input');
  await expenseQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await expenseQ.waitFor({state:'detached'});
  uploadedBackdatedFixture=false;
  console.log('PASS: reopening after a backdated catalog updates the old record and changing grams updates the procedure cost before save');
  const readsBeforeCoverage=[costReads,quoteReads];
  await existingRecordQ.locator('[data-record-client-profile]').click();
  const clientOverview=page.locator('.people-overview-q,.people-desktop-overview-q').last();
  await clientOverview.locator('[data-person-overview-history]').click();
  const personHistoryQ=page.locator('.people-history-q').filter({has:page.locator('[data-person-history-host]')});
  await personHistoryQ.locator('[data-record-consumption-coverage="all"]').waitFor({state:'visible'});
  const coverageRows=personHistoryQ.locator('[data-person-history-item]');
  assert.equal(await coverageRows.count(),3);
  const checkCoverage=async()=>{
    for(const [state,color] of [['all','rgb(55, 178, 77)'],['partial','rgb(229, 138, 37)'],['none','rgb(168, 170, 172)']]){
      const row=personHistoryQ.locator('[data-record-consumption-coverage="'+state+'"]');
      assert.equal(await row.count(),1,state+' appears once per record');
      const dot=row.locator('.list-entry__swatch');
      assert.equal(await dot.count(),1);
      assert.equal(await dot.evaluate(node=>getComputedStyle(node).backgroundColor),color);
      assert.ok(await dot.isVisible());
    }
  };
  const verifyHistoryFilters=async()=>{
    await personHistoryQ.locator('[data-person-history-filter]').click();
    const fields=page.locator('[data-person-history-filter-fields]');
    await fields.locator('[name="coverage"]').locator('..').locator('[data-ui-select-trigger]').click();
    await page.locator('[data-ui-selector] [data-ui-select-option][data-value="partial"]').click();
    assert.equal(await coverageRows.count(),1);
    assert.equal(await personHistoryQ.locator('[data-record-consumption-coverage="partial"]').count(),1);
    await page.locator('[data-person-history-filter-reset]').click();
    assert.equal(await coverageRows.count(),3);
    await fields.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await fields.waitFor({state:'detached'});
    console.log('PASS person history actual consumption filter and reset '+(await page.viewportSize()).width);
  };
  await page.setViewportSize({width:1280,height:900});
  await checkCoverage();await verifyHistoryFilters();
  await page.setViewportSize({width:390,height:844});
  await checkCoverage();await verifyHistoryFilters();
  assert.deepEqual([costReads,quoteReads],readsBeforeCoverage,'History coverage does not request expense prices');
  console.log('PASS: one shared gray/orange/green visit history indicator on Desktop and iPhone width; independent of price, posting and norms');
  // Reproduce the owner's exact stale unpaid Finance snapshot on a fresh synthetic visit.
  journalPriceFixture=true;
  journalPriceSettlement={items:[{sourceType:'procedure',sourceId:'smoke-color',name:'Окраска',price:10000,pricePercent:20,planAmount:8000}],serviceTotal:10000,planTotal:8000};
  journalTestRecords=[{id:'smoke-price-record',workplaceId:'smoke-day-a',date:'2026-01-05',from:'09:00',to:'12:00',
    source:'online-booking',createdAt:'2026-01-02T10:32:00Z',
    createdBy:{type:'booking',booker:{name:'Екатерина Ружицкая',phone:'+79995550025'},bookingSessionId:'smoke-booked-for-another'},
    person:{key:'smoke-journal-person',name:'Тестовый клиент'},procedures:[{id:'smoke-color',name:'Окраска',duration:120,cost:10000},{id:'smoke-cut',name:'Стрижка',duration:60,cost:7000}]}];
  const openPriceRecord=async({paid=false,workspace='smoke-day-a'}={})=>{
    await page.reload({waitUntil:'domcontentloaded',timeout:60000});
    await journalTools.waitFor({state:'visible'});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
    await goToMobileDaySpace(workspace);
    await page.locator('[data-journal-timeline-host] [data-time-usage="smoke-price-record"]').click();
    await existingRecordQ.locator(paid?'[data-record-view-sale]':'[data-record-view-payment]').waitFor({state:'visible'});
  };
  const paymentText=()=>existingRecordQ.locator('[data-record-view-payment]').innerText();
  await openPriceRecord();
  assert.match((await paymentText()).replace(/\s/g,''),/13600/,'Both procedures included in 20% discounted total');
  await existingRecordQ.locator('[data-record-view-service-settings]').click();
  await page.locator('[data-record-view-service-index="1"]').click();
  const priceField=page.locator('[data-record-procedure-price]');
  await priceField.waitFor({state:'visible'});
  assert.equal(await priceField.inputValue(),'7000','New procedure price is editable');
  await priceField.fill('9000');
  await page.locator('[data-record-procedure-adjustment-save]').click();
  await priceField.waitFor({state:'detached'});
  assert.equal(journalPriceSettlement.planTotal,15200);
  assert.equal(journalTestRecords[0].procedures[1].cost,9000,'Corrected visit price reaches existing Record owner');
  assert.match((await paymentText()).replace(/\s/g,''),/15200/);
  await openPriceRecord();
  assert.match((await paymentText()).replace(/\s/g,''),/15200/,'Corrected price survives reload');
  console.log('PASS: stale unpaid settlement includes newly added procedure; 7000 → 9000, 20% discount, persisted Record and Finance, reload');
  const beforeClientCorrection=structuredClone(journalTestRecords[0]);
  await existingRecordQ.locator('[data-record-view-actions]').click();
  await recordActions.locator('[data-record-view-correct]').click();
  const changeClient=page.locator('.record-move-popup [data-record-move-target="person"]');
  assert.ok(await changeClient.isEnabled(),'An existing unpaid booking offers client correction');
  await changeClient.click();
  const clientPicker=page.locator('[data-record-creation-flow]');
  await clientPicker.locator('[data-records-person-search]').fill('Борис');
  await clientPicker.locator('[data-records-person="smoke-picker-b"]').click();
  assert.deepEqual(journalTestRecords[0],beforeClientCorrection,'Selecting a name does not save before confirmation');
  assert.equal(await clientPicker.locator('[data-records-confirm]').innerText(),'Сохранить');
  await clientPicker.locator('[data-records-confirm]').click();
  await clientPicker.waitFor({state:'detached'});
  assert.equal(journalTestRecords[0].person.key,'smoke-picker-b');
  for(const key of ['date','from','to','workplaceId','procedures','createdBy']) {
    assert.deepEqual(journalTestRecords[0][key],beforeClientCorrection[key],key+' survives changing the client');
  }
  await openPriceRecord();
  await existingRecordQ.getByText('Борис',{exact:false}).first().waitFor({state:'visible'});
  const verifyBookingInfo=async()=>{
    assert.equal(await existingRecordQ.getByText('Запись:',{exact:true}).count(),0,'No origin paragraph in the visit card');
    await existingRecordQ.locator('[data-record-booking-info]').click();
    const bookingOrigin=page.locator('[data-record-booking-origin]');
    assert.deepEqual(await bookingOrigin.locator('strong').allTextContents(),['Запись:','Дата:','Канал:']);
    assert.match(await bookingOrigin.innerText(), /R025 Екатерина Ружицкая[\s\S]*02\.01\.2026[\s\S]*Ссылка/);
    assert.doesNotMatch(await bookingOrigin.innerText(), /Борис|R026|R002|05\.01\.2026/);
    await bookingOrigin.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await existingRecordQ.locator('[data-record-client-profile]').click();
    const profile=page.locator('.people-overview-q,.people-desktop-overview-q').last();
    const profileCard=profile.locator('[data-person-card]');
    await profileCard.waitFor({state:'visible'});
    assert.match(await profileCard.innerText(),/Борис/);
    assert.doesNotMatch(await profileCard.innerText(),/Екатерина/);
    await profile.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  };
  await verifyBookingInfo();
  await page.setViewportSize({width:1280,height:900});
  await assertPlainProfile();
  await checkToolbarSides();
  await verifyBookingInfo();
  await page.setViewportSize({width:390,height:844});
  console.log('PASS: Journal client correction opens existing search, saves the new client and preserves the booking');
  journalTestRecords=[beforeClientCorrection];
  journalPaidFixture=1000;
  await openPriceRecord();
  const assertMiniCardFooter=async({discount=true}={})=>{
    const card=existingRecordQ.locator('.record-confirmation-mini-card');
    await card.waitFor({state:'visible'});
    assert.deepEqual(await card.locator('.mini-card__record-stat-label').allTextContents(),discount?['Время','Скидка','Итого']:['Время','Итого']);
    assert.equal(await card.locator('[data-record-paid-amount]').count(),0);
  };
  await assertMiniCardFooter();
  assert.match((await paymentText()).replace(/\s/g,''),/^Коплате:14200₽$/,'Same header labels the remaining balance after the advance');
  console.log('PASS: saved partial advance is deducted from the header balance; mini-card has only the three approved labels');
  // Use the real existing paid-record Q and payment menu, not a mock view.
  // No query parameter: the regular Preview editor shows purpose as well.
  const purposeWrites = [];
  const recordWriteWatch = (request) => {
    if (isApi(request.url()) && !['GET','HEAD','OPTIONS'].includes(request.method()) &&
        /\/(finance|loyalty|inventory|business-state\/records)(?:\/|\?|$)/.test(request.url())) purposeWrites.push(request.url());
  };
  page.on('request', recordWriteWatch);
  await existingRecordQ.locator('[data-record-view-actions]').click();
  const editPayment = page.locator('.record-view-actions-popup [data-record-payment-correct]');
  assert.equal(await editPayment.innerText(), 'Изменить');
  assert.equal(await editPayment.getAttribute('aria-label'), 'Изменить платёж');
  await editPayment.click();
  const assignment = page.locator('[data-record-payment-correction-host]');
  const paymentChoice = page.locator('[data-record-payment-correction-list] [data-record-payment-correction-id]').first();
  await Promise.race([assignment.waitFor({state:'visible'}), paymentChoice.waitFor({state:'visible'})]).catch(async cause=>{
    throw new Error('Payment editor not opened: '+(await page.locator('body').innerText()).slice(-1800),{cause});
  });
  if (await paymentChoice.isVisible()) await paymentChoice.click();
  await assignment.waitFor({state:'visible'});
  assert.match((await assignment.locator('[data-record-payment-correction-summary]').innerText()).replace(/\s/g,''), /^1000₽$/);
  assert.equal(await assignment.locator('.list-entry').count(),0,'No oversized list cards inside payment correction');
  const isStagingPreview=['professional-volokovykh.msk1.amvera.tech','professional-volokovykh.msk1.amvera.dev'].includes(new URL(target).hostname);
  if(isStagingPreview){
    const disabledPurpose=assignment.locator('[data-record-payment-purpose-preview-only]');
    assert.equal(await disabledPurpose.getAttribute('aria-disabled'),'true','Preview-only selector cannot write without available real destinations');
    assert.equal(await disabledPurpose.evaluate(element=>element.inert),true);
    assert.match(await disabledPurpose.innerText(),/Предоплата/);
  } else {
    const purposeValue=assignment.locator('[data-record-payment-purpose-value]');
    assert.equal(await purposeValue.innerText(),'Предоплата');
    assert.equal(await assignment.locator('[data-record-payment-purpose-date] [data-ui-select-trigger]').count(),0,'No unbacked destination selector on other hosts');
  }
  const gaps = await assignment.evaluate(host=>{
    const summary = host.querySelector('[data-record-payment-correction-summary]').getBoundingClientRect();
    const row = host.querySelector('[data-record-payment-purpose-date] .two-column-layout');
    const [left,right] = [...row.children].map(c=>c.getBoundingClientRect());
    const purpose = row.getBoundingClientRect();
    return { gap: purpose.top-summary.bottom, display:getComputedStyle(host).display, sameRow:right.left>left.left&&Math.abs(right.top-left.top)<2 };
  });
  assert.equal(gaps.display,'flex');
  assert.ok(gaps.sameRow,'Purpose and original date are on one line');
  assert.ok(gaps.gap>=0&&gaps.gap<=16,'Payment layout must not spread rows vertically: '+JSON.stringify(gaps));
  const continuePayment = page.locator('[data-record-payment-correction-continue]');
  const correctionSave = page.locator('[data-record-payment-correction-submit]');
  assert.equal(await correctionSave.count(),0,'Opening the editor must not show Save');
  await continuePayment.waitFor({state:'visible'});
  assert.equal((await continuePayment.innerText()).replace(/\s/g,''),'Коплате:14200₽');
  assert.equal(await assignment.locator('[data-record-payment-inline-entry]').isVisible(),false);
  assert.equal((await assignment.locator('[data-record-payment-original-fields] [data-payment-allocation-amount="0"]').inputValue()).replace(/\s/g,''),'1000');
  const originalHeading = assignment.locator('[data-record-payment-correction-summary]');
  assert.ok(await originalHeading.evaluate(el=>Number(getComputedStyle(el).fontWeight)>=700),'Selected payment amount is an actual bold subheading');
  const currentEntryButton = existingRecordQ.locator('[data-record-view-payment]');
  const buttonColors = el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.color,s.borderColor];};
  assert.deepEqual(await continuePayment.evaluate(buttonColors),await currentEntryButton.evaluate(buttonColors),'Same primary H action as in Record');
  const oldRow = assignment.locator('[data-record-payment-original-fields] [data-payment-allocation-row="0"]');
  assert.ok(await oldRow.evaluate(node => {
    const source=node.querySelector('[data-ui-select-trigger]').getBoundingClientRect();
    const amount=node.querySelector('[data-payment-allocation-amount]').getBoundingClientRect();
    const amountRow=node.querySelector('.payment-allocation-amount-action').getBoundingClientRect();
    const remove=node.querySelector('[data-record-payment-remove]').getBoundingClientRect();
    return amount.top >= source.bottom && Math.abs(amountRow.width-source.width) < 3 &&
      remove.left>=amount.right && Math.abs(remove.right-amountRow.right)<3 &&
      Math.abs((remove.top+remove.height/2)-(amount.top+amount.height/2))<3;
  }),'Wallet occupies one row; the amount and its removal cross share the next row');
  const correctionDate = assignment.locator('[name="recordPaymentCorrectionDate"]');
  const originalCorrectionDate = await correctionDate.inputValue();
  const setCorrectionDate = value=>correctionDate.evaluate((node,v)=>{
    node.value=v; node.dispatchEvent(new Event('change',{bubbles:true}));
  },value);
  await setCorrectionDate('2026-01-03');
  await correctionSave.waitFor({state:'visible'});
  assert.equal(await continuePayment.count(),0,'Unsaved edits cannot be mistaken for a new payment');
  await setCorrectionDate(originalCorrectionDate);
  await continuePayment.waitFor({state:'visible'});
  assert.equal(await correctionSave.count(),0,'No Save when the original value is restored');
  const originalTopButton = await continuePayment.elementHandle();
  await continuePayment.click();
  const topup = assignment.locator('[data-record-payment-inline-entry]');
  await topup.locator('[data-payment-allocation-amount="0"]').waitFor({state:'visible'});
  assert.equal((await topup.locator('[data-payment-allocation-amount="0"]').inputValue()).replace(/\s/g,''),'14200');
  assert.equal(await topup.locator('button[data-record-payment-entry-submit]').count(),0,'No payment action below the fields');
  const topPaymentAction = page.locator('[data-record-payment-correction-primary] [data-record-payment-entry-submit]');
  assert.equal(await topPaymentAction.innerText(),'Оплатить');
  assert.ok(await originalTopButton.evaluate(btn=>btn.isConnected&&btn.hasAttribute('data-record-payment-entry-submit')),'Same header node changes purpose');
  assert.equal(await topPaymentAction.isEnabled(),false,'Cannot post before selecting a payment source');
  await topup.locator('[data-payment-allocation-row="0"] [data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="wallet:smoke-wallet-0"]').click();
  assert.ok(await topPaymentAction.isEnabled(),'One header action is enabled when the remainder has a wallet');
  assert.equal(await topup.locator('[data-record-payment-entry-submit]').count(),0);
  assert.equal(await assignment.isVisible(),true,'Primary action expands the remainder in the same editor');
  assert.equal(await topup.locator('[data-payment-allocation-row="0"] .two-column-layout').count(),0);
  await setCorrectionDate('2026-01-03');
  assert.equal(await topup.isVisible(),false,'Editing the old payment hides the new payment draft');
  await setCorrectionDate(originalCorrectionDate);

  assert.deepEqual(purposeWrites, [], 'Opening and editing an unsaved draft never mutates Core');
  page.off('request', recordWriteWatch);
  console.log('PASS: one upper payment button becomes Pay in the same Q; lower fields have no submit; no finance writes');
  await assignment.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await assignment.waitFor({state:'detached'});
  await assertMiniCardFooter();
  assert.match((await paymentText()).replace(/\s/g,''),/^Коплате:14200₽$/);
  await existingRecordQ.locator('[data-record-view-actions]').click();
  assert.ok(await recordActions.locator('[data-record-view-correct]').isEnabled(),'Started paid visit still has its edit action');
  assert.ok(await recordActions.locator('[data-record-view-cancel]').isEnabled(),'Started paid visit still has its cancellation action');
  await recordActions.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await recordActions.waitFor({state:'detached'});
  await page.clock.setSystemTime(new Date('2026-01-05T05:30:00Z'));
  const paidRecordChanges = [];
  const destructiveWatch = (request) => {
    if(isApi(request.url()) && ['DELETE','POST','PUT'].includes(request.method())) paidRecordChanges.push(request.url());
  };
  page.on('request',destructiveWatch);
  await existingRecordQ.locator('[data-record-view-actions]').click();
  const recordColumn = recordActions.getByRole('group',{name:'Запись', exact:true});
  const paymentColumn = recordActions.getByRole('group',{name:'Оплата', exact:true});
  assert.deepEqual(await recordColumn.locator('button').allTextContents(),['Изменить','Отменить']);
  assert.deepEqual(await paymentColumn.locator('button').allTextContents(),['Изменить','Возврат']);
  assert.ok((await recordActions.boundingBox()).width>unpaidMenuWidth,'The same Record column gains width only when Payment is present');
  assert.equal(await recordColumn.getByRole('heading',{name:'Запись',exact:true}).count(),1);
  assert.equal(await paymentColumn.getByRole('heading',{name:'Оплата',exact:true}).count(),1);
  const cancelColor=await recordColumn.locator('[data-record-view-cancel]').evaluate(node=>getComputedStyle(node).color);
  const refundColor=await paymentColumn.locator('[data-record-payment-refund]').evaluate(node=>getComputedStyle(node).color);
  const deleteColor=await recordActions.locator('[data-record-view-delete]').evaluate(node=>getComputedStyle(node).color);
  assert.equal(cancelColor,deleteColor,'Cancel uses the shared red foreground');
  assert.equal(refundColor,deleteColor,'Refund uses the shared red foreground');
  const groupGeometry = await recordActions.locator('.two-column-layout').evaluate(node => {
    const [left,right] = [...node.children].map(c=>c.getBoundingClientRect());
    const footer = node.parentElement.querySelector('.record-payment-menu-footer');
    const remove = footer.querySelector('[data-record-view-delete]').getBoundingClientRect();
    const row = node.getBoundingClientRect();
    const headings=[...node.querySelectorAll('h3')];
    return { twoColumns: right.left > left.left && Math.abs(left.top-right.top)<2,
      compactRight: remove.width>38 && remove.width<120 && Math.abs(remove.right-right.right)<4,
      separateFooter: remove.top-row.bottom>=10 && Math.abs(footer.getBoundingClientRect().width-row.width)<4,
      boldHeadings: headings.length===2 && headings.every(h=>Number(getComputedStyle(h).fontWeight)>=700),
      geometry: { width:remove.width, right:remove.right, columnRight:right.right, gap:remove.top-row.bottom } };
  });
  assert.ok(groupGeometry.twoColumns&&groupGeometry.compactRight&&groupGeometry.boldHeadings&&groupGeometry.separateFooter,JSON.stringify(groupGeometry));
  assert.equal(await recordActions.locator('[data-record-view-delete]').innerText(),'Удалить');
  const correction=page.locator('[data-record-creation-flow]');
  const correctionDay=()=>correction.locator('[data-records-calendar] [data-calendar-date="2026-01-05"][data-calendar-current-month="true"]');
  const startRecordCorrection=async(target)=>{
    if(!(await recordActions.isVisible()))await existingRecordQ.locator('[data-record-view-actions]').click();
    const originalMenuSize=await recordActions.boundingBox();
    await recordActions.locator('[data-record-view-correct]').click();
    const menu=page.locator('.record-move-popup [data-record-move-menu]');
    await menu.waitFor({state:'visible'});
    assert.equal(await menu.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true,'Move selector must be a separate anchored dropdown');
    const retainedMenuSize=await recordActions.boundingBox();
    assert.equal(retainedMenuSize.width,originalMenuSize.width);
    assert.equal(retainedMenuSize.height,originalMenuSize.height,'Opening the selector cannot expand the action menu');
    assert.equal(await correction.count(),0,'No full editor opens before an option is chosen');
    assert.doesNotMatch(await menu.innerText(),/Что изменить/);
    const workspaceLabel=await menu.locator('[data-record-move-target="workplace"]').evaluate(node=>{
      const range=document.createRange();range.selectNodeContents(node);
      const lines=[...range.getClientRects()];
      const button=node.getBoundingClientRect();
      return {text:node.textContent,nowrap:getComputedStyle(node).whiteSpace,lines:lines.length,fits:lines.every(line=>line.right<=button.right)};
    });
    assert.deepEqual(workspaceLabel,{text:'Рабочее пространство',nowrap:'nowrap',lines:1,fits:true});
    assert.deepEqual(await menu.locator('[data-record-move-target]:not(:disabled)').evaluateAll(rows=>rows.map(row=>row.dataset.recordMoveTarget)),['date','time','workplace']);
    assert.ok(await menu.locator('[data-record-move-target="person"]').isDisabled(),'Do not offer a write that can switch the payer');
    await menu.locator('[data-record-move-target="'+target+'"]').click();
  };
  const closeCorrection=async()=>{
    await correction.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await correction.waitFor({state:'detached'});
  };
  await startRecordCorrection('date');
  await correctionDay().click();
  await correction.locator('[data-records-time]:not(:disabled)').first().waitFor({state:'visible'});
  assert.equal(await correction.locator('[data-records-procedure]').count(),0,'Date transfer goes from date to time without services');
  await closeCorrection();
  await startRecordCorrection('time');
  await correction.locator('[data-records-time]:not(:disabled)').first().waitFor({state:'visible'});
  assert.equal(await correction.locator('[data-records-calendar],[data-records-procedure]').count(),0,'Time only must not open a calendar or services');
  await closeCorrection();
  await startRecordCorrection('workplace');
  await correction.locator('[data-records-workplace="smoke-day-b"]').click();
  await correctionDay().click();
  await correction.locator('[data-records-time]:not(:disabled)').first().waitFor({state:'visible'});
  assert.equal(await correction.locator('[data-records-procedure]').count(),0,'Workplace move keeps the prior services');
  await closeCorrection();
  console.log('PASS: Journal correction selector separates date, time and the workplace/date/time sequence without touching paid facts');
  await existingRecordQ.locator('[data-record-view-actions]').click();
  await recordActions.locator('[data-record-view-cancel]').click();
  await cancelX.waitFor({state:'visible'});
  assert.match(await cancelX.innerText(),/Платёж не возвращается автоматически/);
  await cancelX.locator('[data-record-view-cancel-no]').click();
  await cancelX.waitFor({state:'detached'});
  await existingRecordQ.locator('[data-record-view-actions]').click();
  await recordActions.locator('[data-record-view-delete]').click();
  await deleteX.waitFor({state:'visible'});
  assert.match(await deleteX.innerText(),/Запись и все её платежи будут удалены/);
  await deleteX.locator('.v2-confirmation-safe').click();
  await deleteX.waitFor({state:'detached'});
  assert.deepEqual(paidRecordChanges,[],'Inspecting/resolving dialogs safely cannot mutate a paid visit');
  page.off('request',destructiveWatch);
  console.log('PASS: paid or started Record has independent Record / Payment actions and one compact guarded deletion');
  journalSplitAdvance=true;
  await openPriceRecord();
  await existingRecordQ.locator('[data-record-view-actions]').click();
  await editPayment.click();
  await assignment.waitFor({state:'visible'});
  const split = assignment.locator('[data-record-payment-original-fields] [data-payment-allocation-row]');
  await split.first().waitFor({state:'visible'});
  assert.equal(await split.count(),2,'One payment can show two complete wallet rows');
  assert.equal(await assignment.locator('[data-record-payment-purpose-date]').count(),1,'One purpose/date row applies to all payment sources');
  assert.deepEqual(await split.locator('[data-payment-allocation-amount]').evaluateAll(nodes=>nodes.map(n=>n.value)),['400','600']);
  console.log('PASS: two wallets retain separate full-width source and amount fields under one purpose');
  journalSplitAdvance=false;
  twoReceiptAt='2026-01-04T15:15:27.347Z';
  await openPriceRecord();
  await existingRecordQ.locator('[data-record-view-actions]').click();
  await editPayment.click();
  const receiptA=assignment.locator('[data-record-payment-receipt="smoke-existing-advance"]');
  const receiptB=assignment.locator('[data-record-payment-receipt="smoke-second-advance"]');
  await receiptB.waitFor({state:'visible'});
  assert.equal(await assignment.locator('.list-entry').count(),0);
  assert.deepEqual((await assignment.locator('[data-record-payment-correction-summary]').allTextContents()).map(text=>text.replace(/\s/g,'')),['1000₽','500₽']);
  assert.equal(await receiptA.locator('[data-record-payment-purpose-date]').count(),1);
  assert.equal(await receiptB.locator('[data-record-payment-purpose-date]').count(),1);
  const oldDate=receiptA.locator('[name="recordPaymentCorrectionDate"]');
  const secondDate=receiptB.locator('[name="recordPaymentCorrectionDate"]');
  assert.equal(await oldDate.inputValue(),'2026-01-04');
  assert.equal(await secondDate.inputValue(),'2026-01-04');
  assert.doesNotMatch(await assignment.innerText(),/15:15|18:15/,'Exact time is retained but not shown');
  await secondDate.evaluate(n=>{n.value='2026-01-03';n.dispatchEvent(new Event('change',{bubbles:true}));});
  await Promise.all([
    page.waitForResponse(res=>res.request().method()==='PUT'&&res.url().endsWith('/finance/operations/smoke-second-advance')&&res.ok()),
    page.locator('[data-record-payment-correction-submit]').click(),
  ]);
  await page.locator('[data-record-payment-correction-submit]').waitFor({state:'detached'});
  assert.equal(await secondDate.inputValue(),'2026-01-03');
  assert.equal(receiptCorrectionWrites.length,1);
  assert.equal(receiptCorrectionWrites[0].id,'smoke-second-advance');
  assert.equal(receiptCorrectionWrites[0].patch.occurredAt,'2026-01-03T15:15:27.347Z');
  assert.equal(receiptCorrectionWrites[0].patch.serviceAmount,500);
  assert.equal(await oldDate.inputValue(),'2026-01-04');
  assert.equal((await receiptA.locator('[data-payment-allocation-amount="0"]').inputValue()).replace(/\s/g,''),'1000');
  console.log('PASS: two separately editable receipts in a single Q; saving one retains its exact time and never changes the other receipt');





  // The actual Journal record UI can save work after prepayment or closure.
  const afterPaymentWrites=[];
  const trackAfterPaymentWrite=request=>{
    if(isApi(request.url())&&!['GET','HEAD','OPTIONS'].includes(request.method())&&/\/finance(?:\/|\?|$)/.test(request.url()))
      afterPaymentWrites.push(request.url());
  };
  page.on('request',trackAfterPaymentWrite);
  twoReceiptAt='';
  const updatePaidDuration=async(minutes,expectedTo)=>{
    assert.ok(await existingRecordQ.locator('[data-record-view-sale]').isEnabled());
    await existingRecordQ.locator('[data-record-view-service-settings]').click();
    assert.equal(await page.locator('[data-record-view-add-service]').count(),1);
    await page.locator('[data-record-view-service-index="1"]').click();
    const durationField=page.locator('[name="recordProcedureDuration"]');
    await durationField.waitFor({state:'attached'});
    assert.equal(await page.locator('[data-record-procedure-price]').count(),1);
    assert.equal(await page.locator('[data-record-procedure-delete]').count(),0);
    await durationField.evaluate((node,value)=>{node.value=value;},String(minutes));
    await page.locator('[data-record-procedure-adjustment-save]').click();
    await durationField.waitFor({state:'detached',timeout:8000}).catch(async cause=>{
      const details=await page.evaluate(()=>({
        url:location.href, time:new Date().toISOString(),
        notice:[...document.querySelectorAll('.modal--top')].map(node=>node.innerText),
        fields:[...document.querySelectorAll('[data-record-procedure-adjustment-save]')].map(node=>({disabled:node.disabled,label:node.innerText}))
      }));
      throw new Error('Paid duration did not save: '+JSON.stringify({minutes,expectedTo,details,record:journalTestRecords[0],errors}),{cause});
    });
    assert.equal(journalTestRecords[0].procedures[1].duration,minutes);
    assert.equal(journalTestRecords[0].procedures[1].cost,9000);
    assert.equal(journalTestRecords[0].to,expectedTo);
    assert.equal(journalPriceSettlement.planTotal,15200);
  };
  await openPriceRecord();
  await assertMiniCardFooter();
  await updatePaidDuration(45,'11:45');
  await assertMiniCardFooter();
  assert.match((await paymentText()).replace(/\s/g,''),/^Коплате:14200₽$/);
  journalPaidFixture=15200;
  journalClosedPriceFixture=true;
  journalPaidSaleFixture=true;
  quickSaleUiFixture=true;
  await openPriceRecord({paid:true});
  await assertMiniCardFooter();
  await existingRecordQ.getByText(/^К оплате:\s*0\s*₽$/).waitFor({state:'visible'});
  await updatePaidDuration(30,'11:30');
  // Same real Journal selector: toggle the incorrect service off, select the
  // correct one, save exactly once. Backend fixture returns the exact receipt.
  const formerPriceRecord=structuredClone(journalTestRecords[0]),formerPriceSettlement=structuredClone(journalPriceSettlement);
  const formerProcedureCatalog=journalTestProcedures;
  const shatush={id:'smoke-shatush-correction',name:'Шатуш',duration:90,cost:8000,workplaces:[{workplaceId:'smoke-day-a'}]};
  journalTestProcedures=[...journalTestProcedures,{id:'smoke-roots-correction',name:'Окраска корней',duration:60,cost:7000,workplaces:[{workplaceId:'smoke-day-a'}]},shatush];
  const formerPaid=journalPaidFixture,formerClosed=journalClosedPriceFixture;
  const restoreHistoricalGearClock=await page.evaluate(()=>Date.now());
  await page.clock.setSystemTime(new Date('2026-01-06T12:00:00Z'));
  journalPaidFixture=0;journalClosedPriceFixture=false;
  journalTestRecords=[{...structuredClone(formerPriceRecord),procedures:[shatush,...formerPriceRecord.procedures],
    consumablesPosted:true,consumableTemplates:[{procedureId:shatush.id,groups:[{name:'Длина',items:[{itemId:'smoke-stock-a',quantity:10,unit:'г'}]}]}]}];
  journalPriceSettlement={...structuredClone(formerPriceSettlement),items:[{sourceType:'procedure',sourceId:shatush.id,name:shatush.name,price:8000,pricePercent:20,planAmount:6400},...formerPriceSettlement.items],
    serviceTotal:27000,planTotal:21600};
  const unpaidId=journalTestRecords[0].id,unpaidDate=journalTestRecords[0].date,unpaidTo=journalTestRecords[0].to;
  const openGear=async()=>{await existingRecordQ.locator('[data-record-view-service-settings]').click();await page.locator('[data-record-view-add-service]').click();};
  const gear=page.locator('[data-record-creation-flow]'),saveGear=gear.locator('[data-records-procedures-next]');
  await openPriceRecord();
  await openGear();
  assert.equal(await saveGear.isDisabled(),true,'Unchanged set is not a write');
  await gear.locator('[data-records-procedure="'+shatush.id+'"]').click();
  assert.equal(await saveGear.isEnabled(),true,'Only unchecking Шатуш on an old unpaid visit enables Save');
  await gear.locator('[data-records-procedure="smoke-color"]').click();
  await gear.locator('[data-records-procedure="smoke-cut"]').click();
  assert.equal(await saveGear.isDisabled(),true,'Empty service set is rejected');
  await gear.locator('[data-records-procedure="smoke-color"]').click();
  await gear.locator('[data-records-procedure="smoke-cut"]').click();
  assert.equal(await saveGear.isEnabled(),true);
  await saveGear.click();await gear.waitFor({state:'detached'});
  assert.deepEqual(journalTestRecords[0].procedures.map(item=>item.id),['smoke-color','smoke-cut']);
  assert.equal(journalTestRecords[0].id,unpaidId);assert.equal(journalTestRecords[0].date,unpaidDate);assert.equal(journalTestRecords[0].to,unpaidTo);
  assert.equal(journalPriceSettlement.planTotal,15200);assert.equal(journalPaidFixture,0);
  assert.equal(journalTestRecords[0].historicalProcedures[0].id,shatush.id);
  await recordToolbar.locator('[data-record-view-consumables]').click();
  await expenseTable.waitFor({state:'visible'});
  assert.match(await expenseTable.innerText(),/Шатуш · история/);
  await expenseQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await expenseQ.waitFor({state:'detached'});
  await openGear();
  await gear.locator('[data-records-procedure="'+shatush.id+'"]').click();
  assert.equal(await saveGear.isEnabled(),true,'Only adding one service also enables Save');
  await saveGear.click();await gear.waitFor({state:'detached'});
  assert.equal(journalTestRecords[0].procedures.length,3);assert.equal(journalTestRecords[0].historicalProcedures.length,0);
  assert.equal(journalTestRecords[0].consumableTemplates[0].procedureId,shatush.id);assert.equal(journalTestRecords[0].to,unpaidTo);
  assert.equal(journalPriceSettlement.planTotal,21600);
  console.log('PASS: actual old unpaid gear unchecks Шатуш and saves without a replacement; empty/unchanged disabled, archive visible in existing expense editor, pure addition restores service without copying recipe');
  await page.clock.setSystemTime(new Date(restoreHistoricalGearClock));
  journalPaidFixture=formerPaid;journalClosedPriceFixture=formerClosed;
  journalTestRecords=[structuredClone(formerPriceRecord)];journalPriceSettlement=structuredClone(formerPriceSettlement);
  const correctionCount=journalProcedureCorrectionWrites.length;
  await openPriceRecord({paid:true});
  await existingRecordQ.locator('[data-record-view-service-settings]').click();
  await page.locator('[data-record-view-add-service]').click();
  const chooser=page.locator('[data-record-creation-flow]');
  await chooser.locator('[data-records-procedure="smoke-color"]').click();
  await chooser.locator('[data-records-procedure="smoke-roots-correction"]').click();
  assert.equal(await chooser.locator('[data-records-procedures-next]').innerText(),'Сохранить');
  assert.equal(journalProcedureCorrectionWrites.length,correctionCount);
  await chooser.locator('[data-records-procedures-next]').click();
  await chooser.waitFor({state:'detached'});
  assert.equal(journalProcedureCorrectionWrites.length,correctionCount+1);
  assert.deepEqual(journalProcedureCorrectionWrites.at(-1).procedureIds,['smoke-roots-correction','smoke-cut']);
  assert.equal(journalTestRecords[0].procedures[0].duration,formerPriceRecord.procedures[0].duration);
  assert.equal(journalTestRecords[0].to,formerPriceRecord.to);
  await existingRecordQ.getByText(/Переплата/).waitFor({state:'visible'});
  assert.equal(journalPaidFixture,15200);
  assert.equal(journalPriceSettlement.planTotal,12800);
  assert.equal(await existingRecordQ.getByText('Окраска корней',{exact:false}).count()>0,true);
  journalTestRecords=[formerPriceRecord];journalPriceSettlement=formerPriceSettlement;journalTestProcedures=formerProcedureCatalog;
  await openPriceRecord({paid:true});
  console.log('PASS: existing mobile Journal selector corrects one paid service; actual duration and payment stay, overpayment visible');
  const applyTestSale=async()=>{
    await existingRecordQ.locator('[data-record-view-sale]').click();
    await sale.waitFor({state:'visible'});
    await choose();
    await sale.locator('[data-sale-quantity-row]:not(:disabled)').first().fill('2');
    const readsBeforeSave=journalRecordReadsForSale;
    const write=page.waitForResponse(response=>response.url().endsWith('/business-state/records/smoke-price-record')&&response.request().method()==='PUT');
    await sale.locator('[data-sale-save]').click();
    await write;
    assert.equal(journalRecordReadsForSale,readsBeforeSave,'Save must not wait on another read of the entire Journal');
  };
  journalSaleOutOfStock=true;
  await applyTestSale();
  await sale.getByText('Недостаточный остаток: Тестовый шампунь',{exact:true}).waitFor({state:'visible'});
  await sale.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await sale.waitFor({state:'detached'});
  // Retry the duration immediately, in the same Record, while the sale is still impossible.
  await updatePaidDuration(35,'11:35');
  assert.equal((journalTestRecords[0].products||[]).length,0,'Rejected sale must never enter a later duration payload');
  journalSaleOutOfStock=false;
  await applyTestSale();
  await page.waitForFunction(()=>!document.querySelector('.sale-x')||document.querySelector('.sale-x [data-sale-error]')?.textContent?.trim(),null,{timeout:10000});
  if(await sale.isVisible())throw new Error('Paid Record sale did not save: '+await sale.locator('[data-sale-error]').innerText());
  assert.equal(journalTestRecords[0].products.length,1);
  assert.equal(journalTestRecords[0].products[0].inventoryItemId,'smoke-sale-shampoo');
  assert.equal(journalTestRecords[0].products[0].quantity,2);
  await assertMiniCardFooter();
  assert.match((await paymentText()).replace(/\s/g,''),/^Коплате:1500₽$/);
  assert.deepEqual(afterPaymentWrites,[],'A duration edit or added sale never writes, deletes or repeats an old payment');
  page.off('request',trackAfterPaymentWrite);
  journalPaidSaleFixture=false;
  journalClosedPriceFixture=false;
  quickSaleUiFixture=false;
  journalPaidFixture=1000;
  console.log('PASS: Journal updates service duration after prepayment and closure, adds a product to a paid Record and retains its previous receipt');

  // Save a date-only move to the synthetic Record endpoint and verify the sent facts.
  journalDays.push({date:'2026-01-06',workplaceId:'smoke-day-a',from:'10:00',to:'14:00'});
  const beforeDateMove=structuredClone(journalTestRecords[0]);
  await openPriceRecord();
  await startRecordCorrection('date');
  await correction.locator('[data-calendar-date="2026-01-06"][data-calendar-current-month="true"]').click();
  const nextTime=correction.locator('[data-records-time]:not(:disabled)').first();
  const expectedNewStart=await nextTime.getAttribute('data-records-time');
  assert.notEqual(expectedNewStart,beforeDateMove.from,'New fixture day must offer a different time');
  await nextTime.click();
  const savedDateRequest=page.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith('/business-state/records/smoke-price-record')&&response.ok());
  await correction.locator('[data-records-confirm]').click();
  await savedDateRequest;
  await correction.waitFor({state:'detached'});
  assert.equal(journalTestRecords[0].date,'2026-01-06');
  assert.equal(journalTestRecords[0].from,expectedNewStart,'Date change uses the selected time');
  for(const key of ['person','workplaceId','products','procedures','createdBy'])
    assert.deepEqual(journalTestRecords[0][key],beforeDateMove[key],'Date-only change preserves '+key);
  console.log('PASS: date and selected time reach the existing Record API without changing participant, products or services');

  // A move across workplaces must keep the original Record, procedure duration and receipt.
  const shortProcedure={...journalTestRecords[0].procedures[0],duration:40,cost:3000};
  Object.assign(journalTestRecords[0],{date:'2026-01-05',from:'09:00',to:'09:40',procedures:[shortProcedure],products:[]});
  journalPriceSettlement={items:[{sourceType:'procedure',sourceId:shortProcedure.id,name:shortProcedure.name,price:3000,planAmount:3000}],serviceTotal:3000,planTotal:3000};
  const beforeWorkspaceMove=structuredClone(journalTestRecords[0]);
  await openPriceRecord();
  await assertMiniCardFooter({discount:false});
  const financeWritesDuringWorkspaceMove=[];
  const watchWorkspaceFinance=request=>{
    if(isApi(request.url())&&!['GET','HEAD','OPTIONS'].includes(request.method())&&/\/finance(?:\/|\?|$)/.test(new URL(request.url()).pathname))
      financeWritesDuringWorkspaceMove.push(request.url());
  };
  page.on('request',watchWorkspaceFinance);
  await assertMiniCardFooter({discount:false});
  assert.match((await paymentText()).replace(/\s/g,''),/^Коплате:2000₽$/);
  await startRecordCorrection('workplace');
  await correction.locator('[data-records-workplace="smoke-day-b"]').click();
  await correctionDay().click();
  await correction.locator('[data-records-time]:not(:disabled)').first().click();
  const savedWorkplaceRequest=page.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith('/business-state/records/smoke-price-record')&&response.ok());
  await correction.locator('[data-records-confirm]').click();
  await savedWorkplaceRequest;
  await correction.waitFor({state:'detached'});
  assert.equal(journalTestRecords[0].id,beforeWorkspaceMove.id);
  assert.equal(journalTestRecords[0].workplaceId,'smoke-day-b');
  for(const key of ['person','products','procedures','createdBy'])
    assert.deepEqual(journalTestRecords[0][key],beforeWorkspaceMove[key],'Moving workplaces preserves '+key);
  const toMinutes=value=>{const [h,m]=value.split(':').map(Number);return h*60+m;};
  assert.equal(toMinutes(journalTestRecords[0].to)-toMinutes(journalTestRecords[0].from),
    toMinutes(beforeWorkspaceMove.to)-toMinutes(beforeWorkspaceMove.from));
  await assertMiniCardFooter({discount:false});
  assert.match((await paymentText()).replace(/\s/g,''),/^Коплате:2000₽$/);
  await existingRecordQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await existingRecordQ.waitFor({state:'detached'});
  assert.equal(journalTestRecords[0].date,'2026-01-05');
  await openPriceRecord({workspace:'smoke-day-b'});
  await assertMiniCardFooter({discount:false});
  assert.match((await paymentText()).replace(/\s/g,''),/^Коплате:2000₽$/);
  await existingRecordQ.locator('[data-record-view-actions]').click();
  assert.ok(await recordActions.locator('[data-record-payment-correct]').isEnabled(),'Same paid record still has the payment actions in its new workplace');
  assert.deepEqual(financeWritesDuringWorkspaceMove,[]);
  await recordActions.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await recordActions.waitFor({state:'detached'});
  page.off('request',watchWorkspaceFinance);
  console.log('PASS: workplace transfer and reopening the same Record preserve duration, original prepayment and its payment menu without financial mutations');

  // Isolate filter navigation from the finance and expense-history scenarios.
  enableJournalList=true;
  // Next: independent default-selection scenario, not the explicit Day deck checked above.
  await page.evaluate(()=>{
    const key='professional:workplace-context:journal';
    const current=JSON.parse(localStorage.getItem(key)||'{}');
    delete current.visibleWorkplaceIds;
    localStorage.setItem(key,JSON.stringify(current));
  });
  const longJournalWorkplace = 'Очень длинное название рабочего пространства, которое точно не помещается на экране телефона';
  journalWorkplaces=[...journalWorkplaceFixture.map(workplace=>workplace.key==='smoke-day-b'?{...workplace,name:longJournalWorkplace}:workplace),
    {key:'smoke-day-off',name:'Тестовое пространство выходного',from:'09:00',to:'12:00',timeZone:'Europe/Moscow'},
  ];
  journalDays=[
    {date:'2026-01-05',workplaceId:'smoke-day-a',from:'09:00',to:'12:00'},
    {date:'2026-01-05',workplaceId:'smoke-day-b',from:'13:00',to:'17:00'},
    {date:'2026-01-07',workplaceId:'smoke-day-off',from:'09:00',to:'12:00'},
    {date:'2026-01-08',workplaceId:'smoke-day-a',from:'12:00',to:'15:00'},
    {date:'2026-01-09',workplaceId:'smoke-day-b',from:'10:00',to:'18:00'},
    {date:'2026-01-10',workplaceId:'smoke-day-b',from:'10:00',to:'18:00'},
  ];
  journalTestRecords=[
    ['smoke-journal-record-a','smoke-day-a','10:00','11:00'],
    ['smoke-journal-record-b1','smoke-day-b','14:00','15:00'],
    ['smoke-journal-record-b2','smoke-day-b','15:00','15:30'],
  ].map(([id,workplaceId,from,to])=>({id,workplaceId,date:'2026-01-05',from,to,
    historicalVisit:id==='smoke-journal-record-b2'?'Не пришёл':'',
    person:{key:'smoke-journal-person',name:'Тестовый клиент',surname:'Оченьдлиннаяфамилияклиента',uei:id.endsWith('b1')?'T001':'T002',phone:'+79999999999'},procedures:[{id:'smoke-journal-service',name:'Тестовая услуга записи',cost:1000}]}));
  await page.clock.setSystemTime(new Date(2026,0,5,12,0));
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  const choiceRecordA=page.locator('[data-journal-timeline-host] [data-time-usage="smoke-journal-record-a"]');
  await choiceRecordA.waitFor({state:'visible'});
  const journalView = label => shell.getByRole('tab', { name: label, exact: true });
  const calendarJan5 = page.locator('[data-journal-month-calendar] [data-calendar-date="2026-01-05"][data-calendar-current-month="true"]');
  const monthPager=page.locator('[data-journal-month-pager]');
  const monthSpace=monthPager.locator('[data-journal-mobile-day-current]');
  const mobileListPager=page.locator('[data-journal-mobile-list-pager]');
  const mobileListSpace=mobileListPager.locator('[data-journal-mobile-day-current]');
  const currentPager=()=>monthPager.or(mobileListPager);
  const currentPagerSpace=()=>currentPager().locator('[data-journal-mobile-day-current]');
  const assertPickerSelection = async id => {
    journalPicker = await openJournalPicker();
    assert.equal(await currentPagerSpace().getAttribute('data-journal-mobile-day-current'),id);
    assert.equal(await journalPicker.locator(`[data-journal-workplace-visible="${id}"]`).isChecked(),true);
    assert.ok(await journalPicker.locator('[data-journal-workplace-visible]').count()>1,'House offers visibility checkboxes, not a single selection');
  };
  const pickSpace = async id => {
    const check=journalPicker.locator(`[data-journal-workplace-visible="${id}"]`);
    if(await check.isChecked())await closeJournalPicker(journalPicker);
    else {
      await check.click();
      await journalPicker.waitFor({state:'detached'});
    }
    const prev=currentPager().locator('[data-journal-workplace-step="-1"]');
    const next=currentPager().locator('[data-journal-workplace-step="1"]');
    const shown=()=>currentPagerSpace().getAttribute('data-journal-mobile-day-current');
    if(await shown()===id)return;
    while(await prev.count()&&await prev.isEnabled())await prev.click();
    while(await shown()!==id&&await next.count()&&await next.isEnabled())await next.click();
    assert.equal(await shown(),id);
  };
  const assertListRecords = async expected => {
    await page.waitForFunction(count => document.querySelectorAll('[data-journal-list-record]').length === count, expected.length);
    assert.deepEqual((await page.locator('[data-journal-list-record]').evaluateAll(nodes => nodes.map(node => node.dataset.journalListRecord))).sort(), expected);
  };
  await journalView('Месяц').click();
  assert.match(await calendarJan5.innerText(), /1 зап\./, 'Day choice filters Month');
  assert.equal(await monthPager.evaluate(node=>!node.closest('[data-v2-z-header]')&&Boolean(node.previousElementSibling?.hasAttribute('data-v2-body-scrollport')||node.parentElement.previousElementSibling?.hasAttribute('data-v2-body-scrollport'))),true,'Mobile Month uses the bottom workplace pager');
  await assertPickerSelection('smoke-day-a');
  await pickSpace('smoke-day-b');
  assert.match(await calendarJan5.innerText(), /2 зап\./, 'Changing Month choice filters calendar immediately');
  const graphButton=journalTools.locator('[data-journal-mobile-graph]');
  const mobileActionOrder=()=>journalTools.locator('button:visible').evaluateAll(nodes=>nodes.map(node=>['workplaces','graph','report','time','create-menu'].find(key=>node.hasAttribute('data-journal-mobile-'+key)||node.hasAttribute('data-journal-'+key))));
  await graphButton.waitFor({state:'visible'});
  assert.deepEqual(await mobileActionOrder(),['workplaces','graph','report','create-menu']);
  assert.equal(await graphButton.getAttribute('aria-label'),'График');
  assert.equal(await graphButton.getAttribute('aria-pressed'),'false');
  const graphBackground=()=>graphButton.evaluate(node=>getComputedStyle(node).backgroundColor);
  assert.equal(await graphBackground(),'rgb(255, 255, 255)');
  const graphBox=await graphButton.boundingBox();
  assert.deepEqual([graphBox.width,graphBox.height],[36,36]);
  await assertPickerSelection('smoke-day-b');
  assert.equal(await journalPicker.locator('[data-journal-graph-mode]').count(),0,'The House menu is only a workplace chooser');
  await pickSpace('smoke-day-b');
  await graphButton.click();
  const graphCalendar=page.locator('[data-journal-graph-calendar]');
  await graphCalendar.waitFor({state:'visible'});
  assert.equal(await graphButton.getAttribute('aria-pressed'),'true');
  assert.equal(await graphBackground(),'rgb(224, 214, 214)');
  assert.deepEqual(await mobileActionOrder(),['workplaces','graph','time']);
  assert.equal(await journalTools.locator('[data-journal-create-menu]').count(),0,'Graph never offers creation actions');
  const graphApply=journalTools.locator('[data-timetable-apply]');
  assert.equal(await graphApply.isVisible(),false,'No schedule action before choosing dates');
  const graphPager=page.locator('[data-journal-graph-pager]');
  const mobileGraphSpace=graphPager.locator('[data-journal-mobile-day-current]');
  assert.equal(await mobileGraphSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-b');
  assert.equal(await shell.locator('.v2-header__title').innerText(),'График','Mobile Graph title stays on H and does not repeat the workspace');
  journalPicker=await openJournalPicker();
  const graphOffCheck=journalPicker.locator('[data-journal-workplace-visible="smoke-day-off"]');
  assert.equal(await journalPicker.locator('[data-journal-workplace-visible="smoke-day-a"]').isChecked(),true);
  assert.equal(await journalPicker.locator('[data-journal-workplace-visible="smoke-day-b"]').isChecked(),true);
  assert.equal(await graphOffCheck.isChecked(),false);
  const scopeDaysBefore=JSON.stringify(journalDays);
  await graphOffCheck.click();
  await journalPicker.waitFor({state:'detached'});
  assert.equal(await mobileGraphSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-b','Enabling another graph page does not switch the edited space');
  await graphPager.locator('[data-journal-workplace-step="1"]').click();
  assert.equal(await mobileGraphSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-off');
  assert.match(await graphCalendar.locator('[data-calendar-date="2026-01-07"]').getAttribute('class'),/is-working/,'Graph edits the selected workplace only');
  await graphPager.locator('[data-journal-workplace-step="-1"]').click();
  assert.equal(await mobileGraphSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-b');
  assert.equal(JSON.stringify(journalDays),scopeDaysBefore,'Changing Graph visibility never writes shifts');
  const graphClock=journalTools.locator('[data-journal-mobile-time]');
  const graphTime=page.locator('.v2-layer-portal.is-anchored .modal--time-range-sheet');
  await graphClock.click();
  await graphTime.waitFor({state:'visible'});
  const graphClockBox=await graphClock.boundingBox(),graphTimeBox=await graphTime.boundingBox();
  assert.ok(graphTimeBox.width<=240.5&&graphTimeBox.y>=graphClockBox.y+graphClockBox.height-1,'Graph time opens in a compact dropdown under the clock');
  assert.equal(await graphTime.locator('[name="dayWorkplaceFrom"]').inputValue(),'10:00');
  assert.equal(await graphTime.locator('[name="dayWorkplaceTo"]').inputValue(),'13:00');
  assert.equal(await graphTime.locator('.modal-title p').count(),0,'No fine-print instructions in the time dropdown');
  await graphTime.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await graphTime.waitFor({state:'detached'});
  const freeGraphDate=graphCalendar.locator('[data-calendar-date="2026-01-08"][data-calendar-current-month="true"]');
  await freeGraphDate.click();
  await graphApply.waitFor({state:'visible'});
  assert.equal(await graphApply.innerText(),'Рабочий');
  assert.equal(await journalTools.locator('button').last().getAttribute('data-timetable-apply'),'');
  assert.equal(await page.locator('[data-journal-month-actions] [data-timetable-apply]').count(),0,'No duplicate bottom action');
  await freeGraphDate.click();
  assert.equal(await graphApply.isVisible(),false);
  await graphCalendar.locator('[data-calendar-date="2026-01-05"][data-calendar-current-month="true"]').click();
  await graphApply.waitFor({state:'visible'});
  assert.equal(await graphApply.innerText(),'Выходной');
  assert.equal(await graphApply.evaluate(node=>node.classList.contains('ui-button--danger')),true);
  await graphCalendar.locator('[data-calendar-date="2026-01-05"][data-calendar-current-month="true"]').click();
  await graphClock.click();
  await graphTime.locator('[data-time-open]').first().click();
  const graphWheel=page.locator('.v2-layer-portal.is-anchored .modal--time-picker-sheet');
  await graphWheel.waitFor({state:'visible'});
  const nextMinute=graphWheel.locator('[data-time-wheel-type="minutes"][data-value="1"][data-cycle="2"]');
  await graphWheel.locator('[data-time-wheel-type="minutes"][data-value="0"].is-selected').waitFor();
  await nextMinute.click();
  await graphWheel.locator('[data-time-save]').click();
  await graphWheel.waitFor({state:'detached'});
  assert.equal(await graphTime.locator('[name="dayWorkplaceFrom"]').inputValue(),'10:01','Graph accepts minute corrections');
  await graphTime.getByRole('button',{name:'Готово',exact:true}).click();
  await graphTime.waitFor({state:'detached'});
  assert.equal(await graphApply.isVisible(),false,'Choosing hours alone does not apply the schedule');
  await graphClock.click();
  assert.equal(await graphTime.locator('[name="dayWorkplaceFrom"]').inputValue(),'10:01','Draft hours reopen with the correction');
  await graphTime.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await graphTime.waitFor({state:'detached'});
  await freeGraphDate.click();
  const jan9=graphCalendar.locator('[data-calendar-date="2026-01-09"][data-calendar-current-month="true"]');
  const jan10=graphCalendar.locator('[data-calendar-date="2026-01-10"][data-calendar-current-month="true"]');
  await jan9.click();
  assert.equal(await jan9.getAttribute('aria-pressed'),'false','Prepared hours must not allow mixed dates, off-day first');
  assert.equal(await graphApply.innerText(),'Рабочий');
  await freeGraphDate.click();
  await jan9.click();
  await jan10.click();
  await graphClock.click();
  assert.equal(await graphTime.locator('[name="dayWorkplaceTo"]').inputValue(),'18:00','Existing shifts provide the prefilled hours');
  await graphTime.locator('[data-time-open]').last().click();
  await graphWheel.locator('[data-time-wheel-type="hours"][data-value="18"].is-selected').waitFor();
  await graphWheel.locator('[data-time-wheel-type="hours"][data-value="17"][data-cycle="2"]').click();
  await graphWheel.locator('[data-time-save]').click();
  await graphWheel.waitFor({state:'detached'});
  assert.equal(await graphTime.locator('[name="dayWorkplaceTo"]').inputValue(),'17:00');
  await graphTime.getByRole('button',{name:'Готово',exact:true}).click();
  await graphTime.waitFor({state:'detached'});
  await freeGraphDate.click();
  assert.equal(await freeGraphDate.getAttribute('aria-pressed'),'false','Prepared hours must not allow mixed dates, workday first');
  assert.equal(await graphApply.innerText(),'Сохранить');
  assert.match(await jan9.innerText(),/18:00/,'Draft does not change the displayed shift until saved');
  const saveGraphDays=page.waitForResponse(response=>response.url().endsWith('/business-state/operational/days')&&response.request().method()==='PUT'&&response.ok());
  await graphApply.click();
  const savedGraphDays=(await (await saveGraphDays).json()).value;
  for (const date of ['2026-01-09','2026-01-10']) {
    assert.equal(savedGraphDays.find(day=>day.workplaceId==='smoke-day-b'&&day.date===date)?.to,'17:00');
  }
  assert.ok(!savedGraphDays.some(day=>day.workplaceId==='smoke-day-b'&&day.date==='2026-01-08'),'Correction never writes an off day');
  assert.match(await jan9.innerText(),/17:00/);
  assert.match(await jan10.innerText(),/17:00/);
  await jan9.click();
  assert.equal(await graphApply.innerText(),'Выходной','Normal day-off action returns after saving hours');
  await jan9.click();
  await graphClock.click();
  await graphTime.getByRole('button',{name:'Готово',exact:true}).click();
  await graphTime.waitFor({state:'detached'});
  await freeGraphDate.click();
  const jan11=graphCalendar.locator('[data-calendar-date="2026-01-11"][data-calendar-current-month="true"]');
  await jan11.click();
  assert.equal(await graphApply.innerText(),'Рабочий');
  await graphApply.click();
  const graphConflict=page.locator('[data-v2-q="true"]').filter({has:page.locator('[data-timetable-conflict-rows]')});
  await graphConflict.waitFor({state:'visible'});
  const graphConflictDate=graphConflict.locator('[data-timetable-conflict-row]').filter({has:page.locator('[data-timetable-conflict-date][datetime="2026-01-08"]')});
  assert.equal(await graphConflictDate.locator('[data-timetable-conflict-participant]').count(),2,'Both spaces share the existing conflict Q');
  assert.equal(journalDays.some(day=>day.workplaceId==='smoke-day-b'&&['2026-01-08','2026-01-11'].includes(day.date)),false,'No dates saved while the conflict is unresolved');
  const graphConflictSave=graphConflict.locator('[data-v2-q-header] [data-timetable-conflicts-save]');
  await graphConflictSave.click();
  assert.match(await graphConflictDate.locator('[data-timetable-conflict-error]').innerText(),/пересекается/);
  assert.equal(journalDays.some(day=>day.workplaceId==='smoke-day-b'&&day.date==='2026-01-11'),false,'Unresolved Q still writes no part of the batch');
  await graphConflictDate.locator('[name="timetableConflictTo0_0"]').evaluate(input=>{input.value='12:00';});
  const createGraphDays=page.waitForResponse(response=>response.url().endsWith('/business-state/operational/days')&&response.request().method()==='PUT'&&response.ok());
  await graphConflictSave.click();
  const createdGraphDays=(await (await createGraphDays).json()).value;
  await graphConflict.waitFor({state:'detached'});
  for (const [date,end] of [['2026-01-08','12:00'],['2026-01-11','13:00']]) {
    const day=createdGraphDays.find(day=>day.workplaceId==='smoke-day-b'&&day.date===date);
    assert.deepEqual([day?.from,day?.to],['10:00',end],'Off days save the corrected or prepared interval as appropriate');
  }
  assert.equal(createdGraphDays.find(day=>day.workplaceId==='smoke-day-a'&&day.date==='2026-01-08')?.from,'12:00','Adjacent shifts can meet at the same time');
  await graphButton.click();
  await graphCalendar.waitFor({state:'detached'});
  await journalView('День').click();
  journalPicker=await openJournalPicker();
  assert.equal(await graphOffCheck.isChecked(),true,'A space enabled while editing Graph is also enabled in the mobile Day');
  await closeJournalPicker(journalPicker);
  await journalView('Месяц').click();
  assert.equal(await graphButton.getAttribute('aria-pressed'),'false');
  assert.equal(await graphBackground(),'rgb(255, 255, 255)');
  assert.deepEqual(await mobileActionOrder(),['workplaces','graph','report','create-menu']);
  assert.match(await calendarJan5.innerText(), /2 зап\./,'Returning from Graph retains the selected workplace and month');
  console.log('PASS: shared calendar icon opens the working schedule for the current workplace, with working time and selectable dates');
  await journalView('Список').click();
  await assertListRecords(['smoke-journal-record-b1', 'smoke-journal-record-b2']);
  assert.equal(await mobileListSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-b');
  const footerLayout=await mobileListPager.evaluate(node=>{
    const list=node.previousElementSibling;
    return Boolean(list?.matches('[data-journal-mobile-list-content][data-v2-body-scrollport]'))
      && !node.closest('[data-v2-z-header]')
      && node.getBoundingClientRect().top>=list.getBoundingClientRect().bottom-1;
  });
  assert.equal(footerLayout,true,'Mobile List uses a footer outside its scrolling records');
  const recordCard = page.locator('[data-journal-list-record="smoke-journal-record-b1"]');
  const confirmationSelector='[data-status-expires-at][aria-label="Запись подтверждена"]';
  const restoreConfirmationClock=await page.evaluate(()=>Date.now());
  await page.clock.setSystemTime(new Date('2026-01-05T08:30:00Z'));
  assert.equal(await recordCard.locator(confirmationSelector).count(),0);
  await recordCard.click();
  const confirmationQ=page.locator('.record-view-q').last();
  const confirmedToggle=confirmationQ.locator('[data-record-view-confirmed]');
  await confirmedToggle.waitFor({state:'visible'});
  const bookConfirmed=page.waitForResponse(response=>response.url().includes('/business-state/record-events/')&&response.request().method()==='PUT'&&response.ok());
  await confirmedToggle.click();
  await bookConfirmed;
  await confirmationQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await confirmationQ.waitFor({state:'detached'});
  await recordCard.locator(confirmationSelector).waitFor({state:'visible'});
  assert.equal(await page.locator('[data-journal-list-record="smoke-journal-record-b2"]').locator(confirmationSelector).count(),0);
  await journalView('День').click();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  const confirmedDayBooking=page.locator('[data-time-usage="smoke-journal-record-b1"]');
  await confirmedDayBooking.waitFor({state:'visible'});
  await confirmedDayBooking.locator(confirmationSelector).waitFor({state:'visible'});
  await page.clock.setSystemTime(new Date('2026-01-05T11:01:00Z'));
  await page.clock.runFor(15000);
  assert.equal(await page.locator('[data-time-usage="smoke-journal-record-b1"]').locator(confirmationSelector).count(),0,'The mark expires at the workplace-local appointment start');
  await page.clock.setSystemTime(new Date(restoreConfirmationClock));
  await journalView('Список').click();
  assert.equal(await recordCard.locator('.list-entry__overline').innerText(),longJournalWorkplace);
  assert.match(await recordCard.locator('.list-entry__main').innerText(),/Тестовый клиент[\s\S]*\+79999999999/);
  const identity = recordCard.locator('.list-entry__title--prefixed');
  assert.equal(await identity.getAttribute('title'),'T001 Тестовый клиент Оченьдлиннаяфамилияклиента');
  assert.deepEqual(await identity.evaluate(row=>{
    const code=row.querySelector('.list-entry__title-prefix');
    const name=row.querySelector('.list-entry__title-value');
    const [a,b]=[code,name].map(el=>el.getBoundingClientRect());
    return {code:code.textContent,codeFits:code.scrollWidth===code.clientWidth,
      oneLine:Math.abs(a.top-b.top)<1&&a.right<=b.left,onlyNameTruncates:name.scrollWidth>name.clientWidth&&getComputedStyle(name).textOverflow==='ellipsis'};
  }),{code:'T001',codeFits:true,oneLine:true,onlyNameTruncates:true});
  assert.match(await recordCard.locator('.list-entry__right').innerText(),/05\.01\.26 · 14:00[\s\S]*₽/);
  const cardLayout = await recordCard.evaluate(card => {
    const title=card.querySelector('.list-entry__overline');
    const left=card.querySelector('.list-entry__main').getBoundingClientRect();
    const right=card.querySelector('.list-entry__right').getBoundingClientRect();
    const heading=title.getBoundingClientRect();
    const ellipsis=getComputedStyle(title).textOverflow==='ellipsis'&&title.scrollWidth>title.clientWidth;
    const height=card.getBoundingClientRect().height;
    const saved=title.textContent;
    title.textContent='Салон';
    const sameHeight=card.getBoundingClientRect().height===height;
    title.textContent=saved;
    return {ellipsis,sameHeight,fullFirstLine:heading.top<left.top&&heading.top<right.top&&heading.right>=right.right-1,
      twoDetailColumns:left.left<right.left&&Math.abs(left.top-right.top)<1};
  });
  assert.deepEqual(cardLayout,{ellipsis:true,sameHeight:true,fullFirstLine:true,twoDetailColumns:true});
  console.log('PASS: Journal V2 workplace is a full first line; long labels do not enlarge the card and the details stay in two columns');
  const listQuery = page.locator('[data-v2-z-header] [data-journal-list-query]');
  const listSearch = listQuery.locator('[data-journal-list-search]');
  const listFilter = listQuery.locator('[data-journal-list-filter]');
  const listSort = listQuery.locator('[data-journal-list-sort]');
  for (const control of [listSearch, listFilter, listSort]) await control.waitFor({state:'visible'});
  assert.equal(await shell.getByRole('tab',{name:'Поток',exact:true}).count(),0,'No legacy segmented sort on Journal List');
  assert.equal(await page.locator('[data-journal-list-anchor]').count(),0,'No obsolete separator in the List');
  await listSearch.fill('T001');
  await assertListRecords(['smoke-journal-record-b1']);
  await listSearch.fill('Тестовый клиент');
  await assertListRecords(['smoke-journal-record-b1', 'smoke-journal-record-b2']);
  await listSearch.fill('неизвестный клиент');
  await assertListRecords([]);
  assert.equal(await page.locator('[data-journal-view] .ui-state-view__separator').count(),0,'No separator in the empty result');
  await listSearch.fill('');
  await listFilter.click();
  const listFilterFields = page.locator('[data-journal-list-filter-fields]');
  await listFilterFields.waitFor({state:'visible'});
  await listFilterFields.locator('.ui-select:has(input[name="visit"]) [data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="no-show"]').click();
  await assertListRecords(['smoke-journal-record-b2']);
  assert.equal(await listFilter.getAttribute('aria-pressed'),'true');
  await page.locator('[data-journal-list-filter-reset]').click();
  await assertListRecords(['smoke-journal-record-b1', 'smoke-journal-record-b2']);
  await listFilterFields.locator('[name="procedure"]').locator('..').locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-selector] [data-ui-select-option][data-value="smoke-journal-service"]').click();
  await assertListRecords(['smoke-journal-record-b1','smoke-journal-record-b2']);
  await listFilterFields.locator('[name="amountMin"]').fill('999999');
  await listFilterFields.locator('[name="amountMin"]').dispatchEvent('change');
  await assertListRecords([]);
  await page.locator('[data-journal-list-filter-reset]').click();
  await assertListRecords(['smoke-journal-record-b1','smoke-journal-record-b2']);
  console.log('PASS Journal combined actual service/amount criteria and reset');
  await listFilterFields.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await listFilterFields.waitFor({state:'detached'});
  const listSortChoice = page.locator('[data-journal-list-sort-choice]');
  const rowOrder = async () => page.locator('[data-journal-list-record]').evaluateAll(nodes=>nodes.map(node=>node.dataset.journalListRecord));
  await listSort.click();
  assert.ok(await listSortChoice.count()>=3);
  for(const key of ['flow','time','time-desc','name-asc','code-asc','service-asc','amount-asc'])assert.equal(await listSortChoice.and(page.locator('[data-journal-list-sort-choice="'+key+'"]')).count(),1);
  await listSortChoice.and(page.locator('[data-journal-list-sort-choice="time-desc"]')).click();
  await listSortChoice.first().waitFor({state:'detached'});
  assert.deepEqual(await rowOrder(),['smoke-journal-record-b2','smoke-journal-record-b1']);
  await listSort.click();
  await listSortChoice.and(page.locator('[data-journal-list-sort-choice="time"]')).click();
  await listSortChoice.first().waitFor({state:'detached'});
  assert.deepEqual(await rowOrder(),['smoke-journal-record-b1','smoke-journal-record-b2']);
  await journalTools.locator('[data-journal-mobile-excel]').click();
  const excelMenu = page.locator('[data-journal-excel-menu]');
  await excelMenu.waitFor({state:'visible'});
  assert.equal(await excelMenu.evaluate(node=>Boolean(node.closest('.v2-layer-portal.is-anchored'))),true);
  assert.equal(await excelMenu.locator('button').count(),3);
  await excelMenu.locator('[data-journal-excel-export]').click();
  const exportQ = page.locator('.v2-layer--standard:has([data-journal-excel-export])');
  await exportQ.waitFor({state:'visible'});
  const exportAction = exportQ.locator('[data-v2-q-header] [data-journal-excel-submit]');
  assert.equal(await exportAction.evaluate(btn=>btn.form?.hasAttribute('data-journal-excel-export')),true,'Q action submits its original form from the header');
  assert.equal(await exportQ.locator('[data-v2-q-body] .segment-control,[data-v2-q-body] button[type="submit"]').count(),0);
  await exportQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await exportQ.waitFor({state:'detached'});
  console.log('PASS: Journal List standard fixed search, real filters, three sort options and clean Excel menu/export Q');
  await assertPickerSelection('smoke-day-b');
  await pickSpace('smoke-day-off');
  await assertListRecords([]);
  assert.equal(await mobileListSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-off','A checked workspace remains selectable even with no records');
  await journalView('День').click();
  assert.match(await page.locator('[data-journal-timeline-host]').innerText(), /Выходной день/, 'A workplace without a shift stays selected');
  await journalView('Месяц').click();
  await assertPickerSelection('smoke-day-off');
  await pickSpace('smoke-day-a');
  await calendarJan5.click();
  await choiceRecordA.waitFor({state:'visible'});
  await journalView('Список').click();
  await assertListRecords(['smoke-journal-record-a']);
  await journalView('День').click();
  await choiceRecordA.waitFor({state:'visible'});
  console.log('PASS: shared Journal workplace selection and data in Day, Month and List, including a day off');

  // Actual Journal List opens a standard Q with the existing red Delete action.
  // Delete only the selected participant after explicit confirmation; cancel
  // and a rejected API call keep both entries and the unrelated real record.
  const preId='fixture-preliminary-delete';
  const preParticipants=[{id:'booker',name:'Оформляющий',procedures:[{id:'haircut',name:'Стрижка',duration:60}]},{id:'recipient-1',name:'Другой участник',procedures:[{id:'haircut',name:'Стрижка',duration:60}]}];
  let preRemaining=[...preParticipants],preAttempts=[],rejectPre=true;
  const preListPattern='**/online-booking/owner/preliminary';
  const preDeletePattern='**/online-booking/owner/preliminary/fixture-preliminary-delete/participants/*';
  await page.route(preListPattern,route=>route.fulfill({json:{items:preRemaining.length?[{id:preId,date:'2026-01-05',workplaceId:'smoke-day-a',createdAt:'2026-01-05T08:00:00Z',participants:preRemaining}]:[]}}));
  await page.route(preDeletePattern,route=>{
    assert.equal(route.request().method(),'DELETE');
    const who=decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1));preAttempts.push(who);
    if(rejectPre){rejectPre=false;return route.fulfill({status:409,json:{message:'Проверочная ошибка'}});}
    preRemaining=preRemaining.filter(person=>person.id!==who);
    return route.fulfill({json:{id:preId,participantId:who,remaining:preRemaining.length,deleted:!preRemaining.length}});
  });
  await journalView('Список').click();
  const preOther=shell.locator('[data-journal-list-preliminary="'+preId+':recipient-1"]');
  const preBooker=shell.locator('[data-journal-list-preliminary="'+preId+':booker"]');
  await preOther.waitFor({state:'visible'});await preBooker.waitFor({state:'visible'});
  await preOther.click();
  const preDelete=shell.locator('[data-preliminary-delete]');
  await preDelete.waitFor({state:'visible'});
  assert.equal(await preDelete.evaluate(btn=>btn.classList.contains('ui-button--content-width')),true);
  const preConfirm=shell.locator('[data-preliminary-delete-confirm]');
  await preDelete.click();await preConfirm.waitFor({state:'visible'});
  await preConfirm.evaluate(btn=>btn.closest('[data-v2-layer]')?.v2Close?.());
  await preConfirm.waitFor({state:'detached'});
  assert.deepEqual(preAttempts,[]);
  await preDelete.click();await preConfirm.click();
  await shell.locator('[data-preliminary-delete-error]').waitFor({state:'visible'});
  assert.equal(preRemaining.length,2);
  assert.deepEqual(preAttempts,['recipient-1']);
  await preConfirm.click();
  await preOther.waitFor({state:'detached'});await preBooker.waitFor({state:'visible'});
  assert.deepEqual(preAttempts,['recipient-1','recipient-1']);
  await preBooker.click();await preDelete.click();await preConfirm.click();
  await preBooker.waitFor({state:'detached'});assert.deepEqual(preRemaining,[]);
  assert.deepEqual(preAttempts,['recipient-1','recipient-1','booker']);
  await assertListRecords(['smoke-journal-record-a']);
  await page.unroute(preListPattern);await page.unroute(preDeletePattern);
  await journalView('День').click();
  await choiceRecordA.waitFor({state:'visible'});
  console.log('PASS: actual Journal preliminary deletion, cancel, rejected save, exact participant, last participant and ordinary record preserved');

  // Use the real creation dialog against the synthetic route, then compare the
  // same saved event's Day and List entry points, including a document reload.
  await openActions();
  await actionMenu.locator('[data-journal-create-action="event"]').click();
  await eventForm.waitFor({state:'visible'});
  await eventForm.locator('[name="title"]').fill('Перерыв на обед');
  await eventForm.locator('[name="description"]').fill('Вернусь через полчаса');
  await checkJournalSelectors(eventForm);
  assert.equal(await eventForm.locator('[name="date"]').inputValue(),'2026-01-05');
  assert.equal(await eventForm.locator('[data-color-value]').inputValue(),'#777A7D');
  await eventForm.locator('[data-color-open]').click();
  const chosenEventColor = page.locator('.v2-layer-portal.is-anchored .modal--color-dropdown [data-color-option="#9D4EDD"]');
  const eventColor = await chosenEventColor.getAttribute('data-color-option');
  await chosenEventColor.click();
  const [eventSave] = await Promise.all([
    page.waitForResponse(response => /\/events\/[^/]+$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'PUT' && response.ok()),
    page.locator('[data-event-create]').click(),
  ]);
  const storedEvent = await eventSave.json();
  assert.equal(storedEvent.color,eventColor);
  await eventForm.waitFor({state:'detached'});
  const eventInDay = page.locator(`[data-journal-timeline-host] [data-time-usage="${storedEvent.id}"]`);
  const eventDetail = page.locator('.journal-event-detail-x [data-event-view-host]');
  await eventInDay.click();
  await eventDetail.waitFor({state:'visible'});
  const dayEventPreview = await eventDetail.innerText();
  const [eventYear,eventMonth,eventDay] = storedEvent.date.split('-');
  const dateTimeLine = eventDetail.locator('[data-event-date-time]');
  assert.equal(await dateTimeLine.innerText(),`${eventDay}.${eventMonth}.${eventYear.slice(-2)} 09:00–09:30`);
  assert.equal(await dateTimeLine.evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getClientRects().length;
  }),1,'Event date and time occupy one line');
  const eventX = page.locator('[data-v2-layer-kind="bottom"] > .journal-event-detail-x');
  await eventX.waitFor({state:'visible'});
  assert.equal(await eventX.locator('h2').allTextContents().then(labels=>labels.join('|')),'Перерыв на обед');
  const eventEdit = eventX.locator('[data-event-edit]');
  const eventDelete = eventX.locator('[data-event-delete]');
  assert.equal(await eventDelete.innerText(),'Удалить');
  assert.equal(await eventEdit.innerText(),'Изменить');
  const assertActionPair = async (leftAction,rightAction) => {
    const [left,right]=await Promise.all([leftAction.boundingBox(),rightAction.boundingBox()]);
    assert.ok(left&&right&&Math.abs(left.y-right.y)<1&&left.x+left.width<=right.x,'Actions are aligned left/right in one row');
  };
  await assertActionPair(eventDelete,eventEdit);
  await eventDetail.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await eventDetail.waitFor({state:'detached'});
  await journalView('Список').click();
  const eventInList = page.locator(`[data-journal-list-event="${storedEvent.id}"]`);
  await eventInList.waitFor({state:'visible'});
  await assertListRecords(['smoke-journal-record-a']);
  assert.match(await eventInList.innerText(),/Событие[\s\S]*Перерыв на обед[\s\S]*Вернусь через полчаса/);
  assert.match(await eventInList.innerText(),/09:00–09:30/);
  const eventListTint = '#' + [1,3,5].map(i=>Math.round(255-(255-parseInt(eventColor.slice(i,i+2),16))*0.27).toString(16).padStart(2,'0')).join('');
  assert.equal(await eventInList.evaluate(node => node.style.getPropertyValue('--list-entry-fill')),eventListTint === '#ffffff' ? '#f3f3f3' : eventListTint);
  await eventInList.click();
  await eventDetail.waitFor({state:'visible'});
  assert.equal(await eventDetail.innerText(),dayEventPreview,'List opens the same Event X as Day');
  await eventDetail.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await eventDetail.waitFor({state:'detached'});
  await listSearch.fill('полчаса');
  await assertListRecords([]);
  await eventInList.waitFor({state:'visible'});
  await listSearch.fill('');
  await listFilter.click();
  await listFilterFields.locator('.ui-select:has(input[name="kind"]) [data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="event"]').click();
  await assertListRecords([]);
  await eventInList.waitFor({state:'visible'});
  await page.locator('[data-journal-list-filter-reset]').click();
  await listFilterFields.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await listFilterFields.waitFor({state:'detached'});
  await assertListRecords(['smoke-journal-record-a']);
  await assertPickerSelection('smoke-day-a');
  await pickSpace('smoke-day-b');
  await eventInList.waitFor({state:'detached'});
  await assertPickerSelection('smoke-day-b');
  await pickSpace('smoke-day-a');
  await eventInList.waitFor({state:'visible'});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  if(await journalView('Список').getAttribute('aria-selected')!=='true') await journalView('Список').click();
  await eventInList.waitFor({state:'visible'});
  await eventInList.click();
  await eventDetail.waitFor({state:'visible'});
  assert.equal(await eventDetail.innerText(),dayEventPreview,'Saved event opens after reload');
  await eventEdit.click();
  const eventEditor=eventDetail.locator('[data-event-edit-form]');
  await eventEditor.waitFor({state:'visible'});
  await checkJournalSelectors(eventEditor);
  assert.equal(await eventEditor.locator('[data-color-value]').inputValue(),eventColor);
  assert.equal(await eventEditor.locator('[data-color-swatch]').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(157, 78, 221)','The persisted purple event swatch survives a reload and opening the editor');
  assert.equal(await eventDelete.count(),0,'Destructive action is absent in edit mode');
  await assertActionPair(eventEditor.locator('[data-event-cancel]'),eventEditor.locator('[type="submit"]'));
  await eventEditor.locator('[data-event-cancel]').click();
  await eventEdit.waitFor({state:'visible'});
  await eventEdit.click();
  await eventEditor.locator('[name="description"]').fill('Обновлённое описание');
  const [eventUpdate]=await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/events/'+storedEvent.id)
      && response.request().method()==='PUT' && response.ok()),
    eventEditor.locator('[type="submit"]').click(),
  ]);
  const updatedEvent=await eventUpdate.json();
  assert.equal(updatedEvent.description,'Обновлённое описание');
  assert.equal(updatedEvent.color,eventColor,'Editing description never overwrites the saved color');
  await eventDelete.waitFor({state:'visible'});
  assert.match(await eventDetail.innerText(),/Обновлённое описание/);
  const confirmEvent = page.locator('[data-v2-delete-confirmation]:has([data-event-delete-confirm])');
  await eventDelete.click();
  await confirmEvent.waitFor({state:'visible'});
  assert.equal(await confirmEvent.locator('h2').innerText(),`Удалить событие от ${eventDay}.${eventMonth}.${eventYear.slice(-2)}?`);
  assert.equal(await confirmEvent.locator('.modal-title p').innerText(),'Событие будет удалено без восстановления.');
  assert.doesNotMatch(await confirmEvent.innerText(),/Перерыв на обед/,'Confirmation does not show the event title');
  assert.equal(journalTestEventDeleted,false,'Opening confirmation never submits a deletion');
  await confirmEvent.locator('.v2-confirmation-safe').click();
  await confirmEvent.waitFor({state:'detached'});
  await eventDetail.waitFor({state:'visible'});
  assert.equal(journalTestEventDeleted,false,'Cancel keeps the stored event');
  await eventDelete.click();
  await confirmEvent.waitFor({state:'visible'});
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/events/'+storedEvent.id)
      && response.request().method()==='DELETE' && response.ok()),
    confirmEvent.locator('[data-event-delete-confirm]').click(),
  ]);
  await confirmEvent.waitFor({state:'detached'});
  await eventDetail.waitFor({state:'detached'});
  await eventInList.waitFor({state:'detached'});
  await assertListRecords(['smoke-journal-record-a']);
  journalTestNotes=[{id:'smoke-saved-colored-note',date:'2026-01-05',title:'Заметка с выбранным цветом',text:'Исходный текст',color:'#63E6BE'}];
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  if(await journalView('День').getAttribute('aria-selected')!=='true') await journalView('День').click();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await page.locator('[data-note-reel="smoke-saved-colored-note"]').click();
  await page.locator('[data-note-view-edit]').click();
  const noteEditor=page.locator('[data-professional-note-edit-form]');
  await checkJournalSelectors(noteEditor);
  assert.equal(await noteEditor.locator('[data-color-value]').inputValue(),'#63E6BE');
  assert.equal(await noteEditor.locator('[data-color-swatch]').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(99, 230, 190)');
  await noteEditor.locator('[name="text"]').fill('Изменённый текст');
  const [noteUpdated]=await Promise.all([
    page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/notes/smoke-saved-colored-note')
      && response.request().method()==='PUT' && response.ok()),
    page.locator('[data-professional-note-save]').click(),
  ]);
  assert.equal((await noteUpdated.json()).color,'#63E6BE','Editing note text preserves the saved custom color');
  enableJournalList=false;
  console.log('PASS: Event and Note editors preserve saved colors; Date and Color top row, From and To below');
  console.log('PASS: Event create and preview use X; preview title and left/right actions, edit saves, cancel preserves event and only explicit confirmation deletes it');
  console.log('PASS: saved colored Event shares Journal List with records, filters by type/search/workplace and opens the same Day Event X after reload');

  // Finance's stored standalone receipts, not artificial visits or shifts.
  const unassignedVisit=journalTestRecords.find(record=>record.id==='smoke-journal-record-a');
  journalDays=[];
  journalTestRecords=[];
  journalTestEvents=[];
  journalTestNotes=[];
  const saleOperation=(id,workplace,occurredAt,serviceAmount)=>({
    operationId:id,kind:'payment',status:'completed',source:{type:'standalone-sale',id:id+'-source'},
    occurredAt,data:{workplace,serviceAmount}
  });
  standaloneReportFixture={operations:[
    saleOperation('report-sale-a','smoke-day-a','2026-02-14T22:00:00Z',1000),
    saleOperation('report-sale-b','smoke-day-b','2026-02-16T10:00:00Z',700),
  ],ledger:[
    {entryId:'report-sale-cash',operationId:'report-sale-a',component:'service',direction:'IN',walletId:'cash',walletName:'Касса',amount:400},
    {entryId:'report-sale-card',operationId:'report-sale-a',component:'service',direction:'IN',walletId:'card',walletName:'Карта',amount:600},
  ]};
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,1,15,12)}})));
  const saleDayReport=await readReport();
  assert.equal(saleDayReport.length,1,'Sale without work or visits has one day group, no grand total');
  assert.equal(saleDayReport[0]['Продажи без записи'],'1 000 р.');
  assert.equal(saleDayReport[0]['Продажи · Касса'],'400 р.');
  assert.equal(saleDayReport[0]['Продажи · Карта'],'600 р.');
  assert.equal(saleDayReport[0]['Кол-во записей'],'0');
  assert.equal(saleDayReport[0]['Средний чек записи'],'0 р.');
  assert.equal(saleDayReport[0]['Сумма'],'1 000 р.');
  await journalView('Месяц').click();
  const saleMonthReport=await readReport();
  assert.equal(saleMonthReport.length,3,'Two sale workspaces plus the monthly total: '+JSON.stringify(saleMonthReport));
  assert.ok('Итого' in saleMonthReport[2]);
  assert.equal(saleMonthReport[2]['Продажи без записи'],'1 700 р.');
  assert.equal(saleMonthReport[2]['Кол-во записей'],'0');
  assert.equal(saleMonthReport[2]['Сумма'],'1 700 р.');
  console.log('PASS: standalone receipts with two wallets create Day and Month reports without inventing a visit or shift');
  // Assign to an unpaid visit with no transfer or new cash receipt.
  standaloneReportFixture={operations:[],ledger:[]};
  journalProgramAssignment={payload:null};
  journalDays=[{date:'2026-01-05',workplaceId:'smoke-day-a',from:'09:00',to:'12:00'}];
  journalTestRecords=[unassignedVisit];
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  await page.locator('[data-journal-timeline-host] [data-time-usage="smoke-journal-record-a"]').click();
  assert.equal(await page.locator('[data-record-assign-program]').count(),0,'No duplicate program action on the visit');
  const loyaltyWrites=[];
  const watchAssignment=request=>{
    if(!['GET','OPTIONS','HEAD'].includes(request.method())&&isApi(request.url())
      && /\/(loyalty|finance)(\/|$)/.test(new URL(request.url()).pathname))loyaltyWrites.push(new URL(request.url()).pathname);
  };
  page.on('request',watchAssignment);
  await existingRecordQ.locator('[data-record-client-profile]').click();
  await page.locator('.people-overview-q,.people-desktop-overview-q').last().locator('[data-person-overview-programs]').click();
  await page.locator('[data-person-overview-program-kind="deposit"]').click();
  const programChoice=page.locator('.ui-select:has(input[name="personProgramChoice"])');
  await programChoice.locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="smoke-program-0"]').click();
  await page.locator('[data-person-program-assign]').click();
  await page.getByText('Оплата не проводилась.',{exact:true}).waitFor();
  assert.deepEqual(journalProgramAssignment.payload,{programId:'smoke-program-0',personKey:unassignedVisit.person.key});
  assert.equal(loyaltyWrites.length,1,'Program assignment writes only the assignment, never any payment');
  assert.match(loyaltyWrites[0],/\/loyalty\/deposits\/assign$/);
  page.off('request',watchAssignment);
  console.log('PASS: the existing client profile reached from Journal assigns a program without posting payment');

  // Reassign a stored receipt through the real purpose selector and refresh the visit.
  standaloneReportFixture=null;
  journalCreditTransfer={};
  journalPriceFixture=true;
  journalPaidFixture=1000;
  twoReceiptAt='';
  journalTestRecords=[{id:'smoke-price-record',workplaceId:'smoke-day-a',date:'2026-01-05',from:'09:00',to:'12:00',
    person:{key:'smoke-journal-person',name:'Тестовый клиент'},
    procedures:[{id:'smoke-color',name:'Окраска',duration:180,cost:10000}]}];
  journalPriceSettlement={items:[{sourceType:'procedure',sourceId:'smoke-color',name:'Окраска',price:10000,pricePercent:20,planAmount:8000}],serviceTotal:10000,planTotal:8000};
  await openPriceRecord();
  const creditWrites=[];
  const watchCredits=request=>{
    if(!['GET','OPTIONS','HEAD'].includes(request.method())&&isApi(request.url())
      && /\/(loyalty|finance)(\/|$)/.test(new URL(request.url()).pathname))creditWrites.push(new URL(request.url()).pathname);
  };
  page.on('request',watchCredits);
  await existingRecordQ.locator('[data-record-view-actions]').click();
  await editPayment.click();
  const realPurpose=assignment.locator('.ui-select:has(input[name="recordPaymentPurpose"])');
  await realPurpose.locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option]').filter({hasText:'Тестовый депозит'}).click();
  await correctionSave.waitFor({state:'visible'});
  assert.equal(await correctionSave.evaluate(node => {
    const row = node.closest('[data-record-payment-correction-primary]');
    const header = node.closest('[data-v2-q-header-content]');
    const title = header?.querySelector('.v2-q-title');
    return row?.parentElement === header && !!title &&
      node.getBoundingClientRect().top >= title.getBoundingClientRect().bottom &&
      !node.classList.contains('ui-button--secondary') && !node.disabled;
  }),true,'Save is a primary action on its own row below the Q title');
  await Promise.all([
    page.waitForResponse(response=>response.url().endsWith('/finance/payment-credits/smoke-existing-advance') && response.request().method()==='POST' && response.ok()),
    correctionSave.click(),
  ]);
  assert.equal(journalCreditTransfer.destination,'program:deposit:smoke-price-program');
  assert.match(journalCreditTransfer.requestId,/^[0-9a-f-]{36}$/i);
  assert.equal(creditWrites.length,1,'Changing purpose posts no second receipt or new funding payment');
  assert.match(creditWrites[0],/\/finance\/payment-credits\/smoke-existing-advance$/);
  page.off('request',watchCredits);
  const recordDeposit = page.locator('[data-record-assigned-programs] [data-person-program="deposit:smoke-price-deposit"]');
  // The card stays open while the post-save account read is still in flight.
  await recordDeposit.filter({hasText:/36\s*000\s*₽/}).waitFor({state:'visible'});
  assert.match(await recordDeposit.innerText(),/36\s*000\s*₽/);
  assert.equal(await page.locator('[data-record-view-program]').count(),0,'One deposit is an opening card, not a selector');
  assert.equal(await page.locator('[data-record-assigned-programs] [data-person-program="personal-account"]').count(),0,'Zero account balance has no card in Journal');
  await recordDeposit.click();
  const depositDetail = page.locator('.loyalty-deposit-instance-q');
  await depositDetail.locator('[data-deposit-summary]').waitFor({state:'visible'});
  await depositDetail.evaluate(node => node.v2Close?.());
  console.log('PASS: an existing advance selects a deposit once; the visit shows its refreshed balance and opens the standard deposit detail');

  journalMorePrograms=true;
  journalAccountBalance=-13400;
  await openPriceRecord();
  const programRail=page.locator('[data-record-assigned-programs] [data-entity-card-rail]');
  const recordAccount=programRail.locator('[data-person-program="personal-account"]');
  await recordAccount.waitFor({state:'visible'});
  assert.match(await recordAccount.innerText(),/13\s*400\s*₽/);
  assert.equal(await programRail.locator('[data-person-program="deposit:smoke-expired-card"]').count(),0);
  assert.equal(await programRail.locator('[data-person-program]').count(),3,'Two current deposits plus the nonzero account');
  assert.equal(await page.locator('[data-record-view-program]').count(),0,'Multiple deposits do not restore the selector');
  assert.ok(await programRail.evaluate(node=>node.scrollWidth>node.clientWidth),'Programs overflow horizontally within the rail');
  await recordAccount.scrollIntoViewIfNeeded();
  let releaseJournalAccount;
  holdJournalAccount=new Promise(resolve=>{releaseJournalAccount=resolve;});
  const accountDetail=page.locator('.loyalty-personal-account-q');
  const accountHeader=accountDetail.locator('[data-v2-q-header] .v2-q-title:visible');
  const headingOffset=()=>accountDetail.evaluate(q=>{
    const title=q.querySelector('.v2-q-title').getBoundingClientRect();
    const back=q.querySelector('[data-v2-z-dismiss]').getBoundingClientRect();
    return (title.top+title.bottom-back.top-back.bottom)/2;
  });
  let loadingHeadingOffset;
  try {
    await recordAccount.click();
    await accountDetail.locator('[aria-busy="true"]').waitFor({state:'visible'});
    assert.equal(await accountHeader.textContent(),'Личный счёт','First paint is never the client name');
    await accountHeader.evaluate(node=>node.setAttribute('data-smoke-initial-heading',''));
    assert.equal(await accountDetail.locator('[data-personal-account-fund]').count(),0,'No account actions until data arrives');
    loadingHeadingOffset=await headingOffset();
    assert.ok(Math.abs(loadingHeadingOffset)<6,'Loading title is already in the Back row');
  } finally {
    holdJournalAccount=null;
    releaseJournalAccount();
  }
  await accountDetail.locator('[data-personal-account-summary]').waitFor({state:'visible'});
  assert.equal(await accountHeader.textContent(),'Личный счёт');
  assert.equal(await accountHeader.getAttribute('data-smoke-initial-heading'),'','The original title node remains in place');
  assert.ok(Math.abs((await headingOffset())-loadingHeadingOffset)<2,'Title does not move after the account response');
  console.log('PASS: Personal account starts with the final title in the Back row while the request is held');
  assert.equal(await accountDetail.locator('[data-v2-q-header] .v2-q-title').textContent(),'Личный счёт','Mobile account heading does not duplicate the client name');
  assert.equal(await accountDetail.locator('[data-personal-account-actions]').count(),0,'No floating account triangle on Mobile');
  assert.equal(await accountDetail.locator('[data-personal-account-withdraw]').count(),0,'Debt alone cannot be withdrawn');
  const accountViewport=page.viewportSize();
  for(const viewport of [{width:320,height:568},{width:375,height:667},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    const rows=await accountDetail.evaluate(q=>{
      const rect=selector=>q.querySelector(selector)?.getBoundingClientRect().toJSON();
      const info=q.querySelector('[data-personal-account-info]');
      const menu=q.querySelector('[data-personal-account-limit]');
      return {back:rect('[data-v2-z-dismiss]'),title:rect('.v2-q-title'),heading:rect('.desktop-q-heading'),
        tools:rect('[data-personal-account-desktop-tools]'),help:rect('[data-personal-account-info]'),
        limit:rect('[data-personal-account-limit]'),fund:rect('[data-personal-account-fund]'),
        visibility:rect('[data-personal-account-desktop-tools] .ui-compact-check'),card:rect('[data-personal-account-summary]'),
        infoBorder:getComputedStyle(info).borderTopWidth,infoBg:getComputedStyle(info).backgroundColor,
        dots:menu.querySelectorAll('svg circle').length, menuBorder:parseFloat(getComputedStyle(menu).borderTopWidth)};
    });
    const {back,title,heading,tools,help,limit,fund,visibility,card}=rows;
    const center=r=>(r.top+r.bottom)/2;
    assert.ok(Math.max(...[back,title,fund].map(center))-Math.min(...[back,title,fund].map(center))<3 &&
      title.right<=fund.left+1 && Math.abs(fund.right-heading.right)<2 &&
      Math.max(...[visibility,help,limit].map(center))-Math.min(...[visibility,help,limit].map(center))<2 && visibility.right<=help.left+1 && help.right<=limit.left+1 && Math.abs(visibility.left-tools.left)<2 && Math.abs(limit.right-tools.right)<2 &&
      tools.top>=fund.bottom && card.top>=tools.bottom,
      'Mobile title and top-up, checkbox left and info/ellipsis right in second row: '+JSON.stringify(rows));
    assert.equal(rows.infoBorder,'0px');assert.equal(rows.infoBg,'rgba(0, 0, 0, 0)');assert.equal(rows.dots,3);assert.ok(rows.menuBorder>0);
  }
  await page.setViewportSize(accountViewport);
  await accountDetail.locator('[data-personal-account-fund]').click();
  const fundAccountX=page.getByRole('dialog',{name:'Пополнить Личный счёт',exact:true});
  const accountFundForm=fundAccountX.locator('[data-personal-account-money-form]');
  await accountFundForm.waitFor({state:'visible'});
  assert.equal(await accountFundForm.locator('button[type="submit"]').isVisible(),false,'Empty funding form has no action');
  await accountFundForm.locator('[name="amount"]').fill('125');
  assert.equal(await accountFundForm.locator('button[type="submit"]').isVisible(),false,'Funding still needs wallet');
  let selectedAccountWalletId='';
  const selectAccountWallet=async form=>{
    await form.locator('.ui-select').filter({has:page.locator('[name="walletId"]')}).locator('[data-ui-select-trigger]').click();
    const available=page.locator('[data-ui-select-option][data-value]:not([data-value=""]):visible');
    await available.first().waitFor({state:'visible',timeout:5000});
    if(!selectedAccountWalletId){
      const ids=await available.evaluateAll(nodes=>nodes.map(node=>node.dataset.value));
      selectedAccountWalletId=ids.includes('smoke-wallet-0')?'smoke-wallet-0':ids[0];
    }
    await page.locator('[data-ui-select-option][data-value="'+selectedAccountWalletId+'"]:visible').click();
    assert.equal(await form.locator('[name="walletId"]').inputValue(),selectedAccountWalletId);
  };
  await selectAccountWallet(accountFundForm);
  await assertCompactAccountAction(accountFundForm);
  await accountFundForm.locator('[name="amount"]').fill('0');
  assert.equal(await accountFundForm.locator('button[type="submit"]').isVisible(),false,'Zero is not a funding amount');
  await fundAccountX.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await fundAccountX.waitFor({state:'detached'});
  await accountDetail.locator('[data-personal-account-limit]').click();
  const limitAccountX=page.getByRole('dialog',{name:'Лимит оплаты',exact:true});
  const mobileLimit=limitAccountX.locator('[data-personal-account-settings-form]');
  await mobileLimit.waitFor({state:'visible'});
  const limitSave=mobileLimit.locator('button[type="submit"]');
  assert.equal(await limitSave.isVisible(),false,'Unchanged limit has no Save on mobile');
  await mobileLimit.locator('[name="spendLimitPercent"]').fill('101');
  assert.equal(await limitSave.isVisible(),false,'Invalid limit has no Save');
  await mobileLimit.locator('[name="spendLimitPercent"]').fill('70');
  await assertCompactAccountAction(mobileLimit);
  await mobileLimit.locator('[name="spendLimitPercent"]').fill('100');
  assert.equal(await limitSave.isVisible(),false,'Reverting a limit removes Save');
  await mobileLimit.locator('[name="spendLimitPercent"]').fill('65');
  await limitSave.click();
  await limitAccountX.waitFor({state:'detached'});
  assert.equal(journalAccountLimit,65);
  assert.equal(journalAccountWrites.filter(x=>x.operation==='smoke-journal-person').length,1,'One exact limit write');
  await accountDetail.locator('[data-personal-account-limit]').click();
  await mobileLimit.waitFor({state:'visible'});
  assert.equal(await mobileLimit.locator('[name="spendLimitPercent"]').inputValue(),'65');
  assert.equal(await limitSave.isVisible(),false,'Persisted limit is clean on reopening');
  await limitAccountX.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await limitAccountX.waitFor({state:'detached'});
  await accountDetail.evaluate(node=>node.v2Close?.());
  journalAccountBalance=2400;
  await openPriceRecord();
  await recordAccount.waitFor({state:'visible'});
  assert.match(await recordAccount.innerText(),/2\s*400\s*₽/);
  await recordAccount.scrollIntoViewIfNeeded();
  await recordAccount.click();
  const mobileAccountRefund=accountDetail.locator(':scope > [data-q-footer-end] [data-personal-account-withdraw]');
  await mobileAccountRefund.waitFor({state:'visible'});
  assert.equal(await accountDetail.locator('[data-v2-q-header] [data-personal-account-withdraw]').count(),0);
  await accountDetail.locator('[data-personal-account-fund]').click();
  await accountFundForm.waitFor({state:'visible'});
  await accountFundForm.locator('[name="amount"]').fill('125');
  await selectAccountWallet(accountFundForm);
  await assertCompactAccountAction(accountFundForm);
  await accountFundForm.locator('button[type="submit"]').click();
  await fundAccountX.waitFor({state:'detached'});
  assert.equal(journalAccountBalance,2525);
  await mobileAccountRefund.click();
  const refundForm=page.locator('[data-personal-account-money-form]');
  await refundForm.waitFor({state:'visible'});
  assert.equal(await refundForm.locator('button[type="submit"]').isVisible(),false,'No refund action before valid data');
  await refundForm.locator('[name="amount"]').fill('3000');
  await selectAccountWallet(refundForm);
  assert.equal(await refundForm.locator('button[type="submit"]').isVisible(),false,'Refund cannot exceed balance');
  await refundForm.locator('[name="amount"]').fill('125');
  await assertCompactAccountAction(refundForm);
  await refundForm.locator('button[type="submit"]').click();
  await refundForm.waitFor({state:'detached'});
  assert.equal(journalAccountBalance,2400);
  assert.deepEqual(journalAccountWrites.filter(x=>['fund','withdraw'].includes(x.operation)).map(x=>[x.operation,x.values.amount,x.values.walletId]),[['fund',125,selectedAccountWalletId],['withdraw',125,selectedAccountWalletId]]);
  await accountDetail.evaluate(node=>node.v2Close?.());
  journalAccountDebt=750;
  await openPriceRecord();
  await recordAccount.scrollIntoViewIfNeeded();
  await recordAccount.click();
  await accountDetail.locator('[data-personal-account-debt="smoke-account-debt"]').click();
  const debtForm=page.locator('[data-personal-account-debt-form]');
  await debtForm.waitFor({state:'visible'});
  assert.equal(await debtForm.locator('button[type="submit"]').isVisible(),false,'Debt needs wallet');
  await selectAccountWallet(debtForm);
  await assertCompactAccountAction(debtForm);
  await debtForm.locator('[name="amount"]').fill('751');
  assert.equal(await debtForm.locator('button[type="submit"]').isVisible(),false,'Debt payment cannot exceed outstanding');
  await debtForm.locator('[name="amount"]').fill('300');
  await assertCompactAccountAction(debtForm);
  await debtForm.locator('button[type="submit"]').click();
  await debtForm.waitFor({state:'detached'});
  assert.equal(journalAccountDebt,450);
  assert.deepEqual(journalAccountWrites.filter(x=>x.operation==='settle').map(x=>[x.values.amount,x.values.walletId]),[[300,selectedAccountWalletId]]);
  await accountDetail.evaluate(node=>node.v2Close?.());
  journalAccountDebt=0; journalAccountLimit=100;
  console.log('PASS: Personal-account editors show only compact right-aligned valid actions; exact limit, funding, refund and debt settlement writes');
  console.log('PASS: Mobile personal account displays stable action rows, opens the existing top-up form and offers refund only for credit');
  console.log('PASS: Journal shows a horizontal rail, active cards only, hides zero accounts and opens the standard Q for debt or credit');
  journalMorePrograms=false;
  journalAccountBalance=0;

  // Actual complete chain: create a haircut, pay only from an existing deposit,
  // reload, reject one delete without any change, then atomically delete exactly
  // that visit and restore the deposit. Never post a separate refund or note write.
  const previousDeletionProcedures=journalTestProcedures, previousDeletionPeople=journalTestPeople, previousDeletionDays=journalDays;
  journalCreditTransfer=null;journalProgramAssignment=null;journalPriceFixture=false;standaloneReportFixture=null;journalPrepaymentFixture=false;
  journalTestPeople=[{key:'smoke-picker-a',name:'Анна',uei:'R001',phones:[]}];
  journalDays=[{date:'2026-01-05',workplaceId:'smoke-day-a',from:'09:00',to:'18:00'},{date:'2026-01-03',workplaceId:'smoke-day-a',from:'09:00',to:'18:00'}];
  journalTestProcedures=[{id:'delete-haircut',name:'Стрижка',duration:30,cost:1000,workplaces:[{workplaceId:'smoke-day-a'}]}];
  const unrelated={id:'delete-chain-other-record',workplaceId:'smoke-day-a',date:'2026-01-03',from:'10:00',to:'10:30',person:{key:'smoke-picker-a',name:'Анна'},procedures:[{id:'delete-chain-other-service',name:'Контрольная услуга',duration:30,cost:500}],source:'manual'};
  depositDeleteFixture={records:[unrelated],events:[{id:'delete-chain-other-event',recordId:unrelated.id,type:'completed',at:'2026-01-03T08:00:00Z'}],notes:[],history:[],operations:[],settlements:[],ledger:[],balance:3000,id:'',recordWrites:0,paymentWrites:0,deleteAttempts:0,deleteWrites:0,forbiddenWrites:[]};
  const stockBeforeDeleteChain=JSON.stringify(smokeStock);
  await page.setViewportSize({width:390,height:844});
  await page.clock.setSystemTime(new Date(2026,0,4,12,0));
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  await openActions();
  await actionMenu.locator('[data-journal-create-action="record"]').click();
  const deleteCreate=page.locator('[data-record-creation-flow]');
  await deleteCreate.waitFor({state:'visible'});
  await deleteCreate.locator('[data-records-workplace="smoke-day-a"]').click();
  await deleteCreate.locator('[data-records-procedure="delete-haircut"]').click();
  await deleteCreate.locator('[data-records-procedures-next]').click();
  const deleteCalendar=deleteCreate.locator('[data-records-calendar]');
  await deleteCalendar.locator('[data-calendar-date="2026-01-05"][data-calendar-current-month="true"]:not(:disabled)').click();
  await deleteCreate.locator('[data-records-time]:not(:disabled)').first().click();
  await deleteCreate.locator('[data-records-person="smoke-picker-a"]').click();
  await deleteCreate.locator('[data-records-confirm]').click();
  await deleteCreate.waitFor({state:'detached'});
  assert.equal(depositDeleteFixture.recordWrites,1);
  const deletingId=depositDeleteFixture.id;assert.ok(deletingId&&deletingId!==unrelated.id);
  depositDeleteFixture.notes=[{id:'delete-chain-note',ownerType:'profile',ownerId:'smoke-profile',date:'2026-01-05',from:'',to:'',targetType:'record',targetId:deletingId,title:'Контрольная заметка',text:'Заметка о стрижке',color:'#CFC3FF',context:{keep:'note'}}];
  await page.clock.setSystemTime(new Date(2026,0,6,12,0));
  const openDeletingVisit=async()=>{
    await page.reload({waitUntil:'domcontentloaded',timeout:60000});
    await journalTools.waitFor({state:'visible'});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
    await goToMobileDaySpace('smoke-day-a');
    await page.locator('[data-journal-timeline-host] [data-time-usage="'+deletingId+'"]').click();
    await existingRecordQ.waitFor({state:'visible'});
  };
  await openDeletingVisit();
  assert.match((await existingRecordQ.locator('[data-record-view-payment]').innerText()).replace(/\s/g,''),/1000/);
  await existingRecordQ.locator('[data-record-view-payment]').click();
  const payDeleting=page.locator('[data-record-payment-entry-submit]:visible');
  await payDeleting.waitFor({state:'visible'});await page.waitForFunction(()=>[...document.querySelectorAll('[data-record-payment-entry-submit]')].some(b=>!b.disabled&&b.getBoundingClientRect().width>0));
  await payDeleting.click();await payDeleting.waitFor({state:'detached'});
  assert.equal(depositDeleteFixture.paymentWrites,1);assert.equal(depositDeleteFixture.balance,2000);
  await openDeletingVisit();
  await existingRecordQ.locator('[data-record-view-actions]').click();
  await recordActions.locator('[data-record-view-delete]').click();
  await deleteX.waitFor({state:'visible'});
  assert.match(await deleteX.innerText(),/Списание с депозита|Депозит/);
  await deleteX.locator('[data-record-view-delete-confirm]').click();
  const deleteRejected=page.getByText('Тестовый отказ: запись не удалена.',{exact:true});
  await deleteRejected.waitFor({state:'visible'});
  assert.equal(depositDeleteFixture.deleteAttempts,1);assert.equal(depositDeleteFixture.records.length,2);
  assert.equal(depositDeleteFixture.operations.length,1);assert.equal(depositDeleteFixture.balance,2000);
  assert.equal(depositDeleteFixture.notes[0].context.targetSnapshot,undefined);
  await deleteRejected.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await deleteRejected.waitFor({state:'detached'});
  let releaseDeletedRead;
  depositDeleteFixture.holdRecordsRead=new Promise(resolve=>{releaseDeletedRead=resolve;});
  try {
    await deleteX.locator('[data-record-view-delete-confirm]').click();
    await deleteX.waitFor({state:'detached',timeout:10000});await existingRecordQ.waitFor({state:'detached',timeout:10000});
    assert.equal(depositDeleteFixture.deleteWrites,1);
    console.log('PASS actual confirmation closes after DELETE while secondary Journal read is held');
  } finally {releaseDeletedRead();depositDeleteFixture.holdRecordsRead=null;}
  assert.equal(depositDeleteFixture.deleteWrites,1);assert.equal(depositDeleteFixture.balance,3000);
  assert.deepEqual(depositDeleteFixture.records.map(row=>row.id),[unrelated.id]);
  assert.equal(depositDeleteFixture.operations.length,0);assert.equal(depositDeleteFixture.settlements.length,0);
  assert.equal(depositDeleteFixture.events.some(row=>row.recordId===deletingId),false);
  assert.equal(depositDeleteFixture.notes[0].context.targetSnapshot.id,deletingId);assert.equal(depositDeleteFixture.notes[0].context.keep,'note');
  assert.deepEqual(depositDeleteFixture.forbiddenWrites,[]);assert.equal(JSON.stringify(smokeStock),stockBeforeDeleteChain);
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalTools.waitFor({state:'visible'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  await goToMobileDaySpace('smoke-day-a');
  assert.equal(await page.locator('[data-journal-timeline-host] [data-time-usage="'+deletingId+'"]').count(),0);
  // This scenario grants the existing Contacts permission to the synthetic actor.
  // Navigate the same mobile route, then open the exact persisted client card.
  await page.evaluate(()=>{location.hash='people';});
  const deletionContact=page.locator('[data-people-list-host] [data-person="smoke-picker-a"], [data-people-list-host] [role="button"][aria-label="Открыть клиента Анна"]').first();
  try{await deletionContact.waitFor({state:'visible',timeout:15000});}catch(error){
    const diagnostic=await page.evaluate(()=>({hash:location.hash,shell:document.querySelector('[data-v2-app]')?.className,body:document.body.innerText.slice(0,2000),nav:[...document.querySelectorAll('[data-v2-root-item]')].map(x=>[x.dataset.v2RootItem,x.getAttribute('aria-current')])}));
    throw Error('Deleted record Contacts verification missing: '+JSON.stringify(diagnostic),{cause:error});
  }
  await deletionContact.click();
  const deletionOverview=page.locator('.people-overview-layer,.people-overview-q,.people-desktop-overview-q').last();
  const restoredCard=deletionOverview.locator('[data-person-program="deposit:delete-chain-deposit"]');
  await restoredCard.click();
  const restoredQ=page.locator('.loyalty-deposit-instance-q').last();
  await restoredQ.locator('[data-deposit-summary]').click();
  const restoredSummary=page.getByRole('dialog',{name:'Оформление депозита',exact:true});
  await restoredSummary.locator('[data-read-only-sheet]').waitFor({state:'visible'});
  assert.match(await restoredSummary.innerText(),/Остаток депозита\s*3\s*000\s*₽/);
  await restoredSummary.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await restoredQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await deletionOverview.locator('[data-person-overview-history]').click();
  const deletionHistory=page.locator('.people-history-q').filter({has:page.locator('[data-person-history-host]')});
  await deletionHistory.getByText('Контрольная услуга',{exact:false}).first().waitFor({state:'visible'});
  assert.equal(await deletionHistory.getByText('Стрижка',{exact:false}).count(),0);
  await deletionHistory.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await deletionOverview.evaluate(node=>node.v2Close?.()||node.closest('[data-v2-layer]')?.v2Close?.());
  assert.equal(depositDeleteFixture.balance,3000);
  console.log('PASS actual create haircut, deposit payment, reload, rejected delete untouched, single confirmed delete restores deposit, note and unrelated history preserved');
  depositDeleteFixture=null;
  journalTestProcedures=previousDeletionProcedures;journalTestPeople=previousDeletionPeople;journalDays=previousDeletionDays;

  // A separate Desktop session over mocked business facts preserves Mobile tests.
  await page.clock.setSystemTime(new Date(2026,0,10,16,0));
  desktopCounterFixture=true;
  journalCreditTransfer=null;
  journalProgramAssignment=null;
  journalPriceFixture=false;
  standaloneReportFixture={
    operations:[1000,400].map((amount,index)=>({
      operationId:'desktop-calendar-payment-'+index,kind:'payment',status:'completed',
      source:{type:'record',id:'desktop-journal-list-'+index},
      occurredAt:index===0?'2026-01-08T11:00:00Z':'2026-01-09T11:00:00Z',
      data:{workplace:'smoke-day-b',total:amount,serviceAmount:amount,allocations:[{walletId:'cash',amount}]},
    })),
    ledger:[],
  };
  enableJournalList=true;
  journalWorkplaces=journalWorkplaceFixture;
  journalDays=[
    {date:'2026-01-05',workplaceId:'smoke-day-a',from:'09:00',to:'12:00'},
    {date:'2026-01-05',workplaceId:'smoke-day-b',from:'12:00',to:'17:00'},
    {date:'2026-01-06',workplaceId:'smoke-day-a',from:'09:00',to:'12:00'},
    {date:'2026-01-07',workplaceId:'smoke-day-b',from:'12:00',to:'17:00'},
  ];
  journalTestNotes=Array.from({length:18},(_,index)=>({
    id:index ? 'desktop-header-overflow-'+index : 'desktop-header-note',
    date:'2026-01-05',title:index ? 'Заметка '+index : 'Заметка в шапке',
    text:'Заголовок не должен двигаться',color:'#63E6BE',
  }));
  const desktopClientCode='D012';
  const desktopClientName='Клиент для Desktop';
  const desktopClientSurname='ДлиннаяФамилияКотораяМожетНеПоместитьсяВКолонке';
  journalTestPeople=[...journalTestPeople,
    {key:'desktop-journal-person',uei:desktopClientCode,name:desktopClientName,surname:desktopClientSurname},
    {key:'desktop-journal-creator',name:'Автор тестовой записи',accounts:['desktop-creator-account']},
  ];
  const desktopEntry={...unassignedVisit,id:'desktop-journal-a',workplaceId:'smoke-day-a',date:'2026-01-05',from:'10:00',to:'11:00',
    createdAt:'2026-01-02T18:43:00Z',createdBy:{type:'user',accountId:'desktop-creator-account'},
    personKey:'desktop-journal-person',person:{id:'not-a-client-code',name:'Имя из старой записи',phone:'+79999999999'}};
  journalTestEvents=[{id:'desktop-journal-event',title:'Событие для Desktop',description:'Проверяем боковое превью',date:'2026-01-05',from:'13:00',to:'13:30',workplaceId:'smoke-day-b',color:'#9D4EDD'}];
  journalTestRecords=[desktopEntry,{...desktopEntry,id:'desktop-journal-old',date:'2025-08-03'},...Array.from({length:24},(_,index)=>({
    ...desktopEntry,id:'desktop-journal-list-'+index,workplaceId:'smoke-day-b',personKey:'smoke-journal-person',
    person:{key:'smoke-journal-person',name:'Другой клиент'},
    date:'2026-01-'+String(index+8).padStart(2,'0'),from:'13:00',to:'14:00',
    ...(index===2?{historicalVisit:'Не пришёл'}:{}),
    ...(index===0?{source:'manual',createdBy:{name:'Имя из старой записи'}}:{}),
    ...(index===1?{source:'online-booking',createdBy:{},historicalCreatorName:'Самозапись'}:{}),
  }))];
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>localStorage.setItem('professional:workplace-context:journal:desktop',JSON.stringify({workplaceId:'smoke-day-a'})));
  desktopJournalReadFailure=true;
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  const journalRetry=page.locator('[data-workspace-load-error] [data-workspace-retry]');
  await journalRetry.waitFor({state:'visible'});
  assert.ok((await journalRetry.boundingBox()).width<160,'Failed Journal read uses a compact retry, not a full-width button');
  desktopJournalReadFailure=false;
  await journalRetry.click();
  const desktopJournal=page.locator('.v2-journal-desktop-toolbar');
  await desktopJournal.waitFor({state:'visible'});
  await journalRetry.waitFor({state:'detached'});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,5,12)}})));
  const desktopActions=desktopJournal.locator('[data-journal-create-menu]');
  await desktopActions.waitFor({state:'visible'});
  assert.equal(await page.locator('[data-journal-settings]').count(),0,'Desktop Journal has no V settings triangle');
  assert.equal(await desktopActions.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(224, 214, 214)','The Desktop ellipsis uses pearl on H');
  assert.deepEqual(await desktopActions.evaluate(node=>[node.offsetWidth,node.offsetHeight]),[36,36]);
  assert.equal(await page.locator('[data-journal-day-columns] [data-journal-work-column]').count(),2,'Even with old saved selection, both spaces display on Desktop Day');
  const journalDayHeadings=page.locator('[data-journal-day-columns] .journal-day-columns__heading');
  assert.deepEqual(await journalDayHeadings.locator('strong').allTextContents(),['Тестовое пространство A','Тестовое пространство B']);
  const dayClient=page.locator('[data-time-usage="desktop-journal-a"] .journal-record__head');
  assert.equal(await dayClient.locator('.journal-record__identity').getAttribute('title'),
    [desktopClientCode,desktopClientName,desktopClientSurname].join(' '),'Client identity comes from the current card, not the snapshot or its ID');
  const dayIdentity=await dayClient.evaluate(head=>{
    const rect=node=>node.getBoundingClientRect();
    const [code,name,surname,total]=['.journal-record__client-code','.journal-record__client-name','.journal-record__client-surname','.journal-record__total'].map(selector=>head.querySelector(selector));
    return {parts:[code.textContent,name.textContent,surname.textContent],noWrap:[code,name,surname,total].every(node=>Math.abs(rect(node).top-rect(code).top)<1),
      primaryFits:[code,name].every(node=>node.scrollWidth<=node.clientWidth+1),totalAtRight:rect(total).left>=rect(name).right};
  });
  assert.deepEqual(dayIdentity.parts,[desktopClientCode,desktopClientName,desktopClientSurname]);
  assert.ok(dayIdentity.noWrap&&dayIdentity.primaryFits&&dayIdentity.totalAtRight,JSON.stringify(dayIdentity));
  const firstHeadingMetrics=journalDayHeadings.first().locator('[data-journal-workplace-metrics]');
  assert.match(await firstHeadingMetrics.innerText(),/3 ч\s*\/\s*1 ч/,'Workplace displays the shift and its booked duration');
  assert.match(await firstHeadingMetrics.innerText(),/1 зп\s*\/\s*\d+ пр/);
  assert.equal(await journalDayHeadings.locator('[data-journal-workplace-metrics]').count(),2,'Every visible workplace has a second row of metrics');
  const readableHeading=await journalDayHeadings.first().locator('strong').evaluate(node=>{
    const style=getComputedStyle(node);
    return [parseFloat(style.fontSize),Number(style.fontWeight)];
  });
  assert.ok(readableHeading[0]>=16&&readableHeading[1]>=700,JSON.stringify(readableHeading));
  assert.deepEqual(await journalDayHeadings.locator('[data-journal-column-clock]').evaluateAll(nodes=>nodes.map(node=>[node.dataset.journalColumnClock,getComputedStyle(node).borderTopWidth])),[['smoke-day-a','0px'],['smoke-day-b','0px']]);
  assert.ok((await firstHeadingMetrics.boundingBox()).y>(await journalDayHeadings.first().locator('strong').boundingBox()).y,'Metrics have their own row below the title and clock');
  const dividerCheck=await page.locator('[data-journal-day-columns]').evaluate(node=>{
    const rect=n=>n.getBoundingClientRect();
    const line=rect(node.querySelector('.journal-work-column__divider'));
    const heading=rect(node.querySelectorAll('.journal-day-columns__heading')[1]);
    const timeline=node.querySelector('.time-timeline');
    const columns=node.querySelector('.journal-work-columns');
    const work=node.querySelectorAll('.journal-work-field--slots');
    return [line.left-heading.left, line.left-rect(work[1].parentElement).left,
      line.top-rect(timeline).top,
      line.bottom-Math.max(rect(work[0]).bottom,rect(work[1]).bottom),
      line.bottom<=rect(columns).bottom+1,
      work[0].querySelector('[data-time-slot-from="12:00"]')===null,
      rect(timeline.querySelector('.time-timeline__hour')).right <= rect(columns).left+1,
      getComputedStyle(work[0]).backgroundColor==='rgb(255, 255, 255)',
      getComputedStyle(timeline).backgroundColor==='rgba(0, 0, 0, 0)',
      timeline.querySelectorAll('.time-timeline__line').length===0,
      getComputedStyle(work[0].querySelectorAll('.journal-work-field__slot')[1]).boxShadow!=='none'];
  });
  assert.ok(dividerCheck.slice(0,4).every(n=>Math.abs(n)<1)&&dividerCheck.slice(4).every(Boolean),JSON.stringify(dividerCheck));
  const quarterHourGrid = await page.locator('[data-journal-workday-grid]').evaluate(node=>{
    const slots=[...node.querySelectorAll('[data-journal-work-column="smoke-day-a"] .journal-work-field__slot')].slice(0,4);
    const axes=[...node.querySelectorAll('[data-journal-pinned-axis] > .time-timeline__slot')].slice(0,5);
    const axisHour=axes[4].getBoundingClientRect().top-axes[0].getBoundingClientRect().top;
    const columnHour=slots[3].getBoundingClientRect().bottom-slots[0].getBoundingClientRect().top;
    const sameWidth=slots.every(slot=>slot.getBoundingClientRect().width===slots[0].getBoundingClientRect().width);
    return {intervals:slots.map(slot=>[slot.dataset.timeSlotFrom,slot.dataset.timeSlotTo]),axisHour,columnHour,sameWidth};
  });
  assert.deepEqual(quarterHourGrid.intervals,[['09:00','09:15'],['09:15','09:30'],['09:30','09:45'],['09:45','10:00']]);
  assert.ok(quarterHourGrid.axisHour>60&&Math.abs(quarterHourGrid.axisHour-quarterHourGrid.columnHour)<1&&quarterHourGrid.sameWidth,JSON.stringify(quarterHourGrid));
  const inlineNote = page.locator('[data-h-inline] [data-note-reel="desktop-header-note"]');
  await inlineNote.waitFor({state:'visible'});
  assert.deepEqual(await inlineNote.evaluate(node=>[node.offsetWidth,node.offsetHeight]),[60,60],'The original square note card stays unchanged in the title row');
  assert.equal(await page.locator('[data-v2-y-host] [data-note-reel]').count(),0,'Desktop notes never create a separate strip above Z');
  const desktopAnchors = () => shell.evaluate(node=>{
    const z=node.querySelector('.v2-front>.v2-z:not(.v2-z--layer)');
    const pos = selector => {
      const r=z.querySelector(selector).getBoundingClientRect();
      return [r.left,r.top];
    };
    return [pos('[data-h-title]'),pos('[data-view-navigation]'),pos('[data-journal-create-menu]'),pos('[data-journal-desktop-graph]'),
      pos(':scope > [data-v2-z-body]')];
  });
  const withNotes = await desktopAnchors();
  const desktopCounter=page.locator('[data-h-accessory] [data-journal-record-count]');
  assert.equal(await desktopCounter.count(),0,'The desktop H has no redundant aggregate counter');
  const railCheck = await page.locator('[data-h-inline] .note-reels__rail').evaluate(rail=>{
    const row=rail.closest('[data-h-title-row]');
    const header=row.closest('[data-v2-z-header]');
    const rect=node=>node.getBoundingClientRect();
    const bounds=rect(rail);
    const firstAtStart=Math.abs(rect(rail.firstElementChild).right-bounds.right)<2;
    const title=row.querySelector('[data-h-title]');
    const titleGap=bounds.left-rect(title).right;
    const titleFits=title.scrollWidth<=title.clientWidth+1;
    const switchGap=bounds.left-rect(header.querySelector('[data-view-navigation]')).right;
    const actionsGap=rect(header.querySelector('[data-journal-desktop-graph]')).left-bounds.right;
    const rightGap=rect(row).right-bounds.right;
    const scrollOwner=getComputedStyle(rail).overflowX;
    rail.scrollLeft=-rail.scrollWidth;
    const last=rect(rail.lastElementChild);
    return {firstAtStart,titleFits,titleGap,switchGap,actionsGap,rightGap,scrollOwner,
      didScroll:rail.scrollLeft<0,lastInside:last.left>=bounds.left-1&&last.right<=bounds.right+1};
  });
  assert.ok(railCheck.firstAtStart && railCheck.titleFits && railCheck.titleGap>12 && railCheck.switchGap>=0
    && railCheck.actionsGap>=0 && railCheck.rightGap>12,JSON.stringify(railCheck));
  assert.ok(railCheck.scrollOwner==='auto'&&railCheck.didScroll&&railCheck.lastInside,JSON.stringify(railCheck));
  assert.deepEqual(await desktopAnchors(),withNotes,'Scrolling many notes does not move the header or body');
  const assertStableJournal = (current, message) => {
    assert.ok(current.every((box,index)=>box.every((v,axis)=>(index===4&&axis===0)||Math.abs(v-withNotes[index][axis])<=1)),message+' '+JSON.stringify({withNotes,current}));
  };
  const todayButton=desktopJournal.locator('[data-view-shortcut]');
  assert.equal(await todayButton.count(),1);
  const controlSizes=await desktopJournal.locator('[data-view-navigation] button').evaluateAll(nodes=>nodes.map(node=>{
    const box=node.getBoundingClientRect(), style=getComputedStyle(node);
    return [box.width,box.height,style.fontSize,style.fontFamily];
  }));
  assert.deepEqual(controlSizes[0],controlSizes[1],'Today uses the same dimensions and font as Day');
  assert.deepEqual(controlSizes[0],controlSizes[2],'Today uses the same dimensions and font as List');
  assert.equal(await desktopJournal.locator('[data-view-navigation]').evaluate(node=>getComputedStyle(node).borderTopColor),'rgb(224, 214, 214)');
  assert.equal(await desktopJournal.getByRole('tab',{name:'День',exact:true}).evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(224, 214, 214)');
  const desktopHouse=desktopJournal.locator('[data-journal-desktop-workplaces]');
  const desktopClock=desktopJournal.locator('[data-journal-desktop-time]');
  assert.equal(await desktopHouse.count(),1,'The Day toolbar has a house for visible spaces');
  const sidebarMonth=page.locator('[data-v2-sidebar-month]');
  const onlyA=sidebarMonth.locator('[data-calendar-date="2026-01-06"]');
  const onlyB=sidebarMonth.locator('[data-calendar-date="2026-01-07"]');
  assert.match(await onlyA.getAttribute('class'),/is-working/);
  assert.match(await onlyB.getAttribute('class'),/is-working/,'Every workspace contributes to bold working dates');
  const sidebarDay=sidebarMonth.locator('[data-calendar-date="2026-01-05"]');
  const sidebarToday=sidebarMonth.locator('.calendar__date.is-today');
  const pearlColor=await desktopActions.evaluate(node=>getComputedStyle(node).backgroundColor);
  const financeRoot=shell.locator('[data-v2-root-item="finance"]');
  const journalRoot=shell.locator('[data-v2-root-item="journal"]');
  const navChevron=control=>control.evaluate(node=>{
    const style=getComputedStyle(node,'::after');
    return [style.content,style.transform,style.borderRightColor];
  });
  assert.equal(await financeRoot.getAttribute('aria-expanded'),'false');
  const financeChevronClosed=await navChevron(financeRoot);
  assert.notEqual(financeChevronClosed[0],'none','Collapsed branches have a chevron');
  assert.equal(financeChevronClosed[2],pearlColor,'Chevron uses the same beige as the sidebar text');
  assert.equal(await journalRoot.getAttribute('aria-expanded'),null,'Journal has no nested menu and no disclosure state');
  const sidebarPalette=await shell.locator('.v2-card-deck [data-v2-root-item]:visible').evaluateAll(nodes=>nodes.map(node=>({
    label:node.querySelector('strong')?.textContent?.trim()||'',
    ink:getComputedStyle(node.querySelector('strong')||node).color,
    icon:node.querySelector('.v2-nav-icon svg')?getComputedStyle(node.querySelector('.v2-nav-icon svg')).stroke:null,
  })));
  for(const label of ['Клиенты','Журнал','Сервис','Лояльность','Финансы','Склад']){
    const entry=sidebarPalette.find(item=>item.label===label);
    assert.deepEqual(entry,{label,ink:pearlColor,icon:pearlColor},'The sidebar label and icon share the beige date outline');
  }
  const checkSidebarToday=async()=>{
    const todayStyle=await sidebarToday.evaluate(cell=>{
      const number=cell.querySelector('.calendar__date-number');
      const fill=cell.querySelector('.calendar__date-fill');
      return {day:getComputedStyle(cell).backgroundColor,number:getComputedStyle(number).color,
        shadow:getComputedStyle(number).textShadow,occupancyHeight:fill?.getBoundingClientRect().height||0};
    });
    assert.equal(todayStyle.day,pearlColor,'Today has the same beige fill as the ellipsis');
    assert.equal(todayStyle.number,'rgb(17, 17, 17)','Today stays black even on a weekend');
    assert.equal(todayStyle.shadow,'none');
    assert.ok(todayStyle.occupancyHeight>0&&todayStyle.occupancyHeight<=5,'A thin occupancy strip keeps Today mostly beige without hiding its bookings');
  };
  await checkSidebarToday();
  const selectedStyle=await sidebarDay.evaluate(cell=>({background:getComputedStyle(cell).backgroundColor,
    border:getComputedStyle(cell,'::after').borderTopColor}));
  assert.deepEqual(selectedStyle,{background:'rgba(0, 0, 0, 0)',border:pearlColor},'Another selected date has a beige outline and no selection fill');
  assert.equal(await sidebarMonth.locator('.calendar__date-count').count(),0,'Desktop F month shows no numeric counters');
  assert.deepEqual((await sidebarDay.locator('.calendar__date-indicator').evaluateAll(nodes=>nodes.map(node=>[
    node.getAttribute('aria-label'),node.style.getPropertyValue('--calendar-indicator'),
  ]))).sort(),[['Тестовое пространство A','#AB80DE'],['Тестовое пространство B','#6CA57C']]);
  assert.equal(await onlyA.locator('.calendar__date-indicator').count(),1);
  assert.equal(await onlyB.locator('.calendar__date-indicator').count(),1);
  const sidebarPaint=await sidebarDay.evaluate(cell=>{
    const fill=cell.querySelector('.calendar__date-fill');
    const box=cell.getBoundingClientRect();
    return {cellHeight:box.height,fillHeight:fill?.getBoundingClientRect().height||0,
      gradient:fill?.style.getPropertyValue('--calendar-date-fill')||'',
      weight:Number(getComputedStyle(cell.querySelector('.calendar__date-number')).fontWeight)};
  });
  assert.ok(sidebarPaint.cellHeight>=45&&sidebarPaint.cellHeight<58&&sidebarPaint.fillHeight>sidebarPaint.cellHeight-4
    &&sidebarPaint.weight>=700,JSON.stringify(sidebarPaint));
  assert.match(sidebarPaint.gradient,/--journal-record-unpaid-bg/,'An unpaid visit uses the shared light yellow-green');
  assert.match(sidebarPaint.gradient,/#777A7D/i,'Events keep the calendar color across workplaces');
  const sidebarDate = day=>sidebarMonth.locator('[data-calendar-date="2026-01-'+day+'"]');
  const occupationColor = cell=>cell.locator('.calendar__date-fill').evaluate(node=>getComputedStyle(node).backgroundImage);
  assert.equal(await sidebarMonth.getByText('!',{exact:true}).count(),0,'The sidebar has no payment badge');
  assert.match(await occupationColor(sidebarDate('08')),/rgb\(180, 209, 184\)/,'Paid visits use the same green as the paid record heading');
  assert.match(await occupationColor(sidebarDate('09')),/rgb\(239, 255, 187\)/,'Partially paid visits use the light yellow-green while money remains due');
  assert.match(await occupationColor(sidebarDate('10')),/rgb\(241, 218, 218\)/,'A no-show keeps its own calendar color');
  assert.match(await occupationColor(sidebarDate('11')),/rgb\(239, 255, 187\)/,'A future booking still shows as unpaid in the calendar');
  const sidebarOff=sidebarMonth.locator('[data-calendar-date="2026-01-04"]');
  const mutedRed='rgb(211, 139, 135)';
  assert.equal(await sidebarOff.locator('.calendar__date-number').evaluate(node=>getComputedStyle(node).color),mutedRed);
  assert.equal(await sidebarMonth.locator('.calendar__date.is-neighbor.is-weekend .calendar__date-number').first().evaluate(node=>getComputedStyle(node).color),mutedRed);
  assert.equal(await sidebarOff.locator('.calendar__date-indicator,.calendar__date-fill').count(),0);
  assert.equal(await sidebarOff.locator('.calendar__date-number').evaluate(node=>Number(getComputedStyle(node).fontWeight)),400);
  assert.equal(await desktopClock.count(),0,'The Day toolbar has no duplicate time control');
  assert.deepEqual(await desktopJournal.locator('.v2-journal-desktop-actions button').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label'))),['Рабочее пространство','График','Z-отчёт','Действия']);
  const shiftsBeforeColumnEdit=JSON.stringify(journalDays);
  await page.locator('[data-journal-column-clock="smoke-day-a"]').click();
  await range.waitFor({state:'visible'});
  assert.equal(await range.locator('[name="dayWorkplaceFrom"]').inputValue(),'09:00');
  assert.equal(await range.locator('[name="dayWorkplaceTo"]').inputValue(),'12:00');
  assert.equal(await range.getByRole('button',{name:'Сделать выходным'}).count(),0,'A shift with an appointment cannot be removed');
  const saveBounds=await range.locator('[data-day-workplace-time-save]').evaluate(button=>{
    const row=button.parentElement.getBoundingClientRect();
    const box=button.getBoundingClientRect();
    return {rowWidth:row.width,width:box.width,rightGap:row.right-box.right};
  });
  assert.ok(saveBounds.width<=saveBounds.rowWidth*0.65&&Math.abs(saveBounds.rightGap)<1,JSON.stringify(saveBounds));
  await range.locator('[name="dayWorkplaceTo"]').evaluate(input=>{input.value='13:00';});
  await range.locator('[data-day-workplace-time-save]').click();
  const columnConflict=page.locator('[data-v2-x-role="editor"]').filter({has:page.locator('[data-timetable-conflicts-cancel]')});
  await columnConflict.waitFor({state:'visible'});
  assert.equal(await columnConflict.locator('[data-timetable-conflict-participant]').count(),2,'The column clock opens editable overlap in X');
  assert.equal(await columnConflict.locator('[name="timetableConflictTo0_0"]').inputValue(),'13:00');
  await columnConflict.locator('[data-timetable-conflicts-cancel]').click();
  await columnConflict.waitFor({state:'detached'});
  assert.equal(JSON.stringify(journalDays),shiftsBeforeColumnEdit,'Closing an overlap keeps original schedule');
  quickSaleUiFixture=true;
  assert.equal(await journalDayHeadings.count(),2,'Quick sale starts on a day with two active workplaces');
  desktopSalePosting={requests:[]};
  await desktopActions.click();
  await page.locator('.journal-create-popup [data-journal-create-action="sale"]').click();
  const desktopSaleX=page.locator('.sale-x[aria-label="Продажа"]');
  await desktopSaleX.waitFor({state:'visible',timeout:8000});
  assert.equal(await desktopSaleX.evaluate(node=>Boolean(node.closest('[data-v2-q="true"]'))),false,'Quick sale is not placed inside a Q');
  assert.equal(await desktopSaleX.locator('[data-sale-workplace-picker]').count(),0,'No workspace step in quick sale');
  await desktopSaleX.locator('[data-sale-products] table thead').waitFor({state:'visible',timeout:8000});
  assert.equal(await desktopSaleX.locator('[data-sale-products] table thead').count(),1,'Quick sale starts with the shared table');
  await desktopSaleX.locator('[data-sale-products] [data-ui-select-trigger]').first().click();
  await page.locator('[data-ui-select-option]').filter({hasText:'Тестовый шампунь'}).click();
  await desktopSaleX.locator('[data-sale-save]').click();
  const desktopSaleLines=page.locator('[data-standalone-sale-lines]');
  await desktopSaleLines.waitFor({state:'visible'});
  assert.match(await desktopSaleLines.innerText(),/Тестовый шампунь/,'Product selection proceeds directly to Payment on a multi-space day');
  const saleWalletRow=page.locator('[data-standalone-sale-methods] [data-payment-allocation-row="0"]');
  await saleWalletRow.waitFor({state:'visible',timeout:8500}).catch(async cause=>{
    const saleError=await page.locator('[data-standalone-sale-error]').innerText();
    throw new Error('Desktop sale wallet: '+saleError,{cause});
  });
  await saleWalletRow.locator('[data-ui-select-trigger]').click();
  await page.locator('[data-ui-select-option][data-value="wallet:smoke-wallet-0"]').click();
  await saleWalletRow.locator('[data-payment-allocation-amount]').fill('750');
  await page.locator('[data-standalone-sale-pay]').click({timeout:8500});
  await desktopSaleLines.waitFor({state:'detached'});
  await desktopSaleX.waitFor({state:'detached'});
  assert.equal(desktopSalePosting.requests.length,1);
  assert.equal(desktopSalePosting.requests[0].source.type,'standalone-sale');
  assert.equal(desktopSalePosting.requests[0].workplace,'smoke-day-a','Posting automatically uses the earliest shift (09:00 before 12:00)');
  assert.equal(desktopSalePosting.requests[0].serviceAmount,750);
  desktopSalePosting=null;
  quickSaleUiFixture=false;
  await onlyA.click();
  await journalDayHeadings.nth(1).waitFor({state:'detached'});
  assert.equal(await journalDayHeadings.count(),1,'Switching to one workplace fills the single Day column');
  assert.equal(await journalDayHeadings.locator('[data-journal-workplace-metrics]').count(),1,'Even a single enabled space keeps its detailed metrics');
  await inlineNote.waitFor({state:'detached'});
  assert.equal(await desktopCounter.count(),0,'Changing the date does not bring back the general counter');
  assertStableJournal(await desktopAnchors(),'A day without notes leaves title, controls and Z stationary');
  assert.match(await onlyB.getAttribute('class'),/is-working/,'Choosing a day with only A does not hide B from the sidebar month');
  assert.equal(await onlyB.locator('.calendar__date-indicator').count(),1,'B retains its workspace color');
  assert.equal(await sidebarDay.locator('.calendar__date-indicator').count(),2,'Both spaces remain visible on their shared date');

  const leftCalendar=page.locator('[data-v2-desktop-calendar]');
  assert.equal(await leftCalendar.locator('[data-view-navigation]').count(),0,'The left month has no Records/Schedule switch');
  const sidebarReadBefore=await leftCalendar.locator('.calendar__month').innerText();
  await desktopJournal.locator('[data-journal-desktop-graph]').click();
  const scheduleQ=page.locator('[data-v2-q="true"]').filter({has:page.locator('[data-graph-q-calendar]')});
  await scheduleQ.waitFor({state:'visible'});
  assert.equal(await scheduleQ.locator('.v2-q-title').innerText(),'График');
  const desktopGraphPager=scheduleQ.locator('[data-journal-graph-pager]');
  const desktopGraphSpace=desktopGraphPager.locator('[data-journal-mobile-day-current]');
  assert.equal(await desktopGraphSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-a');
  assert.equal(await desktopGraphPager.locator('[data-journal-workplace-step]').count(),0,'Graph matches the single visible Day column');
  const headingGeometry=await scheduleQ.evaluate(node=>{
    const h=node.querySelector('.v2-q-title'),x=node.querySelector('[data-v2-q-close]');
    const a=h.getBoundingClientRect(),b=x.getBoundingClientRect();
    return [Math.abs(a.top+a.height/2-b.top-b.height/2),Number(getComputedStyle(h).fontWeight)];
  });
  assert.ok(headingGeometry[0]<=2&&headingGeometry[1]>=700,JSON.stringify(headingGeometry));
  assert.equal(await leftCalendar.locator('[data-journal-graph-calendar]').count(),0,'Only the Q calendar is editable');
  const qWorking=scheduleQ.locator('[data-calendar-date="2026-01-06"]');
  const qOff=scheduleQ.locator('[data-calendar-date="2026-01-07"]');
  const leftTools = () => scheduleQ.evaluate(node=>{
    const row=node.querySelector('[data-graph-q-tools]').getBoundingClientRect();
    return ['[data-graph-q-workplace]','[data-graph-q-time]'].map(selector=>node.querySelector(selector).getBoundingClientRect().left-row.left);
  });
  const withoutAction = await leftTools();
  assert.ok(Math.abs(withoutAction[0])<1&&withoutAction[1]>0,'Square controls sit at the left edge before selecting dates');
  await qWorking.click();
  const qApply=scheduleQ.locator('[data-timetable-apply]');
  assert.equal(await qApply.innerText(),'Выходной');
  assert.deepEqual(await leftTools(),withoutAction,'Selecting dates does not move the square controls');
  const graphHeadingRows=await scheduleQ.evaluate(node=>{
    const rect=selector=>node.querySelector(selector).getBoundingClientRect();
    const house=rect('[data-graph-q-workplace]'),clock=rect('[data-graph-q-time]'),action=rect('[data-timetable-apply]');
    const month=rect('[data-graph-q-month] .calendar__header'),grid=rect('[data-graph-q-calendar] .calendar__grid');
    const row=rect('[data-graph-q-tools]');
    return [Math.abs(row.left-house.left)<1,Math.abs(row.right-action.right)<1,
      house.left<clock.left&&clock.right<action.left,Math.abs((clock.top+clock.bottom)-(action.top+action.bottom))<2,
      month.top>=action.bottom,grid.top>month.bottom];
  });
  assert.ok(graphHeadingRows.every(Boolean),JSON.stringify(graphHeadingRows));
  await qOff.click();
  assert.equal(await qOff.getAttribute('aria-pressed'),'false','Never mix a working day and an off day');
  await scheduleQ.locator('[data-graph-q-time]').click();
  await range.waitFor({state:'visible'});
  await range.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await range.waitFor({state:'detached'});
  await scheduleQ.locator('[data-v2-q-close]').click();
  await scheduleQ.waitFor({state:'detached'});
  assert.equal(await leftCalendar.locator('.calendar__month').innerText(),sidebarReadBefore,'The sidebar stays on its month after closing Schedule');
  await desktopHouse.click();
  const sharedGraphCheckB=page.locator('.journal-workplace-popup [data-journal-workplace-visible="smoke-day-b"]');
  assert.equal(await sharedGraphCheckB.isChecked(),false);
  await sharedGraphCheckB.click();
  await page.locator('.journal-workplace-popup').waitFor({state:'detached'});
  await desktopJournal.locator('[data-journal-desktop-graph]').click();
  const graphMonth=scheduleQ.locator('[data-graph-q-month]');
  const initialGraphMonth=await graphMonth.locator('.calendar__month').innerText();
  await graphMonth.locator('[data-calendar-next]').click();
  assert.notEqual(await graphMonth.locator('.calendar__month').innerText(),initialGraphMonth,'Month switches from the dedicated header row');
  await graphMonth.locator('[data-calendar-prev]').click();
  assert.equal(await graphMonth.locator('.calendar__month').innerText(),initialGraphMonth);
  await scheduleQ.locator('[data-graph-q-workplace]').click();
  assert.equal(await sharedGraphCheckB.isChecked(),true,'A space enabled in the Desktop Day is also checked in Graph');
  await closeJournalPicker(page.locator('.journal-workplace-popup'));
  await desktopGraphPager.locator('[data-journal-workplace-step="1"]').click();
  assert.equal(await desktopGraphSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-b');
  assert.equal(await graphMonth.locator('.calendar__month').innerText(),initialGraphMonth,'Switching spaces preserves the displayed month');
  await scheduleQ.locator('[data-calendar-date="2026-01-06"]').click();
  await scheduleQ.locator('[data-timetable-apply]').click();
  const desktopConflict=page.locator('[data-v2-q="true"]').filter({has:page.locator('[data-timetable-conflicts-save]')});
  await desktopConflict.waitFor({state:'visible'});
  const conflictTopDate=desktopConflict.locator('[data-timetable-conflict-header-date] [data-timetable-conflict-date]');
  assert.equal(await conflictTopDate.getAttribute('datetime'),'2026-01-06');
  const conflictPlacement=await desktopConflict.evaluate(node=>{
    const save=node.querySelector('[data-timetable-conflicts-save]').getBoundingClientRect();
    const date=node.querySelector('[data-timetable-conflict-header-date] time').getBoundingClientRect();
    const body=node.querySelector('[data-v2-q-body]').getBoundingClientRect();
    return [date.top>=save.bottom-2,date.left<save.left,date.bottom<=body.top+1];
  });
  assert.ok(conflictPlacement.every(Boolean),JSON.stringify(conflictPlacement));
  assert.equal(await desktopConflict.locator('[data-timetable-conflict-participant]').count(),2,'Both editable ranges stay in the Q');
  await desktopConflict.locator('[data-v2-q-close]').click();
  await desktopConflict.waitFor({state:'detached'});
  await scheduleQ.locator('[data-graph-q-workplace]').click();
  await sharedGraphCheckB.click();
  await page.locator('.journal-workplace-popup').waitFor({state:'detached'});
  assert.equal(await desktopGraphSpace.getAttribute('data-journal-mobile-day-current'),'smoke-day-a','Hiding the selected workspace moves Graph to the remaining page');
  assert.equal(await journalDayHeadings.count(),1,'Changing the Graph house updates the underlying Day');
  await scheduleQ.locator('[data-v2-q-close]').click();
  await scheduleQ.waitFor({state:'detached'});
  await page.locator('[data-journal-column-clock="smoke-day-a"]').click();
  await range.waitFor({state:'visible'});
  assert.equal(await range.locator('[name="dayWorkplaceFrom"]').inputValue(),'09:00');
  await range.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await range.waitFor({state:'detached'});
  const beforeVisibility=JSON.stringify(journalDays);
  await desktopHouse.click();
  const visibilityPopup=page.locator('.journal-workplace-popup');
  const visibilityB=visibilityPopup.locator('[data-journal-workplace-visible="smoke-day-b"]');
  assert.equal(await visibilityB.isChecked(),false,'Inactive space is initially not displayed');
  await visibilityB.click();
  await visibilityPopup.waitFor({state:'detached'});
  assert.equal(await journalDayHeadings.count(),2,'An explicitly selected off-day space still has a column');
  assert.equal(await page.locator('.journal-work-column__off').innerText(),'Выходной');
  const offDayClock=page.locator('[data-journal-column-clock="smoke-day-b"]');
  assert.equal(await offDayClock.isEnabled(),true,'An off-day clock remains usable');
  assert.equal(await page.locator('[data-time-slot-workplace="smoke-day-b"]').count(),0,'An off day never exposes bookable slots');
  await desktopHouse.click();
  await visibilityB.click();
  await visibilityPopup.waitFor({state:'detached'});
  assert.equal(await journalDayHeadings.count(),1);
  assert.equal(JSON.stringify(journalDays),beforeVisibility,'Toggling visible spaces never writes a schedule');
  await desktopHouse.click();
  await visibilityB.click();
  await visibilityPopup.waitFor({state:'detached'});
  await offDayClock.click();
  await range.waitFor({state:'visible'});
  assert.match(await range.innerText(),/Рабочий день · Тестовое пространство B/);
  const makeColumnWorking=range.getByRole('button',{name:'Сделать рабочим',exact:true});
  assert.equal(await range.locator('[name="dayWorkplaceFrom"]').inputValue(),'10:00','Existing default is only a starting value');
  assert.equal(JSON.stringify(journalDays),beforeVisibility,'Opening an off-day clock does not write a shift');
  await makeColumnWorking.click();
  await columnConflict.waitFor({state:'visible'});
  assert.deepEqual(await columnConflict.locator('[data-timetable-conflict-participant] strong').allTextContents(),['Тестовое пространство B','Тестовое пространство A']);
  assert.equal(await columnConflict.locator('[name="timetableConflictFrom0_0"]').inputValue(),'10:00','Off-day conflict preserves the selected interval');
  await columnConflict.locator('[data-timetable-conflicts-cancel]').click();
  await columnConflict.waitFor({state:'detached'});
  assert.equal(JSON.stringify(journalDays),beforeVisibility,'Cancel leaves the selected space off');
  await offDayClock.click();
  await range.waitFor({state:'visible'});
  await range.locator('[name="dayWorkplaceFrom"]').evaluate(input=>{input.value='21:00';});
  await range.locator('[name="dayWorkplaceTo"]').evaluate(input=>{input.value='22:30';});
  const columnShiftSave=page.waitForResponse(response=>response.url().endsWith('/business-state/operational/days')&&response.request().method()==='PUT'&&response.ok());
  await makeColumnWorking.click();
  const afterColumnCreate=(await (await columnShiftSave).json()).value;
  const newColumnShift=afterColumnCreate.find(day=>day.workplaceId==='smoke-day-b'&&day.date==='2026-01-06');
  assert.deepEqual([newColumnShift?.from,newColumnShift?.to],['21:00','22:30'],'Custom hours create a one-day shift in the chosen space');
  assert.deepEqual(afterColumnCreate.filter(day=>day!==newColumnShift),JSON.parse(beforeVisibility),'Other dates and workplaces stay unchanged');
  await page.locator('[data-time-slot-workplace="smoke-day-b"][data-time-slot-from="21:00"]').waitFor({state:'visible'});
  await sidebarMonth.locator('[data-calendar-date="2026-01-07"]').click();
  assert.deepEqual(await journalDayHeadings.locator('strong').allTextContents(),['Тестовое пространство B','Тестовое пространство A'],'Active workplaces are first even when their catalog order is later');
  assert.equal(await journalDayHeadings.last().locator('[data-journal-column-clock]').getAttribute('data-journal-column-clock'),'smoke-day-a','The selected off-day workplace is still displayed to the right');
  await page.setViewportSize({width:900,height:900});
  const scrollGeometry=await page.locator('[data-journal-day-columns]').evaluate(async root=>{
    const rect=node=>node.getBoundingClientRect();
    const axis=root.querySelector('[data-journal-pinned-axis]');
    const head=root.querySelector('.journal-day-columns__axis-head');
    const column=root.querySelector('[data-journal-work-column="smoke-day-b"]');
    const label=axis.querySelector('.time-timeline__hour');
    const before=[rect(axis).left,rect(head).left,rect(label).left,rect(column).left];
    root.scrollLeft=130;
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const delta=[rect(axis).left,rect(head).left,rect(label).left,rect(column).left].map((pos,i)=>pos-before[i]);
    const box=rect(axis);
    const body=root.closest('[data-v2-z-body]');
    const sampleY=Math.max(box.top,body?.getBoundingClientRect().top||0)+24;
    const over=axis.contains(document.elementFromPoint(box.left+8,sampleY));
    const result={scroll:root.scrollLeft,delta,over};
    root.scrollLeft=0;
    return result;
  });
  assert.ok(scrollGeometry.scroll>10&&scrollGeometry.over&&scrollGeometry.delta.slice(0,3).every(n=>Math.abs(n)<1)
    && Math.abs(scrollGeometry.delta[3]+scrollGeometry.scroll)<1,JSON.stringify(scrollGeometry));
  await onlyA.click();
  const dayGrid = page.locator('[data-journal-day-columns]');
  const verticalScroll = await dayGrid.evaluate(async root=>{
    const rect=node=>node.getBoundingClientRect();
    const header=root.querySelector('[data-journal-workday-headings]');
    const head=root.querySelector('.journal-day-columns__axis-head');
    const axis=root.querySelector('[data-journal-pinned-axis]');
    const workplace=root.querySelector('[data-journal-column-clock="smoke-day-b"]');
    const grid=root.querySelector('[data-journal-work-column="smoke-day-a"]');
    const body=root.closest('[data-v2-z-body]');
    const date=body.parentElement.querySelector('[data-journal-period-navigation]');
    const before=[rect(header).top,rect(date).top,rect(grid).top,rect(workplace).left,rect(axis).left,rect(head).left];
    root.scrollTop=180;
    root.scrollLeft=130;
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const delta=[rect(header).top,rect(date).top,rect(grid).top,rect(workplace).left,rect(axis).left,rect(head).left].map((pos,i)=>pos-before[i]);
    const box=rect(header);
    const coversGrid=header.contains(document.elementFromPoint(rect(root).left+70,box.top+12));
    return {x:root.scrollLeft,y:root.scrollTop,outerY:body.scrollTop,delta,coversGrid};
  });
  assert.ok(verticalScroll.x>10&&verticalScroll.y>80&&verticalScroll.outerY===0&&verticalScroll.coversGrid
    && [0,1,4,5].every(i=>Math.abs(verticalScroll.delta[i])<1)
    && Math.abs(verticalScroll.delta[2]+verticalScroll.y)<1
    && Math.abs(verticalScroll.delta[3]+verticalScroll.x)<1,JSON.stringify(verticalScroll));
  await offDayClock.click();
  await range.waitFor({state:'visible'});
  assert.equal(await range.locator('[name="dayWorkplaceFrom"]').inputValue(),'21:00','The pinned header clock opens the correct space after scrolling');
  const dayOffButton=range.getByRole('button',{name:'Сделать выходным',exact:true});
  assert.equal(await dayOffButton.locator('svg').count(),1,'Empty shift has a calendar-minus action');
  const dayOffDialog=page.locator('[data-v2-x-role="editor"]').filter({has:page.locator('[data-timetable-column-day-off-confirm]')});
  const shiftsBeforeRemoval=JSON.stringify(journalDays);
  await dayOffButton.click();
  await dayOffDialog.waitFor({state:'visible'});
  assert.match(await dayOffDialog.innerText(),/Тестовое пространство B/);
  assert.equal(JSON.stringify(journalDays),shiftsBeforeRemoval,'Opening the confirmation does not alter the schedule');
  await dayOffDialog.locator('[data-timetable-column-day-off-cancel]').click();
  await dayOffDialog.waitFor({state:'detached'});
  assert.equal(JSON.stringify(journalDays),shiftsBeforeRemoval,'Cancelling does not alter the schedule');
  if (!(await dayOffButton.isVisible())) await offDayClock.click();
  await dayOffButton.click();
  await dayOffDialog.waitFor({state:'visible'});
  const columnShiftRemoval=page.waitForResponse(response=>response.url().endsWith('/business-state/operational/days')&&response.request().method()==='PUT'&&response.ok());
  await dayOffDialog.locator('[data-timetable-column-day-off-confirm]').click();
  const afterColumnRemoval=(await (await columnShiftRemoval).json()).value;
  assert.deepEqual(afterColumnRemoval,JSON.parse(shiftsBeforeRemoval).filter(day=>day.workplaceId!=='smoke-day-b'||day.date!=='2026-01-06'));
  await dayOffDialog.waitFor({state:'detached'});
  await range.waitFor({state:'detached'});
  const offColumn=page.locator('.journal-work-column__off');
  await offColumn.waitFor({state:'visible'});
  assert.equal(await offColumn.innerText(),'Выходной');
  assert.equal(await offDayClock.count(),1,'Turning off a shift leaves the selected column in the Journal');
  await page.setViewportSize({width:1280,height:900});
  await sidebarMonth.locator('[data-calendar-date="2026-01-04"]').click();
  quickSaleUiFixture=true;
  await desktopActions.click();
  await page.locator('.journal-create-popup [data-journal-create-action="sale"]').click();
  const offDaySalePlace=page.locator('.journal-create-popup [data-journal-create-action="smoke-day-b"]');
  await offDaySalePlace.click();
  await desktopSaleX.locator('[data-sale-products] table thead').waitFor({state:'visible'});
  await desktopSaleX.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await desktopSaleX.waitFor({state:'detached'});
  await sidebarMonth.locator('[data-calendar-date="2026-01-05"]').click();
  quickSaleUiFixture=false;
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('professional:desktop-journal-date',{detail:{date:new Date(2026,0,11,12)}})));
  await page.locator('[data-journal-day-columns] [data-time-usage="desktop-journal-list-3"]').locator(confirmationSelector).waitFor({state:'visible'});
  await sidebarMonth.locator('[data-calendar-date="2026-01-05"]').click();
  await page.locator('[data-journal-day-columns] [data-time-usage="desktop-journal-a"]').click();
  const desktopVisit=page.locator('.record-view-q').last();
  await desktopVisit.waitFor({state:'visible'});
  const desktopClose=desktopVisit.locator('[data-v2-q-close]');
  const desktopDue=desktopVisit.locator('[data-record-view-payment-header]');
  const desktopVisitTools=desktopVisit.locator('[data-record-view-toolbar]');
  await desktopDue.waitFor({state:'visible'});
  const desktopVisitRows=await desktopVisit.evaluate(node=>['[data-v2-q-close]','[data-record-view-payment-header]','[data-record-view-toolbar]'].map(selector=>node.querySelector(selector).getBoundingClientRect().top));
  assert.ok(desktopVisitRows[0]<desktopVisitRows[1]&&desktopVisitRows[1]<desktopVisitRows[2],'Desktop visit: close, payment, then existing icons '+JSON.stringify(desktopVisitRows));
  await desktopClose.click();
  await desktopVisit.waitFor({state:'detached'});
  const listStartedAt=Date.now();
  await desktopJournal.getByRole('tab',{name:'Список',exact:true}).click();
  const desktopJournalList=page.locator('[data-journal-desktop-list-host]');
  await desktopJournalList.locator('table').waitFor({state:'visible'});
  console.log('Desktop Day → List, synthetic fixture: '+(Date.now()-listStartedAt)+' ms');
  assert.equal(await shell.getAttribute('data-v2-desktop-surface'),'list','Journal List is presented on H');
  assert.equal((await geometry()).background,'rgb(47, 51, 56)','List does not inherit Journal Z background');
  const oneRow=await desktopJournal.evaluate(node=>{
    const candidates=[node.querySelector('[data-journal-primary-navigation] .segment-control'),
      node.querySelector('[data-journal-list-query] input[type="search"]'),
      node.querySelector('[data-journal-list-filter]'),node.querySelector('[data-journal-list-sort]'),
      node.querySelector('[data-journal-create-menu]')];
    return candidates.map(control=>{const r=control?.getBoundingClientRect();return r&&[r.x,r.y,r.width];});
  });
  assert.ok(oneRow.every((box,index)=>box&&Math.abs(box[1]-oneRow[0][1])<=6&&(!index||box[0]>oneRow[index-1][0])),'List switch, search, filter, sort and actions share one H row '+JSON.stringify(oneRow));
  assert.ok(oneRow[1][2]<=310,'Search does not stretch across H');
  assert.equal(await desktopClock.count(),0,'There is no working-time control in List');
  assert.equal(await desktopCounter.count(),0,'List also has no overall count in H');
  assert.equal(await desktopJournal.locator('[data-journal-list-query].people-desktop-tools').count(),1,'Search and tool styles are shared with Desktop Clients');
  assert.equal(await desktopJournal.locator('[data-journal-list-filter]').evaluate(node=>getComputedStyle(node).color),'rgb(224, 214, 214)','The filter uses the Clients pearl color');
  assert.equal(await desktopJournalList.locator('table').count(),1,'One full-width table, not a column per workplace');
  const listPager=desktopJournalList.locator('thead [data-journal-list-pager]');
  const listNext=listPager.locator('[data-journal-workplace-step="1"]');
  const listPrev=listPager.locator('[data-journal-workplace-step="-1"]');
  const listA='Тестовое пространство A',listB='Тестовое пространство B';
  assert.equal(await listPager.locator('output strong').textContent(),listA);
  assert.match(await listPager.locator('output').innerText(),/1\/2/);
  assert.equal(await listPager.locator('output svg').count(),1,'Workspace house icon lives in the table header');
  assert.equal(await desktopJournalList.locator('thead tr:last-child th[data-table-column]').count(),5,'Selection plus four paired content columns');
  assert.equal(await desktopJournalList.locator('tbody tr').count(),1,'Ordinary list only shows the current checked workplace');
  const verifyListColumns=async combined=>{
    const layout=await desktopJournalList.locator('table').evaluate(table=>{
      const scroller=table.closest('.ui-data-table');
      const heading=Array.from(table.querySelectorAll('thead th:not([data-table-column="workplace"]) .journal-list-heading')).map(node=>Array.from(node.children,child=>child.textContent));
      const date=table.querySelector('tbody .journal-list-stack--date .journal-list-stack__detail');
      const service=table.querySelector('tbody .journal-list-stack--services');
      const [serviceLabel,amount]=service.children;
      return {heading,headerCase:getComputedStyle(table.querySelector('thead .journal-list-heading')).textTransform,inView:scroller.scrollWidth<=scroller.clientWidth+1,time:date.textContent,
        fullTime:date.scrollWidth<=date.clientWidth+1,
        amountBelow:amount.getBoundingClientRect().top>serviceLabel.getBoundingClientRect().top,
        amountLeft:getComputedStyle(amount).textAlign==='left',amountWeight:Number(getComputedStyle(amount).fontWeight)};
    });
    assert.deepEqual(layout.heading,[['Дата','Время'],['Клиент / событие','Телефон'],['Услуги','Сумма'],['Кто записал','Дата и время']]);
    assert.equal(layout.headerCase,'uppercase','Paired labels keep the standard table heading casing');
    assert.match(layout.time,/^\d\d:\d\d – \d\d:\d\d$/);
    assert.ok(layout.inView&&layout.fullTime&&layout.amountBelow&&layout.amountLeft&&layout.amountWeight>=700,
      (combined?'Combined':'Single')+' list retains readable time and aligned amounts '+JSON.stringify(layout));
  };
  await verifyListColumns(false);
  assert.equal(await desktopJournalList.locator('[data-journal-list-record="desktop-journal-old"]').count(),0,'The default list starts 30 days ago');
  await desktopJournal.locator('[data-journal-list-filter]').click();
  const desktopPeriodFields=page.locator('[data-journal-list-filter-fields]');
  await desktopPeriodFields.locator('.ui-select:has(input[name="period"]) [data-ui-select-trigger]').click();
  assert.equal(await page.locator('[data-ui-select-option]:visible').last().getAttribute('data-value'),'all','All time is the last period option');
  await page.locator('[data-ui-select-option][data-value="all"]').click();
  assert.equal(await desktopJournalList.locator('[data-journal-list-record="desktop-journal-old"]').count(),1,'All time includes history beyond the default window');
  await page.locator('[data-journal-list-filter-reset]').click();
  assert.equal(await desktopJournalList.locator('[data-journal-list-record="desktop-journal-old"]').count(),0);
  await desktopPeriodFields.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await desktopPeriodFields.waitFor({state:'detached'});
  const desktopScopeSearch=desktopJournal.locator('[data-journal-list-search]');
  await desktopScopeSearch.fill('Событие для Desktop');
  assert.match(await desktopJournalList.locator('tbody').innerText(),/Ничего не найдено/);
  assert.equal(await listPager.locator('output strong').textContent(),listA,'Keep even an empty workplace header while searching');
  await desktopScopeSearch.fill('');
  assert.equal(await inlineNote.count(),0,'Day notes do not leave a strip over the list');
  assertStableJournal(await desktopAnchors(),'Opening List does not move the title or tools');
  assert.equal(await desktopJournalList.locator('thead tr').count(),2,'Workspace name and column labels are separate rows of the fixed header');
  const desktopRecordRow=desktopJournalList.locator('tbody tr').filter({hasText:desktopClientName});
  assert.equal(await desktopRecordRow.locator('td[data-table-column="name"] button').getAttribute('title'),
    [desktopClientCode,desktopClientName,desktopClientSurname].join(' '),'List uses the same canonical code and name as Day');
  const recordFlag=desktopRecordRow.locator('[data-journal-list-check]');
  const recordFlagLayout=await recordFlag.evaluate(input=>{
    const mark=input.nextElementSibling;
    const label=input.parentElement;
    const cell=input.closest('td');
    const m=mark.getBoundingClientRect(),r=label.getBoundingClientRect(),c=cell.getBoundingClientRect();
    return {fits:m.left>=r.left-1&&m.right<=r.right+1&&r.left>=c.left&&r.right<=c.right,overflow:getComputedStyle(cell).textOverflow};
  });
  assert.ok(recordFlagLayout.fits&&recordFlagLayout.overflow==='clip',JSON.stringify(recordFlagLayout));
  await recordFlag.check();
  assert.equal(await desktopJournalList.locator('[data-journal-list-check-all]').isChecked(),true);
  assert.equal(await desktopVisit.count(),0,'Selecting a record does not open its preview');
  await desktopRecordRow.locator('td[data-table-column="date"]').click();
  await desktopVisit.waitFor({state:'visible'});
  await desktopClose.click();
  await desktopVisit.waitFor({state:'detached'});
  const blocks=await desktopRecordRow.locator('td:not([data-table-column="select"])').evaluateAll(cells=>cells.map(cell=>{
    const stack=cell.querySelector('.journal-list-stack');
    const parts=[...stack.children];
    return {key:cell.dataset.tableColumn,parts:parts.map(p=>p.textContent),stacked:parts.length===2&&parts[0].getBoundingClientRect().top<parts[1].getBoundingClientRect().top};
  }));
  assert.deepEqual(blocks.map(block=>block.key),['date','name','services','origin']);
  assert.ok(blocks.every(block=>block.stacked),JSON.stringify(blocks));
  assert.equal(blocks[1].parts[1],'+79999999999');
  assert.equal(blocks[3].parts[0],'Автор тестовой записи');
  assert.match(blocks[3].parts[1],/^02\.01\.(?:20)?26 – 21:43$/,'Creation moment is separate from the visit and uses workplace time');
  await listNext.click();
  assert.equal(await listPager.locator('output strong').textContent(),listB);
  const desktopConfirmed=desktopJournalList.locator('[data-journal-list-record="desktop-journal-list-3"]');
  assert.equal(await desktopConfirmed.locator(confirmationSelector).count(),1,'Desktop List shows the green marker for a future confirmed record');
  assert.equal(await desktopJournalList.locator('[data-journal-list-record="desktop-journal-list-1"]').locator(confirmationSelector).count(),0);
  assert.equal(await desktopJournalList.locator('tbody tr').filter({hasText:desktopClientName}).count(),0);
  const originFor=id=>desktopJournalList.locator('tbody tr').filter({has:page.locator('[data-journal-list-record="'+id+'"]')}).locator('td[data-table-column="origin"] .journal-list-stack>span').first();
  assert.equal(await originFor('desktop-journal-list-0').innerText(),'Администратор');
  assert.equal(await originFor('desktop-journal-list-1').innerText(),'Не указан');
  const appListBox=desktopJournalList.locator('table').evaluate(table=>{
    const scroller=table.closest('.ui-data-table');
    const head=table.querySelector('thead');
    const before=head.getBoundingClientRect().top;
    const canScroll=scroller.scrollHeight>scroller.clientHeight;
    scroller.scrollTop=180;
    const after=head.getBoundingClientRect().top;
    scroller.scrollTop=0;
    return {canScroll,delta:Math.abs(before-after),position:getComputedStyle(head).position};
  });
  const listViewport=await appListBox;
  assert.ok(listViewport.canScroll&&listViewport.delta<=1&&listViewport.position==='sticky','Desktop list scrolls rows under a fixed shared header '+JSON.stringify(listViewport));

  const desktopEventRow=desktopJournalList.locator('tbody tr').filter({hasText:'Событие для Desktop'});
  assert.equal((await desktopEventRow.locator('td[data-table-column="origin"]').innerText()).trim(),'','Events do not show recording provenance');
  await desktopEventRow.locator('td[data-table-column="date"]').click();
  const desktopEventQ=page.locator('[data-v2-q="true"]').filter({has:page.locator('[data-event-view-host]')});
  await desktopEventQ.waitFor({state:'visible'});
  assert.match(await desktopEventQ.innerText(),/Проверяем боковое превью/);
  await desktopEventQ.locator('[data-v2-q-close]').click();
  await desktopEventQ.waitFor({state:'detached'});
  const desktopScopeSort=desktopJournal.locator('[data-journal-list-sort]');
  const chooseListSort=async value=>{
    await desktopScopeSort.click();
    await page.locator('[data-journal-list-sort-choice="'+value+'"]').click();
  };
  await chooseListSort('time');
  const listModeSwitch=page.locator('[data-journal-list-combined]');
  await desktopScopeSort.click();
  assert.equal(await listModeSwitch.getAttribute('aria-checked'),'false');
  await listModeSwitch.click();
  await listModeSwitch.waitFor({state:'detached'});
  await desktopScopeSort.click();
  assert.equal(await listModeSwitch.getAttribute('aria-checked'),'true');
  assert.equal(await page.locator('[data-journal-list-sort-choice="time"]').getAttribute('aria-pressed'),'true','Changing mode preserves the sort');
  await listModeSwitch.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await listModeSwitch.waitFor({state:'detached'});
  assert.equal(await listPager.count(),0,'Aggregate mode has no individual workplace pager');
  assert.equal(await desktopJournalList.locator('thead th[data-table-column="workplace"]').textContent(),'Пространство');
  await verifyListColumns(true);
  await page.setViewportSize({width:1024,height:900});
  await verifyListColumns(true);
  await page.setViewportSize({width:1280,height:900});
  const allFirstPlaces=await desktopJournalList.locator('tbody td[data-table-column="workplace"]').allTextContents();
  assert.deepEqual(allFirstPlaces.slice(0,2),[listA,listB],'Chronological stream combines both workspaces in order');
  assert.equal(await desktopJournalList.locator('[data-journal-list-check="desktop-journal-a"]').isChecked(),true,'A selection carries over into the combined list');
  assert.equal(await desktopJournalList.locator('[data-journal-list-check-all]').evaluate(input=>input.indeterminate),true,'Header selection indicates that only some records are marked');
  assert.equal(await desktopJournalList.locator('tbody tr').filter({hasText:'Событие для Desktop'}).locator('[data-journal-list-check]').count(),0,'Non-record rows are not selectable for record export');
  await desktopJournal.locator('[data-journal-direct-excel]').click();
  const selectedExport=page.locator('[data-journal-excel-export-selected]');
  assert.match(await selectedExport.innerText(),/Выбранные|выбранные/);
  await selectedExport.click();
  const pickedExport=page.locator('[data-journal-selected-export]');
  const pickedLink=pickedExport.locator('[data-journal-download="csv"]');
  assert.match(await pickedExport.locator('..').innerText(),/Выбрано записей: 1/);
  const pickedCsv=await pickedLink.evaluate(async a=>(await fetch(a.href)).text());
  assert.match(pickedCsv,/05[./-]01[./-]2026|2026-01-05/);
  assert.ok(pickedCsv.includes(listA)&&!pickedCsv.includes(listB),'CSV exports only selected records');
  const [pickedDownload]=await Promise.all([
    page.waitForEvent('download',{timeout:12000}),pickedLink.click(),
  ]);
  assert.match(pickedDownload.suggestedFilename(),/\.csv$/i);
  await pickedExport.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await pickedExport.waitFor({state:'detached'});
  await desktopJournal.locator('[data-journal-desktop-workplaces]').click();
  assert.equal(await visibilityB.isChecked(),true,'List uses the same House flags as Day');
  await visibilityB.click();
  await visibilityPopup.waitFor({state:'detached'});
  assert.deepEqual(await desktopJournalList.locator('tbody td[data-table-column="workplace"]').allTextContents(),[listA],'Chronological stream excludes unchecked workplaces');
  await desktopJournal.locator('[data-journal-desktop-workplaces]').click();
  await visibilityB.click();
  await visibilityPopup.waitFor({state:'detached'});
  await desktopScopeSort.click();
  assert.equal(await listModeSwitch.getAttribute('aria-checked'),'true');
  await listModeSwitch.click();
  await listModeSwitch.waitFor({state:'detached'});
  await desktopScopeSort.click();
  assert.equal(await listModeSwitch.getAttribute('aria-checked'),'false');
  assert.equal(await page.locator('[data-journal-list-sort-choice="time"]').getAttribute('aria-pressed'),'true','Returning to one workspace also preserves the sort');
  await listModeSwitch.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await listModeSwitch.waitFor({state:'detached'});
  assert.equal(await listPager.locator('output strong').textContent(),listB,'Returning to local sort restores current workspace');
  assert.equal(await desktopJournalList.locator('thead th[data-table-column="workplace"]').count(),0);
  await listPrev.click();
  assert.equal(await listPager.locator('output strong').textContent(),listA);
  await todayButton.click();
  assert.equal(await desktopJournal.getByRole('tab',{name:'День',exact:true}).getAttribute('aria-selected'),'true','Today is a shortcut, not a held tab state');
  assert.equal(await shell.getAttribute('data-v2-desktop-surface'),'journal','Day returns to its standard working field');
  assertStableJournal(await desktopAnchors(),'Today retains the same header and body positions');
  assert.equal(await sidebarToday.getAttribute('aria-pressed'),'true');
  await checkSidebarToday();

  await onlyA.click();
  const offDayColumnClock=page.locator('[data-journal-column-clock="smoke-day-b"]');
  await offDayColumnClock.waitFor({state:'visible'});
  assert.equal(await page.locator('.journal-work-column__off').innerText(),'Выходной');
  await shell.locator('[data-v2-root-item="loyalty"]').click();
  await desktopJournal.waitFor({state:'hidden'});
  await shell.locator('[data-v2-root-item="journal"]').click();
  await offDayColumnClock.waitFor({state:'visible'});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await offDayColumnClock.waitFor({state:'visible'});
  assert.equal(await page.locator('.journal-work-column__off').innerText(),'Выходной','A checked off-day column survives leaving and reloading');
  await desktopHouse.click();
  assert.equal(await visibilityB.isChecked(),true,'The restored column is still checked in the Desktop House');
  await visibilityB.click();
  await visibilityPopup.waitFor({state:'detached'});
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await journalDayHeadings.first().waitFor({state:'visible'});
  assert.deepEqual(await journalDayHeadings.locator('strong').allTextContents(),['Тестовое пространство A'],'An explicitly hidden workplace stays hidden after reload');
  await financeRoot.click();
  await shell.locator('[data-v2-secondary-item]').first().waitFor({state:'visible'});
  assert.equal(await financeRoot.getAttribute('aria-expanded'),'true');
  const financeChevronOpen=await navChevron(financeRoot);
  assert.notEqual(financeChevronOpen[1],financeChevronClosed[1],'Chevron points differently after expansion');
  await journalRoot.click();
  assert.equal(await financeRoot.getAttribute('aria-expanded'),'false');
  assert.deepEqual(await navChevron(financeRoot),financeChevronClosed);
  console.log('PASS: Desktop Journal uses compact retry, pearl actions, the shared bounded H list and persistent column visibility');

  await shell.locator('[data-v2-root-item="people"]').click();
  const desktopEdit=page.locator('[data-people-row-edit="desktop-journal-person"]');
  await desktopEdit.waitFor({state:'visible'});
  const verifyContactCriteria=async mobile=>{
    const search=page.locator('[data-people-search]');
    await search.waitFor({state:'visible'});
    await search.fill('Клиент '+desktopClientCode);
    const rows=page.locator('[data-people-list-host] [data-people-select]');
    assert.equal(await rows.count(),1);
    assert.equal(await rows.first().getAttribute('data-people-select'),'desktop-journal-person');
    await search.fill('');
    await page.locator('[data-people-desktop-filter]').click();
    const fields=page.locator('[data-people-filter-fields]');
    const range=fields.locator('[name="peopleMetric-visitCountMin"]');
    await range.fill('9999');await range.dispatchEvent('change');
    if(mobile)await page.locator('[data-people-filter-action]').click();
    await page.waitForFunction(()=>document.querySelectorAll('[data-people-list-host] [data-people-select]').length===0);
    if(mobile)await page.locator('[data-people-desktop-filter]').click();
    await page.locator('[data-people-filter-action]').click();
    await page.locator('[data-people-select="desktop-journal-person"]').waitFor({state:'attached'});
    if(await fields.count())await fields.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await fields.waitFor({state:'detached'});
    console.log('PASS Contacts exact code/name search, visit range, combined state and reset '+(mobile?'mobile':'desktop'));
  };
  await verifyContactCriteria(false);
  await desktopEdit.click();
  const clientEditQ=page.locator('.people-edit-q');
  const clientEditForm=clientEditQ.locator('[data-person-edit-form]');
  const clientSave=clientEditQ.locator('[data-v2-q-header] [data-person-q-save]');
  const clientName=clientEditForm.locator('[name="name"]');
  async function checkClientEditHeader(mobile) {
    await clientSave.waitFor({state:'visible'});
    // Compare the rendered header, rather than only checking DOM ancestry.
    const dims=await clientEditQ.evaluate((q,mobile)=>{
      const rect=selector=>q.querySelector(selector)?.getBoundingClientRect().toJSON();
      return {title:rect('[data-v2-q-header] .v2-q-title'),
        dismiss:rect(mobile?'[data-v2-z-dismiss]':'[data-v2-q-close]'),
        action:rect('[data-person-q-save]'),row:rect('[data-v2-q-header] .desktop-q-toolbar'),
        body:rect('[data-v2-q-body]')};
    },mobile);
    const {title,dismiss,action,row,body}=dims;
    assert.ok(Math.abs((title.top+title.bottom)-(dismiss.top+dismiss.bottom))<12 &&
      action.top>=Math.max(title.bottom,dismiss.bottom) && action.bottom<=body.top+2 &&
      Math.abs(action.right-row.right)<2,
      'Client title and dismiss share row one; Save is right-aligned on row two: '+JSON.stringify(dims));
  }
  await clientName.waitFor({state:'visible'});
  assert.equal(await clientEditForm.locator('[data-person-q-save]').count(),0,'No duplicate Save at the bottom of the client form');
  assert.equal(await clientSave.isVisible(),false,'Client Save is hidden until editing');
  await clientName.fill('Изменение только для проверки');
  await checkClientEditHeader(false);
  await clientName.fill(desktopClientName);
  await clientSave.waitFor({state:'hidden'});
  await clientEditQ.locator('[data-v2-q-close]').click();
  await clientEditQ.waitFor({state:'detached'});
  await page.locator('tr').filter({has:desktopEdit}).locator('[data-table-column="name"]').click();
  const clientCard=page.locator('.people-overview-layer [data-person-card]');
  await clientCard.waitFor({state:'visible'});
  await page.setViewportSize({width:1024,height:768});
  await clientCard.click();
  await clientName.waitFor({state:'visible'});
  await clientName.fill('Проверка с открытой клавиатурой');
  await page.evaluate(()=>{document.documentElement.style.setProperty('--ui-keyboard-inset','300px');document.documentElement.classList.add('keyboard-open');});
  await checkClientEditHeader(false);
  await page.evaluate(()=>{document.documentElement.style.removeProperty('--ui-keyboard-inset');document.documentElement.classList.remove('keyboard-open');});
  await clientName.fill(desktopClientName);
  await clientSave.waitFor({state:'hidden'});
  await clientEditQ.locator('[data-v2-q-close]').click();
  await clientEditQ.waitFor({state:'detached'});
  await page.setViewportSize({width:390,height:844});
  await clientCard.click();
  await clientName.waitFor({state:'visible'});
  assert.equal(await clientEditQ.getAttribute('data-q-title-with-back'),'');
  assert.equal(await clientEditForm.locator('[data-person-q-save]').count(),0);
  await clientName.fill('Изменение на телефоне');
  await checkClientEditHeader(true);
  assert.equal(await clientSave.evaluate(node=>!node.classList.contains('ui-button--secondary')),true);
  await clientName.fill(desktopClientName);
  await clientSave.waitFor({state:'hidden'});
  console.log('PASS: Clients data editor keeps the title with Back or close and Save at the right of row two on Mobile and Desktop, including with keyboard');

  await clientEditQ.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await clientEditQ.waitFor({state:'detached'});
  await clientCard.evaluate(node=>node.closest('.people-overview-layer[data-v2-z-layer]').v2Close());
  await clientCard.waitFor({state:'detached'});
  await verifyContactCriteria(true);
  const profilePhoto=page.locator('[data-workspace-profile-photo]');
  const profileSurface=page.locator('[data-v2-workspace-surface]');
  async function checkProfileExit(trigger) {
    assert.equal(await trigger.getAttribute('aria-label'),'Аккаунт');
    assert.equal(await trigger.locator('svg').count(),1);
    await trigger.click();
    const menu=page.locator('.v2-layer-portal.is-anchored [data-profile-exit-menu]');
    await menu.waitFor({state:'visible'});
    assert.equal(await menu.locator('[data-profile-exit-password]').textContent(),'Заменить пароль');
    assert.equal(await menu.locator('[data-profile-exit-confirm]').textContent(),'Выход');
    assert.equal(await menu.locator('button>svg').count(),2,'Both account actions have their glyph');
    const exitRed=await menu.locator('[data-profile-exit-confirm]').evaluate(node=>{
      const style=getComputedStyle(node);
      const probe=document.createElement('span');
      probe.style.color='var(--ui-delete-foreground)';
      node.append(probe);
      const red=getComputedStyle(probe).color;
      probe.remove();
      return style.color===red;
    });
    assert.ok(exitRed,'The exit action uses the destructive text color');
    const confirmation=page.getByRole('dialog',{name:'Вы уверены, что хотите выйти?',exact:true});
    assert.equal(await confirmation.count(),0,'The icon opens only the action menu');
    await menu.locator('[data-profile-exit-confirm]').click();
    await confirmation.waitFor({state:'visible'});
    await confirmation.locator('[data-cancel-profile-logout]').click();
    await confirmation.waitFor({state:'detached'});
    await trigger.click();
    await menu.locator('[data-profile-exit-password]').click();
    const password=page.getByRole('dialog',{name:'Заменить пароль',exact:true});
    await password.locator('[data-shared-password-form]').waitFor({state:'visible'});
    assert.equal(await password.evaluate(node=>node.closest('[data-v2-layer]')?.dataset.v2LayerKind),'bottom');
    await password.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await password.waitFor({state:'detached'});
  }
  async function checkProfileFormHeader(dialog,inputSelector,saveSelector,mobile,noDraftYet=true) {
    const input=dialog.locator(inputSelector);
    const save=dialog.locator(saveSelector);
    await input.waitFor({state:'visible'});
    assert.equal(await save.isVisible(),!noDraftYet);
    const original=await input.inputValue();
    await input.fill(original+' Проверка');
    await save.waitFor({state:'visible'});
    assert.equal(await save.evaluate(node=>Boolean(node.form&&node.closest('[data-v2-q-header]'))),true,
      'Save stays associated with the form in the header');
    const g=await dialog.evaluate((q,{saveSelector,mobile})=>{
      const rect=selector=>q.querySelector(selector)?.getBoundingClientRect().toJSON();
      return {title:rect('.v2-q-title'),dismiss:rect(mobile?'[data-v2-z-dismiss]':'[data-v2-q-close]'),
        action:rect(saveSelector),body:rect('[data-v2-q-body]'),tools:rect('.desktop-q-toolbar')};
    },{saveSelector,mobile});
    assert.ok(Math.abs(g.title.top+g.title.bottom-g.dismiss.top-g.dismiss.bottom)<12 &&
      g.action.top>=Math.max(g.title.bottom,g.dismiss.bottom) && g.action.bottom<=g.body.top+2 &&
      Math.abs(g.action.right-g.tools.right)<2,'Title and Back share row one; Save is right on row two: '+JSON.stringify(g));
    await input.fill(original);
    await save.waitFor({state:'hidden'});
  }
  // These scenarios test navigation in the signed-in workspace, not a document
  // reload. Use the same hash router as the rest of the smoke and wait for Journal.
  async function returnToJournal(viewport) {
    await page.setViewportSize(viewport);
    await page.evaluate(()=>{location.hash='journal';});
    await page.locator('[data-journal-view]').first().waitFor({state:'visible'});
  }
  for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
    await returnToJournal(viewport);
    assert.equal(await page.locator('[data-v2-root-item="profile"],[data-v2-secondary-item="profile"]').count(),0,'Profile is absent from menu cards');
    await profilePhoto.click();
    const profileCard=profileSurface.locator('[data-profile-card]');
    const workplaceCard=profileSurface.locator('.v2-profile-workplaces [data-workplace]').first();
    await profileCard.waitFor({state:'visible'});
    await workplaceCard.waitFor({state:'visible'});
    const profileToolbar=viewport.width<768?'[data-profile-mobile-toolbar]':'[data-profile-desktop-add]';
    const profileTools=page.locator('[data-v2-z-header]').filter({has:page.locator(profileToolbar)});
    assert.ok(await profileCard.evaluate(node=>Boolean(node.compareDocumentPosition(node.closest('[data-v2-workspace-surface]').querySelector('[data-workplace]'))&Node.DOCUMENT_POSITION_FOLLOWING)),
      'Profile card comes before workplaces, in the same view');
    if (viewport.width<768) {
      const first=profileTools.locator('[data-profile-mobile-toolbar]');
      const second=profileTools.locator('[data-profile-mobile-account-tools]');
      for(const selector of ['[data-profile-tool="controls"]','[data-profile-tool="account"]'])
        await first.locator(selector).waitFor({state:'visible'});
      for(const selector of ['[data-profile-tool="appearance"]','[data-profile-workplace-add]'])
        await second.locator(selector).waitFor({state:'visible'});
      const rows=await profileTools.evaluate(header=>{
        const upper=header.querySelector('[data-profile-mobile-toolbar]');
        const bottom=header.querySelector('[data-profile-mobile-account-tools]');
        const top=upper.getBoundingClientRect(),lower=bottom.getBoundingClientRect();
        return {lowerRow:lower.top>=top.bottom, aligned:getComputedStyle(bottom).justifyContent==='flex-end',
          bare:[...upper.querySelectorAll('button')].every(button=>{
            const style=getComputedStyle(button);
            return style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.borderTopColor==='rgba(0, 0, 0, 0)';
          })};
      });
      assert.deepEqual(rows,{lowerRow:true,aligned:true,bare:true},'Profile has two right-aligned rows and bare navigation glyphs');
      assert.equal(await page.locator('[data-v2-workspace-primary]').count(),0,'Add is only in the Profile Z header');
      assert.equal(await profileSurface.locator('[data-profile-settings]').count(),0,'No triangle source on mobile');
      await first.locator('[data-profile-tool="controls"]').click();
      const documents=page.getByRole('dialog',{name:'Документы / Уведомления',exact:true});
      await documents.waitFor({state:'visible'});
      const heading=await documents.evaluate(q=>{
        const back=q.querySelector('[data-v2-z-dismiss]').getBoundingClientRect();
        const title=q.querySelector('.v2-q-title').getBoundingClientRect();
        const body=q.querySelector('[data-v2-q-body]').getBoundingClientRect();
        return {sameRow:Math.abs(back.top+back.bottom-title.top-title.bottom)<12, noExtraRow:body.top-Math.max(back.bottom,title.bottom)<34};
      });
      assert.deepEqual(heading,{sameRow:true,noExtraRow:true},'Documents and Notices title is in the Back row');
      await documents.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
      await documents.waitFor({state:'detached'});
      assert.equal(await second.locator('[data-profile-tool="password"]').count(),0,'No duplicate password icon');
      await checkProfileExit(first.locator('[data-profile-tool="account"]'));
      const liveLink=second.locator('[data-profile-tool="live-tools"]');
      await liveLink.click();
      const liveDialog=page.getByRole('dialog',{name:'LIVE',exact:true});
      await liveDialog.locator('[data-commercial-protected-close]').waitFor({state:'visible'});
      assert.equal(await liveDialog.evaluate(node=>node.closest('[data-v2-layer]')?.dataset.v2LayerKind),'bottom','Individual access is a short X');
      await liveDialog.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
      await liveDialog.waitFor({state:'detached'});
      profileCommercialMode='self';
      await liveLink.click();
      await liveDialog.locator('[data-commercial-confirm]').waitFor({state:'visible'});
      assert.equal(await liveDialog.evaluate(node=>node.closest('[data-v2-layer]')?.dataset.v2LayerKind),'standard','Plan selection remains a Q');
      await liveDialog.locator('[data-v2-z-dismiss]').click();
      await liveDialog.waitFor({state:'detached'});
      profileCommercialMode='admin';
      console.log('PASS: Managed LIVE status opens a compact X; tariff selection still opens a Q');
    } else {
      await profileTools.locator('[data-profile-desktop-add]').waitFor({state:'visible'});
      await checkProfileExit(page.locator('[data-desktop-account-menu]'));
    }
    assert.equal(await page.locator('[data-desktop-workplaces], [data-profile-workplaces-jump]').count(),0,'No redundant Home in the profile');
    await profileCard.click();
    const profileEditor=page.locator('[data-profile-data-form]');
    await profileEditor.waitFor({state:'visible'});
    assert.equal(await page.locator('[data-profile-change-password]').count(),0);
    await checkProfileFormHeader(page.getByRole('dialog',{name:'Данные профиля',exact:true}),'[name="profileName"]','[data-save-profile]',viewport.width<768);
    const phone = profileEditor.locator('[data-phone-national]').first();
    const canonicalPhone = profileEditor.locator('[data-phone-value]').first();
    const dirtySave = page.getByRole('dialog',{name:'Данные профиля',exact:true}).locator('[data-save-profile]');
    const initialPhone = await phone.inputValue();
    const initialCanonicalPhone = await canonicalPhone.inputValue();
    const nextPhone = initialCanonicalPhone === '+79000000001' ? '9000000002' : '9000000001';
    await phone.fill(nextPhone);
    await dirtySave.waitFor({state:'visible'});
    assert.notEqual(await canonicalPhone.inputValue(),initialCanonicalPhone,'Phone edit changes canonical value immediately');
    await phone.fill(initialPhone);
    await dirtySave.waitFor({state:'hidden'});
    assert.equal(await canonicalPhone.inputValue(),initialCanonicalPhone,'Reverting phone clears dirty state without blur');

    await profileEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await profileEditor.waitFor({state:'detached'});
    await workplaceCard.click();
    const workplaceEditor=page.getByRole('dialog',{name:'Рабочее пространство',exact:true});
    await checkProfileFormHeader(workplaceEditor,'[name="workplaceName"]','[data-workplace-primary]',viewport.width<768);
    await workplaceEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await workplaceEditor.waitFor({state:'detached'});
    await profileTools.locator(viewport.width<768?'[data-profile-tool="appearance"]':'[data-profile-desktop-action="appearance"]').click();
    const cardAppearance=page.getByRole('dialog',{name:'Вид',exact:true});
    await cardAppearance.locator('[data-card-tab="photo"]').click();
    const addPhoto=cardAppearance.locator('[data-v2-q-header] [data-card-photo-input]');
    await addPhoto.waitFor({state:'visible'});
    assert.equal(await addPhoto.getAttribute('aria-label'),'Добавить фото');
    assert.equal(await cardAppearance.locator('[data-card-workspace] [data-card-photo-input]').count(),0);
    const addBox=await addPhoto.evaluate(input=>{
      const label=input.parentElement,header=input.closest('[data-v2-q-header]');
      return {x:label.getBoundingClientRect().width,available:header.getBoundingClientRect().width};
    });
    assert.ok(addBox.x<addBox.available/2,'Add Photo is not a full-width button');
    await addPhoto.setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=','base64')});
    const remove=cardAppearance.locator('[data-card-photo-remove]');
    await remove.waitFor({state:'visible'});
    const replace=cardAppearance.locator('[data-card-workspace] [data-card-photo-input]');
    assert.equal(await replace.getAttribute('aria-label'),'Заменить фото');
    const order=await remove.evaluate(node=>{
      const r=node.getBoundingClientRect();
      const p=node.parentElement.querySelector('[data-card-photo-input]').parentElement.getBoundingClientRect();
      return r.right<=p.left&&Math.abs(r.top-p.top)<2;
    });
    assert.ok(order,'Delete photo is left and Replace photo right in the body');
    assert.equal(await addPhoto.count(),0,'No duplicate header action after adding a photo');
    await cardAppearance.locator('[data-card-tab="background"]').click();
    assert.equal(await cardAppearance.locator('[data-card-gradient-color] [data-color-open] .ui-select__chevron:visible').count(),3);
    await checkCardTextColor(cardAppearance);
    await cardAppearance.locator('[data-card-tab="photo"]').click();
    await remove.click();
    await addPhoto.waitFor({state:'visible'});
    await cardAppearance.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await cardAppearance.waitFor({state:'detached'});
  }
  console.log('PASS: Profile and Workplace editors share the same title and conditional Save rows on both widths');
  console.log('PASS: Profile exit icon uses one anchored account menu on Mobile and Desktop and opens the existing password and confirmation X flows');
  console.log('PASS: Shared appearance editor puts compact Add Photo in Q, Delete left and Replace right, with background chevrons on both widths');
  console.log('PASS: Avatar opens the combined profile and workplaces, with mobile controls in two rows');
  quickSaleUiFixture=true;
  async function checkServiceEditor(dialog,fieldSelector,primarySelector,mobile) {
    const field=dialog.locator(fieldSelector);
    const save=dialog.locator(primarySelector);
    await field.waitFor({state:'visible'});
    assert.equal(await save.isVisible(),false,'Service Save starts hidden');
    const original=await field.inputValue();
    await field.fill(original+' Проверка');
    await save.waitFor({state:'visible'});
    const geometry=await dialog.evaluate((q,{primarySelector,mobile})=>{
      const rect=selector=>q.querySelector(selector)?.getBoundingClientRect().toJSON();
      const action=q.querySelector(primarySelector);
      return {title:rect('.v2-q-title'),dismiss:rect(mobile?'[data-v2-z-dismiss]':'[data-v2-q-close]'),
        action:rect(primarySelector),tools:rect('.desktop-q-toolbar'),body:rect('[data-v2-q-body]'),
        primary: !action.classList.contains('ui-button--secondary') && !action.classList.contains('ui-button--outline')};
    },{primarySelector,mobile});
    const {title,dismiss,action,tools,body,primary}=geometry;
    assert.ok(primary&&Math.abs(title.top+title.bottom-dismiss.top-dismiss.bottom)<12 &&
      action.top>=Math.max(title.bottom,dismiss.bottom)&&action.bottom<=body.top+2&&Math.abs(action.right-tools.right)<2,
      'Service title with Back or close, primary Save on the next row: '+JSON.stringify(geometry));
    await field.fill(original);
    await save.waitFor({state:'hidden'});
    await dialog.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await dialog.waitFor({state:'detached'});
  }
  for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
    await returnToJournal(viewport);
    await page.evaluate(()=>{location.hash='service';});
    await page.locator('[data-service-catalog]').waitFor({state:'visible'});
    const servicesTab=page.locator('[data-view-navigation]').getByRole('tab',{name:'Услуги',exact:true});
    if (await servicesTab.getAttribute('aria-selected')!=='true') await servicesTab.click();
    const procedureRow=page.locator('[data-service-position="smoke-movement-procedure"]');
    const count = page.locator('[data-service-catalog] [data-service-count]');
    const position = await count.evaluate(node => {
      const row = node.parentElement;
      const list = row.nextElementSibling;
      const style = getComputedStyle(node);
      return {
        aligned: Math.abs(node.getBoundingClientRect().left-list.getBoundingClientRect().left)<2,
        before: row.getBoundingClientRect().bottom<=list.getBoundingClientRect().top+1,
        height: row.getBoundingClientRect().height,
        inList: list.matches('[data-service-desktop-group-list],[data-service-mobile-list]'),
        textAlign: style.textAlign,
      };
    });
    assert.ok(position.aligned&&position.before&&position.inList&&position.height===30&&['left','start'].includes(position.textAlign),JSON.stringify(position));
    assert.equal(await page.locator('[data-service-count]').count(),1,'One Service counter, not in the title');
    const before = await count.textContent();
    assert.match(before,/^[1-9]\d*$/);
    const select = procedureRow.locator('.service-table-check');
    await select.click();
    assert.equal(await count.textContent(),before+' / 1');
    if(viewport.width<768){
      const scroll=await count.evaluate(counter=>{
        const list=counter.parentElement.nextElementSibling;
        const first=list.querySelector('[data-service-position="smoke-movement-procedure"]');
        const spacer=document.createElement('div');spacer.style.height='1200px';list.append(spacer);
        const top=counter.getBoundingClientRect().top,row=first.getBoundingClientRect().top;
        list.scrollTop=180;
        const result={scroll:list.scrollTop,shift:counter.getBoundingClientRect().top-top,rowShift:row-first.getBoundingClientRect().top,text:counter.textContent};
        list.scrollTop=0;spacer.remove();
        return result;
      });
      assert.ok(scroll.scroll>=170&&Math.abs(scroll.shift)<=1&&scroll.rowShift>=170&&scroll.text===before+' / 1',JSON.stringify(scroll));
    }
    await select.click();
    assert.equal(await count.textContent(),before);
    await page.locator('[data-service-filter]').click();
    const filters=page.locator('[data-people-filter-fields]');
    const metric=async value=>{
      await filters.locator('[name="rangeMetric"]').locator('..').locator('[data-ui-select-trigger]').click();
      await page.locator('[data-ui-selector] [data-ui-select-option][data-value="'+value+'"]').click();
    };
    await metric('price');
    await filters.locator('[name="range_min"]').fill('999999999');
    assert.equal(await count.textContent(),'0');
    await metric('workplaces');
    assert.equal(await count.textContent(),'0','Changing metric must not discard the active price filter');
    await page.locator('[data-people-filter-action]').click();
    assert.equal(await count.textContent(),before);
    await filters.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await filters.waitFor({state:'detached'});
    console.log('PASS Service multiple numeric ranges and reset '+viewport.width);
    await procedureRow.click();
    await page.locator('[data-procedure-open-editor]').click();
    await checkServiceEditor(page.locator('.service-procedure-editor-layer'),'[name="procedureName"]','[data-procedure-editor-primary]',viewport.width<768);
    const procedureOverview=page.locator('[data-service-overview="procedure:smoke-movement-procedure"]');
    await procedureOverview.evaluate(node=>node.v2Close?.());
    await procedureOverview.waitFor({state:'detached'});
    await page.locator('[data-view-navigation]').getByRole('tab',{name:'Товары',exact:true}).click();
    await page.locator('[data-service-position="inventory:smoke-sale-shampoo"]').click();
    const productOpenEditor=page.locator('[data-product-open-editor]');
    await productOpenEditor.click();
    await checkServiceEditor(page.locator('.service-product-editor-layer'),'[name="serviceRetailAbout"]','[data-service-retail-price-apply]',viewport.width<768);
    const productOverview=page.locator('[data-service-overview^="product:"]').filter({has:productOpenEditor});
    await productOverview.evaluate(node=>node.v2Close());
    await productOverview.waitFor({state:'detached'});
  }
  quickSaleUiFixture=false;
  console.log('PASS: Service and retail item editors share title with Back and conditional H Save on both widths');



  smokeCriteria=[{id:'manufacturer',legacyField:'manufacturer',name:'Производитель',position:0,values:[{id:'maker-a',name:'Тест'}]},
    {id:'category',legacyField:'category',name:'Критерий',position:1,values:[{id:'dye',name:'Краситель'}]}];
  // Use only the company fixtures needed here, with clean saved ranks.
  smokeStock.items=smokeStock.items.filter(item=>['smoke-stock-a','smoke-stock-b'].includes(item.itemId));
  smokeStock.items.forEach((item,index)=>Object.assign(item,{manufacturer:'Тест',position:index+1,category:''}));
  Object.assign(smokeStock.items.find(item=>item.itemId==='smoke-stock-a'),{
    unit:'г',receiptUnit:'шт.',consumeUnit:'г',grossWeight:70,tareWeight:10,
    nominalQuantity:60,nominalUnit:'г',packageQuantity:60,balance:120,
  });
  smokeStock.items.push({itemId:'smoke-stock-mass',name:'Тестовая весовая позиция',manufacturer:'Тест',
    position:3,unit:'шт.',receiptUnit:'шт.',consumeUnit:'шт.',consumeQuantity:1,canConsume:true,balance:0,tareWeight:null});
  const stockPhonePage=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
  await installLocalUuid(stockPhonePage);
  await stockPhonePage.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await stockPhonePage.route('**/*',routeFixture);
  stockPhonePage.on('pageerror',e=>errors.push(e.message));
  await stockPhonePage.goto(target,{waitUntil:'domcontentloaded'});
  await stockPhonePage.locator('[data-journal-view]').first().waitFor({state:'visible',timeout:20000});
  await stockPhonePage.evaluate(()=>{location.hash='inventory';});
  const stockMaker=stockPhonePage.locator('[data-inventory-stock-group-list] [data-stock-brand="Тест"]');
  await stockMaker.waitFor({state:'visible',timeout:20000});
  await verifyBrandCount(stockPhonePage);
  const onboarding=stockPhonePage.locator('[data-modal][data-v2-layer-kind="top"]');
  // A fresh device may display the standard welcome/announcement over Stock.
  // Dismiss it, as a user would, without accepting or posting any changes.
  try { await onboarding.first().waitFor({state:'visible',timeout:1500}); } catch {}
  for(const layer of (await onboarding.all()).reverse()){
    console.log('Dismissing fresh-device overlay:',(await layer.innerText()).slice(0,100));
    await layer.evaluate(node=>typeof node.v2Close==='function'?node.v2Close():node.querySelector('[data-modal-close]')?.click());
  }
  await stockMaker.click({timeout:15000});
  const massZ2=stockPhonePage.locator('.inventory-manufacturer-z[data-v2-z-layer]');
  await massZ2.waitFor({state:'visible'});
  const selectedStock=massZ2.locator('[data-stock-table-save]');
  await selectedStock.waitFor({state:'hidden'});
  await massZ2.locator('[data-stock-item-check="smoke-stock-a"]').check();
  await massZ2.locator('[data-stock-item-check="smoke-stock-b"]').check();
  await selectedStock.waitFor({state:'visible'});
  assert.equal(await selectedStock.innerText(),'Применить');
  assert.equal(await selectedStock.evaluate(node=>Boolean(node.closest('[data-v2-z-header]'))),true,'Apply is in the top toolbar');
  const mobileStockGeometry=()=>massZ2.evaluate(layer=>{
    const rect=selector=>{const r=layer.querySelector(selector)?.getBoundingClientRect();return r&&{top:r.top,bottom:r.bottom,width:r.width};};
    return [rect('[data-stock-table-save]'),rect('[data-v2-z-dismiss]'),rect('[data-inventory-add-item]')];
  });
  const expectedStockGeometry=([a,back,squares])=>a?.width&&back?.width&&squares?.width&&
    Math.abs((a.top+a.bottom)-(back.top+back.bottom))<4&&Math.abs((a.top+a.bottom)-(squares.top+squares.bottom))<4;
  let mobileStockRects=await mobileStockGeometry();
  for(let i=0;i<20&&!expectedStockGeometry(mobileStockRects);i++){
    await stockPhonePage.waitForTimeout(100);mobileStockRects=await mobileStockGeometry();
  }
  assert.equal(await massZ2.locator('[data-stock-selected-delete],[data-inline-editor-bulk]').count(),0,'No floating footer actions');
  await selectedStock.click();
  const stockSelection=stockPhonePage.locator('[data-stock-selection-menu]');
  await stockSelection.waitFor({state:'visible'});
  assert.equal(await stockSelection.evaluate(node=>Boolean(node.closest('[data-modal]'))),false,'Selection does not open an XModal');
  assert.deepEqual(await stockSelection.getByRole('button').allTextContents(),['Изменить характеристику','Удалить']);
  const deleteTone=await stockSelection.getByRole('button',{name:'Удалить',exact:true}).evaluate(node=>{
    const ref=document.createElement('span');ref.style.color='var(--ui-delete-foreground)';node.append(ref);
    const color=getComputedStyle(node).color,standard=getComputedStyle(ref).color;ref.remove();
    return {color,standard,token:getComputedStyle(node).getPropertyValue('--ui-delete-foreground').trim()};
  });
  assert.ok(deleteTone.token&&deleteTone.color===deleteTone.standard,'Delete uses the shared destructive color');
  await stockSelection.getByRole('button',{name:'Изменить характеристику',exact:true}).click();
  await stockSelection.getByRole('button',{name:'Критерий',exact:true}).click();
  assert.equal(bulkStockWrites.length,0,'Opening the options performs no writes');
  await stockSelection.getByRole('button',{name:'Краситель',exact:true}).click();
  await stockSelection.waitFor({state:'detached'});
  assert.deepEqual(bulkStockWrites,[[{itemId:'smoke-stock-a',patch:{category:'Краситель'}},{itemId:'smoke-stock-b',patch:{category:'Краситель'}}]]);
  assert.ok(expectedStockGeometry(mobileStockRects),'Mobile Apply, Back and square actions stay in the same row: '+JSON.stringify(mobileStockRects));
  console.log('PASS: top Stock selection menu applies one criterion to both selected items using the existing Core batch');
  await massZ2.locator('[data-inventory-company-search]').fill('Тест');
  await massZ2.locator('[data-stock-item-check="smoke-stock-b"]').uncheck();
  await massZ2.locator('[data-stock-item-check="smoke-stock-a"]').uncheck();
  await massZ2.locator('[data-stock-item-check="smoke-stock-mass"]').check();
  await selectedStock.click();
  await stockSelection.getByRole('button',{name:'Изменить характеристику',exact:true}).click();
  await stockSelection.getByRole('button',{name:'Ед. расхода',exact:true}).click();
  await stockSelection.getByRole('button',{name:'г',exact:true}).click();
  await stockSelection.waitFor({state:'detached'});
  assert.deepEqual(stockUnitWrites,[{itemId:'smoke-stock-mass',patch:{consumeUnit:'г'}}],
    'Grams can be saved before gross weight and do not invent a mass');
  await massZ2.locator('[data-inventory-company-search]').fill('Тест');
  await massZ2.locator('[data-stock-item-check="smoke-stock-mass"]').check();
  await massZ2.locator('[data-stock-item-check="smoke-stock-a"]').check();
  assert.equal(await massZ2.locator('[data-stock-item-check]:checked').count(),2);
  await selectedStock.click();
  await stockSelection.getByRole('button',{name:'Изменить характеристику',exact:true}).click();
  await stockSelection.getByRole('button',{name:'Масса брутто',exact:true}).click();
  const mass=stockSelection.getByRole('spinbutton',{name:/Масса брутто, г/u});
  await mass.fill('100');
  assert.equal(await mass.getAttribute('inputmode'),'decimal');
  const massGeometry=await stockSelection.locator('[data-stock-selection-number]').evaluate(form=>{
    const rect=node=>node.getBoundingClientRect();
    const input=rect(form.querySelector('input')), apply=rect(form.querySelector('button'));
    return {inputRight:input.right,applyLeft:apply.left,applyWidth:apply.width,formWidth:rect(form).width,
      inputBottom:input.bottom,applyBottom:apply.bottom};
  });
  assert.ok(massGeometry.applyLeft>=massGeometry.inputRight-1&&massGeometry.applyWidth<massGeometry.formWidth*.55&&
    Math.abs(massGeometry.inputBottom-massGeometry.applyBottom)<3,'Compact Apply sits to the right of the number input');
  await stockSelection.getByRole('button',{name:'Применить',exact:true}).click();
  await stockSelection.waitFor({state:'detached'});
  assert.equal(massWrites.length,2,'Expected both selected rows to persist only once: '+JSON.stringify(massWrites));
  assert.deepEqual(massWrites.map(({itemId,patch})=>[itemId,patch.grossWeight,patch.tareWeight,patch.nominalQuantity,patch.consumeUnit]).sort(),[
    ['smoke-stock-a',100,10,90,'г'],['smoke-stock-mass',100,0,100,'г']
  ]);
  assert.equal(smokeStock.items.find(item=>item.itemId==='smoke-stock-mass').unit,'шт.','Stock units stay unchanged');
  assert.equal(smokeStock.items.find(item=>item.itemId==='smoke-stock-a').balance,120,'Stock balances stay unchanged');
  console.log('PASS: Stock saves 100 g for two rows with different units, keeps tare/balances, and recovers a lost save response');
  await stockPhonePage.close();
  mobileSettingsFixture=true;workplaceModeFixture=true;
  const modePage=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
  await installLocalUuid(modePage);
  await modePage.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await modePage.route('**/*',routeFixture);
  modePage.on('pageerror',e=>errors.push(e.message));
  await modePage.goto(target,{waitUntil:'domcontentloaded'});
  await modePage.locator('[data-journal-view]').first().waitFor({state:'visible',timeout:20000});
  // Actual Profile -> Workplace editor; no production writes. Verify the
  // same saved mode, disclosure, dates and compact step on phone and Desktop.
  for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
    await modePage.setViewportSize(viewport);
    await modePage.evaluate(()=>{location.hash='journal';});
    await modePage.locator('[data-journal-view]').first().waitFor({state:'visible'});
    await modePage.locator('[data-workspace-profile-photo]').click();
    const card=modePage.locator('.v2-profile-workplaces [data-workplace]').first();
    await card.click();
    const editor=modePage.getByRole('dialog',{name:'Рабочее пространство',exact:true});
    const mode=editor.locator('[data-workplace-booking-mode-trigger]');
    const picker=editor.locator('[data-workplace-booking-picker]');
    const dates=editor.locator('[data-workplace-preliminary-period]');
    const enabled=editor.locator('[data-workplace-public-booking-visibility]');
    await mode.waitFor({state:'visible'});
    assert.equal(await mode.locator('[data-workplace-booking-mode-label]').innerText(),'Предварительная запись');
    assert.equal(await picker.isVisible(),false);
    assert.equal(await editor.locator('.workplace-booking-top input[type=checkbox]').count(),3,'one enable flag plus two separate permissions');
    const boxes=await editor.locator('.workplace-booking-top').evaluate(el=>{
      const r=s=>el.querySelector(s).getBoundingClientRect();
      return {order:r('.workplace-booking-mode').bottom<=r('.workplace-booking-checks').top&&r('.workplace-booking-checks').bottom<=r('.workplace-booking-tools').top,
        step:r('.workplace-booking-step .ui-select').width,width:el.getBoundingClientRect().width};
    });
    assert.ok(boxes.order&&boxes.step<=110&&boxes.step<boxes.width/2,'three separate rows and compact slot selector: '+JSON.stringify(boxes));
    const deleteBox=await editor.locator('[data-delete-workplace-form]').evaluate(el=>({width:el.getBoundingClientRect().width,right:el.parentElement.getBoundingClientRect().right-el.getBoundingClientRect().right,row:el.parentElement.getBoundingClientRect().width}));
    assert.ok(deleteBox.width<deleteBox.row*.65&&Math.abs(deleteBox.right)<3,'delete is compact and aligned right: '+JSON.stringify(deleteBox));
    await mode.click();await dates.waitFor({state:'visible'});
    assert.equal(await editor.locator('[name=workplacePreliminaryFrom]').inputValue(),'2027-01-06');
    assert.equal(await editor.locator('[name=workplacePreliminaryTo]').inputValue(),'2027-01-15');
    await dates.locator('[data-date-picker-open]').first().click();
    await modePage.locator('[data-date-picker-calendar] [data-calendar-date="2027-01-07"]').click();
    assert.equal(await editor.locator('[name=workplacePreliminaryFrom]').inputValue(),'2027-01-07');
    await picker.locator('[data-workplace-booking-mode-choice="online"]').click();
    assert.equal(await mode.locator('[data-workplace-booking-mode-label]').innerText(),'Онлайн-запись');
    assert.equal(await dates.isVisible(),false);assert.equal(await editor.locator('[name=workplacePreliminaryEnabled]').inputValue(),'false');
    assert.equal(await enabled.isChecked(),true);
    await mode.click();await picker.locator('[data-workplace-booking-mode-choice="preliminary"]').click();
    assert.equal(await editor.locator('[name=workplacePreliminaryEnabled]').inputValue(),'true');
    assert.equal(await editor.locator('[name=workplacePreliminaryFrom]').inputValue(),'2027-01-07');
    assert.equal(await dates.isVisible(),true);
    await enabled.uncheck();assert.equal(await editor.locator('[name=visibleInPublicBooking]').inputValue(),'false');assert.equal(await picker.isVisible(),false);
    await enabled.check();assert.equal(await editor.locator('[name=visibleInPublicBooking]').inputValue(),'true');assert.equal(await dates.isVisible(),true);
    await editor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
    await editor.waitFor({state:'detached'});
  }
  console.log('PASS: workplace booking mode, collapsed period, date picker, independent permissions, compact step at 390px and 1280px');
  await modePage.close();workplaceModeFixture=false;
  const settingsPhone=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
  await installLocalUuid(settingsPhone);
  await settingsPhone.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await settingsPhone.route('**/*',routeFixture);
  settingsPhone.on('pageerror',e=>errors.push(e.message));
  await settingsPhone.goto(target,{waitUntil:'domcontentloaded'});
  await settingsPhone.locator('[data-journal-view]').first().waitFor({state:'visible',timeout:20000});
  await settingsPhone.evaluate(()=>{location.hash='settings';});
  const settingsH=settingsPhone.locator('[data-v2-settings-h]');
  const mobileCards=settingsH.locator('[data-settings-h-scroll] .settings-overview-card');
  await mobileCards.first().waitFor({state:'visible'});
  assert.deepEqual(await mobileCards.evaluateAll(nodes=>nodes.map(node=>node.dataset.settingsSectionOwner)),
    ['online-booking','integrations','tags','documents']);
  assert.ok(await settingsH.evaluate(node=>!node.closest('[data-v2-z]')&&Boolean(node.parentElement.querySelector('[data-v2-front][hidden]'))));
  assert.ok(await mobileCards.evaluateAll(nodes=>nodes.every((node,i)=>!i||node.getBoundingClientRect().top>nodes[i-1].getBoundingClientRect().bottom)));
  const hBefore=(await settingsPhone.locator('[data-v2-header]').boundingBox()).y;
  const settingsScroll=settingsH.locator('[data-settings-h-scroll]');
  await settingsScroll.evaluate(node=>{node.scrollTop=node.scrollHeight;});
  assert.ok(await settingsScroll.evaluate(node=>node.scrollTop>0&&node.scrollWidth<=node.clientWidth+1));
  assert.equal((await settingsPhone.locator('[data-v2-header]').boundingBox()).y,hBefore);
  const settingsBack=settingsPhone.locator('[data-v2-header] .v2-header__slot--d').getByRole('button',{name:'Назад',exact:true});
  assert.equal(await settingsH.locator('[data-settings-h-back]').count(),0);
  assert.ok(await settingsBack.isVisible());
  assert.equal((await settingsBack.textContent()).trim(),'');
  assert.equal(await settingsBack.locator('svg').count(),1);
  assert.ok(await settingsBack.evaluate(node=>{
    const style=getComputedStyle(node);
    return style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.color==='rgb(224, 214, 214)';
  }));
  assert.equal(await settingsH.locator('[data-settings-section-owner="notifications"]').count(),0);
  await settingsPhone.evaluate(()=>{location.hash='journal';});
  await settingsPhone.locator('[data-v2-workspace-support]').click();
  const notificationScreen=settingsPhone.locator('[data-professional-chat-screen]');
  await notificationScreen.locator('[data-chat-settings]').click();
  await settingsPhone.getByRole('menuitem',{name:'Уведомления',exact:true}).click();
  const notificationCard=notificationScreen.locator('.settings-notification-card');
  const settingsNotice=notificationScreen.locator('[data-settings-panel="notifications"]');
  await settingsNotice.waitFor({state:'visible'});
  assert.ok(await notificationScreen.locator('[data-notification-delivery-report]').isVisible());
  assert.ok(await notificationScreen.locator('[data-notification-card-info]').isVisible());
  assert.equal(await settingsNotice.locator('[data-settings-detail-close]').count(),0);
  assert.equal(await notificationCard.locator('.settings-inline-heading').count(),1,'One heading in the single expandable card');
  const noticeTable=settingsNotice.locator('table');
  await noticeTable.waitFor({state:'visible'});
  assert.equal(await noticeTable.count(),1);
  assert.equal(await noticeTable.locator('tr[data-table-group-level]').count(),4);
  assert.equal(await noticeTable.locator('caption').textContent(),'Уведомления');
  assert.equal((await noticeTable.locator('caption').boundingBox()).height,1,'Caption stays available to screen readers without a visible duplicate');
  const firstGroup=await noticeTable.locator('tr[data-table-group-level]').first().boundingBox();
  assert.ok(firstGroup.height<=31,'Notification group headings use the compact group row');
  const firstNotice=noticeTable.locator('[data-notification-item]').first();
  const groupSummaries=noticeTable.locator('.dds-table-disclosure > summary.inventory-editor-summary');
  assert.equal(await groupSummaries.count(),4,'Notification groups use the same disclosure as the stock tables');
  assert.ok(await groupSummaries.evaluateAll(nodes=>nodes.every(node=>!node.parentElement.open)),'All groups initially collapsed');
  assert.ok(await groupSummaries.evaluateAll(nodes=>nodes.every((node,index)=>node.querySelector('.notification-group-count').textContent===node.closest('table').tBodies[index].querySelectorAll('[data-notification-item]').length+' / 0')),'Exact count per group, including disabled notifications');
  assert.equal(await noticeTable.locator('tr[data-table-group-level]>th').first().evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(224, 214, 214)');
  const masterLabel=settingsNotice.locator('.notification-desktop-master .ui-compact-check__label');
  assert.equal(await masterLabel.evaluate(node=>getComputedStyle(node).whiteSpace),'nowrap');
  assert.ok(await masterLabel.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'Service heading fits on one line');
  const bookingGroup=groupSummaries.filter({hasText:'Запись'});
  const financeGroup=groupSummaries.filter({hasText:'Финансы'});
  assert.equal(await bookingGroup.evaluate(node=>getComputedStyle(node).display),'list-item');
  const financeNotice=noticeTable.locator('[data-notification-item="finance.smoke"]');
  await firstNotice.waitFor({state:'hidden'});
  await financeNotice.waitFor({state:'hidden'});
  await bookingGroup.click();
  await firstNotice.waitFor({state:'visible'});
  assert.equal(await settingsNotice.locator('[data-notification-total]').textContent(),'5 / 0');
  await firstNotice.locator('[data-notification-enabled]').check();
  await settingsPhone.waitForFunction(()=>document.querySelector('[data-notification-total]')?.textContent==='5 / 1');
  assert.equal(await bookingGroup.locator('.notification-group-count').textContent(),'1 / 1');
  await firstNotice.locator('[data-notification-enabled]').uncheck();
  await settingsPhone.waitForFunction(()=>document.querySelector('[data-notification-total]')?.textContent==='5 / 0');
  assert.equal(await bookingGroup.locator('.notification-group-count').textContent(),'1 / 0');
  const firstNoticeHeight=(await firstNotice.boundingBox()).height;
  assert.ok(firstNoticeHeight>=44&&firstNoticeHeight<=64,`Notification row uses compact spacing, got ${firstNoticeHeight}px`);
  await firstNotice.locator('[data-notification-open]').click();
  assert.ok(await firstNotice.locator('[data-notification-editor]').isVisible());
  await bookingGroup.click();
  await firstNotice.waitFor({state:'hidden'});
  await financeGroup.click();
  await financeNotice.waitFor({state:'visible'});
  await financeGroup.click();
  await financeNotice.waitFor({state:'hidden'});
  await bookingGroup.click();
  await firstNotice.waitFor({state:'visible'});
  assert.ok(!await financeNotice.isVisible());
  await groupSummaries.filter({hasText:'Лояльность'}).click();
  const longNotice=noticeTable.locator('[data-notification-item="deposit.smoke"]');
  const nextNotice=noticeTable.locator('[data-notification-item="investment.smoke"]');
  await longNotice.waitFor({state:'visible'});
  assert.ok(await longNotice.evaluate(node=>{
    const row=node.querySelector('.notification-desktop-row').getBoundingClientRect();
    return [...node.querySelectorAll('.list-entry__main strong,.list-entry__main small')].every(el=>{
      const rect=el.getBoundingClientRect();
      return rect.top>=row.top&&rect.bottom<=row.bottom&&rect.right<=row.right;
    });
  }),'Long notification title and description are contained within the row');
  await longNotice.locator('[data-notification-open]').click();
  const longEditor=longNotice.locator('[data-notification-editor]');
  await longEditor.waitFor({state:'visible'});
  const editorBox=await longEditor.boundingBox(),nextBox=await nextNotice.boundingBox();
  assert.ok(editorBox.y+editorBox.height<=nextBox.y+1,'Expanded editor cannot overlap the next notification');
  assert.ok(await longEditor.evaluate(node=>{
    const bounds=node.getBoundingClientRect();
    const controls=[...node.querySelectorAll('input:not([type="hidden"]),textarea,button,.notification-editor-preview')].filter(el=>el.getClientRects().length);
    return controls.length>8&&controls.every(el=>{const rect=el.getBoundingClientRect();return rect.left>=bounds.left-1&&rect.right<=bounds.right+1;});
  }),'Every editor control, including variable chips and timing bell, is inside the white editor');
  await longEditor.locator('[data-notification-timing-toggle]').click();
  assert.ok(await longEditor.locator('[data-notification-timing-fields]').isVisible());
  assert.ok(await longEditor.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'Delay fields cannot widen the editor');
  await notificationScreen.locator('[data-chat-back]').click();
  await notificationScreen.locator('[data-chat-settings]').waitFor({state:'visible'});
  await notificationScreen.locator('[data-chat-back]').click();
  await notificationScreen.waitFor({state:'detached'});
  await settingsPhone.evaluate(()=>{location.hash='settings';window.dispatchEvent(new HashChangeEvent('hashchange'));});
  await settingsH.waitFor({state:'visible'});
  const settingsStage=settingsPhone.locator('.v2-app__stage');
  const baseSettingsZ=settingsStage.locator('[data-v2-front] > [data-v2-z]');
  for (const [trigger,form,action,label] of [
    ['[data-integration-open="telegram"]','[data-telegram-integration-form]','[data-telegram-action]','Отключить'],
    ['[data-integration-open="email"]','[data-email-integration-form]','[data-email-action]','Подключить'],
    ['[data-tag-add]','[data-tag-form]','[type="submit"]','Сохранить'],
  ]) {
    await settingsH.locator(trigger).click();
    const modal=settingsPhone.locator('[data-v2-layer-kind="bottom"]').filter({has:settingsPhone.locator(form)});
    const visibleForm=modal.locator(form);
    await visibleForm.waitFor({state:'visible'});
    const modalAction=visibleForm.locator(action);
    assert.equal((await modalAction.textContent()).trim(),label);
    const actionBox=await modalAction.boundingBox(),formBox=await visibleForm.boundingBox();
    assert.ok(actionBox.width<formBox.width*0.8&&Math.abs(actionBox.x+actionBox.width-formBox.x-formBox.width)<1,`${label} is compact and aligned to the right`);
    assert.ok(await settingsStage.evaluate(node=>node.inert));
    assert.ok(!await baseSettingsZ.isVisible(),'An X editor does not reveal the base Z');
    const veil=await modal.boundingBox();
    assert.ok(veil.width>=390&&veil.height>0,'X must mount on the visible H geometry');
    await settingsPhone.mouse.click(veil.x+veil.width/2,veil.y+12);
    await modal.waitFor({state:'detached'});
    assert.ok(!await settingsStage.evaluate(node=>node.inert));
  }
  const tagChip=settingsH.locator('[data-tag-chip="smoke-tag-delete"]');
  await tagChip.click();
  const tagQ=settingsPhone.locator('[data-v2-q="true"]').filter({has:settingsPhone.locator('.tags-assignments-q')});
  await tagQ.waitFor({state:'visible'});
  assert.equal(await settingsH.evaluate(node=>getComputedStyle(node).visibility),'hidden','Tag Q hides the white settings sections behind it');
  const editTagAction=tagQ.locator('[data-v2-q-header] [data-tag-update]');
  await editTagAction.waitFor({state:'visible'});
  assert.equal((await editTagAction.textContent()).trim(),'Изменить');
  assert.equal(await tagQ.locator('[data-v2-q-body] [data-tag-update]').count(),0);
  assert.ok(await editTagAction.evaluate(node=>{
    const action=node.getBoundingClientRect();
    const row=node.closest('.ui-header-actions').getBoundingClientRect();
    const title=node.closest('[data-v2-q-header]').querySelector('.v2-q-title').getBoundingClientRect();
    return action.width<row.width&&Math.abs(action.right-row.right)<1&&Math.abs(action.y+action.height/2-title.y-title.height/2)<2;
  }), 'Edit tag shares its title row and is compact at the right');
  await editTagAction.click();
  const editTag=settingsPhone.locator('[data-tag-form]');
  const confirmTag=settingsPhone.locator('.tag-delete-confirmation');
  await editTag.locator('[data-tag-delete]').click();
  await confirmTag.locator('[data-tag-delete-cancel]').click();
  await confirmTag.waitFor({state:'detached'});
  assert.equal(mobileSettingsTagWrites.length,0);
  assert.ok(await tagChip.isVisible());
  await editTag.locator('[data-tag-delete]').click();
  await confirmTag.locator('[data-confirm-tag-delete]').click();
  await editTag.waitFor({state:'detached'});
  assert.equal(await tagChip.count(),0);
  assert.ok(await settingsH.locator('[data-tag-chip="smoke-tag-keep"]').isVisible());
  assert.deepEqual(mobileSettingsTagWrites.map(tags=>tags.map(tag=>tag.id)),[['smoke-tag-keep']]);
  console.log('PASS: Mobile tag Q covers H; confirmed deletion changes only the tag catalog');
  const mobileDocs=settingsH.locator('[data-settings-inline="documents"]');
  const docsHeading=mobileDocs.locator('.settings-documents-heading');
  const docsSwitch=mobileDocs.locator('.settings-documents-switch');
  assert.ok(await docsSwitch.evaluate(node=>{
    const segments=node.querySelector('.segment-control');
    const bounds=segments.getBoundingClientRect();
    const [left,right]=segments.querySelectorAll('button');
    const standardHeight=parseFloat(getComputedStyle(segments).getPropertyValue('--ui-button-height'));
    return Math.abs(bounds.width-node.clientWidth)<1&&Math.abs(bounds.height-standardHeight)<1
      &&Math.abs(left.getBoundingClientRect().width-right.getBoundingClientRect().width)<1;
  }), 'Mobile document switch fills the card at standard height');
  await docsHeading.locator('[data-settings-document-toggle]').click();
  assert.ok(await docsHeading.evaluate(node=>{
    const title=node.querySelector('[data-settings-document-toggle]').getBoundingClientRect();
    return [...node.querySelectorAll('.settings-documents-actions button')].every(x=>{
      const r=x.getBoundingClientRect();return Math.abs(r.y+r.height/2-title.y-title.height/2)<1;
    });
  }), 'Title, PDF and + share one row');
  const documentRails=mobileDocs.locator('[data-document-group] [data-document-layout="rail"]');
  assert.equal(await documentRails.count(),2);
  assert.ok(await documentRails.evaluateAll(nodes=>nodes.every(node=>{
    const canScroll=node.scrollWidth>node.clientWidth;
    node.scrollLeft=130;
    return canScroll&&node.scrollLeft>0;
  })));
  assert.equal(await mobileDocs.locator('.settings-document-table').count(),0);
  assert.ok(await settingsScroll.evaluate(node=>node.scrollWidth<=node.clientWidth+1));

  await mobileDocs.locator('[data-segment-option="history"]').click();
  const signingSearch=mobileDocs.getByRole('searchbox',{name:'Поиск по имени, фамилии или телефону'});
  const signingFilter=mobileDocs.getByRole('button',{name:'Фильтр истории',exact:true});
  const signingSort=mobileDocs.getByRole('button',{name:'Сортировка',exact:true});
  const signingRows=mobileDocs.locator('.mobile-document-history [data-signing-event]:visible');
  await signingSearch.waitFor({state:'visible'});
  assert.equal(await signingRows.count(),6);
  const documentsHeader=mobileDocs.locator('.settings-mobile-documents-header');
  const endOfHistory=signingRows.last();
  // Scroll past preceding settings cards and then continue through the signing history.
  const stickyScrollY=await settingsScroll.evaluate(el=>{
    const header=el.querySelector('.settings-mobile-documents-header');
    const gap=parseFloat(getComputedStyle(header).insetBlockStart);
    el.scrollTop+=header.getBoundingClientRect().top-el.getBoundingClientRect().top-gap;
    return el.scrollTop;
  });
  const pinnedY=(await documentsHeader.boundingBox()).y;
  const scrollY=(await settingsScroll.boundingBox()).y;
  const searchTop=(await signingSearch.boundingBox()).y;
  const firstTileTop=(await signingRows.first().boundingBox()).y;
  const pinGap=await documentsHeader.evaluate(node=>parseFloat(getComputedStyle(node).insetBlockStart));
  assert.ok(pinGap>0&&Math.abs(pinnedY-scrollY-pinGap)<1,'Document heading pins with a dark gap below H');
  assert.ok(await documentsHeader.evaluate(node=>{
    const cap=getComputedStyle(node.querySelector('.settings-mobile-documents-tools'));
    const stage=getComputedStyle(node.closest('[data-v2-settings-h]')).backgroundColor;
    return parseFloat(cap.borderTopLeftRadius)>0&&cap.borderTopLeftRadius===cap.borderTopRightRadius
      &&getComputedStyle(node).backgroundColor===stage&&getComputedStyle(node,'::before').backgroundColor===stage;
  }), 'Rounded corners and the gap are backed by the dark H surface');
  assert.ok(firstTileTop-(searchTop+(await signingSearch.boundingBox()).height)>=12,'Standard space after the search row');
  await settingsScroll.evaluate((el,top)=>{el.scrollTop=top+100;},stickyScrollY);
  assert.ok(Math.abs((await documentsHeader.boundingBox()).y-pinnedY)<1);
  assert.ok(Math.abs((await signingSearch.boundingBox()).y-searchTop)<1);
  assert.ok(firstTileTop-(await signingRows.first().boundingBox()).y>90,'Only the cards move beneath the header');
  await settingsScroll.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const endBox=await endOfHistory.boundingBox(),viewport=await settingsScroll.boundingBox();
  assert.ok(endBox.y>=pinnedY+(await documentsHeader.boundingBox()).height&&endBox.y+endBox.height<=viewport.y+viewport.height+1,'Last card is fully reachable');
  assert.ok(Math.abs((await documentsHeader.boundingBox()).y-pinnedY)<1,'Heading remains pinned at end of history');
  await settingsScroll.evaluate((el,top)=>{el.scrollTop=top;},stickyScrollY);
  assert.ok(await signingRows.evaluateAll(([a,b])=>b.getBoundingClientRect().top>a.getBoundingClientRect().bottom),'History stacks vertically');
  const docsSwitchBounds=await mobileDocs.locator('.settings-documents-switch').boundingBox();
  assert.ok((await signingSearch.boundingBox()).y>=docsSwitchBounds.y+docsSwitchBounds.height-1);
  await signingSearch.fill('0123');
  assert.deepEqual(await signingRows.evaluateAll(ns=>ns.map(n=>n.dataset.signingEvent)),['smoke-consent-new']);
  await signingSearch.clear();
  await signingFilter.click();
  await settingsPhone.locator('[data-ui-selector] [data-ui-select-option][data-value="revoked"]').click();
  assert.deepEqual(await signingRows.evaluateAll(ns=>ns.map(n=>n.dataset.signingEvent)),['smoke-consent-old']);
  await signingFilter.click();
  await settingsPhone.locator('[data-ui-selector] [data-ui-select-option][data-value="all"]').click();
  await signingSort.click();
  await settingsPhone.locator('[data-ui-selector] [data-ui-select-option][data-value="version"]').click();
  assert.deepEqual(await signingRows.evaluateAll(ns=>ns.map(n=>n.dataset.signingEvent)),['smoke-consent-old','smoke-consent-new',...[4,3,2,1].map(n=>'smoke-consent-archive-'+n)]);
  await mobileDocs.locator('[data-segment-option="documents"]').click();
  assert.equal(await signingSearch.count(),0);
  const pdfChooser=settingsPhone.waitForEvent('filechooser',{timeout:10000});
  await mobileDocs.getByRole('button',{name:'Загрузить PDF',exact:true}).click();
  await pdfChooser;
  await mobileDocs.getByRole('button',{name:'Создать документ',exact:true}).click();
  const documentEditor=settingsStage.locator('[data-v2-z-layer].documents-new-editor');
  await documentEditor.locator('[data-new-document-form]').waitFor({state:'visible'});
  assert.ok(await settingsH.evaluate(node=>node.inert&&getComputedStyle(node).visibility==='hidden'));
  const documentScrollTop=await settingsScroll.evaluate(el=>el.scrollTop);
  assert.ok(!await baseSettingsZ.isVisible(),'Document editor must not reveal the base Z');
  const saveDocument=documentEditor.locator('[data-v2-z-header] [data-new-document-save]');
  assert.equal(await documentEditor.locator('[data-v2-z-body] [data-new-document-save]').count(),0);
  assert.equal(await saveDocument.count(),1);
  assert.ok(!await saveDocument.isVisible());
  await documentEditor.locator('[name="documentTitle"]').fill('Черновик для проверки');
  assert.ok(!await saveDocument.isVisible(),'Title alone does not reveal Save for a text document');
  await documentEditor.locator('[name="documentText"]').fill('Без сохранения');
  await saveDocument.waitFor({state:'visible'});
  assert.ok(await saveDocument.evaluate(node=>{
    const row=node.closest('.ui-header-actions').getBoundingClientRect();
    const action=node.getBoundingClientRect();
    return action.width<row.width&&Math.abs(action.right-row.right)<1;
  }), 'Save is compact at the right of the Z header');
  await documentEditor.evaluate(node=>node.v2Close());
  await documentEditor.waitFor({state:'detached'});
  assert.ok(await settingsH.evaluate(node=>!node.inert&&getComputedStyle(node).visibility==='visible'));
  assert.equal(await settingsScroll.evaluate(el=>el.scrollTop),documentScrollTop,'Closing the editor restores the same H scroll');
  assert.ok(await settingsStage.locator('[data-v2-front]').evaluate(node=>node.hidden));
  console.log('PASS: Mobile settings X opens Telegram, Email and tags; document editor returns to the same H');
  await settingsBack.click();
  await settingsH.waitFor({state:'detached'});
  assert.ok(await settingsPhone.locator('[data-v2-app].is-deck-open').isVisible());
  console.log('PASS: Mobile settings H scrolls independently; Chat owns the two notification sectors and grouped table');
  await settingsPhone.close();
  const desktopSettingsPage=await browser.newPage({serviceWorkers:'block',viewport:{width:1280,height:900}});
  await installLocalUuid(desktopSettingsPage);
  await desktopSettingsPage.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await desktopSettingsPage.route('**/*',routeFixture);
  desktopSettingsPage.on('pageerror',e=>errors.push(e.message));
  await desktopSettingsPage.goto(target,{waitUntil:'domcontentloaded'});
  await desktopSettingsPage.locator('[data-journal-view]').first().waitFor({state:'visible',timeout:20000});
  await desktopSettingsPage.evaluate(()=>{location.hash='settings';});
  const settingsDesktop=desktopSettingsPage.locator('.settings-overview:not(.settings-overview--mobile)');
  await settingsDesktop.waitFor({state:'visible'});
  const desktopTag=settingsDesktop.locator('[data-tag-chip="smoke-tag-keep"]');
  await desktopTag.click();
  const desktopTagQ=desktopSettingsPage.locator('[data-v2-q="true"]').filter({has:desktopSettingsPage.locator('.tags-assignments-q')});
  const desktopTagAction=desktopTagQ.locator('[data-v2-q-header] [data-tag-update]');
  await desktopTagAction.waitFor({state:'visible'});
  assert.equal((await desktopTagAction.textContent()).trim(),'Изменить');
  assert.equal(await desktopTagQ.locator('[data-v2-q-body] [data-tag-update]').count(),0);
  assert.ok(await desktopTagAction.evaluate(node=>{
    const action=node.getBoundingClientRect();
    const row=node.closest('.desktop-q-toolbar').getBoundingClientRect();
    return action.width<row.width&&Math.abs(action.right-row.right)<1;
  }), 'Desktop tag Edit is in the top toolbar at the right');
  await desktopTagQ.locator('[data-v2-q-close]').click();
  await desktopTagQ.waitFor({state:'detached'});
  await settingsDesktop.locator('[data-settings-document-create]').click();
  const desktopDocumentEditor=desktopSettingsPage.locator('[data-v2-z-layer].documents-new-editor');
  await desktopDocumentEditor.locator('[name="documentTitle"]').fill('Проверка десктопа');
  await desktopDocumentEditor.locator('[name="documentText"]').fill('Без сохранения');
  await desktopDocumentEditor.locator('[data-v2-z-header] [data-new-document-save]').waitFor({state:'visible'});
  assert.equal(await desktopDocumentEditor.locator('[data-v2-z-body] [data-new-document-save]').count(),0);
  await desktopDocumentEditor.evaluate(node=>node.v2Close());
  console.log('PASS: document Save and existing tag Edit use the header at both widths');
  await desktopSettingsPage.close();

  // Messenger uses its own H surface and keeps the originating workspace/card alive.
  const chatPhone=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await installLocalUuid(chatPhone);
  await chatPhone.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  chatPhone.on('pageerror',e=>errors.push(e.message));
  const chatPerson={key:'smoke-chat-person',name:'Тестовый контакт',uei:'CHAT01',phones:['+79995550999'],emails:['client@example.invalid'],accounts:['chat-account'],photo:'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2236%22%20height=%2236%22%3E%3Crect%20width=%2236%22%20height=%2236%22%20fill=%22%23e0d6d6%22/%3E%3C/svg%3E'};
  const emptyChatPerson={key:'smoke-empty-chat-person',name:'Анна без переписки',phones:['+79995550998']};
  const chatMessage={id:'smoke-chat-message',threadKey:'account:chat-account',personPhone:chatPerson.phones[0],uei:chatPerson.uei,display:chatPerson.name,channel:'CHAT',direction:'inbound',body:'Длинное сообщение для проверки однострочного превью. '.repeat(5),createdAt:new Date(Date.now()-3600000).toISOString(),unreadCount:2};
  const chatRows=[chatMessage,{id:'chat-old-mail',threadKey:'account:old-mail',display:'Борис',channel:'EMAIL',body:'Письмо',createdAt:new Date(Date.now()-3*86400000).toISOString(),unreadCount:0},{id:'chat-telegram',threadKey:'telegram:smoke-ext',externalThreadId:'smoke-ext',display:'Вера',channel:'TELEGRAM',body:'Telegram',createdAt:new Date(Date.now()-7200000).toISOString(),unreadCount:1}];
  const supportNotice={id:'notice:technical-1',conversationId:'support',direction:'system',kind:'notification',body:'Доступ к платформе обновлён',attachments:[],createdAt:new Date(Date.now()-10000).toISOString(),readAt:null,status:'delivered',channel:'IN_APP'};
  const supportReply={...supportNotice,id:'support-reply-1',direction:'outbound',kind:'message',body:'Ответ от администратора',createdAt:new Date().toISOString()};
  const supportRows=[supportNotice,supportReply],supportPosts=[],supportReads=[];
  const oldSupport={...supportReply,id:'support-archive',body:'Архив поддержки',createdAt:'2021-01-03T10:00:00Z'};
  const supportUnread=()=>supportRows.filter(row=>row.direction!=='inbound'&&!row.readAt).length;
  let chatSendGate=null,chatSent=null,chatHistoryGate=null,chatChannelGate=null,chatAccess='ACTIVE',expiredDemo=false,clientChatAllowed=true,clientListReads=0,legacyNoticeReads=0;
  let verificationPosts=0,verificationState='pending';
  const chatRoute=async r=>{
    const url=new URL(r.request().url());
    const path=url.pathname;
    if(isApi(url.href)){
      if(path.endsWith('/saas-access/me'))return r.fulfill({status:200,json:{tenantId:'preview-smoke',status:chatAccess,commercialMode:expiredDemo?'DEMO':'LIVE',...(expiredDemo?{demoActivatedAt:'2026-01-01T00:00:00Z',demoExpiresAt:'2026-01-02T00:00:00Z'}:{}),capabilities:['profile.access','journal.day.access','people.access',...(clientChatAllowed?['chat.access']:[])].map(key=>({key,valueType:'BOOLEAN',enabled:true}))}});
      if(expiredDemo&&path.endsWith('/saas-commercial/me'))return r.fulfill({status:200,json:{tenantId:'preview-smoke',access:{commercialMode:'DEMO'},tariffOffers:{professional:[{key:'tariff.start',name:'Start',purchasable:true,periods:[{months:1,totalMinor:10000}]}],periods:[{months:1,accessDays:30,bonusDays:0}]}}});
      if(path.endsWith('/online-booking/owner/people/email-verification'))return r.fulfill({status:200,json:{statuses:[{personKey:'smoke-chat-person',state:verificationState}]}});
      if(path.endsWith('/online-booking/owner/people/smoke-chat-person/email-verification'))
        return r.fulfill({status:200,json:{state:verificationState,email:'client@example.invalid'}});
      if(path.endsWith('/online-booking/owner/people/smoke-chat-person/email-verification/request')){
        assert.equal(r.request().method(),'POST');
        assert.equal(r.request().postData(),null,'Professional must not supply a recipient or password');
        verificationPosts++;
        return r.fulfill({status:201,json:{accepted:true,sent:true,throttled:false}});
      }
      if(path.endsWith('/platform-support')){
        const last=supportRows.at(-1);
        return r.fulfill({status:200,json:{id:'support',title:'Поддержка',body:last?.body||'',lastMessageAt:last?.createdAt||null,unreadCount:supportUnread()}});
      }
      if(path.endsWith('/platform-support/messages')){
        if(r.request().method()==='POST'){
          const payload=r.request().postDataJSON();supportPosts.push(payload);
          assert.deepEqual(Object.keys(payload).sort(),['attachments','body','clientMessageId'],'No person or tenant in support sends');
          assert.match(payload.clientMessageId,/^[A-Za-z0-9_-]+$/);
          const sent={...supportReply,id:'support-sent',direction:'inbound',body:payload.body,attachments:payload.attachments,createdAt:new Date().toISOString(),status:'sent'};
          supportRows.push(sent);return r.fulfill({status:201,json:sent});
        }
        const query=url.searchParams.get('q');
        return r.fulfill({status:200,json:query?(query==='Архив поддержки'?[oldSupport]:[]):supportRows});
      }
      if(path.endsWith('/platform-support/read')){
        assert.equal(r.request().method(),'POST');
        const {messageIds}=r.request().postDataJSON();supportReads.push(messageIds);
        assert.ok(messageIds.every(id=>supportRows.some(row=>row.id===id&&row.direction!=='inbound')));
        supportRows.forEach(row=>{if(messageIds.includes(row.id))row.readAt=new Date().toISOString();});
        return r.fulfill({status:200,json:{unreadCount:supportUnread()}});
      }
      if(path.endsWith('/platform-notices'))return r.fulfill({status:200,json:[{id:'technical-1',type:'CAPABILITY_CHANGED',title:'Доступ обновлён',body:supportNotice.body,createdAt:supportNotice.createdAt,readAt:supportNotice.readAt}]});
      if(path.endsWith('/platform-notices/technical-1/read')){legacyNoticeReads++;return r.fulfill({status:200,json:{}});}
      if(path.endsWith('/communications/messenger/conversations'))return r.fulfill({status:clientChatAllowed?200:403,json:clientChatAllowed?chatRows:[]});
      if(path.endsWith('/business-state')||path.endsWith('/business-state/journal'))return r.fulfill({status:200,json:{people:[chatPerson,emptyChatPerson],uei:journalRegistry(),records:[],recordEvents:[],events:[],notes:[]}});
      if(path.endsWith('/communications/chat/threads')){clientListReads++;return r.fulfill({status:200,json:chatRows});}
      if(path.endsWith('/communications/chat/thread')){
        const q=url.searchParams.get('q');
        if(q){assert.equal(url.searchParams.get('phone'),chatPerson.phones[0]);return r.fulfill({status:200,json:{query:q,messages:q==='Архив'?[{...chatMessage,id:'old-matching',body:'Архивное сообщение',createdAt:'2021-01-02T10:00:00Z'}]:[]}});}
        if(chatHistoryGate){const gate=chatHistoryGate;chatHistoryGate=null;await gate;}
        return r.fulfill({status:200,json:url.searchParams.get('phone')===emptyChatPerson.phones[0]?[]:[chatMessage,...(chatSent?[chatSent]:[])]});
      }
      if(path.endsWith('/communications/chat/channels')){if(chatChannelGate){const gate=chatChannelGate;chatChannelGate=null;await gate;}return r.fulfill({status:200,json:{channels:url.searchParams.get('phone')===emptyChatPerson.phones[0]?['EMAIL']:['CHAT','EMAIL','TELEGRAM']}});}
      if(path.endsWith('/communications/chat/messages')){
        assert.equal(r.request().postDataJSON().channel,'PUSH');
        if(chatSendGate)await chatSendGate;
        chatSent={...chatMessage,id:'chat-sent-ack',direction:'outbound',body:r.request().postDataJSON().body,createdAt:new Date().toISOString(),status:'sent'};
        return r.fulfill({status:201,json:chatSent});
      }
    }
    return routeFixture(r);
  };
  await chatPhone.route('**/*',chatRoute);
  await chatPhone.goto(target,{waitUntil:'domcontentloaded'});
  await chatPhone.locator('[data-journal-view]').first().waitFor({state:'visible',timeout:20000});
  const chatWorkspace=chatPhone.locator('.v2-app--workspace');
  const chatScreen=chatPhone.locator('[data-professional-chat-screen]');
  await chatWorkspace.locator('.v2-header__control--chat .v2-header__badge').filter({hasText:/^5$/}).waitFor();
  await chatWorkspace.locator('[data-v2-workspace-chat]').click();
  await chatScreen.locator('[data-chat-thread]').nth(4).waitFor({state:'visible'});
  await chatScreen.locator('[data-chat-thread]').first().locator('.list-entry__right small').filter({hasText:/^2$/}).waitFor();
  assert.ok(await chatScreen.locator('[data-chat-thread]').first().locator('.list-entry__right small').evaluate(el=>{const s=getComputedStyle(el),b=el.getBoundingClientRect();return b.width===b.height&&parseFloat(s.borderRadius)>=9&&s.color==='rgb(255, 255, 255)';}),'Unread counter is a single red circle with a number');
  assert.match(await chatScreen.locator('[data-chat-thread]').first().textContent(),/Поддержка/);
  assert.equal(supportReads.length,0,'Listing support is non-mutating');
  assert.equal(legacyNoticeReads,0,'Technical notice retained for support, not auto-acknowledged');
  assert.equal(await chatScreen.locator('[data-v2-z], [data-v2-z-layer]').count(),0);
  assert.equal(await chatScreen.locator('h1').textContent(),'Чат');
  assert.equal(await chatWorkspace.evaluate(node=>node.inert),true);

  assert.equal(await chatScreen.locator('[data-chat-thread]').count(),5,'Official support plus exact history and all local contacts, account deduplication');
  assert.equal(await chatScreen.locator('[data-chat-contacts],[data-chat-create]').count(),0,'No duplicate contact picker');
  const chatToolbar=chatScreen.locator('.professional-chat-toolbar');
  const toolbarGeometry=await chatToolbar.evaluate(node=>{
    const [search,filter,sort]=[...node.children].map(el=>el.getBoundingClientRect());
    const style=getComputedStyle(node.firstElementChild),center=r=>r.top+r.height/2;
    return {inline:search.right<=filter.left&&filter.right<=sort.left,
      aligned:Math.abs(center(search)-center(filter))<2&&Math.abs(center(filter)-center(sort))<2,
      color:style.backgroundColor,radius:parseFloat(style.borderRadius),rects:[search.toJSON(),filter.toJSON(),sort.toJSON()]};
  });
  assert.ok(toolbarGeometry.inline&&toolbarGeometry.aligned&&toolbarGeometry.color==='rgb(255, 255, 255)'&&toolbarGeometry.radius>=10,JSON.stringify(toolbarGeometry));
  for(const control of ['[data-chat-back]','[data-chat-settings]','[data-chat-filter]','[data-chat-sort]'])
    assert.equal(await chatScreen.locator(control).evaluate(el=>getComputedStyle(el).color),'rgb(224, 214, 214)');
  const chatMenu=chatPhone.locator('.ui-action-dropdown[role="menu"]');
  const pick=async (control,label)=>{
    await chatScreen.locator(control).click();
    await chatMenu.waitFor({state:'visible'});
    await chatMenu.getByText(label,{exact:true}).click();
    await chatMenu.waitFor({state:'detached'});
  };
  assert.equal(await chatScreen.locator('[data-chat-settings] svg circle').count(),3,'Shared ellipsis, not account settings');
  await chatScreen.locator('[data-chat-settings]').click();
  await chatMenu.waitFor({state:'visible'});
  assert.deepEqual(await chatMenu.getByRole('menuitem').allTextContents(),['Рассылка','Группы людей','Шаблоны сообщений']);
  await chatMenu.getByRole('menuitem',{name:'Рассылка'}).click();
  await chatScreen.locator('[data-recipient-many]').waitFor({state:'visible'});
  assert.equal(await chatScreen.locator('[data-recipient-one]').count(),0);
  await chatScreen.locator('[data-v2-layer]').evaluate(el=>el.v2Close());
  await pick('[data-chat-filter]','Непрочитанные');
  assert.equal(await chatScreen.locator('[data-chat-thread]:visible').count(),3);
  await pick('[data-chat-filter]','Чат');
  await pick('[data-chat-filter]','За 24 часа');
  assert.equal(await chatScreen.locator('[data-chat-thread]:visible').count(),2);
  await pick('[data-chat-sort]','Имя: от Я до А');
  assert.equal(await chatScreen.locator('[data-chat-thread]:visible').count(),2,'Changing sort retains combined filters');
  await pick('[data-chat-filter]','Все контакты');
  await pick('[data-chat-filter]','Все каналы');
  await pick('[data-chat-filter]','За всё время');
  assert.equal(await chatScreen.locator('[data-chat-thread]:visible').count(),5);
  assert.match(await chatScreen.locator('[data-chat-thread]:visible').first().textContent(),/Поддержка/,'Official row stays first after sorting');
  const chatSearch=chatScreen.locator('[name="chatThreadSearch"]');
  await chatSearch.fill('Анна');
  assert.equal(await chatScreen.locator('[data-chat-thread]:visible').count(),1);
  await chatScreen.locator('[data-chat-thread]:visible').click();
  await chatScreen.locator('[data-message-composer]').waitFor({state:'visible'});
  assert.equal(await chatScreen.locator('[name="messageChannel"]').inputValue(),'EMAIL','No invented native channel for contact without account');
  assert.equal(await chatScreen.locator('.professional-chat-avatar').count(),0,'No invented profile photo');
  await chatScreen.locator('[data-chat-back]').click();
  await chatScreen.locator('[data-chat-thread]').first().waitFor({state:'attached'});
  assert.equal(await chatSearch.inputValue(),'Анна','List query survives thread Back');
  await chatSearch.fill('');
  // History and support summary resolve independently; measure only the connected row after redraw.
  await chatPhone.waitForFunction(()=>{
    const row=[...document.querySelectorAll('[data-professional-chat-screen] [data-chat-thread]')].find(el=>el.textContent.includes('Тестовый контакт'));
    const node=row?.querySelector('.list-entry__text small');
    if(!node?.isConnected||!node.clientHeight)return false;
    const style=getComputedStyle(node);
    return style.whiteSpace==='nowrap'&&style.textOverflow==='ellipsis'&&style.overflow==='hidden';
  });
  const previewStyle=await chatPhone.evaluate(()=>{
    const node=[...document.querySelectorAll('[data-professional-chat-screen] [data-chat-thread]')].find(el=>el.textContent.includes('Тестовый контакт')).querySelector('.list-entry__text small');
    const style=getComputedStyle(node);return {whiteSpace:style.whiteSpace,textOverflow:style.textOverflow,overflow:style.overflow,row:node.closest('[data-chat-thread]').className,height:node.clientHeight,scrollWidth:node.scrollWidth,clientWidth:node.clientWidth};
  });
  assert.equal(previewStyle.whiteSpace,'nowrap',JSON.stringify(previewStyle));
  assert.equal(previewStyle.textOverflow,'ellipsis',JSON.stringify(previewStyle));
  assert.equal(previewStyle.overflow,'hidden',JSON.stringify(previewStyle));
  let releaseHistory,releaseChannels;
  chatHistoryGate=new Promise(resolve=>{releaseHistory=resolve;});
  chatChannelGate=new Promise(resolve=>{releaseChannels=resolve;});
  await chatScreen.locator('[data-chat-thread]').filter({hasText:'Тестовый контакт'}).click();
  await chatScreen.locator('.professional-chat-body--thread [data-chat-log]').waitFor({state:'visible'});
  assert.equal(await chatScreen.getByText('Получаем переписку.',{exact:true}).count(),0);
  assert.ok(await chatScreen.locator('[data-message-send]').isDisabled(),'Composer cannot send until channel resolution');
  releaseHistory();
  await chatScreen.locator('[data-message-id="smoke-chat-message"]').waitFor({state:'visible'});
  assert.ok(await chatScreen.locator('[data-message-send]').isDisabled(),'History does not wait for the slow channel list');
  releaseChannels();
  assert.equal(await chatScreen.locator('[name="messageChannel"]').inputValue(),'PUSH');
  assert.equal(await chatScreen.locator('.professional-chat-avatar').getAttribute('src'),chatPerson.photo);
  assert.ok(await chatScreen.locator('h1').evaluate(el=>{const s=getComputedStyle(el);return s.whiteSpace==='nowrap'&&s.fontSize==='18px';}));
  assert.equal(await chatScreen.locator('[data-chat-settings]').count(),0,'No global menu inside personal conversation');
  const switcher=chatScreen.locator('[data-chat-channel-header]>.segment-control');
  assert.ok(await switcher.evaluate(el=>{const style=getComputedStyle(el);return style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.borderColor==='rgb(224, 214, 214)'&&style.borderTopWidth==='1px'&&getComputedStyle(el.querySelector('.is-active')).backgroundColor==='rgb(224, 214, 214)';}));
  await switcher.getByRole('button',{name:'Email',exact:true}).click();
  assert.equal(await chatScreen.locator('[name="messageChannel"]').inputValue(),'EMAIL');
  assert.equal(await switcher.getByRole('button',{name:'Email',exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(224, 214, 214)');
  assert.ok(await chatScreen.locator('.professional-chat-body--thread').evaluate(el=>{const s=getComputedStyle(el);return s.borderTopLeftRadius===s.borderBottomLeftRadius&&s.borderTopRightRadius===s.borderBottomRightRadius&&parseFloat(s.borderBottomLeftRadius)>0;}));
  assert.equal(await chatScreen.locator('[data-message-attachment] svg').count(),1);
  const threadSearch=chatScreen.locator('[data-chat-thread-search]');
  await threadSearch.waitFor({state:'hidden'});
  await chatScreen.locator('[data-chat-find]').click();
  assert.ok(await threadSearch.evaluate(el=>!el.closest('.professional-chat-body')&&el.previousElementSibling.matches('[data-chat-channel-header]')));
  await threadSearch.getByRole('searchbox').fill('Архив');
  await chatScreen.getByText('Архивное сообщение',{exact:true}).waitFor();
  await threadSearch.getByRole('searchbox').fill('Не существует');
  await chatScreen.getByText('Ничего не найдено',{exact:true}).waitFor();
  await chatScreen.locator('[data-message-composer] textarea').click();
  await threadSearch.waitFor({state:'hidden'});
  await chatScreen.locator('[data-message-id="smoke-chat-message"]').waitFor();
  await switcher.getByRole('button',{name:'Чат',exact:true}).click();
  const chatInput=chatScreen.locator('[data-message-composer] textarea');
  await chatInput.fill('Быстрая отправка');
  await chatInput.evaluate(el=>{
    Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:1});
    Object.defineProperty(window.visualViewport,'height',{configurable:true,value:500});
    el.focus({preventScroll:true});window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await chatPhone.waitForFunction(()=>{
    const form=document.querySelector('[data-professional-chat-screen] [data-message-composer]');
    return document.documentElement.classList.contains('keyboard-open')&&form.getBoundingClientRect().bottom<=window.visualViewport.height+1&&form.querySelector('textarea').getBoundingClientRect().top>=0;
  });
  let releaseSend;chatSendGate=new Promise(resolve=>{releaseSend=resolve;});
  await chatScreen.locator('[data-message-send]').click();
  await chatScreen.locator('[data-message-id="pending-send"]').waitFor({state:'visible'});
  assert.equal(await chatInput.inputValue(),'');
  assert.equal(await chatScreen.locator('[data-message-id="pending-send"] [aria-label="Отправляется"]').count(),1);
  releaseSend();
  await chatScreen.locator('[data-message-id="chat-sent-ack"]').waitFor({state:'visible'});
  assert.equal(await chatScreen.locator('[data-message-id="pending-send"]').count(),0);
  assert.equal(await chatScreen.locator('[name="messageChannel"]').inputValue(),'PUSH');
  await chatInput.evaluate(el=>{el.blur();delete navigator.maxTouchPoints;delete window.visualViewport.height;window.visualViewport.dispatchEvent(new Event('resize'));});
  await chatPhone.waitForFunction(()=>!document.documentElement.classList.contains('keyboard-open'));
  await chatScreen.locator('[data-chat-find]').click();
  await threadSearch.getByRole('searchbox').fill('Архив');
  await chatScreen.getByText('Архивное сообщение',{exact:true}).waitFor();
  await chatScreen.locator('[data-chat-back]').click();
  await chatScreen.locator('[data-chat-thread]').first().waitFor({state:'visible'});
  assert.equal(supportReads.length,0,'Client thread/search cannot read official support');
  const supportReadAck=chatPhone.waitForResponse(response=>response.url().includes('/platform-support/read')&&response.ok());
  await chatScreen.getByRole('button',{name:'Открыть диалог Поддержка',exact:true}).click();
  await chatScreen.locator('[data-message-id="support-reply-1"]').waitFor({state:'visible'});
  await supportReadAck;
  assert.equal(await chatScreen.locator('h1').textContent(),'Поддержка');
  assert.equal(await chatScreen.locator('[data-message-id="smoke-chat-message"],[name="messageChannel"]').count(),0);
  assert.deepEqual(supportReads,[['notice:technical-1','support-reply-1']]);
  assert.equal(await chatScreen.locator('[data-message-id="notice:technical-1"].message-bubble--system').count(),1);
  assert.equal(await chatScreen.locator('[data-platform-notice-modal]').count(),0);
  await chatScreen.locator('[data-chat-find]').click();
  await threadSearch.getByRole('searchbox').fill('Архив поддержки');
  await chatScreen.getByText('Архив поддержки',{exact:true}).waitFor();
  assert.equal(supportReads.length,1,'Searching older support does not acknowledge search results');
  await chatScreen.locator('[data-message-composer] textarea').fill('Снимок ошибки платформы');
  await chatScreen.locator('[data-message-composer] textarea').click();
  await threadSearch.waitFor({state:'hidden'});
  assert.equal(await chatScreen.locator('[data-message-attachment-input]').getAttribute('accept'),'image/png,image/jpeg,image/webp,image/gif,application/pdf,video/mp4,video/quicktime,video/webm');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0c0AAAAASUVORK5CYII=','base64');
  await chatScreen.locator('[data-message-attachment-input]').setInputFiles({name:'error.png',mimeType:'image/png',buffer:png});
  await chatScreen.getByText('error.png',{exact:true}).waitFor();
  const supportSendAck=chatPhone.waitForResponse(response=>response.url().includes('/platform-support/messages')&&response.request().method()==='POST'&&response.ok());
  await chatScreen.locator('[data-message-send]').click();
  await supportSendAck;
  await chatScreen.locator('[data-message-id="support-sent"] .message-bubble__body').waitFor();
  assert.equal(await chatScreen.locator('[data-message-id="support-sent"].message-bubble--outgoing').count(),1);
  assert.equal(supportPosts.length,1);
  assert.equal(supportPosts[0].body,'Снимок ошибки платформы');
  assert.equal(supportPosts[0].attachments[0].dataUrl,'data:image/png;base64,'+png.toString('base64'));
  await chatScreen.locator('[data-chat-back]').click();
  await chatScreen.getByRole('button',{name:'Открыть диалог Поддержка',exact:true}).getByText('Снимок ошибки платформы',{exact:true}).waitFor();
  assert.equal(await chatScreen.getByRole('button',{name:'Открыть диалог Поддержка',exact:true}).locator('.list-entry__right small').count(),0);
  assert.equal(legacyNoticeReads,0,'Support notice is acknowledged only through its exact original ID');
  await chatWorkspace.locator('.v2-header__control--chat .v2-header__badge').filter({hasText:/^3$/}).waitFor();
  await chatScreen.locator('[data-chat-back]').click();
  await chatScreen.waitFor({state:'detached'});
  assert.equal(await chatWorkspace.evaluate(node=>node.inert),false);
  await chatPhone.evaluate(()=>{location.hash='people';});
  const contact=chatWorkspace.locator('[data-person="smoke-chat-person"]');
  await contact.waitFor({state:'visible'});
  await chatWorkspace.locator('[data-people-desktop-sort]').click();
  await chatPhone.locator('[data-people-sort-choice="emailPending"]').click();
  await chatPhone.waitForFunction(()=>document.querySelector('[data-people-list-host] [data-person]')?.dataset.person==='smoke-chat-person');
  await chatWorkspace.locator('[data-people-desktop-filter]').click();
  const emailFilters=chatPhone.locator('[data-people-filter-fields]');
  await emailFilters.locator('[name="peopleNoEmailFilter"]').locator('..').locator('[data-ui-select-trigger]').click();
  await chatPhone.locator('[data-ui-selector] [data-ui-select-option][data-value="pending"]').click();
  await chatPhone.locator('[data-people-filter-action]').click();
  await chatPhone.waitForFunction(()=>document.querySelectorAll('[data-people-list-host] [data-person]').length===1);
  assert.equal(await chatWorkspace.locator('[data-people-list-host] [data-person]').first().getAttribute('data-person'),'smoke-chat-person');
  await contact.click();
  const contactCard=chatWorkspace.locator('[data-v2-z-layer].people-overview-layer');
  await contactCard.locator('[data-person-card]').waitFor({state:'visible'});
  assert.equal(await contactCard.locator('[data-person-email-verification-send]').count(),0,'No duplicate confirmation action in overview/footer');
  await contactCard.locator('[data-person-card]').click();
  const verificationEditor=chatPhone.locator('.people-edit-q').last();
  const verificationButton=verificationEditor.locator('[data-person-email-verification-send]');
  await verificationButton.waitFor({state:'visible'});
  assert.equal(verificationPosts,0,'Opening the card never sends mail');
  await verificationButton.scrollIntoViewIfNeeded();
  const verificationGeometry=await verificationButton.evaluate(el=>{
    const row=el.closest('[data-person-email-verification]').previousElementSibling;
    const field=row?.querySelector('input[name="emails"]')?.getBoundingClientRect();
    const rect=el.getBoundingClientRect();
    return {field:field?.toJSON(),rect:rect.toJSON(),window:window.innerWidth,margin:getComputedStyle(el).marginInline,
      footer:Boolean(el.closest('.modal-actions')),ok:Boolean(field&&rect.top>=field.bottom-1&&Math.abs(rect.right-field.right)<2&&rect.width<180&&!el.closest('.modal-actions')&&rect.right<=window.innerWidth)};
  });
  assert.ok(verificationGeometry.ok,'Confirmation action is compact, directly under the Email at the right, outside the fixed footer: '+JSON.stringify(verificationGeometry));
  const actualEmail=verificationEditor.locator('input[name="emails"]').first();
  await actualEmail.fill('other@example.invalid');
  await verificationButton.waitFor({state:'hidden'});
  await actualEmail.fill('client@example.invalid');
  await verificationButton.waitFor({state:'visible'});
  await verificationButton.click();
  await verificationEditor.locator('[data-person-email-verification-status]').filter({hasText:'Письмо отправлено'}).waitFor();
  assert.equal(verificationPosts,1);
  assert.equal(await verificationButton.isVisible(),false);
  assert.equal(await verificationEditor.locator('[data-person-q-save]:visible').count(),0,'Confirmation never makes the contact dirty');
  await verificationEditor.evaluate(node=>node.closest('[data-v2-layer]')?.v2Close?.());
  await verificationEditor.waitFor({state:'detached'});
  console.log('PASS: registered email only; compact action below Email, no fixed footer, one explicit POST');
  await chatWorkspace.locator('[data-v2-workspace-chat]').click();
  await chatScreen.locator('[data-message-composer]').waitFor({state:'visible'});
  await chatScreen.locator('[data-chat-thread-search]').waitFor({state:'hidden'});
  assert.equal(await chatScreen.locator('[data-chat-thread-search] input').inputValue(),'');
  await chatScreen.locator('[data-chat-back]').click();
  await chatScreen.waitFor({state:'detached'});
  await contactCard.waitFor({state:'visible'});
  assert.equal(await chatWorkspace.evaluate(node=>node.inert),false);
  console.log('PASS: Professional messenger H list, one-line preview, channel selection and direct-contact Back preserve the original surface');
  await chatPhone.close();

  chatRows.push(...Array.from({length:40},(_,i)=>({id:'extra-'+i,threadKey:'account:extra-'+i,display:'Длинный список '+i,channel:'EMAIL',body:'Письмо',createdAt:new Date(Date.now()-86400000-i*60000).toISOString(),unreadCount:0})));
  const chatDesktop=await browser.newPage({serviceWorkers:'block',viewport:{width:1280,height:900}});
  await installLocalUuid(chatDesktop);
  await chatDesktop.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await chatDesktop.route('**/*',chatRoute);
  chatDesktop.on('pageerror',e=>errors.push(e.message));
  await chatDesktop.goto(target,{waitUntil:'domcontentloaded'});
  await chatDesktop.locator('[data-journal-view]').first().waitFor({state:'visible',timeout:20000});
  await chatDesktop.locator('.v2-app--workspace [data-v2-workspace-chat]').click();
  const wideChat=chatDesktop.locator('[data-professional-chat-screen]');
  await wideChat.locator('[data-chat-thread]').first().waitFor({state:'visible'});
  assert.ok(await wideChat.locator('.professional-chat-toolbar').evaluate(node=>{
    const [search,filter,sort]=[...node.children].map(el=>el.getBoundingClientRect());
    return search.right<=filter.left&&filter.right<=sort.left&&Math.abs((search.top+search.height/2)-(sort.top+sort.height/2))<2;
  }));
  const longList=wideChat.locator('[data-chat-thread-list]');
  await wideChat.locator('[data-chat-thread]').nth(44).waitFor({state:'attached'});
  const fixedBefore=await wideChat.locator('.professional-chat-toolbar').boundingBox();
  await longList.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.ok(await longList.evaluate(el=>el.scrollTop>0),'Long contact list scrolls');
  assert.equal(await wideChat.locator('.professional-chat-body--list').evaluate(el=>el.scrollTop),0,'Only contact list scrolls');
  assert.equal((await wideChat.locator('.professional-chat-toolbar').boundingBox()).y,fixedBefore.y,'Search/filter/sort remain fixed');
  await wideChat.locator('[data-chat-settings]').click();
  await chatDesktop.locator('.ui-action-dropdown[role="menu"]').waitFor({state:'visible'});
  await chatDesktop.close();
  // Support is an authenticated platform action, not the client chat readiness.
  clientChatAllowed=false;const clientListsBefore=clientListReads;
  const restricted=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await installLocalUuid(restricted);
  await restricted.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await restricted.route('**/*',chatRoute);
  restricted.on('pageerror',e=>errors.push(e.message));
  const supportLink=new URL(target);supportLink.searchParams.set('support','1');
  await restricted.goto(supportLink.toString(),{waitUntil:'domcontentloaded'});
  const restrictedChat=restricted.locator('[data-platform-support-active]');
  try {await restrictedChat.getByRole('heading',{name:'Поддержка'}).waitFor();}
  catch(error){console.error('Support deep-link entry diagnostics',await restricted.evaluate(()=>({url:location.href,heading:document.querySelector('h1')?.textContent,app:document.querySelector('#app')?.innerText.slice(0,800),screens:[...document.querySelectorAll('[data-professional-chat-screen]')].map(el=>el.outerHTML.slice(0,500))})));throw error;}
  await restrictedChat.locator('[data-message-id="support-sent"]').waitFor();
  assert.equal(await restricted.locator('[data-v2-workspace-chat]').count(),0);
  assert.equal(await restricted.evaluate(()=>new URL(location.href).searchParams.has('support')),false);
  await restrictedChat.locator('[data-chat-back]').click();
  await restricted.locator('[data-v2-workspace-support]').click();
  await restrictedChat.getByRole('heading',{name:'Поддержка'}).waitFor();
  assert.equal(clientListReads,clientListsBefore,'NOT_READY client chat never opens its contact list');
  await restricted.close();
  chatAccess='SUSPENDED';
  const suspended=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await installLocalUuid(suspended);await suspended.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await suspended.route('**/*',chatRoute);suspended.on('pageerror',e=>errors.push(e.message));
  await suspended.goto(target,{waitUntil:'domcontentloaded'});
  await suspended.locator('[data-v2-workspace-support]').click();
  await suspended.locator('[data-platform-support-active]').getByRole('heading',{name:'Поддержка'}).waitFor();
  await suspended.locator('[data-platform-support-active] [data-chat-back]').click();
  await suspended.getByText('Рабочее пространство временно недоступно',{exact:true}).waitFor();
  assert.equal(clientListReads,clientListsBefore);
  await suspended.close();
  chatAccess='ACTIVE';expiredDemo=true;
  const trial=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await installLocalUuid(trial);await trial.addInitScript(()=>localStorage.setItem('va-tools.auth.token','preview-smoke-synthetic-token'));
  await trial.route('**/*',chatRoute);trial.on('pageerror',e=>errors.push(e.message));
  await trial.goto(target,{waitUntil:'domcontentloaded'});
  await trial.locator('[data-commercial-support]').click();
  await trial.locator('[data-platform-support-active]').getByRole('heading',{name:'Поддержка'}).waitFor();
  await trial.locator('[data-platform-support-active] [data-chat-back]').click();
  await trial.locator('[data-commercial-support]').waitFor({state:'visible'});
  assert.equal(await trial.locator('[data-modal-close]:visible').count(),0,'Returning from Support restores required tariff prompt');
  assert.equal(clientListReads,clientListsBefore);
  await trial.close();
  console.log('PASS: Official support exact native send and screenshot, scoped read/search, pinned contact, restricted and suspended access, push link preserves client readiness');
  console.log('PASS: Messenger all known contacts, no plus, pink search/filter/sort controls, connected filters and anchored menu on both widths');
  assert.equal(errors.length,0,errors.join('\n'));
} finally {await browser.close();}

