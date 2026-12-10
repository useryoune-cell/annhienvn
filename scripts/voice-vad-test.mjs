import assert from 'node:assert/strict';
import {SkyTruongVoice} from '../public/skytruong-voice-client.js';

const events=[];
const voice=new SkyTruongVoice({createSession:async()=>({}),onEvent:event=>events.push(event.type)});
voice.realtimeNative=true;
voice.socket={readyState:1};
globalThis.WebSocket={OPEN:1};
const sent=[];
voice.send=event=>sent.push(event.type);
voice.interrupt=()=>{};
voice.respond=()=>{sent.push('response.create');};
const frame=(amplitude)=>{
 const bytes=new ArrayBuffer(1920),view=new DataView(bytes);
 for(let i=0;i<960;i++)view.setInt16(i*2,(i%2?1:-1)*Math.round(amplitude*32767),true);
 voice.captureTurn(bytes);
};
for(let i=0;i<60;i++)frame(.004);
for(let i=0;i<4;i++)frame(.08);
for(let i=0;i<25;i++)frame(.004);
assert.equal(sent.includes('response.create'),false,'short noise must not trigger a reply');
for(let i=0;i<25;i++)frame(.08);
for(let i=0;i<20;i++)frame(.004);
assert.equal(sent.filter(type=>type==='response.create').length,1,'clear speech must trigger one reply');
assert.ok(events.includes('input_audio_buffer.speech_started'));
console.log('PASS: VAD ignores silence and short noise, then accepts a sustained utterance.');
