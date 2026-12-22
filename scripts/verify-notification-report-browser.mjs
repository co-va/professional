import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const root=new URL('../',import.meta.url);
const index=await readFile(new URL('index.html',root),'utf8');
const styles=[...index.matchAll(/<link rel="stylesheet" href="[^"]+">/g)].map(m=>m[0]).join('\n');
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+styles+
  '<div id="app" class="app-shell"></div><script type="module">import {v2Shell} from "/ui/v2/shell.js";import {openDeliveryReport} from "/settings/notifications/delivery-report.js";document.querySelector("#app").innerHTML=v2Shell({className:"v2-app--workspace",body:"<button id=open>Журнал доставки</button>"});document.querySelector("#open").onclick=openDeliveryReport;</script>';
const rows=Array.from({length:24},(_,i)=>({
  id:'fixture-'+i,recipientName:i?'Клиент '+i:'Дарья',recipientCode:'0034',recipientResolved:true,recipientContact:'daria@example.invalid',
  title:'Напоминание о записи — длинный текст сообщения',eventLabel:'Напоминание о записи',
  channel:'EMAIL',channels:['EMAIL','PUSH','IN_APP'],destination:'a•••@example.invalid',status:'mixed',statusAt:'2026-12-20T10:42:00Z',
  deliveries:[
    {channel:'EMAIL',status:'sent',recipientContact:'daria@example.invalid',sentAt:'2026-12-20T10:40:00Z'},
    {channel:'PUSH',status:'failed',reason:'У клиента нет активной подписки на Push',failedAt:'2026-12-20T10:42:00Z'},
    {channel:'IN_APP',status:'delivered',deliveredAt:'2026-12-20T10:41:00Z'}
  ],
  createdAt:'2026-12-20T08:01:00Z',scheduledAt:'2026-12-20T08:01:00Z',sentAt:'2026-12-20T08:01:00Z',
  reason:'Длинное описание для проверки одной строки'
}));
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/'){res.setHeader('content-type','text/html');res.end(html);return;}
  if(path==='/core/notifications/routing.js'){
    res.setHeader('content-type','text/javascript');
    res.end('export async function getNotificationDeliveryLog(params){let r=await fetch("/fixture?"+new URLSearchParams(params));return r.json();}');return;
  }
  if(path==='/fixture'){
    const next=new URL(req.url,'http://127.0.0.1').searchParams.get('cursor');
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({eventOptions:[{value:'booking.reminder',label:'Напоминание о записи'}],items:next?[{...rows[0],id:'last',recipientName:'Последний клиент'}]:rows,nextCursor:next?null:'next'}));return;
  }
  try{
    const url=new URL('.'+path,root);
    if(!url.href.startsWith(root.href))throw new Error('Invalid path');
    res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/plain');
    res.end(await readFile(url));
  }catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
  browser=await chromium.launch({headless:true});
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:820},timezoneId:'UTC'});
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.locator('#open').click();
    const rail=page.locator('[data-delivery-log-table] [data-stock-mobile-table-scroll]');
    await rail.waitFor();
    await page.waitForFunction(()=>{const table=document.querySelector('[data-table-readonly] table'),rail=document.querySelector('[data-table-readonly]');if(!table?.style.width||!rail)return false;const rect=rail.getBoundingClientRect();return rect.left>=-1&&rect.right<=innerWidth+1;});
    await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'||a.effect?.getTiming().iterations===Infinity));
    const geometry=await rail.evaluate(n=>({
      rows:[...n.querySelectorAll('tr')].map(r=>r.getBoundingClientRect().height),
      wrap:[...n.querySelectorAll('th,td')].map(c=>getComputedStyle(c).whiteSpace),
      identity:n.querySelector('tbody td').getBoundingClientRect().left,
      left:n.getBoundingClientRect().left,
      right:n.getBoundingClientRect().right,overflow:n.scrollWidth-n.clientWidth,columns:n.querySelectorAll('thead th').length,lines:[...n.querySelectorAll('tbody tr:first-child td')].map(td=>td.querySelectorAll('strong,span').length)
    }));
    assert.equal(geometry.rows.length,25);
    assert.ok(geometry.rows.every(h=>Math.abs(h-44)<=1),JSON.stringify({width,geometry}));
    assert.ok(geometry.wrap.every(w=>w==='nowrap'));
    assert.ok(geometry.left>=-1 && geometry.right<=width+1,JSON.stringify(geometry));
    assert.equal(geometry.columns,3);
    assert.deepEqual(geometry.lines,[2,2,2]);
    assert.match(await rail.locator('tbody tr:first-child td').first().innerText(),/0034 Дарья/);
    assert.match(await rail.locator('tbody tr:first-child td').nth(1).innerText(),/Почта\/Пуш\/Прил\./);
    const deliveryCell=await rail.locator('tbody tr:first-child td').nth(2).innerText();
    assert.match(deliveryCell,/Ошибка · Пуш/);
    const createdLabel=await page.evaluate(()=>{const date=new Date('2026-12-20T08:01:00Z');return new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',...(date.getFullYear()!==new Date().getFullYear()?{year:'2-digit'}:{}),hour:'2-digit',minute:'2-digit'}).format(date).replace(/, /g,' ');});
    assert.ok(deliveryCell.includes(createdLabel),'Delivery table must show notification creation, not status time');
    assert.doesNotMatch(deliveryCell,/10:42/);
    if(geometry.overflow>1){
      await rail.evaluate(n=>{n.scrollLeft=n.scrollWidth;});
      await page.waitForFunction(()=>document.querySelector('.stock-mobile-table-more').hidden);
      const pinnedOffset=await rail.evaluate(n=>n.querySelector('tbody td').getBoundingClientRect().left-n.getBoundingClientRect().left);
      assert.ok(Math.abs(pinnedOffset-(geometry.identity-geometry.left))<=1,JSON.stringify({width,pinnedOffset,geometry}));
      await rail.evaluate(n=>{n.scrollLeft=0;});
      await page.waitForFunction(()=>!document.querySelector('.stock-mobile-table-more').hidden);
    }else{
      assert.ok(await page.locator('.stock-mobile-table-more').evaluate(n=>n.hidden));
    }
    assert.equal(await page.locator('[data-delivery-log-next]').count(),0);
    await rail.evaluate(n=>{n.scrollTop=n.scrollHeight;const body=n.closest('[data-v2-q-body]');if(body)body.scrollTop=body.scrollHeight;});
    await page.locator('[data-delivery-log-detail="last"]').waitFor();
    assert.equal(await page.locator('[data-delivery-log-detail]').count(),25);
    assert.equal(await page.locator('[data-delivery-log-next]').count(),0);
    await rail.evaluate(n=>{n.scrollTop=0;});
    await page.locator('[data-delivery-log-detail="fixture-0"]').click();
    await page.getByText('Доставка уведомления',{exact:true}).waitFor();
    const detail=page.locator('[data-delivery-log-detail-content]');
    assert.equal(await detail.locator('.entity-details,table,button,input').count(),0);
    await detail.getByText('Отправлено',{exact:true}).waitFor();
    await detail.getByText('Ошибка отправки',{exact:true}).waitFor();
    await detail.getByText('Размещено',{exact:true}).waitFor();
    await detail.getByText('Чтение не подтверждено',{exact:true}).waitFor();
    await detail.getByText('Доставка не подтверждена',{exact:true}).waitFor();
    await detail.getByText('Клиенту нужно включить пуш-уведомления в приложении.',{exact:true}).waitFor();
    const detailText=await detail.innerText();
    assert.match(detailText,/daria@example\.invalid/);
    assert.equal((detailText.match(/20\.12\.2026/g)||[]).length,1);
    assert.equal((detailText.match(/08:01/g)||[]).length,1);
    assert.doesNotMatch(detailText,/Время не указано|Приложение User|10:40|10:41|10:42/);
    const readMarkup=await page.evaluate(async()=>{
      const {deliveryDetailMarkup}=await import('/settings/notifications/delivery-report.js');
      return deliveryDetailMarkup({recipientName:'Дарья',createdAt:'2026-12-20T08:01:00Z',deliveries:[
        {channel:'IN_APP',status:'read',deliveredAt:'2026-12-20T08:01:00Z',readAt:'2026-12-20T08:15:00Z'},
        {channel:'EMAIL',status:'delivered',sentAt:'2026-12-20T08:02:00Z',deliveredAt:'2026-12-20T08:02:00Z'}
      ]});
    });
    assert.match(readMarkup,/<div>Прочитано<\/div>/);
    assert.match(readMarkup,/<div>Отправлено<\/div><div>Доставлено<\/div>/);
    assert.equal((readMarkup.match(/20\.12\.2026/g)||[]).length,1);
    assert.equal((readMarkup.match(/08:01/g)||[]).length,1);
    assert.doesNotMatch(readMarkup,/08:02|08:15/);
    assert.doesNotMatch(readMarkup,/Время не указано/);
    await page.close();
    const filterPage=await browser.newPage({viewport:{width,height:820}});
    await filterPage.goto('http://127.0.0.1:'+server.address().port);
    await filterPage.locator('#open').click();
    await filterPage.locator('[data-delivery-log-detail]').first().waitFor();
    await filterPage.locator('[data-delivery-log-filter]').click();
    const popup=filterPage.locator('[data-delivery-filter-fields]');
    await popup.waitFor();
    await filterPage.waitForFunction(()=>{const el=document.querySelector('[data-delivery-filter-fields]');if(!el)return false;const rect=el.getBoundingClientRect();return rect.left>=-1&&rect.right<=innerWidth+1;});
    assert.equal(await popup.locator('input[type=date],input:not([type=hidden])').count(),0);
    const selector=name=>popup.locator('.ui-select').filter({has:filterPage.locator('[name="'+name+'"]')}).locator('[data-ui-select-trigger]');
    assert.equal(await popup.locator('[data-ui-select-trigger]').count(),5);
    assert.equal(await popup.locator('[data-delivery-filter-date-range]').isVisible(),false);
    assert.ok(await popup.evaluate(el=>el.scrollWidth<=el.clientWidth+2),'filter overflow '+width);
    await selector('client').click();
    let request=filterPage.waitForRequest(r=>new URL(r.url()).searchParams.get('client')==='0034 Дарья');
    await filterPage.locator('[data-ui-selector] [data-ui-select-option][data-value="0034 Дарья"]').click();
    await request;
    await selector('period').click();
    await filterPage.locator('[data-ui-selector] [data-ui-select-option][data-value="range"]').click();
    const range=popup.locator('[data-delivery-filter-date-range]');
    assert.ok(await range.isVisible());
    assert.equal(await range.locator('[data-date-picker-open]').count(),2);
    const dateGeometry=await range.evaluate(el=>[...el.querySelectorAll('[data-date-picker-open]')].map(button=>{const r=button.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,height:r.height}}));
    assert.ok(Math.abs(dateGeometry[0].y-dateGeometry[1].y)<=1,'dates must be on the same row '+width);
    assert.ok(dateGeometry[1].right<=width+1,'date picker outside viewport '+width);
    await range.locator('[data-date-picker-open]').first().click();
    const firstDay=filterPage.locator('[data-date-picker-calendar] [data-calendar-current-month="true"]:not([disabled])').first();
    const day=await firstDay.getAttribute('data-calendar-date');
    request=filterPage.waitForRequest(r=>Boolean(new URL(r.url()).searchParams.get('dateFrom')));
    await firstDay.click();
    await request;
    await range.locator('[data-date-picker-open]').last().click();
    request=filterPage.waitForRequest(r=>Boolean(new URL(r.url()).searchParams.get('dateTo')));
    await filterPage.locator('[data-date-picker-calendar] [data-calendar-date="'+day+'"]').click();
    const sent=new URL((await request).url()).searchParams;
    assert.equal(sent.get('client'),'0034 Дарья');
    assert.equal(Date.parse(sent.get('dateTo'))-Date.parse(sent.get('dateFrom')),86400000);
    request=filterPage.waitForRequest(r=>new URL(r.url()).pathname==='/fixture'&&!new URL(r.url()).searchParams.get('client')&&!new URL(r.url()).searchParams.get('dateFrom'));
    await filterPage.locator('[data-delivery-filter-reset]').click();
    await request;
    assert.equal(await range.isVisible(),false);
    await filterPage.close();
    console.log('PASS delivery report fixed 44px rows, no wrap, pinned identity, scroll, pagination and details:',width);
  }
}finally{await browser?.close();server.close();}
