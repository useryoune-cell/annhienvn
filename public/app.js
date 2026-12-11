import { SkyTruongVoice } from './skytruong-voice-client.js';
import { renderHealth, stopCameraPulse, stopHealthEvents } from './health.js';
import { createReader, speechText } from './read-aloud.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const icons = { home: 'home', meals: 'bowl', companion: 'heart', medicine: 'med', community: 'heart', history: 'clock' };
const names = { home: 'Trang chủ', meals: 'Ngọc thực', companion: 'Sống vui', medicine: 'Sống vui', community: 'Sống có ích', history: 'Lịch sử chăm sóc', family: 'Sống khỏe' };
const colors = { meals: 'peach', companion: 'sage', medicine: 'lavender', community: 'sage' };
const emojis = { meals:'🍲', companion:'🌷', medicine:'🩺', community:'💌' };
const descriptions = {
 meals: { eyebrow: 'NGỌC THỰC', title: 'Ngọc thực', description: 'Ghi lại bữa ăn bằng hai ảnh và một chạm xác nhận.', welcome: 'Hôm nay mình ăn gì nào?', intro: 'Chụp ảnh trước và sau bữa ăn để cùng xem lượng còn lại.', prompts: ['Gợi ý một bữa ăn dễ nhai', 'Mấy hôm nay mình thấy ăn không ngon'] },
 companion: { eyebrow: 'SỐNG VUI', title: 'Sống vui', description: 'Trò chuyện, hỏi thăm và tìm hiểu giấy tờ sức khỏe.', welcome: 'Mình ở đây để lắng nghe.', intro: 'Chạm mic để trò chuyện hoặc viết lời nhắn bên dưới.', prompts: ['Hôm nay mình muốn tâm sự', 'Đêm qua mình ngủ không ngon', 'Mình bị ho, cần theo dõi gì?'] },
 medicine: { eyebrow: 'SỐNG VUI · GIẤY TỜ Y TẾ', title: 'Sống vui', description: 'Đọc đơn thuốc, phiếu xét nghiệm và đối chiếu nguồn.', welcome: 'Cùng đọc để hiểu rõ hơn.', intro: 'Chụp đơn thuốc, phiếu xét nghiệm hoặc máy đo rồi hỏi điều bạn muốn biết.', prompts: ['Kiểm tra tương tác thuốc của mình', 'Giúp mình đọc kết quả xét nghiệm'] },
 community: { eyebrow: 'SỐNG CÓ ÍCH', title: 'Sống có ích', description: 'Khoe việc mình làm và gửi lời dặn cho gia đình.', welcome: 'Hôm nay mình muốn kể điều gì?', intro: 'Gửi ảnh hoặc lời kể; Hiếu AI giúp viết thiệp để bạn duyệt trước khi gửi.', prompts: ['Hôm nay tôi đã làm được một việc vui', 'Tôi muốn dặn con cháu một điều'] },
};
const state = { page: 'home', threads: [], meals: [], thread: null, messages: [], files: [], meal: null, attachments: [], sending: false, filter: 'all', voice: null, readVoice: null, voiceBusy: false, voiceStopping: false, cough: false, audioItems: 0, voiceText: new Map(), voiceBubbles: new Map(), completedText: new Set(), completedInput: new Set(), timer: null, coughTimer: null, voiceStartedAt: 0, voiceMax: 300, pendingSaves: new Set(), pendingVoiceThreads: new Map() };
state.communityAudio=null;state.communityRecorder=null;state.urgentBypassText=null;
state.voiceAudioBlocked=false;
state.voiceAudioResponses=new Set();state.voiceFallbackTimer=null;state.voiceFallbackUtterance=null;state.voiceFallbackRestore=null;state.lastVoiceReply='';
let installPrompt = null;
let toastTimeout;
let loadVersion = 0;
let communityPollTimer=null;
const communityCounts=new Map();
state.auth=null;state.familyData=null;state.historyMember='all';
state.joinCode=null;
state.familyTab='measure';
const reader=createReader({onStatus:text=>{const n=$('#read-status');if(n)n.textContent=text;}});
let latestSpokenResponse=null;
const readControls=element('div','read-controls');
const readToggle=element('button','text-button');readToggle.type='button';readToggle.id='read-toggle';
const updateReadToggle=()=>{readToggle.textContent=reader.enabled?'🔊':'🔇';readToggle.setAttribute('aria-pressed',String(reader.enabled));readToggle.setAttribute('aria-label',reader.enabled?'Tắt giọng đọc':'Bật giọng đọc');readToggle.title=reader.enabled?'Giọng đọc đang bật':'Giọng đọc đang tắt';};updateReadToggle();
readToggle.onclick=()=>{reader.setEnabled(!reader.enabled);if(!reader.enabled)stopReading();updateReadToggle();};
const readStop=element('button','text-button','Dừng đọc');readStop.type='button';readStop.onclick=()=>stopReading();
const readReplay=element('button','text-button','🔊 Nghe lại phản hồi');readReplay.type='button';readReplay.disabled=true;readReplay.onclick=()=>{if(latestSpokenResponse)readResponse(latestSpokenResponse.text,{manual:true,threadId:latestSpokenResponse.threadId});};
const readStatus=element('span','tiny');readStatus.id='read-status';readStatus.setAttribute('role','status');
readControls.append(readToggle,readStatus);$('.topbar-right').prepend(readControls);
function stopReading(){reader.stop();state.readVoice?.close();state.readVoice=null;readStatus.textContent='';}
function audioContextForClick(){try{const context=new AudioContext({sampleRate:48000,latencyHint:'interactive'});void context.resume().catch(()=>{});return context;}catch{return null;}}
function releaseAudio(context){if(context&&context.state!=='closed')void context.close().catch(()=>{});}
async function readMealWithProvider(text,{context=null,manual=false}={}){
 let receivedAudio=false,finished=false;
 const voice=new SkyTruongVoice({createSession:()=>post('/voice/read/general-session',{}),audioContext:context,
  onEvent:event=>{
   if(event.type==='skytruong.tts.audio')receivedAudio=true;
   if(event.type==='skytruong.client.audio_blocked'&&state.readVoice===voice){state.readVoice=null;voice.close();reader.read(text,{manual});}
   if(event.type==='skytruong.client.audio_drained'&&state.readVoice===voice){finished=true;state.readVoice=null;voice.close();readStatus.textContent='';}
  },onError:()=>{if(state.readVoice!==voice||finished)return;state.readVoice=null;voice.close();if(!receivedAudio)reader.read(text,{manual});}});
 state.readVoice=voice;
 try{await voice.start({input:'text'});if(state.readVoice!==voice)return;readStatus.textContent='Đang đọc bằng giọng AI…';voice.sendText(speechText(text));
  setTimeout(()=>{if(state.readVoice===voice&&!receivedAudio){state.readVoice=null;voice.close();reader.read(text,{manual});}},12000);
 }catch{if(state.readVoice===voice){state.readVoice=null;voice.close();reader.read(text,{manual});}}
}
function readResponse(text,{manual=false,threadId=null,context=null}={}){
 latestSpokenResponse={text,threadId};readReplay.disabled=false;
 if((!manual&&!reader.enabled)||state.voice||state.voiceBusy){releaseAudio(context);return;}
 stopReading();
 if(state.page==='meals'){void readMealWithProvider(text,{context,manual});return;}
 releaseAudio(context);reader.read(text,{manual});
}
const voiceTrigger=$('#chat-voice-open');const voiceDock=element('div','companion-mic-dock');$('#chat-form').before(voiceDock);voiceDock.append(voiceTrigger);
$('.chat-header').insertBefore($('#tool-tab-details'),$('#delete-conversation'));
$('.tool-details').prepend($('#tool-tab-chat'));
$('.mobile-tool-tabs').remove();
const imageMenu=element('dialog','image-source-dialog');imageMenu.id='image-source-dialog';imageMenu.setAttribute('aria-labelledby','image-source-title');
imageMenu.innerHTML='<h2 id="image-source-title">Thêm ảnh</h2><p>Chọn cách bạn muốn gửi ảnh cho Hiếu AI.</p><button id="choose-gallery" class="image-source-choice" type="button"><span aria-hidden="true">🖼️</span><span><strong>Chọn ảnh trong máy</strong><small>Chọn ảnh, xem lại rồi gửi</small></span></button><button id="choose-camera" class="image-source-choice" type="button"><span aria-hidden="true">📷</span><span><strong>Mở camera</strong><small>Chụp xong và xác nhận để gửi ngay</small></span></button><button id="close-image-source" class="button secondary full" type="button">Hủy</button>';
document.body.append(imageMenu);
let imagePickerContext=null;
$('#image-menu-open').onclick=()=>{if(state.sending||state.imageBusy)return;if(state.voice||state.voiceBusy){toast('Kết thúc cuộc gọi trước khi gửi ảnh nhé.');return;}imageMenu.showModal();};
$('#close-image-source').onclick=()=>imageMenu.close();
for(const [button,input]of [['choose-gallery','image-input'],['choose-camera','camera-input']])$('#'+button).onclick=()=>{imagePickerContext={page:state.page,threadId:state.thread?.id};imageMenu.close();$('#'+input).click();};
imageMenu.addEventListener('click',event=>{if(event.target===imageMenu){const box=imageMenu.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)imageMenu.close();}});

