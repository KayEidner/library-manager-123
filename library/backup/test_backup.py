"""python3 backup/test_backup.py – runs the backup against a small stand-in for Cloudflare."""
import json, os, subprocess, sys, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import unquote

JPEG = b'\xff\xd8\xff' + b'x' * 600


def item(n, **more):
    return {'id': f'i{n:04}', 'title': f'Büch {n}', 'location': 'r14', 'room': '', 'photoKey': '', 'photoUrl': '', 'morePhotos': '[]', 'deletedAt': None, 'version': 1, 'search': 'x', 'sortTitle': 'x', **more}


class Cloud(BaseHTTPRequestHandler):
    tables, photos, asked, trouble = {}, {}, [], 0

    def log_message(self, *_): pass

    def answer(self, code, body):
        self.send_response(code); self.end_headers(); self.wfile.write(body)

    def do_POST(self):
        assert self.headers['authorization'] == 'Bearer secret'
        if Cloud.trouble:
            Cloud.trouble -= 1
            return self.answer(503, b'')
        q = json.loads(self.rfile.read(int(self.headers['content-length'])))
        name = q['sql'].split()[3]
        key = {'places': 'code'}.get(name, 'id')
        found = [r for r in Cloud.tables[name] if not q['params'] or r[key] > q['params'][0]][:300]
        self.answer(200, json.dumps({'success': True, 'result': [{'results': found}]}).encode())

    def do_GET(self):
        key = unquote(self.path.split('/values/')[1])
        Cloud.asked.append(key)
        self.answer(200, Cloud.photos[key]) if key in Cloud.photos else self.answer(404, b'')


class Backup(unittest.TestCase):
    def test_all(self):
        server = HTTPServer(('127.0.0.1', 0), Cloud)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        folder = Path(tempfile.mkdtemp())
        env = {**os.environ, 'CF_API': f'http://127.0.0.1:{server.server_port}', 'CF_ACCOUNT_ID': 'a', 'CF_API_TOKEN': 'secret', 'CF_DATABASE_ID': 'd', 'CF_KV_ID': 'k', 'BACKUP_PAUSE': '0'}
        run = lambda what: subprocess.run([sys.executable, str(Path(__file__).with_name('backup.py')), what, str(folder)], env=env, capture_output=True, text=True)
        Cloud.tables = {'items': [item(n) for n in range(650)] + [item(700, photoKey='i0700/p1', morePhotos='["i0700/p2"]'), item(701, deletedAt='2026')],
                        'places': [{'code': 'R14', 'room': 'Flur'}], 'history': [{'id': n, 'data': '{}'} for n in range(1, 1302)]}
        Cloud.photos = {'i0700/p1': JPEG, 'i0700/p2': b'\x89PNG' + b'y' * 600}
        Cloud.trouble = 2
        first = run('save')
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertIn('651 entries, 1 in the trash, 2 new photos', first.stdout)
        history = lambda: [json.loads(l)['id'] for f in sorted((folder / 'history').iterdir()) for l in f.read_text().splitlines()]
        self.assertEqual(history(), list(range(1, 1302)))
        Cloud.tables['history'] += [{'id': n, 'data': '{}'} for n in range(1302, 2005)]
        self.assertEqual((folder / 'photos/i0700/p1').read_bytes(), JPEG)
        asked = len(Cloud.asked)
        self.assertEqual(run('save').returncode, 0)
        self.assertEqual(len(Cloud.asked), asked, 'photos are fetched only once')
        self.assertEqual(history(), list(range(1, 2005)))
        self.assertEqual(run('restore-file').returncode, 0)
        back = json.loads((folder / 'restore.json').read_text())
        self.assertEqual((len(back), back[0]['room'], back[0]['title']), (651, 'Flur', 'Büch 0'))
        self.assertTrue(back[-1]['image'].startswith('data:image/jpeg;base64,') and back[-1]['images'][0].startswith('data:image/png'))
        # Trouble is reported, and an empty library never replaces a backup.
        Cloud.tables['items'] = Cloud.tables['items'][:100]
        lost = run('save')
        self.assertIn('Only 100 entries are left of 651', lost.stderr)
        self.assertEqual(lost.returncode, 1)
        Cloud.tables['items'] = []
        self.assertEqual(run('save').returncode, 1)
        self.assertEqual(len((folder / 'items.jsonl').read_text().splitlines()), 100)


if __name__ == '__main__':
    unittest.main()
