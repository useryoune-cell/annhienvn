import { testFamily } from './test-session.mjs';
import { chromium, request } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const base = process.env.TEST_URL || 'http://localhost:3218';
const http = await request.newContext({ baseURL: base });
const browser = await chromium.launch({ headless: true, ...(process.env.TEST_CHROMIUM ? { executablePath: process.env.TEST_CHROMIUM } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const createdThreads = []; const checks = []; const errors = [];
const previous = process.env.TEST_RESUME === '1' && existsSync('artifacts/system-test-report.json') ? JSON.parse(readFileSync('artifacts/system-test-report.json', 'utf8')).checks : [];
mkdirSync('artifacts', { recursive: true });
page.on('pageerror', error => errors.push(error.message));
async function check(name, callback) {
 const passed = previous.find(c => c.name === name && c.status === 'PASS');
 if (passed) { checks.push({ ...passed, reused: true }); console.log('ALREADY PASS:', name); return; }
 const started = Date.now();
 try { await callback(); checks.push({ name, status: 'PASS', ms: Date.now() - started }); console.log('PASS:', name); }
 catch (error) { checks.push({ name, status: 'FAIL', error: error.message }); throw error; }
}
async function json(response, status = 200) { const body = await response.json(); assert.equal(response.status(), status, JSON.stringify(body)); return body; }
async function thread(mode) { const data = await json(await http.post('/api/threads', { data: { mode } }), 201); createdThreads.push(data.id); return data; }
async function fixture(title, lines) {
 const fixturePage = await browser.newPage({ viewport: { width: 1200, height: 650 } });
 await fixturePage.setContent(`<html lang="vi"><meta charset="utf-8"><body style="font-family:Arial;padding:60px;background:white;color:#111;width:1000px"><p style="font-size:18px">DỮ LIỆU GIẢ LẬP — CHỈ DÙNG KIỂM THỬ</p><h1>${title}</h1>${lines.map(line => `<p style="font-size:30px;margin:30px 0">${line}</p>`).join('')}</body></html>`);
 const image = await fixturePage.screenshot(); await fixturePage.close(); return 'data:image/png;base64,' + image.toString('base64');
}
try {
 await testFamily(http,base);
 await page.context().addCookies((await http.storageState()).cookies);
 await check('Phiên tài khoản gia đình và mở app sau đăng nhập', async () => {
  const auth = await json(await http.get('/api/auth')); assert.equal(auth.authenticated, true); assert.equal(auth.loginRequired, true);
  await json(await http.get('/api/state')); await page.goto(base); await page.locator('#app-shell').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#login-screen').isVisible(), false); assert.equal(await page.locator('#logout').isVisible(), true);
 });
 await check('Chặn Origin lạ, tệp bí mật và dữ liệu không hợp lệ', async () => {
  assert.equal((await http.post('/api/threads', { headers: { Origin: 'https://invalid.example' }, data: { mode: 'companion' } })).status(), 403);
  for (const path of ['/.env.local', '/server.mjs', '/data/care.sqlite']) assert.equal((await http.get(path)).status(), 404);
  await json(await http.post('/api/threads', { data: { mode: 'invalid' } }), 400);
  await json(await http.get('/api/threads/not-found'), 404);
  const test = await thread('meals');
  await json(await http.post('/api/chat', { data: { threadId: test.id, text: '' } }), 400);
  await json(await http.post('/api/chat', { data: { threadId: test.id, text: 'x', images: [{ data: 'data:image/png;base64,YWJj' }] } }), 400);
  await json(await http.post('/api/chat', { data: { threadId: test.id, text: 'x'.repeat(10001) } }), 400);
  await json(await http.post('/api/recordings', { data: { threadId: test.id, audio: 'YWJj', mime: 'image/svg+xml', speaker: 'user' } }), 400);
  const detail = await json(await http.get('/api/threads/' + test.id)); assert.equal(detail.messages.length, 0);
 });
 await check('Chat tâm sự và trò chơi trí nhớ — API thật', async () => {
  const test = await thread('companion');
  const answer = await json(await http.post('/api/chat', { timeout: 150000, data: { threadId: test.id, text: 'Mình hơi buồn. Rủ mình chơi một trò nhớ 3 từ đơn giản nhé, trả lời ngắn.' } }));
  assert.ok(answer.message.text.length > 20);
  const detail = await json(await http.get('/api/threads/' + test.id)); assert.equal(detail.messages.length, 2);
 });
 const prescription = await fixture('ĐƠN THUỐC KIỂM THỬ', ['Thuốc 1: Warfarin 5 mg — 1 viên/ngày.', 'Thuốc 2: Aspirin 81 mg — 1 viên/ngày.', 'Không có dữ liệu bệnh nhân thật.']);
 await check('Ảnh đơn thuốc → đọc tên thuốc + research có nguồn — API thật', async () => {
  const test = await thread('medicine');
  const answer = await json(await http.post('/api/chat', { timeout: 150000, data: { threadId: test.id, text: 'Đây là đơn thuốc giả lập dùng kiểm thử. Đọc đúng hai thuốc, tra cứu nguy cơ khi dùng cùng nhau và dẫn nguồn, không chỉ định liều.', images: [{ name: 'don-thuoc-kiem-thu.png', data: prescription }] } }));
  assert.equal(answer.searched, true); assert.ok(answer.message.sources.length > 0); assert.match(answer.message.text, /warfarin/i); assert.match(answer.message.text, /aspirin/i);
  await page.goto(base + '/?test=' + Date.now() + '#medicine'); await page.locator('#app-shell').waitFor({ state: 'visible' }); await page.locator('#tool-tab-details').click(); await page.locator('#tool-history .thread-button').filter({ hasText: 'Đây là đơn thuốc' }).click(); await page.locator('.source-link').first().waitFor(); await page.screenshot({ path: 'artifacts/prescription-result.png', fullPage: true });
 });
 const lab = await fixture('PHIẾU XÉT NGHIỆM KIỂM THỬ', ['ALT: 70 U/L — khoảng tham chiếu: 0–40 U/L.', 'HbA1c: 7.2 % — khoảng tham chiếu: 4.0–5.6 %.', 'Không có dữ liệu bệnh nhân thật.']);
 await check('Ảnh xét nghiệm → đọc số/đơn vị/khoảng tham chiếu — API thật', async () => {
  const test = await thread('medicine');
  const answer = await json(await http.post('/api/chat', { timeout: 150000, data: { threadId: test.id, text: 'Đọc hai chỉ số từ phiếu giả lập, so sánh khoảng tham chiếu in trên phiếu, giải thích ngắn và không chẩn đoán.', images: [{ name: 'xet-nghiem-kiem-thu.png', data: lab }] } }));
  assert.equal(answer.searched, true); assert.match(answer.message.text, /ALT/i); assert.match(answer.message.text, /70/); assert.match(answer.message.text, /HbA1c/i); assert.match(answer.message.text, /7[.,]2/);
 });
 await check('Lưu audio, tải đúng bytes, chỉnh mức ăn và xóa cả tệp', async () => {
  const test = await thread('companion'); const wav = Buffer.alloc(1004); wav.write('RIFF'); wav.write('WAVE', 8);
  const file = await json(await http.post('/api/recordings', { data: { threadId: test.id, audio: wav.toString('base64'), mime: 'audio/wav', speaker: 'cough' } }), 201);
  const download = await http.get('/api/files/' + file.id); assert.equal(download.status(), 200); assert.deepEqual(await download.body(), wav); assert.equal(download.headers()['cache-control'], 'no-store');
  await json(await http.delete('/api/threads/' + test.id)); assert.equal((await http.get('/api/files/' + file.id)).status(), 404);
  await json(await http.patch('/api/meals/not-found', { data: { portion: .33 } }), 400);
  await json(await http.patch('/api/meals/not-found', { data: { portion: .5 } }), 404);
 });
 await check('Hiển thị nội dung AI an toàn, không thực thi HTML nhúng', async () => {
  const test = await thread('companion');
  await json(await http.post('/api/transcripts', { data: { threadId: test.id, role: 'assistant', text: '<img src=x onerror="window.TEST_XSS=1"> **Nội dung thử** [link](javascript:alert(1))' } }), 201);
  await page.goto(base + '/?test=' + Date.now() + '#companion'); await page.locator('#app-shell').waitFor({ state: 'visible' }); await page.locator('#tool-tab-details').click(); await page.locator('#tool-history .thread-button').first().click(); await page.locator('.message.assistant').waitFor();
  assert.equal(await page.locator('.message-bubble img').count(), 0); assert.equal(await page.evaluate(() => window.TEST_XSS), undefined);
  assert.equal(await page.locator('.message-bubble a[href^="javascript:"]').count(), 0);
 });
 await check('Giao diện 360/390/768/1024/1440 px, cỡ chữ lớn, tab và lịch sử', async () => {
  await thread('medicine');
  for (const width of [360, 390, 768, 1024, 1440]) {
   await page.setViewportSize({ width, height: 900 });
   for (const mode of ['home', 'meals', 'companion', 'medicine', 'history']) {
    await page.goto(base + '/#' + mode); await page.locator('#app-shell').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Tràn ngang ở ${width}/${mode}`);
    if (width <= 700 && ['meals','companion','medicine'].includes(mode)) {
     assert.equal(await page.locator('.chat-panel').isVisible(), true); await page.locator('#tool-tab-details').click(); assert.equal(await page.locator('.tool-details').isVisible(), true); await page.locator('#tool-tab-chat').click();
    }
   }
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(base + '/?test=' + Date.now() + '#companion'); await page.locator('#app-shell').waitFor({ state: 'visible' }); await page.locator('#font-size').click(); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await page.locator('#font-size').click();
  assert.ok(await page.locator('#chat-prompts .prompt-chip').count()>0);
  await page.goto(base+'/#family'); await page.locator('#family-tabs [data-family-tab=people]').click(); await page.locator('#family-contacts [data-open=history]').click(); await page.locator('[data-filter=medicine]').click();
  assert.ok(await page.locator('.history-card').count());
  await page.locator('.install-trigger').first().evaluate(button => button.click()); assert.equal(await page.locator('#install-dialog').isVisible(), true); await page.locator('#close-install').click();
  assert.deepEqual(errors, []);
 });
 await check('Realtime proxy: kiểm tra kết nối nhà cung cấp thật', async () => {
  const options=await json(await http.get('/api/voice/options'));assert.equal(options.transport,'realtime_proxy');assert.equal(options.configuredVoice,'marin');
  const test=await thread('companion');const session=await json(await http.post('/api/voice/session',{data:{threadId:test.id,voice:'marin'}}));
  const cookie=(await http.storageState()).cookies.map(c=>c.name+'='+c.value).join('; ');
  const result=await new Promise(resolve=>{const url=new URL(session.url,base);url.protocol=url.protocol==='https:'?'wss:':'ws:';const socket=new WebSocket(url,{headers:{Cookie:cookie,Origin:base}});let settled=false;const done=value=>{if(settled)return;settled=true;clearTimeout(timer);socket.close();resolve(value);};const timer=setTimeout(()=>done({code:'timeout'}),20000);socket.on('message',bytes=>{const event=JSON.parse(bytes);if(event.type==='session.updated')done({connected:true});else if(event.type==='error')done({code:event.error?.code});});socket.on('error',()=>done({code:'connection_error'}));socket.on('close',()=>done({code:'connection_closed'}));});
  if(result.connected)checks.push({name:'Realtime thật',status:'PASS',note:'Đã cấu hình phiên; chưa thử micro/loa thật.'});
  else{assert.ok(['scope_denied','invalid_api_key','rate_limit','provider_unavailable'].includes(result.code),JSON.stringify(result));checks.push({name:'Realtime thật',status:'BLOCKED',code:result.code,note:'Nhà cung cấp chưa cho phép phiên hoạt động.'});}
 });
} catch (error) {
 console.error(error); process.exitCode = 1;
} finally {
 for (const threadId of new Set(createdThreads)) await http.delete('/api/threads/' + threadId).catch(() => {});
 writeFileSync('artifacts/system-test-report.json', JSON.stringify({ date: new Date().toISOString(), checks }, null, 2));
 await browser.close(); await http.dispose();
}
