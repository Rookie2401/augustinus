import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, BuildError } from '../../build.mjs';
import { checkSite, NOT_FOUND_HTML } from '../../pages.mjs';
import { FIXTURE } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = (n) => path.join(ROOT, '.tmp-pages-test', `pages-${n}-${process.pid}`);
test.after(() => fs.rmSync(path.join(ROOT, '.tmp-pages-test'), { recursive: true, force: true }));

/** Fixture corpus plus the six log files the pages build copies into provenance/. */
function corpusWithLogs(n) {
  const dir = tmp(n + '-corpus'); fs.cpSync(FIXTURE, dir, { recursive: true });
  for (const f of ['CORRECTIONS.json', 'CORRECTIONS-REJECTED.json', 'FURNITURE-REMOVED.json', 'KNOWN-GAPS.json', 'REPORT.md', 'COLLATION.md']) fs.writeFileSync(path.join(dir, f), `log ${f}`);
  return dir;
}
const gather = () => { const d = tmp('gather'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'PROVENANCE.md'), '# prov'); return d; };

test('pages build adds nojekyll, 404, licence/attribution and provenance; passes the site check', () => {
  const out = tmp('ok'); build({ corpusDir: corpusWithLogs('ok'), outDir: out, pages: true, gatherDir: gather() });
  for (const f of ['.nojekyll', '404.html', 'LICENSE-CORPUS.md', 'ATTRIBUTION.md', 'index.html', 'corpus/index.json',
    'provenance/CORRECTIONS.json', 'provenance/CORRECTIONS-REJECTED.json', 'provenance/FURNITURE-REMOVED.json', 'provenance/KNOWN-GAPS.json', 'provenance/REPORT.md', 'provenance/COLLATION.md', 'provenance/PROVENANCE.md'])
    assert.ok(fs.existsSync(path.join(out, f)), f);
  const lic = fs.readFileSync(path.join(out, 'LICENSE-CORPUS.md'), 'utf8');
  assert.match(lic, /https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\//); assert.match(lic, /adaptation/); assert.match(lic, /Fixture Editor/);
  assert.match(lic, /provenance\//); assert.match(lic, /0000000000000000000000000000000000000000/);
  const att = fs.readFileSync(path.join(out, 'ATTRIBUTION.md'), 'utf8');
  assert.match(att, /licence of the application code is to be decided by the owner/); assert.match(att, /OCR errors/); assert.match(att, /1\.7/);
  assert.ok(!fs.existsSync(path.join(out, 'LICENSE')) && !fs.existsSync(path.join(out, 'LICENSE.md')));   // no invented code licence
  const m = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8')); assert.ok(m.files['404.html']);
  assert.deepEqual(checkSite(out), []);
});
test('default build has no pages extras', () => {
  const out = tmp('plain'); build({ corpusDir: FIXTURE, outDir: out });
  assert.ok(!fs.existsSync(path.join(out, '404.html')) && !fs.existsSync(path.join(out, '.nojekyll')));
});
test('pages build fails clearly when a provenance log is missing', () => {
  assert.throws(() => build({ corpusDir: FIXTURE, outDir: tmp('nolog'), pages: true, gatherDir: gather() }), (e) => e instanceof BuildError && /Missing provenance files/.test(e.message) && /REPORT\.md/.test(e.message));
});
test('404.html is self-contained with a github.io base computation and no absolute asset URLs', () => {
  assert.match(NOT_FOUND_HTML, /github\\\.io/); assert.match(NOT_FOUND_HTML, /location\.pathname\.split\('\/'\)\[1\]/);
  assert.match(NOT_FOUND_HTML, /<a id="home" href=".\/">/);
  assert.doesNotMatch(NOT_FOUND_HTML, /<link[^>]+rel="stylesheet"|<script[^>]+src=/);
  const d = tmp('nf'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '404.html'), NOT_FOUND_HTML);
  fs.writeFileSync(path.join(d, 'index.html'), '<p>x</p>');
  assert.deepEqual(checkSite(d), []);
  // Execute the base logic: project site, user site root, non-github host
  const run = (hostname, pathname) => { let href = null; const el = { setAttribute: (_, v) => { href = v; } };
    new Function('location', 'document', NOT_FOUND_HTML.match(/<script>([\s\S]*?)<\/script>/)[1])({ hostname, pathname }, { getElementById: () => el }); return href; };
  assert.equal(run('me.github.io', '/augustinus/no/such/page'), '/augustinus/');
  assert.equal(run('me.github.io', '/'), '/');
  assert.equal(run('localhost', '/augustinus/x'), '/');
});
test('site check flags root-absolute URLs and missing referenced files', () => {
  const d = tmp('bad'); fs.mkdirSync(path.join(d, 'src'), { recursive: true });
  fs.writeFileSync(path.join(d, 'index.html'), '<link rel="stylesheet" href="/styles.css"><script type="module" src="src/gone.js"></script><img src="data:image/png;base64,AA"><a href="https://x.org/">x</a><a href="#/about">a</a>');
  fs.writeFileSync(path.join(d, 'a.css'), 'a{background:url(/img.png)} b{background:url(img.png)}');
  fs.writeFileSync(path.join(d, 'src', 'm.js'), "import x from '/lib.js';\nimport y from './nope.js';\nfetch('/corpus/index.json');\nfetch('corpus/ok.json');");
  const p = checkSite(d).join('\n');
  assert.match(p, /index\.html:1: root-absolute attribute URL: href="\//);
  assert.match(p, /index\.html: referenced file not found: src\/gone\.js/);
  assert.match(p, /a\.css:1: root-absolute url\(\)/);
  assert.match(p, /src\/m\.js:1: root-absolute import/); assert.match(p, /imported file not found: \.\/nope\.js/);
  assert.match(p, /src\/m\.js:3: root-absolute fetch/);
  assert.doesNotMatch(p, /ok\.json|data:image|x\.org|#\/about/);
});
test('the real app sources pass the check (no root-absolute URLs anywhere in app/)', () => {
  const d = tmp('app'); fs.cpSync(path.join(ROOT, 'app'), d, { recursive: true, filter: (s) => !s.includes(`${path.sep}test`) });
  assert.deepEqual(checkSite(d), []);
});
