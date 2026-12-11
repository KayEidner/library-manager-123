import { HttpError } from './http.js';
import { fold } from './text.js';

const code = s => s.trim().replace(/[a-z]/g, c => c.toUpperCase()); // like upper() in the database

/** All shelves and boxes with their room and number of entries, and all known rooms. */
export async function listPlaces(db) {
  const [used, rooms] = await db.batch([
    db.prepare(`SELECT code, COALESCE((SELECT room FROM places p WHERE p.code = c.code), '') AS room, SUM(n) AS n FROM (
      SELECT upper(location) AS code, COUNT(*) AS n FROM items WHERE deletedAt IS NULL AND location <> '' GROUP BY 1
      UNION ALL SELECT code, 0 FROM places) c GROUP BY code`),
    db.prepare("SELECT room FROM places UNION SELECT placeRoom FROM shown WHERE deletedAt IS NULL AND placeRoom <> ''"),
  ]);
  return { places: used.results, rooms: rooms.results.map(r => r.room) };
}

/** Sets the room of a shelf; an empty room removes it. With onlyNew, a room that is already set stays. */
export async function setPlace(db, { code: c, room, onlyNew }) {
  if (typeof c !== 'string' || typeof room !== 'string' || !c.trim() || c.length > 100 || room.length > 100) throw new HttpError(400, 'invalid_place');
  const name = room.trim();
  if (!name) await db.prepare('DELETE FROM places WHERE code = ?').bind(code(c)).run();
  else {
    // "keller" is the same room as "Keller".
    const known = (await listPlaces(db)).rooms.find(r => fold(r) === fold(name)) ?? name;
    await db.prepare(`INSERT INTO places (code, room) VALUES (?, ?) ON CONFLICT(code) DO ${onlyNew ? 'NOTHING' : 'UPDATE SET room = excluded.room'}`).bind(code(c), known).run();
  }
  return listPlaces(db);
}
