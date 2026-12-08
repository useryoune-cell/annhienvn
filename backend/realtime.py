import asyncio
import base64
import json
import os
import re
import secrets
import time
from urllib.parse import urlencode
from fastapi import Request, WebSocket, WebSocketDisconnect
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus
from .core import PRODUCTION, digest, fail

MODEL = os.getenv('SKYTRUONG_VOICE_MODEL', 'gpt-realtime-2.1')
VOICE = os.getenv('SKYTRUONG_VOICE_ID', 'marin')
if MODEL != 'gpt-realtime-2.1' or VOICE != 'marin':
    raise ValueError('Voice requires SKYTRUONG_VOICE_MODEL=gpt-realtime-2.1 and SKYTRUONG_VOICE_ID=marin')
ENDPOINT = 'wss://api.skytruong.com/v1/realtime?' + urlencode({'model': MODEL})


def session_event(voice=VOICE, instructions='', noise='far_field'):
    # GA OpenAI Realtime format. Audio output already includes a transcript.
    # Client VAD commits input and requests a response explicitly.
    return {'type': 'session.update', 'session': {'type': 'realtime', 'instructions': instructions, 'output_modalities': ['audio'], 'audio': {'input': {'format': {'type': 'audio/pcm', 'rate': 24000}, 'transcription': {'model': 'gpt-4o-transcribe', 'language': 'vi'}, 'turn_detection': None, 'noise_reduction': {'type': noise} if noise else None}, 'output': {'format': {'type': 'audio/pcm', 'rate': 24000}, 'voice': voice}}}}


async def wait_for_event(upstream, expected):
    # Providers can interleave rate-limit/status events during initialization.
    async with asyncio.timeout(15):
        for _ in range(32):
            event = json.loads(await upstream.recv())
            if not isinstance(event, dict):
                raise ValueError('Invalid provider event')
            if event.get('type') in (expected, 'error'):
                return event
            if event.get('type') != 'rate_limits.updated':
                raise ValueError('Unexpected provider handshake event')
    raise ValueError('Too many provider handshake events')


def clean_client_event(event):
    kind = event.get('type')
    if kind == 'input_audio_buffer.append':
        audio = event.get('audio')
        if isinstance(audio, str) and len(audio) <= 20000 and re.fullmatch(r'[A-Za-z0-9+/]+={0,2}', audio):
            try:
                raw = base64.b64decode(audio, validate=True)
                if raw and len(raw) % 2 == 0:
                    return {'type': kind, 'audio': audio}
            except ValueError:
                pass
    elif kind in ('input_audio_buffer.commit', 'input_audio_buffer.clear'):
        return {'type': kind}
    elif kind == 'response.cancel':
        return {'type': kind, **{key: event[key] for key in ('response_id', 'event_id') if isinstance(event.get(key), str)}}
    elif kind == 'response.create':
        return {'type': kind, 'response': {'output_modalities': ['audio']}}
    elif kind == 'conversation.item.truncate':
        item_id, index, end = event.get('item_id'), event.get('content_index'), event.get('audio_end_ms')
        if isinstance(item_id, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,128}', item_id) and type(index) is int and 0 <= index <= 64 and type(end) is int and 0 <= end <= 300000:
            return {'type': kind, 'item_id': item_id, 'content_index': index, 'audio_end_ms': end}
    elif kind == 'conversation.item.create':
        item = event.get('item', {})
        if not isinstance(item, dict):
            return None
        content = item.get('content', []) if isinstance(item, dict) else []
        if item.get('role') == 'user' and item.get('type') == 'message' and isinstance(content, list) and len(content) == 1 and isinstance(content[0], dict) and content[0].get('type') == 'input_text':
            text = content[0].get('text')
            if isinstance(text, str) and text.strip() and len(text) <= 4000:
                return {'type': kind, 'item': {'type': 'message', 'role': 'user', 'content': [{'type': 'input_text', 'text': text}]}}
    return None


