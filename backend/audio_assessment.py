"""Ephemeral, non-diagnostic acoustic screening using the configured Realtime provider."""

import asyncio
import base64
import json
import os
import re

from websockets.asyncio.client import connect

from .realtime import ENDPOINT, wait_for_event


LABELS = ('cough', 'hoarse_voice', 'labored_breathing')
PROMPT = (
    'Bạn chỉ đánh giá đặc điểm NGHE ĐƯỢC trong đoạn âm thanh tiếng Việt này. '
    'Không dùng lời chép, nội dung người nói, bệnh sử hay suy đoán bệnh để làm bằng chứng âm học. '
    'Trả về đúng một JSON object, không Markdown: '
    '{"quality":"clear|poor","cough":"possible|uncertain|not_observed",'
    '"hoarse_voice":"possible|uncertain|not_observed",'
    '"labored_breathing":"possible|uncertain|not_observed","evidence":"..."}. '
    'Chỉ dùng possible khi thật sự nghe rõ dấu hiệu tương ứng. '
    'Nếu âm thanh không đủ rõ, đặt quality=poor và các nhãn uncertain. '
    'evidence tối đa 160 ký tự, mô tả âm thanh; không chép lời, không nêu tên, tuổi, bệnh hay phần trăm. '
    'not_observed chỉ có nghĩa không nghe thấy trong đoạn mẫu, không chứng minh người này không có triệu chứng.'
)


def parse_assessment(text):
    match = re.search(r'\{.*\}', text, re.S)
    if not match:
        raise ValueError('No structured assessment')
    value = json.loads(match.group())
    if not isinstance(value, dict) or value.get('quality') not in ('clear', 'poor'):
        raise ValueError('Invalid assessment quality')
    if any(value.get(label) not in ('possible', 'uncertain', 'not_observed') for label in LABELS):
        raise ValueError('Invalid assessment label')
    evidence = value.get('evidence', '')
    if not isinstance(evidence, str) or len(evidence) > 160:
        raise ValueError('Invalid assessment evidence')
    if value['quality'] == 'poor':
        value.update({label: 'uncertain' for label in LABELS})
    return {key: value[key] for key in ('quality', *LABELS)} | {'evidence': evidence.strip()}


async def analyze_pcm(raw):
    # A second key can be scoped to post-call analysis. The Voice key remains a fallback
    # because some chat-only keys do not have Realtime WebSocket permission.
    key = os.getenv('SKYTRUONG_AUDIO_ANALYSIS_API_KEY') or os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY')
    if not key:
        raise RuntimeError('Voice API key is missing')
    async with asyncio.timeout(90):
        async with connect(ENDPOINT, additional_headers={'Authorization': 'Bearer ' + key},
                           compression=None, open_timeout=12, max_size=1024 * 1024) as provider:
            created = await wait_for_event(provider, 'session.created')
            if created.get('type') != 'session.created':
                raise RuntimeError('Provider did not open an assessment session')
            await provider.send(json.dumps({'type': 'session.update', 'session': {
                'type': 'realtime', 'instructions': PROMPT, 'output_modalities': ['text'],
                'audio': {'input': {'format': {'type': 'audio/pcm', 'rate': 24000},
                                    'turn_detection': None, 'noise_reduction': None}}}}))
            ready = await wait_for_event(provider, 'session.updated')
            if ready.get('type') != 'session.updated':
                raise RuntimeError('Provider did not configure an assessment session')
            for start in range(0, len(raw), 1920):
                await provider.send(json.dumps({'type': 'input_audio_buffer.append',
                                                'audio': base64.b64encode(raw[start:start + 1920]).decode('ascii')}))
            await provider.send(json.dumps({'type': 'input_audio_buffer.commit'}))
            await provider.send(json.dumps({'type': 'response.create', 'response': {'output_modalities': ['text']}}))
            text = ''
            for _ in range(500):
                event = json.loads(await provider.recv())
                kind = event.get('type')
                if kind == 'error':
                    raise RuntimeError('Provider assessment failed')
                if kind == 'response.output_text.delta':
                    text += event.get('delta', '')
                    if len(text) > 3000:
                        raise ValueError('Assessment too long')
                if kind == 'response.done':
                    if not text:
                        text = ''.join(part.get('text', '') for item in event.get('response', {}).get('output', [])
                                       for part in item.get('content', []) if part.get('type') == 'output_text')
                    return parse_assessment(text)
            raise RuntimeError('Provider did not finish assessment')
