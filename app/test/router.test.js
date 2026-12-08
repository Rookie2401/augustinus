import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, formatHash } from '../src/router.js';

test('library', () => { for (const h of ['', '#', '#/', '/']) assert.deepEqual(parseHash(h), { name: 'library' }); });
test('work, about, book', () => {
  assert.deepEqual(parseHash('#/confessiones'), { name: 'work', workId: 'confessiones' });
  assert.deepEqual(parseHash('#/confessiones/'), { name: 'work', workId: 'confessiones' });
  assert.deepEqual(parseHash('#/confessiones/about'), { name: 'about', workId: 'confessiones' });
  assert.deepEqual(parseHash('#/civ/7'), { name: 'book', workId: 'civ', book: 7 });
});
test('chapter with optional section', () => {
  assert.deepEqual(parseHash('#/civ/7/12'), { name: 'chapter', workId: 'civ', book: 7, chapter: '12', section: null });
  assert.deepEqual(parseHash('#/confessiones/1/pr'), { name: 'chapter', workId: 'confessiones', book: 1, chapter: 'pr', section: null });
  assert.deepEqual(parseHash('#/confessiones/1/2/3'), { name: 'chapter', workId: 'confessiones', book: 1, chapter: '2', section: '3' });
});
test('query strings are ignored', () => assert.equal(parseHash('#/civ/1/2?x=1').chapter, '2'));
test('invalid refs give notfound, never throw', () => {
  for (const h of ['#/civ/x', '#/civ/0', '#/civ/1/zz', '#/civ/1/2/0', '#/civ/1/2/x', '#/civ/1/2/3/4', '#/bad work', '#/%E0%A4%A', '#/civ/-1', '#//x']) {
    const r = parseHash(h);
    assert.equal(r.name, 'notfound', h);
    assert.ok(r.reason, h);
  }
});
test('formatHash round trips', () => {
  for (const h of ['#/', '#/civ', '#/civ/about', '#/civ/3', '#/civ/3/pr', '#/civ/3/4/5']) assert.equal(formatHash(parseHash(h)), h);
  assert.equal(formatHash({ name: 'chapter', workId: 'a', book: 1, chapter: '2', section: null }), '#/a/1/2');
});

test('#/about is the site-level About page, not a work', () => {
  assert.deepEqual(parseHash('#/about'), { name: 'siteabout' });
  assert.deepEqual(parseHash('#/about/'), { name: 'siteabout' });
  assert.equal(formatHash({ name: 'siteabout' }), '#/about');
  assert.deepEqual(parseHash('#/civ/about'), { name: 'about', workId: 'civ' });   // per-work colophon unchanged
});

test('routing is purely hash-based: no History API, no pathname routing (GitHub Pages needs no rewrites)', async () => {
  const fs = await import('node:fs'); const path = await import('node:path'); const { fileURLToPath } = await import('node:url');
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : p.endsWith('.js') && files.push(p); } };
  walk(src);
  assert.ok(files.length > 5);
  for (const f of files) {
    const code = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(code, /\bhistory\s*\.\s*(pushState|replaceState|go|back|forward)\b|\bpushState\b|\breplaceState\b|\bpopstate\b/, f);
    assert.doesNotMatch(code, /location\s*\.\s*(pathname|assign|replace)\b/, f);
    assert.doesNotMatch(code, /location\.href\s*=/, f);
  }
  // every internal href in the views is a fragment link (or a relative provenance file / external https URL)
  for (const f of files.filter((p) => p.includes(`${path.sep}views${path.sep}`))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/href="([^"$]+)"/g)) assert.match(m[1], /^(#|https:\/\/|provenance\/)/, `${f}: ${m[1]}`);
  }
  // main.js navigates only by changing location.hash
  assert.match(fs.readFileSync(path.join(src, 'main.js'), 'utf8'), /win\.location\.hash = hash/);
});
