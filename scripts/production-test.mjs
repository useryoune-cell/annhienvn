import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { request } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import {pythonCommand,stopPython} from './python-server.mjs';
const artifacts=resolve('artifacts');mkdirSync(artifacts,{recursive:true});const root=mkdtempSync(join(artifacts,'production-test-'));
const port=33000+Math.floor(Math.random()*10000),base='http://127.0.0.1:'+port;let child;
const legacy=new DatabaseSync(join(root,'care.sqlite'));legacy.exec(`
 CREATE TABLE threads(id TEXT PRIMARY KEY,mode TEXT NOT NULL,title TEXT NOT NULL,created TEXT NOT NULL);
 INSERT INTO threads VALUES ('legacy-thread','companion','Legacy private data','2026-12-01T00:00:00Z');
 CREATE TABLE families(id TEXT PRIMARY KEY,name TEXT NOT NULL,invite_code TEXT NOT NULL UNIQUE,created TEXT NOT NULL);
 CREATE TABLE members(id TEXT PRIMARY KEY,family_id TEXT NOT NULL,account_id TEXT UNIQUE,name TEXT NOT NULL,name_key TEXT NOT NULL,role TEXT NOT NULL,status TEXT NOT NULL,created TEXT NOT NULL);
 CREATE UNIQUE INDEX member_names ON members(family_id,name_key) WHERE status!='removed';
 CREATE TABLE family_sessions(token TEXT PRIMARY KEY,member_id TEXT NOT NULL,expires INTEGER NOT NULL);
 INSERT INTO families VALUES ('old-family','Gia đình cũ','ABCDEFGHJK','2026-12-01T00:00:00Z');
 INSERT INTO members VALUES ('old-pending','old-family',NULL,'Bà Lan','bà lan','member','pending','2026-12-01T00:00:00Z');
`);legacy.prepare('INSERT INTO family_sessions VALUES (?,?,?)').run(createHash('sha256').update('b'.repeat(64)).digest('hex'),'old-pending',Date.now()+86400000);legacy.close();
async function stop(){await stopPython(child);child=null;}
async function start(){
 child=spawn(pythonCommand(),['server.py'],{cwd:resolve('.'),env:{...process.env,APP_ENV:'production',NODE_ENV:'production',PORT:String(port),DATA_DIR:root,AUTH_REQUIRED:'false',APP_PASSWORD:''},stdio:['ignore','pipe','pipe'],windowsHide:true});let output='';
 child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{output+=chunk;});
 for(let n=0;n<80;n++){if(child.exitCode!==null)throw Error(output);if(output.includes('An Nhien running'))return;await new Promise(r=>setTimeout(r,100));}throw Error('Server timeout: '+output);
}
let client=await request.newContext({baseURL:base});
try{
 await start();assert.equal((await client.get('/health')).status(),200);assert.equal((await client.get('/api/state')).status(),401);
 const migrated=await request.newContext({baseURL:base,extraHTTPHeaders:{Cookie:'an_nhien_session='+'b'.repeat(64)}});const old=await migrated.get('/api/auth').then(r=>r.json());assert.equal(old.member.id,'old-pending');assert.equal(old.member.status,'active');assert.equal(old.member.relationship,'');assert.equal((await migrated.get('/api/state')).status(),200);await migrated.dispose();console.log('PASS: existing pending profile/session migrates to active without approval; household role column is added.');
 const credentials={name:'Người kiểm thử',email:'production@example.test',password:'Test-Only-Password-123'};
 const registration=await client.post('/api/register',{data:credentials}).then(r=>r.json());assert.equal(registration.family,null);assert.equal(registration.member,null);
 const cookies=await client.storageState();const cookie=cookies.cookies.find(c=>c.name==='an_nhien_session');assert.equal(cookie.httpOnly,true);assert.equal(cookie.secure,true);assert.equal(cookie.sameSite,'Strict');
 await client.dispose();client=await request.newContext({baseURL:base,extraHTTPHeaders:{Cookie:`${cookie.name}=${cookie.value}`}});
 await stop();await start();const unsigned=await client.get('/api/auth').then(r=>r.json());assert.equal(unsigned.authenticated,true);assert.equal(unsigned.family,null);assert.equal(unsigned.member,null);console.log('PASS: account/session persist before a family exists; registration never creates a room.');
 const a=await client.post('/api/family',{data:{name:'Gia đình production',relationship:'Con'}}).then(r=>r.json());a.credentials=credentials;assert.equal(a.member.role,'owner');
 assert.equal((await client.get('/api/threads/legacy-thread')).status(),404);assert.equal((await client.get('/api/state').then(r=>r.json())).threads.length,0);
 const thread=await client.post('/api/threads',{data:{mode:'companion'}}).then(r=>r.json());
 await client.post('/api/transcripts',{data:{threadId:thread.id,role:'user',text:'Dữ liệu kiểm tra sau restart.'}});
 const file=await client.post('/api/recordings',{data:{threadId:thread.id,mime:'audio/wav',speaker:'user',audio:Buffer.alloc(100).toString('base64')}}).then(r=>r.json());
 await stop();await start();const detail=await client.get('/api/threads/'+thread.id).then(r=>r.json());assert.equal(detail.messages.length,1);assert.equal(detail.files[0].id,file.id);assert.equal((await client.get('/api/files/'+file.id)).status(),200);
 const family=await client.get('/api/family').then(r=>r.json());assert.equal(family.family.inviteCode,a.family.inviteCode);
 console.log('PASS: production starts, requires family session regardless of legacy AUTH_REQUIRED, and preserves accounts, family, session, chat and audio after restart.');
 await client.post('/api/logout',{data:{}});assert.equal((await client.get('/api/state')).status(),401);
 const login=await client.post('/api/login',{data:{email:a.credentials.email,password:a.credentials.password}});assert.equal(login.status(),200);assert.match(login.headers()['set-cookie'],/HttpOnly/);assert.match(login.headers()['set-cookie'],/Secure/);assert.match(login.headers()['set-cookie'],/SameSite=Strict/i);
 console.log('PASS: secure session cookie, owner login and logout.');
 await stop();const saved=new DatabaseSync(join(root,'care.sqlite'));assert.equal(saved.prepare("SELECT COUNT(*) AS n FROM threads WHERE id='legacy-thread'").get().n,1);const account=saved.prepare('SELECT password_hash FROM accounts WHERE email=?').get(a.credentials.email);assert.ok(!account.password_hash.includes(a.credentials.password));assert.match(account.password_hash,/^[a-f0-9]{32}:[a-f0-9]{128}$/);saved.close();console.log('PASS: legacy data preserved but hidden from new families; account password uses salted scrypt.');
}finally{await stop();await client.dispose();if(dirname(root)===artifacts&&root.startsWith(join(artifacts,'production-test-')))rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
