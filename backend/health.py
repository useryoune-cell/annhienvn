import math
import asyncio
import base64
import binascii
import json
import os
import re
import time
from datetime import date, timedelta
from fastapi import Request
from fastapi.responses import StreamingResponse
from .care import ProviderError
from .core import caregiver, fail, json_response, now, today, uid, visible
from .persona import ADDRESS_SELF, address_for
from .audio_assessment import analyze_pcm, LABELS


def valid_day(value):
    if not isinstance(value, str) or len(value) != 10:
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def install(app, db, care, limiter):
    jobs = {}
    running = set()
    background_tasks = set()

    async def run_audio_assessment(job_id, raw, family_id, member_id):
        try:
            key = os.getenv('SKYTRUONG_AUDIO_ANALYSIS_API_KEY') or os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY')
            async with care.provider_lock(key):
                result = await analyze_pcm(raw)
            flags = [label for label in LABELS if result[label] == 'possible']
            if flags:
                db.run('INSERT INTO audio_observations VALUES (?,?,?,?,?,?,?,?)',
                       (uid(), family_id, member_id, today(), json.dumps(flags),
                        'Nhãn âm học do AI nhận xét; chưa được người nghe xác nhận.', result['quality'], now()))
            jobs[job_id].update(status='done', result=result, sharedWithAdmin=bool(flags))
        except Exception:
            jobs[job_id].update(status='error', error='SkyTruong chưa phân tích được đoạn âm thanh.')
        finally:
            raw = b''
            running.discard(job_id)

    @app.post('/api/health/audio-assessment')
    async def audio_assessment(request: Request):
        limiter.check(request, 'audio_assessment', 4, 60)
        data, member = request.state.payload, request.state.member
        thread = care.thread(member, data.get('threadId'), True)
        encoded = data.get('audio')
        if thread['mode'] != 'companion' or data.get('consent') is not True or not isinstance(encoded, str) or len(encoded) > 4_000_000:
            fail(400, 'Đoạn âm thanh hoặc sự đồng ý chưa hợp lệ.')
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error):
            fail(400, 'Đoạn âm thanh không hợp lệ.')
        if not 24_000 <= len(raw) <= 2_880_000 or len(raw) % 2:
            fail(400, 'Cần từ 0,5 đến 60 giây PCM16 24 kHz.')
        for old_id, item in list(jobs.items()):
            if item['created'] < time.monotonic() - 600 and old_id not in running:
                del jobs[old_id]
        if len(running) >= 20:
            fail(429, 'Hệ thống đang phân tích nhiều lượt Voice. Vui lòng thử lại.')
        job_id = uid()
        jobs[job_id] = {'family_id': member['family_id'], 'member_id': member['id'],
                        'created': time.monotonic(), 'status': 'queued'}
        running.add(job_id)
        task = asyncio.create_task(run_audio_assessment(job_id, raw, member['family_id'], member['id']))
        background_tasks.add(task)
        task.add_done_callback(background_tasks.discard)
        return json_response({'jobId': job_id, 'status': 'queued', 'audioStored': False}, 202)

    @app.get('/api/health/audio-assessment/{job_id}')
    async def audio_assessment_status(job_id: str, request: Request):
        member = request.state.member
        job = jobs.get(job_id)
        if not job or job['family_id'] != member['family_id'] or job['member_id'] != member['id']:
            fail(404, 'Không tìm thấy lượt phân tích.')
        return {key: job[key] for key in ('status', 'result', 'sharedWithAdmin', 'error') if key in job}

    @app.get('/api/health/audio-observations/events')
    async def audio_observation_events(request: Request):
        member = request.state.member
        if not caregiver(member):
            fail(403, 'Chỉ chủ gia đình và admin được nhận cập nhật.')
        family_id, member_id = member['family_id'], member['id']

        async def events():
            latest = db.one('SELECT created,id FROM audio_observations WHERE family_id=? ORDER BY created DESC,id DESC LIMIT 1', (family_id,))
            cursor = (latest['created'], latest['id']) if latest else ('', '')
            yield ': connected\n\n'
            while not await request.is_disconnected():
                current = db.one("SELECT role,status,family_id FROM members WHERE id=?", (member_id,))
                if not current or current['status'] != 'active' or current['family_id'] != family_id or current['role'] not in ('owner', 'admin'):
                    return
                rows = db.all('SELECT created,id FROM audio_observations WHERE family_id=? AND (created>? OR (created=? AND id>?)) ORDER BY created,id LIMIT 20',
                              (family_id, cursor[0], cursor[0], cursor[1]))
                for row in rows:
                    cursor = (row['created'], row['id'])
                    yield 'event: observation\ndata: ' + json.dumps({'id': row['id']}) + '\n\n'
                await asyncio.sleep(2)
                if not rows:
                    yield ': keepalive\n\n'

        return StreamingResponse(events(), media_type='text/event-stream', headers={'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'})

    @app.post('/api/health/camera-pulse/explain')
    async def explain_camera_pulse(request: Request):
        limiter.check(request, 'camera_pulse_ai', 5, 60)
        data = request.state.payload
        bpm, quality, seconds = data.get('bpm'), data.get('quality'), data.get('seconds')
        if type(bpm) is not int or not 40 <= bpm <= 190 or type(quality) not in (int, float) or not math.isfinite(quality) or not 0 <= quality <= 1 or type(seconds) not in (int, float) or not 15 <= seconds <= 30:
            fail(400, 'Kết quả đo mạch chưa hợp lệ.')
        address = address_for(request.state.member)
        instructions = (f'Gọi người dùng là "{address}", xưng "{ADDRESS_SELF[address]}".\n'
                        'Giải thích bằng tiếng Việt trong tối đa 3 câu: đây là nhịp mạch ước tính từ camera điện thoại, chỉ để tham khảo. '
                        'Không suy ra hoặc nêu giá trị SpO2, không chẩn đoán hay kết luận bình thường/bất thường chỉ từ chỉ số này. '
                        'Nếu cần SpO2, hướng dẫn dùng máy đo kẹp ngón tay đã được kiểm chứng. '
                        'Nếu người dùng có khó thở nặng, đau ngực hoặc tím tái, khuyên tìm cấp cứu ngay.')
        body = {'model': os.getenv('SKYTRUONG_CHAT_MODEL', 'gpt-6.2-sol'), 'store': False, 'instructions': instructions,
                'input': [{'role': 'user', 'content': [{'type': 'input_text', 'text': f'Tín hiệu camera trong {seconds:.0f} giây: nhịp mạch ước tính {bpm} lần/phút, độ rõ tín hiệu {quality:.2f}. Hãy giải thích giới hạn của kết quả này.'}]}],
                'max_output_tokens': 250}
        try:
            result = await care.upstream(body, key=os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY'))
        except ProviderError as error:
            fail(502, str(error))
        parts = [part.get('text', '') for item in result.get('output', []) if item.get('type') == 'message' and item.get('role') == 'assistant' for part in item.get('content', []) if part.get('type') == 'output_text']
        answer = '\n'.join(parts).strip()
        if not answer:
            fail(502, 'AI chưa giải thích được kết quả. Vui lòng thử lại.')
        if re.search(r'\b\d{1,3}\s*%', answer):
            answer = 'Đây chỉ là nhịp mạch tham khảo từ camera. Chức năng này không đo được SpO₂; nếu cần biết oxy máu, hãy dùng máy đo kẹp ngón tay đã được kiểm chứng.'
        return {'message': answer[:1500]}

    @app.post('/api/health')
    async def create(request: Request):
        data, member = request.state.payload, request.state.member
        kind, day = data.get('kind'), data.get('date')
        name, unit, note = data.get('name', ''), data.get('unit', ''), data.get('note', '')
        value, low, high, shared = data.get('value'), data.get('low'), data.get('high'), data.get('shared', False)
        number = lambda x: type(x) in (int, float) and math.isfinite(x) and abs(x) <= 1e9
        if kind not in ('mood', 'symptom', 'medicine', 'lab') or not valid_day(day) or day > today() or not isinstance(name, str) or len(name.strip()) > 100 or not isinstance(note, str) or len(note) > 1000 or not isinstance(unit, str) or len(unit) > 30 or type(shared) is not bool or any(n is not None and not number(n) for n in (value, low, high)):
            fail(400, 'Thông tin sức khỏe chưa hợp lệ.')
        if (kind == 'mood' and (not number(value) or value not in (1, 2, 3, 4, 5))) or (kind == 'symptom' and (not name.strip() or not number(value) or value not in (1, 2, 3))) or (kind == 'medicine' and not name.strip()) or (kind == 'lab' and (not name.strip() or value is None or not unit.strip() or (low is not None and high is not None and low > high))):
            fail(400, 'Kiểm tra tên, mức đánh giá, giá trị và đơn vị.')
        entry = dict(id=uid(), family_id=member['family_id'], member_id=member['id'], kind=kind, date=day, name='Tâm trạng' if kind == 'mood' else name.strip(), value=value, unit=unit.strip(), low=low, high=high, note=note.strip(), shared=int(shared), created=now())
        db.run('INSERT INTO health_entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', tuple(entry.values()))
        return json_response(entry, 201)

    @app.delete('/api/health/{entry_id}')
    async def delete(entry_id: str, request: Request):
        member = request.state.member
        if not db.run('DELETE FROM health_entries WHERE id=? AND family_id=? AND member_id=?', (entry_id, member['family_id'], member['id'])).rowcount:
            fail(404, 'Không tìm thấy bản ghi của bạn.')
        return {'ok': True}

    @app.get('/api/health/mine')
    async def mine(request: Request):
        member = request.state.member
        return db.all('SELECT * FROM health_entries WHERE family_id=? AND member_id=? ORDER BY date DESC,created DESC LIMIT 100', (member['family_id'], member['id']))

    @app.get('/api/health/dashboard')
    async def dashboard(request: Request):
        member = request.state.member
        if not caregiver(member):
            fail(403, 'Chỉ chủ gia đình và admin được xem tổng quan.')
        end = request.query_params.get('end', today())
        if not valid_day(end):
            fail(400, 'Ngày kết thúc chưa hợp lệ.')
        start = request.query_params.get('start', (date.fromisoformat(end) - timedelta(days=29)).isoformat())
        if not valid_day(start) or start > end or (date.fromisoformat(end) - date.fromisoformat(start)).days > 365:
            fail(400, 'Chọn khoảng ngày hợp lệ, tối đa 366 ngày.')
        members = db.all("SELECT id,name,relationship,role FROM members WHERE family_id=? AND status='active' ORDER BY created,rowid", (member['family_id'],))
        member_id = request.query_params.get('member', 'all')
        if member_id != 'all' and not any(m['id'] == member_id for m in members):
            fail(404, 'Không tìm thấy thành viên.')
        selected = members if member_id == 'all' else [m for m in members if m['id'] == member_id]
        ids = {m['id'] for m in selected}
        access, args = visible(member)
        meals = db.all(f"SELECT meals.*,t.member_id,m.name AS member_name FROM meals JOIN threads t ON t.id=meals.thread_id JOIN members m ON m.id=t.member_id WHERE {access} AND m.status='active' AND meals.date BETWEEN ? AND ? ORDER BY meals.date,meals.created", (*args, start, end))
        entries = db.all("SELECT h.*,m.name AS member_name FROM health_entries h JOIN members m ON m.id=h.member_id WHERE h.family_id=? AND (h.member_id=? OR h.shared=1) AND m.status='active' AND h.date BETWEEN ? AND ? ORDER BY h.date,h.created", (member['family_id'], member['id'], start, end))
        threads = db.all(f"SELECT t.id,t.mode,t.title,t.member_id,m.name AS member_name,t.created FROM threads t JOIN members m ON m.id=t.member_id WHERE {access} AND m.status='active' AND substr(t.created,1,10) BETWEEN ? AND ? ORDER BY t.created DESC", (*args, start, end))
        observations = db.all("SELECT a.*,m.name AS member_name FROM audio_observations a JOIN members m ON m.id=a.member_id WHERE a.family_id=? AND m.status='active' AND a.date BETWEEN ? AND ? ORDER BY a.created DESC LIMIT 100", (member['family_id'], start, end))
        return dict(start=start, end=end, members=members, selected=selected, meals=[r for r in meals if r['member_id'] in ids], entries=[r for r in entries if r['member_id'] in ids], threads=[r for r in threads if r['member_id'] in ids], audioObservations=[r for r in observations if r['member_id'] in ids])
