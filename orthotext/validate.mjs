#!/usr/bin/env node
// Validation of the Orthotext corpus. Run from R:  node orthotext/validate.mjs [confessiones.xml] [de-civitate-dei.xml]
// Exit code 1 if any FAIL. Documented gaps (corpus/KNOWN-GAPS.json) downgrade to WARN.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(HERE, '..');
const CORPUS = path.join(R, 'corpus');
const SRC = {
  confessiones: process.argv[2] || path.join(R, 'sources/raw/csel/stoa0040.stoa001.opp-lat1.xml'),
  'de-civitate-dei': process.argv[3] || path.join(R, 'sources/raw/csel/stoa0040.stoa003.opp-lat3.xml'),
};
const RAW_SHA = {
  confessiones: '733d179607989d38524875d65788644aab32114dd76bbd5c0a143ea14911f07c',
  'de-civitate-dei': 'ee65f8941721f4ccb9425ea90412581334c075238102986c9978fda503a716f4',
};
const NBOOKS = { confessiones: 13, 'de-civitate-dei': 22 };
const EXPECTED = {
  confessiones: { chapters: [20, 10, 12, 16, 14, 16, 21, 12, 13, 43, 31, 32, 38], sections: [31, 18, 21, 31, 25, 26, 27, 30, 37, 70, 41, 43, 53] },
  'de-civitate-dei': { chapters: [36, 29, 31, 34, 26, 12, 35, 27, 23, 32, 34, 28, 24, 28, 27, 43, 24, 54, 28, 30, 27, 30] },
};
const SHORT = 15, LONG = 4000;

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const words = (s) => s.match(/\S+/g) || [];

