import { chromium } from '@playwright/test';
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const base=process.env.TEST_URL||'https://annhienvn.onrender.com';
const folder='artifacts/live';mkdirSync(folder,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
const owner=await browser.newContext({viewport:{width:1440,height:1040}}),guest=await browser.newContext({viewport:{width:390,height:844}}),outsider=await browser.newContext();
const page=await owner.newPage(),phone=await guest.newPage();
const credentials={name:'Nguyễn An',email:`render-qa-${Date.now()}@example.test`,password:randomBytes(18).toString('base64url')};
writeFileSync(folder+'/private-test-account.json',JSON.stringify(credentials,null,2));
const checks=[],threads=[],errors=[];let memberId;
for(const tab of [page,phone])tab.on('pageerror',e=>errors.push(e.message));
async function check(name,fn){const time=Date.now();try{await fn();checks.push({name,status:'PASS',ms:Date.now()-time});console.log('PASS:',name);}catch(e){checks.push({name,status:'FAIL',error:e.message});throw e;}}
async function json(response,status=200){const result=await response.json();assert.equal(response.status(),status,JSON.stringify(result));return result;}
async function screenshot(name,selector){await (selector?page.locator(selector):page).screenshot({path:folder+'/'+name+'.png',...(selector?{}:{fullPage:true})});}
async function newThread(mode,client=owner){const t=await json(await client.request.post(base+'/api/threads',{data:{mode}}),201);threads.push({id:t.id,client});return t;}
try{
 await check('Render live health and deployed code fingerprint',async()=>{
  assert.equal((await owner.request.get(base+'/health',{timeout:120000})).status(),200);
  for(const path of ['app.js','sw.js','index.html']){
   const response=await owner.request.get(base+'/'+(path==='index.html'?'':path),{timeout:120000});assert.equal(response.status(),200);
   const actual=(await response.body()).toString().replaceAll('\r\n','\n'),expected=readFileSync('public/'+path,'utf8').replaceAll('\r\n','\n');assert.equal(actual,expected,'Render is not on the latest code: '+path);
   checks.push({name:'SHA256 '+path,status:'PASS',sha256:createHash('sha256').update(actual).digest('hex')});
  }
 });
 await check('Live registration enters app without a family',async()=>{
  await page.goto(base,{timeout:120000});await page.locator('#login-form').waitFor({state:'visible'});await screenshot('01-entry');
  await page.locator('[data-auth=register]').click();assert.equal(await page.locator('#register-family').count(),0);
  await page.locator('#register-name').fill(credentials.name);await page.locator('#register-email').fill(credentials.email);await page.locator('#register-password').fill(credentials.password);await screenshot('02-register','#auth-entry');
  await page.locator('#register-form button[type=submit]').click();await page.locator('#app-shell').waitFor({state:'visible',timeout:60000});await page.locator('#no-family-banner').waitFor({state:'visible'});
  const me=await json(await owner.request.get(base+'/api/auth'));assert.equal(me.family,null);assert.equal(me.member,null);await screenshot('03-account-home');
 });
 let code;
 await check('Create family inside the live app and receive invitation code',async()=>{
  await page.locator('#no-family-banner button').click();await page.locator('#create-family-name').fill('Gia đình minh họa');await page.locator('#create-family-relationship').fill('Con');await screenshot('04-create-family','#create-family-panel');
  await page.locator('#create-family-form button[type=submit]').click();await page.locator('#invite-panel').waitFor({state:'visible',timeout:60000});code=await page.locator('#family-invite-code').textContent();assert.match(code,/^[A-Z2-9]{10}$/);await screenshot('05-family-owner');
  assert.equal((await owner.request.get(base+'/api/auth').then(r=>r.json())).member.role,'owner');
 });
 await check('Anonymous code first then role-only profile and immediate entry',async()=>{
  await phone.goto(base,{timeout:120000});await phone.locator('[data-auth=join]').click();assert.equal(await phone.locator('#join-name').isVisible(),false);await phone.locator('#join-code').fill(code);await phone.screenshot({path:folder+'/06-code-first.png',fullPage:true});
  await phone.locator('#join-code-form button[type=submit]').click();await phone.locator('#join-name').waitFor({state:'visible',timeout:60000});assert.equal((await guest.request.get(base+'/api/auth').then(r=>r.json())).authenticated,false);
  await phone.locator('#join-relationship').fill('Mẹ');await phone.screenshot({path:folder+'/07-anonymous-profile.png',fullPage:true});await phone.locator('#join-relationship').press('Enter');await phone.locator('#app-shell').waitFor({state:'visible',timeout:60000});
  const me=await json(await guest.request.get(base+'/api/auth'));assert.equal(me.user.anonymous,true);assert.equal(me.member.status,'active');assert.equal(me.member.name,'Mẹ');assert.equal(me.member.relationship,'Mẹ');memberId=me.member.id;
  await phone.reload();await phone.locator('#app-shell').waitFor({state:'visible'});assert.equal((await guest.request.get(base+'/api/auth').then(r=>r.json())).member.id,memberId);
 });
 await check('Live sharing and private audio permission checks',async()=>{
  const privateThread=await newThread('companion',guest);assert.equal(privateThread.shared,0);
  await json(await guest.request.post(base+'/api/transcripts',{data:{threadId:privateThread.id,role:'user',text:'Nội dung kiểm thử riêng tư, không phải dữ liệu sức khỏe thật.'}}),201);
  assert.equal((await owner.request.get(base+'/api/threads/'+privateThread.id)).status(),404);assert.equal((await outsider.request.get(base+'/api/threads/'+privateThread.id)).status(),401);
  const wav=Buffer.alloc(4844);wav.write('RIFF');wav.writeUInt32LE(4836,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(24000,24);wav.writeUInt32LE(48000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(4800,40);
  const audio=await json(await guest.request.post(base+'/api/recordings',{data:{threadId:privateThread.id,mime:'audio/wav',speaker:'user',audio:wav.toString('base64')}}),201);
  assert.equal((await owner.request.get(base+'/api/files/'+audio.id)).status(),404);
  await json(await guest.request.patch(base+'/api/threads/'+privateThread.id,{data:{shared:true}}));assert.equal((await owner.request.get(base+'/api/files/'+audio.id)).status(),200);assert.equal((await owner.request.delete(base+'/api/threads/'+privateThread.id)).status(),403);
  await json(await guest.request.patch(base+'/api/threads/'+privateThread.id,{data:{shared:false}}));assert.equal((await owner.request.get(base+'/api/files/'+audio.id)).status(),404);
 });
 await check('Live text companion chat through configured SkyTruong API',async()=>{
  const t=await newThread('companion');const r=await json(await owner.request.post(base+'/api/chat',{timeout:150000,data:{threadId:t.id,text:'Đây là kiểm thử triển khai. Hãy rủ mình chơi một trò nhớ ba từ đơn giản, trả lời ngắn bằng tiếng Việt.'}}));assert.ok(r.message.text.length>20);
 });
 await check('Live image analysis, meal save, confirmed portion update and reload',async()=>{
  await page.locator('.main-nav [data-page=meals]').click();await page.locator('#image-input').setInputFiles('anh1.jpg');await page.locator('.preview-image').waitFor();await page.locator('#meal-portion').selectOption('0.5');
  await page.locator('#chat-input').fill('Ảnh này là bảng tính năng kiểm thử, không phải đồ ăn. Nói rõ điều này trong một câu, không tự ước lượng khẩu phần.');
  const wait=page.waitForResponse(r=>r.url()===base+'/api/chat'&&r.request().method()==='POST',{timeout:150000});await page.locator('#send-button').click();const result=await json(await wait);threads.push({id:result.message.thread_id,client:owner});await page.locator('.message.assistant').waitFor();
  assert.equal(await page.locator('.message-images img').count(),1);await screenshot('08-meal-chat');await page.locator('#meal-portion').selectOption('0.75');await page.locator('#save-portion').click();await page.locator('#toast').filter({hasText:'Đã cập nhật'}).waitFor();
  const state=await json(await owner.request.get(base+'/api/state'));assert.equal(state.meals.find(m=>m.thread_id===result.message.thread_id).portion,.75);
  await page.reload();await page.locator('#app-shell').waitFor({state:'visible'});await page.locator('#tool-history .thread-button').filter({hasText:'Bữa sáng'}).first().click();await page.locator('.message.assistant').waitFor();
 });
 await check('Live medication research returns actual citations',async()=>{
  const t=await newThread('medicine');const result=await json(await owner.request.post(base+'/api/chat',{timeout:150000,data:{threadId:t.id,text:'Kiểm thử kiến thức: aspirin dùng cùng warfarin có nguy cơ gì? Tra MedlinePlus/NHS và trả lời ngắn bằng tiếng Việt, có nguồn. Không kê đơn.'}}));
  assert.equal(result.searched,true);assert.ok(result.message.sources.length);checks.push({name:'Research citation evidence',status:'PASS',sources:result.message.sources.map(s=>({title:s.title,url:s.url}))});
  await page.locator('.main-nav [data-page=medicine]').click();await page.reload();await page.locator('#app-shell').waitFor({state:'visible'});await page.locator('#tool-history .thread-button').filter({hasText:'Kiểm thử kiến thức'}).click();await page.locator('.source-link').first().waitFor();await screenshot('09-medicine-research');
 });
 await check('Live Voice availability is reported without hiding provider errors',async()=>{
  await page.locator('.main-nav [data-page=companion]').click();await page.waitForFunction(()=>document.querySelector('#voice-select').dataset.loaded==='true'||!document.querySelector('#voice-config-error').hidden);
  const optionsResponse=await owner.request.get(base+'/api/voice/options',{timeout:150000});const options=await optionsResponse.json();
  const t=await newThread('companion');const response=await owner.request.post(base+'/api/voice/session',{timeout:150000,data:{threadId:t.id,voice:options.configuredVoice||'Trúc Ly'}});const voice=await response.json();
  checks.push({name:'Live Voice provider session',status:response.ok()?'SESSION_CREATED':'BLOCKED',http:response.status(),code:voice.code||null,note:response.ok()?'Token created; live conversation not exercised.':voice.error});
  await screenshot('10-companion-voice');
 });
 await check('Live PWA assets, mobile navigation and offline shell',async()=>{
  const manifest=await owner.request.get(base+'/manifest.webmanifest').then(r=>r.json());assert.equal(manifest.display,'standalone');for(const i of manifest.icons)assert.equal((await owner.request.get(base+i.src)).status(),200);
  await phone.locator('.mobile-nav [data-page=family]').click();await phone.screenshot({path:folder+'/11-member-family-mobile.png',fullPage:true});assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await phone.evaluate(()=>navigator.serviceWorker.ready);await guest.setOffline(true);await phone.reload();await phone.locator('#offline-banner').waitFor({state:'visible'});await guest.setOffline(false);
 });
 assert.deepEqual(errors,[]);console.log('PASS: live browser has no uncaught JavaScript errors.');
}catch(error){console.error(error.message);try{await page.screenshot({path:folder+'/error.png',fullPage:true});}catch{}process.exitCode=1;}
finally{
 for(const t of threads)try{await t.client.request.delete(base+'/api/threads/'+t.id);}catch{}
 if(memberId)try{await owner.request.patch(base+'/api/family/members/'+memberId,{data:{action:'remove'}});}catch{}
 try{await owner.request.post(base+'/api/family/code',{data:{}});}catch{}
 writeFileSync(folder+'/report.json',JSON.stringify({testedAt:new Date().toISOString(),url:base,applicationCommit:'6a71561',checks,jsErrors:errors,cleanup:'Test conversation histories removed; guest revoked and pictured invitation code rotated. Demo owner account remains.'},null,2));
 await browser.close();
}