function setupPillars(){
 for(const nav of $$('.main-nav,.mobile-nav')){
  nav.querySelector('[data-page="medicine"]').dataset.page='community';
  nav.querySelector('[data-page="history"]').hidden=true;
  for(const [page,label] of Object.entries({home:'Trang chủ',meals:'Ngọc thực',companion:'Sống vui',community:'Sống có ích',family:'Sống khỏe'}))nav.querySelector(`[data-page="${page}"] span`).textContent=label;
 }
 $('.hero-card').hidden=true;$('#page-home .section-heading')?.remove();$('.home-bottom').hidden=true;
 const grid=$('.feature-grid');grid.replaceChildren();
 const moods=element('div','home-moods');moods.innerHTML='<strong>Hôm nay bạn thấy thế nào?</strong><button type="button" data-mood="Khỏe">🙂 Khỏe</button><button type="button" data-mood="Mệt">😌 Mệt</button><button type="button" data-mood="Buồn">💙 Buồn</button>';
 $('#page-home .page-heading').after(moods);
 moods.querySelectorAll('[data-mood]').forEach(button=>button.onclick=async()=>{try{await navigate('companion');if(state.page!=='companion')return;const thread=await ensureThread();await saveTranscript('user',`Hôm nay tôi thấy ${button.dataset.mood.toLowerCase()}. Hãy hỏi thăm tôi tự nhiên.`,thread.id);toast('Bạn có thể bấm mic để trò chuyện tiếp.');}catch(error){toast(error.message,true);}});
 for(const [page,emoji,title,detail] of [
  ['meals','🍲','Ngọc thực','Chụp ảnh bữa ăn và ghi mức ăn'],
  ['companion','💬','Sống vui','Trò chuyện và hỏi về sức khỏe'],
  ['family','💙','Sống khỏe','Đo mạch, SpO₂ và xem gia đình'],
  ['community','💌','Sống có ích','Khoe thành quả, gửi lời dặn']]){
  const button=element('button','feature-card');button.type='button';button.dataset.open=page;
  button.append(element('span','pillars-emoji',emoji),element('h3','',title),element('p','',detail));grid.append(button);
 }
 const homeActions=element('div','home-actions');homeActions.innerHTML='<button id="home-emergency" class="button danger" type="button">📞 Khẩn cấp</button><button id="home-talk" class="button primary" type="button">🎙 Trò chuyện</button>';
 grid.after(homeActions);
 const emergencyDialog=element('dialog','emergency-dialog');emergencyDialog.id='emergency-dialog';emergencyDialog.innerHTML='<h2>Gọi người thân</h2><p>Chọn số cần gọi. Điện thoại sẽ yêu cầu bạn xác nhận cuộc gọi.</p><div id="emergency-options"></div><button id="emergency-close" class="button secondary full" type="button">Đóng và tiếp tục</button>';document.body.append(emergencyDialog);
 const switcher=element('div','living-switch');switcher.id='living-switch';switcher.innerHTML='<button type="button" data-live="companion">🎙 Trò chuyện</button><button type="button" data-live="medicine">📷 Đơn thuốc / xét nghiệm</button>';
 $('#page-tool .tool-heading').after(switcher);
 const quick=element('div','pillar-quick');quick.id='pillar-quick';quick.innerHTML='<button id="meal-before" class="button secondary" type="button">📷 Chụp TRƯỚC khi ăn</button><button id="meal-after" class="button secondary" type="button">📷 Chụp SAU khi ăn</button><button id="meal-mic" class="button secondary" type="button">🎙 Nói về bữa ăn</button><button id="community-photo" class="button secondary" type="button">📷 Khoe việc hôm nay</button><button id="community-words" class="button secondary" type="button">🎙 Ghi lời dặn</button><span id="community-record-status" role="status" hidden></span><button id="community-create-card" class="button primary" type="button">💌 Tạo thiệp từ lời dặn</button>';
 switcher.after(quick);
 const feed=element('section','panel community-feed');feed.id='community-feed';feed.innerHTML='<h2>Bảng tin gia đình</h2><div id="community-feed-items"></div>';
 $('#page-tool .tool-layout').after(feed);
 const voiceShare=element('label','consent voice-share');voiceShare.innerHTML='<input id="voice-share-health" type="checkbox"><span>Gửi nhận xét âm thanh cho người quản lý gia đình sau cuộc trò chuyện</span>';
 $('#voice-start').before(voiceShare);
 $('.voice-data-note').textContent='Sau cuộc trò chuyện, hệ thống phân tích tiếng ho và nhịp thở rồi xóa âm thanh dùng để phân tích. Chỉ gửi nhận xét cho người quản lý nếu bạn chọn ở trên.';
 const coughButton=$('#cough-start');coughButton.hidden=true;coughButton.previousElementSibling.hidden=true;coughButton.previousElementSibling.previousElementSibling.hidden=true;
 $('#chat-voice-open span').textContent='Nói chuyện';$('#chat-voice-open').setAttribute('aria-label','Trò chuyện bằng giọng nói');$('#chat-voice-open').title='Trò chuyện bằng giọng nói';
 const settings=element('details','advanced-settings');settings.innerHTML='<summary>Cài đặt nâng cao</summary>';
 $('#family-logout').before(settings);settings.append($('#family-logout'));
 settings.append($('#voice-select').previousElementSibling,$('#voice-select'));
 settings.append(element('p','tiny','Hiện ứng dụng có một giọng nói được máy chủ hỗ trợ.'));
 for(const selector of ['#profile-address','#create-family-address','#join-address']){const select=$(selector);if(select)for(const [label,value] of [['Bố','bố'],['Mẹ','mẹ']])select.append(new Option(label,value));}
 for(const page of ['tool','family','history']){const back=element('button','button secondary home-return','← Về Trang chủ');back.type='button';back.onclick=()=>void navigate('home');$(`#page-${page} .page-heading`).after(back);}
 const familyTabs=element('div','family-tabs');familyTabs.id='family-tabs';familyTabs.innerHTML='<button type="button" data-family-tab="measure" class="active">💙 Đo mạch & SpO₂</button><button type="button" data-family-tab="people">🏡 Gia đình & khẩn cấp</button>';
 $('#page-family .page-heading').after(familyTabs);
 const contacts=element('section','panel family-panel emergency-contacts');contacts.id='family-contacts';contacts.innerHTML='<h2>📞 Số gọi khẩn cấp</h2><p>Người quản lý chọn tối đa hai người thân. Nút Khẩn cấp trên Trang chủ sẽ hiện các số này.</p><form id="emergency-form"><div class="emergency-fields"></div><button class="button primary" type="submit">Lưu số liên hệ</button></form><div id="emergency-saved"></div><button class="button secondary" type="button" data-open="history">📖 Xem nhật ký chăm sóc</button>';
 $('#members-panel').after(contacts);
 const otherHealth=element('div','family-other-health');otherHealth.id='family-other-health';contacts.after(otherHealth);
}
setupPillars();

