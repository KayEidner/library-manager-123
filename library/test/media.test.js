import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle, nintendoHit, parseSerial, tmdbDetails, tmdbHits } from '../src/media.js';

test('Nintendo serial numbers', () => {
  for (const s of ['LA-H-AABPA-EUR', 'la-h-aabpa', 'LA H AABPA', 'HAC-P-AABPA', 'HAC-AABPA']) assert.deepEqual(parseSerial(s), { prefix: 'HACP', id: 'AABPA' }, s);
  assert.deepEqual(parseSerial('LNA-CTR-A2AA-EUR'), { prefix: 'CTRP', id: 'A2AA' });
  assert.deepEqual(parseSerial('BEE-P-AAAAA'), { prefix: '*', id: 'AAAAA' });
  for (const s of ['Mario Kart', 'FC 26', 'HALO', 'LA Noire', 'LA-Mulana', '']) assert.equal(parseSerial(s), null, s);
});
test('shop titles are cleaned up', () => {
  assert.equal(cleanTitle('Alf - Die Komplette Serie [18 Dvds] | Dvd | Condition Very Good'), 'Alf');
  assert.equal(cleanTitle('Pokémon Ultrasonne - [nintendo 3ds] By Nintendo | Game |'), 'Pokémon Ultrasonne');
  assert.equal(cleanTitle('Monster Hunter Stories 2: Wings of Ruin [Nintendo Switch] (B0923PPMWS)'), 'Monster Hunter Stories 2: Wings of Ruin');
});
test('Nintendo hit', () => {
  const h = nintendoHit({ title: 'Spiel', system_names_txt: ['Nintendo Switch'], dates_released_dts: ['2021-07-09T00:00:00Z'], publisher: 'P', age_rating_type: 'usk', age_rating_value: '12', players_from: '1', players_to: '4', excerpt: 'a <b>b</b>', image_url: '//www.nintendo.com/x.jpg' });
  assert.deepEqual(h.fields, { title: 'Spiel', platform: 'Nintendo Switch', ageRating: 'USK 12', players: '1–4', publisher: 'P', year: '2021', description: 'a b' });
  assert.equal(h.cover, 'https://www.nintendo.com/x.jpg');
});
test('TMDB answers', () => {
  const [h] = tmdbHits({ results: [{ media_type: 'person', id: 1 }, { media_type: 'tv', id: 2, name: 'Serie', first_air_date: '1986-09-22', poster_path: '/p.jpg' }] });
  assert.deepEqual([h.title, h.info, h.ref], ['Serie', 'TV · 1986', 'tmdb:tv:2']);
  assert.deepEqual(tmdbDetails({ title: 'Film', release_date: '2000-01-01', runtime: 92, release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'PG' }] }, { iso_3166_1: 'DE', release_dates: [{ certification: '6' }] }] }, genres: [{ name: 'Komödie' }], credits: { crew: [{ job: 'Director', name: 'R' }, { job: 'Writer', name: 'W' }] } }).fields,
    { title: 'Film', kind: 'Film', runtime: '92', ageRating: 'FSK 6', author: 'R', year: '2000', genre: 'Komödie' });
});