const gapsFile = path.join(CORPUS, 'KNOWN-GAPS.json');
const known = fs.existsSync(gapsFile) ? JSON.parse(fs.readFileSync(gapsFile, 'utf8')).gaps || [] : [];
const knownUsed = new Set();
const globRe = (k) => new RegExp('^' + k.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
const knownMatchers = known.map((g) => ({ g, re: globRe(g.key) }));
const isKnown = (key) => { for (const m of knownMatchers) if (m.re.test(key)) { knownUsed.add(m.g.key); return m.g; } return null; };

const out = { pass: [], warn: [], fail: [], info: [] };
const ok = (m) => out.pass.push(m);
function problem(key, msg) {
  const g = isKnown(key);
  if (g) out.warn.push(`${msg}  [known gap: ${g.id || g.key}]`); else out.fail.push(`${msg}  [UNDOCUMENTED key=${key}]`);
}
const note = (m) => out.info.push(m);

// ---- load corpus
let index;
try { index = JSON.parse(fs.readFileSync(path.join(CORPUS, 'index.json'), 'utf8')); } catch (e) { console.error('FAIL: cannot read corpus/index.json: ' + e.message); process.exit(1); }
const idOK = JSON.stringify(index) === JSON.stringify({ works: [
  { id: 'confessiones', title: 'Confessiones', path: 'confessiones/work.json' },
  { id: 'de-civitate-dei', title: 'De civitate Dei', path: 'de-civitate-dei/work.json' }] });
idOK ? ok('index.json has the two expected works') : out.fail.push('index.json does not match the expected two-work structure');

const log = JSON.parse(fs.readFileSync(path.join(CORPUS, 'normalize-log.json'), 'utf8'));

function checkWork(id) {
  const wpath = path.join(CORPUS, id, 'work.json');
  const work = JSON.parse(fs.readFileSync(wpath, 'utf8'));
  const isConf = id === 'confessiones';
  const tag = id;
  // meta
  const metaOK = work.id === id && work.author === 'Aurelius Augustinus' && work.language === 'la' && work.source?.licence === 'CC BY-SA 4.0'
    && JSON.stringify(work.refScheme) === JSON.stringify(isConf ? ['book', 'chapter', 'section'] : ['book', 'chapter']);
  metaOK ? ok(`${tag}: work.json metadata/refScheme`) : out.fail.push(`${tag}: work.json metadata/refScheme wrong`);

  // raw source hash
  if (!fs.existsSync(SRC[id])) out.fail.push(`${tag}: raw source missing: ${SRC[id]}`);
  else {
    const h = sha256(fs.readFileSync(SRC[id]));
    h === RAW_SHA[id] ? ok(`${tag}: raw source sha256 matches pinned value`) : out.fail.push(`${tag}: raw source sha256 ${h} != ${RAW_SHA[id]}`);
    work.source.sha256 === h ? ok(`${tag}: work.json source.sha256 matches raw file`) : out.fail.push(`${tag}: work.json source.sha256 differs from raw file`);
  }

  // books present
  const nums = work.books.map((b) => b.n);
  const complete = nums.length === NBOOKS[id] && nums.every((n, i) => n === i + 1);
  complete ? ok(`${tag}: ${NBOOKS[id]} books present (1..${NBOOKS[id]})`) : out.fail.push(`${tag}: expected books 1..${NBOOKS[id]}, got [${nums.join(',')}]`);

  const books = [];
  const refSeen = new Map();
  const refRe = isConf ? /^[1-9]\d*\.[1-9]\d*\.[1-9]\d*$/ : /^[1-9]\d*\.([1-9]\d*|pr)$/;
  for (const row of work.books) {
    const fp = path.join(CORPUS, id, row.file);
    if (!fs.existsSync(fp)) { out.fail.push(`${tag}: missing ${row.file}`); continue; }
    const buf = fs.readFileSync(fp);
    sha256(buf) === row.sha256 ? null : out.fail.push(`${tag}: ${row.file} hash differs from work.json`);
    const b = JSON.parse(buf.toString('utf8'));
    books.push(b);
    if (b.work !== id || b.book !== row.n) out.fail.push(`${tag}: ${row.file} header mismatch`);
    let nCh = b.chapters.length, nSec = 0, nW = 0;
    for (const c of b.chapters) for (const s of c.sections) { nSec++; nW += words(s.text).length; }
    if (nCh !== row.chapters || nSec !== row.sections || nW !== row.words) out.fail.push(`${tag}: ${row.file} counts differ from work.json (ch ${nCh}/${row.chapters}, sec ${nSec}/${row.sections}, words ${nW}/${row.words})`);
  }
  out.pass.push(`${tag}: all book file sha256 + counts checked against work.json (${books.length} files)`);

  // per book checks
  for (const b of books) {
    const bn = b.book;
    // refs
    for (const c of b.chapters) for (const s of c.sections) {
      if (!refRe.test(s.ref)) out.fail.push(`${tag}: malformed ref "${s.ref}"`);
      if (refSeen.has(s.ref)) out.fail.push(`${tag}: duplicate ref ${s.ref}`); refSeen.set(s.ref, 1);
      const want = isConf ? `${bn}.${c.n}.${s.n}` : `${bn}.${c.n}`;
      if (s.ref !== want) out.fail.push(`${tag}: ref ${s.ref} inconsistent with book/chapter/section (${want})`);
      if (!isConf && s.n !== null) out.fail.push(`${tag}: ${s.ref}: section n must be null`);
      if (!isConf && c.sections.length !== 1) out.fail.push(`${tag}: ${s.ref}: chapter must have exactly one section`);
      // bare digit tokens must be listed (KNOWN-GAPS keys digit|<work>|<ref>|<token>)
      for (const tk of s.text.split(/\s+/)) if (/^\d+$/.test(tk)) problem(`digit|${id}|${s.ref}|${tk}`, `${tag}: bare digit token "${tk}" in ${s.ref}`);
      // empty text
      if (!s.text || !s.text.trim()) problem(`${id}|${bn}|empty-text|${s.ref}`, `${tag}: empty text at ${s.ref}`);
      // leftover markup
      if (TAG_RE.test(s.text)) problem(`${id}|${bn}|markup-tag|${s.ref}`, `${tag}: leftover markup tag in ${s.ref}`);
      else if (/[<>]/.test(s.text)) problem(`${id}|${bn}|angle-char|${s.ref}`, `${tag}: literal angle bracket character(s) in ${s.ref} (edition quotation marks, decoded from &lt; &gt;)`);
      if (/&(?:#\d+|#x[0-9a-fA-F]+|[A-Za-z]+);/.test(s.text)) problem(`${id}|${bn}|entity|${s.ref}`, `${tag}: entity left in ${s.ref}`);
      if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s.text)) problem(`${id}|${bn}|control-char|${s.ref}`, `${tag}: control character in ${s.ref}`);
      if (/ {2,}|\t|[ ]\n|\n[ ]|^\s|\s$/.test(s.text)) problem(`${id}|${bn}|whitespace|${s.ref}`, `${tag}: unnormalized whitespace in ${s.ref}`);
      if (c.heading !== null && (typeof c.heading !== 'string' || !c.heading.trim() || TAG_RE.test(c.heading))) out.fail.push(`${tag}: bad heading at ${s.ref}`);
      // apparatus-like lines
      for (const line of s.text.split('\n')) {
        if (/^\s*\d{1,3}(?:\s+\S+){0,6}\s+(?:[A-Z][a-z]?\d?\s*){2,}$/.test(line) && /\b[A-Z]{1,2}\d?\b/.test(line) && /\d+\]|\bom\.\b/.test(line)) problem(`${id}|${bn}|apparatus-line|${s.ref}`, `${tag}: apparatus-like line in ${s.ref}: "${line.slice(0, 80)}"`);
      }
      // heuristic leak patterns (kept in sync with normalize)
      for (const [name, re] of LEAKS) {
        const m = re.exec(s.text);
        if (m) problem(`leak|${id}|${s.ref}|${name}`, `${tag}: possible apparatus/page-furniture in ${s.ref} [${name}]: "${s.text.slice(Math.max(0, m.index - 25), m.index + 35).replace(/\n/g, ' / ')}"`);
      }
      // short / long
      const n = words(s.text).length;
      if (n < SHORT) note(`SHORT (${n} words) ${tag} ${s.ref}`);
      if (n > LONG) note(`LONG (${n} words) ${tag} ${s.ref}`);
    }
    // numbering
    const secNums = [];
    if (isConf) {
      const chs = b.chapters.map((c) => c.n);
      if (chs.some((n) => n === null || !/^\d+$/.test(n))) out.fail.push(`${tag}: book ${bn}: non-numeric chapter n`);
      const brk = [];
      for (let i = 0; i < chs.length; i++) if (Number(chs[i]) !== i + 1) { brk.push(`position ${i + 1} has chapter ${chs[i]}`); break; }
      brk.length ? problem(`${id}|${bn}|chapter-break|${brk[0]}`, `${tag}: book ${bn}: chapter sequence break: ${brk[0]}`) : null;
      for (const c of b.chapters) { if (!c.sections.length) out.fail.push(`${tag}: book ${bn}: chapter ${c.n} has no sections (always a FAIL, cannot be listed as a known gap)`); for (const s of c.sections) secNums.push(Number(s.n)); }
      secNums.forEach((n, i) => { if (n !== i + 1 && !secNums._b) { secNums._b = true; problem(`${id}|${bn}|section-break|${i + 1}->${n}`, `${tag}: book ${bn}: section sequence break at position ${i + 1} (found ${n})`); } });
      const exC = EXPECTED[id].chapters[bn - 1], exS = EXPECTED[id].sections[bn - 1];
      if (b.chapters.length !== exC) problem(`${id}|${bn}|count-mismatch|chapters:${b.chapters.length}!=${exC}`, `${tag}: book ${bn}: ${b.chapters.length} chapters, expected ${exC}`);
      if (secNums.length !== exS) problem(`${id}|${bn}|count-mismatch|sections:${secNums.length}!=${exS}`, `${tag}: book ${bn}: ${secNums.length} sections, expected ${exS}`);
    } else {
      const chs = b.chapters.map((c) => c.n);
      let start = 0;
      if (chs[0] === 'pr') start = 1;
      if (chs.slice(1).includes('pr')) out.fail.push(`${tag}: book ${bn}: preface not first`);
      const rest = chs.slice(start);
      let bad = null;
      rest.forEach((n, i) => { if (!bad && String(i + 1) !== n) bad = `position ${i + 1} has chapter ${n}`; });
      bad ? problem(`${id}|${bn}|chapter-break|${bad}`, `${tag}: book ${bn}: chapter sequence break: ${bad}`) : null;
      const exC = EXPECTED[id].chapters[bn - 1];
      if (rest.length !== exC) problem(`${id}|${bn}|count-mismatch|chapters:${rest.length}!=${exC}`, `${tag}: book ${bn}: ${rest.length} numbered chapters, expected ${exC}`);
    }
  }
  return { work, books };
}

