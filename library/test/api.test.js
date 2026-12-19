// Runs the real app locally, with an empty temporary database and made-up data.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname, wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const dir = mkdtempSync(join(tmpdir(), 'library-test-')), PORT = 18787, base = `http://127.0.0.1:${PORT}`;
let server;

before(async () => {
  execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'library-shared', '--local', '--persist-to', dir], { cwd: root, stdio: 'pipe', env: { ...process.env, CI: '1' } });
  server = spawn(process.execPath, [wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', PORT, '--persist-to', dir, '--var', 'DEV_USER:test@example.com'], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${base}/api/items`)).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}, { timeout: 60_000 });
after(async () => { const gone = new Promise(r => server.once('exit', r)); server.kill(); await gone; rmSync(dir, { recursive: true, force: true }); });

async function api(method, path, body, headers = {}) {
  const raw = body instanceof Uint8Array;
  const res = await fetch(`${base}/api/${path}`, { method, headers, ...(body !== undefined && { body: raw ? body : JSON.stringify(body) }) });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...Array(600).fill(1)]);
const dataUrl = 'data:image/jpeg;base64,' + Buffer.from(JPEG).toString('base64');

test('create, scan, edit, history', async () => {
  const id = crypto.randomUUID();
  const made = await api('POST', 'items', { id, title: 'Testbuch', barcode: 'T00001', externalCode: '3789119520' });
  assert.equal(made.status, 201);
  assert.equal((await api('POST', 'items', { id, title: 'Testbuch', barcode: 'T00001', externalCode: '3789119520' })).data.id, id, 'retry is harmless');
  for (const code of ['t00001', '9783789119521', '3789119520']) assert.equal((await api('GET', `scan?code=${code}`)).data.items[0].id, id, code);
  const edited = await api('PATCH', `items/${id}`, { version: 1, notes: 'Neu' });
  assert.equal(edited.data.notes, 'Neu');
  assert.equal(edited.data.title, 'Testbuch');
  assert.equal(edited.data.version, 2);
  const stale = await api('PATCH', `items/${id}`, { version: 1, notes: 'Veraltet' });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.item.notes, 'Neu');
  const history = (await api('GET', `items/${id}/history`)).data;
  assert.equal(history.length, 1);
  assert.equal(history[0].data.notes, '');
});

test('simultaneous edits: exactly one wins', async () => {
  const id = crypto.randomUUID();
  await api('POST', 'items', { id, title: 'Gleichzeitig' });
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => api('PATCH', `items/${id}`, { version: 1, notes: `n${i}` })));
  assert.equal(all.filter(r => r.status === 200).length, 1);
  assert.equal(all.filter(r => r.status === 409).length, 7);
  assert.equal((await api('GET', `items/${id}/history`)).data.length, 1);
});

test('inventory numbers are unique', async () => {
  await api('POST', 'items', { id: 'u1', title: 'Erstes', barcode: 'T00002' });
  const second = await api('POST', 'items', { id: 'u2', title: 'Zweites', barcode: 't00002' });
  assert.equal(second.data.error, 'barcode_used');
  assert.equal(second.data.other.title, 'Erstes');
});

test('delete and restore', async () => {
  await api('POST', 'items', { id: 'd1', title: 'Weg', barcode: 'T00003' });
  assert.equal((await api('DELETE', 'items/d1')).status, 400);
  assert.equal((await api('DELETE', 'items/d1?version=1')).status, 200);
  assert.equal((await api('GET', 'scan?code=T00003')).data.items.length, 0);
  assert.equal((await api('GET', 'items/d1')).status, 404);
  assert.equal((await api('POST', 'items/d1/restore')).status, 200);
  assert.equal((await api('GET', 'scan?code=T00003')).data.items.length, 1);
});

