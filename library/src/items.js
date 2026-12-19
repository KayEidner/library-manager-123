import { HttpError } from './http.js';
import { cleanList, derived, fold, searchText } from './text.js';
import { barcodeKey, codeKey, parseShelf } from './codes.js';

export const FIELDS = ['barcode', 'category', 'externalCode', 'title', 'subtitle', 'author', 'publisher', 'year',
  'edition', 'tags', 'genre', 'pages', 'language', 'description', 'location', 'shelf', 'format', 'status', 'loanedTo',
  'loanedDate', 'condition', 'estimatedValue', 'rating', 'notes', 'date', 'completed',
  'acquiredDate', 'acquiredFrom', 'acquiredPrice', 'series', 'volume', 'platform', 'completeness', 'players', 'ageRating',
  'kind', 'seasons', 'runtime', 'model', 'era', 'finish', 'height', 'limited', 'coneSize',
  'lighting', 'tiers', 'melody', 'season', 'seasonPlace', 'originalBox', 'certificate', 'damage', 'valueDate', 'room', 'copies'];
export const FLAGS = ['completed', 'originalBox', 'certificate'];
export const MAX_MORE_PHOTOS = 8;
const CATEGORIES = ['Buch', 'Spiel', 'Film', 'Volkskunst', 'Sonstiges'];
const STATUSES = ['Vorhanden', 'Verliehen', 'Wunschliste', 'Aussortiert'];
const COLUMNS = ['id', ...FIELDS, 'barcodeKey', 'codeKey', 'photoKey', 'photoUrl', 'morePhotos', 'search', 'sortTitle', 'sortAuthor', 'sortPlace', 'sortYear', 'sortSeries', 'version', 'createdAt', 'updatedAt', 'updatedBy'];

export const validId = id => /^[\w-]{1,64}$/.test(id);

/** What can be missing, and for which entries that matters. */
const HERE = "status NOT IN ('Wunschliste', 'Aussortiert')";
export const MISSING = {
  place: `location = '' AND shelf = '' AND placeRoom = '' AND ${HERE}`,
  genre: "category IN ('Buch', 'Film', 'Spiel') AND genre = ''",
  author: "category = 'Buch' AND author = ''",
  language: "category = 'Buch' AND language = ''",
  photo: "photoKey = '' AND photoUrl = ''",
};

/** What the app sees. */
export function present(row) {
  const { barcodeKey: _b, codeKey: _c, search: _s, sortTitle: _t, sortAuthor: _a, sortPlace: _p, sortYear: _y, sortSeries: _r, photoKey, photoUrl, morePhotos, placeRoom, ...item } = row;
  item.photoSource = photoUrl ? 'web' : photoKey ? 'own' : '';
  item.photo = photoKey ? `/api/items/${row.id}/photo?v=${photoKey.split('/')[1]}` : photoUrl;
  item.room = placeRoom;
  // Further photos, besides the main one.
  item.photos = photoKeys({ morePhotos }).map(k => `/api/items/${row.id}/photo/${k.split('/')[1]}`);
  return item;
}

export const photoKeys = row => JSON.parse(row.morePhotos || '[]');

const selection = (db, id) => db.prepare('SELECT * FROM shown WHERE id = ?').bind(id);
export const getRow = (db, id) => selection(db, id).first();

async function getLive(db, id) {
  const row = await getRow(db, id);
  if (!row || row.deletedAt) throw new HttpError(404, 'not_found');
  return row;
}

export function cleanFields(input) {
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (!FIELDS.includes(k)) throw new HttpError(400, 'unknown_field', { field: k });
    if (typeof v !== 'string' || v.length > 20_000) throw new HttpError(400, 'invalid_field', { field: k });
    out[k] = v.trim();
  }
  if ('category' in out && !CATEGORIES.includes(out.category)) throw new HttpError(400, 'invalid_field', { field: 'category' });
  if ('status' in out && !STATUSES.includes(out.status)) throw new HttpError(400, 'invalid_field', { field: 'status' });
  if (out.copies === '1') out.copies = '';
  if (out.copies && !/^[1-9]\d{0,2}$/.test(out.copies)) throw new HttpError(400, 'invalid_field', { field: 'copies' });
  for (const f of FLAGS) if (f in out && !['', '1'].includes(out[f])) throw new HttpError(400, 'invalid_field', { field: f });
  return out;
}

export const withKeys = f => ({
  ...f,
  ...(f.genre && { genre: cleanList(f.genre) }),
  ...('barcode' in f && { barcodeKey: barcodeKey(f.barcode) }),
  ...('externalCode' in f && { codeKey: codeKey(f.externalCode) }),
});

