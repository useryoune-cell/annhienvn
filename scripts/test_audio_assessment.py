import asyncio
import base64
import json
import os
import socket
import sqlite3
import tempfile
from array import array
from pathlib import Path

import httpx
import uvicorn


async def main():
    with tempfile.TemporaryDirectory() as folder:
        os.environ['DATA_DIR'] = folder
        os.environ['APP_ENV'] = 'test'
        legacy = sqlite3.connect(Path(folder) / 'care.sqlite')
        legacy.execute('CREATE TABLE audio_observations(id TEXT PRIMARY KEY, family_id TEXT NOT NULL, member_id TEXT NOT NULL, date TEXT NOT NULL, flags TEXT NOT NULL, evidence TEXT NOT NULL, quality TEXT NOT NULL, created TEXT NOT NULL)')
        legacy.close()
        from backend.main import app, db, care
        import backend.health as health
        from backend.audio_assessment import parse_assessment
        from backend.cough_detail import acoustic_detail
        from backend.care import source_review, evidence_review

        poor = parse_assessment('{"quality":"poor","cough":"possible","cough_count":3,"hoarse_voice":"possible","labored_breathing":"possible","evidence":"noisy"}')
        assert poor['cough'] == 'uncertain' and poor['cough_count'] is None
        assert parse_assessment('{"quality":"clear","cough":"not_observed","cough_count":0,"hoarse_voice":"not_observed","labored_breathing":"not_observed"}')['cough_count'] == 0
        parsed = parse_assessment(json.dumps({'quality': 'clear', 'cough': 'possible', 'cough_count': 2,
            'hoarse_voice': 'not_observed', 'labored_breathing': 'not_observed',
            'cough_events': [{'start_ms': 100, 'end_ms': 250}, {'start_ms': 500, 'end_ms': 680}],
            'breathing_after_cough': 'audible'}))
        assert len(parsed['cough_events']) == 2 and parsed['breathing_after_cough'] == 'audible'
        assert {'cough_count', 'sample_seconds', 'detail'} <= {row['name'] for row in db.all('PRAGMA table_info(audio_observations)')}
        sounds = array('h', [0] * (24000 * 4))
        for begin, end, amplitude in [(100, 200, 1000), (400, 500, 1000), (3000, 3100, 6000)]:
            sounds[begin * 24:end * 24] = array('h', [amplitude] * ((end - begin) * 24))
        located = acoustic_detail(sounds.tobytes(), {'cough_events': [
            {'start_ms': 100, 'end_ms': 200}, {'start_ms': 400, 'end_ms': 500},
            {'start_ms': 3000, 'end_ms': 3100}], 'breathing_after_cough': 'audible'})
        assert located['located_count'] == 3 and [b['cough_count'] for b in located['bouts']] == [2, 1]
        assert located['bouts'][1]['relative_intensity'] == 'stronger'
        assert source_review('https://www.fda.gov/drugs')['class'] == 'official'
        assert source_review('https://fda.gov.evil.example/')['class'] == 'check'
        assert evidence_review(False, []) == 'unverified'

        analyses = 0
        async def fake_analyze(raw):
            nonlocal analyses
            assert len(raw) == 24000
            analyses += 1
            return {'quality': 'clear', 'cough': 'possible', 'hoarse_voice': 'uncertain',
                    'labored_breathing': 'not_observed', 'cough_count': 3 if analyses == 1 else 1,
                    'cough_events': ([{'start_ms': 100, 'end_ms': 200}, {'start_ms': 240, 'end_ms': 340},
                                      {'start_ms': 370, 'end_ms': 470}] if analyses == 1 else
                                     [{'start_ms': 100, 'end_ms': 200}]),
                    'breathing_after_cough': 'audible', 'evidence': 'Nghe một số tiếng ho.'}

        health.analyze_pcm = fake_analyze
        async def fake_upstream(body, key=None):
            if 'tools' not in body:
                return {'output': [{'type': 'message', 'role': 'assistant',
                                    'content': [{'type': 'output_text', 'text': 'Cháu khuyên bà ghi lại kết quả để theo dõi xu hướng.'}]}]}
            assert body['tools'] == [{'type': 'web_search'}] and body['tool_choice'] == 'required'
            return {'output': [
                {'type': 'web_search_call', 'status': 'completed'},
                {'type': 'message', 'role': 'assistant', 'content': [
                    {'type': 'output_text', 'text': 'Hãy kiểm tra đơn thuốc với dược sĩ.', 'annotations': [
                        {'type': 'url_citation', 'url': 'https://www.fda.gov/drugs', 'title': 'FDA'}]}]}]}
        care.upstream = fake_upstream
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://testserver') as client:
            response = await client.post('/api/register', json={'name': 'Test User', 'email': 'audio-test@example.test', 'password': 'password123'})
            assert response.status_code == 201, response.text
            response = await client.post('/api/family', json={'name': 'Test Family'})
            assert response.status_code == 201, response.text
            response = await client.post('/api/threads', json={'mode': 'companion'})
            assert response.status_code == 201, response.text
            thread = response.json()
            voice_rules = care.instructions(db.one('SELECT * FROM threads WHERE id=?', (thread['id'],)), cough=True)
            assert 'ho ra máu' not in voice_rules.lower()
            assert 'Tiếng ho không cho biết có chảy máu' in voice_rules
            medicine = (await client.post('/api/threads', json={'mode': 'medicine'})).json()
            research = await client.post('/api/chat', json={'threadId': medicine['id'], 'text': 'Tra cứu thuốc thử nghiệm'})
            assert research.status_code == 200, research.text
            assert research.json()['evidenceLevel'] == 'official'
            assert research.json()['message']['sources'][0]['review']['class'] == 'official'
            pulse = await client.post('/api/health/camera-pulse/explain', json={'bpm': 86, 'quality': .75, 'seconds': 20})
            assert pulse.status_code == 200, pulse.text
            assert 'trong khoảng nhịp nghỉ' in pulse.json()['message']
            assert 'không cần đi khám riêng' in pulse.json()['message']
            assert 'SpO2' not in pulse.json()['message']
            fast_pulse = await client.post('/api/health/camera-pulse/explain', json={'bpm': 120, 'quality': .75, 'seconds': 20})
            assert fast_pulse.status_code == 200, fast_pulse.text
            assert 'cao hơn khoảng nhịp nghỉ' in fast_pulse.json()['message']
            audio = base64.b64encode(b'\x00\x00' * 12000).decode()
            payload = {'threadId': thread['id'], 'audio': audio, 'consent': True, 'shareWithFamily': True}
            response = await client.post('/api/health/audio-assessment', json=payload)
            assert response.status_code == 202, response.text
            assert response.json()['audioStored'] is False
            job_id = response.json()['jobId']
            for _ in range(50):
                status = (await client.get('/api/health/audio-assessment/' + job_id)).json()
                if status['status'] == 'done':
                    break
                await asyncio.sleep(.01)
            assert status['status'] == 'done' and status['sharedWithAdmin']
            dashboard = await client.get('/api/health/dashboard')
            assert dashboard.status_code == 200, dashboard.text
            records = dashboard.json()['audioObservations']
            assert len(records) == 1 and json.loads(records[0]['flags']) == ['cough']
            assert records[0]['cough_count'] == 3 and records[0]['sample_seconds'] == 1
            assert json.loads(records[0]['detail'])['bouts'][0]['cough_count'] == 3
            assert dashboard.json()['coughDiary'][0]['cough_count'] == 3
            assert len(dashboard.json()['coughSessions']) == 1
            assert not db.all('SELECT * FROM files')
            private_job = await client.post('/api/health/audio-assessment', json={**payload, 'shareWithFamily': False})
            assert private_job.status_code == 202
            for _ in range(50):
                private_status = (await client.get('/api/health/audio-assessment/' + private_job.json()['jobId'])).json()
                if private_status['status'] == 'done':
                    break
                await asyncio.sleep(.01)
            assert private_status['status'] == 'done' and not private_status['sharedWithAdmin']
            assert len((await client.get('/api/health/dashboard')).json()['audioObservations']) == 1
            response = await client.post('/api/health/audio-assessment', json={**payload, 'consent': False})
            assert response.status_code == 400
            listener = socket.socket()
            listener.bind(('127.0.0.1', 0))
            port = listener.getsockname()[1]
            server = uvicorn.Server(uvicorn.Config(app, log_level='error', access_log=False))
            server_task = asyncio.create_task(server.serve(sockets=[listener]))
            try:
                for _ in range(100):
                    if server.started:
                        break
                    await asyncio.sleep(.02)
                assert server.started
                cookie = '; '.join(f'{name}={value}' for name, value in client.cookies.items())
                async with httpx.AsyncClient(base_url=f'http://127.0.0.1:{port}', headers={'Cookie': cookie}) as remote:
                    async with remote.stream('GET', '/api/health/audio-observations/events', timeout=10) as events:
                        assert events.status_code == 200
                        lines = events.aiter_lines()
                        assert await asyncio.wait_for(anext(lines), 5) == ': connected'
                        queued = await remote.post('/api/health/audio-assessment', json=payload)
                        assert queued.status_code == 202
                        for _ in range(50):
                            status = (await remote.get('/api/health/audio-assessment/' + queued.json()['jobId'])).json()
                            if status['status'] == 'done':
                                break
                            await asyncio.sleep(.01)
                        assert status['status'] == 'done'
                        updated = (await remote.get('/api/health/dashboard')).json()
                        assert updated['coughDiary'][0]['cough_count'] == 4
                        assert updated['coughDiary'][0]['sessions'] == 2
                        assert len(updated['coughSessions']) == 2
                        received = False
                        for _ in range(10):
                            line = await asyncio.wait_for(anext(lines), 5)
                            if line == 'event: observation':
                                received = True
                                break
                        assert received, 'Admin did not receive the live observation event'
            finally:
                server.should_exit = True
                await server_task
        if db.connection:
            try:
                db.connection.close()
            except Exception:
                pass
    print('PASS: source tiers, consent, background acoustic job, admin SSE notification, no saved audio')


asyncio.run(main())
