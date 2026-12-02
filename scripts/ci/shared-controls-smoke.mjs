import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { field, phoneInput, textareaField } from '../../ui/inputs/index.js';
import { select } from '../../ui/selectors/index.js';
import { calendar, datePicker } from '../../ui/calendar/index.js';
import { linkTypeOptions } from '../../ui/links/index.js';
import { viewNavigation } from '../../ui/view-navigation/view-navigation.js';
import { button,compactButton,DATA_EXCHANGE_ICON,VIEW_ICON } from '../../ui/buttons/index.js';
import { compactCheck, checkList } from '../../ui/selection/check-list.js';
import { notificationSettings } from '../../ui/settings/index.js';

const read = path => readFileSync(path, 'utf8');
const styles = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]);
styles.push('ui/booking/booking.css');
const css = [...new Set(styles)].map(read).join('\n');
const option = [{value:'a',label:'A'}];
const inputMarkup = field({name:'name',label:'Имя',value:'Анна'});
const selectMarkup = select({name:'value',label:'Выбор',value:'a',options:option});
const normal = '<div data-test="standard">'+inputMarkup+selectMarkup+phoneInput({value:'+79991234567'})+textareaField({name:'note'})+'</div>';
const auth = '<div class="shared-login-form">'+field({name:'login'})+'</div>';
const booking = '<div class="booking-account">'+field({name:'guest'})+select({name:'guestChoice',value:'a',options:option})+'</div>';
const narrow = '<div class="inventory-editor-measure__control" style="width:120px">'+select({name:'unit',value:'a',options:option})+field({name:'amount',type:'number'})+'</div>';
const checks = '<div data-test="compact">'+compactCheck({label:'Выбрать',checked:true})+'</div>'
  + '<div data-inventory-audit-criteria><div class="field-inline-label">'+compactCheck({checked:true,aria:'Выбрать позицию'})+'<strong>Товар</strong></div></div>'
  + '<div data-inventory-order-review><div class="field-inline-label">'+compactCheck({checked:true,aria:'Выбрать заказ'})+'<strong>Товар</strong></div></div>'
  + checkList([{value:'a',label:'Позиция',checked:true}])
  + notificationSettings([{label:'Email',checked:true,data:'data-email-test'},{label:'Push',disabled:true,data:'data-push-test'}]);