const TAG_RE = /<\/?(?:p|lb|pb|hi|note|sic|unclear|foreign|div|ab|title|head|quote|l|milestone|persName|ref|TEI|text|body|name|resp|date)(?:\s[^<>]*)?\/?>/;
const LEAKS = [
  ['lemma/line-number bracket "N]"', /\b\d{1,3}\]/],
  ['apparatus abbreviation (om./add./corr./ras./edd/m. 2)', /\b(om|add|corr|ras|sup|exp|del)\.\s|\bm\.\s?[123]\b|\bedd\b/],
  ['run of >=3 single capital letters (sigla)', /(?:^|\s)(?:[A-Z]\s){2,}[A-Z](?:\s|$)/],
  ['"Aug." / "CSEL" / "conff." page-head wording', /\bAug\.\s*\d|\bCSEL\b|\bconff\./],
  ['running-head wording ("lib. XVIII", "cap 27", "28.305")', /\blib\.\s*[IVXL]+\b|\bcap\.?\s*\d+|\b\d{1,2}\.\d{3}\b/],
  ['uppercase run of >=2 words (>=4 letters each)', /\b[A-Z]{4,}\s+[A-Z]{4,}\b/],
];

// ---- round trip: independent regex extraction of source words, notes removed
function sourceWordsByBook(file) {
  const src = fs.readFileSync(file, 'utf8');
  const bodyAt = src.indexOf('<body');
  const bodyEnd = src.lastIndexOf('</body>');
  const body = src.slice(bodyAt, bodyEnd);
  const re = /<div\b[^>]*\bsubtype="book"[^>]*>/g;
  const starts = [];
  let m;
  while ((m = re.exec(body))) starts.push({ n: Number(/\bn="(\d+)"/.exec(m[0])[1]), at: m.index });
  const res = {};
  starts.forEach((s, i) => {
    let t = body.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : body.length);
    t = t.replace(/<!--[\s\S]*?-->/g, ' ');
    t = t.replace(/<note\b[^>]*>[\s\S]*?<\/note>/g, ' ');
    if (/<note\b/.test(t)) throw new Error('nested/unclosed note in book ' + s.n);
    t = t.replace(/<title\b[^>]*>[.\s]*CAPUT\s+[IVXLCDM]+[.,\s]*<\/title>/g, ' ');
    t = t.replace(/<p\b[^>]*>[.\s]*CAPUT\s+[IVXLCDM]+[.,\s]*<\/p>/g, ' ');
    t = t.replace(/<title\b[^>]*>[.\s]*PRAEFATIO[.\s]*<\/title>/g, ' ');
    t = t.replace(/<pb\b[^>]*\/>/g, ' ');
    t = t.replace(/<milestone\b[^>]*\/>/g, '');
    t = t.replace(/<\/?(?:hi|sic|unclear|foreign)\b[^>]*>/g, '');
    t = t.replace(/(\p{L})-\s*<lb\b[^>]*\/>\s*(?:<lb\b[^>]*\/>\s*)*-\s*(?=\p{L})/gu, '$1');
    t = t.replace(/(\p{L})-\s*<lb\b[^>]*\/>\s*(?:<lb\b[^>]*\/>\s*)*(?=\p{L})/gu, '$1');
    t = t.replace(/<[^>]*>/g, ' ');
    t = t.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (mm, e) => {
      if (e[0] === '#') { const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return String.fromCodePoint(cp); }
      return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e] ?? mm;
    });
    res[s.n] = words(t);
  });
  return res;
}