async function checkBarcodeFree(db, fields, id) {
  if (!fields.barcodeKey) return;
  const other = await db.prepare('SELECT id, title FROM items WHERE barcodeKey = ? AND id <> ? AND deletedAt IS NULL')
    .bind(fields.barcodeKey, id).first();
  if (other) throw new HttpError(409, 'barcode_used', { other });
}

/** The same code, or without a code the same title, is most likely the same thing. The app asks before it sends allowSame. */
async function checkNotTwice(db, item, id) {
  const { results } = item.codeKey
    ? await db.prepare('SELECT id, title FROM items WHERE codeKey = ? AND id <> ? AND deletedAt IS NULL LIMIT 1').bind(item.codeKey, id).all()
    : ['Buch', 'Film', 'Spiel'].includes(item.category) && item.title && item.title !== 'Unbenanntes Objekt'
      ? await db.prepare(`SELECT id, title FROM items WHERE sortTitle = ? AND id <> ? AND deletedAt IS NULL AND category = ?
          AND author = ? COLLATE NOCASE AND subtitle = ? COLLATE NOCASE AND volume = ? AND platform = ? LIMIT 1`)
        .bind(derived(item).sortTitle, id, item.category, item.author ?? '', item.subtitle ?? '', item.volume ?? '', item.platform ?? '').all()
      : { results: [] };
  if (results.length) throw new HttpError(409, 'already_there', { other: results[0] });
}

/** Inserts a row unless the id exists. */
function insertion(db, id, fields, extra, user) {
  const now = new Date().toISOString();
  const row = { photoKey: '', photoUrl: '', morePhotos: '[]', ...Object.fromEntries(FIELDS.map(f => [f, ''])), ...withKeys(fields), ...extra };
  row.barcodeKey ??= ''; row.codeKey ??= '';
  Object.assign(row, { id, ...derived(row), version: 1, createdAt: now, updatedAt: now, updatedBy: user });
  return db.prepare(`INSERT INTO items (${COLUMNS}) VALUES (${COLUMNS.map(() => '?')}) ON CONFLICT(id) DO NOTHING`).bind(...COLUMNS.map(c => row[c]));
}
/** Returns true if the row was inserted. */
export const insertRow = async (...args) => (await insertion(...args).run()).meta.changes > 0;

/** Saves the old state to the history and applies the change, only if nobody else changed the entry meanwhile. */
async function change(db, row, set, user) {
  const now = new Date().toISOString();
  const cols = { ...set, ...derived({ ...row, ...set }), updatedAt: now, updatedBy: user };
  const names = Object.keys(cols);
  // One trip to the database for everything, including the new state.
  const [, res, { results: [fresh] }] = await db.batch([
    db.prepare('INSERT INTO history (itemId, version, data, changedAt, changedBy) SELECT id, version, ?, ?, ? FROM items WHERE id = ? AND version = ?')
      .bind(JSON.stringify(row), now, user, row.id, row.version),
    db.prepare(`UPDATE items SET ${names.map(n => `${n} = ?`)}, version = version + 1 WHERE id = ? AND version = ?`)
      .bind(...names.map(n => cols[n]), row.id, row.version),
    selection(db, row.id),
  ]);
  if (!res.meta.changes) throw new HttpError(409, 'changed_elsewhere', { item: present(fresh) });
  return present(fresh);
}

function checkVersion(row, version) {
  if (!Number.isInteger(version)) throw new HttpError(400, 'version_required');
  if (row.version !== version) throw new HttpError(409, 'changed_elsewhere', { item: present(row) });
}

/** cover: web address of a picture; it is shown from there until the copy is stored. */
export async function createItem(db, { id, allowSame, ...input }, user, cover = '') {
  if (typeof id !== 'string' || !validId(id)) throw new HttpError(400, 'invalid_id');
  const fields = withKeys(cleanFields({ category: 'Buch', status: 'Vorhanden', condition: 'Sehr gut / Wie neu',
    date: new Date().toISOString().slice(0, 10), ...input }));
  if (!fields.title && !fields.barcode && !fields.externalCode) throw new HttpError(400, 'empty_item');
  // The device picks the id, so repeating a request after a lost connection cannot create a second entry.
  const [existing] = await Promise.all([getRow(db, id), checkBarcodeFree(db, fields, id), !allowSame && checkNotTwice(db, fields, id)]);
  if (existing) {
    if (!existing.deletedAt && Object.keys(cleanFields(input)).every(k => existing[k] === fields[k])) return present(existing);
    throw new HttpError(409, 'id_used');
  }
  const [, { results: [made] }] = await db.batch([insertion(db, id, fields, { photoUrl: cover }, user), selection(db, id)]);
  return present(made);
}

