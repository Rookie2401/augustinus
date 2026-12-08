import test from 'node:test';
import assert from 'node:assert/strict';
import { createResumeStore, resumeKey, safeLocalStorage } from '../src/resume.js';
import { memoryStorage } from './helpers.js';

test('key format', () => assert.equal(resumeKey('civ'), 'augustinus.resume.civ'));
test('save/get round trip with injected clock', () => {
  const st = memoryStorage(); const s = createResumeStore(st, () => 123);
  assert.equal(s.get('civ'), null);
  assert.equal(s.save('civ', { book: 2, chapter: 'pr', section: '4' }), true);
  assert.deepEqual(JSON.parse(st.getItem('augustinus.resume.civ')), { book: 2, chapter: 'pr', section: '4', updatedAt: 123 });
  assert.deepEqual(s.get('civ'), { book: 2, chapter: 'pr', section: '4', updatedAt: 123 });
});
test('positions are per work', () => {
  const s = createResumeStore(memoryStorage());
  s.save('a', { book: 1, chapter: '1', section: null }); s.save('b', { book: 9, chapter: '2', section: '1' });
  assert.equal(s.get('a').book, 1); assert.equal(s.get('b').book, 9);
  s.clear('a'); assert.equal(s.get('a'), null); assert.equal(s.get('b').book, 9);
});
test('updateSection only rewrites when the section changes', () => {
  let t = 0; const st = memoryStorage(); const s = createResumeStore(st, () => ++t);
  s.save('a', { book: 1, chapter: '1', section: '1' });
  s.updateSection('a', { book: 1, chapter: '1', section: '1' }); assert.equal(s.get('a').updatedAt, 1);
  s.updateSection('a', { book: 1, chapter: '1', section: '3' }); assert.deepEqual([s.get('a').section, s.get('a').updatedAt], ['3', 2]);
  s.updateSection('a', { book: 2, chapter: '5', section: '1' }); assert.equal(s.get('a').book, 2);
});
test('corrupt or invalid stored data yields null', () => {
  for (const raw of ['{', 'null', '[]', '{"book":"x","chapter":"1"}', '{"book":1,"chapter":"zz"}', '']) {
    assert.equal(createResumeStore(memoryStorage({ 'augustinus.resume.a': raw })).get('a'), null, raw);
  }
});
test('storage that throws never throws out', () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('x'); } };
  const s = createResumeStore(bad);
  assert.equal(s.get('a'), null); assert.equal(s.save('a', { book: 1, chapter: '1' }), false); assert.equal(s.clear('a'), false);
  assert.equal(createResumeStore(null).get('a'), null);
});
test('safeLocalStorage tolerates throwing getter', () => {
  assert.equal(safeLocalStorage({ get localStorage() { throw new Error('SecurityError'); } }), null);
  const st = memoryStorage(); assert.equal(safeLocalStorage({ localStorage: st }), st);
});
