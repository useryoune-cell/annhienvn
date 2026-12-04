import asyncio
import hashlib
import hmac
import re
import secrets
import sqlite3
import time
import unicodedata
from .core import COOKIE, PRODUCTION, caregiver, digest, fail, json_response, now, text, uid
from .persona import ADDRESS_SELF, address_for


def password_hash(password, salt):
    # Node crypto.scrypt used the hexadecimal salt as a UTF-8 string, not decoded bytes.
    return hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64).hex()


class Family:
    def __init__(self, db):
        self.db = db

    def ensure_demo_account(self):
        """Recreate the public test family when Render starts with an empty database."""
        email, password, name = 'voice3218@example.test', 'Voice1234', 'Voice Test'
        salt = secrets.token_hex(16)
        self.ensure_seed_account(email, salt + ':' + password_hash(password, salt), name, 'Gia đình thử Voice')

    def ensure_user_account(self):
        """Keep the requested owner's login available after an ephemeral database reset."""
        self.ensure_seed_account(
            'tuannguzen@gmail.com',
            '9891f58f65fc11417caa8b2b37937015:988be53e44fae65aa5dda65d72eb5d82e1da1937451c8a5ae053b37dcaf83fcbd492d6ccac93690291155bad408d5994ccfcbde0c631c6e12d2fd9e06fdb2f2e',
            'Tuấn',
            'Gia đình Tuấn',
        )

    def ensure_requested_family_accounts(self):
        """Keep Hung and Lan in their own two-person family."""
        family_id = '9f69e12933b54cd4a369daf6be25225a'
        accounts = (
            ('hung1234@example.test',
             'c8abdc05ef706e3ef4f49304b1067d81:162217676209d95be8321e083f331314db1ab7098a873be43b7511ded5f50ec7e2a23459f104de0604f8ef47f407c5de2a5c94f9ba6709517dadcdc5a1ab4fea',
             'Hưng', 'admin', 'Con trai', 'anh'),
            ('lan1234@example.test',
             '53fa6a4d802afe194fd77ba950f3a0cb:61bd9a934a6417de0ea063a82ba1830c4b13f8a574f2dcee12cb31aaeb6eee48251ed89c9e004cc3dbc70481f39a9a96133cac164cebcf1dfd308c841574007d',
             'Lan', 'member', 'Mẹ', 'bà'),
        )
        with self.db.transaction():
            if not self.db.one('SELECT id FROM families WHERE id=?', (family_id,)):
                self.db.run('INSERT INTO families VALUES (?,?,?,?)',
                            (family_id, 'Gia đình Hưng và Lan', self.code(), now()))
            for email, hashed_password, name, role, relationship, address in accounts:
                account = self.db.one('SELECT id FROM accounts WHERE email=?', (email,))
                if not account:
                    account_id = uid()
                    self.db.run('INSERT INTO accounts VALUES (?,?,?,?,?)',
                                (account_id, email, hashed_password, name, now()))
                else:
                    account_id = account['id']
                member = self.db.one('SELECT id FROM members WHERE account_id=?', (account_id,))
                if not member:
                    self.db.run('''INSERT INTO members
                                   (id,family_id,account_id,name,name_key,role,status,created,relationship,address)
                                   VALUES (?,?,?,?,?,?,?,?,?,?)''',
                                (uid(), family_id, account_id, name,
                                 unicodedata.normalize('NFKC', name).lower(), role,
                                 'active', now(), relationship, address))
                    continue
                member_id = member['id']
                self.db.run('''UPDATE members SET family_id=?,name=?,name_key=?,role=?,status='active',
                               relationship=?,address=? WHERE id=?''',
                            (family_id, name, unicodedata.normalize('NFKC', name).lower(),
                             role, relationship, address, member_id))
                for table in ('threads', 'health_entries', 'audio_observations',
                              'pulse_readings', 'pulse_alerts', 'spo2_research_samples'):
                    self.db.run(f'UPDATE {table} SET family_id=? WHERE member_id=?',
                                (family_id, member_id))

    def ensure_seed_account(self, email, hashed_password, name, family_name):
        with self.db.transaction():
            if self.db.one('SELECT id FROM accounts WHERE email=?', (email,)):
                return
            account_id, family_id, member_id = uid(), uid(), uid()
            created = now()
            self.db.run('INSERT INTO accounts VALUES (?,?,?,?,?)',
                        (account_id, email, hashed_password, name, created))
            self.db.run('INSERT INTO families VALUES (?,?,?,?)',
                        (family_id, family_name, self.code(), created))
            self.db.run('INSERT INTO members(id,family_id,account_id,name,name_key,role,status,created,relationship) VALUES (?,?,?,?,?,?,?,?,?)',
                        (member_id, family_id, account_id, name, name.lower(), 'owner', 'active', created, 'Chủ'))

    def auth(self, request):
        token = request.cookies.get(COOKIE, '')
        if not re.fullmatch('[a-f0-9]{64}', token):
            return None
        args = (digest(token), int(time.time() * 1000))
        account = self.db.one('SELECT a.* FROM account_sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token=? AND s.expires>?', args)
        if account:
            return {'account': account, 'member': self.db.one("SELECT * FROM members WHERE account_id=? AND status='active'", (account['id'],))}
        member = self.db.one("SELECT m.* FROM family_sessions s JOIN members m ON m.id=s.member_id WHERE s.token=? AND s.expires>? AND m.status='active'", args)
        if not member:
            return None
        return {'member': member, 'account': self.db.one('SELECT * FROM accounts WHERE id=?', (member['account_id'],)) if member['account_id'] else None}

    def info(self, principal):
        account, member = principal.get('account'), principal.get('member')
        user = {'id': (account or member)['id'], 'name': (account or member)['name'], 'anonymous': not bool(account)}
        result = {'authenticated': True, 'loginRequired': True, 'user': user, 'member': None, 'family': None}
        if not member:
            return result
        family = self.db.one('SELECT id,name,created FROM families WHERE id=?', (member['family_id'],))
        if member['role'] == 'owner':
            family['inviteCode'] = self.db.one('SELECT invite_code FROM families WHERE id=?', (member['family_id'],))['invite_code']
        result.update(family=family, member={key: member[key] for key in ('id', 'name', 'relationship', 'role', 'status', 'family_id')})
        result['member']['address'] = address_for(member)
        result['member']['hasAccount'] = bool(account)
        return result

    def session(self, response, kind, principal_id):
        token = secrets.token_hex(32)
        moment = int(time.time() * 1000)
        for table in ('family_sessions', 'account_sessions'):
            self.db.run(f'DELETE FROM {table} WHERE expires<=?', (moment,))
        table = 'account_sessions' if kind == 'account' else 'family_sessions'
        self.db.run(f'INSERT INTO {table} VALUES (?,?,?)', (digest(token), principal_id, moment + 180 * 86400000))
        response.set_cookie(COOKIE, token, max_age=180 * 86400, httponly=True, secure=PRODUCTION, samesite='strict', path='/')

    def code(self):
        while True:
            code = ''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(10))
            if not self.db.one('SELECT id FROM families WHERE invite_code=?', (code,)):
                return code

    def find(self, code):
        normalized = re.sub(r'[\s-]', '', code.upper()) if isinstance(code, str) else ''
        return self.db.one('SELECT * FROM families WHERE invite_code=?', (normalized,)) if re.fullmatch('[A-Z2-9]{10}', normalized) else None

    @staticmethod
    def manage(member, owner_only=False):
        if (member['role'] != 'owner') if owner_only else not caregiver(member):
            fail(403, 'Bạn không có quyền quản lý thao tác này.')

    def install(self, app, limiter):
        from fastapi import Request

        @app.get('/api/auth')
        async def auth(request: Request):
            principal = self.auth(request)
            return self.info(principal) if principal else {'authenticated': False, 'loginRequired': True}

        @app.post('/api/register')
        async def register(request: Request):
            limiter.check(request, 'auth')
            data = request.state.payload
            name, email, password = data.get('name'), data.get('email'), data.get('password')
            email = email.strip().lower() if isinstance(email, str) else ''
            if not text(name, 2, 60) or not text(email, 5, 254) or not re.fullmatch(r'\S+@[^\s@]+\.[^\s@]+', email) or not isinstance(password, str) or not 8 <= len(password) <= 128:
                fail(400, 'Nhập tên, email hợp lệ và mật khẩu từ 8–128 ký tự.')
            if self.db.one('SELECT id FROM accounts WHERE email=?', (email,)):
                fail(409, 'Email đã được đăng ký. Hãy chọn Đăng nhập.')
            salt = secrets.token_hex(16)
            hashed = await asyncio.to_thread(password_hash, password, salt)
            account_id = uid()
            try:
                self.db.run('INSERT INTO accounts VALUES (?,?,?,?,?)', (account_id, email, salt + ':' + hashed, name.strip(), now()))
            except sqlite3.IntegrityError:
                fail(409, 'Email đã được đăng ký. Hãy chọn Đăng nhập.')
            response = json_response(self.info({'account': self.db.one('SELECT * FROM accounts WHERE id=?', (account_id,)), 'member': None}), 201)
            self.session(response, 'account', account_id)
            return response

        @app.post('/api/login')
        async def login(request: Request):
            limiter.check(request, 'auth')
            data = request.state.payload
            email, password = data.get('email'), data.get('password')
            if not isinstance(email, str) or len(email) > 254 or not isinstance(password, str) or len(password) > 128:
                fail(400, 'Nhập email và mật khẩu.')
            account = self.db.one('SELECT * FROM accounts WHERE email=?', (email.strip().lower(),))
            salt, stored = account['password_hash'].split(':') if account else ('invalid-login-salt', '00' * 64)
            hashed = await asyncio.to_thread(password_hash, password, salt)
            if not account or not hmac.compare_digest(hashed, stored):
                fail(401, 'Email hoặc mật khẩu chưa đúng.')
            member = self.db.one("SELECT * FROM members WHERE account_id=? AND status='active'", (account['id'],))
            response = json_response(self.info({'account': account, 'member': member}))
            self.session(response, 'account', account['id'])
            return response

        @app.post('/api/join/preview')
        async def preview(request: Request):
            limiter.check(request, 'auth')
            family = self.find(request.state.payload.get('code'))
            if not family:
                fail(404, 'Mã gia đình không đúng hoặc đã được thay đổi.')
            return {'name': family['name']}

        @app.post('/api/join')
        async def join(request: Request):
            limiter.check(request, 'auth')
            data = request.state.payload
            relationship = data.get('relationship', '')
            relationship = relationship.strip() if isinstance(relationship, str) else ''
            address = data.get('address', '')
            address = address.strip().lower() if isinstance(address, str) else None
            name = data.get('name')
            name = name.strip() if isinstance(name, str) and name.strip() else relationship
            family = self.find(data.get('code'))
            if not family:
                fail(404, 'Mã gia đình không đúng hoặc đã được thay đổi.')
            if not text(name, 2, 60) or len(relationship) > 50 or address is None or (address and address not in ADDRESS_SELF):
                fail(400, 'Nhập tên hoặc vai trò ít nhất 2 ký tự; tên tối đa 60 và vai trò tối đa 50 ký tự.')
            existing = self.auth(request)
            if existing and existing['member']:
                fail(409, 'Bạn đang ở trong một gia đình. Đăng xuất trước khi dùng hồ sơ khác.')
            member_id = uid()
            account = existing['account'] if existing else None
            account_id = account['id'] if account else None
            with self.db.transaction():
                if account_id:
                    self.db.run("UPDATE members SET account_id=NULL WHERE account_id=? AND status='removed'", (account_id,))
                self.db.run('INSERT INTO members(id,family_id,account_id,name,name_key,role,status,created,relationship,address) VALUES (?,?,?,?,?,?,?,?,?,?)', (member_id, family['id'], account_id, name, unicodedata.normalize('NFKC', name).lower(), 'member', 'active', now(), relationship, address))
            response = json_response(self.info({'account': account, 'member': self.db.one('SELECT * FROM members WHERE id=?', (member_id,))}), 201)
            if not account_id:
                self.session(response, 'member', member_id)
            return response

        @app.post('/api/logout')
        async def logout(request: Request):
            token = request.cookies.get(COOKIE)
            if token:
                for table in ('family_sessions', 'account_sessions'):
                    self.db.run(f'DELETE FROM {table} WHERE token=?', (digest(token),))
            response = json_response({'ok': True})
            response.delete_cookie(COOKIE, path='/', secure=PRODUCTION, samesite='strict')
            return response

        @app.post('/api/family')
        async def create_family(request: Request):
            principal = request.state.principal
            if not principal['account']:
                fail(403, 'Đăng ký tài khoản để tạo gia đình của bạn.')
            if principal['member']:
                fail(409, 'Bạn đã tham gia một gia đình.')
            data = request.state.payload
            name, relationship = data.get('name'), data.get('relationship', '')
            relationship = relationship.strip() if isinstance(relationship, str) else ''
            address = data.get('address', '')
            address = address.strip().lower() if isinstance(address, str) else None
            if not text(name, 2, 80) or len(relationship) > 50 or address is None or (address and address not in ADDRESS_SELF):
                fail(400, 'Tên gia đình cần từ 2–80 ký tự; vai trò tối đa 50 ký tự.')
            account, family_id, member_id = principal['account'], uid(), uid()
            with self.db.transaction():
                self.db.run("UPDATE members SET account_id=NULL WHERE account_id=? AND status='removed'", (account['id'],))
                self.db.run('INSERT INTO families VALUES (?,?,?,?)', (family_id, name.strip(), self.code(), now()))
                self.db.run('INSERT INTO members(id,family_id,account_id,name,name_key,role,status,created,relationship,address) VALUES (?,?,?,?,?,?,?,?,?,?)', (member_id, family_id, account['id'], account['name'], unicodedata.normalize('NFKC', account['name']).lower(), 'owner', 'active', now(), relationship, address))
            return json_response(self.info({'account': account, 'member': self.db.one('SELECT * FROM members WHERE id=?', (member_id,))}), 201)

        @app.get('/api/family')
        async def get_family(request: Request):
            member = request.state.member
            members = [] if not member else self.db.all("SELECT id,name,relationship,role,status,created,address FROM members WHERE family_id=? AND status='active' ORDER BY created,rowid", (member['family_id'],)) if caregiver(member) else [{k: member[k] for k in ('id', 'name', 'relationship', 'role', 'status', 'created', 'address')}]
            return {**self.info(request.state.principal), 'members': members}

        @app.patch('/api/profile')
        async def update_profile(request: Request):
            member = request.state.member
            if not member:
                fail(403, 'Cần vào gia đình trước khi chỉnh hồ sơ.')
            data = request.state.payload
            relationship, address = data.get('relationship'), data.get('address')
            if not isinstance(relationship, str) or len(relationship.strip()) > 50 or not isinstance(address, str) or address.strip().lower() not in ADDRESS_SELF:
                fail(400, 'Vai trò tối đa 50 ký tự; hãy chọn cách Hiếu AI gọi bạn trong danh sách.')
            self.db.run('UPDATE members SET relationship=?,address=? WHERE id=?', (relationship.strip(), address.strip().lower(), member['id']))
            return self.info({'account': request.state.principal['account'], 'member': self.db.one('SELECT * FROM members WHERE id=?', (member['id'],))})

        @app.post('/api/family/code')
        async def rotate(request: Request):
            member = request.state.member
            self.manage(member, True)
            code = self.code()
            self.db.run('UPDATE families SET invite_code=? WHERE id=?', (code, member['family_id']))
            return {'inviteCode': code}

        @app.patch('/api/family')
        async def rename(request: Request):
            member = request.state.member
            self.manage(member, True)
            name = request.state.payload.get('name')
            if not text(name, 2, 80):
                fail(400, 'Tên gia đình cần từ 2–80 ký tự.')
            self.db.run('UPDATE families SET name=? WHERE id=?', (name.strip(), member['family_id']))
            return self.info(request.state.principal)

        @app.patch('/api/family/members/{member_id}')
        async def member_action(member_id: str, request: Request):
            member = request.state.member
            self.manage(member)
            target = self.db.one("SELECT * FROM members WHERE id=? AND family_id=? AND status='active'", (member_id, member['family_id']))
            if not target:
                fail(404, 'Không tìm thấy thành viên.')
            if target['role'] == 'owner' or target['id'] == member['id'] or (target['role'] == 'admin' and member['role'] != 'owner'):
                fail(403, 'Không được thay đổi chủ gia đình hoặc quyền của chính mình.')
            action = request.state.payload.get('action')
            if action == 'remove':
                with self.db.transaction():
                    self.db.run("UPDATE members SET status='removed' WHERE id=?", (target['id'],))
                    self.db.run('DELETE FROM family_sessions WHERE member_id=?', (target['id'],))
                    if target['account_id']:
                        self.db.run('DELETE FROM account_sessions WHERE account_id=?', (target['account_id'],))
            elif action in ('promote', 'demote') and member['role'] == 'owner':
                self.db.run('UPDATE members SET role=? WHERE id=?', ('admin' if action == 'promote' else 'member', target['id']))
            else:
                fail(400, 'Thao tác không hợp lệ.')
            return {'ok': True}
