import {request,chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {testFamily} from './test-session.mjs';
import {mkdirSync} from 'node:fs';
const base=process.env.TEST_URL||'http://localhost:3218';
const clients=await Promise.all(Array.from({length:3},()=>request.newContext({baseURL:base})));const [owner,guest,other]=clients;let browser;
const json=async(r,status=200)=>{const body=await r.json();assert.equal(r.status(),status,JSON.stringify(body));return body;};
try{
 const family=await testFamily(owner,base);await testFamily(other,base);const member=await json(await guest.post('/api/join',{data:{code:family.family.inviteCode,name:'Mẹ Lan',relationship:'Mẹ'}}),201);
 const date=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
 const save=async(client,data)=>json(await client.post('/api/health',{data:{date,...data}}),201);
 const privateEntry=await save(guest,{kind:'mood',value:1,note:'private-secret'});
 const mood=await save(guest,{kind:'mood',value:2,shared:true,note:'Khó ngủ'});
 await save(guest,{kind:'symptom',name:'Ho',value:3,shared:true});await save(guest,{kind:'medicine',name:'Thuốc theo đơn',note:'Theo lịch bác sĩ',shared:true});
 await save(guest,{kind:'lab',name:'Glucose',value:5.2,unit:'mmol/L',low:3.9,high:5.6,shared:true});
 const own=await save(owner,{kind:'mood',value:4});
 assert.equal((await guest.get('/api/health/dashboard')).status(),403);
 const dashboard=await json(await owner.get('/api/health/dashboard'));assert.equal(dashboard.entries.length,5);assert.ok(dashboard.entries.some(e=>e.id===own.id));assert.ok(!JSON.stringify(dashboard).includes('private-secret'));assert.equal(dashboard.members.length,2);
 const external=await json(await other.get('/api/health/dashboard'));assert.ok(!JSON.stringify(external).includes(mood.id));
 assert.equal((await other.get('/api/health/dashboard?member='+member.member.id)).status(),404);
 const filtered=await json(await owner.get('/api/health/dashboard?member='+member.member.id));assert.equal(filtered.entries.length,4);
 assert.equal((await owner.delete('/api/health/'+mood.id)).status(),404);
 assert.equal((await owner.get('/api/health/dashboard?end=bad')).status(),400);assert.equal((await owner.get('/api/health/dashboard?start=2020-01-01')).status(),400);
 for(const data of [{kind:'mood',value:6},{kind:'lab',name:'X',value:3,unit:'x',low:5,high:1},{kind:'symptom',name:'X',value:1.5},{kind:'mood',value:3,date:'2026-99-01'}])assert.equal((await guest.post('/api/health',{data:{date,...data}})).status(),400);
 assert.equal((await guest.delete('/api/health/'+privateEntry.id)).status(),200);
 console.log('PASS: dashboard permissions, family isolation, explicit sharing, own-only writes/deletes, date/member filters and validation.');
 browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
 const context=await browser.newContext({storageState:await owner.storageState(),viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/#family');await page.locator('#admin-health-dashboard table').first().waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('#admin-health-dashboard svg').length>=3);
 assert.equal(await page.locator('#admin-health-dashboard').innerText().then(t=>t.includes('private-secret')),false);
 const form=page.locator('.health-form');await form.locator('[name=score]').selectOption('5');await form.locator('[name=note]').fill('Bản ghi từ giao diện');await form.locator('button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent==='Đã lưu bản ghi.');
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth?[...document.querySelectorAll('body *')].filter(n=>n.getBoundingClientRect().right>innerWidth+1&&getComputedStyle(n).position!=='absolute').slice(0,12).map(n=>[n.tagName,n.className,n.getBoundingClientRect().width,n.getBoundingClientRect().right,n.outerHTML.slice(0,140)]):[]);assert.deepEqual(overflow,[],`overflow ${width}`);}
 mkdirSync('artifacts/health',{recursive:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/health/admin-mobile.png',fullPage:true});
 const guestContext=await browser.newContext({storageState:await guest.storageState()});const gp=await guestContext.newPage();await gp.goto(base+'/#family');await gp.locator('.health-form').waitFor();assert.equal(await gp.locator('#admin-health-dashboard').count(),0);
 await owner.patch('/api/family/members/'+member.member.id,{data:{action:'promote'}});assert.equal((await guest.get('/api/health/dashboard')).status(),200);await owner.patch('/api/family/members/'+member.member.id,{data:{action:'demote'}});assert.equal((await guest.get('/api/health/dashboard')).status(),403);
 assert.deepEqual(errors,[]);console.log('PASS: admin charts and source tables, mobile/desktop layout, member self-report form and admin promotion/revocation.');
}finally{await browser?.close();for(const c of clients)await c.dispose();}
