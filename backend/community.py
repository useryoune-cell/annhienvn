import base64
import binascii
import re

from fastapi import Request
from fastapi.responses import FileResponse

from .core import caregiver, fail, json_response, now, uid


def install(app, db, care, limiter):
    def post_for(member, post_id):
        post = db.one('SELECT * FROM community_posts WHERE id=? AND family_id=?',
                      (post_id, member['family_id']))
        if not post:
            fail(404, 'Không tìm thấy thiệp trong gia đình.')
        return post

    @app.get('/api/community/posts')
    async def feed(request: Request):
        member = request.state.member
        rows = db.all('''SELECT p.*,m.name AS member_name,m.relationship,
                         (SELECT COUNT(*) FROM community_hearts h WHERE h.post_id=p.id) AS hearts,
                         (SELECT COUNT(*) FROM community_views v WHERE v.post_id=p.id) AS views,
                         (SELECT COUNT(*) FROM community_replies r WHERE r.post_id=p.id) AS reply_count,
                         (SELECT m3.name FROM community_replies r JOIN members m3 ON m3.id=r.member_id WHERE r.post_id=p.id ORDER BY r.created DESC,r.id DESC LIMIT 1) AS last_reply_name,
                         (SELECT r.text FROM community_replies r WHERE r.post_id=p.id ORDER BY r.created DESC,r.id DESC LIMIT 1) AS last_reply_text,
                         (SELECT m2.name FROM community_hearts h JOIN members m2 ON m2.id=h.member_id WHERE h.post_id=p.id ORDER BY h.created DESC LIMIT 1) AS last_heart_name,
                         (SELECT m2.name FROM community_views v JOIN members m2 ON m2.id=v.member_id WHERE v.post_id=p.id ORDER BY v.created DESC LIMIT 1) AS last_view_name,
                         EXISTS(SELECT 1 FROM community_hearts h WHERE h.post_id=p.id AND h.member_id=?) AS hearted,
                         EXISTS(SELECT 1 FROM community_views v WHERE v.post_id=p.id AND v.member_id=?) AS viewed
                         FROM community_posts p JOIN members m ON m.id=p.member_id
                         WHERE p.family_id=? AND m.status='active'
                         ORDER BY p.created DESC,p.id DESC LIMIT 100''',
                      (member['id'], member['id'], member['family_id']))
        replies = db.all('''SELECT r.id,r.post_id,r.text,r.created,m.name AS member_name
                            FROM community_replies r JOIN members m ON m.id=r.member_id
                            JOIN community_posts p ON p.id=r.post_id
                            WHERE p.family_id=? AND m.status='active'
                            ORDER BY r.created,r.id''', (member['family_id'],))
        for row in rows:
            row['replies'] = [reply for reply in replies if reply['post_id'] == row['id']]
        return {'posts': rows}

    @app.post('/api/community/posts/{post_id}/replies')
    async def reply(post_id: str, request: Request):
        limiter.check(request, 'community_reply', 30, 3600)
        member = request.state.member
        post_for(member, post_id)
        if not caregiver(member):
            fail(403, 'Chỉ người quản lý gia đình có thể phản hồi thiệp.')
        content = request.state.payload.get('text')
        if not isinstance(content, str) or not 1 <= len(content.strip()) <= 500:
            fail(400, 'Lời phản hồi cần dài từ 1 đến 500 ký tự.')
        reply_id = uid()
        db.run('INSERT INTO community_replies(id,post_id,member_id,text,created) VALUES (?,?,?,?,?)',
               (reply_id, post_id, member['id'], content.strip(), now()))
        return json_response({'id': reply_id, 'ok': True}, 201)

    @app.post('/api/community/posts')
    async def publish(request: Request):
        limiter.check(request, 'community_publish', 10, 3600)
        data, member = request.state.payload, request.state.member
        thread = care.thread(member, data.get('threadId'), True)
        message_id, content = data.get('messageId'), data.get('text')
        if thread['mode'] != 'community' or not isinstance(message_id, str) or not isinstance(content, str) or not 1 <= len(content.strip()) <= 4000:
            fail(400, 'Thiệp cần có lời nhắn đã được bạn duyệt.')
        message = db.one("SELECT id,created FROM messages WHERE id=? AND thread_id=? AND role='assistant'", (message_id, thread['id']))
        if not message:
            fail(400, 'Hãy tạo bản nháp với Hiếu AI trước khi gửi thiệp.')
        if db.one('SELECT id FROM community_posts WHERE message_id=?', (message_id,)):
            fail(409, 'Thiệp này đã được gửi cho gia đình.')
        encoded_audio, audio_mime = data.get('audio'), data.get('audioMime')
        audio_bytes = None
        if encoded_audio is not None or audio_mime is not None:
            if (not isinstance(encoded_audio, str) or len(encoded_audio) > 11_000_000 or
                    not isinstance(audio_mime, str) or not re.fullmatch(r'audio/(?:webm|mp4|ogg|wav)', audio_mime)):
                fail(400, 'Giọng nói gốc chưa hợp lệ hoặc quá lớn.')
            try:
                audio_bytes = base64.b64decode(encoded_audio, validate=True)
            except (ValueError, binascii.Error):
                fail(400, 'Giọng nói gốc chưa hợp lệ.')
            valid = (audio_bytes.startswith(b'\x1aE\xdf\xa3') if audio_mime == 'audio/webm' else
                     audio_bytes[4:8] == b'ftyp' if audio_mime == 'audio/mp4' else
                     audio_bytes.startswith(b'OggS') if audio_mime == 'audio/ogg' else
                     audio_bytes.startswith(b'RIFF') and audio_bytes[8:12] == b'WAVE')
            if not 100 <= len(audio_bytes) <= 8_000_000 or not valid:
                fail(400, 'Giọng nói gốc chưa hợp lệ hoặc quá lớn.')
        user_message = db.one("SELECT id FROM messages WHERE thread_id=? AND role='user' AND created<=? ORDER BY created DESC,rowid DESC LIMIT 1", (thread['id'], message['created']))
        image = db.one("SELECT id FROM files WHERE message_id=? AND mime LIKE 'image/%' ORDER BY rowid LIMIT 1",
                       (user_message['id'],)) if user_message else None
        item = (uid(), member['family_id'], member['id'], thread['id'], message_id,
                content.strip(), image['id'] if image else None, now())
        audio_file = None
        try:
            with db.transaction():
                if audio_bytes:
                    audio_file = care.file(thread['id'], None, 'Giọng nói gốc', audio_mime, audio_bytes, 'user')
                db.run('''INSERT INTO community_posts(id,family_id,member_id,thread_id,message_id,text,image_id,created,audio_id)
                          VALUES (?,?,?,?,?,?,?,?,?)''', (*item, audio_file['id'] if audio_file else None))
        except BaseException:
            if audio_file:
                (db.uploads / audio_file['id']).unlink(missing_ok=True)
            raise
        return json_response({'id': item[0], 'ok': True}, 201)

    @app.get('/api/community/posts/{post_id}/image')
    async def image(post_id: str, request: Request):
        post = post_for(request.state.member, post_id)
        item = db.one("SELECT id,mime FROM files WHERE id=? AND mime LIKE 'image/%'", (post['image_id'],))
        if not item or not (db.uploads / item['id']).is_file():
            fail(404, 'Không tìm thấy ảnh của thiệp.')
        return FileResponse(db.uploads / item['id'], media_type=item['mime'], headers={'Cache-Control': 'no-store'})

    @app.get('/api/community/posts/{post_id}/audio')
    async def audio(post_id: str, request: Request):
        post = post_for(request.state.member, post_id)
        item = db.one("SELECT id,mime FROM files WHERE id=? AND mime LIKE 'audio/%'", (post['audio_id'],))
        if not item or not (db.uploads / item['id']).is_file():
            fail(404, 'Không tìm thấy giọng nói của thiệp.')
        return FileResponse(db.uploads / item['id'], media_type=item['mime'], headers={'Cache-Control': 'no-store'})

    @app.post('/api/community/posts/{post_id}/view')
    async def mark_viewed(post_id: str, request: Request):
        member = request.state.member
        post = post_for(member, post_id)
        if post['member_id'] == member['id']:
            return {'ok': True}
        db.run('INSERT OR IGNORE INTO community_views VALUES (?,?,?)', (post_id, member['id'], now()))
        return {'ok': True}

    @app.post('/api/community/posts/{post_id}/heart')
    async def heart(post_id: str, request: Request):
        member = request.state.member
        post = post_for(member, post_id)
        if post['member_id'] == member['id']:
            fail(403, 'Người gửi không cần thả tim thiệp của mình.')
        with db.transaction():
            old = db.one('SELECT post_id FROM community_hearts WHERE post_id=? AND member_id=?', (post_id, member['id']))
            if old:
                db.run('DELETE FROM community_hearts WHERE post_id=? AND member_id=?', (post_id, member['id']))
            else:
                db.run('INSERT INTO community_hearts VALUES (?,?,?)', (post_id, member['id'], now()))
        return {'hearted': not bool(old)}

    @app.delete('/api/community/posts/{post_id}')
    async def delete(post_id: str, request: Request):
        member = request.state.member
        post = post_for(member, post_id)
        if post['member_id'] != member['id']:
            fail(403, 'Chỉ người gửi mới được xóa thiệp.')
        db.run('DELETE FROM community_posts WHERE id=?', (post_id,))
        return {'ok': True}
