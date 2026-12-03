import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from backend.care import Care
from backend.core import Limiter


class ProviderConcurrencyTest(unittest.IsolatedAsyncioTestCase):
    async def test_responses_calls_with_one_key_are_serialized(self):
        active = 0
        maximum = 0

        class FakeClient:
            def __init__(self, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                pass

            async def post(self, *args, **kwargs):
                nonlocal active, maximum
                active += 1
                maximum = max(maximum, active)
                try:
                    await asyncio.sleep(0.02)
                    return SimpleNamespace(status_code=200, json=lambda: {'output': []})
                finally:
                    active -= 1

        care = object.__new__(Care)
        care.base = 'https://api.skytruong.com/v1'
        care.upstream_locks = {}
        care.inactive_keys = set()
        with patch('backend.care.httpx.AsyncClient', FakeClient):
            await asyncio.gather(care.upstream({}, key='test-key'), care.upstream({}, key='test-key'))
        self.assertEqual(maximum, 1)

    async def test_inactive_chat_key_falls_back_to_voice_key(self):
        used = []

        class FakeClient:
            def __init__(self, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                pass

            async def post(self, *args, **kwargs):
                key = kwargs['headers']['Authorization'].removeprefix('Bearer ')
                used.append(key)
                if key == 'expired':
                    return SimpleNamespace(status_code=403, json=lambda: {'error': {'code': 'key_inactive'}})
                return SimpleNamespace(status_code=200, json=lambda: {'output': []})

        care = object.__new__(Care)
        care.base = 'https://api.skytruong.com/v1'
        care.upstream_locks = {}
        care.inactive_keys = set()
        with patch('backend.care.httpx.AsyncClient', FakeClient), \
             patch.dict('os.environ', {'SKYTRUONG_API_KEY': 'expired', 'SKYTRUONG_VOICE_API_KEY': 'working'}):
            await care.upstream({})
            await care.upstream({})
        self.assertEqual(used, ['expired', 'working', 'working'])

    def test_authenticated_members_do_not_share_ip_limit(self):
        limiter = Limiter()
        for member_id in ('one', 'two'):
            request = SimpleNamespace(state=SimpleNamespace(member={'id': member_id}),
                                      client=SimpleNamespace(host='same-ip'))
            limiter.check(request, 'chat', limit=1, seconds=60)


if __name__ == '__main__':
    unittest.main()
