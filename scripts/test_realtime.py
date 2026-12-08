"""Test Python proxy with a fake upstream and isolated database."""
import asyncio
import json
import os
import socket
import sys
import tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import httpx
import uvicorn
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus


async def main():
    with tempfile.TemporaryDirectory(prefix='python-realtime-') as folder:
        os.environ.update(DATA_DIR=folder, APP_ENV='test', SKYTRUONG_API_KEY='test-only-secret',
                          SKYTRUONG_VOICE_API_KEY='test-only-secret')
        from backend.main import app, db, realtime
        from backend.family import password_hash
        from backend.realtime import clean_client_event
        fixture = json.loads(os.environ['LEGACY_SCRYPT_FIXTURE'])
        assert password_hash(fixture['password'], fixture['salt']) == fixture['hash']
        assert clean_client_event({'type': 'conversation.item.create', 'item': []}) is None
        configs, received = [], []

        class Provider:
            def __init__(self):
                self.queue = asyncio.Queue()
                self.queue.put_nowait(json.dumps({'type': 'rate_limits.updated', 'rate_limits': []}))
                self.queue.put_nowait(json.dumps({'type': 'session.created'}))
            async def recv(self):
                return await self.queue.get()
            async def send(self, raw):
                event = json.loads(raw)
                received.append(event)
                if event['type'] == 'session.update':
                    configs.append(event)
                    self.queue.put_nowait(json.dumps({'type': 'rate_limits.updated', 'rate_limits': []}))
                    self.queue.put_nowait(json.dumps({'type': 'session.updated', 'secret': 'hidden'}))
                elif event['type'] == 'response.create':
                    self.queue.put_nowait(json.dumps({'type': 'response.output_audio.delta', 'delta': 'AAAA'}))
            def __aiter__(self):
                return self
            async def __anext__(self):
                return await self.recv()
            async def close(self):
                pass

        async def fake_connect(url, **kwargs):
            assert url.endswith('/v1/realtime?model=gpt-realtime-2.1')
            assert kwargs['additional_headers']['Authorization'] == 'Bearer test-only-secret'
            return Provider()

        realtime.connect = fake_connect
        listener = socket.socket()
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
        base = f'http://127.0.0.1:{port}'
        server = uvicorn.Server(uvicorn.Config(app, log_level='error', access_log=False))
        task = asyncio.create_task(server.serve(sockets=[listener]))
        try:
            while not server.started:
                if task.done():
                    await task
                await asyncio.sleep(.02)
            async with httpx.AsyncClient(base_url=base) as client:
                assert (await client.get('/health')).json()['backend'] == 'python'
                for private_path in ('/server.py', '/backend/core.py', '/.env.local', '/data/care.sqlite', '/legacy/node/server.mjs'):
                    assert (await client.get(private_path)).status_code == 404
                db.run('INSERT INTO accounts VALUES (?,?,?,?,?)', ('legacy', 'legacy@example.test', fixture['salt'] + ':' + fixture['hash'], 'Legacy', '2026-12-01T00:00:00Z'))
                assert (await client.post('/api/login', json={'email': 'legacy@example.test', 'password': fixture['password']})).status_code == 200
                assert (await client.get('/api/auth')).json()['authenticated']
                assert (await client.post('/api/family', json={'name': 'Voice family'})).status_code == 201
                thread = (await client.post('/api/threads', json={'mode': 'companion'})).json()
                headers = {'Cookie': '; '.join(f'{k}={v}' for k, v in client.cookies.items()), 'Origin': base}

                async def ticket():
                    response = await client.post('/api/voice/session', json={'threadId': thread['id'], 'voice': 'marin'})
                    assert response.status_code == 200, response.text
                    assert 'test-only-secret' not in response.text
                    return f'ws://127.0.0.1:{port}' + response.json()['url']

                async def forbidden(url, request_headers):
                    try:
                        async with connect(url, additional_headers=request_headers):
                            raise AssertionError('Unauthorized socket accepted')
                    except InvalidStatus as error:
                        assert error.response.status_code == 403

                url = await ticket()
                await forbidden(url, {**headers, 'Origin': 'https://evil.example'})
                await forbidden(url, headers)
                await forbidden(await ticket(), {'Origin': base})
                url = await ticket()
                async with connect(url, additional_headers=headers) as ws:
                    ready = json.loads(await ws.recv())
                    assert ready['type'] == 'session.updated' and 'hidden' not in json.dumps(ready)
                    config = configs[-1]['session']['audio']
                    assert config['input']['turn_detection'] is None
                    assert config['input']['transcription']['language'] == 'vi'
                    assert configs[-1]['session']['output_modalities'] == ['audio']
                    assert 'model' not in configs[-1]['session']
                    assert config['output']['voice'] == 'marin'
                    assert config['output']['format']['rate'] == 24000
                    assert (await client.post('/api/voice/session', json={'threadId': thread['id']})).status_code == 409
                    await ws.send(json.dumps({'type': 'input_audio_buffer.append', 'audio': 'AAAAAA=='}))
                    await ws.send(json.dumps({'type': 'input_audio_buffer.commit'}))
                    await ws.send(json.dumps({'type': 'response.create', 'response': {'instructions': 'discard me'}}))
                    assert json.loads(await ws.recv())['type'] == 'response.output_audio.delta'
                    assert received[-1] == {'type': 'response.create', 'response': {'output_modalities': ['audio']}}
                    await ws.send(json.dumps({'type': 'conversation.item.truncate', 'item_id': 'item_audio1', 'content_index': 0, 'audio_end_ms': 250, 'instructions': 'discard me'}))
                    for _ in range(50):
                        if received[-1].get('type') == 'conversation.item.truncate':
                            break
                        await asyncio.sleep(.01)
                    assert received[-1] == {'type': 'conversation.item.truncate', 'item_id': 'item_audio1', 'content_index': 0, 'audio_end_ms': 250}
                    await ws.send(json.dumps({'type': 'session.update'}))
                    assert json.loads(await ws.recv())['error']['code'] == 'invalid_event'
                await forbidden(url, headers)
                for _ in range(50):
                    if not realtime.active:
                        break
                    await asyncio.sleep(.02)
                assert not realtime.active
                read_ticket = await client.post('/api/voice/read/session', json={'threadId': thread['id']})
                assert read_ticket.status_code == 200 and 'test-only-secret' not in read_ticket.text
                read_url = f'ws://127.0.0.1:{port}' + read_ticket.json()['url']
                async with connect(read_url, additional_headers=headers) as ws:
                    assert json.loads(await ws.recv())['type'] == 'session.updated'
                    assert 'Chỉ đọc nguyên văn' in configs[-1]['session']['instructions']
                    assert configs[-1]['session']['audio']['input']['noise_reduction'] is None
                    await ws.send(json.dumps({'type': 'conversation.item.create', 'item': {
                        'type': 'message', 'role': 'user', 'content': [{'type': 'input_text', 'text': 'Xin chào bà Lan.'}]}}))
                    await ws.send(json.dumps({'type': 'response.create'}))
                    assert json.loads(await ws.recv())['type'] == 'response.output_audio.delta'
                    assert any(event.get('type') == 'conversation.item.create' for event in received)
                for _ in range(50):
                    if not realtime.active:
                        break
                    await asyncio.sleep(.02)
                assert not realtime.active
                general_ticket = await client.post('/api/voice/read/general-session', json={'voice': 'marin'})
                assert general_ticket.status_code == 200 and 'test-only-secret' not in general_ticket.text
                general_url = f'ws://127.0.0.1:{port}' + general_ticket.json()['url']
                async with connect(general_url, additional_headers=headers) as ws:
                    assert json.loads(await ws.recv())['type'] == 'session.updated'
                    assert 'Chỉ đọc nguyên văn' in configs[-1]['session']['instructions']
                    await ws.send(json.dumps({'type': 'conversation.item.create', 'item': {
                        'type': 'message', 'role': 'user', 'content': [{'type': 'input_text', 'text': 'Nhịp mạch 78 lần mỗi phút.'}]}}))
                    await ws.send(json.dumps({'type': 'response.create'}))
                    assert json.loads(await ws.recv())['type'] == 'response.output_audio.delta'
                for _ in range(50):
                    if not realtime.active:
                        break
                    await asyncio.sleep(.02)
                assert not realtime.active
                invite = db.one("SELECT invite_code FROM families WHERE name='Voice family'")['invite_code']
                async with httpx.AsyncClient(base_url=base) as guest:
                    joined = await guest.post('/api/join', json={'code': invite, 'name': 'Khách Voice'})
                    assert joined.status_code == 201, joined.text
                    guest_thread = (await guest.post('/api/threads', json={'mode': 'companion'})).json()
                    guest_ticket = await guest.post('/api/voice/session', json={'threadId': guest_thread['id'], 'voice': 'marin'})
                    assert guest_ticket.status_code == 200, guest_ticket.text
                    guest_url = f'ws://127.0.0.1:{port}' + guest_ticket.json()['url']
                    guest_headers = {'Cookie': '; '.join(f'{k}={v}' for k, v in guest.cookies.items()), 'Origin': base}
                    async with connect(await ticket(), additional_headers=headers) as first:
                        assert json.loads(await first.recv())['type'] == 'session.updated'
                        configured = len(configs)
                        async with connect(guest_url, additional_headers=guest_headers) as second:
                            assert json.loads(await asyncio.wait_for(second.recv(), 3))['type'] == 'skytruong.queue.waiting'
                            await asyncio.sleep(.15)
                            assert len(configs) == configured, 'Second Voice opened provider before first finished'
                            await first.close()
                            assert json.loads(await asyncio.wait_for(second.recv(), 3))['type'] == 'session.updated'
                            assert len(configs) == configured + 1
                assert clean_client_event({'type': 'conversation.item.truncate', 'item_id': 'item_audio1', 'content_index': 0, 'audio_end_ms': -1}) is None
                print('PASS: Python legacy Node password/login, proxy authorization, single-use tickets, PCM24k, native events, protected configuration and session cleanup.')
        finally:
            server.should_exit = True
            await task


asyncio.run(main())
