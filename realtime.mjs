import {randomBytes,createHash} from 'node:crypto';
import {WebSocket,WebSocketServer} from 'ws';
import {rateLimit} from 'express-rate-limit';

const endpoint='wss://api.skytruong.com/v1/realtime?model=gpt-realtime-2.1';
const digest=s=>createHash('sha256').update(s).digest('hex');
export const realtimeVoices=['marin'];
export function realtimeSession({voice='marin',instructions='',noiseReduction='far_field'}={}){
 return {type:'session.update',session:{type:'realtime',model:'gpt-realtime-2.1',instructions,output_modalities:['audio'],audio:{input:{format:{type:'audio/pcm',rate:24000},transcription:{model:'whisper-1',language:'vi'},turn_detection:null,noise_reduction:noiseReduction?{type:noiseReduction}:null},output:{format:{type:'audio/pcm',rate:24000},voice}}}};
}
export function installRealtime(app,db,{authenticate,key,production,makeInstructions,connect=(url,options)=>new WebSocket(url,options)}){
 const tickets=new Map(),active=new Map(),wss=new WebSocketServer({noServer:true,maxPayload:96*1024,perMessageDeflate:false});
 const valid=(req,memberId,threadId)=>{const member=authenticate(req)?.member;if(member?.id!==memberId)return false;return Boolean(db.prepare('SELECT id FROM threads WHERE id=? AND family_id=? AND member_id=?').get(threadId,member.family_id,member.id));};
 app.get('/api/voice/options',(_req,res)=>res.json({transport:'realtime_proxy',model:'gpt-realtime-2.1',voices:{data:realtimeVoices.map(id=>({id,name:id==='marin'?'Marin · mặc định':id}))},configuredVoice:process.env.SKYTRUONG_VOICE_ID||'marin',needsTts:false,capabilities:{input:{sample_rate:24000},output:{sample_rate:24000},turn_control:'client_vad',max_session_seconds:300}}));
 app.post('/api/voice/session',rateLimit({windowMs:60000,limit:8,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Vui lòng chờ trước khi mở thêm phiên Voice.'}}),(req,res)=>{
  const {threadId,voice='marin',cough=false}=req.body;
  if(!key)return res.status(503).json({error:'Máy chủ chưa có SKYTRUONG_API_KEY.',code:'missing_api_key'});
  const thread=db.prepare('SELECT * FROM threads WHERE id=? AND family_id=?').get(typeof threadId==='string'?threadId:'',req.member.family_id);
  if(!thread)return res.status(404).json({error:'Không tìm thấy cuộc trò chuyện của bạn.'});
  if(thread.member_id!==req.member.id)return res.status(thread.shared&&['owner','admin'].includes(req.member.role)?403:404).json({error:'Chỉ chủ cuộc trò chuyện được bật mic.'});
  if(!realtimeVoices.includes(voice)||typeof cough!=='boolean')return res.status(400).json({error:'Chọn giọng Realtime hợp lệ.'});
  if(thread.mode!=='companion')return res.status(400).json({error:'Chỉ mở cuộc gọi trong mục Tâm sự.'});
  if(active.has(req.member.id))return res.status(409).json({error:'Bạn đang có một phiên Voice. Kết thúc phiên đó trước.'});
  for(const [token,t]of tickets)if(t.expires<Date.now()||t.memberId===req.member.id)tickets.delete(token);
  if(tickets.size>=200)return res.status(429).json({error:'Hệ thống đang bận. Thử lại sau ít phút.'});
  const token=randomBytes(32).toString('hex');tickets.set(token,{memberId:req.member.id,threadId:thread.id,cookie:digest(req.headers.cookie||''),expires:Date.now()+60000,voice,cough,instructions:makeInstructions(thread,cough)});
  res.json({transport:'realtime_proxy',url:'/api/voice/realtime?token='+token,sample_rate:24000,input_sample_rate:24000,voice,model:'gpt-realtime-2.1',max_seconds:300,turn_control:'client_vad'});
 });
 function attach(server){
  server.on('upgrade',(req,socket,head)=>{
   let url;try{url=new URL(req.url,'http://localhost');}catch{socket.destroy();return;}
   if(url.pathname!=='/api/voice/realtime'){socket.destroy();return;}
   const token=url.searchParams.get('token'),ticket=tickets.get(token);tickets.delete(token);
   const expected=`${production?'https':'http'}://${req.headers.host}`;
   if(req.headers.origin!==expected||!ticket||ticket.expires<Date.now()||ticket.cookie!==digest(req.headers.cookie||'')||!valid(req,ticket.memberId,ticket.threadId)||active.has(ticket.memberId)){socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return;}
   wss.handleUpgrade(req,socket,head,client=>bridge(client,req,ticket));
  });
  return server;
 }
 function bridge(client,req,ticket){
  active.set(ticket.memberId,client);let upstream,ready=false,closed=false,pong=true;let frames=0,frameStart=Date.now();
  const send=event=>{if(client.readyState===WebSocket.OPEN){if(client.bufferedAmount>4*1024*1024){finish();return;}client.send(typeof event==='string'?event:JSON.stringify(event));}};
  const fail=(code,message)=>{send({type:'error',error:{code,message}});finish();};
  const timeout=setTimeout(()=>fail('session_timeout','Phiên Voice đã hết 5 phút.'),300000);
  const startup=setTimeout(()=>fail('connection_timeout','Realtime chưa phản hồi. Hãy thử lại.'),15000);
  const ping=setInterval(()=>{if(!pong||!valid(req,ticket.memberId,ticket.threadId)){finish();return;}pong=false;client.ping();},10000);
  client.on('pong',()=>pong=true);
  function finish(){if(closed)return;closed=true;clearTimeout(timeout);clearTimeout(startup);clearInterval(ping);if(active.get(ticket.memberId)===client)active.delete(ticket.memberId);if(upstream){upstream.removeAllListeners('message');if(upstream.readyState===WebSocket.CONNECTING||upstream.readyState===WebSocket.OPEN)upstream.close();}if(client.readyState===WebSocket.OPEN)client.close(1000,'Voice session ended');}
  client.on('close',finish);client.on('error',finish);
  try{upstream=connect(endpoint,{headers:{Authorization:'Bearer '+key},handshakeTimeout:12000,maxPayload:4*1024*1024,perMessageDeflate:false});}catch{fail('connection_error','Không kết nối được Realtime.');return;}
  upstream.on('unexpected-response',(_request,response)=>{const status=response.statusCode;response.resume();fail(status===401?'invalid_api_key':status===403?'scope_denied':status===429?'rate_limit':'provider_unavailable',status===403?'SkyTruong từ chối quyền truy cập WebSocket Realtime của khóa hiện tại (403).':`Kết nối SkyTruong trả lỗi ${status}.`);upstream.terminate();});
  upstream.on('error',()=>{if(!closed)fail('connection_error','Kết nối SkyTruong Realtime bị gián đoạn.');});upstream.on('close',finish);
  upstream.on('message',(bytes,binary)=>{
   if(binary){fail('protocol_error','Realtime trả dữ liệu không đúng định dạng.');return;}
   let event;try{event=JSON.parse(bytes.toString());}catch{fail('protocol_error','Không đọc được phản hồi Realtime.');return;}
   if(event.type==='session.created'){upstream.send(JSON.stringify(realtimeSession({voice:ticket.voice,instructions:ticket.instructions,noiseReduction:ticket.cough?null:process.env.SKYTRUONG_REALTIME_NOISE_REDUCTION==='near_field'?'near_field':'far_field'})));return;}
   if(event.type==='session.updated'){ready=true;clearTimeout(startup);send({type:'session.updated',session:{model:'gpt-realtime-2.1',audio:{output:{format:{type:'audio/pcm',rate:24000}}}}});return;}
   if(event.type==='error'){send({type:'error',error:{code:typeof event.error?.code==='string'?event.error.code:'provider_error',message:'SkyTruong chưa xử lý được lượt Voice. Hãy thử kết thúc và mở lại.'}});return;}
   // Never forward session credentials/configuration or arbitrary provider objects.
   if(typeof event.type==='string'&&/^(response\.|conversation\.item\.|input_audio_buffer\.|rate_limits\.)/.test(event.type))send(bytes.toString());
  });
  client.on('message',(bytes,binary)=>{
   if(!ready||closed)return;if(binary){fail('invalid_event','Chỉ nhận gói âm thanh PCM dạng JSON.');return;}
   if(Date.now()-frameStart>=1000){frames=0;frameStart=Date.now();}if(++frames>100){fail('rate_limit','Gửi âm thanh quá nhanh.');return;}
   let e;try{e=JSON.parse(bytes.toString());}catch{fail('invalid_event','Gói Voice chưa hợp lệ.');return;}
   let event;
   if(e.type==='input_audio_buffer.append'&&typeof e.audio==='string'&&e.audio.length<=20000&&/^[A-Za-z0-9+/]+={0,2}$/.test(e.audio)&&Buffer.from(e.audio,'base64').length%2===0)event={type:e.type,audio:e.audio};
   else if(['input_audio_buffer.commit','input_audio_buffer.clear'].includes(e.type))event={type:e.type};
   else if(e.type==='response.cancel')event={type:e.type,...(typeof e.response_id==='string'?{response_id:e.response_id}:{}),...(typeof e.event_id==='string'?{event_id:e.event_id}:{})};
   else if(e.type==='response.create')event={type:e.type,response:{output_modalities:['audio']}};
   else if(e.type==='conversation.item.create'){const item=e.item,content=item?.content;if(item?.role==='user'&&item.type==='message'&&Array.isArray(content)&&content.length===1&&content[0]?.type==='input_text'&&typeof content[0].text==='string'&&content[0].text.trim()&&content[0].text.length<=4000)event={type:e.type,item:{type:'message',role:'user',content:[{type:'input_text',text:content[0].text}]}};}
   if(!event){fail('invalid_event','Thao tác Voice chưa hợp lệ.');return;}
   if(upstream.readyState!==WebSocket.OPEN||upstream.bufferedAmount>256000){fail('connection_slow','Kết nối Voice quá chậm.');return;}upstream.send(JSON.stringify(event));
  });
 }
 return {attach};
}
