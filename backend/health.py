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
from .cough_detail import acoustic_detail


def valid_day(value):
    if not isinstance(value, str) or len(value) != 10:
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def pulse_trend(readings):
    resting = [row for row in readings if row['condition'] == 'rest' and row['quality'] >= 0.30]
    if len(resting) < 3:
        return {'kind': 'insufficient', 'message': 'Cần ít nhất 3 lần đo lúc nghỉ có tín hiệu rõ để nhận xét xu hướng.'}
    recent = resting[:3]
    values = [row['bpm'] for row in recent]
    if all(value < 60 for value in values):
        return {'kind': 'repeated_low', 'message': 'Ba lần đo lúc nghỉ gần nhất đều dưới 60 lần/phút. Nên đo lại sau khi nghỉ và trao đổi với nhân viên y tế nếu tình trạng tiếp diễn.'}
    if all(value > 100 for value in values):
        return {'kind': 'repeated_high', 'message': 'Ba lần đo lúc nghỉ gần nhất đều trên 100 lần/phút. Nên đo lại sau khi nghỉ và trao đổi với nhân viên y tế nếu tình trạng tiếp diễn.'}
    if len(resting) >= 6:
        recent_mean = sum(values) / 3
        earlier_mean = sum(row['bpm'] for row in resting[3:6]) / 3
        if abs(recent_mean - earlier_mean) >= 15:
            direction = 'tăng' if recent_mean > earlier_mean else 'giảm'
            return {'kind': 'change', 'message': f'Trung bình 3 lần đo lúc nghỉ gần đây {direction} khoảng {round(abs(recent_mean-earlier_mean))} lần/phút so với 3 lần trước. Hãy tiếp tục theo dõi cùng điều kiện đo.'}
    return {'kind': 'stable', 'message': 'Ba lần đo lúc nghỉ gần đây chưa cho thấy nhịp mạch cao hoặc thấp lặp lại. Tiếp tục đo đều trong cùng điều kiện.'}


SPO2_FEATURES = ('redAcDc', 'greenAcDc', 'blueAcDc', 'redGreenRatio', 'redGreenCorrelation')


def valid_spo2_features(value):
    return (isinstance(value, dict) and set(value) == set(SPO2_FEATURES)
            and all(type(value[key]) in (int, float) and math.isfinite(value[key]) and 0 <= value[key] <= 100
                    for key in SPO2_FEATURES)
            and value['redAcDc'] > 0 and value['greenAcDc'] > 0
            and value['redGreenRatio'] > 0 and .35 <= value['redGreenCorrelation'] <= 1)


