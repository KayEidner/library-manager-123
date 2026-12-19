import test from 'node:test';
import assert from 'node:assert/strict';
import { genreOf } from '../src/genre.js';
import { GENRES } from '../public/genres.js';

const cases = [
  ['Comic & Manga', ['741.5'], ['Comic', 'Fantasy']], ['Kinderbuch', ['K'], ['ab 10 bis 99 Jahre', 'Detektiv']], ['Jugendbuch', ['K'], ['ab 14 Jahren']],
  ['Kochbuch', ['641.5636', '640'], []], ['Kochbuch', [], ['Kochbuch']], ['Krimi & Thriller', ['820/B'], ['Krimis, Thriller, Spionage']], ['Roman', ['810/B'], []],
  ['Science-Fiction', ['820/B'], ['Science Fiction', 'dystopischer Roman']], ['Fantasy', ['793'], ['Das Schwarze Auge', 'Fantasy']], ['Hobby & Kreatives', ['793'], ['Schach']],
  ['Informatik', ['658.478028558', '650/004'], ['SAP ERP']], ['Wirtschaft & Beruf', ['658.3145', '650'], ['Mobbing']], ['Politik & Gesellschaft', ['320'], []], ['Biografie', ['248.2', '230/950'], ['Erlebnisbericht']],
  ['Ratgeber', ['640.41', 'K', '640'], []], ['Gesundheit & Sport', [], ['Nutrition', 'Health']], ['', [], []], ['', [], ['Literary collections']], ['Wirtschaft & Beruf', [], ['Leadership', 'Nonfiction']],
];
test('genres from catalogue data', () => { for (const [genre, groups, words] of cases) assert.equal(genreOf(groups, words), genre, `${groups} ${words}`); });
test('every result is in the list of genres', () => { for (const [genre] of cases) assert.ok(!genre || GENRES.Buch.includes(genre), genre); });
