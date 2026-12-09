"""Private two-person journal. Bind to loopback behind an HTTPS reverse proxy."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parent
ASSETS = {
    '/' + name: (name, mime)
    for name, mime in [
        ('css/design-system.css', 'text/css; charset=utf-8'),
        ('css/journal.css', 'text/css; charset=utf-8'),
        ('trip-data.json', 'application/json; charset=utf-8'),
        ('js/firebase-config.js', 'text/javascript; charset=utf-8'),
        ('js/journal-data.js', 'text/javascript; charset=utf-8'),
        ('js/store.js', 'text/javascript; charset=utf-8'),
        ('js/journal-view.js', 'text/javascript; charset=utf-8'),
        ('js/app.js', 'text/javascript; charset=utf-8'),
    ]
}
# 配信対象を明示し、SQLiteやサーバーのソースの取得を防ぐ。
ASSETS.update({
    '/assets/' + path.name: ('assets/' + path.name, 'image/webp')
    for path in (ROOT / 'assets').glob('*.webp') if path.is_file() and not path.is_symlink()
})
DB = ROOT / 'journal.sqlite'
ACCOUNTS = {}
for index in (1, 2):
    user = os.environ[f'MIYAKO_USER{index}']
    password = os.environ[f'MIYAKO_PASS{index}']
    if len(password) < 12 or not user or ':' in user or user in ACCOUNTS:
        raise SystemExit('Set two distinct usernames and passwords of at least 12 characters.')
    ACCOUNTS[user] = hashlib.sha256(password.encode()).digest()
with sqlite3.connect(DB) as conn:
    conn.execute('CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY, rev INTEGER, data TEXT)')
    conn.execute("INSERT OR IGNORE INTO journal VALUES(1,0,'null')")


class Journal(BaseHTTPRequestHandler):
    def reply(self, status, body=b'', kind='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        if status == 401:
            self.send_header('WWW-Authenticate', 'Basic realm="Miyakojima", charset="UTF-8"')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authenticated(self):
        try:
            scheme, token = self.headers.get('Authorization', '').split(' ', 1)
            user, password = base64.b64decode(token, validate=True).decode().split(':', 1)
            if (scheme.lower() == 'basic' and user in ACCOUNTS
                    and hmac.compare_digest(hashlib.sha256(password.encode()).digest(), ACCOUNTS[user])):
                return True
        except (ValueError, UnicodeError):
            pass
        self.reply(401)
        return False

    def do_GET(self):
        if not self.authenticated():
            return
        if self.path == '/':
            page = (ROOT / 'index.html').read_bytes()
            self.reply(200, page.replace(b'<html lang="ja">', b'<html lang="ja" data-shared>', 1), 'text/html; charset=utf-8')
        elif self.path in ASSETS:
            name, mime = ASSETS[self.path]
            self.reply(200, (ROOT / name).read_bytes(), mime)
        elif self.path == '/api/state':
            with sqlite3.connect(DB) as conn:
                rev, data = conn.execute('SELECT rev,data FROM journal WHERE id=1').fetchone()
            self.reply(200, json.dumps({'rev': rev, 'data': json.loads(data)}).encode())
        else:
            self.reply(404)

    def do_PUT(self):
        if not self.authenticated():
            return
        if self.path != '/api/state':
            return self.reply(404)
        if self.headers.get('Content-Type') != 'application/json':
            return self.reply(415)
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 5_000_000:
                return self.reply(413)
            rev = int(self.headers['If-Match'])
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict) or len(data.get('events', [])) != 4:
                return self.reply(400)
        except (TypeError, ValueError, KeyError):
            return self.reply(400)
        with sqlite3.connect(DB) as conn:
            # 更新番号の確認と書き込みを同じSQLで行い、同時保存での上書きを防ぐ。
            changed = conn.execute('UPDATE journal SET data=?,rev=rev+1 WHERE id=1 AND rev=?',
                                   (json.dumps(data, ensure_ascii=False), rev)).rowcount
        if not changed:
            return self.reply(409)
        self.reply(200, json.dumps({'rev': rev + 1}).encode())


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', '8788'))), Journal).serve_forever()
