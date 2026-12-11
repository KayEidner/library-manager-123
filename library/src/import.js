import { HttpError } from './http.js';
import { FIELDS, FLAGS, MAX_MORE_PHOTOS, getRow, insertRow, validId } from './items.js';
import { codeKey } from './codes.js';
import { oldImageBytes, storePhoto } from './photos.js';

/**
 * Adds entries from an old JSON export. Never changes or removes an existing entry.
 * result: added | unchanged | different | deleted | invalid
 * photo:  copied | link | failed | none
 */
export async function importItems(env, list, user) {
  // Small batches keep each request inside Cloudflare's free limits.
  if (!Array.isArray(list) || list.length > 5) throw new HttpError(400, 'max_5_items');
  const results = [];
  for (const old of list) results.push(await importOne(env, old, user));
  return { results };
}

async function importOne(env, old, user) {
  const id = String(old?.id ?? '');
  const title = String(old?.title ?? '');
  if (!validId(id)) return { id, title, result: 'invalid', reason: 'id' };
  const fields = {};
  for (const f of FIELDS) {
    const v = old[f] ?? '';
    if (typeof v === 'object' || String(v).length > 20_000) return { id, title, result: 'invalid', reason: f };
    fields[f] = String(v);
  }
  for (const f of FLAGS) fields[f] = fields[f] === '1' ? '1' : '';
  fields.title ||= 'Unbenanntes Objekt';
  const image = typeof old.image === 'string' ? old.image : '';

  const existing = await getRow(env.DB, id);
  if (existing) {
    if (existing.deletedAt) return { id, title, result: 'deleted' };
    const different = FIELDS.filter(f => f in old && existing[f === 'room' ? 'placeRoom' : f] !== fields[f]);
    const photo = await retryPhoto(env, existing, image);
    return { id, title, result: different.length ? 'different' : 'unchanged', photo, ...(different.length && { different }) };
  }

  let photo = 'none';
  const extra = {};
  if (image) {
    try {
      extra.photoKey = await storePhoto(env.PHOTOS, id, await oldImageBytes(image));
      photo = 'copied';
      if (image.startsWith('https://')) extra.photoUrl = image;
    } catch {
      photo = image.startsWith('https://') ? 'link' : 'failed';
      if (photo === 'link') extra.photoUrl = image;
    }
  }
  const more = [];
  for (const picture of (Array.isArray(old.images) ? old.images : []).slice(0, MAX_MORE_PHOTOS)) {
    try { more.push(await storePhoto(env.PHOTOS, id, await oldImageBytes(String(picture)))); } catch { photo = 'failed'; }
  }
  extra.morePhotos = JSON.stringify(more);
  const key = codeKey(fields.externalCode);
  const twin = key && await env.DB.prepare('SELECT title FROM items WHERE codeKey = ? AND id <> ? AND deletedAt IS NULL').bind(key, id).first();
  const added = await insertRow(env.DB, id, fields, extra, user);
  return { id, title, result: added ? 'added' : 'unchanged', photo, ...(twin && { sameCodeAs: twin.title }) };
}

/** Importing a file again also retries photos that could not be stored the first time. */
async function retryPhoto(env, row, image) {
  if (row.photoKey) return 'copied';
  const source = row.photoUrl || image;
  // A photo that was removed on purpose stays removed.
  if (!source || (row.version > 1 && !row.photoUrl)) return 'none';
  try {
    const key = await storePhoto(env.PHOTOS, row.id, await oldImageBytes(source));
    await env.DB.prepare("UPDATE items SET photoKey = ? WHERE id = ? AND photoKey = ''").bind(key, row.id).run();
    return 'copied';
  } catch { return row.photoUrl ? 'link' : 'failed'; }
}
