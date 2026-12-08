import re

from fastapi import Request

from .core import caregiver, fail


def install(app, db):
    @app.get('/api/emergency/contacts')
    async def contacts(request: Request):
        member = request.state.member
        return {'contacts': db.all('''SELECT e.member_id,e.phone,e.priority,m.name,m.relationship
                                     FROM emergency_contacts e JOIN members m ON m.id=e.member_id
                                     WHERE e.family_id=? AND m.status='active' ORDER BY e.priority''',
                                   (member['family_id'],))}

    @app.put('/api/emergency/contacts')
    async def save_contacts(request: Request):
        member, data = request.state.member, request.state.payload
        if not caregiver(member):
            fail(403, 'Chỉ người quản lý gia đình được chọn số liên hệ khẩn cấp.')
        contacts = data.get('contacts')
        if not isinstance(contacts, list) or len(contacts) > 2:
            fail(400, 'Chọn tối đa hai số liên hệ.')
        checked = []
        for item in contacts:
            if not isinstance(item, dict) or not isinstance(item.get('memberId'), str) or not isinstance(item.get('phone'), str):
                fail(400, 'Thông tin liên hệ chưa hợp lệ.')
            phone = re.sub(r'[\s.()-]', '', item['phone'])
            if not re.fullmatch(r'(?:\+84|0)[0-9]{9,10}', phone):
                fail(400, 'Nhập số điện thoại Việt Nam hợp lệ.')
            target = db.one("SELECT id FROM members WHERE id=? AND family_id=? AND status='active'", (item['memberId'], member['family_id']))
            if not target or target['id'] in [row[0] for row in checked]:
                fail(400, 'Chọn thành viên đang hoạt động, không chọn trùng.')
            checked.append((target['id'], phone))
        with db.transaction():
            db.run('DELETE FROM emergency_contacts WHERE family_id=?', (member['family_id'],))
            for priority, (member_id, phone) in enumerate(checked, 1):
                db.run('INSERT INTO emergency_contacts VALUES (?,?,?,?)', (member['family_id'], member_id, phone, priority))
        return {'ok': True}
