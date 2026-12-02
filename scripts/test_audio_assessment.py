import asyncio
import base64
import json
import os
import socket
import tempfile

import httpx
import uvicorn


async def main():
    with tempfile.TemporaryDirectory() as folder:
        os.environ['DATA_DIR'] = folder
        os.environ['APP_ENV'] = 'test'
        from backend.main import app, db, care
        import backend.health as health
        from backend.audio_assessment import parse_assessment
        from backend.care import source_review, evidence_review

        assert parse_assessment('{"quality":"poor","cough":"possible","hoarse_voice":"possible","labored_breathing":"possible","evidence":"noisy"}')['cough'] == 'uncertain'
        assert source_review('https://www.fda.gov/drugs')['class'] == 'official'
        assert source_review('https://fda.gov.evil.example/')['class'] == 'check'
        assert evidence_review(False, []) == 'unverified'

        async def fake_analyze(raw):
            assert len(raw) == 24000
            return {'quality': 'clear', 'cough': 'possible', 'hoarse_voice': 'uncertain',
                    'labored_breathing': 'not_observed', 'evidence': 'Nghe một âm giống tiếng ho.'}

        health.analyze_pcm = fake_analyze
        async def fake_upstream(body, key=None):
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
            medicine = (await client.post('/api/threads', json={'mode': 'medicine'})).json()
            research = await client.post('/api/chat', json={'threadId': medicine['id'], 'text': 'Tra cứu thuốc thử nghiệm'})
            assert research.status_code == 200, research.text
            assert research.json()['evidenceLevel'] == 'official'
            assert research.json()['message']['sources'][0]['review']['class'] == 'official'
            audio = base64.b64encode(b'\x00\x00' * 12000).decode()
            payload = {'threadId': thread['id'], 'audio': audio, 'consent': True}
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
            assert not db.all('SELECT * FROM files')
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
