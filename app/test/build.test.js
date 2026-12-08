import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build, verifyCorpus, BuildError } from '../../build.mjs';
import { FIXTURE } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = (n) => path.join(ROOT, '.tmp-test', `${n}-${process.pid}`);
const cleanup = () => fs.rmSync(path.join(ROOT, '.tmp-test'), { recursive: true, force: true });
test.after(cleanup);

test('verifyCorpus accepts the fixture', () => assert.deepEqual(verifyCorpus(FIXTURE), { works: 2, books: 5 }));

test('build produces dist with app, corpus and manifest (and omits tests)', () => {
  const out = tmp('ok'); const r = build({ corpusDir: FIXTURE, outDir: out });
  assert.equal(r.works, 2);
  for (const f of ['index.html', 'styles.css', 'src/main.js', 'src/views/reader.js', 'corpus/index.json', 'corpus/civ/book-02.json', 'build-manifest.json'])
    assert.ok(fs.existsSync(path.join(out, f)), f);
  assert.ok(!fs.existsSync(path.join(out, 'test')));
  const m = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  assert.ok(m.files['index.html'] && !m.files['build-manifest.json']);
  for (const [f, info] of Object.entries(m.files))
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(out, f))).digest('hex'), info.sha256, f);
  assert.equal(m.fileCount, Object.keys(m.files).length);
});
test('index.html: assets are relative; the only external link is the CC licence URL', () => {
  const h = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
  for (const m of h.matchAll(/<(?:link|script|img)\b[^>]*?(?:href|src)="([^"]+)"/g)) assert.doesNotMatch(m[1], /^(\/|https?:)/, m[1]);
  for (const m of h.matchAll(/(?:href|src)="([^"]+)"/g)) assert.doesNotMatch(m[1], /^\/|^https?:(?!\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/$)/, m[1]);
});
test('missing corpus directory fails clearly', () => {
  assert.throws(() => build({ corpusDir: path.join(ROOT, 'no-such-corpus'), outDir: tmp('x') }), (e) => e instanceof BuildError && /Corpus directory not found/.test(e.message));
});
test('missing or unparsable book file fails verification', () => {
  const dir = tmp('bad'); fs.cpSync(FIXTURE, dir, { recursive: true });
  fs.rmSync(path.join(dir, 'civ', 'book-01.json'));
  fs.writeFileSync(path.join(dir, 'confessiones', 'book-02.json'), '{oops');
  assert.throws(() => verifyCorpus(dir), (e) => /civ\/book-01\.json: missing/.test(e.message) && /confessiones\/book-02\.json: invalid JSON/.test(e.message));
  assert.throws(() => build({ corpusDir: dir, outDir: tmp('bad-out') }), BuildError);
  assert.ok(!fs.existsSync(tmp('bad-out')));
});
test('refuses to clean an output dir that contains sources', () => {
  assert.throws(() => build({ corpusDir: FIXTURE, outDir: ROOT }), BuildError);
  assert.throws(() => build({ corpusDir: FIXTURE, outDir: path.join(ROOT, 'app') }), BuildError);
});
