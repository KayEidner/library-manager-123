import test from 'node:test';
import assert from 'node:assert/strict';
import { ranges, seriesOverview } from '../public/series.js';

const book = (series, volume, status = 'Vorhanden', category = 'Buch') => ({ series, volume, status, category });
test('gaps in series', () => {
  const [a, b, c, d] = seriesOverview([book('Manga', '1'), book('manga', 'Bd. 2'), book('Manga', '5'), book('Manga', '4', 'Wunschliste'), book('Manga', '3', 'Aussortiert'), book('Manga', ''),
    book('Jahrbuch', '1998'), book('Jahrbuch', '2001'), book('Engel', '1', 'Vorhanden', 'Volkskunst'), book('Engel', '9', 'Vorhanden', 'Volkskunst'), book('Nur Wunsch', '3', 'Wunschliste')]);
  assert.deepEqual(a.missing, [3]);
  assert.equal(a.items.length, 6);
  assert.deepEqual([b.missing, c.missing, d.missing], [[], [], []]);
});
test('ranges', () => assert.equal(ranges([1, 2, 3, 5, 7, 8]), '1–3, 5, 7, 8'));
