const {chromium}=require('playwright');const assert=require('node:assert/strict');
const http=require('node:http'), fs=require('node:fs'),path=require('node:path');
const root=process.cwd();const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');const file=path.resolve(root,'.'+u.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[path.extname(file)]||'application/octet-stream';res.writeHead(200,{'Content-Type':mime});fs.createReadStream(file).pipe(res);});
let base;let browser;
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
let actual=false,onlyActual=false,savedEmailAvailable=false,submitted=[];let ownerRead=[];const ownerNotices=[{id:'owner-1',type:'booking.preliminary-received',createdAt:'2026-12-30T12:00Z',metadata:{entityId:'prelim-1',workplaceKey:'w',date:'2027-01-06'}},{id:'regular-1',type:'booking.created',createdAt:'2026-12-30T12:00Z',metadata:{recordIds:['r1'],workplaceKey:'other'}}];
const workplace={key:'w',name:'Фея',city:'Анапа',address:'',timeZone:'Europe/Moscow',from:'10:00',to:'18:00'};
const services=['Стрижка','Окраска'].map((name,i)=>({id:i?'color':'cut',name,duration:60,workplaces:[{workplaceId:'w',bookingPrice:{minimum:1000,display:'1 000 ₽'}}]}));
const snapshot={workplaceKey:'w',date:'2027-01-06',periodFrom:'2027-01-05',periodTo:'2027-01-16',mode:'self',booker:{name:'Тест',phone:'+79990000001',email:'fixture@example.invalid'},participants:[{id:'booker',name:'Тест',phone:'+79990000001',email:'fixture@example.invalid',procedureIds:['cut']}]};
await ctx.addInitScript(()=>{globalThis.__PROFESSIONAL_API_BASE__=location.origin+'/api'; const RealDate=Date;const fixed=RealDate.parse('2026-12-30T12:00:00Z');globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}};});
await ctx.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;let body;
 if(path.endsWith('/notifications/service-notices'))body=ownerNotices.filter(n=>!ownerRead.includes(n.id));
 else if(path.includes('/notifications/service-notices/')&&path.endsWith('/read')){ownerRead.push(path.split('/').at(-2));body={ok:true};}
 else if(path.endsWith('/booking-state'))body={legalState:{pdnActive:true},savedEmailAvailable};
 else if(path.endsWith('/context'))body={workplaces:[workplace],procedures:services,days:actual?[{workplaceId:'w',date:'2027-01-05',from:'10:00',to:'18:00'}]:[],occupancy:[],documents:[],settings:{},preliminaryDates:onlyActual?{}:actual?{w:['2027-01-06']}:{w:['2027-01-06','2027-01-07']}};
 else if(path.endsWith('/preliminary/resume'))body=snapshot;
 else if(path.endsWith('/preliminary')||path.endsWith('/confirm')){submitted.push([path,route.request().postDataJSON()]);body={id:'fixture',preliminary:path.endsWith('/preliminary')};}
 else {console.log('unhandled API',path);return route.fulfill({status:404,body:'{}'});}
 await route.fulfill({status:200,json:body});});
