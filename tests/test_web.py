import json
import threading
import tempfile
from pathlib import Path
import unittest
from http.client import HTTPConnection
from korpis.web import WEB_ASSETS, make_server
from korpis.pool_build import copy_web_assets
from korpis.corpora import Library


class StubEngine:
    library = Library()
    def generate(self, **kwargs):
        if kwargs['count'] == 100:
            raise ValueError('Too many passages.')
        return {'lines': ['A fixture passage.']}


class WebTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        engine = StubEngine()
        engine.library = Library()
        # Keep exports in a temporary root while serving real web assets through a symlink.
        root = Path(cls.temp.name)
        (root / 'web').symlink_to(engine.library.root / 'web', target_is_directory=True)
        engine.library.root = root
        cls.server = make_server(0, engine)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        cls.temp.cleanup()

    def request(self, method, path, body=None, headers=None):
        connection = HTTPConnection('127.0.0.1', self.server.server_port)
        connection.request(method, path, body, headers or {})
        response = connection.getresponse()
        payload = response.read()
        status = response.status
        connection.close()
        return status, payload

    def test_web_assets_and_catalog(self):
        for path in ['/', '/js/app.js', '/js/session.js', '/js/colors.js', '/js/export.js',
                     '/js/poem.js', '/js/pdf.js', '/styles.css', '/favicon.svg', '/words-bag.svg',
                     '/fonts/departure-mono.woff2']:
            self.assertEqual(self.request('GET', path)[0], 200)
        status, body = self.request('GET', '/api/catalog')
        self.assertEqual(status, 200)
        self.assertEqual(len(json.loads(body)['recipes']), 24)

    def test_sources_history_and_paths_are_not_public(self):
        for path in ['/data/texts/kafka.txt', '/archive/po/models.pkl', '/../README.md', '/.git/config', '/haiku']:
            self.assertEqual(self.request('GET', path)[0], 404)

    def test_public_build_only_copies_web_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'web'
            output = Path(directory) / 'public'
            for name in [*WEB_ASSETS.values(), '.env', 'js/.dev.vars', 'models.pkl']:
                file = source / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text('fixture')
            copy_web_assets(source, output)
            copied = {str(f.relative_to(output)) for f in output.rglob('*') if f.is_file()}
            self.assertEqual(copied, set(WEB_ASSETS.values()))
            (output / '.env').write_text('stale fixture')
            with self.assertRaisesRegex(ValueError, 'Unexpected public asset'):
                copy_web_assets(source, output)

    def test_generate_and_invalid_requests(self):
        self.assertEqual(self.request('POST', '/api/generate', '{}')[0], 200)
        for body in ['{', '[]', '{"count":100}', 'x' * 16385]:
            self.assertEqual(self.request('POST', '/api/generate', body)[0], 400)

    def test_reject_foreign_origins_and_hosts(self):
        self.assertEqual(self.request('POST', '/api/generate', '{}', {'Origin': 'https://example.com'})[0], 403)
        self.assertEqual(self.request('GET', '/api/catalog', headers={'Host': 'example.com'})[0], 403)

    def test_export_preserves_bytes_and_only_exposes_generated_files(self):
        text = 'A moon\n\nwith its own time 🌙'
        status, body = self.request('POST', '/api/export', json.dumps({'kind': 'poem', 'text': text}))
        self.assertEqual(status, 201)
        path = json.loads(body)['url']
        status, body = self.request('GET', path)
        self.assertEqual(status, 200)
        self.assertEqual(body.decode(), text)
        self.assertEqual(self.request('POST', '/api/export', '{"kind":"script","text":"x"}')[0], 400)
        self.assertEqual(self.request('GET', '/api/exports/../../README.md')[0], 404)

    def test_spatial_session_export_preserves_layout(self):
        session = {'version': 2, 'blocks': [{'text': 'a word', 'x': 123.25, 'y': 456.5, 'tone': 11}]}
        text = json.dumps(session)
        status, body = self.request('POST', '/api/export', json.dumps({'kind': 'session', 'text': text}))
        self.assertEqual(status, 201)
        self.assertEqual(self.request('GET', json.loads(body)['url'])[1].decode(), text)

    def test_phrase_api_is_bounded_and_local_only(self):
        status, body = self.request('POST', '/api/matches', json.dumps({'text': 'three small words'}))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)['matches'], [])
        for value in [None, 'x' * 2001, 'word ' * 121]:
            self.assertEqual(self.request('POST', '/api/matches', json.dumps({'text': value}))[0], 400)
        self.assertEqual(self.request('POST', '/api/matches', '{}', {'Origin': 'https://example.com'})[0], 403)
        self.assertEqual(self.request('GET', '/api/matches')[0], 404)
