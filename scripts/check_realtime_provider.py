"""Probe handshake/config only, without microphone or personal audio."""
import asyncio
import json
import os
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.core import ROOT
from backend.realtime import ENDPOINT, session_event, wait_for_event
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus


async def probe():
    key = os.getenv('SKYTRUONG_VOICE_API_KEY') or os.getenv('SKYTRUONG_API_KEY')
    if not key:
        return {'connected': False, 'code': 'missing_api_key'}
    try:
        async with connect(ENDPOINT, additional_headers={'Authorization': 'Bearer ' + key}, open_timeout=12) as ws:
            async with asyncio.timeout(32):
                first = await wait_for_event(ws, 'session.created')
                if first.get('type') != 'session.created':
                    return {'connected': False, 'code': 'protocol_error'}
                await ws.send(json.dumps(session_event(instructions='Reply in Vietnamese.')))
                result = await wait_for_event(ws, 'session.updated')
                return {'connected': result.get('type') == 'session.updated', 'code': result.get('error', {}).get('code'), 'model': 'gpt-realtime-2.1', 'pcmHz': 24000, 'audioTested': False}
    except InvalidStatus as error:
        status = error.response.status_code
        return {'connected': False, 'httpStatus': status, 'code': 'scope_denied' if status == 403 else 'provider_error'}
    except Exception:
        return {'connected': False, 'code': 'connection_error'}


result = asyncio.run(probe())
print(json.dumps(result))
sys.exit(0 if result['connected'] else 1)
