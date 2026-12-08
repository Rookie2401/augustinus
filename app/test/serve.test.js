import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, safeResolve } from '../../serve.mjs';
import { FIXTURE } from './helpers.js';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('safeResolve blocks traversal', () => {
  const base = path.resolve('/srv/root');
  assert.equal(safeResolve(base, '/a/b.txt'), path.join(base, 'a', 'b.txt'));
  for (const bad of ['/../x', '/..%2f..%2fx', '/%2e%2e/x', '/a/\0b', '/a\\..\\..\\x', '/%zz']) {
    const r = safeResolve(base, bad);
    assert.ok(r === null || r.startsWith(base), bad);
  }
  assert.equal(safeResolve(base, '/..%5c..%5cx'), null);
  assert.ok(safeResolve(base, '/../../etc/passwd').startsWith(base));   // normalised back inside root
});
test('serves index, modules and mounted corpus with MIME types; 404 and no traversal', async () => {
  const srv = createServer({ root: APP, corpus: FIXTURE });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const get = (p) => fetch(base + p);
    let r = await get('/'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/html/);
    r = await get('/src/main.js'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/javascript/);
    r = await get('/styles.css'); assert.match(r.headers.get('content-type'), /text\/css/);
    r = await get('/corpus/index.json'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /application\/json/);
    assert.equal((await r.json()).works.length, 2);
    assert.equal((await get('/nope.js')).status, 404);
    assert.equal((await get('/corpus/../package.json')).status === 200, false);
    const t = await get('/%2e%2e/package.json'); assert.notEqual(t.status, 200);
    assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
  } finally { srv.close(); }
});

import fs from 'node:fs';
import os from 'node:os';
import { normalizeBase } from '../../serve.mjs';

test('normalizeBase', () => {
  assert.equal(normalizeBase('augustinus'), '/augustinus/'); assert.equal(normalizeBase('/a/b'), '/a/b/'); assert.equal(normalizeBase('/a/b/'), '/a/b/');
  assert.equal(normalizeBase(''), '/'); assert.equal(normalizeBase('/'), '/');
  for (const bad of ['/a/../b', '/a/./b', '/a?x', '/a#x', '/a b', '/a\\b']) assert.throws(() => normalizeBase(bad), /Invalid --base/, bad);
});
test('--base mounts the site at a prefix: 404 outside, relative 301 for the bare prefix, 404.html for misses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aug-base-'));
  fs.mkdirSync(path.join(dir, 'src')); fs.writeFileSync(path.join(dir, 'index.html'), '<h1>home</h1>');
  fs.writeFileSync(path.join(dir, 'src', 'm.js'), 'export {}'); fs.writeFileSync(path.join(dir, '404.html'), '<h1>custom 404</h1>');
  const srv = createServer({ root: dir, corpus: FIXTURE, base: '/augustinus/' });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${srv.address().port}`;
  const get = (p, o = {}) => fetch(origin + p, { redirect: 'manual', ...o });
  try {
    let r = await get('/augustinus/'); assert.equal(r.status, 200); assert.equal(await r.text(), '<h1>home</h1>');
    r = await get('/augustinus/src/m.js'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /javascript/);
    r = await get('/augustinus/corpus/index.json'); assert.equal(r.status, 200);   // corpus mount also lives under the prefix
    r = await get('/augustinus'); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), 'augustinus/');
    r = await get('/augustinus?x=1'); assert.equal(r.headers.get('location'), 'augustinus/?x=1');
    for (const p of ['/', '/index.html', '/src/m.js', '/augustinus2/', '/other/augustinus/']) { r = await get(p); assert.equal(r.status, 404, p); assert.doesNotMatch(await r.text(), /home|custom/); }
    r = await get('/augustinus/missing'); assert.equal(r.status, 404); assert.equal(await r.text(), '<h1>custom 404</h1>');
    r = await get('/augustinus/../x'); assert.notEqual(r.status, 200);
  } finally { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  const nested = createServer({ root: dir, base: '/a/b' });
  await new Promise((r) => nested.listen(0, '127.0.0.1', r));
  try { const r = await fetch(`http://127.0.0.1:${nested.address().port}/a/b`, { redirect: 'manual' }); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), 'b/'); }
  finally { nested.close(); }
});
