import asyncio
import base64
import json
import os
import tempfile

import httpx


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
            assert response.status_code == 200, response.text
            assert response.json()['audioStored'] is False and response.json()['sharedWithAdmin']
            dashboard = await client.get('/api/health/dashboard')
            assert dashboard.status_code == 200, dashboard.text
            records = dashboard.json()['audioObservations']
            assert len(records) == 1 and json.loads(records[0]['flags']) == ['cough']
            assert not db.all('SELECT * FROM files')
            response = await client.post('/api/health/audio-assessment', json={**payload, 'consent': False})
            assert response.status_code == 400
        db.connection.close()
    print('PASS: source tiers, acoustic labels, explicit consent, admin observation, no saved audio')


asyncio.run(main())