def install(app, db, care, limiter):
    jobs = {}
    running = set()
    background_tasks = set()

    @app.post('/api/health/spo2-research/samples')
    async def save_spo2_research_sample(request: Request):
        limiter.check(request, 'spo2_research', 10, 3600)
        data, member = request.state.payload, request.state.member
        features, reference = data.get('features'), data.get('referenceSpO2')
        device, consent = data.get('device'), data.get('consent')
        if (consent is not True or not valid_spo2_features(features) or type(reference) is not int
                or not 70 <= reference <= 100 or not isinstance(device, str)
                or not 3 <= len(device.strip()) <= 80):
            fail(400, 'Mẫu RGB, thiết bị hoặc số SpO₂ đối chiếu chưa hợp lệ.')
        row = dict(id=uid(), family_id=member['family_id'], member_id=member['id'],
                   device=device.strip(), reference_spo2=reference, features=json.dumps(features), created=now())
        db.run('INSERT INTO spo2_research_samples VALUES (?,?,?,?,?,?,?)', tuple(row.values()))
        return json_response({'id': row['id'], 'created': row['created'], 'researchOnly': True}, 201)

    @app.get('/api/health/spo2-research/samples/mine')
    async def my_spo2_research_samples(request: Request):
        member = request.state.member
        rows = db.all('SELECT id,device,reference_spo2,features,created FROM spo2_research_samples WHERE family_id=? AND member_id=? ORDER BY created DESC,id DESC LIMIT 100',
                      (member['family_id'], member['id']))
        for row in rows:
            row['features'] = json.loads(row['features'])
        return rows

    @app.delete('/api/health/spo2-research/samples/{sample_id}')
    async def delete_spo2_research_sample(sample_id: str, request: Request):
        member = request.state.member
        if not db.run('DELETE FROM spo2_research_samples WHERE id=? AND family_id=? AND member_id=?',
                      (sample_id, member['family_id'], member['id'])).rowcount:
            fail(404, 'Không tìm thấy mẫu nghiên cứu của bạn.')
        return {'ok': True}

    @app.post('/api/health/pulse-readings')
    async def save_pulse_reading(request: Request):
        limiter.check(request, 'pulse_readings', 30, 3600)
        data, member = request.state.payload, request.state.member
        bpm, quality, seconds = data.get('bpm'), data.get('quality'), data.get('seconds')
        condition, shared = data.get('condition'), data.get('shared', False)
        spo2_percent, spo2_mae = data.get('spo2Percent'), data.get('spo2Mae')
        rgb_features = data.get('rgbFeatures')
        if (type(bpm) is not int or not 40 <= bpm <= 190 or type(quality) not in (int, float)
                or not math.isfinite(quality) or not 0 <= quality <= 1 or type(seconds) not in (int, float)
                or not 15 <= seconds <= 36 or condition not in ('rest', 'activity') or type(shared) is not bool
                or (spo2_percent is not None and (type(spo2_percent) is not int or not 70 <= spo2_percent <= 100))
                or (spo2_percent is None) != (spo2_mae is None)
                or (spo2_mae is not None and (type(spo2_mae) not in (int, float) or not math.isfinite(spo2_mae) or not 0 < spo2_mae <= 20))
                or (rgb_features is not None and not valid_spo2_features(rgb_features))):
            fail(400, 'Kết quả đo mạch chưa hợp lệ.')
        if quality < .30:
            fail(422, 'Camera chưa bắt được nhịp đủ rõ. Hãy giữ ngón tay nhẹ và yên, rồi đo lại.')
        row = dict(id=uid(), family_id=member['family_id'], member_id=member['id'], bpm=bpm,
                   quality=quality, seconds=round(seconds), condition=condition, shared=int(shared), created=now(),
                   spo2_percent=spo2_percent, spo2_mae=spo2_mae,
                   rgb_features=json.dumps(rgb_features) if rgb_features is not None else None)
        with db.transaction():
            db.run('''INSERT INTO pulse_readings(id,family_id,member_id,bpm,quality,seconds,condition,shared,created,spo2_percent,spo2_mae,rgb_features)
                      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)''', tuple(row.values()))
            if shared and condition == 'rest':
                recent = db.all("SELECT * FROM pulse_readings WHERE family_id=? AND member_id=? AND shared=1 AND condition='rest' AND quality>=0.30 ORDER BY created DESC,id DESC LIMIT 3",
                                (member['family_id'], member['id']))
                trend = pulse_trend(recent)
                if trend['kind'] in ('repeated_low', 'repeated_high'):
                    previous = db.one('SELECT kind,created FROM pulse_alerts WHERE family_id=? AND member_id=? ORDER BY created DESC,id DESC LIMIT 1',
                                      (member['family_id'], member['id']))
                    cutoff = (date.fromisoformat(today()) - timedelta(days=1)).isoformat()
                    if not previous or previous['kind'] != trend['kind'] or previous['created'][:10] < cutoff:
                        db.run('INSERT INTO pulse_alerts VALUES (?,?,?,?,?,?)',
                               (uid(), member['family_id'], member['id'], trend['kind'], trend['message'], now()))
        return json_response(row, 201)

    @app.get('/api/health/pulse-readings/mine')
    async def my_pulse_readings(request: Request):
        member = request.state.member
        rows = db.all('SELECT * FROM pulse_readings WHERE family_id=? AND member_id=? AND quality>=0.30 ORDER BY created DESC,id DESC LIMIT 100',
                      (member['family_id'], member['id']))
        return {'readings': rows, 'trend': pulse_trend(rows)}

    @app.get('/api/health/pulse-readings/shared/{reading_id}')
    async def shared_pulse_reading(reading_id: str, request: Request):
        member = request.state.member
        if not caregiver(member):
            fail(403, 'Chỉ người quản lý gia đình được xem lần đo đã chia sẻ.')
        row = db.one('''SELECT p.*,m.name AS member_name FROM pulse_readings p
                        JOIN members m ON m.id=p.member_id WHERE p.id=? AND p.family_id=?
                        AND p.quality>=0.30 AND (p.shared=1 OR p.member_id=?) AND m.status='active' ''',
                     (reading_id, member['family_id'], member['id']))
        if not row:
            fail(404, 'Không tìm thấy lần đo được chia sẻ.')
        return row

    @app.delete('/api/health/pulse-readings/{reading_id}')
    async def delete_pulse_reading(reading_id: str, request: Request):
        member = request.state.member
        with db.transaction():
            existing = db.one('SELECT shared FROM pulse_readings WHERE id=? AND family_id=? AND member_id=?',
                              (reading_id, member['family_id'], member['id']))
            if not existing:
                fail(404, 'Không tìm thấy lần đo của bạn.')
            db.run('DELETE FROM pulse_readings WHERE id=? AND family_id=? AND member_id=?',
                   (reading_id, member['family_id'], member['id']))
            if existing['shared']:
                db.run('DELETE FROM pulse_alerts WHERE family_id=? AND member_id=?', (member['family_id'], member['id']))
        return {'ok': True}

    async def run_audio_assessment(job_id, raw, family_id, member_id, share_with_family):
        try:
            sample_seconds = max(1, round(len(raw) / 48000))
            key = os.getenv('SKYTRUONG_AUDIO_ANALYSIS_API_KEY') or os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY')
            async with care.provider_lock(key):
                result = await analyze_pcm(raw)
            detail = acoustic_detail(raw, result)
            flags = [label for label in LABELS if result[label] == 'possible']
            recorded = result['quality'] == 'clear'
            if recorded and share_with_family:
                db.run('INSERT INTO audio_observations (id,family_id,member_id,date,flags,evidence,quality,created,cough_count,sample_seconds,detail) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                       (uid(), family_id, member_id, today(), json.dumps(flags),
                        'Phân tích âm thanh từ đoạn Voice gần nhất.', result['quality'], now(),
                        result.get('cough_count'), sample_seconds, json.dumps(detail)))
            result['detail'] = detail
            jobs[job_id].update(status='done', result=result, sharedWithAdmin=recorded and share_with_family)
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
        share_with_family = data.get('shareWithFamily', False)
        if (thread['mode'] != 'companion' or data.get('consent') is not True or type(share_with_family) is not bool
                or not isinstance(encoded, str) or len(encoded) > 4_000_000):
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
        task = asyncio.create_task(run_audio_assessment(job_id, raw, member['family_id'], member['id'], share_with_family))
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
            latest = db.one("SELECT created,id FROM (SELECT created,id FROM audio_observations WHERE family_id=? UNION ALL SELECT created,id FROM pulse_alerts WHERE family_id=? UNION ALL SELECT created,id FROM pulse_readings WHERE family_id=? AND shared=1) ORDER BY created DESC,id DESC LIMIT 1", (family_id, family_id, family_id))
            cursor = (latest['created'], latest['id']) if latest else ('', '')
            yield ': connected\n\n'
            while not await request.is_disconnected():
                current = db.one("SELECT role,status,family_id FROM members WHERE id=?", (member_id,))
                if not current or current['status'] != 'active' or current['family_id'] != family_id or current['role'] not in ('owner', 'admin'):
                    return
                rows = db.all("SELECT created,id,kind FROM (SELECT created,id,'observation' AS kind FROM audio_observations WHERE family_id=? UNION ALL SELECT created,id,'pulse-alert' AS kind FROM pulse_alerts WHERE family_id=? UNION ALL SELECT created,id,'pulse-reading' AS kind FROM pulse_readings WHERE family_id=? AND shared=1) WHERE created>? OR (created=? AND id>?) ORDER BY created,id LIMIT 20",
                              (family_id, family_id, family_id, cursor[0], cursor[0], cursor[1]))
                for row in rows:
                    cursor = (row['created'], row['id'])
                    yield 'event: ' + row['kind'] + '\ndata: ' + json.dumps({'id': row['id']}) + '\n\n'
                await asyncio.sleep(2)
                if not rows:
                    yield ': keepalive\n\n'

        return StreamingResponse(events(), media_type='text/event-stream', headers={'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'})

    @app.post('/api/health/camera-pulse/explain')
    async def explain_camera_pulse(request: Request):
        limiter.check(request, 'camera_pulse_ai', 5, 60)
        data = request.state.payload
        bpm, quality, seconds = data.get('bpm'), data.get('quality'), data.get('seconds')
        if type(bpm) is not int or not 40 <= bpm <= 190 or type(quality) not in (int, float) or not math.isfinite(quality) or not 0 <= quality <= 1 or type(seconds) not in (int, float) or not 15 <= seconds <= 36:
            fail(400, 'Kết quả đo mạch chưa hợp lệ.')
        if quality < .30:
            fail(422, 'Camera chưa bắt được nhịp đủ rõ. Hãy đo lại để nhận kết quả rõ hơn.')
        address = address_for(request.state.member)
        if 60 <= bpm <= 100:
            assessment = f'{bpm} lần/phút nằm trong khoảng nhịp nghỉ thường gặp ở người lớn (60–100) nếu đo sau khi ngồi nghỉ ít nhất 5 phút. Nếu không có triệu chứng, không cần đi khám riêng chỉ vì số đo này.'
            next_step = 'Có thể đo lại khi nghỉ vào một ngày khác để theo dõi xu hướng.'
        else:
            direction = 'thấp hơn' if bpm < 60 else 'cao hơn'
            assessment = f'{bpm} lần/phút {direction} khoảng nhịp nghỉ thường gặp ở người lớn (60–100) nếu đo sau khi ngồi nghỉ ít nhất 5 phút.'
            next_step = 'Nghỉ 5–10 phút rồi đo lại; nếu kết quả vẫn như vậy nhiều lần, hãy trao đổi với nhân viên y tế.'
        instructions = (f'Gọi người dùng là "{address}", xưng "{ADDRESS_SELF[address]}".\n'
                        'Đây là lời giải thích thực dụng về nhịp mạch đo bằng camera. Viết đúng một câu ngắn bổ sung hành động cụ thể cho nhận xét đã cho; không lặp lại số đo, khoảng tham chiếu, điểm chất lượng hay cảnh báo chung. '
                        'Chỉ nói về SpO2 nếu người dùng hỏi. Không chẩn đoán bệnh. Nếu người dùng đang đau ngực, khó thở nặng, ngất hoặc choáng nhiều, hướng dẫn tìm cấp cứu ngay.')
        body = {'model': os.getenv('SKYTRUONG_CHAT_MODEL', 'gpt-6.2-sol'), 'store': False, 'instructions': instructions,
                'input': [{'role': 'user', 'content': [{'type': 'input_text', 'text': f'Nhận xét bắt buộc: {assessment} Bước tiếp theo: {next_step} Hãy viết một câu hướng dẫn phù hợp để bổ sung, không lặp lại nhận xét.'}]}],
                'max_output_tokens': 100}
        try:
            result = await care.upstream(body, key=os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY'))
        except ProviderError as error:
            fail(502, str(error))
        parts = [part.get('text', '') for item in result.get('output', []) if item.get('type') == 'message' and item.get('role') == 'assistant' for part in item.get('content', []) if part.get('type') == 'output_text']
        answer = '\n'.join(parts).strip()
        if not answer:
            answer = next_step
        if re.search(r'\b\d{1,3}\s*%', answer):
            answer = next_step
        return {'message': (assessment + ' ' + answer)[:1500]}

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
        members = db.all("SELECT id,name,relationship,address,role FROM members WHERE family_id=? AND status='active' ORDER BY created,rowid", (member['family_id'],))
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
        cough_diary = db.all("SELECT a.member_id,a.date,COUNT(*) AS sessions,SUM(a.cough_count) AS cough_count,SUM(CASE WHEN a.cough_count IS NOT NULL THEN a.sample_seconds ELSE 0 END) AS observed_seconds FROM audio_observations a JOIN members m ON m.id=a.member_id WHERE a.family_id=? AND m.status='active' AND a.date BETWEEN ? AND ? AND a.cough_count IS NOT NULL GROUP BY a.member_id,a.date ORDER BY a.date,a.member_id", (member['family_id'], start, end))
        cough_sessions = db.all("SELECT a.member_id,a.date,a.created,a.cough_count,a.sample_seconds FROM audio_observations a JOIN members m ON m.id=a.member_id WHERE a.family_id=? AND m.status='active' AND a.date BETWEEN ? AND ? AND a.cough_count IS NOT NULL ORDER BY a.created DESC LIMIT 500", (member['family_id'], start, end))
        pulse_rows = db.all("SELECT p.*,m.name AS member_name FROM pulse_readings p JOIN members m ON m.id=p.member_id WHERE p.family_id=? AND (p.member_id=? OR p.shared=1) AND p.quality>=0.30 AND m.status='active' AND substr(p.created,1,10) BETWEEN ? AND ? ORDER BY p.created DESC,p.id DESC LIMIT 500",
                            (member['family_id'], member['id'], start, end))
        pulse_rows = [r for r in pulse_rows if r['member_id'] in ids]
        pulse_trends = [dict(member_id=m['id'], name=m['name'], **pulse_trend([r for r in pulse_rows if r['member_id'] == m['id']])) for m in selected]
        pulse_alerts = db.all("SELECT a.*,m.name AS member_name FROM pulse_alerts a JOIN members m ON m.id=a.member_id WHERE a.family_id=? AND m.status='active' AND substr(a.created,1,10) BETWEEN ? AND ? ORDER BY a.created DESC LIMIT 100", (member['family_id'], start, end))
        return dict(start=start, end=end, members=members, selected=selected, meals=[r for r in meals if r['member_id'] in ids], entries=[r for r in entries if r['member_id'] in ids], threads=[r for r in threads if r['member_id'] in ids], audioObservations=[r for r in observations if r['member_id'] in ids], coughDiary=[r for r in cough_diary if r['member_id'] in ids], coughSessions=[r for r in cough_sessions if r['member_id'] in ids], pulseReadings=pulse_rows, pulseTrends=pulse_trends, pulseAlerts=[r for r in pulse_alerts if r['member_id'] in ids])
