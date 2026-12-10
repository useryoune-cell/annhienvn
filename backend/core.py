import hashlib
import json
import os
import secrets
import sqlite3
import time
from collections import defaultdict, deque
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
from pathlib import Path

from dotenv import load_dotenv
from fastapi import HTTPException
from fastapi.responses import JSONResponse

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / '.env.local', override=False)
PRODUCTION = os.getenv('APP_ENV', os.getenv('NODE_ENV', '')).lower() == 'production'
DATA_DIR = Path(os.getenv('DATA_DIR', str(ROOT / 'data'))).resolve()
# Keep the existing cookie identifier so rebranding does not sign users out.
COOKIE = 'an_nhien_session'


def now():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def today():
    return datetime.now(timezone(timedelta(hours=7))).date().isoformat()


def uid():
    return secrets.token_hex(16)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def fail(status, message, **extra):
    raise HTTPException(status, detail={'error': message, **extra})


def text(value, minimum=1, maximum=80):
    return isinstance(value, str) and minimum <= len(value.strip()) <= maximum


def caregiver(member):
    return member and member['role'] in ('owner', 'admin')


def visible(member, alias='t'):
    return (f'{alias}.family_id=? AND ({alias}.member_id=? OR (?=1 AND {alias}.shared=1))',
            [member['family_id'], member['id'], int(bool(caregiver(member)))])


