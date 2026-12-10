/** SkyTruong Voice browser client. Host this module in your own application.
 * createSession() must call YOUR backend; long-lived API keys never belong here.
 * PCM16 mono 24 kHz through an authenticated same-origin WebSocket proxy.
 */
export class SkyTruongVoice {
  /** @param {{createSession:()=>Promise<any>,onEvent?:(event:any)=>void,onError?:(error:Error)=>void,playAudio?:boolean,audioContext?:AudioContext}} options */
  constructor({createSession,onEvent=()=>{},onError=()=>{},playAudio=true,audioContext=null}) {
    if(typeof createSession!=="function")throw Error("createSession is required");
    Object.assign(this,{createSession,onEvent,onError,playAudio,context:audioContext,sources:new Set(),cancelled:new Set(),muted:false,epoch:0,analysisFrames:[],analysisBytes:0});
  }
  async start({input="audio",cough=false}={}) {
    if(input!=="audio"&&input!=="text")throw Error("input must be audio or text");
    if(this.starting||this.socket)throw Error("A voice session is already open");
    this.starting=true;const epoch=++this.epoch;
    try {
      if(this.playAudio!==false||input==="audio"){
      this.context||=new AudioContext({sampleRate:48000,latencyHint:"interactive"});
      await this.context.resume();
      if(this.context.sampleRate!==48000)throw Error("48 kHz Web Audio is required");
      }
      let stream;
      if(input==="audio"){
        stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:!cough,noiseSuppression:!cough,autoGainControl:!cough,channelCount:1},video:false});
        if(epoch!==this.epoch){stream.getTracks().forEach(t=>t.stop());throw Error("Voice start cancelled")}
        this.stream=stream;
      }
      const session=await this.createSession();
      if(epoch!==this.epoch)throw Error("Voice start cancelled");
      const url=new URL(session.url,location.href);this.realtimeNative=session.transport==='realtime_proxy';this.cough=cough;
      if(this.realtimeNative){if(url.protocol==='https:')url.protocol='wss:';else if(url.protocol==='http:')url.protocol='ws:';if(url.host!==location.host||url.protocol!==(location.protocol==='https:'?'wss:':'ws:')||url.pathname!=='/api/voice/realtime'||url.username||url.password||url.hash||!/^\w{64}$/.test(url.searchParams.get('token')||''))throw Error('Invalid voice proxy');}
      else if(url.protocol!=="wss:"||url.hostname!=="api.skytruong.com"||(url.port&&url.port!=="443")||url.pathname!=="/v1/realtime"||url.username||url.password||url.hash||url.searchParams.get("model")!=="gpt-realtime-2.1"||!String(session.value).startsWith("ek_sky_ref_"))throw Error("Invalid SkyTruong voice session");
      this.socket=this.realtimeNative?new WebSocket(url.href):new WebSocket(url.href,["realtime","openai-insecure-api-key."+session.value]);
      this.socket.onmessage=e=>{if(epoch===this.epoch)this.handle(e.data)};
      this.socket.onerror=()=>{if(epoch===this.epoch)this.fail(Error("Voice connection failed"))};
      this.socket.onclose=()=>{if(epoch===this.epoch){this.close();this.onEvent({type:"skytruong.client.closed"})}};
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error("Voice connection timeout")),360000);
        const ready=e=>{try{const event=JSON.parse(e.data);if(event.type==='error'){clearTimeout(timeout);const error=Error(event.error?.message||'Voice provider error');error.code=event.error?.code;reject(error);}if(event.type==="session.updated"){clearTimeout(timeout);this.socket?.removeEventListener("message",ready);resolve()}}catch{}};
        this.socket.addEventListener("message",ready);
        this.socket.addEventListener("error",()=>{clearTimeout(timeout);reject(Error("Voice connection failed"))},{once:true});
        this.socket.addEventListener("close",()=>{clearTimeout(timeout);reject(Error("Voice connection closed"))},{once:true});
      });
      if(epoch!==this.epoch)throw Error("Voice start cancelled");
      if(input==="audio"){
      await this.context.audioWorklet.addModule(new URL('./audio-capture.js',import.meta.url));
      if(epoch!==this.epoch)throw Error("Voice start cancelled");
      this.capture=new AudioWorkletNode(this.context,"skytruong-api-capture");
      this.input=this.context.createMediaStreamSource(stream);this.silent=this.context.createGain();this.silent.gain.value=0;
      this.input.connect(this.capture);this.capture.connect(this.silent);this.silent.connect(this.context.destination);
      this.captureVersion=0;
      this.capture.port.onmessage=({data})=>{
        if(epoch!==this.epoch||this.muted||data.version!==this.captureVersion||this.socket?.readyState!==WebSocket.OPEN)return;
        if(this.socket.bufferedAmount>256000){this.fail(Error("Voice input cannot keep up"));return}
        this.analysisFrames.push(data.bytes.slice(0));this.analysisBytes+=data.bytes.byteLength;
        while(this.analysisBytes>2880000){this.analysisBytes-=this.analysisFrames.shift().byteLength}
        if(this.realtimeNative){this.captureTurn(data.bytes);return;}
        let binary="";for(const byte of new Uint8Array(data.bytes))binary+=String.fromCharCode(byte);
        this.send({type:"input_audio_buffer.append",audio:btoa(binary)});
      };
      }
      this.starting=false;this.onEvent({type:"skytruong.client.ready"});
    } catch(error){if(epoch===this.epoch)this.close();throw error}
  }
  send(event){if(this.socket?.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify(event))}
  takeAnalysisAudio(){
    const frames=this.analysisFrames;const seconds=this.analysisBytes/48000;
    this.analysisFrames=[];this.analysisBytes=0;
    if(seconds<.5)return null;
    const parts=frames.map(frame=>String.fromCharCode(...new Uint8Array(frame)));
    return {audio:btoa(parts.join('')),seconds};
  }
  resetVad(){this.preRoll=[];this.speechHits=0;this.silentFrames=0;this.turnFrames=0;this.turnActive=false;}
  captureTurn(bytes){
    const view=new DataView(bytes);let sum=0;for(let i=0;i<view.byteLength;i+=2){const value=view.getInt16(i,true)/32768;sum+=value*value;}
    const rms=Math.sqrt(sum/(view.byteLength/2));
    this.noiseFloor??=.004;
    const speech=rms>Math.max(.014,this.noiseFloor*2.8);
    if(!this.turnActive&&!speech)this.noiseFloor=this.noiseFloor*.97+rms*.03;
    let binary='';for(const byte of new Uint8Array(bytes))binary+=String.fromCharCode(byte);const audio=btoa(binary);
    if(!this.turnActive){this.preRoll||=[];this.preRoll.push(audio);if(this.preRoll.length>10)this.preRoll.shift();this.speechHits=speech?(this.speechHits||0)+1:0;if(this.speechHits<5)return;this.interrupt();this.turnActive=true;this.turnFrames=0;this.silentFrames=0;this.onEvent({type:'input_audio_buffer.speech_started'});for(const chunk of this.preRoll)this.send({type:'input_audio_buffer.append',audio:chunk});this.preRoll=[];}
    else this.send({type:'input_audio_buffer.append',audio});
    this.turnFrames++;this.silentFrames=speech?0:(this.silentFrames||0)+1;if(this.silentFrames>=20||this.turnFrames>=750){if(this.turnFrames<12){this.resetVad();this.send({type:'input_audio_buffer.clear'});}else this.finishInput();}
  }
  finishInput(auto=true){if(!this.realtimeNative||!this.turnActive)return;this.resetVad();this.send({type:'input_audio_buffer.commit'});this.onEvent({type:'input_audio_buffer.speech_stopped'});if(auto&&!this.cough)this.respond();}
  handle(raw){
    let event;try{event=JSON.parse(raw)}catch{this.fail(Error("Invalid voice event"));return}
    if(this.realtimeNative){
      if(['response.output_audio.delta','response.audio.delta'].includes(event.type))event={...event,type:'skytruong.tts.audio',sample_rate:24000};
      else if(['response.output_audio.done','response.audio.done'].includes(event.type))event={...event,type:'skytruong.tts.audio_done'};
      else if(['response.output_audio_transcript.delta','response.audio_transcript.delta'].includes(event.type))event={...event,type:'response.output_text.delta'};
    }
    if(event.type==="response.created"){this.activeResponse=event.response?.id;this.latestResponse=this.activeResponse;this.responseBusy=true;this.awaitingResponse=false;this.cancelling=false;this.cancelEventID=null;if(this.pendingResponse&&!this.cancelling){this.cancelled.add(this.activeResponse);this.cancelling=true;this.cancelEventID='cancel_'+crypto.randomUUID();this.send({type:'response.cancel',response_id:this.activeResponse,event_id:this.cancelEventID});}}
    if(event.type==="response.done"&&event.response?.id===this.activeResponse&&!this.awaitingResponse){this.responseBusy=false;this.activeResponse=null;this.cancelling=false;this.flushResponse();}
    if(event.type==='error'){
      if(event.error?.code==='response_cancel_not_active'){if(this.cancelling&&!this.awaitingResponse&&(!event.error.event_id||event.error.event_id===this.cancelEventID)){this.responseBusy=false;this.activeResponse=null;this.cancelling=false;this.flushResponse();}return;}
      const error=Error(event.error?.message||'Voice provider error');error.code=event.error?.code;this.onError(error);
    }
    if(event.type==='skytruong.tts.error'){const error=Error('Voice speech unavailable: '+(event.code||'tts_unavailable'));error.code=event.code;this.onError(error);}
    if(this.playAudio!==false&&event.type==="skytruong.tts.audio_done"&&!this.cancelled.has(event.response_id)&&(event.response_id===this.playbackResponse||(!this.playbackResponse&&event.response_id===this.latestResponse))){this.audioDoneResponse=event.response_id;this.audioDrained();}
    if(event.type==="skytruong.tts.audio"){
      try{if(this.playAudio!==false)this.play(event);else{if(![24000,48000].includes(event.sample_rate)||typeof event.delta!=="string"||event.delta.length>4*1024*1024)throw Error("Invalid TTS audio format");const binary=atob(event.delta);if(!binary.length||binary.length%2)throw Error("Invalid PCM16 payload")}}catch(error){this.fail(error);return}
    }
    this.onEvent(event);
  }
  play(event){
    if(this.cancelled.has(event.response_id))return;
    if(![24000,48000].includes(event.sample_rate)||typeof event.delta!=="string"||event.delta.length>4*1024*1024||typeof event.response_id!=="string")throw Error("Invalid TTS audio format");
    const binary=atob(event.delta);if(!binary.length||binary.length%2)throw Error("Invalid PCM16 payload");
    const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)),view=new DataView(bytes.buffer);
    if(this.playbackResponse!==event.response_id){this.clearPlayback();this.playbackResponse=event.response_id}
    if(!this.context||this.context.state==="closed")return;
    if(this.context.state!=="running")void this.context.resume().then(()=>this.onEvent({type:this.context?.state==='running'?'skytruong.client.audio_ready':'skytruong.client.audio_blocked'})).catch(()=>this.onEvent({type:'skytruong.client.audio_blocked'}));
    const buffer=this.context.createBuffer(1,bytes.length/2,event.sample_rate),channel=buffer.getChannelData(0);
    for(let i=0;i<channel.length;i++)channel[i]=view.getInt16(i*2,true)/32768;
    const start=Math.max(this.tail||0,this.context.currentTime+.08);
    if(start+buffer.duration-this.context.currentTime>180||this.sources.size>=8192)throw Error("Voice playback buffer exceeded");
    if(typeof event.item_id==='string'){
      if(this.playbackItem?.id!==event.item_id)this.playbackItem={id:event.item_id,contentIndex:event.content_index??0,segments:[]};
      this.playbackItem.segments.push({start,duration:buffer.duration});
    }
    const source=this.context.createBufferSource();source.buffer=buffer;source.connect(this.context.destination);
    source.onended=()=>{source.disconnect();this.sources.delete(source);this.audioDrained()};
    this.sources.add(source);source.start(start);this.tail=start+buffer.duration;
  }
  audioDrained(){if(this.audioDoneResponse&&this.sources.size===0){const id=this.audioDoneResponse;this.audioDoneResponse=null;this.onEvent({type:"skytruong.client.audio_drained",response_id:id})}}
  mute(value=true){
    if(this.realtimeNative)this.resetVad();
    this.muted=value;this.stream?.getAudioTracks().forEach(track=>{track.enabled=!value});
    this.captureVersion=(this.captureVersion||0)+1;this.capture?.port.postMessage({type:"clear",version:this.captureVersion});this.send({type:"input_audio_buffer.clear"});
  }
  interrupt(){
    this.pendingResponse=false;this.pendingText=null;
    for(const id of [this.activeResponse,this.latestResponse,this.playbackResponse])if(id)this.cancelled.add(id);
    while(this.cancelled.size>256)this.cancelled.delete(this.cancelled.values().next().value);
    if((this.responseBusy||this.latestResponse||this.playbackResponse)&&!this.cancelling&&!this.awaitingResponse){this.cancelling=true;this.cancelEventID='cancel_'+crypto.randomUUID();this.send({type:"response.cancel",response_id:this.activeResponse||this.latestResponse||this.playbackResponse,event_id:this.cancelEventID});}
    const item=this.playbackItem;
    if(this.realtimeNative&&item&&this.context){
      const seconds=item.segments.reduce((sum,part)=>sum+Math.min(part.duration,Math.max(0,this.context.currentTime-part.start)),0);
      this.send({type:'conversation.item.truncate',item_id:item.id,content_index:item.contentIndex,audio_end_ms:Math.floor(seconds*1000)});
    }
    this.send({type:"input_audio_buffer.clear"});this.clearPlayback();
  }
  respond(){this.finishInput(false);this.interrupt();this.pendingResponse=true;this.flushResponse()}
  sendText(text){
    if(typeof text!=="string"||!text.trim()||[...text].length>4000)throw Error("text must contain 1–4000 Unicode characters");
    if(this.starting||this.socket?.readyState!==WebSocket.OPEN)throw Error("An open voice session is required");
    this.interrupt();this.pendingText=text;this.pendingResponse=true;this.flushResponse();
  }
  flushResponse(){if(!this.pendingResponse||this.responseBusy||this.socket?.readyState!==WebSocket.OPEN)return;this.pendingResponse=false;
    if(this.pendingText!==null&&this.pendingText!==undefined){this.send({type:"conversation.item.create",item:{type:"message",role:"user",content:[{type:"input_text",text:this.pendingText}]}});this.pendingText=null;}
    this.responseBusy=true;this.awaitingResponse=true;this.send({type:"response.create",response:{output_modalities:[this.realtimeNative?'audio':'text']}})}
  async resume(){if(!this.context||this.context.state==='closed')throw Error('Phiên âm thanh đã kết thúc.');await this.context.resume();if(this.context.state!=='running')throw Error('Điện thoại chưa bật được âm thanh. Hãy chạm Bật loa lần nữa.');this.onEvent({type:'skytruong.client.audio_ready'})}
  clearPlayback(){this.audioDoneResponse=null;for(const source of this.sources){try{source.stop()}catch{}source.disconnect()}this.sources.clear();this.tail=0;this.playbackResponse=null;this.playbackItem=null}
  fail(error){this.close();this.onError(error)}
  close(){
    this.resetVad();
    this.analysisFrames=[];this.analysisBytes=0;
    ++this.epoch;this.starting=false;this.stream?.getTracks().forEach(track=>track.stop());this.stream=null;
    this.capture?.disconnect();this.input?.disconnect();this.silent?.disconnect();this.capture=null;this.input=null;this.silent=null;
    this.clearPlayback();const socket=this.socket;this.socket=null;if(socket){socket.onclose=null;socket.onmessage=null;socket.onerror=null;socket.close()}
    if(this.context){void this.context.close().catch(()=>{});this.context=null}this.cancelled.clear();this.activeResponse=null;this.latestResponse=null;this.muted=false;this.responseBusy=false;this.pendingResponse=false;this.pendingText=null;this.cancelling=false;this.awaitingResponse=false;
  }
}
