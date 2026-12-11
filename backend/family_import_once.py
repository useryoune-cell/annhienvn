"""One-time import of an encrypted four-family archive on Render."""
import gzip
import hashlib
import json

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import Request

from .core import PRODUCTION, ROOT, fail, now

ARCHIVE = ROOT / 'seed' / 'four-families-2026.aesgcm'
DIGEST = '1c0e9b9d775f31e43b4da598906fe16a5f714671ae572264c2e3ee577dc08b36'
COUNTS = {
    'families': 4,
    'accounts': 10,
    'members': 10,
    'threads': 186,
    'messages': 362,
    'meals': 88,
    'community_posts': 56,
    'community_replies': 30,
    'pulse_readings': 80,
}


def import_archive(db, key_hex):
    if not isinstance(key_hex, str) or len(key_hex) != 64:
        raise ValueError('Invalid key')
    key = bytes.fromhex(key_hex)
    blob = ARCHIVE.read_bytes()
    if not blob.startswith(b'HAI1') or hashlib.sha256(blob).hexdigest() != DIGEST:
        raise RuntimeError('Archive mismatch')
    packed = AESGCM(key).decrypt(blob[4:16], blob[16:], b'HIEU_AI_FOUR_FAMILIES_2026_V1')
    payload = json.loads(gzip.decompress(packed))
    tables = payload.get('tables')
    if payload.get('version') != 1 or not isinstance(tables, dict) or set(tables) != set(COUNTS):
        raise RuntimeError('Invalid archive structure')
    if {name: len(rows) for name, rows in tables.items()} != COUNTS:
        raise RuntimeError('Invalid archive counts')
    with db.transaction():
        db.run('CREATE TABLE IF NOT EXISTS family_import_receipts (digest TEXT PRIMARY KEY, imported TEXT NOT NULL)')
        if db.one('SELECT digest FROM family_import_receipts WHERE digest=?', (DIGEST,)):
            return {'ok': True, 'alreadyImported': True, 'counts': COUNTS}
        incoming_ids = [row['id'] for row in tables['accounts']]
        incoming_emails = [row['email'] for row in tables['accounts']]
        if any(db.one('SELECT id FROM accounts WHERE id=? OR email=?', (account_id, email))
               for account_id, email in zip(incoming_ids, incoming_emails)):
            raise RuntimeError('Account conflict')
        for name, expected in COUNTS.items():
            if len(tables[name]) != expected:
                raise RuntimeError('Archive count changed')
            schema = [row['name'] for row in db.all(f'PRAGMA table_info({name})')]
            for row in tables[name]:
                if not isinstance(row, dict) or set(row) != set(schema):
                    raise RuntimeError(f'Schema mismatch: {name}')
                columns = ','.join(schema)
                placeholders = ','.join('?' for _ in schema)
                db.run(f'INSERT INTO {name} ({columns}) VALUES ({placeholders})',
                       tuple(row[column] for column in schema))
        if db.all('PRAGMA foreign_key_check'):
            raise RuntimeError('Foreign key check failed')
        db.run('INSERT INTO family_import_receipts VALUES (?,?)', (DIGEST, now()))
    return {'ok': True, 'alreadyImported': False, 'counts': COUNTS}


def install(app, db, limiter):
    @app.post('/api/internal/family-import-once')
    async def import_family_once(request: Request):
        if not PRODUCTION:
            fail(404, 'Không tìm thấy chức năng.')
        limiter.check(request, 'family_import', 3, 3600)
        try:
            return import_archive(db, request.state.payload.get('key'))
        except (ValueError, InvalidTag):
            fail(403, 'Không thể xác thực gói dữ liệu.')
        except RuntimeError as error:
            fail(409, str(error))
        except Exception as error:
            fail(500, f'{type(error).__name__}: {str(error)[:150]}')
