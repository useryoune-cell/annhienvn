// Device speech is independent of the provider's Realtime session.
export const speechText=text=>String(text).replace(/```[\s\S]*?```/g,' ').replace(/!\[[^\]]*\]\([^)]*\)/g,' ').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/https?:\/\/\S+/g,' ').replace(/Sp\s*O\s*[₂2]/giu,'độ bão hòa ô xi trong máu').replace(/\b(?:oxy|ôxy)\b/giu,'ô xi').replace(/%/g,' phần trăm ').replace(/[*#_`>|]/g,' ').replace(/\s+/g,' ').trim();
export function createReader({onStatus=()=>{}}={}) {
 const supported='speechSynthesis' in window&&'SpeechSynthesisUtterance' in window;
 let enabled=true,epoch=0,current=null;
 try{enabled=localStorage.getItem('an-nhien-read-aloud')!=='off';}catch{}
 const stop=()=>{++epoch;current=null;if(supported)window.speechSynthesis.cancel();onStatus('');};
 function read(text,{manual=false}={}){
  if(!enabled&&!manual)return;
  stop();if(!supported){onStatus('Thiết bị chưa hỗ trợ đọc thành tiếng.');return;}
  const content=speechText(text);if(!content)return;
  const chunks=content.match(/.{1,200}(?:\s|$)|\S{1,200}/gu)||[];const token=epoch;
  function next(){if(token!==epoch)return;const chunk=chunks.shift();if(!chunk){current=null;onStatus('');return;}current=new SpeechSynthesisUtterance(chunk);current.lang='vi-VN';current.rate=.95;const voice=window.speechSynthesis.getVoices().find(v=>/^vi(?:-|_)/i.test(v.lang));if(voice)current.voice=voice;
   current.onend=next;current.onerror=e=>{if(token!==epoch||['canceled','interrupted'].includes(e.error))return;current=null;onStatus(e.error==='not-allowed'?'Chạm “Đọc lại” để cho phép phát giọng đọc.':'Chưa đọc được. Kiểm tra âm lượng và giọng tiếng Việt của thiết bị.');};onStatus('Đang đọc phản hồi…');window.speechSynthesis.speak(current);
  }next();
 }
 return {supported,get enabled(){return enabled;},setEnabled(value){enabled=value;try{localStorage.setItem('an-nhien-read-aloud',value?'on':'off');}catch{}if(!value)stop();},read,stop};
}