test('shelf scan and search', async () => {
  await api('POST', 'items', { id: 's1', title: '100% Käse', location: 'R99', shelf: 'R99F01' });
  const full = (await api('GET', 'scan?code=r99f01')).data;
  assert.equal(full.kind, 'shelf');
  assert.deepEqual(full.target, { location: 'R99', shelf: 'R99F01' });
  assert.equal(full.items[0].id, 's1');
  assert.equal((await api('GET', 'scan?code=R99')).data.total, 1);
  assert.equal((await api('GET', 'items?q=100%25%20R99')).data.total, 1);
  assert.equal((await api('GET', 'items?q=1%25%25%25K')).data.total, 0, '% is not a wildcard');
});

test('long search words work', async () => {
  await api('POST', 'items', { id: 'l1', title: 'ä'.repeat(60) });
  assert.equal((await api('GET', `items?q=${encodeURIComponent('ä'.repeat(60))}`)).data.total, 1);
  assert.equal((await api('GET', `items?q=${encodeURIComponent('%_'.repeat(40))}`)).status, 200);
});

test('smartphone filters', async () => {
  await api('POST', 'items', { id: 'f1', title: 'Öl', genre: 'Kunst', category: 'Volkskunst' });
  assert.equal((await api('GET', 'items?genre=Kunst&category=Volkskunst')).data.total, 1);
  assert.equal((await api('GET', 'items?q=oel')).data.total, 1);
  await api('PATCH', 'items/f1', { version: 1, title: 'Wasser' });
  assert.equal((await api('GET', 'items?q=oel')).data.total, 0);
  assert.equal((await api('GET', 'items?place=none&genre=Kunst')).data.total, 1);
  assert.ok((await api('GET', 'facets')).data.genre.some(g => g.value === 'Kunst' && g.n === 1));
  assert.equal((await api('GET', 'lookup?code=abc')).data.error, 'not_an_isbn');
});

test('sorting and favourites', async () => {
  const rows = [['q1', 'Zebra', 'Ken Follett', 'R14F03', '1990', '5'], ['q2', 'Ärger', 'Anna Zorn', 'R2F10', '', ''], ['q3', 'Apfel', '', '', '2020', '3'], ['q4', 'Bär', 'Max Adam, B. C', 'R2F9', '2001', '5']];
  for (const [id, title, author, shelf, year, rating] of rows) await api('POST', 'items', { id, title, author, shelf, year, rating, genre: 'Sortiertest' });
  const order = async q => (await api('GET', `items?genre=Sortiertest&${q}`)).data.items.map(i => i.id).join(' ');
  assert.equal(await order('sort=title'), 'q3 q2 q4 q1');
  assert.equal(await order('sort=title&dir=desc'), 'q1 q4 q2 q3');
  assert.equal(await order('sort=author'), 'q4 q1 q2 q3');
  assert.equal(await order('sort=author&dir=desc'), 'q2 q1 q4 q3', 'empty stays last');
  assert.equal(await order('sort=place'), 'q4 q2 q1 q3', 'R2 before R14');
  assert.equal(await order('sort=year'), 'q3 q4 q1 q2');
  assert.equal(await order('sort=year&dir=asc'), 'q1 q4 q3 q2');
  assert.equal(await order('sort=title&rating=5'), 'q4 q1');
  await api('PATCH', 'items/q1', { version: 1, title: 'Aal' });
  assert.equal(await order('sort=title'), 'q1 q3 q2 q4', 'sorting follows changes');
  assert.equal((await api('GET', 'items?sort=title;DROP&dir=x')).status, 200);
});

test('games played through', async () => {
  await api('POST', 'items', { id: 'g1', title: 'Spiel A', category: 'Spiel' });
  await api('POST', 'items', { id: 'g2', title: 'Spiel B', category: 'Spiel', completed: '1' });
  const ids = async q => (await api('GET', `items?category=Spiel&sort=title&${q}`)).data.items.map(i => i.id);
  assert.deepEqual(await ids('completed=1'), ['g2']);
  assert.deepEqual(await ids('completed=0'), ['g1']);
  await api('PATCH', 'items/g1', { version: 1, completed: '1' });
  assert.deepEqual(await ids('completed=0'), []);
  assert.equal((await api('PATCH', 'items/g1', { version: 2, completed: 'ja' })).status, 400);
});