export async function updateItem(db, id, { version, allowSame, ...input }, user, cover = '') {
  const row = await getLive(db, id);
  checkVersion(row, version);
  const fields = withKeys(cleanFields(input));
  for (const k of Object.keys(fields)) if (fields[k] === row[k]) delete fields[k];
  if (!Object.keys(fields).length && !cover) return present(row);
  await Promise.all([checkBarcodeFree(db, fields, id), fields.codeKey && !allowSame && checkNotTwice(db, fields, id)]);
  return change(db, row, { ...fields, ...(cover && { photoKey: '', photoUrl: cover }) }, user);
}

export async function deleteItem(db, id, version, user) {
  const row = await getLive(db, id);
  checkVersion(row, version);
  return change(db, row, { deletedAt: new Date().toISOString() }, user);
}

export async function restoreItem(db, id, user) {
  const row = await getRow(db, id);
  if (!row) throw new HttpError(404, 'not_found');
  if (!row.deletedAt) return present(row);
  await checkBarcodeFree(db, row, id);
  return change(db, row, { deletedAt: null }, user);
}

/** photoUrl: where it came from, if it is from the web. Both empty: no photo. known: the row, if it was just read. */
export async function setPhoto(db, id, version, photoKey, photoUrl, user, known) {
  const row = known ?? await getLive(db, id);
  checkVersion(row, version);
  return change(db, row, { photoKey, photoUrl }, user);
}

/** Adds or removes one of the further photos. The stored picture itself is kept for the history. */
export async function changeMorePhotos(db, id, version, { add, remove }, user, known) {
  const row = known ?? await getLive(db, id);
  checkVersion(row, version);
  const keys = photoKeys(row).filter(k => k !== `${id}/${remove}`);
  if (add) keys.push(add);
  if (keys.length > MAX_MORE_PHOTOS) throw new HttpError(400, 'too_many_photos');
  return change(db, row, { morePhotos: JSON.stringify(keys) }, user);
}

export async function itemHistory(db, id) {
  const { results } = await db.prepare('SELECT version, data, changedAt, changedBy FROM history WHERE itemId = ? ORDER BY version DESC LIMIT 50').bind(id).all();
  return results.map(r => ({ ...r, data: present(JSON.parse(r.data)) }));
}

export async function liveItem(db, id) { return present(await getLive(db, id)); }

// Column and usual direction.
const SORT = { title: ['sortTitle', 'asc'], author: ['sortAuthor', 'asc'], year: ['sortYear', 'desc'], series: ['sortSeries', 'asc'],
  rating: ['rating', 'desc'], newest: ['date', 'desc'], updated: ['updatedAt', 'desc'] };
function orderBy(sort, dir) {
  if (sort === 'place') {
    const way = dir === 'desc' ? 'DESC' : 'ASC';
    return `(placeRoom = '' AND sortPlace = ''), placeRoom = '', placeRoom COLLATE NOCASE ${way}, sortPlace = '', sortPlace ${way}, sortTitle, id`;
  }
  const [column, usual] = SORT[sort] ?? SORT.updated;
  const way = (dir === 'asc' || dir === 'desc' ? dir : usual).toUpperCase();
  // Entries without a value always come last.
  return `${column} = '', ${column} ${way}, ${column === 'date' ? `createdAt ${way}` : 'sortTitle'}, id ${way}`;
}

/** The choices for the smartphone filters, with the number of entries. */
export async function facets(db) {
  const names = ['category', 'status', 'genre', 'location', 'shelf', 'rating', 'kind', 'series'];
  const places = db.prepare('SELECT placeRoom AS room, location, shelf, COUNT(*) AS n FROM shown WHERE deletedAt IS NULL GROUP BY 1, 2, 3');
  const res = await db.batch([places, ...names.map(f => db.prepare(`SELECT ${f} AS value, COUNT(*) AS n FROM items WHERE deletedAt IS NULL GROUP BY ${f} ORDER BY ${f} COLLATE NOCASE`))]);
  const all = Object.fromEntries(names.map((f, i) => [f, res[i + 1].results]));
  // An entry can have several genres.
  const genres = new Map();
  for (const r of all.genre) for (const g of cleanList(r.value).split(', ')) genres.set(g, (genres.get(g) ?? 0) + r.n);
  all.genre = [...genres].map(([value, n]) => ({ value, n })).sort((a, b) => a.value.localeCompare(b.value, 'de'));
  return { places: res[0].results, ...all };
}

