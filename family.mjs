import { randomBytes, randomInt, createHash, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { rateLimit } from 'express-rate-limit';

const scrypt=promisify(derive);
const id=()=>randomBytes(16).toString('hex');
const now=()=>new Date().toISOString();
const digest=value=>createHash('sha256').update(value).digest('hex');
const text=(value,min=1,max=80)=>typeof value==='string'&&value.trim().length>=min&&value.trim().length<=max;
export const caregiver=member=>['owner','admin'].includes(member?.role);
export function visibleSql(member,alias='t'){
 return {sql:`${alias}.family_id=? AND (${alias}.member_id=? OR (?=1 AND ${alias}.shared=1))`,args:[member.family_id,member.id,caregiver(member)?1:0]};
}
export function installFamily(app,db,production){
 db.exec(`CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,name TEXT NOT NULL,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS families(id TEXT PRIMARY KEY,name TEXT NOT NULL,invite_code TEXT NOT NULL UNIQUE,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,family_id TEXT NOT NULL REFERENCES families(id),account_id TEXT UNIQUE REFERENCES accounts(id),name TEXT NOT NULL,name_key TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),status TEXT NOT NULL CHECK(status IN ('pending','active','removed')),created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS family_sessions(token TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS account_sessions(token TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS family_session_member ON family_sessions(member_id);
 DROP INDEX IF EXISTS member_names;
 UPDATE members SET status='active' WHERE status='pending';`);
 const memberColumns=db.prepare('PRAGMA table_info(members)').all().map(c=>c.name);
 if(!memberColumns.includes('relationship'))db.exec("ALTER TABLE members ADD COLUMN relationship TEXT NOT NULL DEFAULT ''");
 const columns=db.prepare('PRAGMA table_info(threads)').all().map(c=>c.name);
 for(const [name,type] of [['family_id','TEXT'],['member_id','TEXT'],['shared','INTEGER NOT NULL DEFAULT 0']])if(!columns.includes(name))db.exec(`ALTER TABLE threads ADD COLUMN ${name} ${type}`);
 db.exec('CREATE INDEX IF NOT EXISTS threads_family_member ON threads(family_id,member_id)');
 const cookieName='an_nhien_session';
 const cookieToken=req=>req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 function auth(req){
  const token=cookieToken(req);if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
  const account=db.prepare('SELECT a.* FROM account_sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token=? AND s.expires>?').get(digest(token),Date.now());
  if(account){const member=db.prepare("SELECT * FROM members WHERE account_id=? AND status='active'").get(account.id)||null;return {account,member};}
  const member=db.prepare("SELECT m.* FROM family_sessions s JOIN members m ON m.id=s.member_id WHERE s.token=? AND s.expires>? AND m.status='active'").get(digest(token),Date.now());
  return member?{member,account:member.account_id?db.prepare('SELECT * FROM accounts WHERE id=?').get(member.account_id):null}:null;
 }
 function session(res,kind,principalId){
  const token=randomBytes(32).toString('hex'),duration=180*86400000;
  for(const table of ['family_sessions','account_sessions'])db.prepare(`DELETE FROM ${table} WHERE expires<=?`).run(Date.now());
  db.prepare(`INSERT INTO ${kind==='account'?'account_sessions':'family_sessions'} VALUES (?,?,?)`).run(digest(token),principalId,Date.now()+duration);
  res.cookie(cookieName,token,{httpOnly:true,secure:production,sameSite:'strict',path:'/',maxAge:duration});
 }
 function info(principal){
  const {account,member}=principal;
  const user={id:account?.id||member.id,name:account?.name||member.name,anonymous:!account};
  if(!member)return {authenticated:true,loginRequired:true,user,member:null,family:null};
  const family=db.prepare('SELECT id,name,created FROM families WHERE id=?').get(member.family_id);
  if(member.role==='owner')family.inviteCode=db.prepare('SELECT invite_code FROM families WHERE id=?').get(member.family_id).invite_code;
  return {authenticated:true,loginRequired:true,user,member:{id:member.id,name:member.name,relationship:member.relationship,role:member.role,status:member.status,hasAccount:Boolean(account),family_id:member.family_id},family};
 }
 function inviteCode(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code;do{code=Array.from({length:10},()=>chars[randomInt(chars.length)]).join('');}while(db.prepare('SELECT id FROM families WHERE invite_code=?').get(code));return code;}
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
 const limiter=rateLimit({windowMs:15*60000,limit:40,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Bạn thử quá nhiều lần. Vui lòng chờ 15 phút.'}});
 function findFamily(code){const normalized=typeof code==='string'?code.toUpperCase().replace(/[\s-]/g,''):'';return /^[A-Z2-9]{10}$/.test(normalized)?db.prepare('SELECT * FROM families WHERE invite_code=?').get(normalized):null;}
 const cleanRelationship=value=>typeof value==='string'?value.trim():'';
 app.get('/api/auth',(req,res)=>{const principal=auth(req);res.json(principal?info(principal):{authenticated:false,loginRequired:true});});
 app.post('/api/register',limiter,async(req,res)=>{
  const {name,email,password}=req.body;const normalized=typeof email==='string'?email.trim().toLowerCase():'';
  if(!text(name,2,60)||!text(normalized,5,254)||!/^\S+@[^\s@]+\.[^\s@]+$/.test(normalized)||typeof password!=='string'||password.length<8||password.length>128)return res.status(400).json({error:'Nhập tên, email hợp lệ và mật khẩu từ 8–128 ký tự.'});
  if(db.prepare('SELECT id FROM accounts WHERE email=?').get(normalized))return res.status(409).json({error:'Email đã được đăng ký. Hãy chọn Đăng nhập.'});
  const salt=randomBytes(16).toString('hex'),derived=await scrypt(password,salt,64),accountId=id();
  try{db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?)').run(accountId,normalized,`${salt}:${derived.toString('hex')}`,name.trim(),now());}
  catch(error){if(db.prepare('SELECT id FROM accounts WHERE email=?').get(normalized))return res.status(409).json({error:'Email đã được đăng ký. Hãy chọn Đăng nhập.'});throw error;}
  session(res,'account',accountId);res.status(201).json(info({account:db.prepare('SELECT * FROM accounts WHERE id=?').get(accountId),member:null}));
 });
 app.post('/api/login',limiter,async(req,res)=>{
  const {email,password}=req.body;if(typeof email!=='string'||email.length>254||typeof password!=='string'||password.length>128)return res.status(400).json({error:'Nhập email và mật khẩu.'});
  const account=db.prepare('SELECT * FROM accounts WHERE email=?').get(email.trim().toLowerCase());const [salt,stored]=account?account.password_hash.split(':'):['invalid-login-salt','00'.repeat(64)];const derived=await scrypt(password,salt,64);
  if(!account||!timingSafeEqual(derived,Buffer.from(stored,'hex')))return res.status(401).json({error:'Email hoặc mật khẩu chưa đúng.'});
  session(res,'account',account.id);res.json(info({account,member:db.prepare("SELECT * FROM members WHERE account_id=? AND status='active'").get(account.id)||null}));
 });
 app.post('/api/join/preview',limiter,(req,res)=>{
  const family=findFamily(req.body.code);if(!family)return res.status(404).json({error:'Mã gia đình không đúng hoặc đã được thay đổi.'});
  res.json({name:family.name});
 });
 app.post('/api/join',limiter,(req,res)=>{
  const {code}=req.body,relationship=cleanRelationship(req.body.relationship),name=typeof req.body.name==='string'&&req.body.name.trim()?req.body.name.trim():relationship,family=findFamily(code);
  if(!family)return res.status(404).json({error:'Mã gia đình không đúng hoặc đã được thay đổi.'});
  if(!text(name,2,60)||relationship.length>50)return res.status(400).json({error:'Nhập tên hoặc vai trò ít nhất 2 ký tự; tên tối đa 60 và vai trò tối đa 50 ký tự.'});
  const existing=auth(req);if(existing?.member)return res.status(409).json({error:'Bạn đang ở trong một gia đình. Đăng xuất trước khi dùng hồ sơ khác.'});
  const memberId=id(),accountId=existing?.account?.id||null;
  // A removed registered profile is detached; its old records retain their original owner.
  transaction(()=>{
   if(accountId)db.prepare("UPDATE members SET account_id=NULL WHERE account_id=? AND status='removed'").run(accountId);
   db.prepare('INSERT INTO members(id,family_id,account_id,name,name_key,role,status,created,relationship) VALUES (?,?,?,?,?,?,?,?,?)').run(memberId,family.id,accountId,name.trim(),name.trim().normalize('NFKC').toLocaleLowerCase('vi'),'member','active',now(),relationship);
  });
  if(!accountId)session(res,'member',memberId);
  res.status(201).json(info({account:existing?.account||null,member:db.prepare('SELECT * FROM members WHERE id=?').get(memberId)}));
 });
 app.post('/api/logout',(req,res)=>{const token=cookieToken(req);if(token)for(const table of ['family_sessions','account_sessions'])db.prepare(`DELETE FROM ${table} WHERE token=?`).run(digest(token));res.clearCookie(cookieName,{path:'/',secure:production,sameSite:'strict'}).json({ok:true});});
 app.use('/api',(req,res,next)=>{req.principal=auth(req);if(!req.principal)return res.status(401).json({error:'Vui lòng đăng nhập hoặc tham gia bằng mã gia đình.'});req.member=req.principal.member;res.locals.member=req.member;next();});
 app.post('/api/family',(req,res)=>{
  if(!req.principal.account)return res.status(403).json({error:'Đăng ký tài khoản để tạo gia đình của bạn.'});
  if(req.member)return res.status(409).json({error:'Bạn đã tham gia một gia đình.'});
  const {name}=req.body,relationship=cleanRelationship(req.body.relationship);if(!text(name,2,80)||relationship.length>50)return res.status(400).json({error:'Tên gia đình cần từ 2–80 ký tự; vai trò tối đa 50 ký tự.'});
  const familyId=id(),memberId=id(),account=req.principal.account;
  transaction(()=>{
   db.prepare("UPDATE members SET account_id=NULL WHERE account_id=? AND status='removed'").run(account.id);
   db.prepare('INSERT INTO families VALUES (?,?,?,?)').run(familyId,name.trim(),inviteCode(),now());
   db.prepare('INSERT INTO members(id,family_id,account_id,name,name_key,role,status,created,relationship) VALUES (?,?,?,?,?,?,?,?,?)').run(memberId,familyId,account.id,account.name,account.name.normalize('NFKC').toLocaleLowerCase('vi'),'owner','active',now(),relationship);
  });
  res.status(201).json(info({account,member:db.prepare('SELECT * FROM members WHERE id=?').get(memberId)}));
 });
 app.get('/api/family',(req,res)=>{
  const member=req.member;
  const members=!member?[]:caregiver(member)?db.prepare("SELECT id,name,relationship,role,status,created FROM members WHERE family_id=? AND status='active' ORDER BY created,rowid").all(member.family_id):[{id:member.id,name:member.name,relationship:member.relationship,role:member.role,status:member.status,created:member.created}];
  res.json({...info(req.principal),members});
 });
 app.get('/api/state',(req,res,next)=>!req.member?res.json({threads:[],meals:[]}):next());
 app.use('/api',(req,res,next)=>req.member?next():res.status(403).json({error:'Vào Gia đình của mình để tạo gia đình hoặc tham gia bằng mã.',code:'family_required'}));
 function manage(req,res,ownerOnly=false){if(ownerOnly?req.member.role!=='owner':!caregiver(req.member)){res.status(403).json({error:'Bạn không có quyền quản lý thao tác này.'});return false;}return true;}
 app.post('/api/family/code',(req,res)=>{if(!manage(req,res,true))return;const code=inviteCode();db.prepare('UPDATE families SET invite_code=? WHERE id=?').run(code,req.member.family_id);res.json({inviteCode:code});});
 app.patch('/api/family',(req,res)=>{if(!manage(req,res,true))return;if(!text(req.body.name,2,80))return res.status(400).json({error:'Tên gia đình cần từ 2–80 ký tự.'});db.prepare('UPDATE families SET name=? WHERE id=?').run(req.body.name.trim(),req.member.family_id);res.json(info(req.principal));});
 app.patch('/api/family/members/:id',(req,res)=>{
  if(!manage(req,res))return;const target=db.prepare("SELECT * FROM members WHERE id=? AND family_id=? AND status='active'").get(req.params.id,req.member.family_id);
  if(!target)return res.status(404).json({error:'Không tìm thấy thành viên.'});
  if(target.role==='owner'||target.id===req.member.id||(target.role==='admin'&&req.member.role!=='owner'))return res.status(403).json({error:'Không được thay đổi chủ gia đình hoặc quyền của chính mình.'});
  const {action}=req.body;
  if(action==='remove')transaction(()=>{db.prepare("UPDATE members SET status='removed' WHERE id=?").run(target.id);db.prepare('DELETE FROM family_sessions WHERE member_id=?').run(target.id);if(target.account_id)db.prepare('DELETE FROM account_sessions WHERE account_id=?').run(target.account_id);});
  else if(['promote','demote'].includes(action)&&req.member.role==='owner')db.prepare('UPDATE members SET role=? WHERE id=?').run(action==='promote'?'admin':'member',target.id);
  else return res.status(400).json({error:'Thao tác không hợp lệ.'});res.json({ok:true});
 });
 return {authenticate:auth};
}
