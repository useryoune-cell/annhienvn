import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base=process.env.TEST_URL||'http://localhost:3218';
const dir='artifacts/mobile-refresh';mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));const checks=[];
try{
 await page.goto(base);await page.locator('#login-form').waitFor({state:'visible'});await page.screenshot({path:dir+'/01-login-mobile.png',fullPage:true});
 await page.locator('[data-auth=register]').click();await page.screenshot({path:dir+'/02-register-mobile.png',fullPage:true});
 await page.locator('[data-auth=join]').click();await page.screenshot({path:dir+'/03-code-mobile.png',fullPage:true});
 const registered=await context.request.post(base+'/api/register',{data:{name:'An',email:`ui-${Date.now()}@example.test`,password:'Test-Only-Password-123'}});assert.equal(registered.status(),201);
 await page.reload();await page.locator('#app-shell').waitFor({state:'visible'});await page.screenshot({path:dir+'/04-account-home.png',fullPage:true});
 const family=await context.request.post(base+'/api/family',{data:{name:'Gia đình An Nhiên',relationship:'Con'}}).then(r=>r.json());assert.equal(family.member.role,'owner');
 const guests=[];
 for(const [name,relationship] of [['Mẹ Lan','Mẹ'],['Bố Minh','Bố']]){const guest=await browser.newContext();guests.push(guest);assert.equal((await guest.request.post(base+'/api/join',{data:{code:family.family.inviteCode,name,relationship}})).status(),201);}
 await page.reload();await page.locator('#app-shell').waitFor({state:'visible'});await page.screenshot({path:dir+'/05-home-mobile.png',fullPage:true});
 for(const width of [320,360,375,390,412,430,540,700,768,1024,1440]){
  await page.setViewportSize({width,height:900});
  for(const mode of ['home','meals','companion','medicine','family','history']){
   await page.goto(base+'/#'+mode);await page.locator('#page-'+(['meals','companion','medicine'].includes(mode)?'tool':mode)).waitFor({state:'visible'});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Overflow ${width}/${mode}`);
   if(['meals','companion','medicine'].includes(mode)){assert.equal(await page.locator('.mobile-tool-tabs').count(),0);assert.equal(await page.locator('.chat-header #tool-tab-details').isVisible(),true);assert.equal(await page.locator('.app-footer').isVisible(),false);}
   if(mode==='companion'){assert.equal(await page.locator('#chat-voice-open').isVisible(),true);await page.locator('#chat-voice-open').click();assert.equal(await page.locator('#voice-start').isVisible(),true);await page.locator('#tool-tab-chat').evaluate(b=>b.click());}
   if(width<=700&&['meals','companion','medicine'].includes(mode)){await page.locator('#tool-tab-details').click();assert.equal(await page.locator('.tool-details').isVisible(),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Details overflow ${width}/${mode}`);await page.locator('#tool-tab-chat').click();}
   if(width===390||width===1440)await page.screenshot({path:`${dir}/${width}-${mode}.png`,fullPage:true});
  }
  checks.push({width,pages:6,result:'PASS'});
 }
 for(const [width,height] of [[320,568],[360,640],[375,667],[390,844],[430,932]]){
  await page.setViewportSize({width,height});await page.goto(base+'/#companion');await page.locator('#chat-input').waitFor({state:'visible'});const send=await page.locator('#send-button').boundingBox(),nav=await page.locator('.mobile-nav').boundingBox();assert.ok(send.y+send.height<=nav.y,`Composer is covered by nav at ${width}x${height}`);checks.push({width,height,composer:'PASS'});
 }
 await page.setViewportSize({width:390,height:844});await page.goto(base+'/#home');await page.locator('#page-home').waitFor({state:'visible'});const original=await page.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize));await page.locator('#font-size').click();const enlarged=await page.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize));assert.ok(enlarged>original);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:dir+'/large-text-mobile.png',fullPage:true});await page.locator('#font-size').click();
 const loaded=await page.evaluate(()=>[...document.images].filter(i=>i.offsetParent!==null).every(i=>i.complete&&i.naturalWidth>0));assert.equal(loaded,true);assert.deepEqual(errors,[]);
 await page.evaluate(()=>navigator.serviceWorker.ready);await context.setOffline(true);await page.reload();await page.locator('#offline-banner').waitFor({state:'visible'});assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()),'#fffdf8');await context.setOffline(false);
 for(const guest of guests)await guest.close();
 writeFileSync(dir+'/report.json',JSON.stringify({url:base,checkedAt:new Date().toISOString(),checks,jsErrors:errors,fontScale:{original,enlarged},illustrationsLoaded:loaded,offlineTheme:'PASS'},null,2));
 console.log('PASS: 66 page/viewport layouts, mobile detail tabs, enlarged text, illustrations, offline theme and no JS errors.');
}catch(error){await page.screenshot({path:dir+'/error.png',fullPage:true});throw error;}finally{await browser.close();}
