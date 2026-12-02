import { randomBytes } from 'node:crypto';
import { caregiver, visibleSql } from './family.mjs';

const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
const today = () => new Date(Date.now()+7*3600000).toISOString().slice(0,10);
export function installHealth(app, db) {
 db.exec(`CREATE TABLE IF NOT EXISTS health_entries(id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), kind TEXT NOT NULL, date TEXT NOT NULL, name TEXT NOT NULL, value REAL, unit TEXT NOT NULL, low REAL, high REAL, note TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS health_family_date ON health_entries(family_id,date);`);
 app.post('/api/health', (req,res) => {
  const {kind,date,name='',value=null,unit='',low=null,high=null,note='',shared=false}=req.body;
  const number=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1e9;
  if(!['mood','symptom','medicine','lab'].includes(kind)||!day(date)||date>today()||typeof name!=='string'||name.trim().length>100||typeof note!=='string'||note.length>1000||typeof unit!=='string'||unit.length>30||typeof shared!=='boolean'||[value,low,high].some(n=>n!==null&&!number(n)))return res.status(400).json({error:'Thông tin sức khỏe chưa hợp lệ.'});
  if((kind==='mood'&&(!Number.isInteger(value)||value<1||value>5))||(kind==='symptom'&&(!name.trim()||!Number.isInteger(value)||value<1||value>3))||(kind==='medicine'&&!name.trim())||(kind==='lab'&&(!name.trim()||value===null||!unit.trim()||(low!==null&&high!==null&&low>high))))return res.status(400).json({error:'Kiểm tra tên, mức đánh giá, giá trị và đơn vị.'});
  const entry={id:randomBytes(16).toString('hex'),family_id:req.member.family_id,member_id:req.member.id,kind,date,name:kind==='mood'?'Tâm trạng':name.trim(),value,unit:unit.trim(),low,high,note:note.trim(),shared:shared?1:0,created:new Date().toISOString()};
  db.prepare('INSERT INTO health_entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...Object.values(entry));res.status(201).json(entry);
 });
 app.delete('/api/health/:id',(req,res)=>{
  const result=db.prepare('DELETE FROM health_entries WHERE id=? AND family_id=? AND member_id=?').run(req.params.id,req.member.family_id,req.member.id);
  res.status(result.changes?200:404).json(result.changes?{ok:true}:{error:'Không tìm thấy bản ghi của bạn.'});
 });
 app.get('/api/health/dashboard',(req,res)=>{
  if(!caregiver(req.member))return res.status(403).json({error:'Chỉ chủ gia đình và admin được xem tổng quan.'});
  const end=req.query.end||today();if(!day(end))return res.status(400).json({error:'Ngày kết thúc chưa hợp lệ.'});
  const start=req.query.start||new Date(Date.parse(end+'T00:00:00Z')-29*86400000).toISOString().slice(0,10);
  if(!day(start)||!day(end)||start>end||(Date.parse(end)-Date.parse(start))/86400000>365)return res.status(400).json({error:'Chọn khoảng ngày hợp lệ, tối đa 366 ngày.'});
  const members=db.prepare("SELECT id,name,relationship,role FROM members WHERE family_id=? AND status='active' ORDER BY created,rowid").all(req.member.family_id);
  const memberId=req.query.member||'all';if(memberId!=='all'&&!members.some(m=>m.id===memberId))return res.status(404).json({error:'Không tìm thấy thành viên.'});
  const selected=memberId==='all'?members:members.filter(m=>m.id===memberId);
  const access=visibleSql(req.member);
  const meals=db.prepare(`SELECT meals.*,t.member_id,m.name AS member_name FROM meals JOIN threads t ON t.id=meals.thread_id JOIN members m ON m.id=t.member_id WHERE ${access.sql} AND m.status='active' AND meals.date BETWEEN ? AND ? ORDER BY meals.date,meals.created`).all(...access.args,start,end).filter(r=>selected.some(m=>m.id===r.member_id));
  const entries=db.prepare(`SELECT h.*,m.name AS member_name FROM health_entries h JOIN members m ON m.id=h.member_id WHERE h.family_id=? AND (h.member_id=? OR h.shared=1) AND m.status='active' AND h.date BETWEEN ? AND ? ORDER BY h.date,h.created`).all(req.member.family_id,req.member.id,start,end).filter(r=>selected.some(m=>m.id===r.member_id));
  const threads=db.prepare(`SELECT t.id,t.mode,t.title,t.member_id,m.name AS member_name,t.created FROM threads t JOIN members m ON m.id=t.member_id WHERE ${access.sql} AND m.status='active' AND substr(t.created,1,10) BETWEEN ? AND ? ORDER BY t.created DESC`).all(...access.args,start,end).filter(r=>selected.some(m=>m.id===r.member_id));
  res.json({start,end,members,selected,entries,meals,threads});
 });
 app.get('/api/health/mine',(req,res)=>res.json(db.prepare('SELECT * FROM health_entries WHERE family_id=? AND member_id=? ORDER BY date DESC,created DESC LIMIT 100').all(req.member.family_id,req.member.id)));
}
