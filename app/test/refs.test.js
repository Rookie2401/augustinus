import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBookNo, parseChapterId, parseSectionId, chapterLabel, formatCitation, neighboursWithin, adjacentChapters } from '../src/refs.js';

test('parseBookNo', () => {
  assert.equal(parseBookNo('1'), 1); assert.equal(parseBookNo('07'), 7); assert.equal(parseBookNo(13), 13);
  for (const bad of ['0', '-1', 'x', '', '1.5', null, undefined, '1e3', ' 1']) assert.equal(parseBookNo(bad), null, String(bad));
});
test('parseChapterId', () => {
  assert.equal(parseChapterId('pr'), 'pr'); assert.equal(parseChapterId('PR'), 'pr');
  assert.equal(parseChapterId('03'), '3'); assert.equal(parseChapterId(12), '12');
  for (const bad of ['0', 'abc', '', 'pr1', null, '-2']) assert.equal(parseChapterId(bad), null, String(bad));
});
test('parseSectionId', () => {
  assert.equal(parseSectionId('2'), '2'); assert.equal(parseSectionId('0'), null); assert.equal(parseSectionId('pr'), null);
});
test('labels and citations', () => {
  assert.equal(chapterLabel('pr'), 'Praefatio'); assert.equal(chapterLabel('4'), '4');
  assert.equal(formatCitation({ book: 1, chapter: 'pr', section: 2 }), '1.pr.2');
  assert.equal(formatCitation({ book: 3, chapter: '4', section: null }), '3.4');
});
test('neighboursWithin', () => {
  const ids = ['pr', '1', '2'];
  assert.deepEqual(neighboursWithin(ids, 'pr'), { prev: null, next: '1' });
  assert.deepEqual(neighboursWithin(ids, '1'), { prev: 'pr', next: '2' });
  assert.deepEqual(neighboursWithin(ids, '2'), { prev: '1', next: null });
  assert.deepEqual(neighboursWithin(ids, '9'), { prev: null, next: null });
});
test('adjacentChapters crosses book boundaries, including pr chapters', async () => {
  const books = { 1: ['pr', '1', '2'], 2: ['1', '2'], 3: ['1'] };
  const load = async (n) => books[n];
  const adj = (b, c) => adjacentChapters([1, 2, 3], b, books[b], c, load);
  assert.deepEqual(await adj(1, 'pr'), { prev: null, next: { book: 1, chapter: '1' } });
  assert.deepEqual(await adj(1, '2'), { prev: { book: 1, chapter: '1' }, next: { book: 2, chapter: '1' } });
  assert.deepEqual(await adj(2, '1'), { prev: { book: 1, chapter: '2' }, next: { book: 2, chapter: '2' } });
  assert.deepEqual(await adj(3, '1'), { prev: { book: 2, chapter: '2' }, next: null });
});
test('adjacentChapters lands on pr when entering a book that has one', async () => {
  const books = { 1: ['1'], 2: ['pr', '1'] };
  const load = async (n) => books[n];
  assert.deepEqual((await adjacentChapters([1, 2], 1, books[1], '1', load)).next, { book: 2, chapter: 'pr' });
  assert.deepEqual((await adjacentChapters([1, 2], 2, books[2], 'pr', load)).prev, { book: 1, chapter: '1' });
});
test('adjacentChapters skips empty books and does not load when unnecessary', async () => {
  const books = { 1: ['1'], 2: [], 3: ['5'] };
  const seen = [];
  const load = async (n) => { seen.push(n); return books[n]; };
  const r = await adjacentChapters([1, 2, 3], 1, books[1], '1', load);
  assert.deepEqual(r.next, { book: 3, chapter: '5' });
  seen.length = 0;
  await adjacentChapters([1, 2, 3], 3, ['4', '5'], '4', load);
  assert.deepEqual(seen, [2, 1]);   // walks back over the empty book; no next side to load
  const r2 = await adjacentChapters([1], 1, ['1'], 'zz', load);
  assert.deepEqual(r2, { prev: null, next: null });
});
