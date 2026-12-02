import { testFamily } from './test-session.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const base=process.env.TEST_URL||'http://localhost:3218';
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{}),args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
const context=await browser.newContext({viewport:{width:390,height:844},permissions:['microphone']});
const page=await context.newPage();const threads=[];const assessments=[];const errors=[];
page.on('pageerror',error=>errors.push(error.message));
await page.route('**/api/voice/options',route=>route.fulfill({json:{voices:{data:[{id:'marin',name:'Marin'}]},configuredVoice:'marin',needsTts:false}}));
await page.route('**/api/voice/session',route=>{threads.push(route.request().postDataJSON().threadId);return route.fulfill({json:{transport:'realtime_proxy',url:'/api/voice/realtime?token='+'a'.repeat(64),max_seconds:60}});});
await page.route('**/api/health/audio-assessment',route=>{assessments.push(route.request().postDataJSON());return route.fulfill({status:202,json:{jobId:'test-cough-job',status:'queued',audioStored:false}});});
await page.route('**/api/health/audio-assessment/*',route=>route.fulfill({json:{status:'done',result:{quality:'clear',cough:'possible',hoarse_voice:'uncertain',labored_breathing:'not_observed',evidence:'Nghe một âm giống tiếng ho.'},sharedWithAdmin:true}}));
await page.routeWebSocket(/\/api\/voice\/realtime\?token=/,socket=>{setTimeout(()=>socket.send(JSON.stringify({type:'session.updated'})),50);socket.onMessage(()=>{});});
try{
 await testFamily(context,base);
 await page.goto(base+'/#companion');await page.locator('#app-shell').waitFor({state:'visible'});await page.locator('#tool-tab-details').click();
 await page.locator('#cough-start').click();await page.locator('#toast').filter({hasText:'đồng ý'}).waitFor();assert.equal(threads.length,0);
 await page.locator('#record-consent').check();await page.locator('#cough-start').click();await page.locator('#voice-active-controls').waitFor({state:'visible'});
 await page.waitForTimeout(750);const queued=page.waitForResponse(response=>response.url().endsWith('/api/health/audio-assessment')&&response.request().method()==='POST');await page.locator('#cough-analyze').click();await queued;
 await page.waitForFunction(()=>document.querySelector('#voice-status').textContent==='Phiên đã kết thúc');
 assert.equal(assessments.length,1);assert.equal(assessments[0].consent,true);assert.ok(Buffer.from(assessments[0].audio,'base64').length>=24000);
 const detail=await context.request.get(base+'/api/threads/'+threads[0]).then(response=>response.json());assert.equal(detail.files.length,0);
 assert.deepEqual(errors,[]);console.log('PASS: cough recording requires consent, sends temporary PCM for assessment, and stores no audio. Assessment provider mocked.');
}finally{for(const id of new Set(threads))await context.request.delete(base+'/api/threads/'+id).catch(()=>{});await browser.close();}
