import WebSocket from 'ws';
import {realtimeSession} from '../realtime.mjs';
// Configuration/handshake probe only. Does not open a mic or send personal audio.
const key=process.env.SKYTRUONG_VOICE_API_KEY||process.env.SKYTRUONG_API_KEY;
if(!key){console.log(JSON.stringify({connected:false,code:'missing_api_key'}));process.exitCode=1;}
else await new Promise(resolve=>{
 const socket=new WebSocket('wss://api.skytruong.com/v1/realtime?model=gpt-realtime-2.1',{headers:{Authorization:'Bearer '+key},handshakeTimeout:12000});let settled=false;
 const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);console.log(JSON.stringify(result));process.exitCode=result.connected?0:1;if(socket.readyState===WebSocket.OPEN)socket.close();else socket.terminate();resolve();};
 const timer=setTimeout(()=>finish({connected:false,code:'timeout'}),15000);
 socket.on('unexpected-response',(_req,res)=>{let body='';res.on('data',chunk=>{if(body.length<4000)body+=chunk;});res.on('end',()=>{let code='provider_error';try{code=JSON.parse(body).error?.code||code;}catch{}finish({connected:false,httpStatus:res.statusCode,code});});});
 socket.on('error',()=>finish({connected:false,code:'connection_error'}));socket.on('close',()=>{if(!settled)finish({connected:false,code:'connection_closed'});});
 socket.on('message',bytes=>{let event;try{event=JSON.parse(bytes);}catch{return;}if(event.type==='session.created')socket.send(JSON.stringify(realtimeSession({voice:process.env.SKYTRUONG_VOICE_ID||'marin',instructions:'Reply in Vietnamese.'})));if(event.type==='session.updated')finish({connected:true,model:'gpt-realtime-2.1',voice:process.env.SKYTRUONG_VOICE_ID||'marin',pcmHz:24000,audioTested:false});if(event.type==='error')finish({connected:false,code:event.error?.code||'provider_error'});});
});
