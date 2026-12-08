import {chromium} from '@playwright/test';
import {testFamily} from './test-session.mjs';
import {readFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const base=process.env.TEST_URL||'http://localhost:3218';
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});await testFamily(context,base);const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));let sent=0;
 await page.route('**/api/chat',async route=>{sent++;const data=route.request().postDataJSON();assert.equal(data.images.length,1);assert.match(data.images[0].data,/^data:image\/jpeg;base64,/);const userMessage=await context.request.post(base+'/api/transcripts',{data:{threadId:data.threadId,role:'user',text:data.text}}).then(r=>r.json());const message=await context.request.post(base+'/api/transcripts',{data:{threadId:data.threadId,role:'assistant',text:'Đã nhận ảnh.'}}).then(r=>r.json());await route.fulfill({json:{userMessage,message,searched:true}});});
 const image={name:'photo.png',mimeType:'image/png',buffer:readFileSync('public/icons/icon-192.png')};
 for(const mode of ['meals','companion','medicine']){
  await page.goto(base+'/#'+mode);await page.waitForFunction(mode=>document.body.dataset.page===mode,mode);await page.locator('#image-menu-open').click();assert.equal(await page.locator('#image-source-dialog').isVisible(),true);assert.equal(await page.locator('.image-source-choice').count(),2);
  if(mode==='meals'){mkdirSync('artifacts/image-source',{recursive:true});await page.screenshot({path:'artifacts/image-source/menu-mobile.png'});}
  let choose=page.waitForEvent('filechooser');await page.locator('#choose-gallery').click();let picker=await choose;assert.equal(await picker.element().getAttribute('capture'),null);await picker.setFiles(image);await page.locator('.preview-image').waitFor();const before=sent;assert.equal(sent,before);await page.locator('#send-button').click();await page.waitForFunction(()=>!document.querySelector('#send-button').disabled);assert.equal(sent,before+1);
  await page.locator('#image-menu-open').click();choose=page.waitForEvent('filechooser');await page.locator('#choose-camera').click();picker=await choose;assert.equal(await picker.element().getAttribute('capture'),'environment');const previous=sent;await picker.setFiles(image);if(mode!=='medicine'){await page.locator('.preview-image').waitFor();await page.locator('#send-button').click();}await page.waitForFunction(()=>!document.querySelector('#send-button').disabled&&document.querySelectorAll('.message.assistant').length===2);assert.equal(sent,previous+1);
  await page.locator('#image-menu-open').click();await page.locator('#close-image-source').click();assert.equal(sent,previous+1);assert.equal(await page.locator('#image-source-dialog').isVisible(),false);
 }
 assert.deepEqual(errors,[]);console.log('PASS: two photo choices in all modes; gallery preview and manual send; camera capture hint, medical auto send, cancel and no JS errors. Native camera hardware is not simulated.');
}finally{await browser.close();}