function roundTrip(id, books) {
  let srcWords;
  try { srcWords = sourceWordsByBook(SRC[id]); } catch (e) { out.fail.push(`${id}: round-trip source extraction failed: ${e.message}`); return; }
  let allOK = true;
  const FURN = JSON.parse(fs.readFileSync(path.join(CORPUS, 'FURNITURE-REMOVED.json'), 'utf8')).removals.filter((r) => r.work === id);
  const CORR = JSON.parse(fs.readFileSync(path.join(CORPUS, 'CORRECTIONS.json'), 'utf8')).corrections;
  const CORR_W = CORR.filter((c) => (c.ref.split('.').length === 3) === (id === 'confessiones'));
  const totals = { removedTokens: 0, joins: 0, corrections: 0 };
  for (const b of books) {
    const exp = [];
    exp.push(...words(b.title));
    for (const c of b.chapters) { if (c.heading) exp.push(...words(c.heading)); for (const s of c.sections) exp.push(...words(s.text)); }
    const src = srcWords[b.book] || [];
    // Allowances: the logged furniture removals, hyphen joins and corrections of this book. Source == corpus + allowances, token by token.
    const bookOf = (ref) => Number(ref.split('.')[0]);
    const allow = [];
    for (const r of FURN.filter((x) => bookOf(x.ref) === b.book)) {
      if (r.rule === 'marginal-line-number' && r.hyphenJoin) continue; // consumed together with its hyphen-join entry
      allow.push({ kind: r.rule === 'hyphen-join' ? 'join' : 'remove', src: r.srcTokens, joined: r.joined, used: false, ref: r.ref, rule: r.rule });
    }
    for (const c of CORR_W.filter((x) => bookOf(x.ref) === b.book)) allow.push({ kind: 'correct', original: c.original, corrected: c.corrected, used: false, ref: c.ref, rule: 'correction' });
    let i = 0, j = 0, bad = null;
    while (i < src.length || j < exp.length) {
      if (i < src.length && j < exp.length && src[i] === exp[j]) { i++; j++; continue; }
      let hit = null;
      for (const a of allow) {
        if (a.used) continue;
        if (a.kind === 'remove' && a.src.every((t, k) => src[i + k] === t)) { hit = a; i += a.src.length; break; }
        if (a.kind === 'join' && a.src.every((t, k) => src[i + k] === t) && exp[j] === a.joined) { hit = a; i += a.src.length; j += 1; break; }
        if (a.kind === 'correct' && src[i] === a.original && exp[j] === a.corrected) { hit = a; i++; j++; break; }
      }
      if (!hit) { bad = { i, j }; break; }
      hit.used = true;
      if (hit.kind === 'remove') totals.removedTokens += hit.src.length; else if (hit.kind === 'join') totals.joins++; else totals.corrections++;
    }
    if (!bad) { const unused = allow.filter((a) => !a.used); if (unused.length) { bad = { i, j, unused }; } }
    if (!bad) continue;
    allOK = false;
    if (bad.unused) out.fail.push(`${id}: book ${b.book}: ${bad.unused.length} logged removal/correction(s) not found in the source (${bad.unused.slice(0, 3).map((a) => a.ref + ' ' + a.rule).join('; ')})`);
    else out.fail.push(`${id}: book ${b.book}: round-trip MISMATCH not explained by a logged removal/join/correction at source word ${bad.i} / corpus word ${bad.j} (normalized ${exp.length} words, source ${src.length}): normalized "...${exp.slice(Math.max(0, bad.j - 4), bad.j + 6).join(' ')}" vs source "...${src.slice(Math.max(0, bad.i - 4), bad.i + 6).join(' ')}"`);
  }
  if (allOK) ok(`${id}: round-trip: source words == corpus words + logged furniture removals (${totals.removedTokens} tokens) + hyphen joins (${totals.joins}) + corrections (${totals.corrections}), token by token, for all ${books.length} books; every log entry matched exactly once`);
}

