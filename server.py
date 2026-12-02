"""Python application entry point for local use, Render and containers."""
import os
import uvicorn
from backend.core import ROOT

if __name__ == '__main__':
    uvicorn.run('backend.main:app', host='0.0.0.0', port=int(os.getenv('PORT', '3218')), workers=1,
                access_log=False, proxy_headers=True, forwarded_allow_ips=os.getenv('FORWARDED_ALLOW_IPS', '127.0.0.1'),
                ws_max_size=96 * 1024, ws_max_queue=16, timeout_graceful_shutdown=10)
