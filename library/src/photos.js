import { HttpError, readLimited } from './http.js';
import { MAX_MORE_PHOTOS, changeMorePhotos, getRow, photoKeys, setPhoto } from './items.js';

const MAX = 5_000_000;
const COVER_HOSTS = ['covers.openlibrary.org', 'cover.openbd.jp', 'books.google.com', 'm.media-amazon.com', 'images.igdb.com',
  'www.nintendo.com', 'shared.fastly.steamstatic.com', 'shared.akamai.steamstatic.com', 'image.tmdb.org'];

function imageType(b) {
  const ascii = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Stores a photo under a new name; earlier photos are kept. */
export async function storePhoto(store, id, bytes) {
  const type = imageType(bytes);
  if (!type) throw new HttpError(415, 'not_an_image');
  const key = `${id}/${crypto.randomUUID()}`;
  await store.put(key, bytes, { metadata: { type } });
  return key;
}

export async function putPhoto(env, id, version, request, user, sourceUrl = '') {
  const row = await getRow(env.DB, id);
  if (!row || row.deletedAt) throw new HttpError(404, 'not_found');
  if (row.version !== version) throw new HttpError(409, 'changed_elsewhere');
  const key = await storePhoto(env.PHOTOS, id, await readLimited(request, MAX));
  return setPhoto(env.DB, id, version, key, sourceUrl, user);
}

export async function addPhoto(env, id, version, request, user) {
  const row = await getRow(env.DB, id);
  if (!row || row.deletedAt) throw new HttpError(404, 'not_found');
  if (row.version !== version) throw new HttpError(409, 'changed_elsewhere');
  if (photoKeys(row).length >= MAX_MORE_PHOTOS) throw new HttpError(400, 'too_many_photos');
  const add = await storePhoto(env.PHOTOS, id, await readLimited(request, MAX));
  return changeMorePhotos(env.DB, id, version, { add }, user);
}

/** Copies the cover that the book lookup found. */
export async function putCover(env, id, version, url, user) {
  let bytes;
  try { bytes = await oldImageBytes(String(url)); } catch { throw new HttpError(502, 'cover_failed'); }
  return putPhoto(env, id, version, new Response(bytes), user, String(url));
}

/** The main photo, or one of the further photos. */
export async function getPhoto(env, id, name) {
  const row = await getRow(env.DB, id);
  const key = row && (name ? photoKeys(row).find(k => k === `${id}/${name}`) : row.photoKey);
  const photo = key && await env.PHOTOS.getWithMetadata(key, 'stream');
  if (!photo?.value) throw new HttpError(404, 'not_found');
  return new Response(photo.value, {
    headers: { 'content-type': photo.metadata.type, 'cache-control': 'private, max-age=31536000, immutable' },
  });
}

/** Turns the "image" of an old export (embedded photo or web link) into bytes. */
export async function oldImageBytes(image) {
  const m = /^data:image\/[a-z+]+;base64,(.+)$/is.exec(image);
  if (m) return Uint8Array.fromBase64 ? Uint8Array.fromBase64(m[1]) : Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
  const url = new URL(image);
  if (url.protocol !== 'https:' || !COVER_HOSTS.includes(url.hostname)) throw new Error('unknown image source');
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`cover: ${res.status}`);
  const bytes = await readLimited(res, MAX);
  if (bytes.length < 500) throw new Error('cover is a blank placeholder');
  return bytes;
}