// ---- run
const results = {};
for (const id of Object.keys(NBOOKS)) {
  try { results[id] = checkWork(id); } catch (e) { out.fail.push(`${id}: exception during checks: ${e.stack}`); continue; }
  roundTrip(id, results[id].books);
}

// ---- collation outputs, corrections, source.file
for (const f of ['COLLATION.md', 'collation.json', 'CORRECTIONS.json', 'FURNITURE-REMOVED.json']) fs.existsSync(path.join(CORPUS, f)) ? ok('corpus/' + f + ' exists') : out.fail.push('corpus/' + f + ' is missing (run the two-pass pipeline, see orthotext/README.md)');
if (fs.existsSync(path.join(HERE, 'corrections.generated.json'))) ok('orthotext/corrections.generated.json exists'); else out.fail.push('orthotext/corrections.generated.json is missing');
try {
  const col = JSON.parse(fs.readFileSync(path.join(CORPUS, 'collation.json'), 'utf8'));
  const corr = JSON.parse(fs.readFileSync(path.join(CORPUS, 'CORRECTIONS.json'), 'utf8'));
  const gen = JSON.parse(fs.readFileSync(path.join(HERE, 'corrections.generated.json'), 'utf8'));
  corr.count === corr.corrections.length ? ok('CORRECTIONS.json count field matches its list (' + corr.count + ')') : out.fail.push('CORRECTIONS.json count differs from list length');
  gen.corrections.length === corr.corrections.filter((c) => c.class !== 'supplement').length ? ok('corrections.generated.json and CORRECTIONS.json hold the same number of corrections (' + gen.corrections.length + ')') : out.fail.push('corrections.generated.json (' + gen.corrections.length + ') and CORRECTIONS.json (' + corr.corrections.length + ') differ in size: pipeline not at its fixed point');
  const stale = log.furnitureStaleCorrections || [];
  stale.length ? out.fail.push(stale.length + ' stale correction(s) in normalize-log.json') : ok('no stale corrections');
  // each applied correction really is in the corpus at ref/idx
  const cache = {};
  let bad = 0;
  for (const c of corr.corrections) {
    const isC = c.ref.split('.').length === 3, wid = isC ? 'confessiones' : 'de-civitate-dei', bk = Number(c.ref.split('.')[0]);
    const key = wid + bk;
    if (!cache[key]) cache[key] = JSON.parse(fs.readFileSync(path.join(CORPUS, wid, 'book-' + String(bk).padStart(2, '0') + '.json'), 'utf8'));
    let t = null;
    for (const ch of cache[key].chapters) for (const s of ch.sections) if (s.ref === c.ref) t = words(s.text)[c.idx];
    if (t !== c.corrected) { bad++; out.fail.push('correction at ' + c.ref + ' idx ' + c.idx + ': corpus has "' + t + '", log says "' + c.corrected + '"'); }
  }
  if (!bad) ok('all ' + corr.corrections.length + ' corrections found in the corpus at their logged ref/index');
  // completeness flags
  const flagged = [...(col.outliers || []), ...(col.flaggedUnitsNotRatioOutliers || [])];
  for (const u of flagged) {
    if ((u.flags || []).includes('text-missing-in-csel')) problem('collation|' + u.work + '|' + u.unit + '|text-missing-in-csel', 'collation: ' + u.work + ' ' + u.unit + ' flagged: text missing in CSEL');
    if ((u.flags || []).includes('extra-in-csel')) out.warn.push('collation: ' + u.work + ' ' + u.unit + ' flagged: text extra in CSEL (absent from witness)  [WARN by design: witness may be incomplete]');
  }
  for (const u of col.textMissingInCsel || []) problem('collation|' + u.work + '|' + u.unit + '|text-missing-in-csel', 'collation: ' + u.work + ' ' + u.unit + ': text missing in CSEL');
  ok('collation: ' + (col.outliers || []).length + ' completeness outliers, ' + (col.textMissingInCsel || []).length + ' text-missing-in-CSEL units; flags checked against KNOWN-GAPS.json');
} catch (e) { out.fail.push('collation/corrections checks failed: ' + e.message); }
for (const [wid, f] of [['confessiones', 'data/stoa0040/stoa001/stoa0040.stoa001.opp-lat1.xml'], ['de-civitate-dei', 'data/stoa0040/stoa003/stoa0040.stoa003.opp-lat3.xml']]) {
  const sf = JSON.parse(fs.readFileSync(path.join(CORPUS, wid, 'work.json'), 'utf8')).source;
  sf.file === f && sf.repo === 'OpenGreekAndLatin/csel-dev' && sf.commit === '2813e3a52b4206df0324299e5110e5bd0d95cee4' ? ok(wid + ': work.json source.file/repo/commit are the repository values') : out.fail.push(wid + ': work.json source.file/repo/commit wrong: ' + JSON.stringify(sf));
}

