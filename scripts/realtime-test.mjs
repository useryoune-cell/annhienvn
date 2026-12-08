import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {scryptSync} from 'node:crypto';
import {pythonCommand} from './python-server.mjs';
import assert from 'node:assert/strict';
import {SkyTruongVoice} from '../public/skytruong-voice-client.js';
// A one-second generated reply is interrupted after only 250 ms were heard.
const sent=[];
const voice=new SkyTruongVoice({createSession:async()=>({})});
voice.realtimeNative=true;
voice.socket={readyState:WebSocket.OPEN,send:raw=>sent.push(JSON.parse(raw))};
voice.context={currentTime:10,state:'running',destination:{},
 createBuffer:(_channels,length)=>({duration:length/24000,getChannelData:()=>new Float32Array(length)}),
 createBufferSource:()=>({connect(){},disconnect(){},start(){},stop(){}})};
voice.handle(JSON.stringify({type:'response.created',response:{id:'response_test'}}));
voice.handle(JSON.stringify({type:'response.output_audio.delta',response_id:'response_test',item_id:'item_test',content_index:0,delta:Buffer.alloc(48000).toString('base64')}));
voice.context.currentTime=10.33;voice.interrupt();
const truncated=sent.find(event=>event.type==='conversation.item.truncate');
assert.equal(truncated.item_id,'item_test');assert.equal(truncated.content_index,0);assert.ok(truncated.audio_end_ms>=249&&truncated.audio_end_ms<=250);
assert.equal(voice.sources.size,0);voice.interrupt();
assert.equal(sent.filter(event=>event.type==='conversation.item.truncate').length,1);
console.log('PASS: native OpenAI audio events; interruption truncates unheard audio and stops playback.');
const playbackEvents=[];
const blocked=new SkyTruongVoice({createSession:async()=>({}),onEvent:event=>playbackEvents.push(event.type)});
blocked.realtimeNative=true;
blocked.context={currentTime:0,state:'suspended',destination:{},resume:async()=>{throw Error('gesture required')},close:async()=>{},
 createBuffer:(_channels,length)=>({duration:length/24000,getChannelData:()=>new Float32Array(length)}),
 createBufferSource:()=>({connect(){},disconnect(){},start(){},stop(){}})};
blocked.handle(JSON.stringify({type:'response.output_audio.delta',response_id:'reply',delta:Buffer.alloc(9600).toString('base64')}));
await new Promise(resolve=>setTimeout(resolve,0));
assert.ok(playbackEvents.includes('skytruong.client.audio_blocked'));
blocked.context.resume=async()=>{blocked.context.state='running'};
await blocked.resume();
assert.ok(playbackEvents.includes('skytruong.client.audio_ready'));
blocked.close();
console.log('PASS: blocked mobile audio keeps the Voice session open and resumes after a user tap.');
const password='Legacy-Test-Only-123',salt='0123456789abcdef0123456789abcdef';
const fixture={password,salt,hash:scryptSync(password,salt,64).toString('hex')};
const child=spawn(pythonCommand(),['scripts/test_realtime.py'],{env:{...process.env,LEGACY_SCRYPT_FIXTURE:JSON.stringify(fixture)},stdio:'inherit',windowsHide:true});
const [code]=await once(child,'exit');process.exitCode=code??1;