test('folk art: fields, search, sorting, series', async () => {
  const add = (id, f) => api('POST', 'items', { id, category: 'Volkskunst', genre: 'Folktest', ...f });
  await add('v1', { title: 'Engel mit Geige', kind: 'Engel', author: 'Wendt & Kühn', year: 'um 1920', series: 'Engelorchester', volume: '10', originalBox: '1', seasonPlace: 'Wohnzimmer' });
  await add('v2', { title: 'Engel mit Harfe', kind: 'Engel', author: 'Anton Zeller', year: '1975', series: 'Engelorchester', volume: '2' });
  const ids = async q => (await api('GET', `items?genre=Folktest&${q}`)).data.items.map(i => i.id).join(' ');
  assert.equal(await ids('kind=Engel&series=Engelorchester&sort=series'), 'v2 v1');
  assert.equal(await ids('sort=year'), 'v2 v1');
  assert.equal(await ids('sort=author'), 'v2 v1', 'workshops sort by their whole name');
  assert.equal(await ids('q=wohnzimmer'), 'v1');
  assert.ok((await api('GET', 'facets')).data.series.some(s => s.value === 'Engelorchester' && s.n === 2));
  assert.equal((await add('v3', { title: 'x', certificate: 'ja' })).status, 400);
});

test('rooms', async () => {
  const add = (id, f) => api('POST', 'items', { id, title: id, genre: 'Raumtest', ...f });
  await add('r1', { location: 'R77', shelf: 'R77F01' }); await add('r2', { location: 'r77' }); await add('r3', { room: 'Küche' }); await add('r4', { location: 'R78' }); await add('r5', {});
  const ids = async q => (await api('GET', `items?genre=Raumtest&${q}`)).data.items.map(i => i.id).join(' ');
  await api('PUT', 'places', { code: 'R77', room: 'Wohnzimmer' });
  assert.equal(await ids('room=Wohnzimmer&sort=title'), 'r1 r2');
  assert.equal(await ids('q=wohnz&sort=title'), 'r1 r2');
  assert.equal(await ids('q=kueche'), 'r3');
  assert.equal(await ids('sort=place'), 'r3 r2 r1 r4 r5');
  assert.equal(await ids('place=none'), 'r5');
  assert.equal((await api('PATCH', 'items/r1', { version: 1, notes: 'x' })).data.room, 'Wohnzimmer');
  assert.equal((await api('GET', 'scan?code=R77F01')).data.items[0].room, 'Wohnzimmer');
  await api('PUT', 'places', { code: 'r77', room: 'Flur', onlyNew: true });
  assert.equal((await api('GET', 'items/r1')).data.room, 'Wohnzimmer', 'onlyNew keeps it');
  const { data } = await api('PUT', 'places', { code: 'R77', room: 'küche' });
  assert.deepEqual(data.places.find(p => p.code === 'R77'), { code: 'R77', room: 'Küche', n: 2 });
  assert.equal(await ids('room=K%C3%BCche&sort=title'), 'r1 r2 r3');
  assert.ok((await api('GET', 'facets')).data.places.some(p => p.room === 'Küche' && p.shelf === 'R77F01' && p.n === 1));
  await api('PUT', 'places', { code: 'R77', room: '' });
  assert.equal((await api('GET', 'items/r1')).data.room, '');
  assert.equal((await api('PUT', 'places', { code: '', room: 'x' })).status, 400);
});

