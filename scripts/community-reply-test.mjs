import assert from 'node:assert/strict';
import {request} from '@playwright/test';
import {testFamily} from './test-session.mjs';

const base=process.env.TEST_URL||'http://localhost:3218';
const owner=await request.newContext({baseURL:base});
const guest=await request.newContext({baseURL:base});
try{
 const family=await testFamily(owner,base);
 const joined=await guest.post('/api/join',{data:{code:family.family.inviteCode,name:'Bà Lan',relationship:'Bà'}});
 assert.equal(joined.status(),201);
 const thread=await guest.post('/api/threads',{data:{mode:'community'}}).then(r=>r.json());
 const message=await guest.post('/api/transcripts',{data:{threadId:thread.id,role:'assistant',text:'Thiệp gửi con cháu'}}).then(r=>r.json());
 const published=await guest.post('/api/community/posts',{data:{threadId:thread.id,messageId:message.id,text:'Lời dặn của bà'}});
 assert.equal(published.status(),201,await published.text());
 const postId=(await published.json()).id;
 assert.equal((await guest.post(`/api/community/posts/${postId}/replies`,{data:{text:'Tự phản hồi'}})).status(),403);
 const reply=await owner.post(`/api/community/posts/${postId}/replies`,{data:{text:'Con đã nhận lời dặn của mẹ ạ 💙'}});
 assert.equal(reply.status(),201,await reply.text());
 const feed=await guest.get('/api/community/posts').then(r=>r.json());
 const post=feed.posts.find(item=>item.id===postId);
 assert.equal(post.reply_count,1);
 assert.equal(post.replies[0].text,'Con đã nhận lời dặn của mẹ ạ 💙');
 assert.equal(post.last_reply_name,family.member.name);
 console.log('PASS: family admin replies to a card, sender sees the reply; ordinary member cannot reply.');
}finally{await owner.dispose();await guest.dispose();}