// Inventory of direct checkbox markup outside the shared renderer.
// Report remaining cases instead of silently claiming that all feature paths
// use the component; they must be reviewed before accepting the release.
const files = execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(path=>/\.(js|html)$/.test(path)&&!path.startsWith('scripts/')&&path!=='ui/selection/check-list.js');
const directChecks=[];
for(const path of files){
  const source=read(path);
  const raw = [...source.matchAll(/<input\b[^>]{0,500}\btype\s*=\s*["']checkbox["']/gi)];
  for(const hit of raw) directChecks.push(path+':'+source.slice(0,hit.index).split('\n').length);
}

assert.deepEqual(directChecks, [], 'All checkboxes must use Shared UI');
const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  await page.setContent('<style>'+css+'</style><main style="width:350px">'+normal+auth+booking+narrow+checks+'</main>');
  const metrics = await page.locator('input:not([type=hidden]):not([type=checkbox]),.ui-select__control').evaluateAll(nodes=>nodes.filter(n=>n.getBoundingClientRect().width>0).map(n=>({name:n.name||n.textContent,selector:n.matches('.ui-select__control'),height:n.getBoundingClientRect().height,radius:getComputedStyle(n).borderRadius,font:getComputedStyle(n).fontSize})));
  assert.ok(metrics.length>=9, JSON.stringify(metrics));
  for (const m of metrics) {
    assert.equal(m.height,m.selector?36:46,JSON.stringify(m));
    assert.equal(m.radius,m.selector?'10px':'0px',JSON.stringify(m));
    assert.equal(m.font,'16px',JSON.stringify(m));
  }
  // Check real field factory, selector search markup, and Desktop/Mobile cascade.
  for (const viewport of [{width:390,height:844},{width:1280,height:800}]) {
    await page.setViewportSize(viewport);
    await page.evaluate(markup=>{
      document.querySelector('[data-test-search]')?.remove();
      document.body.insertAdjacentHTML('beforeend',markup);
    }, '<div data-test-search class="v2-app v2-app--workspace"><div class="people-search ui-search-field">'+field({name:'mobileSearch',type:'search'})+'</div><div class="people-desktop-tools">'+field({name:'desktopSearch',type:'search'})+'</div><div class="ui-selector__search-wrap"><input class="ui-selector__search" type="search" data-ui-selector-search></div>'+field({name:'ordinaryField'})+'</div>');
    const searchMetrics=await page.locator('[data-test-search] input[type="search"]').evaluateAll(nodes=>nodes.map(n=>({h:n.getBoundingClientRect().height,r:getComputedStyle(n).borderRadius,min:getComputedStyle(n).minHeight,max:getComputedStyle(n).maxHeight})));
    assert.equal(searchMetrics.length,3);
    for (const m of searchMetrics) assert.deepEqual(m,{h:36,r:'10px',min:'36px',max:'36px'});
    const selectorContexts=['','people-filter-popup','desktop-appearance-q','people-overview-toolbar','service-consumables-q','inventory-transfer-selectors'];
    await page.evaluate(markup=>{document.querySelector('[data-test-select-geometry]')?.remove();document.body.insertAdjacentHTML('beforeend',markup);},'<div data-test-select-geometry class="v2-app v2-app--workspace">'+selectorContexts.map(c=>'<div class="'+c+'">'+selectMarkup+'</div>').join('')+'<div data-inventory-company-list><div class="stock-inline-cell">'+selectMarkup+'</div></div><div data-people-list-host><div class="stock-inline-cell">'+selectMarkup+'</div></div></div>');
    const selectorMetrics=await page.locator('[data-test-select-geometry] .ui-select__control').evaluateAll(nodes=>nodes.map(n=>({h:n.getBoundingClientRect().height,r:getComputedStyle(n).borderRadius,min:getComputedStyle(n).minHeight,max:getComputedStyle(n).maxHeight})));
    assert.equal(selectorMetrics.length,8);for(const m of selectorMetrics)assert.deepEqual(m,{h:36,r:'10px',min:'36px',max:'36px'});
    await page.locator('[data-test-select-geometry]').evaluate(n=>n.remove());
    const plain=await page.locator('[data-test-search] input[name="ordinaryField"]').evaluate(n=>({h:n.getBoundingClientRect().height,r:getComputedStyle(n).borderRadius}));
    assert.deepEqual(plain,{h:46,r:'0px'});
  }
  await page.setViewportSize({width:1280,height:800});
  const inlineMarkup='<div data-test-people-inline class="v2-app v2-app--workspace"><div data-people-list-host data-people-table-editing><div class="stock-inline-cell" style="width:300px"><div class="people-inline-link">'+select({name:'type',value:'Instagram',options:['Instagram','Facebook']})+field({name:'url',value:'example'})+'<span class="people-table-extra">Доп. ссылки</span></div></div></div></div>';
  await page.evaluate(markup=>document.body.insertAdjacentHTML('beforeend',markup),inlineMarkup);
  const inlineMetric=await page.locator('[data-test-people-inline]').evaluate(host=>{
    const ctrl=host.querySelector('.ui-select__control'),field=host.querySelector('input:not([type=hidden])'),grid=host.querySelector('.people-inline-link');
    return {selector:ctrl.getBoundingClientRect().height,radius:getComputedStyle(ctrl).borderRadius,field:field.getBoundingClientRect().height,grid:grid.getBoundingClientRect().height};
  });
  assert.deepEqual(inlineMetric,{selector:36,radius:'10px',field:24,grid:36});
  const dirtyLinkMetrics=await page.locator('[data-test-people-inline]').evaluate(host=>{
    const cell=host.querySelector('.stock-inline-cell'),ctrl=cell.querySelector('.ui-select__control'),field=cell.querySelector('input:not([type=hidden])');
    const measure=n=>({border:getComputedStyle(n).borderTopColor,height:n.getBoundingClientRect().height});
    const before=[measure(ctrl),measure(field)];
    cell.setAttribute('data-people-link-url-dirty','');
    const urlOnly=[measure(ctrl),measure(field)];
    cell.setAttribute('data-people-link-type-dirty','');
    const both=[measure(ctrl),measure(field)];
    cell.removeAttribute('data-people-link-url-dirty');cell.removeAttribute('data-people-link-type-dirty');
    const reverted=[measure(ctrl),measure(field)];
    return {before,urlOnly,both,reverted};
  });
  assert.equal(dirtyLinkMetrics.urlOnly[0].border,dirtyLinkMetrics.before[0].border);
  assert.equal(dirtyLinkMetrics.urlOnly[1].border,'rgb(17, 17, 17)');
  assert.equal(dirtyLinkMetrics.both[0].border,'rgb(17, 17, 17)');
  assert.equal(dirtyLinkMetrics.both[1].border,'rgb(17, 17, 17)');
  assert.deepEqual(dirtyLinkMetrics.both.map(x=>x.height),dirtyLinkMetrics.before.map(x=>x.height));
  assert.deepEqual(dirtyLinkMetrics.reverted,dirtyLinkMetrics.before);
  await page.locator('[data-test-people-inline]').evaluate(n=>n.remove());
  const dateFixture='<div data-test-date-picker class="v2-app v2-app--workspace" style="width:320px"><div class="calendar-picker-content"><div data-date-picker-year>'+select({name:'y',value:'1980',options:['1980']})+select({name:'m',value:'Май',options:['Май']})+'</div>'+calendar({compact:true,month:new Date(1980,4,1)})+'<div class="calendar-picker-actions">'+button('Очистить',{variant:'secondary'})+'</div></div>'+calendar({month:new Date(1980,4,1),renderDateContent:()=> 'Данные'})+datePicker({name:'birthDate',value:'05-20',anchored:true,allowLegacyMonthDay:true})+'</div>';
  await page.evaluate(markup=>document.body.insertAdjacentHTML('beforeend',markup),dateFixture);
  const dateMetrics=await page.locator('[data-test-date-picker]').evaluate(host=>{
    const rect=n=>n.getBoundingClientRect();
    const day=host.querySelector('[data-calendar-compact] .calendar__date'),work=host.querySelector('.calendar:not([data-calendar-compact]) .calendar__date'),clear=host.querySelector('.calendar-picker-actions>.ui-button'),container=host.querySelector('.calendar-picker-content');
    return {day:rect(day).height,work:rect(work).height,clear:rect(clear).height,gap:getComputedStyle(container).gap,legacy:host.querySelector('[name="birthDate"]').value,anchor:host.querySelector('[data-date-picker-open]').dataset.v2AnchorWidth};
  });
  assert.equal(dateMetrics.day,36);assert.ok(dateMetrics.work>dateMetrics.day);assert.equal(dateMetrics.clear,36);assert.equal(dateMetrics.gap,'12px');assert.equal(dateMetrics.legacy,'05-20');assert.equal(dateMetrics.anchor,'320');
  await page.locator('[data-test-date-picker]').evaluate(n=>n.remove());
  const tagFixture='<div data-test-tags-picker class="people-sort-popup people-tags-picker" style="width:280px"><div class="people-tags-picker-content"><div class="sort-grouping-options">'+['Постоянный','Новый','VIP'].map(label=>compactCheck({label})).join('')+'</div>'+button('Применить')+'</div></div>';
  await page.evaluate(markup=>document.body.insertAdjacentHTML('beforeend',markup),tagFixture);
  const tagMetrics=await page.locator('[data-test-tags-picker]').evaluate(host=>{
    const rows=[...host.querySelectorAll('.ui-compact-check')].map(n=>n.getBoundingClientRect());const apply=host.querySelector('.ui-button').getBoundingClientRect();
    return {vertical:rows.every((r,i)=>!i||r.top>=rows[i-1].bottom),gap:apply.top-rows.at(-1).bottom,height:apply.height};
  });
  assert.equal(tagMetrics.vertical,true);assert.ok(tagMetrics.gap>=12);assert.equal(tagMetrics.height,36);
  await page.locator('[data-test-tags-picker]').evaluate(n=>n.remove());
  const linkOptions=linkTypeOptions({table:true});
  assert.equal(linkOptions.find(o=>o.value==='Instagram').displayLabel,'in');
  assert.equal(linkOptions.find(o=>o.value==='YouTube').displayLabel,'YT');
  assert.equal(linkOptions.find(o=>o.value==='Facebook').label,'Facebook');
  // Actual shared navigation in normal, Journal Desktop and list Desktop contexts.
  const navigation=viewNavigation({views:[{id:'day',label:'День'},{id:'month',label:'Месяц'},{id:'list',label:'Список'}],activeView:'day'});
  for (const viewport of [{width:390,height:844},{width:1280,height:800}]) {
    await page.setViewportSize(viewport);
    await page.evaluate(markup=>{
      document.querySelector('[data-test-segment]')?.remove();
      document.body.insertAdjacentHTML('beforeend',markup);
    }, '<div data-test-segment class="v2-app v2-app--workspace" data-v2-desktop-surface="list"><div>'+navigation+'</div><div class="v2-journal-desktop-toolbar">'+navigation+'</div><div class="v2-desktop-tool-context">'+navigation+'</div></div>');
    const dimensions=await page.locator('[data-test-segment] .segment-control').evaluateAll(nodes=>nodes.map(n=>({outer:n.getBoundingClientRect().height,inner:[...n.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height),radius:getComputedStyle(n).borderRadius})));
    assert.equal(dimensions.length,3);
    for (const m of dimensions) assert.deepEqual(m,{outer:36,inner:[28,28,28],radius:'10px'});
  }
  await page.locator('[data-test-segment]').evaluate(n=>n.remove());
  await page.locator('[data-test-search]').evaluate(n=>n.remove());
  // Shared mobile Z toolbar: primary actions first, compact query tools inline.
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    const toolbar='<div data-test-mobile-tools style="width:'+(width-60)+'px" class="ui-header-action-stack"><div class="ui-header-actions">'+button(DATA_EXCHANGE_ICON,{variant:'secondary',aria:'Excel'})+button(VIEW_ICON,{variant:'secondary',aria:'Вид'})+button('+',{aria:'Добавить'})+'</div><div class="ui-header-query"><div class="ui-search-field">'+field({name:'toolbarSearch',type:'search'})+'</div>'+compactButton({kind:'filter'})+compactButton({kind:'sort'})+'</div></div>';
    await page.evaluate(markup=>{document.querySelector('[data-test-mobile-tools]')?.remove();document.body.insertAdjacentHTML('beforeend',markup);},toolbar);
    const metric=await page.locator('[data-test-mobile-tools]').evaluate(host=>{
      const top=host.querySelector('.ui-header-actions').getBoundingClientRect();const row=host.querySelector('.ui-header-query').getBoundingClientRect();const search=host.querySelector('input').getBoundingClientRect();
      const tools=[...host.querySelectorAll('.ui-header-query>button')].map(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return {w:r.width,h:r.height,dy:r.top+r.height/2-(search.top+search.height/2),bg:s.backgroundColor,border:s.borderTopWidth};});
      return {above:top.bottom<=row.top,searchH:search.height,narrow:search.width<row.width,tools,overflow:host.scrollWidth>host.clientWidth};
    });
    assert.equal(metric.above,true);assert.equal(metric.searchH,36);assert.equal(metric.narrow,true);assert.equal(metric.overflow,false);assert.equal(metric.tools.length,2);
    for(const t of metric.tools){assert.equal(t.w,28);assert.equal(t.h,28);assert.ok(Math.abs(t.dy)<0.5);assert.equal(t.bg,'rgba(0, 0, 0, 0)');assert.equal(t.border,'0px');}
  }
  await page.locator('[data-test-mobile-tools]').evaluate(n=>n.remove());
  // Person overview uses identical left/right action groups at all widths.
  for(const viewport of [{width:320,height:844},{width:390,height:844},{width:1280,height:800}]){
    await page.setViewportSize(viewport);
    const markup='<div data-test-person-tools class="v2-app v2-app--workspace" style="width:'+(viewport.width-60)+'px"><div class="people-desktop-overview-z"><div class="people-overview-toolbar ui-header-actions"><div class="people-overview-tools ui-header-actions">'+compactButton({kind:'document'})+compactButton({kind:'history'})+compactButton({kind:'programs'})+'</div>'+button('Записать',{className:'people-overview-record'})+'</div><div class="people-overview-footer profile-actions modal-actions">'+button('Удалить',{variant:'danger'})+'</div></div></div>';
    await page.evaluate(html=>{document.querySelector('[data-test-person-tools]')?.remove();document.body.insertAdjacentHTML('beforeend',html);},markup);
    const m=await page.locator('[data-test-person-tools]').evaluate(host=>{
      const rect=sel=>host.querySelector(sel).getBoundingClientRect();
      const t=rect('.people-overview-toolbar'),g=rect('.people-overview-tools'),r=rect('.people-overview-record'),f=rect('.people-overview-footer'),d=rect('.people-overview-footer>.ui-button');
      return {left:g.left-t.left,right:t.right-r.right,axis:(g.top+g.height/2)-(r.top+r.height/2),deleteRight:f.right-d.right,deleteWidth:d.width,deleteHeight:d.height,overlap:g.right>r.left};
    });
    assert.ok(Math.abs(m.left)<0.5&&Math.abs(m.right)<0.5&&Math.abs(m.axis)<0.5,JSON.stringify(m));
    assert.ok(Math.abs(m.deleteRight)<0.5&&m.deleteWidth===160&&m.deleteHeight===36&&!m.overlap,JSON.stringify(m));
  }
  await page.locator('[data-test-person-tools]').evaluate(n=>n.remove());
  await page.setViewportSize({width:390,height:844});
  const marks = await page.locator('.ui-compact-check__mark').evaluateAll(nodes=>nodes.map(n=>({w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height,r:getComputedStyle(n).borderRadius,bg:getComputedStyle(n).backgroundColor,checked:n.previousElementSibling.checked,content:getComputedStyle(n,'::after').content,font:getComputedStyle(n,'::after').fontSize})));
  assert.equal(marks.length,6);
  for (const mark of marks) {
    assert.equal(mark.w,28,JSON.stringify(mark));
    assert.equal(mark.h,28,JSON.stringify(mark));
    assert.equal(mark.r,'8px',JSON.stringify(mark));
    assert.equal(mark.bg,'rgb(255, 255, 255)',JSON.stringify(mark));
    if(mark.checked){assert.equal(mark.content,'"✓"');assert.equal(mark.font,'19px');}
  }
  await page.locator('.app-notification-row').first().click();
  assert.equal(await page.locator('[data-email-test]').isChecked(),false);
  assert.equal(await page.locator('[data-push-test]').isDisabled(),true);
  await page.locator('.app-notification-row').last().evaluate(label=>label.click());
  assert.equal(await page.locator('[data-push-test]').isChecked(),false);
  console.log('PASS: inputs 46px; selectors 36px/10px; search 36px/10px and segments 36/28px Mobile and Desktop; six checkbox marks 28px and common behavior');
} finally { await browser.close(); }