// normalize-log irregularities must all be documented
const undocumented = [];
for (const r of log.irregularities) { const g = isKnown(r.key); if (!g) undocumented.push(r); else out.warn.push(`${r.work} book ${r.book} L${r.line}: ${r.kind}: ${r.detail.slice(0, 220)}  [known gap: ${g.id || g.key}]`); }
for (const r of undocumented) out.fail.push(`${r.work} book ${r.book} L${r.line}: ${r.kind}: ${r.detail}  [UNDOCUMENTED key=${r.key}]`);
if (!undocumented.length) ok(`all ${log.irregularities.length} normalization irregularities are documented in KNOWN-GAPS.json`);

// stale known gaps
for (const g of known) if (!knownUsed.has(g.key)) out.info.push(`known gap not triggered (stale?): ${g.key}`);

// ---- print
const dedupe = (a) => [...new Set(a)];
console.log('== PASS ==');
for (const m of out.pass) console.log('PASS ' + m);
console.log('\n== WARN (documented known gaps; non-fatal) == ' + out.warn.length);
for (const m of out.warn) console.log('WARN ' + m);
console.log('\n== INFO (short < ' + SHORT + ' words, long > ' + LONG + ' words, notes) == ' + out.info.length);
for (const m of dedupe(out.info)) console.log('INFO ' + m);
console.log('\n== FAIL == ' + out.fail.length);
for (const m of out.fail) console.log('FAIL ' + m);
console.log(`\nSUMMARY: ${out.pass.length} pass, ${out.warn.length} warn, ${out.fail.length} fail`);
process.exit(out.fail.length ? 1 : 0);
