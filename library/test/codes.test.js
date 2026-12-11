import test from 'node:test';
import assert from 'node:assert/strict';
import { barcodeKey, codeKey, parseShelf } from '../src/codes.js';

test('ISBN-10 and ISBN-13 match', () => {
  assert.equal(codeKey('3-7891-1952-0'), '9783789119521');
  assert.equal(codeKey('9783789119521'), '9783789119521');
  assert.equal(codeKey('080442957X'), '9780804429573');
});
test('UPC-12 and EAN-13 match', () => assert.equal(codeKey('045496475697'), codeKey('0045496475697')));
test('OHNE-ID is not an inventory number', () => assert.equal(barcodeKey('OHNE-ID'), ''));
test('shelf labels', () => {
  assert.deepEqual(parseShelf('r14f03'), { location: 'R14', shelf: 'R14F03' });
  assert.deepEqual(parseShelf('R14'), { location: 'R14' });
  assert.deepEqual(parseShelf('F03'), { shelf: 'F03' });
  assert.deepEqual(parseShelf('k07'), { location: 'K07' });
  for (const c of ['K00012', 'B00017', 'FC26', 'AF12', '9783442453818', 'REGINA']) assert.equal(parseShelf(c), null, c);
});
