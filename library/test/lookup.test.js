import test from 'node:test';
import assert from 'node:assert/strict';
import { bookHits, closestFirst, openLibraryHits, parseDnb, parseOpenBd } from '../src/lookup.js';
import { fold, searchText } from '../src/text.js';

const field = (tag, ...subs) => `<datafield tag="${tag}" ind1=" " ind2=" ">${subs.map(([c, v]) => `<subfield code="${c}">${v}</subfield>`).join('')}</datafield>`;
const record = (...f) => `<record xmlns="x" type="Bibliographic">${f.join('')}</record>`;

test('reads a German National Library record', () => {
  const xml = record(field('020', ['a', '9780000000002']), field('245', ['a', 'Falsches Buch'])) + record(
    field('020', ['a', '9783789119521'], ['c', 'kart. : EUR 10.00']), field('041', ['a', 'ger']), field('100', ['a', 'Muster, Erika'], ['4', 'aut']),
    field('700', ['a', 'Bild, Max'], ['4', 'ill']), field('245', ['a', '&#152;Die&#156; Bären &amp; Co'], ['b', 'ein Test']), field('264', ['b', 'Verlag'], ['c', '[2002]']), field('300', ['a', '702 S.']));
  assert.deepEqual(parseDnb(xml, '9783789119521'), { title: 'Die Bären & Co', subtitle: 'ein Test', author: 'Erika Muster', publisher: 'Verlag', year: '2002', pages: '702', language: 'de', format: 'Softcover' });
  assert.equal(parseDnb(xml, '9999999999999'), null);
});
test('title search: German, printed, without ISBN first', () => {
  const book = (title, lang, carrier, ...f) => `<record xmlns="x" type="Bibliographic"><controlfield tag="008">${'x'.repeat(35)}${lang}</controlfield>${field('245', ['a', title])}${field('338', ['b', carrier])}${f.join('')}</record>`;
  const xml = book('Norwegisch', 'nor', 'nc') + book('Platte', 'ger', 'sd') + book('Neu', 'ger', 'nc', field('020', ['a', '9783789119521'])) + book('Alt', 'ger', 'nc', field('020', ['c', 'Lw. : 24.80']));
  assert.deepEqual(bookHits(xml).map(h => h.title), ['Alt', 'Neu', 'Norwegisch']);
  assert.equal(bookHits(xml)[0].fields.format, 'Hardcover');
});
test('Japanese books', () => {
  assert.deepEqual(parseOpenBd([{ summary: { title: '1Q84', author: '村上,春樹,1949-', publisher: '新潮社', pubdate: '2009-05', cover: '' } }]), { title: '1Q84', author: '村上春樹', publisher: '新潮社', year: '2009', language: 'ja' });
  assert.equal(parseOpenBd([{ summary: { title: 'x', author: '尾田栄一郎／著 山田,太郎／訳' } }]).author, '尾田栄一郎, 山田太郎');
  assert.equal(parseOpenBd([null]), null);
});
test('Open Library titles, closest first', () => {
  const hits = openLibraryHits({ docs: [{ title: 'The Hobbit', author_name: ['Tolkien'], first_publish_year: 1937, cover_i: 5 }] });
  assert.deepEqual(hits[0].fields, { title: 'The Hobbit', author: 'Tolkien' });
  assert.deepEqual(closestFirst([{ title: 'Der Hobbit' }, ...hits], 'the hobbit').map(h => h.title), ['The Hobbit', 'Der Hobbit']);
});
test('series: yes for real volumes, no for publisher numbering', () => {
  const book = (...f) => parseDnb(record(field('020', ['a', '9789999999991']), ...f), '9789999999991');
  const multi = book(field('245', ['a', 'Das Lied'], ['n', '1.'], ['p', 'Die Herren']));
  assert.deepEqual([multi.series, multi.volume], ['Das Lied', '1']);
  const series = book(field('245', ['a', 'Buch']), field('490', ['a', 'Die Reihe'], ['v', 'Band 3']));
  assert.deepEqual([series.series, series.volume], ['Die Reihe', '3']);
  assert.equal(book(field('245', ['a', 'Buch']), field('490', ['a', 'Rororo'], ['v', '27079'])).series, undefined);
});
test('search ignores case, accents and umlaut spelling', () => {
  const text = searchText({ title: "Käpt'n BLAUBÄR", notes: 'Straße' });
  for (const q of ['blaubär', 'BLAUBAR', 'blaubaer', 'strasse']) assert.ok(text.includes(fold(q)), q);
});
