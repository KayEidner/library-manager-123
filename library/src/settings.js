import { HttpError } from './http.js';

const KEYS = ['tmdb', 'omdb', 'igdb_client', 'igdb_token'];

export async function readKeys(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(results.map(r => [r.key, r.value]));
}

/** Only says which keys are set. */
export async function keyStatus(db) {
  const keys = await readKeys(db);
  return Object.fromEntries(KEYS.map(k => [k, Boolean(keys[k])]));
}

export async function saveKeys(db, body) {
  for (const [k, v] of Object.entries(body)) {
    if (!KEYS.includes(k) || typeof v !== 'string' || !/^[\x21-\x7e]{1,600}$/.test(v)) throw new HttpError(400, 'invalid_field', { field: k });
  }
  for (const [k, v] of Object.entries(body)) {
    await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v).run();
  }
  return keyStatus(db);
}