function element(tag, className, text) {
 const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el;
}
function icon(name, className = '') {
 const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
 if (className) svg.setAttribute('class', className);
 const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '#i-' + name); svg.append(use); return svg;
}
function toast(message, error = false) {
 const node = $('#toast'); node.textContent = message; node.classList.toggle('error', error); node.hidden = false;
 clearTimeout(toastTimeout); toastTimeout = setTimeout(() => { node.hidden = true; }, error ? 9000 : 4500);
}
async function api(path, options = {}) {
 const response = await fetch('/api' + path, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
 const body = await response.json().catch(() => ({}));
 if (!response.ok) {
  if (response.status === 401 && path !== '/login' && path !== '/auth') showLogin();
  if (body.code === 'family_required') void navigate('family');
  const error = new Error(body.error || 'Không tải được dữ liệu. Vui lòng thử lại.'); error.code = body.code; error.saved = body.saved; throw error;
 }
 return body;
}
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });
function localDate(date = new Date()) {
 return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function dateText(value, time = true) {
 return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', ...(time ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }) }).format(new Date(value));
}
function inlineMarkdown(parent, value) {
 // Build DOM nodes instead of interpreting model output as HTML.
 const re = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
 let last = 0;
 for (const match of value.matchAll(re)) {
  parent.append(document.createTextNode(value.slice(last, match.index)));
  if (match[1]) {
   const link = element('a', '', match[1]); link.href = match[2]; link.target = '_blank'; link.rel = 'noopener noreferrer'; parent.append(link);
  } else parent.append(element(match[3] ? 'strong' : 'code', '', match[3] || match[4]));
  last = match.index + match[0].length;
 }
 parent.append(document.createTextNode(value.slice(last)));
}
function markdown(parent, text) {
 parent.replaceChildren();
 let list;
 for (const line of text.split('\n')) {
  if (!line.trim()) { list = null; continue; }
  let node;
  if (/^#{1,4}\s/.test(line)) { node = element('h3'); inlineMarkdown(node, line.replace(/^#{1,4}\s/, '')); list = null; }
  else if (/^\s*[-*]\s/.test(line) || /^\s*\d+[.)]\s/.test(line)) {
   const type = /^\s*\d/.test(line) ? 'ol' : 'ul';
   if (!list || list.tagName.toLowerCase() !== type) { list = element(type); parent.append(list); }
   node = element('li'); inlineMarkdown(node, line.replace(/^\s*(?:[-*]|\d+[.)])\s/, '')); list.append(node); continue;
  } else { node = element('p'); inlineMarkdown(node, line); list = null; }
  parent.append(node);
 }
}
function structureMedicine(bubble){
 const nodes=[...bubble.childNodes],groups=[],leading=[];let current=null;
 const headings=nodes.filter(node=>node.nodeType===1&&node.tagName==='H3').map(node=>node.textContent.trim());
 if(headings.length!==3||!['Thông tin đọc được','Điều cần theo dõi','Việc nên làm và nguồn'].every(title=>headings.some(text=>text.toLowerCase().startsWith(title.toLowerCase()))))return;
 for(const node of nodes){
  if(node.nodeType===1&&node.tagName==='H3'&&/^(Thông tin đọc được|Điều cần theo dõi|Việc nên làm và nguồn)/i.test(node.textContent.trim())){
   current=element('section','medicine-block');groups.push(current);
   if(node.textContent.includes('Thông tin'))current.dataset.block='facts';
   else if(node.textContent.includes('theo dõi'))current.dataset.block='level';
   else current.dataset.block='action';
  }
  if(current)current.append(node);else leading.push(node);
 }
 if(groups.length===3){
  const level=groups.find(group=>group.dataset.block==='level');const label=level?.querySelector('p')?.textContent.trim()||'';
  if(/^Bình thường:/i.test(label))level.dataset.level='normal';
  else if(/^Cần theo dõi:/i.test(label))level.dataset.level='watch';
  else if(/^Liên hệ bác sĩ:/i.test(label))level.dataset.level='doctor';
  bubble.replaceChildren(...leading,...groups);
 }
}
function showLogin() {
 clearInterval(communityPollTimer);communityPollTimer=null;communityCounts.clear();
 if(state.communityRecorder?.state==='recording')state.communityRecorder.stop();state.communityRecorder=null;state.communityAudio=null;
 stopReading();
 stopCameraPulse();
 stopHealthEvents();
 clearTimeout(toastTimeout);$('#toast').hidden=true;resetJoinFlow();
 state.auth=null;state.familyData=null;state.historyMember='all';
 if (state.voice) void stopVoice();
 $('#login-screen').hidden = false; $('#app-shell').hidden = true;
 $('#auth-entry').hidden=false;
 state.thread = null; state.messages = []; state.files = []; state.threads = []; state.meals = [];
 $('#chat-messages').replaceChildren(); $('#recent-list').replaceChildren(); $('#history-list').replaceChildren(); $('#tool-history').replaceChildren();
}
async function showApp() {
 await refreshFamily();
 $('#login-screen').hidden = true; $('#app-shell').hidden = false;
 await refreshState(); await navigate(location.hash.slice(1) || 'home', { updateHash: false });
 await pollCommunity(false);clearInterval(communityPollTimer);communityPollTimer=setInterval(()=>void pollCommunity(true),25000);
}
async function pollCommunity(announce){
 if(!state.auth?.member||document.hidden)return;
 try{const data=await api('/community/posts');
  for(const item of data.posts.filter(post=>post.member_id===state.auth.member.id)){
   const previous=communityCounts.get(item.id);
   if(announce&&previous){
    const message=item.reply_count>previous.replies?`${item.last_reply_name||'Người thân'} phản hồi thiệp: ${item.last_reply_text}`:item.hearts>previous.hearts?`${item.last_heart_name||'Người thân'} vừa gửi một trái tim cho thiệp của bạn.`:item.views>previous.views?`${item.last_view_name||'Người thân'} vừa xem thiệp của bạn.`:null;
    if(message){toast(message);readResponse(message);}
   }
   communityCounts.set(item.id,{hearts:item.hearts,views:item.views,replies:item.reply_count});
  }
  if(state.page==='community')void loadCommunityFeed();
 }catch{}
}
async function refreshState() {
 const data = await api('/state'); state.threads = data.threads; state.meals = data.meals;
 renderRecent(); renderHistory(); renderToolHistory(); renderChart();
}
function resetThread() {
 stopReading();
 if(state.communityRecorder?.state==='recording')state.communityRecorder.stop();
 state.communityRecorder=null;
 ++loadVersion;
 state.thread = null; state.messages = []; state.files = []; state.meal = null;state.communityAudio=null;
 clearAttachments(); $('#chat-input').value = ''; $('#chat-input').rows = 1;
 $('#meal-date').value = localDate(); $('#meal-portion').value = ''; $('#save-portion').hidden = true;
 $('#meal-label').disabled = false; $('#meal-date').disabled = false;
 renderMessages();
}
async function navigate(page, { updateHash = true, threadId = null } = {}) {
 stopReading();
 if (!names[page]) page = 'home';
 if (page !== 'family') stopCameraPulse();
 if(descriptions[page]&&!state.auth?.member){page='family';toast('Tạo gia đình hoặc nhập mã gia đình trước khi bắt đầu nhé.');}
 if ((state.voice || state.voiceBusy) && (page !== 'companion' || (threadId && threadId !== state.thread?.id))) await stopVoice();
 if ((state.sending||state.imageBusy) && (page !== state.page || (threadId && threadId !== state.thread?.id))) { toast('Mình đang xử lý. Bạn chờ xong rồi chuyển cuộc trò chuyện nhé.'); return; }
 const previous = state.page; state.page = page;
 if(previous==='community'&&page!=='community'){if(state.communityRecorder?.state==='recording')state.communityRecorder.stop();state.communityRecorder=null;state.communityAudio=null;}
 document.body.dataset.page=page;
 if (updateHash && location.hash !== '#' + page) history.replaceState(null, '', '#' + page);
 $$('.page').forEach(el => { el.hidden = true; });
 $('#page-label').textContent = names[page];
 $$('[data-page]').forEach(button => button.classList.toggle('active', button.dataset.page === (page==='medicine'?'companion':page)));
 $('#living-switch').hidden=!['companion','medicine'].includes(page);
 $$('#living-switch [data-live]').forEach(button=>button.classList.toggle('active',button.dataset.live===page));
 $('#pillar-quick').hidden=!['meals','community'].includes(page);
 $('#meal-before').hidden=$('#meal-after').hidden=page!=='meals';
 $('#community-photo').hidden=$('#community-words').hidden=$('#community-record-status').hidden=$('#community-create-card').hidden=page!=='community';$('#meal-mic').hidden=page!=='meals';
 $('#community-feed').hidden=page!=='community';
 if (descriptions[page]) {
  $('#page-tool').hidden = false;
  const d = descriptions[page]; $('#tool-eyebrow').textContent = d.eyebrow; const badge=element('span','emoji',emojis[page]);badge.setAttribute('aria-hidden','true');$('#tool-title').replaceChildren(badge,document.createTextNode(d.title)); $('#tool-description').textContent = d.description;
  $('#meal-details').hidden = page !== 'meals'; $('#voice-details').hidden = page !== 'companion'; $('#medicine-details').hidden = page !== 'medicine';
  $('#sharing-controls').hidden=page==='community';
  $('#tool-tab-chat').textContent = '← Quay lại trò chuyện';
  $('#tool-tab-details').textContent = page === 'medicine' ? 'Hướng dẫn' : page === 'companion' ? '🎙 Trò chuyện' : page==='community'?'Thiệp':'Bữa ăn';
  $('#chat-voice-open').hidden = page !== 'companion';
  setToolPane('chat');
  $('#chat-subtitle').textContent = page === 'medicine' ? 'Tra cứu web · có nguồn trích dẫn' : 'Người bạn chăm sóc mỗi ngày';
  $('.chat-footer').textContent=page==='community'?'Thiệp chỉ được gửi khi bạn xem lại và bấm “Gửi cho gia đình”.':page==='medicine'?'Kiểm tra ảnh và nguồn trích dẫn trước khi dùng thông tin.':'Câu trả lời và giọng đọc có thể nhầm lẫn. Khi cần, hãy hỏi thêm người thân hoặc nhân viên y tế.';
  if (threadId) await loadThread(threadId);
  else if (previous !== page || state.thread?.mode !== page) resetThread();
  renderToolHistory(); renderChart();
  if (page === 'companion') void loadVoices();
  if (page === 'community') void loadCommunityFeed();
 } else { ++loadVersion; $('#page-' + page).hidden = false; if (page === 'history') {await refreshState();renderHistory();} if(page==='family')await refreshFamily(); }
 window.scrollTo({ top: 0, behavior: 'smooth' });
}
function emptyNode(text, name = 'flower') { const node = element('div', 'empty-state'); node.append(icon(name), document.createTextNode(text)); return node; }
function setToolPane(pane) {
 $('#page-tool').classList.toggle('pane-details', pane === 'details');
 $$('[data-tool-pane]').forEach(button => { button.classList.toggle('active', button.dataset.toolPane === pane); button.setAttribute('aria-pressed', String(button.dataset.toolPane === pane)); });
}
function threadItem(thread, type = 'recent') {
 const button = element('button', type === 'history' ? 'history-card' : 'recent-item'); button.type = 'button';
 const badge = element('span', 'feature-icon ' + colors[thread.mode]); badge.append(icon(icons[thread.mode]));
 const text = element('div');
 text.append(element(type === 'history' ? 'h3' : 'strong', '', thread.title), element(type === 'history' ? 'p' : 'small', '', `${thread.member_name || ''} · ${names[thread.mode]} · ${thread.shared?'Đã chia sẻ':'Riêng tư'} · ${dateText(thread.updated || thread.created)}`));
 button.append(badge, text, icon('arrow')); button.addEventListener('click', () => void navigate(thread.mode, { threadId: thread.id }).catch(error => toast(error.message, true))); return button;
}
function renderRecent() { const node = $('#recent-list'); node.replaceChildren(...state.threads.slice(0, 3).map(t => threadItem(t))); if (!state.threads.length) node.append(emptyNode('Chưa có lịch sử. Bắt đầu bằng một bữa ăn hoặc một câu chuyện nhé.')); }
function renderHistory() {
 const items = state.threads.filter(t => (state.filter === 'all' || t.mode === state.filter)&&(state.historyMember==='all'||t.member_id===state.historyMember)); const node = $('#history-list');
 node.replaceChildren(...items.map(t => threadItem(t, 'history'))); if (!items.length) node.append(emptyNode('Chưa có nội dung trong mục này.', 'clock'));
}
function renderToolHistory() {
 const node = $('#tool-history'); const items = state.threads.filter(t => t.mode === state.page).slice(0, 5);
 node.replaceChildren(...items.map(t => { const button = element('button', 'thread-button', t.title); button.append(element('small', '', dateText(t.updated || t.created))); button.addEventListener('click', () => void navigate(t.mode, { threadId: t.id }).catch(e => toast(e.message, true))); return button; }));
 if (!items.length) node.append(element('p', 'tiny', 'Câu chuyện của bạn sẽ xuất hiện ở đây.'));
}
function renderChart() {
 const node = $('#meal-chart'); node.replaceChildren();
 for (let offset = 6; offset >= 0; offset--) {
  const day = new Date(); day.setUTCDate(day.getUTCDate() - offset); const key = localDate(day);
  const meals = state.meals.filter(m => m.date === key && m.portion !== null && m.member_id===state.auth?.member?.id); const avg = meals.length ? meals.reduce((sum, m) => sum + m.portion, 0) / meals.length : null;
  const column = element('div', 'chart-column'); const track = element('div', 'chart-track');
  if (avg !== null) { const bar = element('div', 'chart-bar'); bar.style.height = Math.max(3, avg * 100) + '%'; track.append(bar); }
  column.append(element('small', '', avg === null ? '—' : Math.round(avg * 100) + '%'), track, element('span', '', key.slice(8) + '/' + key.slice(5, 7)));
  column.title = `${key}: ${meals.length ? meals.length + ' bữa đã xác nhận' : 'chưa có dữ liệu'}`; node.append(column);
 }
}
async function ensureThread() {
 if (state.thread) return state.thread;
 const thread = await post('/threads', { mode: state.page, shared: $('#thread-shared').checked }); state.thread = thread; state.threads.unshift(thread); renderToolHistory(); return thread;
}
async function loadThread(threadId) {
 const version = ++loadVersion; const data = await api('/threads/' + threadId);
 if (version !== loadVersion) return;
 state.thread = data.thread; state.messages = data.messages; state.files = data.files; state.meal = data.meal;
 clearAttachments(); $('#chat-input').value = '';
 if (data.meal) {
  $('#meal-label').value = data.meal.label; $('#meal-date').value = data.meal.date; $('#meal-portion').value = data.meal.portion === null ? '' : String(data.meal.portion);
 } else { $('#meal-date').value = localDate(); $('#meal-portion').value = ''; }
 $('#meal-label').disabled = Boolean(data.meal); $('#meal-date').disabled = Boolean(data.meal); $('#save-portion').hidden = !data.meal;
 renderMessages();
}
function messageNode(message) {
 const node = element('article', 'message ' + message.role); node.dataset.messageId = message.id;
 node.append(element('div', 'message-label', message.role === 'assistant' ? '✧ Hiếu AI' : 'Bạn'));
 const images = state.files.filter(f => f.message_id === message.id && f.mime.startsWith('image/'));
 if (images.length) {
  const grid = element('div', 'message-images');
  for (const file of images) { const a = element('a'); a.href = '/api/files/' + file.id; a.target = '_blank'; a.rel = 'noopener'; const img = element('img'); img.src = a.href; img.alt = file.name; img.loading = 'lazy'; a.append(img); grid.append(a); }
  node.append(grid);
 }
 const bubble = element('div', 'message-bubble'); markdown(bubble, message.text);if(state.page==='medicine'&&message.role==='assistant')structureMedicine(bubble); node.append(bubble);
 if (message.sources?.length) { const sources = element('div', 'source-list'); for (const source of message.sources) { if (!/^https?:\/\//.test(source.url)) continue; const link = element('a', 'source-link', '↗ ' + source.title); link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; sources.append(link); if(source.review){const note=element('small','source-review',source.review.class==='official'?'Nguồn cơ quan chính thức · '+source.review.reason:'Nguồn cần kiểm tra thêm');sources.append(note);} } node.append(sources); }
 if(message.role==='assistant'){const replay=element('button','text-button read-message','🔊 Đọc lại');replay.type='button';replay.setAttribute('aria-label','Đọc lại phản hồi của Hiếu AI');replay.onclick=()=>{if(state.voice||state.voiceBusy){toast('Kết thúc cuộc gọi trước khi đọc lại phản hồi.');return;}$$('audio').forEach(a=>a.pause());readResponse(bubble.textContent,{manual:true,threadId:state.page==='companion'?state.thread?.id:null});};node.append(replay);}
 if(message.role==='assistant'&&state.page==='community'&&state.thread?.editable){const publish=element('button','button primary community-publish','💌 Xem thiệp và gửi cho gia đình');publish.type='button';publish.onclick=()=>openCommunityDraft(message);node.append(publish);}
 if(message.role==='assistant'&&state.page==='meals'&&state.meal&&state.thread?.editable){
  const choices=element('div','portion-choices');choices.append(element('small','','Bạn đã ăn được bao nhiêu?'));
  for(const [value,label] of [['1','Ăn hết'],['0.75','¾'],['0.5','Một nửa'],['0.25','¼'],['0','Chưa ăn']]){
   const button=element('button','button secondary',label);button.type='button';button.onclick=async()=>{try{await api('/meals/'+state.meal.id,{method:'PATCH',body:JSON.stringify({portion:Number(value)})});state.meal.portion=Number(value);$('#meal-portion').value=value;await refreshState();toast('Đã ghi mức ăn.');}catch(error){toast(error.message,true);}};choices.append(button);
  }node.append(choices);
 }
 node.append(element('span', 'message-time', dateText(message.created))); return node;
}
async function openCommunityDraft(message){
 const threadId=state.thread.id;
 const dialog=element('dialog','community-draft');dialog.innerHTML='<h2>Duyệt thiệp trước khi gửi</h2><p>Chỉnh lời nhắn nếu cần. Chỉ khi bấm Gửi thì cả gia đình mới xem được.</p><textarea rows="6" maxlength="4000" aria-label="Lời nhắn trên thiệp"></textarea><label class="consent" data-audio-choice><input type="checkbox" checked> Gửi kèm lời dặn bằng giọng nói</label><div class="draft-actions"><button type="button" class="button secondary" data-listen>🔊 Nghe thiệp</button><button type="button" class="button secondary" data-cancel>Để sau</button><button type="button" class="button primary" data-send>Gửi cho gia đình</button></div>';
 dialog.querySelector('[data-audio-choice]').hidden=!state.communityAudio;
 dialog.querySelector('textarea').value=message.text;document.body.append(dialog);dialog.showModal();
 const close=()=>{dialog.close();dialog.remove();};dialog.querySelector('[data-cancel]').onclick=close;
 dialog.querySelector('[data-listen]').onclick=()=>readResponse(dialog.querySelector('textarea').value,{manual:true});
 dialog.querySelector('[data-send]').onclick=async()=>{
  const button=dialog.querySelector('[data-send]');button.disabled=true;
  try{const includeAudio=state.communityAudio&&dialog.querySelector('[data-audio-choice] input').checked;await post('/community/posts',{threadId,messageId:message.id,text:dialog.querySelector('textarea').value,...(includeAudio?{audio:state.communityAudio.data,audioMime:state.communityAudio.mime}:{})});state.communityAudio=null;close();await loadCommunityFeed();toast('Đã gửi thiệp cho gia đình.');}
  catch(error){toast(error.message,true);button.disabled=false;}
 };
}
async function loadCommunityFeed(){
 const target=$('#community-feed-items');if(!state.auth?.member)return;
 try{
  const data=await api('/community/posts');target.replaceChildren();
  if(!data.posts.length){target.append(element('p','muted','Chưa có thiệp nào. Hãy kể một việc vui hoặc gửi lời dặn đầu tiên.'));return;}
  for(const item of data.posts){
   const card=element('article','community-card');card.append(element('strong','',`${item.member_name} · ${dateText(item.created)}`));
   if(item.image_id){const image=element('img');image.src=`/api/community/posts/${item.id}/image`;image.alt=`Ảnh chia sẻ của ${item.member_name}`;image.loading='lazy';card.append(image);}
   card.append(element('p','',item.text));
   if(item.audio_id){const sound=element('audio');sound.controls=true;sound.preload='none';sound.src=`/api/community/posts/${item.id}/audio`;sound.setAttribute('aria-label',`Giọng nói gốc của ${item.member_name}`);card.append(sound);}
   else {const listen=element('button','button secondary','🔊 Nghe thiệp');listen.type='button';listen.onclick=()=>readResponse(item.text,{manual:true});card.append(listen);}
   for(const reply of item.replies||[]){const note=element('p','community-reply',`💬 ${reply.member_name}: ${reply.text}`);card.append(note);}
   if(['owner','admin'].includes(state.auth.member.role)){const replyButton=element('button','button secondary community-reply-button','💬 Phản hồi cho người gửi');replyButton.type='button';replyButton.onclick=async()=>{const response=prompt('Viết lời phản hồi cho người gửi thiệp (tối đa 500 ký tự):');if(!response?.trim())return;try{await post(`/community/posts/${item.id}/replies`,{text:response.trim()});await loadCommunityFeed();toast('Đã gửi lời phản hồi.');}catch(error){toast(error.message,true);}};card.append(replyButton);}
   const stats=element('div','community-stats');stats.append(element('span','',`${item.views} lượt xem`));
   if(item.member_id!==state.auth.member.id){const heart=element('button','button secondary',`${item.hearted?'♥':'♡'} ${item.hearts} trái tim`);heart.type='button';heart.setAttribute('aria-pressed',String(Boolean(item.hearted)));
   heart.onclick=async()=>{try{await post(`/community/posts/${item.id}/heart`,{});await loadCommunityFeed();}catch(error){toast(error.message,true);}};stats.append(heart);}else stats.append(element('span','',`${item.hearts} trái tim`));
   if(item.member_id===state.auth.member.id){const remove=element('button','text-button','Xóa thiệp');remove.type='button';remove.onclick=async()=>{if(!confirm('Xóa thiệp này khỏi bảng tin gia đình?'))return;try{await api(`/community/posts/${item.id}`,{method:'DELETE'});await loadCommunityFeed();}catch(error){toast(error.message,true);}};stats.append(remove);}
   card.append(stats);target.append(card);
   if(item.member_id!==state.auth.member.id&&!item.viewed)void post(`/community/posts/${item.id}/view`,{}).catch(()=>{});
  }
 }catch(error){target.replaceChildren(element('p','error-text',error.message));}
}
function recordingNode(file) {
 const node = element('div', 'recording-item'); node.append(element('strong', '', `${file.speaker === 'assistant' ? 'Giọng Hiếu AI' : file.speaker === 'cough' ? 'Bản ghi tiếng ho' : 'Giọng của bạn'} · ${dateText(file.created)}`));
 const audio = element('audio'); audio.controls = true; audio.preload = 'none'; audio.src = '/api/files/' + file.id;
 audio.addEventListener('play',()=>stopReading());
 const download = element('a', '', '↓ Tải bản ghi'); download.href = audio.src; download.download = `${file.speaker}-${file.id}.${file.mime.includes('wav') ? 'wav' : file.mime.includes('mp4') ? 'm4a' : file.mime.includes('ogg') ? 'ogg' : 'webm'}`;
 node.append(audio, download); return node;
}
function renderMessages() {
 voiceDock.append(voiceTrigger);
 const list = $('#chat-messages'); list.replaceChildren(); const prompts = $('#chat-prompts'); prompts.replaceChildren();
 const d = descriptions[state.page]; if (!d) return;
 if (!state.messages.length && !state.files.length) {
  const welcome = element('div', 'chat-welcome'); const badge = element('div', 'welcome-icon'); const illustration=element('span','emoji',emojis[state.page]);illustration.setAttribute('aria-hidden','true');badge.append(illustration); welcome.append(badge, element('h2', '', d.welcome), element('p', '', d.intro)); list.append(welcome);
  if(state.page==='companion'){welcome.prepend(voiceTrigger);badge.hidden=true;}
 }
 const timeline = [...state.messages.map(m => ({ kind: 'message', created: m.created, data: m })), ...state.files.filter(f => f.mime.startsWith('audio/')).map(f => ({ kind: 'audio', created: f.created, data: f }))].sort((a, b) => a.created.localeCompare(b.created));
 for (const item of timeline) list.append(item.kind === 'message' ? messageNode(item.data) : recordingNode(item.data));
 if(state.page==='companion'&&!isReadOnly())for(const suggestion of ['Hôm nay tôi khỏe','Hơi rát cổ','Đêm qua khó ngủ']){
  const button=element('button','prompt-chip',suggestion);button.type='button';button.onclick=()=>{$('#chat-input').value=suggestion;void sendChat({preventDefault(){}});};prompts.append(button);
 }
 $('#delete-conversation').disabled = !state.thread;
 updateThreadAccess();
 scrollChat();
}
function scrollChat() { const list = $('#chat-messages'); requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; }); }
function setBusy(busy) {
 state.sending = busy; $('#send-button').disabled = busy; $('#chat-input').disabled = busy; $('#new-conversation').disabled = busy; $('#delete-conversation').disabled = busy || !state.thread;
 $('#image-input').disabled = busy; $('#voice-start').disabled = busy; $('#cough-start').disabled = busy;
 $('#camera-input').disabled=busy;$('#image-menu-open').disabled=busy;
 $('#loading-message')?.remove();
 if (busy) { const node = element('div', 'loading-bubble'); node.id = 'loading-message'; const dots = element('span', 'dots'); dots.append(element('span'), element('span'), element('span')); node.append(dots, document.createTextNode(state.page === 'medicine' ? 'Đang đọc và tra cứu nguồn y khoa…' : 'Hiếu AI đang suy nghĩ…')); $('#chat-messages').append(node); scrollChat(); }
}
function isReadOnly(){return Boolean(state.thread&&!state.thread.editable);}
function updateThreadAccess(){
 const readonly=isReadOnly();$('#sharing-controls').hidden=readonly;$('#readonly-notice').hidden=!readonly;
 $('#thread-shared').checked=state.thread?Boolean(state.thread.shared):!['companion','community'].includes(state.page);
 $('#sharing-controls').hidden=readonly||state.page==='community';
 $('#sharing-description').textContent=state.thread?`Chia sẻ thông tin của ${state.thread.member_name||'bạn'} với người quản lý gia đình`:'Chia sẻ với người quản lý gia đình';
 $('#chat-form').hidden=readonly;$('#chat-prompts').hidden=readonly;$('#delete-conversation').disabled=readonly||!state.thread;
 $('#voice-start').disabled=readonly;$('#cough-start').disabled=readonly;$('#save-portion').disabled=readonly;
}
function authTab(mode){
 $$('[data-auth]').forEach(button=>{button.classList.toggle('active',button.dataset.auth===mode);button.setAttribute('aria-pressed',String(button.dataset.auth===mode));});
 $$('[data-auth-panel]').forEach(panel=>{panel.hidden=panel.dataset.authPanel!==mode;});$('#login-error').textContent='';
 if(mode==='join')resetJoinFlow();
}
function resetJoinFlow(){state.joinCode=null;$('#join-code-form').hidden=false;$('#join-form').hidden=true;$('#join-name').value='';$('#join-relationship').value='';$('#join-address').value='';}
async function bootstrapAuth(){
 const auth=await api('/auth');state.auth=auth;
 if(!auth.authenticated){showLogin();return;}
 await showApp();
}
async function refreshFamily(){
 const data=await api('/family');state.familyData=data;state.auth=data;
 $('#family-other-health').replaceChildren();
 await renderHealth({auth:data,api,post,toast,navigate,speak:(text,options={})=>readResponse(text,options),prepareSpeech:()=>null});
 for(const child of [...$('#family-health').children])if(!child.classList.contains('camera-pulse')&&!child.classList.contains('pulse-book'))$('#family-other-health').append(child);
 const hasFamily=Boolean(data.family);$('#no-family-banner').hidden=hasFamily;$('#create-family-panel').hidden=hasFamily;$('#existing-family-grid').hidden=!hasFamily;$('#members-panel').hidden=!hasFamily;
 $('#family-tabs').hidden=!hasFamily;$('#family-contacts').hidden=!hasFamily;$('#family-other-health').hidden=!hasFamily;
 if(!hasFamily){
  $('#family-title').textContent='Gia đình của mình';$('#family-breadcrumb').textContent='Tài khoản của bạn';$('#family-role-label').textContent=`${data.user.name} · Chưa có gia đình`;
  $('#family-shortcut').textContent=data.user.name.split(/\s+/).slice(-2).map(n=>n[0]).join('').toUpperCase();$('#family-members').replaceChildren();$('#history-member').replaceChildren(new Option('Thông tin của tôi','all'));return;
 }
 $('#family-title').textContent='Sống khỏe';$('#family-breadcrumb').textContent=data.family.name;
 $('#voice-share-health').checked=localStorage.getItem('voice-share-health:'+data.member.id)==='true';
 $('#family-role-label').textContent=`Bạn là ${data.member.name} · ${roleName(data.member.role)}`;
 $('#family-shortcut').textContent=data.member.name.split(/\s+/).slice(-2).map(n=>n[0]).join('').toUpperCase();
 $('#my-family-profile').replaceChildren(element('h3','',data.member.name),element('p','muted',[data.member.relationship,roleName(data.member.role)].filter(Boolean).join(' · ')),element('p','tiny',data.member.hasAccount?'Bạn đăng nhập lại bằng email và mật khẩu.':'Đây là hồ sơ ẩn danh được ghi nhớ trên thiết bị. Đổi máy hoặc đăng xuất sẽ cần vào lại bằng mã và tạo hồ sơ mới.'));
 $('#profile-relationship').value=data.member.relationship||'';$('#profile-address').value=data.member.address||'bạn';
 $('#invite-panel').hidden=data.member.role!=='owner';$('#family-invite-code').textContent=data.family.inviteCode||'';$('#family-name-input').value=data.family.name;
 const canManage=['owner','admin'].includes(data.member.role);$('#members-title').textContent=canManage?'Thành viên gia đình':'Hồ sơ thành viên';
 $('#member-count').textContent=`${data.members.filter(m=>m.status==='active').length} đang hoạt động`;
 const list=$('#family-members');list.replaceChildren();
 for(const member of data.members){
  const row=element('article','member-row');row.dataset.memberId=member.id;
  const badge=element('div','member-avatar',member.name.split(/\s+/).slice(-2).map(n=>n[0]).join('').toUpperCase());const copy=element('div','member-copy');
  copy.append(element('strong','',member.name+(member.id===data.member.id?' (bạn)':'')),element('small','',[member.relationship,roleName(member.role)].filter(Boolean).join(' · ')));
  const actions=element('div','member-actions');
  const actionButton=(label,action,danger=false)=>{const button=element('button','button '+(danger?'danger':'secondary'),label);button.type='button';button.dataset.action=action;button.addEventListener('click',()=>void memberAction(member,action));actions.append(button);};
  if(canManage&&member.id!==data.member.id&&member.role!=='owner'&&(data.member.role==='owner'||member.role==='member')){
   if(data.member.role==='owner'&&member.status==='active')actionButton(member.role==='admin'?'Gỡ quyền quản lý':'Giao quyền quản lý',member.role==='admin'?'demote':'promote');
   actionButton('Xóa thành viên','remove',true);
  }
  if(canManage&&member.status==='active'){
   const view=element('button','text-button','Xem nhật ký ↗');view.type='button';view.addEventListener('click',()=>{state.historyMember=member.id;$('#history-member').value=member.id;void navigate('history').catch(e=>toast(e.message,true));});actions.append(view);
  }
  row.append(badge,copy,actions);list.append(row);
 }
 const select=$('#history-member');select.replaceChildren(new Option('Tất cả thông tin được phép xem','all'));
 for(const member of data.members.filter(m=>m.status==='active'))select.append(new Option(member.name,member.id));
 if(![...select.options].some(o=>o.value===state.historyMember))state.historyMember='all';select.value=state.historyMember;
 await renderEmergencyContacts(data);
 setFamilyTab(state.familyTab);
}
function setFamilyTab(tab){
 state.familyTab=tab;const people=tab==='people';
 if(people)stopCameraPulse();
 if(people)void loadVoices();
 $('#family-health').hidden=people;
 $('#existing-family-grid').hidden=!people;
 $('#members-panel').hidden=!people;
 $('#family-contacts').hidden=!people;
 $('#family-other-health').hidden=!people;
 $$('#family-tabs [data-family-tab]').forEach(button=>button.classList.toggle('active',button.dataset.familyTab===tab));
}
async function renderEmergencyContacts(data){
 const saved=$('#emergency-saved'),fields=$('#emergency-form .emergency-fields');saved.replaceChildren();fields.replaceChildren();
 const result=await api('/emergency/contacts');state.emergencyContacts=result.contacts;
 const manage=['owner','admin'].includes(data.member.role);
 $('#emergency-form').hidden=!manage;
 if(manage){for(let i=0;i<2;i++){
  const row=element('div','emergency-row');const member=element('select');member.name='member'+i;
  member.append(new Option(i===0?'Số ưu tiên 1: Chọn người thân':'Số ưu tiên 2: Chọn người thân',''));
  for(const person of data.members.filter(m=>m.status==='active'))member.append(new Option(person.name,person.id));
  member.value=result.contacts[i]?.member_id||'';
  const phone=element('input');phone.type='tel';phone.name='phone'+i;phone.placeholder='Số điện thoại';phone.value=result.contacts[i]?.phone||'';phone.inputMode='tel';
  row.append(member,phone);fields.append(row);
 }}
 if(!result.contacts.length)saved.append(element('p','muted','Chưa có số liên hệ khẩn cấp.'));
 for(const contact of result.contacts)saved.append(element('p','',`${contact.priority}. ${contact.name}: ${contact.phone}`));
}
function roleName(role){return {owner:'Chủ gia đình',admin:'Người quản lý',member:'Thành viên'}[role]||'Thành viên';}
async function memberAction(member,action){
 if(action==='remove'&&!confirm(`Bạn muốn xóa ${member.name}? Thành viên sẽ không còn truy cập gia đình này.`))return;
 try{await api('/family/members/'+member.id,{method:'PATCH',body:JSON.stringify({action})});await refreshFamily();await refreshState();toast('Đã cập nhật thành viên.');}catch(error){toast(error.message,true);}
}
async function signOut(){
 if(state.sending){toast('Đợi AI trả lời xong rồi đăng xuất nhé.');return;}
 if(!confirm(state.auth?.user?.anonymous?'Nếu đăng xuất, lần sau bạn sẽ tạo hồ sơ ẩn danh mới khi vào bằng mã gia đình. Tiếp tục?':'Đăng xuất khỏi thiết bị này? Bạn sẽ cần đăng nhập lại để xem thông tin gia đình.'))return;
 try{if(state.voice)await stopVoice();await post('/logout',{});++loadVersion;showLogin();authTab('login');}catch(error){toast(error.message,true);}
}
function fileAsData(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Không đọc được tệp.')); reader.readAsDataURL(file); }); }
async function prepareImage(file) {
 if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Chọn ảnh JPEG, PNG hoặc WebP. Với iPhone, chọn ảnh ở định dạng tương thích JPEG.');
 if (file.size > 20 * 1024 * 1024) throw new Error('Ảnh quá lớn, vui lòng chọn ảnh dưới 20 MB.');
 const bitmap = await createImageBitmap(file);
 const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height)); const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
 const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
 const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85)); if (!blob) throw new Error('Không xử lý được ảnh.');
 return { name: file.name, data: await fileAsData(blob) };
}
function clearAttachments() { state.attachments = []; $('#image-input').value = ''; renderAttachments(); }
function renderAttachments() {
 const preview = $('#attachment-preview'); preview.replaceChildren();
 state.attachments.forEach((image, index) => { const item = element('div', 'preview-image'); const img = element('img'); img.src = image.data; img.alt = image.name; const remove = element('button', '', '×'); remove.type = 'button'; remove.setAttribute('aria-label', 'Bỏ ảnh ' + (index + 1)); remove.addEventListener('click', () => { state.attachments.splice(index, 1); renderAttachments(); }); item.append(img, remove, element('small', '', state.page === 'meals' ? image.kind==='before'?'Trước bữa':image.kind==='after'?'Sau bữa':`${index === 0 ? 'Trước bữa' : index === 1 ? 'Sau bữa' : 'Ảnh bổ sung'}` : image.name)); preview.append(item); });
}
async function sendChat(event) {
 stopReading();
 if(state.imageBusy)return;
 event.preventDefault(); if (state.sending) return;
 if(isReadOnly()){toast('Đây là nội dung được chia sẻ. Chọn Bắt đầu mới để trò chuyện bằng hồ sơ của bạn.');return;}
 if(state.communityRecorder){toast('Chờ lưu lời dặn xong rồi tạo thiệp nhé.');return;}
 const text = $('#chat-input').value.trim(); if (!text && !state.attachments.length) return;
 if(state.page==='companion'&&urgentSelfReport(text)&&state.urgentBypassText!==text){$('#home-emergency').click();toast('Bạn vừa nêu dấu hiệu cần được hỗ trợ ngay. Hãy chọn số gọi trong cửa sổ.');return;}
 state.urgentBypassText=null;
 if (state.voice) {
  if (state.attachments.length) { toast('Kết thúc voice trước khi gửi ảnh nhé.'); return; }
  try { state.voice.mute(true); $('#voice-mute').textContent = 'Bật mic'; state.voice.sendText(text); await saveTranscript('user', text, state.thread.id); $('#chat-input').value = ''; } catch (error) { toast(error.message, true); } return;
 }
 const attachments = [...state.attachments]; const page = state.page; let thread;
 const speechContext=page==='meals'&&reader.enabled?audioContextForClick():null;
 try {
  if (page === 'meals' && !state.meal && !attachments.length && !state.messages.length) { toast('Bạn có thể thêm ảnh bữa ăn bằng nút máy ảnh. Chat tư vấn vẫn dùng được.'); }
  setBusy(true); thread = await ensureThread();
  const meal = page === 'meals' && !state.meal && attachments.length ? { label: $('#meal-label').value, date: $('#meal-date').value, portion: $('#meal-portion').value === '' ? null : Number($('#meal-portion').value) } : undefined;
  const mealPhotoText=attachments.length===1&&attachments[0].kind==='after'?'Đây là ảnh SAU khi ăn. Hãy so với ảnh trước trong cuộc trò chuyện nếu có; nếu thiếu ảnh trước thì nói rõ.':attachments.length===1&&attachments[0].kind==='before'?'Đây là ảnh TRƯỚC khi ăn. Đợi ảnh sau rồi mới ước lượng lượng đã ăn.':'Ảnh được gửi theo thứ tự trước bữa, sau bữa (nếu có). Hãy phân tích bữa ăn; nếu thiếu ảnh thì nói rõ.';
  const result = await post('/chat', { threadId: thread.id, text: text || (page === 'meals' ? mealPhotoText : page === 'community' ? 'Hãy giúp tôi viết lời cho thiệp chia sẻ từ ảnh này, chỉ nói điều nhìn thấy.' : 'Giúp mình đọc và phân tích các ảnh đính kèm.'), images: attachments, meal });
  $('#chat-input').value = ''; clearAttachments();
  await loadThread(thread.id); await refreshState();
  if(state.page===page&&state.thread?.id===thread.id){
   readResponse(result.message.text,{threadId:page==='companion'?thread.id:null,context:speechContext});
  }else releaseAudio(speechContext);
  if (page === 'medicine') {
   const notices={unverified:'Chưa xác nhận được lượt tra cứu và nguồn. Không dùng kết quả để quyết định điều trị.',citations_only:'Có liên kết nguồn nhưng chưa nhận diện được nguồn chính thức. Hãy kiểm tra từng kết luận.',official:'Có nguồn cơ quan chính thức; nội dung và mức phù hợp với bạn vẫn cần kiểm tra.',multiple_official:'Có từ hai nguồn cơ quan chính thức; từng kết luận vẫn cần kiểm tra với dược sĩ/bác sĩ.'};
   toast(notices[result.evidenceLevel]||'Hãy kiểm tra nguồn trước khi dùng kết quả.',result.evidenceLevel==='unverified');
  }
 } catch (error) {
  releaseAudio(speechContext);
  toast(error.message, true);
  if (error.saved && thread) { $('#chat-input').value = ''; clearAttachments(); await loadThread(thread.id).catch(() => {}); await refreshState().catch(() => {}); }
 } finally {setBusy(false);}
}
function urgentSelfReport(text){
 return /^(?:tôi|mình|bà|ông|bác|mẹ|bố|con)\s+(?:đang\s+|bị\s+|thấy\s+)?(?:đau tức ngực|đau ngực dữ dội|khó thở nặng|ngất|choáng nặng|ngã)(?=\s|[,.!?;:]|$)/i.test(String(text).trim());
}
async function loadVoices() {
 if ($('#voice-select').dataset.loaded === 'true') return;
 try {
  const data = await api('/voice/options'); const select = $('#voice-select'); select.replaceChildren();
  const raw = data.voices; const entries = Array.isArray(raw) ? raw : raw?.data || raw?.voices || [];
  for (const voice of entries) { const value = voice.id || voice.voice_id || voice.value; if (!value) continue; const option = element('option', '', `Giọng ${select.options.length+1}`); option.value = value; select.append(option); }
  if (!select.options.length) { const option = element('option', '', data.configuredVoice ? 'Giọng mặc định' : 'Chưa có giọng khả dụng'); option.value = data.configuredVoice || ''; select.append(option); }
  if (data.configuredVoice && [...select.options].some(o => o.value === data.configuredVoice)) select.value = data.configuredVoice;
  select.dataset.loaded = 'true';
  $('#voice-config-error').hidden = !data.needsTts;
  if (data.needsTts) { $('#voice-config-error').textContent = 'Chưa tải được giọng nói. Vui lòng thử lại sau.'; }
 } catch (error) { $('#voice-config-error').textContent = error.message; $('#voice-config-error').hidden = false; $('#voice-select').replaceChildren(new Option('Chưa tải được danh sách giọng', '')); }
}
function keepSave(promise) {
 state.pendingSaves.add(promise); promise.finally(() => state.pendingSaves.delete(promise)).catch(() => {}); return promise;
}
async function saveTranscript(role, text, threadId) {
 const message = await post('/transcripts', { threadId, role, text });
 if (state.thread?.id === threadId) {
  state.messages.push(message); const welcome = $('#chat-messages .chat-welcome'); if (welcome) welcome.remove(); $('#chat-prompts').replaceChildren(); $('#chat-messages').append(messageNode(message)); scrollChat();
 }
 return message;
}
function voiceTextNode(responseId) {
 let bubble = state.voiceBubbles.get(responseId);
 if (!bubble) { const node = element('article', 'message assistant'); node.dataset.voiceResponse = responseId; node.append(element('div', 'message-label', '✧ Hiếu AI · đang trả lời')); bubble = element('div', 'message-bubble'); node.append(bubble); $('#chat-messages .chat-welcome')?.remove(); $('#chat-prompts').replaceChildren(); $('#chat-messages').append(node); state.voiceBubbles.set(responseId, bubble); }
 return bubble;
}
function speakVoiceFallback(text){
 if(!state.voice||!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window)){$('#voice-status').textContent='Chưa phát được tiếng. Chạm “Bật loa” rồi thử lại.';return;}
 state.voiceFallbackRestore?.();window.speechSynthesis.cancel();
 const voice=state.voice,wasMuted=voice.muted;
 voice.mute(true);
 const utterance=new SpeechSynthesisUtterance(speechText(text));utterance.lang='vi-VN';utterance.rate=.96;
 const vietnamese=window.speechSynthesis.getVoices().find(item=>/^vi(?:-|_)/i.test(item.lang));if(vietnamese)utterance.voice=vietnamese;
 state.voiceFallbackUtterance=utterance;
 const finish=()=>{if(state.voiceFallbackUtterance!==utterance)return;state.voiceFallbackUtterance=null;state.voiceFallbackRestore=null;if(state.voice===voice&&!wasMuted)voice.mute(false);};state.voiceFallbackRestore=finish;
 utterance.onend=finish;utterance.onerror=event=>{finish();if(!['canceled','interrupted'].includes(event.error))$('#voice-status').textContent='Chạm “Bật loa” để nghe lại phản hồi.';};
 window.speechSynthesis.speak(utterance);
 $('#voice-status').textContent='Đang đọc phản hồi…';
}
function voiceEvent(event, threadId) {
 if (!state.voice || state.voiceStopping) return;
 if(event.type==='skytruong.queue.waiting'||event.type==='skytruong.queue.keepalive'){$('#voice-status').textContent='Đang có người dùng Voice. Bạn đang chờ đến lượt…';$('#mobile-voice-label').textContent='Đang chờ đến lượt Voice';return;}
 if(event.type==='skytruong.client.audio_blocked'){state.voiceAudioBlocked=true;$('#voice-status').textContent='Điện thoại đang chặn âm thanh. Chạm “Bật loa” ở thanh cuộc gọi.';$('#mobile-voice-label').textContent='Chạm Bật loa để nghe';}
 if(event.type==='skytruong.client.audio_ready'){state.voiceAudioBlocked=false;$('#voice-status').textContent='Âm thanh đã bật.';}
 if (event.type === 'skytruong.client.ready') $('#voice-status').textContent = state.cough ? 'Ghi tiếng ho tối đa 20 giây, sau đó chọn Nhận xét' : 'Mình đang lắng nghe bạn…';
 if (event.type === 'input_audio_buffer.speech_started'){clearTimeout(state.voiceFallbackTimer);if(state.voiceFallbackUtterance){state.voiceFallbackRestore?.();window.speechSynthesis.cancel();}$('#voice-status').textContent = state.cough ? 'Đang ghi âm thanh…' : 'Đang nghe bạn nói…';}
 if (event.type === 'input_audio_buffer.speech_stopped') { state.audioItems++; $('#voice-status').textContent = state.cough ? 'Đã nhận một đoạn âm thanh' : 'Mình đang suy nghĩ…'; }
 if (event.type === 'conversation.item.input_audio_transcription.completed') {
  const key = event.item_id || event.id; const text = event.transcript?.trim();
  if (text && !state.completedInput.has(key)) { state.completedInput.add(key); keepSave(saveTranscript('user', text, threadId).catch(error => toast('Chưa lưu được lời nói: ' + error.message, true))); }
  if(text&&urgentSelfReport(text)){void stopVoice();$('#home-emergency').click();}
 }
 if (event.type === 'response.output_text.delta') {
  const key = event.response_id || 'current'; const text = (state.voiceText.get(key) || '') + (event.delta || ''); state.voiceText.set(key, text); markdown(voiceTextNode(key), text); scrollChat();
 }
 if (event.type === 'skytruong.tts.audio' && state.voice){state.voiceAudioResponses.add(event.response_id);clearTimeout(state.voiceFallbackTimer);if(state.voiceFallbackUtterance){state.voiceFallbackRestore?.();window.speechSynthesis.cancel();}$('#voice-status').textContent = 'Hiếu AI đang nói…';}
 if (event.type === 'skytruong.client.audio_drained' && state.voice) $('#voice-status').textContent = 'Mình đang lắng nghe bạn…';
 if (event.type === 'response.done') {
  const key = event.response?.id || event.response_id || 'current';
  const text = state.voiceText.get(key) || (event.response?.output || []).flatMap(o => o.content || []).map(c => c.text || c.transcript || '').join('').trim();
  if(text){state.lastVoiceReply=text;$('#mobile-voice-audio').textContent='🔊 Nghe lại';if(!state.voiceAudioResponses.has(key)||state.voiceAudioBlocked){clearTimeout(state.voiceFallbackTimer);state.voiceFallbackTimer=setTimeout(()=>{if(state.voice&&(state.voiceAudioBlocked||!state.voiceAudioResponses.has(key))){if(state.voiceAudioBlocked)state.voice.clearPlayback();speakVoiceFallback(text);}},1500);}}
  if (text && !state.completedText.has(key)) {
   state.completedText.add(key); state.voiceBubbles.get(key)?.closest('.message')?.remove(); state.voiceBubbles.delete(key);
   keepSave(saveTranscript('assistant', text, threadId).catch(error => toast('Chưa lưu được phản hồi AI: ' + error.message, true)));
  }
  if (state.voice && state.cough) $('#voice-status').textContent = 'Đang ghi âm thanh…';
 }
 if (event.type === 'skytruong.client.closed' && !state.voiceStopping) { toast('Cuộc trò chuyện đã kết thúc. Mình đang phân tích đoạn âm thanh.'); void stopVoice(); }
}
async function startVoice(cough = false, preparedAudio = null) {
 stopReading();
 const cancel=()=>releaseAudio(preparedAudio);
 if(state.imageBusy){toast('Chờ xử lý ảnh xong trước khi bật mic nhé.');cancel();return;}
 if(isReadOnly()){toast('Hãy bắt đầu cuộc trò chuyện của riêng bạn trước khi bật mic.');cancel();return;}
 if (state.voice || state.voiceBusy || state.voiceStopping){cancel();return;}
 if (!navigator.onLine) { toast('Cần kết nối Internet để trò chuyện bằng giọng nói.', true); cancel();return; }
 if (!$('#voice-select').value) { toast('Chưa có giọng nói khả dụng. Vui lòng thử lại sau.', true); cancel();return; }
 if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { toast('Micro cần HTTPS hoặc localhost và trình duyệt có hỗ trợ.', true); cancel();return; }
 const playbackContext=preparedAudio||audioContextForClick();
 if(!playbackContext){toast('Trình duyệt chưa mở được âm thanh.',true);return;}
 state.voiceBusy = true; state.cough = cough; state.audioItems = 0; state.voiceAudioBlocked=false;state.voiceAudioResponses.clear();state.lastVoiceReply='';$('#mobile-voice-audio').textContent='🔊 Bật loa';
 $('#voice-start').disabled = true; $('#cough-start').disabled = true; $('#voice-status').textContent = 'Đang mở phiên trò chuyện…';
 try {
  const thread = await ensureThread(); const voice = $('#voice-select').value;
  state.voiceText.clear(); state.voiceBubbles.clear(); state.completedText.clear(); state.completedInput.clear();
  const client = new SkyTruongVoice({ audioContext:playbackContext,createSession: async () => { const session = await post('/voice/session', { threadId: thread.id, voice, cough }); state.voiceMax = session.max_seconds || 300; return session; }, onEvent: event => voiceEvent(event, thread.id), onError: error => { toast(error.message, true); if (!state.voiceStopping) void stopVoice(); } });
  state.voice = client;
  $('#voice-start').hidden = true; $('#cough-start').hidden = true; $('#voice-active-controls').hidden = false;
  $('#voice-mute').hidden = true; $('#voice-interrupt').hidden = true; $('#voice-resume').hidden = true;
  $('#mobile-voice-bar').hidden = false; $('#mobile-voice-label').textContent = 'Đang kết nối…';
  await client.start({ input: 'audio', cough });
  if (state.voice !== client) return;
  $('#voice-mute').hidden = false; $('#voice-interrupt').hidden = false; $('#voice-resume').hidden = false;
  state.voiceStartedAt = Date.now();
  if (!cough) setToolPane('chat');
  $('#voice-orb').classList.add('active'); $('#voice-start').hidden = true; $('#cough-start').hidden = true; $('#voice-active-controls').hidden = false; $('#voice-select').disabled = true; $('#new-conversation').disabled = true; $('#delete-conversation').disabled = true;
  $('#voice-mute').textContent = 'Tắt mic'; $('#cough-analyze').hidden = !cough; $('#mobile-voice-bar').hidden = false;
  state.timer = setInterval(() => { const elapsed = Math.floor((Date.now() - state.voiceStartedAt) / 1000); const time = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`; $('#chat-subtitle').textContent = `Đang kết nối · ${time} / ${Math.floor(state.voiceMax / 60)} phút`; $('#mobile-voice-label').textContent = state.voiceAudioBlocked?'Chạm Bật loa để nghe':'Đang nói · ' + time; if (elapsed >= state.voiceMax - 1) void stopVoice(); }, 1000);
  if (cough) state.coughTimer = setTimeout(() => { if (state.voice && state.cough) $('#cough-analyze').click(); }, 20000);
 } catch (error) { if(!state.voice)releaseAudio(playbackContext);if(error.message==='Voice start cancelled')return; toast(error.message, true); $('#voice-config-error').textContent = error.message; $('#voice-config-error').hidden = false; await stopVoice(); }
 finally { state.voiceBusy = false; $('#voice-start').disabled = false; $('#cough-start').disabled = false; }
}
async function stopVoice() {
 if (state.voiceStopping) return;
 state.voiceStopping = true; const client = state.voice; const wasStarting = client?.starting; const threadId = state.thread?.id; state.voice = null;
 clearTimeout(state.voiceFallbackTimer);if(state.voiceFallbackUtterance){state.voiceFallbackRestore?.();window.speechSynthesis.cancel();}state.voiceFallbackRestore=null;
 clearInterval(state.timer); clearTimeout(state.coughTimer);
 const assessment = client?.takeAnalysisAudio();
 client?.close();
 $('#voice-orb').classList.remove('active'); $('#voice-start').hidden = false; $('#cough-start').hidden = true; $('#voice-active-controls').hidden = true; $('#voice-mute').hidden = false; $('#voice-interrupt').hidden = false; $('#voice-resume').hidden = false; $('#cough-analyze').hidden = true; $('#mobile-voice-bar').hidden = true;
 $('#voice-select').disabled = false; $('#voice-start').disabled = true; $('#cough-start').disabled = true; $('#new-conversation').disabled = false; $('#delete-conversation').disabled = !state.thread; $('#voice-status').textContent = 'Phiên đã kết thúc'; $('#chat-subtitle').textContent = 'Người bạn chăm sóc mỗi ngày';
 if (assessment && threadId) void queueAudioAssessment(assessment,threadId);
 else if (client && !wasStarting) toast('Chưa có đủ âm thanh để phân tích; Hiếu AI không lưu bản ghi.');
 await Promise.allSettled([...state.pendingSaves]);
 $('#voice-status').textContent = 'Phiên đã kết thúc'; state.voiceStopping = false; state.cough = false; state.voiceAudioBlocked=false; $('#voice-start').disabled = false; $('#cough-start').disabled = false;
 if (!$('#app-shell').hidden) await refreshState().catch(() => {});
}

async function queueAudioAssessment(assessment, threadId) {
 try {
  const queued = await post('/health/audio-assessment', {threadId,audio:assessment.audio,consent:true,shareWithFamily:$('#voice-share-health').checked});
  assessment.audio = '';
  for (let attempt=0;attempt<45;attempt++) {
   await new Promise(resolve=>setTimeout(resolve,2000));
   const data=await api('/health/audio-assessment/'+queued.jobId);
   if(data.status==='queued')continue;
   if(data.status==='error')throw Error(data.error||'Chưa phân tích được âm thanh.');
   const labels={cough:'tiếng giống ho',hoarse_voice:'khàn giọng',labored_breathing:'thở gấp'};
   const possible=Object.entries(labels).filter(([key])=>data.result[key]==='possible').map(([,label])=>label);
   if(data.result.quality==='poor')toast('Đoạn âm chưa đủ rõ để đếm tiếng ho; Hiếu AI không lưu âm thanh.');
   else {
    const coughCount=data.result.cough_count;
    const countText=coughCount===null?'chưa đếm rõ tiếng ho':`${coughCount} tiếng ho nghe được`;
    const other=possible.filter(label=>label!=='tiếng giống ho');
    toast(`Đoạn trò chuyện gần nhất: ${countText}${other.length?`; thêm nghi vấn ${other.join(', ')}`:''}. ${data.sharedWithAdmin?'Đã gửi nhận xét cho người quản lý.':'Nhận xét chỉ hiển thị cho bạn.'} Âm thanh phân tích đã xóa.`);
   }
   return;
  }
  throw Error('Phân tích âm thanh quá lâu. Hãy kiểm tra lại sau.');
 } catch(error) { assessment.audio=''; if(!$('#app-shell').hidden)toast(error.message,true); }
}

$$('[data-auth]').forEach(button=>button.addEventListener('click',()=>authTab(button.dataset.auth)));
for(const mode of ['register','join','login']){
 $('#'+mode+'-form').addEventListener('submit',async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button[type=submit]');button.disabled=true;$('#login-error').textContent='';
  const payload=mode==='register'?{name:$('#register-name').value,email:$('#register-email').value,password:$('#register-password').value}:mode==='join'?{code:state.joinCode,name:$('#join-name').value,relationship:$('#join-relationship').value,address:$('#join-address').value}:{email:$('#login-email').value,password:$('#password').value};
  try{await post('/'+mode,payload);$('#password').value='';$('#register-password').value='';if(mode!=='login')history.replaceState(null,'','#home');await bootstrapAuth();}catch(error){$('#login-error').textContent=error.message;}finally{button.disabled=false;}
 });
}
$('#logout').addEventListener('click',()=>void signOut());$('#family-logout').addEventListener('click',()=>void signOut());
$('#join-code-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button[type=submit]');button.disabled=true;$('#login-error').textContent='';try{const code=$('#join-code').value;const family=await post('/join/preview',{code});state.joinCode=code;$('#join-family-label').textContent=`Tham gia ${family.name}`;$('#join-code-form').hidden=true;$('#join-form').hidden=false;$('#join-name').focus();}catch(error){$('#login-error').textContent=error.message;}finally{button.disabled=false;}});
$('#join-back').addEventListener('click',()=>{resetJoinFlow();$('#login-error').textContent='';});
$('#join-from-app').addEventListener('click',()=>{$('#app-shell').hidden=true;$('#login-screen').hidden=false;$('#auth-entry').hidden=false;authTab('join');});
$('#create-family-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button[type=submit]');button.disabled=true;$('#create-family-error').textContent='';try{await post('/family',{name:$('#create-family-name').value,relationship:$('#create-family-relationship').value,address:$('#create-family-address').value});await bootstrapAuth();await navigate('family');toast('Đã tạo gia đình. Bạn có thể sao chép mã để mời người thân.');}catch(error){$('#create-family-error').textContent=error.message;}finally{button.disabled=false;}});
$('#family-shortcut').addEventListener('click',()=>void navigate('family').catch(e=>toast(e.message,true)));
$('#family-refresh').addEventListener('click',()=>void refreshFamily().catch(e=>toast(e.message,true)));
$('#history-member').addEventListener('change',event=>{state.historyMember=event.target.value;renderHistory();});
$('#copy-family-code').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(state.familyData.family.inviteCode);toast('Đã sao chép mã gia đình.');}catch{toast('Mã gia đình: '+state.familyData.family.inviteCode);}});
$('#rotate-family-code').addEventListener('click',async()=>{if(!confirm('Đổi mã mời? Mã cũ sẽ không nhận thêm thành viên mới.'))return;try{await post('/family/code',{});await refreshFamily();toast('Đã tạo mã mời mới.');}catch(e){toast(e.message,true);}});
$('#rename-family-form').addEventListener('submit',async event=>{event.preventDefault();try{await api('/family',{method:'PATCH',body:JSON.stringify({name:$('#family-name-input').value})});await refreshFamily();toast('Đã đổi tên gia đình.');}catch(e){toast(e.message,true);}});
$('#profile-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button[type=submit]');button.disabled=true;$('#profile-error').textContent='';try{await api('/profile',{method:'PATCH',body:JSON.stringify({relationship:$('#profile-relationship').value,address:$('#profile-address').value})});await refreshFamily();toast('Đã lưu cách Hiếu AI xưng hô với bạn.');}catch(error){$('#profile-error').textContent=error.message;}finally{button.disabled=false;}});
$('#thread-shared').addEventListener('change',async event=>{if(!state.thread)return;try{const shared=event.target.checked;await api('/threads/'+state.thread.id,{method:'PATCH',body:JSON.stringify({shared})});state.thread.shared=shared?1:0;await refreshState();toast(shared?'Đã chia sẻ với người quản lý gia đình.':'Đã chuyển thành riêng tư.');}catch(e){event.target.checked=!event.target.checked;toast(e.message,true);}});
$('#voice-share-health').addEventListener('change',event=>{if(state.auth?.member)localStorage.setItem('voice-share-health:'+state.auth.member.id,String(event.target.checked));});
$$('#living-switch [data-live]').forEach(button=>button.addEventListener('click',()=>void navigate(button.dataset.live)));
$$('#family-tabs [data-family-tab]').forEach(button=>button.addEventListener('click',()=>setFamilyTab(button.dataset.familyTab)));
$('#home-talk').onclick=async()=>{const audio=audioContextForClick();try{await navigate('companion');if(state.page==='companion'){await loadVoices();await startVoice(false,audio);}else releaseAudio(audio);}catch(error){releaseAudio(audio);toast(error.message,true);}};
$('#home-emergency').onclick=async()=>{
 const options=$('#emergency-options');options.replaceChildren();
 try{const data=await api('/emergency/contacts');for(const contact of data.contacts){const link=element('a','button danger full',`Gọi ${contact.name} · ${contact.phone}`);link.href='tel:'+contact.phone;options.append(link);}}
 catch(error){toast(error.message,true);}
 const help=element('a','button secondary full','Gọi cấp cứu 115');help.href='tel:115';options.append(help);$('#emergency-dialog').showModal();
};
$('#emergency-close').onclick=()=>{state.urgentBypassText=$('#chat-input').value.trim();$('#emergency-dialog').close();};
for(const [id,kind] of [['meal-before','before'],['meal-after','after'],['community-photo',null]])$('#'+id).onclick=()=>{if(kind==='after'&&!state.meal&&!state.attachments.some(image=>image.kind==='before')){toast('Hãy chụp ảnh trước bữa ăn trước nhé.');return;}imagePickerContext={page:state.page,threadId:state.thread?.id,kind};$('#camera-input').click();};
$('#community-words').onclick=async()=>{
 const button=$('#community-words'),input=$('#chat-input'),notice=$('#community-record-status');input.focus();
 if(state.communityRecorder?.state==='recording'){state.communityRecorder.stop();button.textContent='🎙 Ghi lời dặn';notice.textContent='Đã dừng ghi. Đang chuẩn bị bản ghi để gửi cùng thiệp…';return;}
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast('Trình duyệt chưa hỗ trợ ghi lời dặn. Bạn có thể viết vào ô bên dưới.');return;}
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});
  const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg'].find(type=>MediaRecorder.isTypeSupported(type));
  const recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined),chunks=[];
  state.communityAudio=null;state.communityRecorder=recorder;
  recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
  let recognition=null;
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(Recognition){recognition=new Recognition();recognition.lang='vi-VN';recognition.continuous=true;recognition.onresult=event=>{if(state.communityRecorder!==recorder)return;for(let i=event.resultIndex;i<event.results.length;i++)if(event.results[i].isFinal){input.value=(input.value+' '+event.results[i][0].transcript).trim();input.dispatchEvent(new Event('input'));}};try{recognition.start();}catch{recognition=null;}}
  const timeout=setTimeout(()=>{if(recorder.state==='recording')button.click();},60000);
  recorder.onstop=async()=>{clearTimeout(timeout);recognition?.stop();stream.getTracks().forEach(track=>track.stop());button.textContent='🎙 Ghi lời dặn';
   if(state.communityRecorder!==recorder)return;
   state.communityRecorder=null;
   const blob=new Blob(chunks,{type:recorder.mimeType||mime||'audio/webm'});
   if(state.page!=='community')return;
   if(blob.size<100||blob.size>8000000){notice.textContent='Bản ghi quá ngắn hoặc quá lớn. Bấm Ghi lời dặn để thử lại.';toast(notice.textContent,true);return;}
   const url=await fileAsData(blob);state.communityAudio={mime:blob.type.split(';')[0],data:url.split(',')[1]};
   notice.textContent=recognition?'Đã lưu bản ghi. Xem chữ ở ô bên dưới, tạo thiệp rồi bấm Gửi cho gia đình.':'Đã lưu bản ghi. Viết lời dặn vào ô bên dưới, tạo thiệp rồi bấm Gửi cho gia đình.';
   toast(notice.textContent);
  };
  recorder.start(1000);button.textContent='■ Dừng ghi lời dặn';notice.textContent='Đang ghi lời dặn. Khi nói xong, bấm Dừng ghi lời dặn.';toast('Đang ghi lời dặn, tối đa 60 giây.');
 }catch(error){toast('Chưa mở được micro: '+error.message,true);}
};
$('#community-create-card').onclick=()=>{
 const input=$('#chat-input');
 if(!input.value.trim()&&!state.attachments.length){input.scrollIntoView({block:'center',behavior:'smooth'});input.focus();toast('Viết lời dặn hoặc chọn ảnh trước khi tạo thiệp.');return;}
 $('#chat-form').requestSubmit();
};
let mealRecognition=null;
$('#meal-mic').onclick=()=>{
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Recognition){toast('Trình duyệt chưa hỗ trợ nhập bằng giọng nói. Bạn có thể viết về bữa ăn bên dưới.',true);return;}
 if(mealRecognition){mealRecognition.stop();return;}
 const button=$('#meal-mic'),input=$('#chat-input'),recognition=new Recognition();mealRecognition=recognition;
 recognition.lang='vi-VN';recognition.continuous=false;recognition.interimResults=false;
 recognition.onresult=event=>{const words=[...event.results].map(item=>item[0]?.transcript||'').join(' ').trim();if(words){input.value=(input.value+' '+words).trim();input.dispatchEvent(new Event('input'));input.focus();toast('Đã nhận lời nói. Xem lại rồi bấm Gửi.');}};
 recognition.onerror=event=>{if(event.error!=='no-speech')toast('Micro chưa nhận được lời nói. Thử nói gần điện thoại hơn.',true);};
 recognition.onend=()=>{if(mealRecognition===recognition)mealRecognition=null;button.textContent='🎙 Nói về bữa ăn';};
 try{recognition.start();button.textContent='■ Dừng nghe';}catch(error){mealRecognition=null;toast(error.message,true);}
};
$('#emergency-form').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;const contacts=[];for(let i=0;i<2;i++){const memberId=form.elements.namedItem('member'+i).value,phone=form.elements.namedItem('phone'+i).value.trim();if(memberId||phone)contacts.push({memberId,phone});}try{await api('/emergency/contacts',{method:'PUT',body:JSON.stringify({contacts})});await renderEmergencyContacts(state.familyData);toast('Đã lưu số gọi khẩn cấp.');}catch(error){toast(error.message,true);}};
$$('[data-page], [data-open]').forEach(button => button.addEventListener('click', () => void navigate(button.dataset.page || button.dataset.open).catch(error => toast(error.message, true))));
window.addEventListener('hashchange', () => { if (!$('#app-shell').hidden) void navigate(location.hash.slice(1), { updateHash: false }); });
$('#new-conversation').addEventListener('click', async () => { if (state.voice || state.voiceBusy) await stopVoice(); ++loadVersion; resetThread(); });
$('#delete-conversation').addEventListener('click', async () => { if (!state.thread || state.voice || state.sending) return; if (!confirm('Xóa cuộc trò chuyện cùng ảnh và bản ghi âm? Thao tác này không thể hoàn tác.')) return; try { await api('/threads/' + state.thread.id, { method: 'DELETE' }); resetThread(); await refreshState(); toast('Đã xóa cuộc trò chuyện.'); } catch (error) { toast(error.message, true); } });
$('#chat-form').addEventListener('submit', sendChat);
$('#chat-input').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && matchMedia('(min-width: 701px)').matches) { event.preventDefault(); $('#chat-form').requestSubmit(); } });
$('#chat-input').addEventListener('input', event => { event.target.rows = Math.min(4, Math.max(1, event.target.value.split('\n').length)); });
async function attachSelectedImages(event){
 const files=[...event.target.files];if(!files.length)return;
 if(state.sending||state.imageBusy){event.target.value='';return;}
 const context=imagePickerContext;imagePickerContext=null;
 if(context&&(context.page!==state.page||context.threadId!==state.thread?.id)){event.target.value='';toast('Bạn đã đổi cuộc trò chuyện. Vui lòng chọn lại ảnh.');return;}
 const snapshot={page:state.page,threadId:state.thread?.id,memberId:state.auth?.member?.id};
 let ready=false;state.imageBusy=true;$('#send-button').disabled=true;$('#image-menu-open').disabled=true;$('#new-conversation').disabled=true;
 try{if(state.attachments.length+files.length>4)throw Error('Mỗi lượt gửi tối đa 4 ảnh.');const images=[];for(const file of files){const image=await prepareImage(file);image.kind=context?.kind||null;images.push(image);}if(snapshot.page!==state.page||snapshot.threadId!==state.thread?.id||snapshot.memberId!==state.auth?.member?.id)throw Error('Cuộc trò chuyện đã thay đổi. Vui lòng chọn lại ảnh.');state.attachments.push(...images);renderAttachments();ready=true;}
 catch(error){toast(error.message,true);}
 finally{state.imageBusy=false;event.target.value='';$('#send-button').disabled=state.sending;$('#image-menu-open').disabled=state.sending;$('#new-conversation').disabled=state.sending||Boolean(state.voice);}
 if(ready&&event.target.id==='camera-input'&&(state.page==='medicine'||(state.page==='meals'&&state.attachments.length>=2)))await sendChat({preventDefault(){}});
}
$('#image-input').addEventListener('change',attachSelectedImages);
$('#camera-input').addEventListener('change',attachSelectedImages);
$$('[data-prompt]').forEach(button => button.addEventListener('click', () => { $('#chat-input').value = button.dataset.prompt; $('#chat-input').focus(); }));
$$('[data-filter]').forEach(button => button.addEventListener('click', () => { state.filter = button.dataset.filter; $$('[data-filter]').forEach(b => b.classList.toggle('active', b === button)); renderHistory(); }));
$('#save-portion').addEventListener('click', async () => { if (!state.meal) return; try { const portion = $('#meal-portion').value === '' ? null : Number($('#meal-portion').value); await api('/meals/' + state.meal.id, { method: 'PATCH', body: JSON.stringify({ portion }) }); state.meal.portion = portion; await refreshState(); toast('Đã cập nhật mức ăn bạn xác nhận.'); } catch (error) { toast(error.message, true); } });
$('#voice-start').addEventListener('click', () => void startVoice(false));
$('#chat-voice-open').addEventListener('click', async () => {await loadVoices();await startVoice(false);});
$('#cough-start').addEventListener('click', () => void startVoice(true));
$('#voice-stop').addEventListener('click', () => void stopVoice());
$('#mobile-voice-stop').addEventListener('click', () => void stopVoice());
$('#mobile-voice-audio').addEventListener('click', async () => {const voice=state.voice;if(!voice)return;try{await voice.resume();if(state.lastVoiceReply){voice.clearPlayback();speakVoiceFallback(state.lastVoiceReply);}else $('#voice-status').textContent='Âm thanh đã bật.';}catch(error){toast(error.message,true);}});
$$('[data-tool-pane]').forEach(button => button.addEventListener('click', () => setToolPane(button.dataset.toolPane)));
$('#voice-mute').addEventListener('click', () => { if (!state.voice) return; state.voice.mute(!state.voice.muted); $('#voice-mute').textContent = state.voice.muted ? 'Bật mic' : 'Tắt mic'; });
$('#voice-interrupt').addEventListener('click', () => state.voice?.interrupt());
$('#voice-resume').addEventListener('click', () => state.voice?.resume().catch(error => toast(error.message, true)));
$('#cough-analyze').addEventListener('click', async () => {
 clearTimeout(state.coughTimer); if (!state.voice) return;
 $('#cough-analyze').hidden = true; await stopVoice();
});
$('#font-size').addEventListener('click', () => { const large = document.documentElement.classList.toggle('large-text'); localStorage.setItem('an-nhien-large-text', String(large)); });
if (localStorage.getItem('an-nhien-large-text') === 'true') document.documentElement.classList.add('large-text');
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('#native-install').hidden = false; });
window.addEventListener('appinstalled', () => { installPrompt = null; $('#native-install').hidden = true; if ($('#install-dialog').open) $('#install-dialog').close(); toast('Hiếu AI đã được cài lên thiết bị.'); });
$$('.install-trigger').forEach(button => button.addEventListener('click', () => $('#install-dialog').showModal()));
$('#close-install').addEventListener('click', () => $('#install-dialog').close());
$('#native-install').addEventListener('click', async () => { if (!installPrompt) return; await installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; $('#native-install').hidden = true; });
function updateOnline() { $('#offline-banner').hidden = navigator.onLine; }
window.addEventListener('online', updateOnline); window.addEventListener('offline', updateOnline); updateOnline();
window.addEventListener('beforeunload', event => { if (state.voice || state.sending || state.pendingSaves.size) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('pagehide', () => { stopReading();stopCameraPulse();state.voice?.close(); });
$('#today-label').textContent = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Bangkok', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
$('#greeting').textContent = `${hour < 12 ? 'Chào buổi sáng ☀️' : hour < 18 ? 'Chào buổi chiều 🌤️' : 'Chào buổi tối 🌙'}\nNhà mình khỏe chứ?`;
$('#meal-date').value = localDate();
if ('serviceWorker' in navigator) {
 const updateButton=element('button','text-button','Tải bản mới');updateButton.type='button';updateButton.hidden=true;updateButton.onclick=()=>location.reload();$('.topbar-right').prepend(updateButton);
 const busy=()=>state.voice||state.voiceBusy||state.sending||state.imageBusy||state.pendingSaves.size||document.querySelector('.camera-pulse [data-stop]')?.hidden===false;
 let hadController=Boolean(navigator.serviceWorker.controller);
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
  if(!hadController){hadController=true;return;}
  if(busy()){updateButton.hidden=false;toast('Đã có bản mới. Hoàn tất thao tác rồi chạm “Tải bản mới”.');}
  else location.reload();
 });
 navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});
 const checkUpdate=()=>navigator.serviceWorker.getRegistration().then(registration=>registration?.update()).catch(()=>{});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkUpdate();});
 window.addEventListener('online',()=>void checkUpdate());
}
try { await bootstrapAuth(); } catch (error) { showLogin(); toast(navigator.onLine ? error.message : 'Bạn đang ngoại tuyến. Kết nối lại để vào gia đình.', true); }
