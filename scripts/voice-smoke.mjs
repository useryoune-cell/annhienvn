import { testFamily } from './test-session.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const base = process.env.TEST_URL || 'http://localhost:3218';
const browser = await chromium.launch({ headless: true, ...(process.env.TEST_CHROMIUM ? { executablePath: process.env.TEST_CHROMIUM } : {}), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['microphone'] });
const page = await context.newPage();
const errors = []; const createdThreads = []; const assessments = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/api/voice/options', route => route.fulfill({ json: { capabilities: {}, voices: { data: [{ id: 'test-voice', name: 'Giọng kiểm thử' }] }, legacy: false, needsTts: false } }));
await page.route('**/api/voice/session', route => {
 createdThreads.push(route.request().postDataJSON().threadId);
 return route.fulfill({ json: { transport:'realtime_proxy', url:'/api/voice/realtime?token='+'a'.repeat(64), max_seconds:60 } });
});
await page.route('**/api/health/audio-assessment', route => {
 const payload=route.request().postDataJSON();assessments.push(payload);
 return route.fulfill({status:202,json:{jobId:'test-voice-job',status:'queued',audioStored:false}});
});
await page.route('**/api/health/audio-assessment/*',route=>route.fulfill({json:{status:'done',result:{quality:'poor',cough:'uncertain',hoarse_voice:'uncertain',labored_breathing:'uncertain',evidence:'Mẫu kiểm thử'},sharedWithAdmin:false}}));
await page.routeWebSocket(/\/api\/voice\/realtime\?token=/, socket => {
 const send = event => socket.send(JSON.stringify(event)); let receivedAudio = false;
 setTimeout(() => send({ type: 'session.updated' }), 100);
 socket.onMessage(message => {
  const event = JSON.parse(message);
  if (event.type === 'input_audio_buffer.append' && !receivedAudio) {
   receivedAudio = true;
   send({ type: 'input_audio_buffer.speech_started' });
   send({ type: 'input_audio_buffer.speech_stopped' });
   send({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'item-test', transcript: 'Hôm nay mình muốn tâm sự.' });
   send({ type: 'response.created', response: { id: 'response-test' } });
   send({ type: 'response.output_audio_transcript.delta', response_id: 'response-test', delta: 'Mình ở đây để lắng nghe bạn.' });
   send({ type: 'response.done', response: { id: 'response-test', status: 'completed' } });
   send({ type: 'response.output_audio.delta', response_id: 'response-test', delta: Buffer.alloc(9600).toString('base64') });
   send({ type: 'response.output_audio.done', response_id: 'response-test' });
  }
 });
});
try {
 await testFamily(context,base);
 await page.goto(base);
 await page.locator('#app-shell').waitFor({ state: 'visible' });
 await page.locator('.main-nav [data-page=companion]').click();await page.locator('#chat-voice-open').click(); await page.locator('#voice-select').selectOption('test-voice');
 await page.locator('#record-consent').check(); await page.locator('#voice-start').click();
 await page.waitForFunction(()=>!document.querySelector('#voice-active-controls').hidden);
 await page.locator('.message.assistant').waitFor(); await page.locator('.message.user').waitFor();
 const queued=page.waitForResponse(response=>response.url().endsWith('/api/health/audio-assessment')&&response.request().method()==='POST');
 await page.locator('#mobile-voice-stop').click(); await queued; await page.waitForFunction(()=>document.querySelector('#voice-status').textContent==='Phiên đã kết thúc');
 const thread = await context.request.get(base + '/api/threads/' + createdThreads[0]).then(r => r.json());
 assert.equal(thread.messages.length, 2); assert.equal(thread.files.filter(f => f.mime.startsWith('audio/')).length, 0);
 assert.equal(assessments.length,1);assert.equal(assessments[0].consent,true);assert.ok(Buffer.from(assessments[0].audio,'base64').length>=24000);
 await page.reload(); await page.locator('#app-shell').waitFor({ state: 'visible' });await page.locator('#tool-tab-details').click(); await page.locator('#tool-history .thread-button').first().click(); await page.locator('.message.assistant').waitFor();
 assert.equal(await page.locator('audio').count(), 0); await page.screenshot({ path: 'artifacts/voice-history-test.png', fullPage: true });
 assert.deepEqual(errors, []);
 console.log('PASS: simulated realtime audio → transcript and AI text saved; raw audio sent for ephemeral assessment but not stored. Provider connection and assessment are mocked.');
} catch (error) {
 console.log('Voice UI:', await page.locator('#voice-status').textContent(), await page.locator('#voice-config-error').textContent());
 console.log('Browser errors:', JSON.stringify(errors));
 await page.screenshot({ path: 'artifacts/voice-error.png', fullPage: true });
 throw error;
} finally {
 for (const threadId of new Set(createdThreads)) await context.request.delete(base + '/api/threads/' + threadId).catch(() => {});
 await browser.close();
}