class Database:
    def __init__(self, folder=DATA_DIR):
        self.folder = Path(folder)
        self.uploads = self.folder / 'uploads'
        self.uploads.mkdir(parents=True, exist_ok=True)
        self.connection = sqlite3.connect(self.folder / 'care.sqlite', isolation_level=None)
        self.connection.row_factory = sqlite3.Row
        self.connection.executescript('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')

    def run(self, sql, args=()):
        return self.connection.execute(sql, args)

    def one(self, sql, args=()):
        row = self.run(sql, args).fetchone()
        return dict(row) if row else None

    def all(self, sql, args=()):
        return [dict(r) for r in self.run(sql, args).fetchall()]

    @contextmanager
    def transaction(self):
        self.run('BEGIN IMMEDIATE')
        try:
            yield
            self.run('COMMIT')
        except BaseException:
            self.run('ROLLBACK')
            raise

    def initialize(self):
        self.connection.executescript('''
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS threads(id TEXT PRIMARY KEY, mode TEXT NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE, role TEXT NOT NULL, text TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE, message_id TEXT REFERENCES messages(id) ON DELETE SET NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, speaker TEXT, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS meals(id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE, label TEXT NOT NULL, date TEXT NOT NULL, portion REAL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,name TEXT NOT NULL,created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS families(id TEXT PRIMARY KEY,name TEXT NOT NULL,invite_code TEXT NOT NULL UNIQUE,created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,family_id TEXT NOT NULL REFERENCES families(id),account_id TEXT UNIQUE REFERENCES accounts(id),name TEXT NOT NULL,name_key TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),status TEXT NOT NULL CHECK(status IN ('pending','active','removed')),created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS family_sessions(token TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS account_sessions(token TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),expires INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS family_session_member ON family_sessions(member_id);
        DROP INDEX IF EXISTS member_names;
        UPDATE members SET status='active' WHERE status='pending';
        ''')
        with self.transaction():
            for table, additions in [('members', [('relationship', "TEXT NOT NULL DEFAULT ''"), ('address', "TEXT NOT NULL DEFAULT ''")]),
                                     ('threads', [('family_id', 'TEXT'), ('member_id', 'TEXT'), ('shared', 'INTEGER NOT NULL DEFAULT 0')])]:
                columns = {r['name'] for r in self.all(f'PRAGMA table_info({table})')}
                for name, kind in additions:
                    if name not in columns:
                        self.run(f'ALTER TABLE {table} ADD COLUMN {name} {kind}')
        self.connection.executescript('''
        CREATE INDEX IF NOT EXISTS threads_family_member ON threads(family_id,member_id);
        CREATE TABLE IF NOT EXISTS health_entries(id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), kind TEXT NOT NULL, date TEXT NOT NULL, name TEXT NOT NULL, value REAL, unit TEXT NOT NULL, low REAL, high REAL, note TEXT NOT NULL, shared INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS health_family_date ON health_entries(family_id,date);
        CREATE TABLE IF NOT EXISTS audio_observations(id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), date TEXT NOT NULL, flags TEXT NOT NULL, evidence TEXT NOT NULL, quality TEXT NOT NULL, created TEXT NOT NULL, cough_count INTEGER, sample_seconds INTEGER NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '{}');
        CREATE INDEX IF NOT EXISTS audio_observations_family_date ON audio_observations(family_id,date);
        CREATE TABLE IF NOT EXISTS pulse_readings(id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), bpm INTEGER NOT NULL, quality REAL NOT NULL, seconds INTEGER NOT NULL, condition TEXT NOT NULL CHECK(condition IN ('rest','activity')), shared INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS pulse_readings_member_created ON pulse_readings(member_id,created DESC);
        CREATE INDEX IF NOT EXISTS pulse_readings_family_created ON pulse_readings(family_id,created DESC);
        CREATE TABLE IF NOT EXISTS pulse_alerts(id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), kind TEXT NOT NULL, message TEXT NOT NULL, created TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS pulse_alerts_family_created ON pulse_alerts(family_id,created DESC);
        CREATE TABLE IF NOT EXISTS spo2_research_samples(id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), device TEXT NOT NULL, reference_spo2 INTEGER NOT NULL, features TEXT NOT NULL, created TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS spo2_research_member_created ON spo2_research_samples(member_id,created DESC);
        CREATE TABLE IF NOT EXISTS community_posts(id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, text TEXT NOT NULL, image_id TEXT REFERENCES files(id) ON DELETE SET NULL, created TEXT NOT NULL, audio_id TEXT REFERENCES files(id) ON DELETE SET NULL);
        CREATE INDEX IF NOT EXISTS community_posts_family_created ON community_posts(family_id,created DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS community_posts_message ON community_posts(message_id);
        CREATE TABLE IF NOT EXISTS community_hearts(post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE, member_id TEXT NOT NULL REFERENCES members(id), created TEXT NOT NULL, PRIMARY KEY(post_id,member_id));
        CREATE TABLE IF NOT EXISTS community_views(post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE, member_id TEXT NOT NULL REFERENCES members(id), created TEXT NOT NULL, PRIMARY KEY(post_id,member_id));
        CREATE TABLE IF NOT EXISTS community_replies(id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE, member_id TEXT NOT NULL REFERENCES members(id), text TEXT NOT NULL, created TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS community_replies_post_created ON community_replies(post_id,created);
        CREATE TABLE IF NOT EXISTS emergency_contacts(family_id TEXT NOT NULL REFERENCES families(id), member_id TEXT NOT NULL REFERENCES members(id), phone TEXT NOT NULL, priority INTEGER NOT NULL CHECK(priority IN (1,2)), PRIMARY KEY(family_id,member_id), UNIQUE(family_id,priority));
        ''')
        columns = {row['name'] for row in self.all('PRAGMA table_info(audio_observations)')}
        if 'cough_count' not in columns:
            self.run('ALTER TABLE audio_observations ADD COLUMN cough_count INTEGER')
        if 'sample_seconds' not in columns:
            self.run('ALTER TABLE audio_observations ADD COLUMN sample_seconds INTEGER NOT NULL DEFAULT 0')
        if 'detail' not in columns:
            self.run("ALTER TABLE audio_observations ADD COLUMN detail TEXT NOT NULL DEFAULT '{}'")
        columns = {row['name'] for row in self.all('PRAGMA table_info(pulse_readings)')}
        if 'spo2_percent' not in columns:
            self.run('ALTER TABLE pulse_readings ADD COLUMN spo2_percent INTEGER')
        if 'spo2_mae' not in columns:
            self.run('ALTER TABLE pulse_readings ADD COLUMN spo2_mae REAL')
        if 'rgb_features' not in columns:
            self.run('ALTER TABLE pulse_readings ADD COLUMN rgb_features TEXT')
        columns = {row['name'] for row in self.all('PRAGMA table_info(community_posts)')}
        if 'audio_id' not in columns:
            self.run('ALTER TABLE community_posts ADD COLUMN audio_id TEXT REFERENCES files(id) ON DELETE SET NULL')


class Limiter:
    def __init__(self):
        self.buckets = defaultdict(deque)

    def check(self, request, name, limit=40, seconds=900):
        moment = time.monotonic()
        # Bound memory and expire inactive IP buckets.
        if len(self.buckets) > 1000:
            for key in list(self.buckets):
                if not self.buckets[key] or moment - self.buckets[key][-1] > 900:
                    del self.buckets[key]
        member = getattr(request.state, 'member', None)
        identity = ('member', member['id']) if member else ('ip', request.client.host if request.client else 'unknown')
        key = (name, identity)
        bucket = self.buckets[key]
        while bucket and bucket[0] <= moment - seconds:
            bucket.popleft()
        if len(bucket) >= limit:
            fail(429, 'Bạn thử quá nhiều lần. Vui lòng chờ rồi thử lại.')
        bucket.append(moment)


def json_response(content, status=200):
    return JSONResponse(content, status_code=status)
