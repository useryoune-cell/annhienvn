import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';

const browser=await chromium.launch({headless:true,...(process.env.TEST_CHROMIUM?{executablePath:process.env.TEST_CHROMIUM}:{})});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.goto(process.env.TEST_URL||'http://localhost:3218');
 await page.evaluate(async()=>{
  const {mountCameraPulse}=await import('/camera-pulse.js');
  document.body.innerHTML='<main id="camera-test"></main>';
  window.pulseSpeech=[];
  const source=document.createElement('canvas');source.width=320;source.height=240;
  const paint=source.getContext('2d');let frame=0;
  const draw=()=>{const wave=Math.sin(2*Math.PI*72*frame/600);paint.fillStyle=`rgb(${Math.round(170+8*wave)},${Math.round(70+4*wave)},20)`;paint.fillRect(0,0,320,240);frame++;};
  draw();const timer=setInterval(draw,100);
  const stream=source.captureStream(10);const track=stream.getVideoTracks()[0];
  track.getCapabilities=()=>({torch:true});track.applyConstraints=async()=>{};
  navigator.mediaDevices.getUserMedia=async()=>stream;
  const card=mountCameraPulse({post:async()=>({}),onResponse:text=>window.pulseSpeech.push(text)});
  document.querySelector('#camera-test').append(card);
  window.stopPulseFixture=()=>{clearInterval(timer);stream.getTracks().forEach(item=>item.stop());};
 });
 await page.locator('[data-start]').click();
 await page.waitForFunction(()=>document.querySelector('.camera-pulse-status')?.textContent==='Đã lưu vào Sổ nhịp mạch.',null,{timeout:42000});
 const result=await page.evaluate(()=>({bpm:Number(document.querySelector('[data-bpm]').textContent),spo2:Number(document.querySelector('[data-spo2-value]').textContent),spoken:window.pulseSpeech,canReplay:!document.querySelector('[data-read-result]').hidden,cameraHidden:document.querySelector('.camera-pulse video').hidden}));
 assert.ok(Math.abs(result.bpm-72)<=3,JSON.stringify(result));
 assert.ok(result.spo2>=70&&result.spo2<=100,JSON.stringify(result));
 assert.equal(result.cameraHidden,true,'camera source must not cover the measurement controls');
 assert.ok(result.spoken.some(text=>text.includes('Nhịp mạch ước tính')&&text.includes('oxy trong máu')),JSON.stringify(result));
 assert.equal(await page.locator('[data-research], [data-spo2-uncertainty], [data-camera-diagnostics]').count(),0);
 assert.equal(result.canReplay,true);
 await page.evaluate(()=>window.stopPulseFixture());
 await page.evaluate(async()=>{
  const {mountCameraPulse}=await import('/camera-pulse.js');
  document.body.innerHTML='<main id="camera-test"></main>';
  const source=document.createElement('canvas');source.width=320;source.height=240;
  const paint=source.getContext('2d');let frame=0;
  const draw=()=>{
   const wave=Math.sin(2*Math.PI*72*frame/600);
   paint.fillStyle=`rgb(${Math.round(170+8*wave)},${Math.round(80+4*wave)},20)`;paint.fillRect(0,0,160,120);
   paint.fillStyle=`rgb(${Math.round(170-8*wave/3)},${Math.round(80+4*wave)},20)`;
   paint.fillRect(160,0,160,120);paint.fillRect(0,120,320,120);frame++;
  };
  draw();const timer=setInterval(draw,100),stream=source.captureStream(10),track=stream.getVideoTracks()[0];
  track.getCapabilities=()=>({torch:true});track.applyConstraints=async()=>{};
  navigator.mediaDevices.getUserMedia=async()=>stream;
  document.querySelector('#camera-test').append(mountCameraPulse({post:async()=>({})}));
  window.stopPulseFixture=()=>{clearInterval(timer);stream.getTracks().forEach(item=>item.stop());};
 });
 await page.locator('[data-start]').click();
 await page.waitForFunction(()=>document.querySelector('.camera-pulse-status')?.textContent==='Đã lưu vào Sổ nhịp mạch.',null,{timeout:47000});
 assert.ok(Number(await page.locator('[data-spo2-value]').textContent())>=70,'a clear quadrant should recover RGB when the full-frame red signal cancels');
 await page.evaluate(()=>window.stopPulseFixture());
 await page.evaluate(async()=>{
  const {mountCameraPulse}=await import('/camera-pulse.js');
  document.body.innerHTML='<main id="camera-test"></main>';
  const source=document.createElement('canvas');source.width=320;source.height=240;
  source.getContext('2d').fillStyle='rgb(170,4,20)';source.getContext('2d').fillRect(0,0,320,240);
  const stream=source.captureStream(10),track=stream.getVideoTracks()[0];
  track.getCapabilities=()=>({torch:true});track.applyConstraints=async()=>{};
  navigator.mediaDevices.getUserMedia=async()=>stream;
  document.querySelector('#camera-test').append(mountCameraPulse({post:async()=>({})}));
  window.stopPulseFixture=()=>stream.getTracks().forEach(item=>item.stop());
 });
 await page.locator('[data-start]').click();
 await page.waitForFunction(()=>document.querySelector('.camera-pulse-status')?.textContent?.includes('Màu xanh lá đang quá tối'),null,{timeout:6000});
 await page.locator('[data-stop]').click();await page.evaluate(()=>window.stopPulseFixture());
 console.log('PASS: clear camera regions recover RGB, and dark green is reported during capture.');
}finally{await browser.close();}