test('several photos', async () => {
  await api('POST', 'items', { id: 'mp', title: 'Viele Fotos' });
  let i = (await api('PUT', 'items/mp/photo?version=1', JPEG)).data;
  for (let n = 0; n < 8; n++) i = (await api('PUT', `items/mp/photos?version=${i.version}`, JPEG)).data;
  assert.equal(i.photos.length, 8);
  assert.equal((await api('PUT', `items/mp/photos?version=${i.version}`, JPEG)).data.error, 'too_many_photos');
  assert.equal((await api('PUT', 'items/mp/photos?version=1', JPEG)).status, 409);
  assert.equal((await fetch(base + i.photos[3])).headers.get('content-type'), 'image/jpeg');
  const name = i.photos[0].split('/').pop();
  i = (await api('DELETE', `items/mp/photos/${name}?version=${i.version}`)).data;
  assert.equal(i.photos.length, 7);
  assert.equal((await fetch(`${base}/api/items/mp/photo/${name}`)).status, 404);
  const back = { id: 'mp2', title: 'Zurück', image: dataUrl, images: [dataUrl, dataUrl], kind: 'Engel' };
  assert.equal((await api('POST', 'import', { items: [back] })).data.results[0].result, 'added');
  const restored = (await api('GET', 'items/mp2')).data;
  assert.deepEqual([restored.photos.length, restored.kind], [2, 'Engel']);
});

test('photos', async () => {
  await api('POST', 'items', { id: 'p1', title: 'Mit Foto' });
  assert.equal((await api('PUT', 'items/p1/photo?version=1', new TextEncoder().encode('<svg onload=alert(1)>'))).status, 415);
  const { data } = await api('PUT', 'items/p1/photo?version=1', JPEG);
  const res = await fetch(base + data.photo);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), JPEG);
});

test('photo origin and removal', async () => {
  const p = (await api('GET', 'items/p1')).data;
  assert.equal(p.photoSource, 'own');
  const gone = (await api('DELETE', `items/p1/photo?version=${p.version}`)).data;
  assert.deepEqual([gone.photo, gone.photoSource], ['', '']);
});

test('keys are stored but never sent back', async () => {
  assert.equal((await api('GET', 'search?category=Film&title=Test')).data.error, 'no_key');
  const res = await api('PUT', 'settings', { omdb: 'geheim123' });
  assert.deepEqual(res.data, { tmdb: false, omdb: true, igdb_client: false, igdb_token: false });
  assert.ok(!JSON.stringify((await api('GET', 'settings')).data).includes('geheim'));
  assert.equal((await api('PUT', 'settings', { other: 'x' })).status, 400);
});

test('the scanner list finds codes, the phone search does not', async () => {
  assert.equal((await api('GET', 'items?q=t00001&codes=1')).data.total, 1);
  assert.equal((await api('GET', 'items?q=t00001')).data.total, 0);
});

test('import never overwrites', async () => {
  const old = { id: 1700000000001, title: 'Altes Buch', barcode: 'OHNE-ID', category: 'Buch', externalCode: '9780000000002', image: dataUrl, notes: 'original' };
  const first = (await api('POST', 'import', { items: [old] })).data.results[0];
  assert.deepEqual([first.result, first.photo], ['added', 'copied']);
  assert.equal((await api('POST', 'import', { items: [old] })).data.results[0].result, 'unchanged');
  await api('PATCH', `items/${old.id}`, { version: 1, notes: 'am Scanner geändert' });
  const again = (await api('POST', 'import', { items: [{ ...old, title: 'Anders' }] })).data.results[0];
  assert.equal(again.result, 'different');
  assert.deepEqual(again.different, ['title', 'notes']);
  const now = (await api('GET', `items/${old.id}`)).data;
  assert.deepEqual([now.title, now.notes], ['Altes Buch', 'am Scanner geändert']);
  await api('DELETE', `items/${old.id}?version=2`);
  assert.equal((await api('POST', 'import', { items: [old] })).data.results[0].result, 'deleted');
});

