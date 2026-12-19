// Library management: overview, changes to many entries at once, undo.
import { HttpError } from './http.js';
import { FIELDS, MISSING, cleanFields, withKeys } from './items.js';
import { cleanList, derived } from './text.js';

const MAX = 50; // entries per request; keeps each request inside Cloudflare's free limits
const SET = ['genre', 'tags', 'location', 'shelf', 'room', 'series', 'status', 'language', 'condition', 'format', 'completed'];
const LISTS = ['genre', 'tags'];

/** What there is and what is still missing. */
export async function overview(db) {
  const [todo, genres, series, bulk] = await db.batch([
    db.prepare(`SELECT category, COUNT(*) AS n, ${Object.entries(MISSING).map(([k, sql]) => `SUM(${sql}) AS "${k}"`).join(', ')} FROM shown WHERE deletedAt IS NULL GROUP BY category`),
    db.prepare("SELECT category, genre, COUNT(*) AS n FROM items WHERE deletedAt IS NULL AND genre <> '' GROUP BY 1, 2"),
    // What similar entries have: the base for suggestions.
    db.prepare("SELECT category, author, series, genre, COUNT(*) AS n FROM items WHERE deletedAt IS NULL AND genre <> '' AND (author <> '' OR series <> '') GROUP BY 1, 2, 3, 4"),
    db.prepare(`SELECT b.id, b.label, b.createdAt, COUNT(h.id) AS n, SUM(i.version = h.version + 1) AS undoable
      FROM (SELECT * FROM bulk ORDER BY createdAt DESC LIMIT 8) b JOIN history h ON h.batch = b.id JOIN items i ON i.id = h.itemId GROUP BY b.id ORDER BY b.createdAt DESC`),
  ]);
  const split = new Map();
  for (const r of genres.results) for (const genre of cleanList(r.genre).split(', ')) {
    const key = `${r.category}\n${genre}`;
    split.set(key, { category: r.category, genre, n: (split.get(key)?.n ?? 0) + r.n });
  }
  return { categories: todo.results, genres: [...split.values()], similar: series.results, bulk: bulk.results };
}

/** Writes new values into many rows with three statements. An entry that changed in between is left alone. */
async function write(db, changed, user, { batch = '', label = '' }) {
  if (!changed.length) return 0;
  const now = new Date().toISOString();
  const cols = [...new Set(changed.flatMap(c => Object.keys(c.set)))];
  const rows = JSON.stringify(changed.map(({ row, set }) => ({ id: row.id, version: row.version, old: JSON.stringify(row), set: Object.fromEntries(cols.map(c => [c, set[c] ?? row[c]])) })));
  const pick = path => `json_extract(j.value, '$.${path}')`;
  const res = await db.batch([
    ...(batch ? [db.prepare('INSERT INTO bulk (id, label, createdAt, createdBy) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING').bind(batch, label, now, user)] : []),
    db.prepare(`INSERT INTO history (itemId, version, data, changedAt, changedBy, batch) SELECT i.id, i.version, ${pick('old')}, ?, ?, ?
      FROM json_each(?) j JOIN items i ON i.id = ${pick('id')} AND i.version = ${pick('version')}`).bind(now, user, batch, rows),
    db.prepare(`UPDATE items SET ${cols.map(c => `${c} = ${pick(`set.${c}`)}`).join(', ')}, updatedAt = ?, updatedBy = ?, version = version + 1
      FROM json_each(?) j WHERE items.id = ${pick('id')} AND items.version = ${pick('version')}`).bind(now, user, rows),
  ]);
  return res.at(-1).meta.changes;
}

const validBatch = b => typeof b === 'string' && /^[\w-]{8,64}$/.test(b);

/** change: { set: { field: value }, add: { genre: [...] }, remove: { genre: [...] } } */
export async function bulkEdit(db, { batch, label, ids, change }, user) {
  if (!validBatch(batch) || typeof label !== 'string' || label.length > 300) throw new HttpError(400, 'invalid_bulk');
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX || ids.some(i => typeof i !== 'string')) throw new HttpError(400, 'invalid_bulk');
  const { set = {}, add = {}, remove = {} } = change ?? {};
  for (const f of Object.keys(set)) if (!SET.includes(f)) throw new HttpError(400, 'unknown_field', { field: f });
  for (const part of [add, remove]) for (const [f, values] of Object.entries(part)) {
    if (!LISTS.includes(f) || !Array.isArray(values) || values.some(v => typeof v !== 'string' || v.length > 100)) throw new HttpError(400, 'invalid_field', { field: f });
  }
  // Lending needs a name, so it is done entry by entry.
  if (set.status === 'Verliehen') throw new HttpError(400, 'invalid_field', { field: 'status' });
  const fixed = cleanFields(set);
  if (fixed.status) fixed.loanedTo = fixed.loanedDate = '';
  // The room of a known shelf is stored with the shelf.
  if (fixed.location && await db.prepare('SELECT 1 FROM places WHERE code = upper(?)').bind(fixed.location).first()) fixed.room = '';

  const { results } = await db.prepare('SELECT * FROM shown WHERE deletedAt IS NULL AND id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all();
  const changed = [];
  for (const row of results) {
    const next = { ...fixed };
    for (const f of LISTS) if (add[f] || remove[f]) {
      const gone = (remove[f] ?? []).map(v => v.trim().toLowerCase());
      next[f] = cleanList([...(next[f] ?? row[f]).split(',').filter(v => !gone.includes(v.trim().toLowerCase())), ...(add[f] ?? [])].join(','));
    }
    const all = withKeys(next);
    if (Object.keys(all).some(f => all[f] !== row[f])) changed.push({ row, set: { ...all, ...derived({ ...row, ...all }) } });
  }
  return { changed: await write(db, changed, user, { batch, label }), same: ids.length - changed.length };
}

/** Takes back one change to many entries, some at a time. Entries that were edited since then stay as they are. */
export async function undoBulk(db, { batch }, user) {
  if (!validBatch(batch)) throw new HttpError(400, 'invalid_bulk');
  const from = 'FROM history h JOIN items i ON i.id = h.itemId AND i.version = h.version + 1 WHERE h.batch = ?';
  const { results } = await db.prepare(`SELECT h.data, h.itemId ${from} ORDER BY h.id DESC LIMIT ${MAX}`).bind(batch).all();
  const now = await db.prepare('SELECT * FROM shown WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(results.map(r => r.itemId))).all();
  const rows = new Map(now.results.map(r => [r.id, r]));
  const undone = await write(db, results.map(r => {
    const row = rows.get(r.itemId), old = JSON.parse(r.data);
    const set = withKeys(Object.fromEntries(FIELDS.map(f => [f, old[f] ?? ''])));
    return { row, set: { ...set, ...derived({ ...row, ...set }) } };
  }), user, {});
  const left = await db.prepare(`SELECT COUNT(*) AS n ${from}`).bind(batch).first('n');
  return { undone, left };
}
