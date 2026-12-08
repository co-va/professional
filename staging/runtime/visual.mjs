
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const root='http://127.0.0.1:3000';
const login=await fetch(root+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({email:'receipts@staging.invalid',password:process.env.STAGING_VISUAL_PASSWORD})});
assert.ok(login.ok,'Fixture sign-in: '+login.status);
const {accessToken}=await login.json();
const targets=await fetch(root+'/api/finance/payment-credits/staging-receipt-split',{headers:{authorization:'Bearer '+accessToken}});
assert.equal(targets.status,200);
assert.ok((await targets.json()).targets.some(({label})=>label==='Тестовый депозит 20%'));
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'ru-RU',timezoneId:'Europe/Moscow',serviceWorkers:'block'});
await mkdir('visual-proof',{recursive:true});
try {
 await page.addInitScript(token=>localStorage.setItem('va-tools.auth.token',token),accessToken);
 await page.goto(root,{waitUntil:'domcontentloaded'});
 await page.locator('.v2-app--workspace').waitFor({timeout:30000});
 const tools=page.locator('[data-journal-mobile-actions]');
 if(!await tools.isVisible()) {
   const journal=page.locator('[data-v2-root-item="journal"]').first();
   if(await journal.isVisible()) await journal.click();
 }
 await tools.waitFor({timeout:30000});
 let record=page.locator('[data-journal-timeline-host] [data-time-usage="staging-record-paid"]');
 if(!await record.isVisible()){
   await tools.locator('[data-journal-mobile-workplaces]').click();
   const workplace=page.locator('[data-journal-workplace-choice]').first();
   await workplace.waitFor({timeout:8000}); await workplace.click();
 }
 await record.click({timeout:20000});
 await page.locator('.record-view-q [data-record-view-actions]').click({timeout:10000});
 await page.locator('.record-view-actions-popup [data-record-payment-correct]').click();
 const pane=page.locator('[data-record-payment-correction-host]');
 await pane.waitFor({timeout:10000});
 const purpose=pane.locator('[data-record-payment-purpose-date] [data-ui-select-trigger]');
 await purpose.waitFor({timeout:10000});
 assert.equal(await pane.locator('[data-record-payment-remove]').count(),2);
 const cells=await pane.locator('[data-record-payment-purpose-date]').evaluate(node=>{
   const purpose=node.querySelector('[data-ui-select-trigger]').getBoundingClientRect();
   const date=node.querySelector('input[name="recordPaymentCorrectionDate"]').closest('.field').getBoundingClientRect();
   return {purpose:purpose.left,date:date.left};
 });
 assert.ok(cells.purpose<cells.date);
 await page.screenshot({path:'visual-proof/1-purpose-field.png',animations:'disabled'});
 await purpose.click();
 await page.getByText('Тестовый депозит 20%',{exact:true}).waitFor({timeout:10000});
 await page.screenshot({path:'visual-proof/2-purpose-options.png',animations:'disabled'});
 console.log('PASS: actual Journal dialog at 390px, named deposit and two controls after the amounts');
} catch(error) {
 console.error((await page.locator('body').innerText()).slice(0,2500));
 throw error;
} finally { await browser.close(); }
