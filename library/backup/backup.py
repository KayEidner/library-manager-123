#!/usr/bin/env python3
"""Copies the whole library out of Cloudflare into a folder. Only reads; needs nothing but Python 3.

  backup.py save FOLDER            entries (also deleted ones), shelves, history and all photos
  backup.py restore-file FOLDER    builds FOLDER/restore.json, which the app's import page accepts

Needs CF_ACCOUNT_ID, CF_API_TOKEN (read access to D1 and Workers KV), CF_DATABASE_ID and CF_KV_ID.
The table "settings" is left out on purpose: it contains the keys of the film database.
"""
import base64, json, os, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

API = os.environ.get('CF_API', 'https://api.cloudflare.com/client/v4')


def request(path, body=None):
    url = f"{API}/accounts/{os.environ['CF_ACCOUNT_ID']}/{path}"
    for attempt in range(5):
        req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers={
            'authorization': f"Bearer {os.environ['CF_API_TOKEN']}", 'content-type': 'application/json', 'user-agent': 'library-backup'})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                return res.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or attempt == 4:
                raise
        except OSError:
            if attempt == 4:
                raise
        time.sleep(float(os.environ.get('BACKUP_PAUSE', 5)) * 2 ** attempt)


def rows(table, key, last=None):
    """All rows after "last", some at a time."""
    out = []
    while True:
        where, params = ('', []) if last is None else (f'WHERE {key} > ?', [last])
        answer = json.loads(request(f"d1/database/{os.environ['CF_DATABASE_ID']}/query",
                                    {'sql': f'SELECT * FROM {table} {where} ORDER BY {key} LIMIT 300', 'params': params}))
        if not answer.get('success'):
            raise RuntimeError(f'{table}: {answer.get("errors")}')
        page = answer['result'][0]['results']
        out += page
        if len(page) < 300:
            return out
        last = page[-1][key]


def write(path, data):
    """Either the whole new file or the old one, never half of it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + '.part')
    part.write_bytes(data)
    part.replace(path)


def read_lines(path):
    return [json.loads(line) for line in path.read_text('utf-8').splitlines()] if path.exists() else []


def save_history(folder):
    """The history only ever grows, so only what is new is fetched. Small files, because GitHub refuses files over 100 MB."""
    files = sorted((folder / 'history').glob('*.jsonl'))
    last = read_lines(files[-1])[-1]['id'] if files else 0
    new = rows('history', 'id', last)
    for part in sorted({r['id'] // 1000 for r in new}):
        file = folder / 'history' / f'{part:06}.jsonl'
        write_lines(file, read_lines(file) + [r for r in new if r['id'] // 1000 == part])


def write_lines(path, content):
    # One entry per line, so that the differences between two backups stay readable.
    write(path, ''.join(json.dumps(r, ensure_ascii=False, sort_keys=True) + '\n' for r in content).encode())


def photo_keys(item):
    return [k for k in [item['photoKey'], *json.loads(item['morePhotos'] or '[]')] if k]


def photo_file(folder, key):
    if not all(part.replace('-', '').replace('_', '').isalnum() for part in key.split('/')):
        raise ValueError(f'unexpected photo name {key!r}')
    return folder / 'photos' / key


def save(folder):
    before = sum(1 for i in read_lines(folder / 'items.jsonl') if not i['deletedAt'])
    items, places = rows('items', 'id'), rows('places', 'code')
    live = sum(1 for i in items if not i['deletedAt'])
    if not items:
        sys.exit('The library is empty. The last backup was left as it is.')
    new = missing = 0
    for key in sorted({k for i in items for k in photo_keys(i)}):
        file = photo_file(folder, key)
        if file.exists():
            continue
        try:
            write(file, request(f"storage/kv/namespaces/{os.environ['CF_KV_ID']}/values/{urllib.parse.quote(key, safe='')}"))
            new += 1
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            missing += 1
            print(f'Photo not found: {key}')
    write_lines(folder / 'items.jsonl', items)
    write_lines(folder / 'places.jsonl', places)
    save_history(folder)
    print(f'{live} entries, {len(items) - live} in the trash, {new} new photos')
    # The backup is complete, but somebody should look at it. A failed run sends an e-mail.
    if missing:
        sys.exit(f'{missing} photos are missing in the library.')
    if live < before * 0.8:
        sys.exit(f'Only {live} entries are left of {before}. Earlier backups still contain the others.')


def restore_file(folder):
    out = []
    places = {p['code']: p['room'] for p in read_lines(folder / 'places.jsonl')}

    def picture(key):
        data = photo_file(folder, key).read_bytes()
        kind = 'png' if data[:4] == b'\x89PNG' else 'webp' if data[:4] == b'RIFF' else 'jpeg'
        return f'data:image/{kind};base64,{base64.b64encode(data).decode()}'

    for item in read_lines(folder / 'items.jsonl'):
        if item['deletedAt']:
            continue
        own = {k: v for k, v in item.items() if isinstance(v, str) and not k.startswith('sort') and k not in
               ('barcodeKey', 'codeKey', 'photoKey', 'photoUrl', 'morePhotos', 'search', 'createdAt', 'updatedAt', 'updatedBy')}
        own['room'] = places.get(item['location'].upper(), item['room'])
        own['image'] = picture(item['photoKey']) if item['photoKey'] else item['photoUrl']
        more = [picture(k) for k in json.loads(item['morePhotos'] or '[]')]
        out.append({**own, **({'images': more} if more else {})})
    write(folder / 'restore.json', json.dumps(out, ensure_ascii=False).encode())
    print(f'{len(out)} entries in {folder / "restore.json"}')


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('save', 'restore-file'):
        sys.exit(__doc__)
    (save if sys.argv[1] == 'save' else restore_file)(Path(sys.argv[2]))
