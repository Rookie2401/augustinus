import test from 'node:test';
import assert from 'node:assert/strict';
import { createCorpus, CorpusError } from '../src/corpus.js';
import { fixtureFetch } from './helpers.js';

test('loads index, work, book, chapter via relative URLs', async () => {
  const calls = []; const c = createCorpus({ fetch: fixtureFetch(calls) });
  const idx = await c.loadIndex(); assert.deepEqual(idx.map((w) => w.id), ['confessiones', 'civ']);
  const w = await c.loadWork('confessiones'); assert.equal(w.books.length, 3);
  const b = await c.loadBook('confessiones', 2); assert.equal(b.book, 2);
  const { chapter } = await c.loadChapter('confessiones', 1, 'pr'); assert.equal(chapter.n, 'pr');
  assert.ok(calls.every((u) => u.startsWith('corpus/') && !u.startsWith('/')));
  assert.ok(calls.includes('corpus/confessiones/book-02.json'));
});
test('caches: repeated loads do not refetch', async () => {
  const calls = []; const c = createCorpus({ fetch: fixtureFetch(calls) });
  await c.loadBook('civ', 1); const n = calls.length; await c.loadBook('civ', 1); await c.loadChapter('civ', 1, '2');
  assert.equal(calls.length, n);
});
test('missing work / book / chapter -> CorpusError kind=missing', async () => {
  const c = createCorpus({ fetch: fixtureFetch() });
  for (const f of [() => c.loadWork('nope'), () => c.loadBook('civ', 99), () => c.loadChapter('civ', 1, '99')]) {
    await assert.rejects(f, (e) => e instanceof CorpusError && e.kind === 'missing');
  }
});
test('network failure, bad status and bad JSON are classified and not cached', async () => {
  let mode = 'throw';
  const f = async () => {
    if (mode === 'throw') throw new TypeError('offline');
    if (mode === '500') return { ok: false, status: 500 };
    if (mode === 'badjson') return { ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } };
    return { ok: true, status: 200, json: async () => ({ works: [] }) };
  };
  const c = createCorpus({ fetch: f, base: 'x' });
  await assert.rejects(c.loadIndex(), (e) => e.kind === 'network');
  mode = '500'; await assert.rejects(c.loadIndex(), (e) => e.kind === 'network');
  mode = 'badjson'; await assert.rejects(c.loadIndex(), (e) => e.kind === 'invalid');
  mode = 'ok'; assert.deepEqual(await c.loadIndex(), []);
});
test('structurally invalid files are rejected', async () => {
  const f = async (u) => ({ ok: true, status: 200, json: async () => (u.endsWith('index.json') ? { works: [{ id: 'a', path: 'a/work.json' }] } : u.endsWith('work.json') ? { id: 'a', books: [{ n: 1, file: 'b.json' }] } : { nope: 1 }) });
  const c = createCorpus({ fetch: f });
  await assert.rejects(c.loadBook('a', 1), (e) => e.kind === 'invalid');
});
test('chapterIds', async () => {
  const c = createCorpus({ fetch: fixtureFetch() });
  assert.deepEqual(await c.loadChapterIds('confessiones', 1), ['pr', '1', '2', '3']);
  assert.deepEqual(await c.loadChapterIds('civ', 2), ['1', '2']);
});
