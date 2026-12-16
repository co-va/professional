import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';

const browser=await chromium.launch();
const base=process.argv[2]||'http://127.0.0.1:3000';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const draft={supplier:'Поставщик фото',number:'00081',date:'2024-11-06',total:27950,expectedRows:3,
  rows:[{article:'SKU184',packages:2,price:139.75},{article:'SKU192',packages:1,price:null},{article:'GIFT',packages:1,price:0}]};
try{
  const page=await browser.newPage({...devices['iPhone 13']});
  let photoReads=0, applyCalls=0;
  await page.route('**/order-photo-harness',r=>r.fulfill({contentType:'text/html',body:
    '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main id="app"><button id="excel">Обмен файлами</button></main>'}));
  await page.route('**/api/professional/inventory/invoice-photo',async route=>{
    photoReads++;
    assert.equal(route.request().method(),'POST');
    assert.equal(route.request().headers().authorization,'Bearer local-photo-test');
    assert.equal(route.request().postDataJSON().photo,'data:image/png;base64,'+png.toString('base64'));
    await route.fulfill({json:{draft}});
  });
  await page.route('**/inventory/orders/history-import',route=>route.fulfill({status:404,json:{}}));
  await page.route('**/inventory/orders/history-import/apply',route=>{applyCalls++;return route.abort();});
  await page.goto(base+'/order-photo-harness');
  await page.evaluate(async()=>{
    localStorage.setItem('va-tools.auth.token','local-photo-test');
    const {openOrdersExcelMenu}=await import('/core/inventory/order-excel.js');
    const root=document.querySelector('#app'), anchor=document.querySelector('#excel');
    anchor.addEventListener('click',()=>openOrdersExcelMenu(root,{anchor,desktop:false,getOrders:()=>[]}));
  });
  await page.locator('#excel').click();
  const picker=page.waitForEvent('filechooser');
  await page.locator('[data-orders-excel-action="import"]').click();
  await (await picker).setFiles({name:'Счёт.png',mimeType:'image/png',buffer:png});
  const form=page.locator('[data-order-photo-form]');
  await form.waitFor();
  assert.equal(await form.locator('[name="number"]').inputValue(),'00081');
  assert.equal(await form.locator('[data-order-photo-row]').count(),3);
  assert.equal(await form.locator('[name="price"]').nth(1).inputValue(),'');
  assert.equal(await form.locator('[name="price"]').nth(2).inputValue(),'0');
  await form.getByRole('button',{name:'Проверить заказ'}).click();
  await form.getByText('Сумма строк не совпадает со счётом.',{exact:false}).waitFor();
  await form.locator('[name="price"]').nth(1).fill('0');
  await form.getByRole('button',{name:'Проверить заказ'}).click();
  await page.getByText('Черновик проверен. Оплата и поступление не записаны.').waitFor();
  assert.equal(photoReads,1);
  assert.equal(applyCalls,0);
  console.log('PASS: photo opens from Orders upload in the iPhone layout, keeps free items separate from blanks, checks invoice total, and makes no live writes');
}finally{await browser.close();}
