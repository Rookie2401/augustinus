import test from 'node:test';
import assert from 'node:assert/strict';
import { createCorpus } from '../src/corpus.js';
import { fixtureFetch } from './helpers.js';
import { esc, html, raw } from '../src/views/html.js';
import { renderLibrary } from '../src/views/library.js';
import { renderWork } from '../src/views/work.js';
import { renderBook } from '../src/views/book.js';
import { renderReader, renderText } from '../src/views/reader.js';
import { renderAbout, safeUrl } from '../src/views/about.js';
import { renderNotFound } from '../src/views/notfound.js';
import { renderPanel } from '../src/views/panel.js';

const corpus = createCorpus({ fetch: fixtureFetch() });
const S = (v) => String(v);

test('esc and html tag escape by default', () => {
  assert.equal(esc(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  assert.equal(S(html`<p>${'<b>'}</p>`), '<p>&lt;b&gt;</p>');
  assert.equal(S(html`<p>${raw('<b>')}</p>`), '<p><b></p>');
  assert.equal(S(html`${['<', raw('<i>')]}`), '&lt;<i>');
});

test('library lists works with edition line and Resume only when saved', async () => {
  const entries = await corpus.loadIndex();
  const items = await Promise.all(entries.map(async (entry) => ({ entry, work: await corpus.loadWork(entry.id) })));
  const out = S(renderLibrary(items, (id) => (id === 'civ' ? { book: 2, chapter: '1', section: null } : null)));
  assert.match(out, /Confessiones/); assert.match(out, /De civitate Dei/);
  assert.match(out, /Fixture Editor, Fixture Series 1, Fixture Press, 2000/);
  assert.equal((out.match(/data-action="resume"/g) || []).length, 1);
  assert.match(out, /href="#\/civ\/2\/1"/);
});
test('library with a failed work still renders; empty library says so', () => {
  assert.match(S(renderLibrary([{ entry: { id: 'x', title: 'X<script>' }, work: null }])), /X&lt;script&gt;/);
  assert.match(S(renderLibrary([])), /No works/);
});
test('work grid links every book; resume and about links', async () => {
  const w = await corpus.loadWork('confessiones');
  const out = S(renderWork(w, { book: 1, chapter: 'pr', section: '2' }));
  for (const n of [1, 2, 3]) assert.match(out, new RegExp(`href="#/confessiones/${n}"`));
  assert.match(out, /href="#\/confessiones\/1\/pr\/2"/); assert.match(out, /href="#\/confessiones\/about"/);
  assert.doesNotMatch(S(renderWork(w, null)), /data-action="resume"/);
});
test('book grid shows pr as Praefatio', async () => {
  const w = await corpus.loadWork('confessiones'); const b = await corpus.loadBook('confessiones', 1);
  const out = S(renderBook(w, b));
  assert.match(out, /href="#\/confessiones\/1\/pr"[^>]*><span class="num">Praefatio/);
  assert.match(out, /href="#\/confessiones\/1\/3"/);
});
test('reader: heading, marginal numerals, words, prev/next, picker', async () => {
  const w = await corpus.loadWork('confessiones'); const { book, chapter } = await corpus.loadChapter('confessiones', 1, '1');
  const out = S(renderReader({ work: w, book, chapter, prev: { book: 1, chapter: 'pr' }, next: { book: 1, chapter: '2' } }));
  assert.match(out, /class="heading" lang="la">Caput placeholder &lt;b&gt;&amp;&lt;\/b&gt;/);   // corpus text escaped
  assert.doesNotMatch(out, /<b>/);
  assert.equal((out.match(/class="secno"/g) || []).length, 3);
  assert.match(out, /data-ref="1\.1\.2"/);
  assert.match(out, /<span class="w" role="button" tabindex="0">Lorem<\/span>/);
  assert.match(out, /rel="prev" href="#\/confessiones\/1\/pr"/); assert.match(out, /rel="next" href="#\/confessiones\/1\/2"/);
  assert.match(out, /<select data-pick="book">/); assert.match(out, /<option value="1" selected>/);
  assert.match(out, /<option value="pr" >Praefatio/);
});
test('reader: first chapter has disabled prev, last has disabled next; cross-book link', async () => {
  const w = await corpus.loadWork('confessiones'); const { book, chapter } = await corpus.loadChapter('confessiones', 1, 'pr');
  const out = S(renderReader({ work: w, book, chapter, prev: null, next: { book: 1, chapter: '1' } }));
  assert.match(out, /class="btn disabled prev" aria-disabled="true"/);
  assert.match(out, /<h1>Praefatio<\/h1>/);
  const b = await corpus.loadChapter('confessiones', 3, '1');
  const out2 = S(renderReader({ work: w, book: b.book, chapter: b.chapter, prev: { book: 2, chapter: '2' }, next: null }));
  assert.match(out2, /href="#\/confessiones\/2\/2"/); assert.match(out2, /disabled next/);
});
test('reader: two-level works have no numerals', async () => {
  const w = await corpus.loadWork('civ'); const { book, chapter } = await corpus.loadChapter('civ', 1, '2');
  const out = S(renderReader({ work: w, book, chapter, prev: null, next: null }));
  assert.match(out, /class="sec nonum" data-ref="1\.2" data-section=""/);
  assert.match(out, /<span class="secno" aria-hidden="true"><\/span>/);
});
test('renderText splits paragraphs and escapes non-word text', () => {
  const out = S(renderText('a<b>c &\nd'));
  assert.equal(out, '<p><span class="w" role="button" tabindex="0">a</span>&lt;<span class="w" role="button" tabindex="0">b</span>&gt;<span class="w" role="button" tabindex="0">c</span> &amp;</p><p><span class="w" role="button" tabindex="0">d</span></p>');
});
test('about renders edition, source, commit and licence link; unsafe URLs are not linked', async () => {
  const w = await corpus.loadWork('civ'); const out = S(renderAbout(w));
  assert.match(out, /CC BY-SA 4\.0/); assert.match(out, /href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"/);
  assert.match(out, /0000000000000000000000000000000000000000/); assert.match(out, /Fixture Editor/);
  const evil = S(renderAbout({ ...w, source: { ...w.source, licenceUrl: 'javascript:alert(1)', repo: 'x"><script>' } }));
  assert.doesNotMatch(evil, /href="javascript/); assert.doesNotMatch(evil, /<script>/);
  assert.equal(safeUrl('ftp://x'), null); assert.equal(safeUrl('nope'), null);
});
test('not found view escapes reason', () => {
  const out = S(renderNotFound({ reason: '<img onerror=x>', workId: 'civ', workTitle: 'Civ' }));
  assert.match(out, /&lt;img/); assert.match(out, /role="alert"/); assert.match(out, /href="#\/civ"/);
});
test('panel: unavailable dictionary and disabled review', () => {
  const out = S(renderPanel({ surface: 'Vivit', key: 'uiuit', ref: '1.2.3' }, { status: 'unavailable' }, { available: false }));
  assert.match(out, /Vivit/); assert.match(out, /<code>uiuit<\/code>/); assert.match(out, /1\.2\.3/);
  assert.match(out, /Dictionary not connected/);
  assert.match(out, /data-action="add-review" disabled aria-disabled="true"/); assert.match(out, /Review app not connected/);
});
test('panel: found, not-found, loading, review enabled', () => {
  const w = { surface: 's<', key: 'k', ref: 'r' };
  const found = S(renderPanel(w, { status: 'found', entries: [{ headword: 'h<', pos: 'n.', gloss: 'g&' }] }, { available: true }));
  assert.match(found, /h&lt;/); assert.match(found, /g&amp;/); assert.doesNotMatch(found, /disabled/);
  assert.match(S(renderPanel(w, { status: 'not-found' })), /No dictionary entry/);
  assert.match(S(renderPanel(w, null)), /Looking up/);
});

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSiteAbout, PROVENANCE_FILES, sourceRepoUrl } from '../src/views/siteabout.js';
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexHtml = () => fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');

test('site about: per-work facts come from work.json; limitations; relative provenance links', async () => {
  const works = [await corpus.loadWork('confessiones'), await corpus.loadWork('civ')];
  const out = S(renderSiteAbout(works));
  assert.match(out, /Confessiones/); assert.match(out, /De civitate Dei/);
  assert.equal((out.match(/Fixture Editor/g) || []).length, 2);
  assert.match(out, /0000000000000000000000000000000000000000/);
  assert.match(out, /href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"/);
  assert.match(out, /still contains OCR errors/); assert.match(out, /1\.7/); assert.match(out, /two gaps caused by an ink blot/); assert.match(out, /⟨ill⟩e/);
  assert.match(out, /licence of the application code itself has not yet been decided/);
  for (const [f] of PROVENANCE_FILES) assert.match(out, new RegExp(`href="provenance/${f.replace('.', '\\.')}"`));
  assert.doesNotMatch(out, /href="\//);
  assert.match(S(renderSiteAbout([])), /No works could be loaded/);
});
test('sourceRepoUrl: owner/repo shorthand pinned to commit; hostile values not linked', () => {
  assert.equal(sourceRepoUrl({ repo: 'OpenGreekAndLatin/csel-dev', commit: 'abcdef1234567' }), 'https://github.com/OpenGreekAndLatin/csel-dev/tree/abcdef1234567');
  assert.equal(sourceRepoUrl({ repo: 'javascript:alert(1)' }), null);
  assert.equal(sourceRepoUrl({ repo: 'https://example.org/x' }), 'https://example.org/x');
});
test('index.html: viewport, description, lang, data-URI favicon, persistent footer with licence and About links', () => {
  const h = indexHtml();
  assert.match(h, /<html lang="en">/);
  assert.match(h, /<meta name="viewport" content="width=device-width, initial-scale=1/);
  assert.match(h, /<meta name="description" content="[^"]{20,}"/);
  assert.match(h, /<link rel="icon" href="data:image\/svg\+xml,/);
  const footer = h.match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.match(footer, /Latin text: CSEL \(Knöll 1896; Hoffmann 1899–1900\) via Open Greek and Latin/);
  assert.match(footer, /<a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"[^>]*>CC BY-SA 4\.0<\/a>/);
  assert.match(footer, /<a href="#\/about">About &amp; sources<\/a>/);
  assert.ok(h.indexOf('<footer') > h.indexOf('</main>'));   // sibling of #app, so it survives every route change
});
test('reader marks Latin text containers lang="la"', async () => {
  const w = await corpus.loadWork('confessiones'); const { book, chapter } = await corpus.loadChapter('confessiones', 1, '1');
  const out = S(renderReader({ work: w, book, chapter, prev: null, next: null }));
  assert.match(out, /<div class="text" lang="la">/); assert.match(out, /<div class="stext" lang="la">/); assert.match(out, /class="heading" lang="la"/);
});
test('styles.css: tap targets, wrapping, safe-area, line length', () => {
  const css = fs.readFileSync(path.join(APP_DIR, 'styles.css'), 'utf8');
  assert.match(css, /\.btn \{[^}]*min-height: 2\.75rem/);          // 44px at 16px root
  assert.match(css, /\.panel \.close \{[^}]*min-height: 2\.75rem/);
  assert.match(css, /code, \.hash[^{]*\{[^}]*overflow-wrap: anywhere/);
  assert.match(css, /env\(safe-area-inset-bottom\)/); assert.match(css, /env\(safe-area-inset-left\)/);
  assert.match(css, /\.text \{[^}]*max-width: 36rem/);
  assert.match(css, /minmax\(0, 1fr\)/);                            // grid columns that cannot force overflow
});
