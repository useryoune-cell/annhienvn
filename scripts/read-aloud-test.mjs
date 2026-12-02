import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {testFamily} from './test-session.mjs';
const base=process.env.TEST_URL||'http://localhost:3218';
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});await testFamily(context,base);
 await context.addInitScript(()=>{window.spoken=[];window.cancels=0;window.speechError=null;window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};Object.defineProperty(window,'speechSynthesis',{value:{cancel(){window.cancels++;},getVoices(){return[{lang:'vi-VN',name:'Test Vietnamese'}];},speak(u){window.spoken.push({text:u.text,lang:u.lang,voice:u.voice?.name});setTimeout(()=>window.speechError?u.onerror?.({error:window.speechError}):u.onend?.(),5);}}});});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const answer='Mình đã lắng nghe chia sẻ của bạn. Đây là nội dung phản hồi bằng tiếng Việt. '.repeat(5).trim();
 await page.route('**/api/chat',async route=>{const input=route.request().postDataJSON();const userMessage=await context.request.post(base+'/api/transcripts',{data:{threadId:input.threadId,role:'user',text:input.text}}).then(r=>r.json());const message=await context.request.post(base+'/api/transcripts',{data:{threadId:input.threadId,role:'assistant',text:answer}}).then(r=>r.json());await route.fulfill({json:{message,userMessage,searched:true}});});
 for(const mode of ['companion','meals','medicine']){
  await page.goto(base+'/#'+mode);await page.waitForFunction(mode=>document.body.dataset.page===mode,mode);await page.locator('#chat-input').waitFor();await page.evaluate(()=>window.spoken=[]);assert.equal(await page.locator('.prompt-chip').count(),0);
  await page.locator('#chat-input').fill('Xin chào');await page.locator('#send-button').click();await page.locator('.message.assistant').waitFor();await page.waitForFunction(()=>window.spoken.map(s=>s.text).join('').trim().length>300&&document.querySelector('#read-status').textContent==='');
  const spoken=await page.evaluate(()=>window.spoken);assert.equal(spoken.map(s=>s.text).join('').trim(),answer);assert.ok(spoken.every(s=>s.lang==='vi-VN'&&s.voice==='Test Vietnamese'));
  await page.locator('#read-toggle').click();await page.evaluate(()=>window.spoken=[]);await page.locator('#chat-input').fill('Một câu nữa');await page.locator('#send-button').click();await page.locator('.message.assistant').nth(1).waitFor();assert.equal(await page.evaluate(()=>window.spoken.length),0);
  await page.locator('.read-message').first().click();await page.waitForFunction(()=>window.spoken.length>0);await page.getByRole('button',{name:'Dừng đọc',exact:true}).click();await page.locator('#read-toggle').click();
 }
 await page.evaluate(()=>window.speechError='not-allowed');await page.locator('.read-message').first().click();await page.locator('#read-status').filter({hasText:'cho phép'}).waitFor();
 await page.reload();await page.locator('#read-toggle').waitFor();assert.equal(await page.evaluate(()=>window.spoken.length),0);
 assert.deepEqual(errors,[]);console.log('PASS: all three modes auto-read full responses, Vietnamese voice selection, chunks, mute preference, manual replay, stop, autoplay error and no history autoplay (speech engine simulated).');
}finally{await browser.close();}