function log(page){page.on('pageerror',e=>console.log('pageerror',e.message));page.on('requestfailed',r=>console.log('requestfailed',r.url(),r.failure()));page.on('console',m=>{if(m.type()==='error')console.log('console',m.text().slice(0,200))});}
let p=await ctx.newPage();log(p);await p.goto(base+'/booking.html?booking=t&workplace=w');await p.locator('[data-booking-start]').click();await p.locator('[data-booking-mode="self"]').click();
await p.locator('[name=bookerName]').fill('Тест');await p.locator('[data-phone-national]').fill('9990000001');await p.locator('[name=bookerEmail]').fill('fixture@example.invalid');await p.locator('[data-booking-data-next]').click();
await p.locator('[data-booking-procedure="cut"]').click();await p.locator('[data-booking-services-next]').click();
await p.locator('[data-booking-preliminary-info-next]').waitFor();assert.equal(await p.locator('[data-booking-calendar]').count(),0);await p.getByText('Это пожелание, а не подтверждённая запись.',{exact:false}).waitFor();await p.locator('[data-booking-preliminary-info-next]').click();assert.equal(await p.locator('[data-booking-date-next]').count(),0);await p.locator('[data-calendar-date="2027-01-06"]').click();await p.locator('[data-booking-confirm]').waitFor();assert.equal(await p.locator('[data-booking-confirm]').innerText(),'Подтвердить');assert.equal(await p.locator('[data-booking-time]').count(),0);await p.locator('[data-booking-confirm]').click();await p.getByText('Предварительная запись принята').waitFor();
assert.equal(submitted[0][1].date,'2027-01-06');assert.equal(submitted[0][1].from,'');
actual=true;await p.close();p=await ctx.newPage();log(p);await p.goto(base+'/booking.html?booking=t&workplace=w#preliminary=fixture');await p.locator('[data-booking-procedure="cut"]').waitFor();
assert.ok(await p.locator('[data-booking-procedure="cut"]').evaluate(el=>el.querySelector('input[type=checkbox]')?.checked||el.getAttribute('aria-pressed')==='true'||el.classList.contains('is-selected')||el.querySelector('[aria-checked=true]')!==null||el.querySelector('[aria-pressed=true]')!==null||el.classList.contains('list-entry--selected')),'saved service must already be selected');await p.locator('[data-booking-procedure="color"]').click();await p.locator('[data-booking-services-next]').click();assert.equal(await p.locator('[data-booking-date-next]').count(),0);await p.locator('[data-calendar-date="2027-01-05"]').click();await p.locator('[data-booking-time]').first().waitFor();await p.locator('[data-booking-time]:not(:disabled)').first().click();await p.locator('[data-booking-time-next]').click();await p.locator('[data-booking-confirm]').click();await p.getByText('Запись подтверждена').waitFor();assert.equal(submitted[1][1].date,'2027-01-05');assert.deepEqual(submitted[1][1].participants[0].procedureIds,['cut','color']);assert.equal(submitted[1][1].preliminaryToken,'fixture');
// Mixed calendar explains the marked preliminary dates; ordinary-only flow skips the information screen.
for(const mixed of [true,false]){
 onlyActual=!mixed;await p.close();p=await ctx.newPage();log(p);
 await p.goto(base+'/booking.html?booking=t&workplace=w');await p.locator('[data-booking-start]').click();await p.locator('[data-booking-mode="self"]').click();
 await p.locator('[name=bookerName]').fill('Тест');await p.locator('[data-phone-national]').fill('9990000001');await p.locator('[name=bookerEmail]').fill('fixture@example.invalid');await p.locator('[data-booking-data-next]').click();
 await p.locator('[data-booking-procedure="cut"]').click();await p.locator('[data-booking-services-next]').click();
 if(mixed){await p.getByText('Даты с отметкой «Предв.»',{exact:false}).waitFor();await p.locator('[data-booking-preliminary-info-next]').click();}
 await p.locator('[data-calendar-date="2027-01-05"]').waitFor();assert.equal(await p.locator('[data-booking-preliminary-info-next]').count(),0);
 await p.locator('[data-calendar-date="2027-01-05"]').click();await p.locator('[data-booking-time]').first().waitFor();
}
// A known address is only signalled as a boolean. Neither single nor joint
// requests ask for it again. A new customer may still enter it at the preview.
actual=false;onlyActual=false;
for(const mode of ['self','joint']){
 for(const known of [true,false]){
  savedEmailAvailable=known;await p.close();p=await ctx.newPage();log(p);
  await p.goto(base+'/booking.html?booking=t&workplace=w');await p.locator('[data-booking-start]').click();await p.locator('[data-booking-mode="'+mode+'"]').click();
  await p.locator('[name=bookerName]').fill('Тест');await p.locator('[data-phone-national]').first().fill('9990000001');
  if(mode==='joint')await p.locator('[name=participantName0]').fill('Другой участник');
  await p.locator('[data-booking-data-next]').click();
  for(let i=0;i<(mode==='joint'?2:1);i++){await p.locator('[data-booking-procedure="cut"]').click();await p.locator('[data-booking-services-next]').click();}
  await p.locator('[data-booking-preliminary-info-next]').click();await p.locator('[data-calendar-date="2027-01-06"]').click();
  const confirm=p.locator('[data-booking-confirm]');await confirm.waitFor();
  assert.equal(await confirm.innerText(),'Подтвердить');
  assert.ok(await confirm.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return [...r.getClientRects()].length===1;}),'one-line confirmation');
  assert.equal(await p.locator('[name=preliminaryEmail]').count(),known?0:1);assert.equal(await p.locator('[data-booking-saved-email]').count(),known?1:0);
  if(!known)await p.locator('[name=preliminaryEmail]').fill('entered@example.invalid');
  await confirm.click();await p.getByText('Предварительная запись принята').waitFor();
  const body=submitted.at(-1)[1];
  assert.equal(body.booker.email,known?'':'entered@example.invalid');assert.equal(body.participants.length,mode==='joint'?2:1);
 }
}
// A saved public invitation can outlive removal of one participant.
// Reload the exact URL while a joint draft is still saved in history.
actual=true;onlyActual=true;snapshot.mode='joint';snapshot.participants=[{id:'booker',name:'Тест',phone:'+79990000001',email:'fixture@example.invalid',procedureIds:['cut']},{id:'recipient-1',name:'Другой участник',phone:'',email:'',procedureIds:['color']}];
await p.close();p=await ctx.newPage();log(p);
await p.goto(base+'/booking.html?booking=t&workplace=w#preliminary=fixture');
await p.locator('[data-booking-procedure="cut"]').waitFor();
await p.locator('[data-booking-services-next]').click();
await p.waitForFunction(()=>history.state?.covaBookingDraft?.participants?.length===2);
snapshot.mode='other';snapshot.participants=snapshot.participants.slice(1);
await p.reload();
await p.locator('[data-booking-procedure="color"]').waitFor();
await p.waitForFunction(()=>history.state?.covaBookingDraft?.participants?.length===1);
assert.deepEqual(await p.evaluate(()=>history.state.covaBookingDraft.participants.map(p=>p.id)),['recipient-1']);
assert.equal(await p.evaluate(()=>history.state.covaBookingDraft.mode),'other');
console.log('PASS: stale joint invitation reload preserves only the participant still in the preliminary request');
// Use the existing Journal card, segmented navigation and house popup.
// The same unread facts must not change dimensions or acknowledge another space.
for(let i=0;i<38;i++)ownerNotices.push({id:'other-'+i,type:'booking.preliminary-received',createdAt:'2026-12-30T12:00Z',metadata:{entityId:'other-prelim-'+i,workplaceKey:'other',date:'2027-01-06'}});
await p.addStyleTag({url:base+'/ui/lists/list-entry.css'});
await p.addStyleTag({url:base+'/ui/selection/segment-control.css'});
await p.addStyleTag({url:base+'/ui/v2/v2.css'});
await p.addStyleTag({url:base+'/ui/modals/modal.css'});
await p.evaluate(async()=>{
  const {v2ListEntry}=await import('/ui/lists/list-entry.js');
  const {viewNavigation}=await import('/ui/view-navigation/view-navigation.js');
  const card=name=>v2ListEntry({overline:'Фея · Предварительная запись',fullWidthOverline:true,title:name,subtitle:'Стрижка',rightTop:'06.01.27',rightBottom:'60 мин',fillColor:'#ffffff',data:'data-preliminary-id="prelim-1"'});
  document.body.innerHTML='<section class="v2-app v2-app--workspace" data-v2-app><div data-v2-front><main data-v2-z data-journal-context="professional"><div style="width:330px;margin:20px auto">'+viewNavigation({views:[{id:'day',label:'День'},{id:'month',label:'Месяц'},{id:'list',label:'Список'}],activeView:'list'})+'<button data-v2-card-item="journal">Журнал</button><button id="test-house">Домик</button>'+card('Алекс')+card('Таня')+'</div></main></div></section>';
  window.__badgeGeometry=()=>[...document.querySelectorAll('[data-view-navigation] > button,[data-preliminary-id]')].map(node=>{const r=node.getBoundingClientRect();return [r.width,r.height];});
  window.__beforeBadge=window.__badgeGeometry();
  await import('/core/notifications/service-unseen.js');
});
await p.locator('[data-service-unseen-list-badge]').waitFor();
assert.equal(await p.locator('[data-service-unseen-list-badge]').innerText(),'40');
assert.deepEqual(await p.evaluate(()=>window.__badgeGeometry()),await p.evaluate(()=>window.__beforeBadge),'Tabs and cards retain exact dimensions with unread badges');
const placement=await p.evaluate(()=>{
 const marker=document.querySelector('[data-service-unseen-list-badge]'),tab=marker.parentElement;
 const b=marker.getBoundingClientRect(),t=tab.getBoundingClientRect();
 const cards=[...document.querySelectorAll('[data-preliminary-id]')].map(row=>{
   const content=row.querySelector('.list-entry__content'),m=row.querySelector('[data-service-unseen-kind="row"]'),r=content.getBoundingClientRect(),d=m.getBoundingClientRect();
   return getComputedStyle(m).position==='absolute'&&r.right-d.right<20&&d.top-r.top<20&&m.textContent==='1';
 });
 return {floating:getComputedStyle(marker).position==='absolute'&&b.top<t.top&&b.right>=t.right,originalText:tab.firstChild.textContent.trim(),cards};
});
assert.equal(placement.floating,true);assert.equal(placement.originalText,'Список');assert.deepEqual(placement.cards,[true,true]);
assert.equal(await p.evaluate(async()=>{
  const {openJournalWorkplaceDropdown}=await import('/journal/workplace-control.js');
  window.__testHouse=openJournalWorkplaceDropdown(document.querySelector('#test-house'),{workplaces:[{key:'w',name:'Фея'},{key:'other',name:'Бьюти-тория'},{key:'none',name:'Дом'}],mode:'columns',includeAggregate:false,selectedIds:new Set(['w'])});
  return Boolean(window.__testHouse?.isConnected);
}),true,'Actual house popup is mounted on the existing Z surface');
await p.locator('[data-journal-workplace-choice="w"] [data-service-unseen-kind="workplace"]').waitFor();
assert.equal(await p.locator('[data-journal-workplace-choice="w"] [data-service-unseen-kind="workplace"]').innerText(),'1');
assert.equal(await p.locator('[data-journal-workplace-choice="other"] [data-service-unseen-kind="workplace"]').innerText(),'39');
assert.equal(await p.locator('[data-journal-workplace-choice="none"] [data-service-unseen-kind="workplace"]').count(),0);
await p.evaluate(()=>window.__testHouse?.v2Close?.());
await p.locator('[data-view="list"]').click({position:{x:4,y:14}});
assert.deepEqual(ownerRead,[],'Viewing the list in another workplace cannot mark unrelated records read');
await p.locator('[data-preliminary-id="prelim-1"]').first().click();
await p.waitForFunction(()=>document.querySelector('[data-service-unseen-list-badge]')?.textContent==='39');
assert.deepEqual(ownerRead,['owner-1']);assert.equal(await p.locator('[data-preliminary-id] [data-service-unseen-kind="row"]').count(),0);
assert.deepEqual(await p.evaluate(()=>window.__badgeGeometry()),await p.evaluate(()=>window.__beforeBadge),'Reading a notice does not change card or tab dimensions');
console.log('PASS: owner notification floating count 40, exact workspace 1/39, unchanged three tabs and card sizes, exact acknowledgement');
console.log('PASS: preliminary information before calendar, mixed and ordinary-only booking, January calendar click, preliminary no time, resume preselected service and actual confirmation; short confirmation, saved and missing Email, single and joint');await browser.close();server.close();})().catch(async e=>{console.error(e);await browser?.close();server.close();process.exitCode=1;});
