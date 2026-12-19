import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestions } from '../public/suggest.js';

test('genre suggestions: series, catalogue, author', () => {
  const book = (id, author = '', series = '') => ({ id, category: 'Buch', author, series });
  const items = [book('a', 'Enid Blyton'), book('b', 'Enid Blyton'), book('c', 'X', 'Penelope'), book('d', 'Y'), book('e', 'Ken Follett'), book('f', 'Z')];
  const online = new Map([['a', 'Kinderbuch'], ['c', 'Roman'], ['e', '']]);
  const known = [{ category: 'Buch', author: '', series: 'penelope', genre: 'Comic & Manga', n: 3 }, { category: 'Buch', author: 'Y', series: '', genre: 'Sachbuch', n: 5 },
    { category: 'Buch', author: 'Ken Follett', series: '', genre: 'Roman', n: 1 }, { category: 'Buch', author: 'Ken Follett', series: '', genre: 'Krimi & Thriller', n: 1 }, { category: 'Film', author: 'Z', series: '', genre: 'Drama', n: 1 }];
  const found = suggestions(items, online, known, ['Sachbuch']);
  assert.deepEqual([...found.values()].map(f => `${f.genre}/${f.why}`), ['Kinderbuch/catalogue', 'Kinderbuch/author', 'Comic & Manga/series', '/', '/', '/']);
});
