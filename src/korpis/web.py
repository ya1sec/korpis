"""Loopback-only local HTTP adapter. Serves only explicit web assets and API routes."""
import json
import mimetypes
import re
import sqlite3
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from .generation import Engine
from .phrases import PhraseIndex

MAX_BODY = 16_384
WEB_ASSETS = {
    '/': 'index.html',
    '/styles.css': 'styles.css',
    '/favicon.svg': 'favicon.svg',
    '/words-bag.svg': 'words-bag.svg',
    '/words-bag.png': 'words-bag.png',
    '/fonts/departure-mono.woff2': 'fonts/departure-mono.woff2',
    '/fonts/OFL.txt': 'fonts/OFL.txt',
    '/js/colors.js': 'js/colors.js',
    '/js/poem.js': 'js/poem.js',
    '/js/export.js': 'js/export.js',
    '/js/pdf.js': 'js/pdf.js',
    '/js/app.js': 'js/app.js',
    '/js/session.js': 'js/session.js',
    '/js/storage.js': 'js/storage.js',
}


def make_server(port=3000, engine=None):
    engine = engine or Engine()
    phrases = PhraseIndex(engine.library)
    web_root = engine.library.root / 'web'
    export_root = engine.library.root / '.local' / 'exports'

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

        def _send(self, status, payload, content_type='application/json', filename=None):
            body = json.dumps(payload).encode() if content_type == 'application/json' and not isinstance(payload, bytes) else payload
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            if filename:
                self.send_header('Content-Disposition', f'attachment; filename="{filename}"')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(body)

        def _local(self):
            port = self.server.server_port
            allowed = {f'127.0.0.1:{port}', f'localhost:{port}'}
            host = self.headers.get('Host', '')
            origin = self.headers.get('Origin')
            if host not in allowed or (origin and origin != f'http://{host}'):
                self._send(403, {'error': 'Use the local Korpis address.'})
                return False
            return True

        def do_GET(self):
            if not self._local():
                return
            path = urlsplit(self.path).path
            if path == '/api/catalog':
                self._send(200, engine.library.catalog())
                return
            if re.fullmatch(r'/api/exports/[a-f0-9]{32}\.(txt|json)', path):
                file = export_root / path.rsplit('/', 1)[-1]
                if file.is_file():
                    self._send(200, file.read_bytes(), 'application/octet-stream', 'korpis-' + file.name)
                else:
                    self._send(404, {'error': 'Export not found.'})
                return
            if path not in WEB_ASSETS:
                self._send(404, {'error': 'Not found.'})
                return
            file = web_root / WEB_ASSETS[path]
            content_type = mimetypes.guess_type(file.name)[0] or 'text/plain'
            if content_type.startswith('text/'):
                content_type += '; charset=utf-8'
            self._send(200, file.read_bytes(), content_type)

        def do_POST(self):
            if not self._local():
                return
            if self.path not in ('/api/generate', '/api/export', '/api/matches'):
                self._send(404, {'error': 'Not found.'})
                return
            try:
                size = int(self.headers.get('Content-Length', '0'))
                limit = 8_500_000 if self.path == '/api/export' else MAX_BODY
                if not 0 < size <= limit:
                    raise ValueError('Request is too large or empty.')
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict):
                    raise ValueError('Expected an object.')
                if self.path == '/api/matches':
                    self._send(200, phrases.lookup(body.get('text')))
                    return
                if self.path == '/api/export':
                    kind, text = body.get('kind'), body.get('text')
                    if kind not in ('poem', 'session') or not isinstance(text, str) or len(text.encode()) > 8_000_000:
                        raise ValueError('Invalid export.')
                    if kind == 'session':
                        parsed = json.loads(text)
                        if not isinstance(parsed, dict) or parsed.get('version') not in (1, 2):
                            raise ValueError('Invalid session export.')
                    extension = 'txt' if kind == 'poem' else 'json'
                    filename = f'{uuid.uuid4().hex}.{extension}'
                    export_root.mkdir(parents=True, exist_ok=True)
                    (export_root / filename).write_text(text, encoding='utf-8')
                    self._send(201, {'url': '/api/exports/' + filename, 'path': '.local/exports/' + filename})
                    return
                result = engine.generate(recipe_id=body.get('recipe', 'modernists'), count=body.get('count', 6),
                                         strategy=body.get('strategy', 'newline'), state_size=body.get('stateSize', 2),
                                         seed=body.get('seed'))
                if body.get('matchPhrases') is True:
                    try:
                        result['phraseMatches'] = [phrases.lookup(line) for line in result['lines']]
                    except (OSError, ValueError, sqlite3.DatabaseError):
                        result['matchMessage'] = 'Phrase matching is unavailable; generated material is still here.'
                self._send(200, result)
            except (ValueError, KeyError, TypeError, UnicodeError) as error:
                self._send(400, {'error': str(error)})
            except OSError:
                self._send(500, {'error': 'A local file could not be read or written. Your poem is unchanged.'})
            except Exception:
                self._send(500, {'error': 'Generation failed. Your poem is unchanged; try another recipe.'})

    return ThreadingHTTPServer(('127.0.0.1', port), Handler)