test('import reports problems and keeps going', async () => {
  const { results } = (await api('POST', 'import', { items: [{ title: 'Ohne Nummer' }, { id: 2, title: 'Kaputtes Foto', image: 'data:image/jpeg;base64,AAAA' },
    { id: 3, title: 'Zwilling A', externalCode: '4006381333931' }, { id: 4, title: 'Zwilling B', externalCode: '4006381333931' }, { id: 5, image: 'https://unknown.example.com/a.jpg' }] })).data;
  assert.deepEqual(results.map(r => r.result), ['invalid', 'added', 'added', 'added', 'added']);
  assert.equal(results[1].photo, 'failed');
  assert.equal(results[3].sameCodeAs, 'Zwilling A');
  assert.equal(results[4].photo, 'link');
  assert.equal((await api('GET', 'scan?code=4006381333931')).data.items.length, 2);
});

test('rejects bad input', async () => {
  assert.equal((await api('POST', 'items', { id: 'x1', title: 'x', photoKey: 'a' })).data.error, 'unknown_field');
  assert.equal((await api('POST', 'items', { id: 'x1', title: 5 })).status, 400);
  assert.equal((await api('POST', 'items', { id: 'x1' })).data.error, 'empty_item');
  assert.equal((await api('POST', 'items', { id: '../x', title: 'x' })).status, 400);
  assert.equal((await api('POST', 'items', { id: 'x1', title: 'x' }, { origin: 'https://evil.example.com' })).status, 403);
  assert.equal((await fetch(`${base}/`)).headers.get('content-security-policy').includes("default-src 'self'"), true);
});

test('the same thing is not recorded twice by accident', async () => {
  const first = { id: 'same1', title: 'Doppelt', externalCode: '9783423620000' };
  assert.equal((await api('POST', 'items', first)).status, 201);
  const again = { id: 'same2', title: 'Doppelt', externalCode: '3-423-62000-5' };
  const refused = await api('POST', 'items', again);
  assert.equal(refused.status, 409);
  assert.equal(refused.data.error, 'already_there');
  assert.equal(refused.data.other.title, 'Doppelt');
  assert.equal((await api('POST', 'items', { ...again, allowSame: true })).status, 201, 'boxed sets share one ISBN');
  await api('POST', 'items', { id: 'same3', title: 'Ohne Nummer', author: 'A' });
  assert.equal((await api('POST', 'items', { id: 'same4', title: 'ohne nummer', author: 'a' })).data.error, 'already_there');
  assert.equal((await api('POST', 'items', { id: 'same5', title: 'Ohne Nummer', author: 'B' })).status, 201);
  assert.equal((await api('PATCH', 'items/same5', { version: 1, externalCode: '9783423620000' })).data.error, 'already_there');
  assert.equal((await api('PATCH', 'items/same1', { version: 1, notes: 'x' })).status, 200);
  for (const id of ['same6', 'same7']) assert.equal((await api('POST', 'items', { id, title: 'Engel', category: 'Volkskunst' })).status, 201);
});

test('number of copies', async () => {
  assert.equal((await api('POST', 'items', { id: 'copies1', title: 'Zweimal da', copies: '2' })).data.copies, '2');
  assert.equal((await api('PATCH', 'items/copies1', { version: 1, copies: '1' })).data.copies, '');
  for (const copies of ['0', '-1', 'zwei']) assert.equal((await api('PATCH', 'items/copies1', { version: 2, copies })).status, 400, copies);
});

test('a cover from the web does not delay saving', async () => {
  const ok = await api('POST', 'items', { id: 'cover1', title: 'Mit Cover', cover: 'https://covers.openlibrary.org/b/id/5-L.jpg' });
  assert.equal(ok.data.photoSource, 'web');
  const bad = await api('POST', 'items', { id: 'cover2', title: 'Fremdes Cover', cover: 'https://evil.example.com/a.jpg' });
  assert.equal(bad.status, 201);
  assert.equal(bad.data.photo, '');
});