function shorten(word) {
  let out = '', bytes = 0;
  for (const c of word) {
    bytes += new TextEncoder().encode(c).length + (/[\\%_]/.test(c) ? 1 : 0);
    if (bytes > 48) break;
    out += c;
  }
  return out;
}

export async function listItems(db, params) {
  const where = [params.get('trash') === '1' ? 'deletedAt IS NOT NULL' : 'deletedAt IS NULL'], args = [];
  const q = fold(params.get('q') || '').trim().slice(0, 100);
  const rooms = q ? (await db.prepare('SELECT DISTINCT room FROM places').all()).results.map(r => r.room) : [];
  for (const word of q.split(/\s+/).filter(Boolean).slice(0, 8)) {
    // The scanner's list also finds inventory numbers and ISBNs; the smartphone search does not.
    const codes = params.get('codes') === '1';
    // The room belongs to the shelf, so it is not part of the entry's own search text.
    const inRooms = rooms.filter(r => searchText({ title: r }).includes(word)).slice(0, 5);
    where.push(`(search LIKE ? ESCAPE '\\'${codes ? " OR lower(barcodeKey || ' ' || codeKey) LIKE ? ESCAPE '\\'" : ''}${' OR placeRoom = ?'.repeat(inRooms.length)})`);
    // D1 allows search patterns of at most 50 bytes.
    for (let i = codes ? 2 : 1; i > 0; i--) args.push(`%${shorten(word).replace(/[\\%_]/g, '\\$&')}%`);
    args.push(...inRooms);
  }
  if (params.get('completed') === '1') where.push("category IN ('Buch', 'Spiel', 'Film') AND completed = '1'");
  if (params.get('completed') === '0') where.push("category IN ('Buch', 'Spiel', 'Film') AND completed = ''");
  if (params.get('place') === 'none') where.push("location = '' AND shelf = '' AND placeRoom = ''");
  if (Object.hasOwn(MISSING, params.get('missing') ?? '')) where.push(MISSING[params.get('missing')]);
  if (params.get('genre')) { where.push("instr(', ' || genre || ',', ?) > 0"); args.push(`, ${params.get('genre')},`); }
  if (params.get('room')) { where.push('placeRoom = ?'); args.push(params.get('room')); }
  for (const f of ['category', 'status', 'location', 'shelf', 'rating', 'kind', 'series']) {
    if (params.get(f)) { where.push(`${f} = ?`); args.push(params.get(f)); }
  }
  const num = (name, fallback, max) => Math.min(Math.max(parseInt(params.get(name), 10) || fallback, 0), max);
  const sql = `FROM shown WHERE ${where.join(' AND ')}`;
  // Only the ids, to change everything that was found.
  if (params.get('ids') === '1') return { ids: (await db.prepare(`SELECT id ${sql} ORDER BY id LIMIT 20000`).bind(...args).all()).results.map(r => r.id) };
  const [count, page] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n ${sql}`).bind(...args),
    db.prepare(`SELECT * ${sql} ORDER BY ${orderBy(params.get('sort'), params.get('dir'))} LIMIT ? OFFSET ?`)
      .bind(...args, num('limit', 50, 200), num('offset', 0, 1e6)),
  ]);
  return { total: count.results[0].n, items: page.results.map(present) };
}

/** What did the scanner just read: a shelf label, or a code with zero, one or several entries? */
export async function scan(db, code) {
  const s = code.trim();
  if (!s || s.length > 100) throw new HttpError(400, 'invalid_code');
  const { results } = await db.prepare(
    `SELECT * FROM shown WHERE deletedAt IS NULL AND ((barcodeKey <> '' AND barcodeKey = ?) OR (codeKey <> '' AND codeKey = ?)) ORDER BY createdAt, id LIMIT 50`)
    .bind(barcodeKey(s), codeKey(s)).all();
  const shelf = results.length ? null : parseShelf(s);
  if (shelf) {
    const p = new URLSearchParams({ ...(shelf.shelf ? { shelf: shelf.shelf } : { location: shelf.location }), limit: '200', sort: 'title' });
    return { kind: 'shelf', code: s, target: shelf, ...(await listItems(db, p)) };
  }
  return { kind: 'item', code: s, isProductCode: /^\d{8}$|^\d{12,13}$|^978\d{10}$/.test(codeKey(s)), items: results.map(present) };
}
