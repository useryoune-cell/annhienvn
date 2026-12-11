import json
import hashlib
import logging
import os
import re
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from .core import Database, Limiter, PRODUCTION, ROOT
from .family import Family
from .care import Care
from .community import install as install_community
from .emergency import install as install_emergency
from .health import install as install_health
from .family_import_once import install as install_family_import_once
from .realtime import Realtime

db = Database()
db.initialize()
family = Family(db)
if PRODUCTION:
    family.ensure_demo_account()
    family.ensure_user_account()
    family.ensure_requested_family_accounts()
care = Care(db)
realtime = Realtime(family, care)
limiter = Limiter()


@asynccontextmanager
async def lifespan(app):
    print('Hieu AI running with Python FastAPI', flush=True)
    yield
    for socket in list(realtime.active.values()):
        await socket.close(code=1001)
    db.connection.close()


app = FastAPI(title='Hieu AI', docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

public_root = ROOT / 'public'
source_hash = hashlib.sha256()
for source in sorted(path for path in public_root.rglob('*') if path.is_file()):
    source_hash.update(source.relative_to(public_root).as_posix().encode())
    source_hash.update(source.read_bytes())
commit = os.getenv('RENDER_GIT_COMMIT', '')
app_build = commit[:16] if re.fullmatch(r'[0-9a-fA-F]{40}', commit) else source_hash.hexdigest()[:16]


@app.exception_handler(HTTPException)
async def http_error(request, error):
    return JSONResponse(error.detail if isinstance(error.detail, dict) else {'error': str(error.detail)}, status_code=error.status_code)


@app.exception_handler(Exception)
async def unexpected_error(request, error):
    logging.warning('Request failed: %s', type(error).__name__)
    return JSONResponse({'error': 'Không xử lý được yêu cầu. Vui lòng thử lại.'}, status_code=500)


@app.middleware('http')
async def security(request: Request, call_next):
    host = request.headers.get('host', '')
    if not re.fullmatch(r'[a-zA-Z0-9.\-:\[\]]+', host):
        return JSONResponse({'error': 'Host không hợp lệ.'}, status_code=400)
    path = request.url.path
    api = path.startswith('/api/')
    response = None
    if api:
        try:
            if request.method not in ('GET', 'HEAD', 'OPTIONS'):
                expected = ('https' if PRODUCTION else request.url.scheme) + '://' + host
                if (request.headers.get('origin') and request.headers['origin'] != expected) or request.headers.get('sec-fetch-site') == 'cross-site':
                    raise HTTPException(403, {'error': 'Nguồn yêu cầu không hợp lệ.'})
            if request.method in ('POST', 'PATCH', 'PUT'):
                limit = 24 * 1024 * 1024
                try:
                    if int(request.headers.get('content-length', 0)) > limit:
                        raise HTTPException(413, {'error': 'Tệp quá lớn. Hãy chọn tệp nhỏ hơn.'})
                    raw = bytearray()
                    async for chunk in request.stream():
                        raw.extend(chunk)
                        if len(raw) > limit:
                            raise HTTPException(413, {'error': 'Tệp quá lớn. Hãy chọn tệp nhỏ hơn.'})
                    data = json.loads(raw)
                    if not isinstance(data, dict):
                        raise ValueError()
                except (ValueError, UnicodeError):
                    raise HTTPException(400, {'error': 'Dữ liệu yêu cầu không hợp lệ.'})
                request.state.payload = data
                # Downstream handlers use state.payload; no second JSON/body read is needed.
            principal = family.auth(request)
            public = {'/api/auth', '/api/register', '/api/login', '/api/join', '/api/join/preview', '/api/logout', '/api/internal/family-import-once'}
            if path not in public:
                if not principal:
                    raise HTTPException(401, {'error': 'Vui lòng đăng nhập hoặc tham gia bằng mã gia đình.'})
                request.state.principal = principal
                request.state.member = principal['member']
                if not principal['member'] and path not in ('/api/family', '/api/state'):
                    raise HTTPException(403, {'error': 'Vào Gia đình của mình để tạo gia đình hoặc tham gia bằng mã.', 'code': 'family_required'})
        except HTTPException as error:
            response = JSONResponse(error.detail, status_code=error.status_code)
    if response is None:
        response = await call_next(request)
    connect = f"'self' {'wss' if PRODUCTION else 'ws'}://{host} wss://api.skytruong.com"
    csp = f"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src {connect}; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    if PRODUCTION:
        csp += '; upgrade-insecure-requests'
        response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
    response.headers.update({'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin'})
    if api:
        response.headers['Cache-Control'] = 'no-store'
    elif path == '/sw.js':
        response.headers['Cache-Control'] = 'no-cache'
    return response


@app.get('/health')
async def health():
    return {'status': 'ok', 'backend': 'python'}


@app.get('/sw.js')
async def service_worker():
    source = (public_root / 'sw.js').read_text(encoding='utf-8')
    return Response(source.replace('__APP_BUILD__', app_build), media_type='application/javascript')


family.install(app, limiter)
care.install(app, limiter)
install_community(app, db, care, limiter)
install_emergency(app, db)
install_health(app, db, care, limiter)
install_family_import_once(app, db, limiter)
realtime.install(app, limiter)
app.mount('/', StaticFiles(directory=ROOT / 'public', html=True), name='frontend')