class Realtime:
    def __init__(self, family, care):
        self.family, self.care = family, care
        self.tickets, self.active = {}, {}
        self.voice_lock = asyncio.Lock()
        # Dependency can be replaced by Python tests, never by a browser or URL parameter.
        self.connect = connect

    def valid(self, request, ticket):
        principal = self.family.auth(request)
        member = principal['member'] if principal else None
        if not member or member['id'] != ticket['member_id']:
            return False
        if ticket.get('general_read'):
            return True
        return bool(self.care.db.one('SELECT id FROM threads WHERE id=? AND member_id=? AND family_id=?', (ticket['thread_id'], member['id'], member['family_id'])))

    def install(self, app, limiter):
        @app.get('/api/voice/options')
        async def options():
            return dict(transport='realtime_proxy', model='gpt-realtime-2.1', voices={'data': [{'id': 'marin', 'name': 'Marin · mặc định'}]}, configuredVoice='marin', needsTts=False, capabilities={'input': {'sample_rate': 24000}, 'output': {'sample_rate': 24000}, 'turn_control': 'client_vad', 'max_session_seconds': 300})

        def issue_ticket(request: Request, read_aloud=False, general_read=False):
            limiter.check(request, 'voice_read' if read_aloud else 'voice', 30 if read_aloud else 8, 60)
            key = os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY')
            if not key:
                fail(503, 'Máy chủ chưa có SKYTRUONG_API_KEY.', code='missing_api_key')
            data, member = request.state.payload, request.state.member
            thread = None if general_read else self.care.thread(member, data.get('threadId'), True)
            if thread and thread['mode'] != 'companion':
                fail(400, 'Chỉ mở cuộc gọi trong mục Tâm sự.')
            if data.get('voice', 'marin') != 'marin' or type(data.get('cough', False)) is not bool:
                fail(400, 'Chọn giọng Realtime hợp lệ.')
            if member['id'] in self.active:
                fail(409, 'Bạn đang có một phiên Voice. Kết thúc phiên đó trước.')
            for token in list(self.tickets):
                t = self.tickets[token]
                if t['expires'] < time.monotonic() or t['member_id'] == member['id']:
                    del self.tickets[token]
            if len(self.tickets) >= 200:
                fail(429, 'Hệ thống đang bận. Thử lại sau ít phút.')
            token = secrets.token_hex(32)
            instructions = ('Bạn là giọng đọc tiếng Việt. Chỉ đọc nguyên văn nội dung người dùng gửi, '
                            'không trả lời, giải thích hay thêm lời nào. Giữ cách xưng hô và dấu câu tự nhiên.') if read_aloud else self.care.instructions(thread, data.get('cough', False))
            self.tickets[token] = dict(member_id=member['id'], thread_id=thread['id'] if thread else None, general_read=general_read, cookie=digest(request.headers.get('cookie', '')), expires=time.monotonic() + 60, cough=data.get('cough', False) and not read_aloud, instructions=instructions, read_aloud=read_aloud)
            return dict(transport='realtime_proxy', url='/api/voice/realtime?token=' + token, sample_rate=24000, input_sample_rate=24000, voice='marin', model='gpt-realtime-2.1', max_seconds=300, turn_control='client_vad')

        @app.post('/api/voice/session')
        async def ticket(request: Request):
            return issue_ticket(request)

        @app.post('/api/voice/read/session')
        async def read_ticket(request: Request):
            return issue_ticket(request, read_aloud=True)

        @app.post('/api/voice/read/general-session')
        async def general_read_ticket(request: Request):
            return issue_ticket(request, read_aloud=True, general_read=True)

        @app.websocket('/api/voice/realtime')
        async def socket(client: WebSocket):
            token = client.query_params.get('token')
            ticket = self.tickets.pop(token, None)
            origin = ('https' if PRODUCTION else 'http') + '://' + client.headers.get('host', '')
            if not ticket or ticket['expires'] < time.monotonic() or client.headers.get('origin') != origin or ticket['cookie'] != digest(client.headers.get('cookie', '')) or not self.valid(client, ticket) or ticket['member_id'] in self.active:
                await client.close(code=1008)
                return
            self.active[ticket['member_id']] = client
            await client.accept()
            upstream = None
            tasks = []
            waiting = disconnected = None
            voice_acquired = False
            send_lock = asyncio.Lock()

            async def send(event):
                async with send_lock:
                    await asyncio.wait_for(client.send_text(json.dumps(event, ensure_ascii=False)), 10)

            async def error(code, message):
                await send({'type': 'error', 'error': {'code': code, 'message': message}})

            try:
                if self.voice_lock.locked():
                    await send({'type': 'skytruong.queue.waiting'})
                waiting = asyncio.create_task(self.voice_lock.acquire())
                disconnected = asyncio.create_task(client.receive_text())
                while True:
                    done, _ = await asyncio.wait((waiting, disconnected), timeout=20,
                                                 return_when=asyncio.FIRST_COMPLETED)
                    if done:
                        break
                    await send({'type': 'skytruong.queue.keepalive'})
                if waiting in done:
                    voice_acquired = waiting.result()
                if disconnected in done:
                    return
                disconnected.cancel()
                await asyncio.gather(disconnected, return_exceptions=True)
                disconnected = None
                if not self.valid(client, ticket):
                    return
                key = os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY')
                upstream = await self.connect(ENDPOINT, additional_headers={'Authorization': 'Bearer ' + (key or '')}, compression=None, open_timeout=12, max_size=4 * 1024 * 1024, max_queue=16, write_limit=256000)
                event = await wait_for_event(upstream, 'session.created')
                if event.get('type') != 'session.created':
                    await error(event.get('error', {}).get('code', 'protocol_error'), 'SkyTruong chưa mở được phiên Realtime. Hãy thử lại.')
                    return
                noise = None if ticket['cough'] or ticket['read_aloud'] else 'near_field' if os.getenv('SKYTRUONG_REALTIME_NOISE_REDUCTION') == 'near_field' else 'far_field'
                await upstream.send(json.dumps(session_event(instructions=ticket['instructions'], noise=noise)))
                ready = await wait_for_event(upstream, 'session.updated')
                if ready.get('type') != 'session.updated':
                    await error(ready.get('error', {}).get('code', 'provider_error'), 'SkyTruong chưa cấu hình được phiên Voice.')
                    return
                await send({'type': 'session.updated', 'session': {'model': 'gpt-realtime-2.1', 'audio': {'output': {'format': {'type': 'audio/pcm', 'rate': 24000}}}}})

                async def from_provider():
                    async for raw in upstream:
                        if not isinstance(raw, str):
                            await error('protocol_error', 'Realtime trả dữ liệu không đúng định dạng.')
                            return
                        event = json.loads(raw)
                        kind = event.get('type', '')
                        if kind == 'error':
                            await error(str(event.get('error', {}).get('code', 'provider_error')), 'SkyTruong chưa xử lý được lượt Voice. Hãy thử kết thúc và mở lại.')
                        elif isinstance(kind, str) and re.match(r'^(response\.|conversation\.item\.|input_audio_buffer\.|rate_limits\.)', kind):
                            await send(event)

                async def from_browser():
                    moment, count = time.monotonic(), 0
                    while True:
                        raw = await client.receive_text()
                        if len(raw.encode()) > 96 * 1024:
                            await error('invalid_event', 'Gói Voice quá lớn.')
                            return
                        if time.monotonic() - moment >= 1:
                            moment, count = time.monotonic(), 0
                        count += 1
                        if count > 100:
                            await error('rate_limit', 'Gửi âm thanh quá nhanh.')
                            return
                        try:
                            event = json.loads(raw)
                            cleaned = clean_client_event(event) if isinstance(event, dict) else None
                        except (ValueError, TypeError, AttributeError):
                            cleaned = None
                        if not cleaned:
                            await error('invalid_event', 'Thao tác Voice chưa hợp lệ.')
                            return
                        await asyncio.wait_for(upstream.send(json.dumps(cleaned)), 10)

                async def monitor():
                    for _ in range(30):
                        await asyncio.sleep(10)
                        if not self.valid(client, ticket):
                            return
                    await error('session_timeout', 'Phiên Voice đã hết 5 phút.')

                tasks = [asyncio.create_task(fn()) for fn in (from_provider, from_browser, monitor)]
                done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
            except InvalidStatus as exc:
                status = exc.response.status_code
                await error('invalid_api_key' if status == 401 else 'scope_denied' if status == 403 else 'rate_limit' if status == 429 else 'provider_unavailable', 'SkyTruong từ chối quyền truy cập WebSocket Realtime của khóa hiện tại (403).' if status == 403 else f'Kết nối SkyTruong trả lỗi {status}.')
            except (WebSocketDisconnect, RuntimeError):
                pass
            except Exception:
                try:
                    await error('connection_error', 'Kết nối SkyTruong Realtime bị gián đoạn.')
                except Exception:
                    pass
            finally:
                if waiting and not waiting.done():
                    waiting.cancel()
                    await asyncio.gather(waiting, return_exceptions=True)
                if disconnected:
                    disconnected.cancel()
                    await asyncio.gather(disconnected, return_exceptions=True)
                for task in tasks:
                    task.cancel()
                if tasks:
                    await asyncio.gather(*tasks, return_exceptions=True)
                if upstream:
                    await upstream.close()
                if voice_acquired:
                    self.voice_lock.release()
                self.active.pop(ticket['member_id'], None)
                try:
                    await client.close(code=1000)
                except RuntimeError:
                    pass
