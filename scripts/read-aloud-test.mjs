import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {testFamily} from './test-session.mjs';
const base=process.env.TEST_URL||'http://localhost:3218';
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});await testFamily(context,base);
 await context.addInitScript(()=>{window.spoken=[];window.cancels=0;window.speechError=null;window.playbackStarts=0;window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};Object.defineProperty(window,'speechSynthesis',{value:{cancel(){window.cancels++;},getVoices(){return[{lang:'vi-VN',name:'Test Vietnamese'}];},speak(u){window.spoken.push({text:u.text,lang:u.lang,voice:u.voice?.name});setTimeout(()=>window.speechError?u.onerror?.({error:window.speechError}):u.onend?.(),5);}}});const NativeAudioContext=window.AudioContext;window.AudioContext=class extends NativeAudioContext{createBufferSource(){const source=super.createBufferSource(),start=source.start.bind(source);source.start=(...args)=>{window.playbackStarts++;return start(...args)};return source}};});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const answer='Mình đã lắng nghe chia sẻ của bạn. Đây là nội dung phản hồi bằng tiếng Việt. '.repeat(5).trim();
 await page.route('**/api/chat',async route=>{const input=route.request().postDataJSON();const userMessage=await context.request.post(base+'/api/transcripts',{data:{threadId:input.threadId,role:'user',text:input.text}}).then(r=>r.json());const message=await context.request.post(base+'/api/transcripts',{data:{threadId:input.threadId,role:'assistant',text:answer}}).then(r=>r.json());await route.fulfill({json:{message,userMessage,searched:true}});});
 await page.route('**/api/voice/read/session',route=>route.fulfill({json:{transport:'realtime_proxy',url:'/api/voice/realtime?token='+'a'.repeat(64)}}));
 await page.routeWebSocket(/\/api\/voice\/realtime\?token=/,socket=>{const send=event=>socket.send(JSON.stringify(event));setTimeout(()=>send({type:'session.updated'}),10);socket.onMessage(raw=>{if(JSON.parse(raw).type==='response.create'){send({type:'response.created',response:{id:'read-test'}});send({type:'response.output_audio.delta',response_id:'read-test',delta:Buffer.alloc(9600).toString('base64')});send({type:'response.output_audio.done',response_id:'read-test'});send({type:'response.done',response:{id:'read-test'}});}});});
 for(const mode of ['companion','meals','medicine']){
  await page.goto(base+'/#'+mode);await page.waitForFunction(mode=>document.body.dataset.page===mode,mode);await page.locator('#chat-input').waitFor();await page.evaluate(()=>{window.spoken=[];window.playbackStarts=0});assert.equal(await page.locator('.prompt-chip').count(),0);
  await page.locator('#chat-input').fill('Xin chào');await page.locator('#send-button').click();await page.locator('.message.assistant').waitFor();
  if(mode==='companion'){await page.waitForFunction(()=>window.playbackStarts>0);assert.equal(await page.evaluate(()=>window.spoken.length),0);}
  else{await page.waitForFunction(()=>window.spoken.map(s=>s.text).join('').trim().length>300&&document.querySelector('#read-status').textContent==='');const spoken=await page.evaluate(()=>window.spoken);assert.equal(spoken.map(s=>s.text).join('').trim(),answer);assert.ok(spoken.every(s=>s.lang==='vi-VN'&&s.voice==='Test Vietnamese'));}
  await page.locator('#read-toggle').click();await page.evaluate(()=>{window.spoken=[];window.playbackStarts=0});await page.locator('#chat-input').fill('Một câu nữa');await page.locator('#send-button').click();await page.locator('.message.assistant').nth(1).waitFor();assert.equal(await page.evaluate(()=>window.spoken.length+window.playbackStarts),0);
  await page.locator('.read-message').first().click();await page.waitForFunction(mode=>mode==='companion'?window.playbackStarts>0:window.spoken.length>0,mode);await page.getByRole('button',{name:'Dừng đọc',exact:true}).click();await page.locator('#read-toggle').click();
 }
 await page.evaluate(()=>window.speechError='not-allowed');await page.locator('.read-message').first().click();await page.locator('#read-status').filter({hasText:'cho phép'}).waitFor();
 await page.reload();await page.locator('#read-toggle').waitFor();assert.equal(await page.evaluate(()=>window.spoken.length),0);
 assert.deepEqual(errors,[]);console.log('PASS: companion uses Realtime audio; other modes use device speech; mute, replay, stop and no history autoplay (providers simulated).');
}finally{await browser.close();}
