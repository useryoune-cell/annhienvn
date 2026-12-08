import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { testFamily } from './test-session.mjs';

const base=process.env.TEST_URL||'http://localhost:3218';
const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{}),args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
const context=await browser.newContext({viewport:{width:390,height:844},permissions:['microphone']});
const page=await context.newPage();const threads=[];const errors=[];
page.on('pageerror',error=>errors.push(error.message));
await context.addInitScript(()=>{
 window.fallbackSpeech=[];
 window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
 Object.defineProperty(window,'speechSynthesis',{value:{cancel(){},getVoices(){return[{lang:'vi-VN',name:'Tiếng Việt'}]},speak(utterance){window.fallbackSpeech.push(utterance.text);setTimeout(()=>utterance.onend?.(),100)}}});
});
await page.route('**/api/voice/options',route=>route.fulfill({json:{voices:{data:[{id:'marin',name:'Marin'}]},configuredVoice:'marin',needsTts:false}}));
await page.route('**/api/voice/session',route=>{threads.push(route.request().postDataJSON().threadId);return route.fulfill({json:{transport:'realtime_proxy',url:'/api/voice/realtime?token='+'b'.repeat(64),max_seconds:60}})});
await page.route('**/api/health/audio-assessment',route=>route.fulfill({status:202,json:{jobId:'test-fallback',status:'queued',audioStored:false}}));
await page.route('**/api/health/audio-assessment/*',route=>route.fulfill({json:{status:'done',result:{quality:'poor',cough:'uncertain'},sharedWithAdmin:false}}));
await page.routeWebSocket(/\/api\/voice\/realtime\?token=/,socket=>{
 setTimeout(()=>socket.send(JSON.stringify({type:'skytruong.queue.waiting'})),50);
 setTimeout(()=>socket.send(JSON.stringify({type:'session.updated'})),600);
 setTimeout(()=>{socket.send(JSON.stringify({type:'response.created',response:{id:'text-only'}}));socket.send(JSON.stringify({type:'response.output_audio_transcript.delta',response_id:'text-only',delta:'Bà ơi, con đang nghe đây.'}));socket.send(JSON.stringify({type:'response.done',response:{id:'text-only',status:'completed'}}));},1200);
 setTimeout(()=>{socket.send(JSON.stringify({type:'response.created',response:{id:'blocked-audio'}}));socket.send(JSON.stringify({type:'response.output_audio_transcript.delta',response_id:'blocked-audio',delta:'Bà ơi, con vẫn ở đây.'}));socket.send(JSON.stringify({type:'response.output_audio.delta',response_id:'blocked-audio',delta:Buffer.alloc(9600).toString('base64')}));socket.send(JSON.stringify({type:'skytruong.client.audio_blocked'}));socket.send(JSON.stringify({type:'response.done',response:{id:'blocked-audio',status:'completed'}}));},4200);
});
try{
 await testFamily(context,base);await page.goto(base+'/#companion');await page.locator('#app-shell').waitFor({state:'visible'});
 await page.locator('#chat-voice-open').click();
 await page.locator('#mobile-voice-label').getByText('Đang chờ đến lượt Voice').waitFor();
 await page.waitForFunction(()=>window.fallbackSpeech.length>0,null,{timeout:15000});
 assert.match((await page.evaluate(()=>window.fallbackSpeech[0])),/Bà ơi, con đang nghe đây/);
 await page.waitForFunction(()=>window.fallbackSpeech.length>1,null,{timeout:15000});
 assert.match((await page.evaluate(()=>window.fallbackSpeech[1])),/Bà ơi, con vẫn ở đây/);
 assert.equal(await page.locator('#mobile-voice-audio').isVisible(),true);
 assert.deepEqual(errors,[]);
 console.log('PASS: transcript-only and blocked-audio replies are read aloud on the device; speaker control stays visible.');
}finally{await page.locator('#mobile-voice-stop').click().catch(()=>{});for(const id of new Set(threads))await context.request.delete(base+'/api/threads/'+id).catch(()=>{});await browser.close();}
