import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, normalizeKey } from '../src/tokenize.js';

test('normalizeKey: case, punctuation, diacritics', () => {
  assert.equal(normalizeKey('Deus,'), 'deus');
  assert.equal(normalizeKey('«Magnus»'), 'magnus');
  assert.equal(normalizeKey('p\u0101x'), 'pax');
  assert.equal(normalizeKey('c\u00e6lum'), 'caelum');
  assert.equal(normalizeKey("\u017fanctus"), 'sanctus');
});
test('normalizeKey: u/v and i/j collapse to u and i', () => {
  assert.equal(normalizeKey('vivit'), 'uiuit'); assert.equal(normalizeKey('uiuit'), 'uiuit');
  assert.equal(normalizeKey('Justus'), 'iustus'); assert.equal(normalizeKey('iustus'), 'iustus');
  assert.equal(normalizeKey('Iuppiter'), normalizeKey('Juppiter'));
});
test('normalizeKey: edge cases', () => {
  assert.equal(normalizeKey(''), ''); assert.equal(normalizeKey(null), ''); assert.equal(normalizeKey('123 -'), '');
});
test('tokenize reproduces text exactly and finds words', () => {
  const s = 'Lorem ipsum, dolor; "sit" amet.\nVivit!';
  const toks = tokenize(s);
  assert.equal(toks.map((t) => t.value).join(''), s);
  assert.deepEqual(toks.filter((t) => t.type === 'word').map((t) => t.value), ['Lorem', 'ipsum', 'dolor', 'sit', 'amet', 'Vivit']);
});
test('tokenize handles combining marks, empty and punctuation-only', () => {
  assert.deepEqual(tokenize(''), []); assert.deepEqual(tokenize(null), []);
  assert.deepEqual(tokenize('...'), [{ type: 'text', value: '...' }]);
  assert.deepEqual(tokenize('pa\u0304x'), [{ type: 'word', value: 'pa\u0304x' }]);
});

test('editorial supplement brackets stay inside one word and are ignored by the key', () => {
  const toks = tokenize('frenauit. ⟨ill⟩e mirabiliter: ⟨V⟩isitabo');
  const words = toks.filter((t) => t.type === 'word').map((t) => t.value);
  assert.deepEqual(words, ['frenauit', '⟨ill⟩e', 'mirabiliter', '⟨V⟩isitabo']);
  assert.equal(normalizeKey('⟨ill⟩e'), 'ille');
  assert.equal(normalizeKey('⟨V⟩isitabo'), 'uisitabo');
  assert.equal(toks.map((t) => t.value).join(''), 'frenauit. ⟨ill⟩e mirabiliter: ⟨V⟩isitabo');
});