test('changes to many entries, with undo', async () => {
  const ids = ['b1', 'b2', 'b3'];
  for (const id of ids) await api('POST', 'items', { id, title: `Masse ${id}`, author: id, genre: id === 'b2' ? 'Sachbuch; Humor' : '', room: 'Boden' });
  assert.equal((await api('GET', 'items/b2')).data.genre, 'Sachbuch, Humor');
  const batch = crypto.randomUUID();
  const send = change => api('POST', 'bulk', { batch, label: 'Test', ids, change });
  assert.deepEqual((await send({ add: { genre: ['Kochbuch'] }, remove: { genre: ['sachbuch'] } })).data, { changed: 3, same: 0 });
  assert.equal((await api('GET', 'items/b2')).data.genre, 'Humor, Kochbuch');
  assert.equal((await api('GET', 'items?genre=Kochbuch')).data.total, 3);
  assert.equal((await api('GET', 'items?genre=Koch')).data.total, 0, 'whole genres only');
  assert.equal((await api('GET', 'items?q=kochbuch')).data.total, 3, 'search text follows');
  assert.deepEqual((await api('GET', 'items?genre=Kochbuch&ids=1')).data.ids, ids);
  assert.deepEqual((await send({ add: { genre: ['Kochbuch'] } })).data, { changed: 0, same: 3 });
  // An entry edited since then keeps its state.
  await api('PATCH', 'items/b3', { version: 2, notes: 'später' });
  const seen = (await api('GET', 'overview')).data;
  assert.equal(seen.bulk.find(b => b.id === batch).undoable, 2);
  assert.ok(seen.genres.some(g => g.genre === 'Humor' && g.category === 'Buch'));
  assert.deepEqual((await api('POST', 'undo', { batch })).data, { undone: 2, left: 0 });
  assert.equal((await api('GET', 'items/b2')).data.genre, 'Sachbuch, Humor');
  assert.equal((await api('GET', 'items/b3')).data.genre, 'Kochbuch');
  assert.equal((await api('GET', 'items?q=kochbuch')).data.total, 1);
  assert.equal((await api('GET', 'items/b1/history')).data.length, 2);
});

test('changes to many entries: places and limits', async () => {
  await api('PUT', 'places', { code: 'R77', room: 'Dachboden' });
  const bulk = (ids, change) => api('POST', 'bulk', { batch: crypto.randomUUID(), label: 'x', ids, change });
  await bulk(['b1'], { set: { location: 'R77', shelf: 'R77F01', room: 'Keller' } });
  const moved = (await api('GET', 'items/b1')).data;
  assert.deepEqual([moved.room, moved.location, moved.shelf], ['Dachboden', 'R77', 'R77F01']);
  for (const change of [{ set: { title: 'x' } }, { set: { status: 'Verliehen' } }, { set: { status: 'x' } }, { add: { title: ['x'] } }]) assert.equal((await bulk(['b1'], change)).status, 400);
  assert.equal((await bulk(Array(51).fill('b1'), {})).status, 400);
  const many = Array.from({ length: 50 }, (_, i) => `many${i}`);
  await Promise.all(many.map(id => api('POST', 'items', { id, title: id, description: 'ä'.repeat(5000) })));
  assert.equal((await bulk(many, { set: { series: 'Viele' } })).data.changed, 50);
});

test('what is missing, and the trash', async () => {
  await api('POST', 'items', { id: 'miss1', title: 'Fehlt etwas' });
  const { categories } = (await api('GET', 'overview')).data, books = categories.find(c => c.category === 'Buch');
  for (const what of ['place', 'genre', 'author', 'language', 'photo']) assert.equal((await api('GET', `items?missing=${what}&category=Buch`)).data.total, books[what], what);
  await api('DELETE', 'items/miss1?version=1');
  assert.ok((await api('GET', 'items?trash=1')).data.items.some(i => i.id === 'miss1'));
  await api('POST', 'items/miss1/restore');
  assert.ok(!(await api('GET', 'items?trash=1')).data.items.some(i => i.id === 'miss1'));
});
