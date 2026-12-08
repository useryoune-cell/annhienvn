import asyncio
import base64
import os
import tempfile

import httpx


async def main():
    with tempfile.TemporaryDirectory() as folder:
        os.environ['DATA_DIR'] = folder
        os.environ['APP_ENV'] = 'test'
        from backend.main import app, care, db

        async def fake_upstream(body, key=None):
            assert body.get('tools') is None
            assert 'thiệp' in body['instructions'].lower()
            return {'output': [{'type': 'message', 'role': 'assistant',
                                'content': [{'type': 'output_text', 'text': 'Hôm nay tôi nấu một bữa cơm cho nhà mình.'}]}]}

        care.upstream = fake_upstream
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url='http://testserver') as owner, \
                   httpx.AsyncClient(transport=transport, base_url='http://testserver') as member:
            assert (await owner.post('/api/register', json={'name': 'Con', 'email': 'pillar@example.test', 'password': 'Password-123'})).status_code == 201
            family = await owner.post('/api/family', json={'name': 'Nhà kiểm thử'})
            assert family.status_code == 201
            code = family.json()['family']['inviteCode']
            joined = await member.post('/api/join', json={'code': code, 'name': 'Mẹ', 'relationship': 'Mẹ'})
            assert joined.status_code == 201
            mother_id = joined.json()['member']['id']
            assert (await member.put('/api/emergency/contacts', json={'contacts': []})).status_code == 403
            contacts = {'contacts': [{'memberId': mother_id, 'phone': '0901234567'}]}
            assert (await owner.put('/api/emergency/contacts', json=contacts)).status_code == 200
            assert (await member.get('/api/emergency/contacts')).json()['contacts'][0]['phone'] == '0901234567'
            thread = await member.post('/api/threads', json={'mode': 'community'})
            assert thread.status_code == 201 and thread.json()['shared'] == 0
            thread_id = thread.json()['id']
            assert (await owner.get('/api/threads/' + thread_id)).status_code == 404
            photo = 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\nphoto').decode()
            draft = await member.post('/api/chat', json={'threadId': thread_id, 'text': 'Bữa cơm hôm nay',
                                                         'images': [{'name': 'com.png', 'data': photo}]})
            assert draft.status_code == 200, draft.text
            message_id = draft.json()['message']['id']
            assert (await owner.get('/api/community/posts')).json()['posts'] == []
            publish = await member.post('/api/community/posts', json={'threadId': thread_id,
                                                                       'messageId': message_id,
                                                                       'text': 'Hôm nay tôi nấu cơm cho nhà mình.',
                                                                       'audioMime': 'audio/webm',
                                                                       'audio': base64.b64encode(b'\x1aE\xdf\xa3' + b'\0' * 200).decode()})
            assert publish.status_code == 201, publish.text
            post_id = publish.json()['id']
            assert (await member.post('/api/community/posts', json={'threadId': thread_id,
                                                                    'messageId': message_id,
                                                                    'text': 'Lặp'})).status_code == 409
            feed = (await owner.get('/api/community/posts')).json()['posts']
            assert len(feed) == 1 and feed[0]['image_id'] and feed[0]['audio_id'] and feed[0]['member_name'] == 'Mẹ'
            assert (await owner.get('/api/community/posts/' + post_id + '/image')).status_code == 200
            assert (await owner.get('/api/community/posts/' + post_id + '/audio')).status_code == 200
            assert (await owner.post('/api/community/posts/' + post_id + '/view', json={})).status_code == 200
            assert (await owner.post('/api/community/posts/' + post_id + '/heart', json={})).json()['hearted'] is True
            feed = (await member.get('/api/community/posts')).json()['posts'][0]
            assert feed['hearts'] == 1 and feed['views'] == 1
            assert (await owner.delete('/api/community/posts/' + post_id)).status_code == 403
            assert (await member.delete('/api/community/posts/' + post_id)).status_code == 200
        db.connection.close()


if __name__ == '__main__':
    asyncio.run(main())
