#!/usr/bin/env node
// Orthotext collation: CSEL-derived corpus vs the Latin Wikisource witness (EVIDENCE ONLY).
// Run from R:  node orthotext/collate.mjs     (pipeline: normalize -> collate -> normalize, see orthotext/README.md)
// Writes corpus/COLLATION.md, corpus/collation.json, corpus/CORRECTIONS.json and orthotext/corrections.generated.json.
// The witness is never copied into the corpus: it only decides which class (ii)/(iii) CSEL tokens may be re-spelled with a
// spelling that CSEL itself attests at least twice elsewhere.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseConfBook, parseDcdFile, romanVal } from './wiki.mjs';
import { key0, key1, orthRulesNeeded, ORTH_NAMES, impossibleReason, isGreek, editDistance, tokensOf, WORK_IDS } from './lib.mjs';
import { diffKeys, blocksOf, pairBlock } from './diff.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(HERE, '..');
const CORPUS = path.join(R, 'corpus');
const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJSON = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 2) + '\n');

const RATIO_LO = 0.9, RATIO_HI = 1.1, SIM_MIN = 0.9, RUN_MIN = 8, GRAM = 4, MAX_CORR_ED = 2, MIN_ATTEST = 2;
const manifest = readJSON(path.join(R, 'sources/raw/wikisource/manifest.json'));

// ------------------------------------------------------------------ load CSEL units (corrections reverted => uncorrected)
function loadCsel() {
  const sidePath = path.join(CORPUS, 'normalize-side.json');
  if (!fs.existsSync(sidePath)) throw new Error('corpus/normalize-side.json missing: run node orthotext/normalize.mjs first');
  const side = readJSON(sidePath);
  const revert = new Map();
  for (const c of side.corrections) { if (!revert.has(c.ref)) revert.set(c.ref, []); revert.get(c.ref).push(c); }
  const units = {};
  for (const id of WORK_IDS) {
    units[id] = [];
    const work = readJSON(path.join(CORPUS, id, 'work.json'));
    for (const row of work.books) {
      const bj = readJSON(path.join(CORPUS, id, row.file));
      for (const c of bj.chapters) for (const s of c.sections) {
        const toks = tokensOf(s.text);
        for (const r of revert.get(s.ref) || []) { if (toks[r.idx] !== r.corrected) throw new Error(`cannot revert correction at ${s.ref}[${r.idx}]`); toks[r.idx] = r.original; }
        const sic = new Set(side.sic[s.ref] || []);
        units[id].push({ firstPara: cmpToks(tokensOf(s.text.split('\n')[0]).map((w) => ({ w }))), paraCount: s.text.split('\n').length, work: id, book: bj.book, chapter: c.n, section: s.n, ref: s.ref, id: id === 'confessiones' ? `${bj.book}.${s.n}` : `${bj.book}.${c.n}`, tokens: toks.map((w, idx) => ({ w, idx, sic: sic.has(idx), ref: s.ref })) });
      }
    }
  }
  return { units, side };
}

const mkTok = (t) => { t.k0 = key0(t.w); t.k1 = key1(t.k0); return t; };
const cmpToks = (toks) => toks.map(mkTok).filter((t) => t.k0);
const wToks = (text) => cmpToks(tokensOf(text).map((w, idx) => ({ w, idx })));

// ------------------------------------------------------------------ witness units
function loadWitness() {
  const base = path.join(R, 'sources/raw/wikisource');
  const conf = {}, dcd = {}, notes = { confAnomalies: [], dcdAnomalies: [], dcdPre: [], dcdNumeralFixes: [] };
  for (let b = 1; b <= 13; b++) {
    const { units, anomalies } = parseConfBook(path.join(base, 'confessiones', `book-${String(b).padStart(2, '0')}.wiki`), b);
    for (const u of units) conf[`${b}.${u.section}`] = { id: `${b}.${u.section}`, book: b, chapter: u.chapter, section: u.section, tokens: wToks(u.text), line: u.line };
    for (const a of anomalies) if (!/__NOTOC__/.test(a)) notes.confAnomalies.push(`book ${b}: ${a}`);
  }
  for (let b = 1; b <= 22; b++) {
    const { units, anomalies, pre } = parseDcdFile(path.join(base, 'de-civitate-dei', `book-${String(b).padStart(2, '0')}.wiki`));
    dcd[b] = [];
    const raw = units.map((u) => (u.label === 'Pr' ? 'pr' : romanVal(u.label)));
    let prev = 0;
    units.forEach((u, i) => {
      let n = raw[i];
      if (n !== 'pr') {
        const next = raw.slice(i + 1).find((x) => x !== 'pr');
        if (n <= prev || (next !== undefined && n >= next)) {
          const fix = prev + 1;
          if (next === undefined || fix < next) { notes.dcdNumeralFixes.push(`book ${b}: witness label [${u.label}] (=${n}) sits between ${prev} and ${next ?? 'end'}; read as ${fix}`); n = fix; }
          else notes.dcdNumeralFixes.push(`book ${b}: witness label [${u.label}] (=${n}) out of sequence and not repairable (prev ${prev}, next ${next ?? 'end'}); used as printed`);
        }
        prev = n;
      }
      dcd[b].push({ id: `${b}.${n}`, book: b, label: u.label, n, tokens: wToks(u.text), line: u.line, how: u.how });
    });
    for (const a of anomalies) notes.dcdAnomalies.push(`book ${b}: ${a}`);
    if (pre) notes.dcdPre.push({ book: b, text: pre });
  }
  const pro = parseDcdFile(path.join(base, 'de-civitate-dei', 'prologus.wiki'));
  const prologus = { id: 'prologus', tokens: wToks(pro.pre + ' ' + pro.units.map((u) => u.text).join(' ')), units: pro.units.length };
  return { conf, dcd, prologus, notes };
}

// ------------------------------------------------------------------ n-gram index (location of runs)
function gramIndex(unitsById) {
  const idx = new Map();
  for (const [uid, toks] of unitsById) for (let i = 0; i + GRAM <= toks.length; i++) {
    const g = toks.slice(i, i + GRAM).map((t) => t.k1).join(' ');
    if (!idx.has(g)) idx.set(g, uid);
  }
  return idx;
}
function locate(run, idx) {
  let found = 0, total = 0;
  const hist = new Map();
  for (let i = 0; i + GRAM <= run.length; i++) {
    total++;
    const g = run.slice(i, i + GRAM).map((t) => t.k1).join(' ');
    if (idx.has(g)) { found++; const u = idx.get(g); hist.set(u, (hist.get(u) || 0) + 1); }
  }
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1])[0];
  return { frac: total ? found / total : 0, unit: top ? top[0] : null };
}

// ------------------------------------------------------------------ compare one group
const ctxOf = (toks, i, b = 4, a = 9) => toks.slice(Math.max(0, i - b), i + a).map((t) => t.w).join(' ');
function compare(ct, wt) {
  const k0a = ct.map((t) => t.k0), k0b = wt.map((t) => t.k0);
  const m0 = diffKeys(k0a, k0b);
  const sim0 = ct.length + wt.length ? (2 * m0.length) / (ct.length + wt.length) : 1;
  const bl0 = blocksOf(m0, ct.length, wt.length);
  const fd = bl0.length ? bl0[0] : null;
  const firstDiv = fd ? { csel: ctxOf(ct, fd.ai), witness: ctxOf(wt, fd.bi), at: { csel: fd.ai, witness: fd.bi } } : null;
  const k1a = ct.map((t) => t.k1), k1b = wt.map((t) => t.k1);
  const m1 = diffKeys(k1a, k1b);
  const sim1 = ct.length + wt.length ? (2 * m1.length) / (ct.length + wt.length) : 1;
  const pairs = []; // classified substitutions
  let exact = 0, ortho = 0;
  for (const [i, j] of m1) {
    if (ct[i].k0 === wt[j].k0) exact++;
    else { ortho++; pairs.push({ cls: 'i', c: ct[i], w: wt[j] }); }
  }
  const notable = [];
  let cselOnly = 0, witOnly = 0;
  for (const blk of blocksOf(m1, ct.length, wt.length)) {
    const pr = pairBlock(blk, k1a, k1b);
    const usedA = new Set(pr.map((p) => p[0])), usedB = new Set(pr.map((p) => p[1]));
    for (const [i, j] of pr) {
      const c = ct[i], w = wt[j];
      let cls = 'iv', reason = null;
      if (c.k1 === w.k1) cls = 'i';
      else if ((reason = impossibleReason(c.w))) cls = 'ii';
      else if (c.sic) cls = 'iii';
      pairs.push({ cls, c, w, reason, inBlock: true, alen: blk.alen, blen: blk.blen });
    }
    const UA = [], UB = [];
    for (let i = blk.ai; i < blk.ai + blk.alen; i++) if (!usedA.has(i)) UA.push(ct[i]);
    for (let j = blk.bi; j < blk.bi + blk.blen; j++) if (!usedB.has(j)) UB.push(wt[j]);
    cselOnly += UA.length; witOnly += UB.length;
    if (UA.length >= RUN_MIN || UB.length >= RUN_MIN) {
      const kind = UA.length >= RUN_MIN && UB.length >= RUN_MIN && Math.min(UA.length, UB.length) >= 0.5 * Math.max(UA.length, UB.length) ? 'divergent' : UA.length >= RUN_MIN ? 'csel-only' : 'witness-only';
      notable.push({ kind, csel: UA, wit: UB, atC: blk.ai, atW: blk.bi, pure: blk.blen === 0, toEnd: blk.bi + blk.blen >= wt.length, nearW: wt.slice(Math.max(0, blk.bi - 2), blk.bi + blk.blen + 2), pre2: ct.slice(Math.max(0, blk.ai - 2), blk.ai).map((t) => t.k1) });
    }
  }
  return { n: ct.length, m: wt.length, sim0, sim1, firstDiv, pairs, exact, ortho, cselOnly, witOnly, notable, matches1: m1.length };
}

// ------------------------------------------------------------------ main
function main() {
  const { units: csel } = loadCsel();
  const wit = loadWitness();
  const cselById = {}; // id -> unit
  for (const w of WORK_IDS) { cselById[w] = new Map(); for (const u of csel[w]) { u.cmp = cmpToks(u.tokens); u.tokens.forEach((t) => { if (!t.k0) { t.k0 = ''; t.k1 = ''; } }); cselById[w].set(u.id, u); } }

  // ---- inventory + groups
  const groups = []; // {work, book, id, label, cunits:[unit], wunit:{tokens}|null, note}
  const inventory = { confessiones: [], 'de-civitate-dei': [] };
  const missing = { inWitness: [], inCsel: [] };
  const merged = [];
  for (let b = 1; b <= 13; b++) {
    const cu = csel.confessiones.filter((u) => u.book === b), wu = Object.values(wit.conf).filter((u) => u.book === b);
    inventory.confessiones.push({ book: b, csel: cu.length, witness: wu.length });
    for (const u of cu) { const w = wit.conf[u.id]; if (!w) missing.inWitness.push({ work: 'confessiones', unit: u.ref }); groups.push({ work: 'confessiones', book: b, id: u.id, label: u.ref, cunits: [u], wunit: w || null }); }
    for (const w of wu) if (!cselById.confessiones.has(w.id)) missing.inCsel.push({ work: 'confessiones', unit: w.id });
  }
  for (let b = 1; b <= 22; b++) {
    const cu = csel['de-civitate-dei'].filter((u) => u.book === b), wu = wit.dcd[b];
    const cPref = cu.filter((u) => u.chapter === 'pr').length, wPref = wu.filter((u) => u.n === 'pr').length;
    inventory['de-civitate-dei'].push({ book: b, csel: cu.length, cselPreface: cPref, cselNumbered: cu.length - cPref, witness: wu.length, witnessPreface: wPref, witnessNumbered: wu.length - wPref });
    const cNum = cu.filter((u) => u.chapter !== 'pr').map((u) => Number(u.chapter));
    const cMax = cNum.length ? Math.max(...cNum) : 0;
    // preface
    const cp = cu.find((u) => u.chapter === 'pr'), wp = wu.find((u) => u.n === 'pr');
    if (cp || wp) groups.push({ work: 'de-civitate-dei', book: b, id: `${b}.pr`, label: `${b}.pr`, cunits: cp ? [cp] : [], wunit: wp || null });
    const wn = wu.filter((u) => u.n !== 'pr').sort((x, y) => x.n - y.n);
    const covered = new Set();
    wn.forEach((w, i) => {
      const hi = i + 1 < wn.length ? wn[i + 1].n - 1 : Math.max(w.n, cMax);
      const cs = [];
      for (let n = w.n; n <= hi; n++) { const u = cselById['de-civitate-dei'].get(`${b}.${n}`); if (u) { cs.push(u); covered.add(n); } }
      groups.push({ work: 'de-civitate-dei', book: b, id: w.id, label: cs.length > 1 ? `${b}.${w.n}-${hi}` : `${b}.${w.n}`, cunits: cs, wunit: w, mergedRange: cs.length > 1 ? [w.n, hi] : null });
      if (cs.length > 1) merged.push({ book: b, witnessUnit: `${b}.${w.n}`, csel: cs.map((u) => u.ref), absentWitnessMarkers: cs.slice(1).map((u) => u.ref) });
      if (!cs.some((u) => u.chapter === String(w.n))) missing.inCsel.push({ work: 'de-civitate-dei', unit: w.id });
    });
    for (const u of cu) if (u.chapter !== 'pr' && !covered.has(Number(u.chapter))) { missing.inWitness.push({ work: 'de-civitate-dei', unit: u.ref }); groups.push({ work: 'de-civitate-dei', book: b, id: u.id, label: u.ref, cunits: [u], wunit: null }); }
    if (cp && !wp) missing.inWitness.push({ work: 'de-civitate-dei', unit: cp.ref });
    if (wp && !cp) missing.inCsel.push({ work: 'de-civitate-dei', unit: `${b}.pr` });
  }
  missing.inCsel.push({ work: 'de-civitate-dei', unit: 'prologus (Augustine\'s letter to Firmus; separate witness page, not part of the CSEL text)' });
  // merged-range groups: units covered by a range are not listed as missing in the witness text, but their marker is absent
  const markerAbsent = []; // filled after coverage is known

  // ---- indexes for run location
  const idxC = {}, idxW = {};
  for (let b = 1; b <= 13; b++) {
    idxC[`c${b}`] = gramIndex(new Map(csel.confessiones.filter((u) => u.book === b).map((u) => [u.ref, u.cmp])));
    idxW[`c${b}`] = gramIndex(new Map(Object.values(wit.conf).filter((u) => u.book === b).map((u) => [u.id, u.tokens])));
  }
  for (let b = 1; b <= 22; b++) {
    idxC[`d${b}`] = gramIndex(new Map(csel['de-civitate-dei'].filter((u) => u.book === b).map((u) => [u.ref, u.cmp])));
    idxW[`d${b}`] = gramIndex(new Map(wit.dcd[b].map((u) => [u.id, u.tokens])));
  }

  // ---- compare all groups
  const results = [];
  const allPairs = [];
  for (const g of groups) {
    const ct = g.cunits.flatMap((u) => u.cmp);
    const wt = g.wunit ? g.wunit.tokens : [];
    const res = compare(ct, wt);
    const ratio = res.m ? res.n / res.m : (res.n ? Infinity : 1);
    const r = { work: g.work, book: g.book, id: g.id, label: g.label, csel: res.n, witness: res.m, ratio, sim: res.sim0, sim1: res.sim1, orthographicSubst: res.ortho, firstDiv: res.firstDiv, merged: g.mergedRange, cselUnits: g.cunits.map((u) => u.ref), flags: [], cselOnly: res.cselOnly, witOnly: res.witOnly };
    results.push({ g, r, res });
    for (const p of res.pairs) allPairs.push({ g, ...p });
  }

  // ---- outliers + classification (every unit is classified; "outlier" = ratio/similarity/absence criterion)
  const outliers = [], flaggedOther = [];
  const quoteOf = (run) => run.slice(0, 10).map((t) => t.w).join(' ') + ' ...';
  for (const { g, r, res } of results) {
    const absentC = g.cunits.length === 0, absentW = !g.wunit;
    const isOut = absentC || absentW || r.ratio < RATIO_LO || r.ratio > RATIO_HI || r.sim < SIM_MIN;
    const key = g.work === 'confessiones' ? `c${g.book}` : `d${g.book}`;
    const labels = [], evidence = [];
    if (absentW) labels.push('unit-absent-in-witness');
    if (absentC) labels.push('text-missing-in-csel');
    if (g.mergedRange) {
      const cov = g.cunits.map((u) => ({ ref: u.ref, frac: locate(u.cmp, idxW[key]).frac }));
      const covered = cov.filter((c) => c.frac >= 0.5).map((c) => c.ref), absent = cov.filter((c) => c.frac < 0.5).map((c) => c.ref);
      if (covered.length > 1) { labels.push('witness-marker-absent'); evidence.push(`witness has no marker for chapter(s) ${covered.slice(1).join(', ')}; their text is present in the witness book and was compared merged with witness unit ${g.id}`); }
      if (absent.length) evidence.push(`CSEL chapter(s) ${absent.join(', ')} (compared merged with witness unit ${g.id}): <50% of their ${GRAM}-grams occur anywhere in the witness book`);
      r.mergedCoverage = cov.map((c) => ({ unit: c.ref, inWitnessBook: Math.round(c.frac * 1000) / 1000 }));
    }
    for (const nb of res.notable) {
      const qs = nb.csel.length ? `CSEL: "${quoteOf(nb.csel)}"` : '', qw = nb.wit.length ? `witness: "${quoteOf(nb.wit)}"` : '';
      if (nb.kind === 'divergent') {
        const lc = locate(nb.csel, idxW[key]), lw = locate(nb.wit, idxC[key]);
        labels.push('divergent-passage');
        evidence.push(`divergent passage: ${nb.csel.length} unmatched CSEL words (${qs}) vs ${nb.wit.length} unmatched witness words (${qw}); CSEL words found elsewhere in witness book ${Math.round(100 * lc.frac)}%, witness words found elsewhere in CSEL book ${Math.round(100 * lw.frac)}%`);
      } else if (nb.kind === 'witness-only') {
        const loc = locate(nb.wit, idxC[key]);
        if (loc.frac >= 0.5 && g.cunits.some((u) => u.ref === loc.unit)) { labels.push('reordered-or-repeated'); evidence.push(`witness-only run of ${nb.wit.length} words (${qw}) is found inside the same CSEL unit (${Math.round(100 * loc.frac)}%): repeated or transposed text, not an omission`); }
        else if (loc.frac < 0.5 && nb.nearW.some((t) => /\d/.test(t.w))) { labels.push('witness-extra'); evidence.push(`witness-only run of ${nb.wit.length} words (${qw}) contains numeric reference tokens (e.g. "${nb.nearW.find((t) => /\d/.test(t.w)).w}") and does not occur in the CSEL book: numbered outline/sub-heading material of the witness, not text of the work`); }
        else if (loc.frac < 0.5 && nb.toEnd) { labels.push('witness-trailing'); evidence.push(`witness-only run of ${nb.wit.length} words (${qw}) closes the witness unit after the last sentence both texts share, and occurs nowhere in the CSEL book: trailing material of the witness (the wording describes the codex/volume rather than continuing the argument)`); }
        else if (loc.frac >= 0.5) { labels.push('unit-boundary'); evidence.push(`witness-only run of ${nb.wit.length} words (${qw}) is found in CSEL unit ${loc.unit} (${Math.round(100 * loc.frac)}% of its ${GRAM}-grams): different unit boundary`); }
        else { labels.push('text-missing-in-csel'); evidence.push(`witness-only run of ${nb.wit.length} words (${qw}) occurs nowhere in the CSEL book (${Math.round(100 * loc.frac)}% of ${GRAM}-grams found)`); }
      } else {
        const loc = locate(nb.csel, idxW[key]);
        const eye = nb.pure && nb.pre2.length === 2 && nb.csel.length >= 2 && nb.csel.slice(-2).every((t, i) => t.k1 === nb.pre2[i]);
        const odd = nb.csel.filter((t) => impossibleReason(t.w) || /^[A-Z]{2,}$/.test(t.w)).length / nb.csel.length;
        if (loc.frac < 0.5 && nb.atC === 0 && g.cunits.length && Math.abs(nb.csel.length - g.cunits[0].firstPara.length) <= 1) { labels.push('extra-in-csel'); evidence.push(`CSEL-only run of ${nb.csel.length} words (${qs}) is exactly the first paragraph of the CSEL unit and absent from the witness: capitulum/heading text sitting in the body text`); }
        else if (loc.frac >= 0.5 && String(loc.unit) === String(g.id)) { labels.push('reordered-or-repeated'); evidence.push(`CSEL-only run of ${nb.csel.length} words (${qs}) is found inside the same witness unit (${Math.round(100 * loc.frac)}%): repeated or transposed text`); }
        else if (loc.frac >= 0.5) { labels.push('unit-boundary'); evidence.push(`CSEL-only run of ${nb.csel.length} words (${qs}) is found in witness unit ${loc.unit} (${Math.round(100 * loc.frac)}%): different unit boundary`); }
        else if (odd >= 0.3) { labels.push('extra-in-csel'); evidence.push(`CSEL-only run of ${nb.csel.length} words (${qs}) looks like apparatus/OCR noise (${Math.round(100 * odd)}% impossible/capital tokens) and is absent from the witness`); }
        else { labels.push('missing-in-witness'); evidence.push(`CSEL-only run of ${nb.csel.length} words (${qs}) is ordinary Latin that the witness book lacks${eye ? ' (it ends with the same two words that precede it: possible eye-skip/haplography in the witness)' : ''}`); }
      }
    }
    if (g.work === 'de-civitate-dei' && g.cunits.length && g.wunit && !labels.includes('extra-in-csel')) {
      const u0 = g.cunits[0], fp = u0.firstPara;
      if (fp.length >= 4 && fp.length <= 60 && u0.paraCount > 1) {
        const wg = new Set();
        for (let i = 0; i + GRAM <= g.wunit.tokens.length; i++) wg.add(g.wunit.tokens.slice(i, i + GRAM).map((t) => t.k1).join(' '));
        let tot = 0, hit = 0;
        for (let i = 0; i + GRAM <= fp.length; i++) { tot++; if (wg.has(fp.slice(i, i + GRAM).map((t) => t.k1).join(' '))) hit++; }
        if (tot && hit / tot < 0.4) { labels.push('extra-in-csel'); evidence.push(`the first paragraph of the CSEL unit (${fp.length} words: "${fp.slice(0, 12).map((t) => t.w).join(' ')} ...") is not in the witness unit (${Math.round(100 * hit / tot)}% of its ${GRAM}-grams) and reads as a capitulum/heading that sits in the body text`); }
      }
    }
    if (isOut && !res.notable.length && !labels.length) { labels.push('diffuse'); evidence.push(`no unmatched run of >=${RUN_MIN} words; ${res.cselOnly} CSEL-only and ${res.witOnly} witness-only words in small scattered differences (${res.ortho} orthographic substitutions)`); }
    r.flags = [...new Set(labels)];
    r.evidence = evidence;
    r.isOutlier = isOut;
    if (isOut) outliers.push(r); else if (labels.length) flaggedOther.push(r);
  }
  for (const { g, r } of results) if (r.mergedCoverage) for (const c of r.mergedCoverage.slice(1)) {
    if (c.inWitnessBook >= 0.5) markerAbsent.push({ work: g.work, unit: c.unit, mergedInto: g.id, coverage: c.inWitnessBook });
    else missing.inWitness.push({ work: g.work, unit: c.unit, note: 'chapter text absent from witness book (coverage ' + c.inWitnessBook + ')' });
  }
  const OUTLIER_TEXT_MISSING = [...outliers, ...flaggedOther].filter((o) => o.flags.includes('text-missing-in-csel'));

  // ---- word differences
  const classes = ['i', 'ii', 'iii', 'iv'];
  const stats = {};
  const statOf = (w, b) => (stats[`${w}|${b}`] ||= { work: w, book: b, i: 0, ii: 0, iii: 0, iv: 0, exact: 0, cselOnly: 0, witOnly: 0, words: 0 });
  for (const { g, res } of results) { const s = statOf(g.work, g.book); s.exact += res.exact; s.cselOnly += res.cselOnly; s.witOnly += res.witOnly; s.words += res.n; }
  const ruleHist = {}, ruleCombo = {}, iiReasons = {};
  for (const p of allPairs) {
    statOf(p.g.work, p.g.book)[p.cls]++;
    if (p.cls === 'i') { const need = orthRulesNeeded(p.c.k0, p.w.k0) || ['?']; need.forEach((n) => { ruleHist[n] = (ruleHist[n] || 0) + 1; }); const ck = need.join(' + '); ruleCombo[ck] = (ruleCombo[ck] || 0) + 1; }
    if (p.cls === 'ii') { const k = p.reason + (isGreek(p.c.w) ? ' (Greek script)' : ''); iiReasons[k] = (iiReasons[k] || 0) + 1; }
  }

  // ---- corrections
  const att = new Map(); // k0 -> Map(spelling -> count) over all CSEL tokens that are not class ii/iii
  let totalII = 0, totalIII = 0, totalIIGreek = 0, sicTotal = 0, sicAgree = 0;
  const impossibleTokens = [];
  for (const w of WORK_IDS) for (const u of csel[w]) for (const t of u.tokens) {
    const reason = impossibleReason(t.w);
    if (reason) { totalII++; if (isGreek(t.w)) totalIIGreek++; impossibleTokens.push({ ref: u.ref, idx: t.idx, tok: t.w, reason }); continue; }
    if (t.sic) { totalIII++; continue; }
    const k = key0(t.w);
    if (!k) continue;
    const [lead, core] = splitCore(t.w);
    if (!att.has(k)) att.set(k, new Map());
    const m = att.get(k); m.set(core, (m.get(core) || 0) + 1);
  }
  const corrections = [];
  const corrKey = new Set();
  for (const p of allPairs) {
    if ((p.cls !== 'ii' && p.cls !== 'iii')) continue;
    const wk = p.w.k0;
    if (!wk || /\d/.test(wk)) continue;
    if (p.c.k0 === wk) continue;
    const ed = editDistance(p.c.k0, wk, MAX_CORR_ED);
    if (ed > MAX_CORR_ED) continue;
    const forms = att.get(wk);
    if (!forms) continue;
    const total = [...forms.values()].reduce((a, b) => a + b, 0);
    if (total < MIN_ATTEST) continue;
    const [lead, core, trail] = splitCore(p.c.w);
    const startsLetter = /^\p{L}/u.test(p.c.w);
    // the CSEL-attested spelling: most frequent core form (ties: lexicographic)
    let cands = [...forms.entries()];
    let spelling;
    if (startsLetter) {
      const folded = new Map();
      for (const [f, n] of cands) { const lf = f[0].toLowerCase() + f.slice(1); const base = /^[A-Z]{2,}$/.test(f) ? f : lf; folded.set(base, (folded.get(base) || 0) + n); }
      cands = [...folded.entries()];
    }
    cands.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    spelling = cands[0][0];
    if (startsLetter && /^\p{Lu}/u.test(core) && !/^[A-Z]{2,}$/.test(spelling)) spelling = spelling[0].toUpperCase() + spelling.slice(1);
    const corrected = lead + spelling + trail;
    if (corrected === p.c.w) continue;
    const kk = `${p.c.ref}#${p.c.idx}`;
    if (corrKey.has(kk)) continue;
    corrKey.add(kk);
    corrections.push({ ref: p.c.ref, idx: p.c.idx, original: p.c.w, corrected, class: p.cls, reason: p.cls === 'ii' ? p.reason : 'sic', witness: p.w.w, attestations: total, editDistance: ed, originalKeyAttestedElsewhere: [...(att.get(p.c.k0) || new Map()).values()].reduce((a, b) => a + b, 0) });
  }
  corrections.sort((a, b) => (a.ref === b.ref ? a.idx - b.idx : refCmp(a.ref, b.ref)));
  // ---- human review layer (orthotext/corrections.review.json): exclusions and spelling overrides, each must match exactly one generated correction
  const reviewFile = path.join(HERE, 'corrections.review.json');
  let reviewExcluded = [];
  if (fs.existsSync(reviewFile)) {
    const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
    const hit = (r) => corrections.filter((c) => c.ref === r.ref && c.original === r.original);
    for (const r of [...(review.exclude || []), ...(review.override || [])]) {
      if (hit(r).length !== 1) throw new Error('corrections.review.json entry does not match exactly one generated correction: ' + r.ref + ' ' + r.original + ' (' + hit(r).length + ')');
    }
    for (const r of review.override || []) { const c = hit(r)[0]; c.ruleCorrected = c.corrected; c.corrected = r.corrected; c.review = 'override: ' + r.reason; }
    for (const r of review.exclude || []) { const c = hit(r)[0]; reviewExcluded.push({ ...c, review: 'excluded: ' + r.reason }); }
    const drop = new Set(reviewExcluded.map((c) => c.ref + '|' + c.idx));
    for (let i = corrections.length - 1; i >= 0; i--) if (drop.has(corrections[i].ref + '|' + corrections[i].idx)) corrections.splice(i, 1);
    fs.writeFileSync(path.join(CORPUS, 'CORRECTIONS-REJECTED.json'), JSON.stringify({ description: 'Rule-generated corrections rejected on human review; these tokens stay exactly as in the source.', count: reviewExcluded.length, rejected: reviewExcluded }, null, 2) + String.fromCharCode(10));
  }

  // ---- unreconciled counts
  const corrII = corrections.filter((c) => c.class === 'ii').length, corrIII = corrections.filter((c) => c.class === 'iii').length;
  const pairII = allPairs.filter((p) => p.cls === 'ii').length, pairIII = allPairs.filter((p) => p.cls === 'iii').length, pairIV = allPairs.filter((p) => p.cls === 'iv').length;
  const unreconciled = {
    ii: { tokensInCorpus: totalII, ofWhichGreekScript: totalIIGreek, differingSubstitutions: pairII, corrected: corrII, unreconciled: totalII - corrII },
    iii: { sicTokensInCorpus: totalIII, differingSubstitutions: pairIII, corrected: corrIII, unreconciledDiffering: pairIII - corrIII, sicTokensAgreeingOrUncompared: totalIII - pairIII },
    iv: { substitutions: pairIV, corrected: 0, unreconciled: pairIV },
  };

  // ---- class iv frequency + samples
  const freq = new Map();
  const ivItems = [];
  for (const p of allPairs) if (p.cls === 'iv') {
    const a = splitCore(p.c.w)[1].toLowerCase(), b = splitCore(p.w.w)[1].toLowerCase();
    const k = `${a} -> ${b}`;
    freq.set(k, (freq.get(k) || 0) + 1);
    ivItems.push({ ref: p.c.ref, idx: p.c.idx, csel: p.c.w, witness: p.w.w });
  }
  const top60 = [...freq.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 60).map(([k, n]) => ({ pair: k, count: n }));
  const step = Math.max(1, Math.floor(ivItems.length / 60));
  const sample60 = []; for (let i = 0; i < ivItems.length && sample60.length < 60; i += step) sample60.push(ivItems[i]);
  const classII = allPairs.filter((p) => p.cls === 'ii').map((p) => ({ ref: p.c.ref, idx: p.c.idx, csel: p.c.w, witness: p.w.w, reason: p.reason, corrected: corrKey.has(`${p.c.ref}#${p.c.idx}`) }));
  const classIII = allPairs.filter((p) => p.cls === 'iii').map((p) => ({ ref: p.c.ref, idx: p.c.idx, csel: p.c.w, witness: p.w.w, corrected: corrKey.has(`${p.c.ref}#${p.c.idx}`) }));
  const impossibleUnpaired = impossibleTokens.filter((t) => !classII.some((c) => c.ref === t.ref && c.idx === t.idx));

  // ---- outputs
  const wordsTotal = Object.fromEntries(WORK_IDS.map((w) => [w, results.filter((x) => x.g.work === w).reduce((a, x) => a + x.res.n, 0)]));
  const witTotal = Object.fromEntries(WORK_IDS.map((w) => [w, results.filter((x) => x.g.work === w).reduce((a, x) => a + x.res.m, 0)]));
  const unitRows = results.map(({ r }) => ({ work: r.work, book: r.book, unit: r.label, csel: r.csel, witness: r.witness, ratio: Number.isFinite(r.ratio) ? Math.round(r.ratio * 1000) / 1000 : null, similarity: Math.round(r.sim * 1000) / 1000, similarityOrthFolded: Math.round(r.sim1 * 1000) / 1000, outlier: outliers.includes(r) }));
  const collation = {
    description: 'Collation of the CSEL-derived corpus (uncorrected tokens) against the Latin Wikisource witness. Evidence only; see COLLATION.md.',
    witness: { source: 'la.wikisource.org', revisions: manifest.files.map((f) => ({ title: f.page_title || f.requested_title, revid: f.revid, timestamp: f.timestamp })) },
    parameters: { ratioRange: [RATIO_LO, RATIO_HI], minSimilarity: SIM_MIN, runMin: RUN_MIN, gram: GRAM, maxCorrectionEditDistance: MAX_CORR_ED, minAttestations: MIN_ATTEST },
    inventory, unitsMissingInWitness: missing.inWitness, unitsMissingInCsel: missing.inCsel, witnessMarkerAbsent: markerAbsent, mergedRanges: merged,
    witnessNotes: wit.notes,
    totals: { csel: wordsTotal, witness: witTotal, units: unitRows.length },
    units: unitRows,
    flaggedUnitsNotRatioOutliers: flaggedOther.map((o) => ({ work: o.work, book: o.book, unit: o.label, csel: o.csel, witness: o.witness, similarity: Math.round(o.sim * 1000) / 1000, flags: o.flags, evidence: o.evidence })),
    outliers: outliers.map((o) => ({ work: o.work, book: o.book, unit: o.label, csel: o.csel, witness: o.witness, ratio: Number.isFinite(o.ratio) ? Math.round(o.ratio * 1000) / 1000 : null, similarity: Math.round(o.sim * 1000) / 1000, flags: o.flags, firstDivergence: o.firstDiv, evidence: o.evidence, cselUnits: o.cselUnits, mergedCoverage: o.mergedCoverage || undefined })),
    textMissingInCsel: OUTLIER_TEXT_MISSING.map((o) => `${o.work}|${o.label}`),
    differences: { byBook: Object.values(stats), orthographicRuleHistogram: ruleHist, orthographicRuleCombinations: ruleCombo, classIIReasons: iiReasons, classII, classIII, impossibleTokensWithoutWitnessPartner: impossibleUnpaired, topClassIV: top60, sampleClassIV: sample60, classIVCount: ivItems.length },
    corrections: { count: corrections.length, byClass: { ii: corrII, iii: corrIII } },
    unreconciled,
  };
  writeJSON(path.join(CORPUS, 'collation.json'), collation);
  writeJSON(path.join(HERE, 'corrections.generated.json'), { description: 'Generated by collate.mjs; read by normalize.mjs (pass 2). Do not edit by hand.', corrections });
  writeJSON(path.join(CORPUS, 'CORRECTIONS.json'), { description: 'The only wording changes made to the corpus: class (ii)/(iii) tokens replaced by the CSEL-attested spelling of the aligned witness token (see COLLATION.md). Generated by collate.mjs, applied by normalize.mjs.', count: corrections.length, corrections });
  fs.writeFileSync(path.join(CORPUS, 'COLLATION.md'), buildMd({ collation, results, outliers, flaggedOther, stats, corrections, wit, csel, ruleHist, ruleCombo, iiReasons, top60, sample60, unreconciled, classII, classIII, impossibleUnpaired, groups }));
  console.log(`collate: units ${unitRows.length}, outliers ${outliers.length} (text-missing-in-CSEL: ${OUTLIER_TEXT_MISSING.length}), substitutions i/ii/iii/iv = ${['i', 'ii', 'iii', 'iv'].map((c) => allPairs.filter((p) => p.cls === c).length).join('/')}, corrections ${corrections.length}`);
}

// token core split that keeps digits inside the core but returns only punctuation (not digits) as lead/trail
function splitCore(tok) {
  const m = /^([^\p{L}]*)(.*?)([^\p{L}]*)$/su.exec(tok);
  if (!/\p{L}/u.test(tok)) return ['', tok.replace(/[^\p{L}\p{N}]/gu, ''), tok.replace(/[\p{L}\p{N}]/gu, '').length ? '' : ''];
  const keepPunct = (s) => s.replace(/\p{N}/gu, '');
  let core = m[2];
  const lead = keepPunct(m[1]), trail = keepPunct(m[3]);
  // digits inside the leading/trailing runs belong to the damaged core, not to the punctuation
  return [lead, core, trail];
}
function refCmp(a, b) {
  const pa = a.split('.').map((x) => (x === 'pr' ? 0 : Number(x))), pb = b.split('.').map((x) => (x === 'pr' ? 0 : Number(x)));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

// ------------------------------------------------------------------ report
function buildMd(ctx) {
  const { collation, results, outliers, flaggedOther, stats, corrections, wit, ruleHist, ruleCombo, iiReasons, top60, sample60, unreconciled, classII, classIII, impossibleUnpaired } = ctx;
  const L = [];
  const P = (s = '') => L.push(s);
  const pct = (x) => (Math.round(x * 1000) / 10).toFixed(1) + '%';
  const q = (s) => '`' + String(s).replace(/`/g, "'").replace(/\|/g, '/') + '`';
  P('# Orthotext collation: CSEL-derived corpus vs Latin Wikisource witness');
  P();
  P('Generated by `orthotext/collate.mjs` (deterministic). The witness (Latin Wikisource, itself derived from thelatinlibrary.com, no stated print edition, classical u/v spelling in the Confessiones) is **evidence only**; its wording is never copied into the corpus. CSEL text compared is the *uncorrected* normalized text (corrections from the previous pass are reverted before comparing), so this file is the same before and after the second normalize pass.');
  P();
  P('Witness revisions: see `corpus/collation.json` (`witness.revisions`; revision ids come from `sources/raw/wikisource/manifest.json`).');
  P();
  P('## 1. Method');
  P();
  P('- **Comparison key K0**: lowercase, diacritics removed, every non-letter/non-digit removed, `v`->`u`, `j`->`i`. Tokens whose K0 is empty (isolated punctuation) are ignored on both sides. Digits are kept, so a token containing a digit never equals a Latin word.');
  P('- **Alignment**: Myers O(ND) diff on keys (common prefix/suffix trimmed; patience-anchor fallback for very different texts), then Needleman-Wunsch pairing of the unmatched tokens inside each change block (pair accepted when normalised edit distance <= 0.6). Completeness similarity = 2 x matched tokens / (CSEL tokens + witness tokens) on K0. Word differences are aligned on K1 (K0 plus the orthographic folds below) so that spelling variants stay aligned.');
  P('- **Orthographic folds K1** (class i = the two tokens become equal under these rules; the rule(s) *necessary* for equality are counted):');
  ORTH_NAMES.forEach((n) => P(`  - ${n}`));
  P('  The `-is/-es`, single/double-consonant and `h`-omission folds can also merge genuinely different word forms (e.g. hominis/homines, anus/annus); such pairs are counted as class i here, so class i is an upper bound for "pure spelling".');
  P('- **Classes of substitution** (checked in this order for a CSEL token aligned to a different witness token): (i) K1-equal = orthographic only; (ii) CSEL token impossible as Latin print: contains a digit, an internal capital (capital after the first letter in a token that also has lower-case letters) or a non-Latin letter; (iii) CSEL token was inside a source `<sic>` (flag kept through normalization in `corpus/normalize-side.json`, not in the corpus text); (iv) everything else.');
  P(`- **Corrections** (only place where corpus wording may change): a class (ii) or (iii) token is re-spelled only when (a) the aligned witness token differs, (b) K0 edit distance between the two is <= ${MAX_CORR_ED}, and (c) the witness token's K0 key is attested at least ${MIN_ATTEST} times elsewhere in the CSEL corpus (both works, tokens that are not class ii/iii). The replacement is the most frequent CSEL spelling with that key (initial capitalisation and attached punctuation of the original token are kept), so the corpus keeps CSEL orthography. Digit characters of the original are not "punctuation": they are replaced together with the damaged core.`);
  P();

  P('## 2. Unit inventory');
  P();
  P('### Confessiones (unit = section; witness headings `== book.chapter.section ==`)');
  P();
  P('| Book | CSEL sections | Witness sections |');
  P('|---|---|---|');
  for (const r of collation.inventory.confessiones) P(`| ${r.book} | ${r.csel} | ${r.witness}${r.csel !== r.witness ? ' **differs**' : ''} |`);
  const tc = collation.inventory.confessiones;
  P(`| **Total** | **${tc.reduce((a, r) => a + r.csel, 0)}** | **${tc.reduce((a, r) => a + r.witness, 0)}** |`);
  P();
  P('### De civitate Dei (unit = chapter; the witness marks chapters `[XIV]` inline or `==[XIV]==` as a heading, and `[Pr]` for the preface)');
  P();
  P('| Book | CSEL units (pr + numbered) | Witness units (pr + numbered) |');
  P('|---|---|---|');
  for (const r of collation.inventory['de-civitate-dei']) P(`| ${r.book} | ${r.csel} (${r.cselPreface} + ${r.cselNumbered}) | ${r.witness} (${r.witnessPreface} + ${r.witnessNumbered})${r.cselNumbered !== r.witnessNumbered ? ' **differs**' : ''} |`);
  const td = collation.inventory['de-civitate-dei'];
  P(`| **Total** | **${td.reduce((a, r) => a + r.csel, 0)}** | **${td.reduce((a, r) => a + r.witness, 0)}** |`);
  P();
  P('Prefaces: CSEL has a preface unit in books 1, 5, 6, 7 (`pr`). The witness has `[Pr]` markers in exactly the books listed in the table (preface column); it has no preface for other books. In the witness, book 5 and book 7 pages carry a title line ("AUGUSTINI DE CIVITATE DEI LIBER ...") before the first marker, which is page furniture and excluded. The witness also has a separate page `De civitate Dei/Prologus` (the letter of Augustine to Firmus about dividing the work into codices, ' + wit.prologus.tokens.length + ' words, no chapter markers); that letter is not part of the CSEL text and is reported as a witness-only unit, not as missing text.'.replace("' + wit.prologus.tokens.length + '", String(wit.prologus.tokens.length)));
  P();
  P('Units present in one text and absent in the other (by unit marker):');
  P();
  P(`- Absent in the witness (CSEL unit has no witness marker): ${collation.unitsMissingInWitness.length}${collation.unitsMissingInWitness.length ? ' - ' + collation.unitsMissingInWitness.map((x) => x.unit).join(', ') : ''}.`);
  P(`- Absent in CSEL (witness unit with no CSEL counterpart): ${collation.unitsMissingInCsel.length} - ${collation.unitsMissingInCsel.map((x) => x.unit).join(', ')}.`);
  P(`- Witness chapter markers that are absent although the CSEL chapter exists (text sits inside the preceding witness unit; compared merged, ${collation.witnessMarkerAbsent.length}): ` + (collation.witnessMarkerAbsent.length ? collation.witnessMarkerAbsent.map((x) => `${x.unit} (inside witness ${x.mergedInto})`).join(', ') : 'none') + '.');
  P();
  if (wit.notes.dcdNumeralFixes.length) { P('Witness numeral repairs (label out of sequence between its neighbours):'); P(); wit.notes.dcdNumeralFixes.forEach((x) => P(`- ${x}`)); P(); }
  if (wit.notes.confAnomalies.length || wit.notes.dcdAnomalies.length) { P('Other witness parsing anomalies: ' + [...wit.notes.confAnomalies, ...wit.notes.dcdAnomalies].join('; ') + '.'); P(); }
  if (wit.notes.dcdPre.length) { P('Text before the first marker in witness pages: ' + wit.notes.dcdPre.map((x) => `book ${x.book}: "${x.text.slice(0, 60)}"`).join('; ') + '.'); P(); }

  P('## 3. Completeness');
  P();
  P(`Per unit: word count (tokens with a non-empty key) in CSEL and witness, ratio CSEL/witness and K0 token-alignment similarity. Outlier = ratio outside ${RATIO_LO}-${RATIO_HI}, or similarity < ${SIM_MIN}, or unit absent on one side. Every outlier is listed below.`);
  P();
  P('| Work | Book | CSEL words | Witness words | Ratio | Mean unit similarity | Units | Outliers |');
  P('|---|---|---|---|---|---|---|---|');
  for (const w of WORK_IDS) {
    const books = [...new Set(results.filter((x) => x.g.work === w).map((x) => x.g.book))];
    for (const b of books) {
      const rs = results.filter((x) => x.g.work === w && x.g.book === b);
      const c = rs.reduce((a, x) => a + x.res.n, 0), m = rs.reduce((a, x) => a + x.res.m, 0);
      const sim = rs.reduce((a, x) => a + x.r.sim, 0) / rs.length;
      P(`| ${w === 'confessiones' ? 'Conf' : 'DCD'} | ${b} | ${c} | ${m} | ${m ? (c / m).toFixed(3) : '-'} | ${sim.toFixed(3)} | ${rs.length} | ${rs.filter((x) => outliers.includes(x.r)).length} |`);
    }
  }
  P();
  P(`Totals: CSEL ${JSON.stringify(collation.totals.csel)} words, witness ${JSON.stringify(collation.totals.witness)} words (witness total excludes the Prologus letter and any witness text not assigned to a unit).`);
  P();
  P(`### Outliers (${outliers.length})`);
  P();
  const bytype = {};
  [...outliers, ...flaggedOther].forEach((o) => o.flags.forEach((f) => { bytype[f] = (bytype[f] || 0) + 1; }));
  P('Counts by classification (a unit can carry several): ' + Object.entries(bytype).map(([k, v]) => `${k}: ${v}`).join(', ') + '.');
  P();
  P('Classification labels: `text-missing-in-csel` = witness has a run of >=' + RUN_MIN + ' unmatched words (not part of a divergent passage) that occurs nowhere in the CSEL book; `unit-boundary` = the differing run is found in a neighbouring/other unit of the other text; `witness-marker-absent` = the witness has no marker for the chapter, so it was compared merged with the preceding witness unit; `witness-extra` = witness-only numbered outline/sub-heading material; `reordered-or-repeated` = the unmatched run is found inside the same unit of the other text; `extra-in-csel` = CSEL-only run that looks like apparatus/OCR noise; `missing-in-witness` = CSEL-only ordinary Latin that the witness lacks; `divergent-passage` = comparable stretches on both sides (>=' + RUN_MIN + ' words each) that do not align, i.e. a different reading or rewording, not an omission; `diffuse` = no long run, many small differences; `unit-absent-in-witness` = no witness marker for the unit and no merge possible.');
  P();
  for (const o of outliers) {
    P(`- **${o.work === 'confessiones' ? 'Conf' : 'DCD'} ${o.label}**: CSEL ${o.csel} words, witness ${o.witness} words, ratio ${Number.isFinite(o.ratio) ? o.ratio.toFixed(3) : 'n/a'}, similarity ${o.sim.toFixed(3)}; flags: ${o.flags.join(', ')}.`);
    if (o.firstDiv) P(`  - first divergence: CSEL ${q(o.firstDiv.csel)} vs witness ${q(o.firstDiv.witness)}`);
    for (const e of o.evidence || []) P(`  - ${e}`);
  }
  if (!outliers.length) P('None.');
  P();
  P(`### Other units with unmatched runs of >=${RUN_MIN} words (ratio and similarity within limits) (${flaggedOther.length})`);
  P();
  P('These units pass the ratio/similarity test but contain at least one run of >=' + RUN_MIN + ' consecutive words with no partner on the other side. Same classification labels.');
  P();
  for (const o of flaggedOther) {
    P(`- **${o.work === 'confessiones' ? 'Conf' : 'DCD'} ${o.label}**: CSEL ${o.csel}, witness ${o.witness}, ratio ${Number.isFinite(o.ratio) ? o.ratio.toFixed(3) : 'n/a'}, similarity ${o.sim.toFixed(3)}; flags: ${o.flags.join(', ')}.`);
    for (const e of o.evidence || []) P(`  - ${e}`);
  }
  if (!flaggedOther.length) P('None.');
  P();

  P('## 4. Word differences');
  P();
  P('Counts of aligned substitutions per class (CSEL token vs the different witness token it is aligned to); `exact` = key-identical aligned tokens; `CSEL-only` / `witness-only` = tokens with no partner (insertions/deletions, not substitutions).');
  P();
  for (const w of WORK_IDS) {
    P(`### ${w === 'confessiones' ? 'Confessiones' : 'De civitate Dei'}`);
    P();
    P('| Book | words | exact | i orthographic | ii impossible | iii sic | iv other | CSEL-only | witness-only |');
    P('|---|---|---|---|---|---|---|---|---|');
    const rows = Object.values(stats).filter((s) => s.work === w).sort((a, b) => a.book - b.book);
    for (const s of rows) P(`| ${s.book} | ${s.words} | ${s.exact} | ${s.i} | ${s.ii} | ${s.iii} | ${s.iv} | ${s.cselOnly} | ${s.witOnly} |`);
    const sum = (k) => rows.reduce((a, s) => a + s[k], 0);
    P(`| **Total** | ${sum('words')} | ${sum('exact')} | ${sum('i')} | ${sum('ii')} | ${sum('iii')} | ${sum('iv')} | ${sum('cselOnly')} | ${sum('witOnly')} |`);
    P();
  }
  P('### Class i: rules that were necessary for equality');
  P();
  Object.entries(ruleHist).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => P(`- ${k}: ${v}`));
  P();
  P('Most frequent rule combinations: ' + Object.entries(ruleCombo).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} (${v})`).join('; ') + '.');
  P();
  P('### Class ii: why the CSEL token is impossible as print');
  P();
  P(Object.entries(iiReasons).map(([k, v]) => `${k}: ${v}`).join(', ') + '.');
  P();
  P(`All class ii substitutions (${classII.length}), "->" = aligned witness token, [C] = corrected:`);
  P();
  classII.forEach((c) => P(`- ${c.ref}[${c.idx}] ${q(c.csel)} -> ${q(c.witness)} (${c.reason})${c.corrected ? ' [C]' : ''}`));
  P();
  P(`Class ii tokens in the corpus with no aligned witness counterpart (${impossibleUnpaired.length}): ` + (impossibleUnpaired.map((t) => `${t.ref}[${t.idx}] ${q(t.tok)}`).join('; ') || 'none') + '.');
  P();
  P(`### Class iii: aligned \`<sic>\` tokens that differ (${classIII.length})`);
  P();
  classIII.forEach((c) => P(`- ${c.ref}[${c.idx}] ${q(c.csel)} -> ${q(c.witness)}${c.corrected ? ' [C]' : ''}`));
  if (!classIII.length) P('None.');
  P();
  P(`### Class iv: 60 most frequent (csel -> witness, lower-cased cores; ${collation.differences.classIVCount} items in total)`);
  P();
  top60.forEach((t, i) => P(`${i + 1}. ${q(t.pair)} x${t.count}`));
  P();
  P('### Class iv: 60 samples (every n-th item in document order)');
  P();
  sample60.forEach((s) => P(`- ${s.ref}[${s.idx}] ${q(s.csel)} -> ${q(s.witness)}`));
  P();

  P('## 5. Corrections');
  P();
  P(`${corrections.length} corrections generated (class ii: ${corrections.filter((c) => c.class === 'ii').length}, class iii: ${corrections.filter((c) => c.class === 'iii').length}); full list in \`corpus/CORRECTIONS.json\`, input for \`normalize.mjs\` in \`orthotext/corrections.generated.json\`.`);
  P();
  corrections.forEach((c) => P(`- ${c.ref}[${c.idx}] ${q(c.original)} -> ${q(c.corrected)} (class ${c.class}${c.class === 'ii' ? ', ' + c.reason : ''}; witness ${q(c.witness)}; attested ${c.attestations}x; edit distance ${c.editDistance})`));
  if (!corrections.length) P('None.');
  P();
  P('### Unreconciled (left exactly as printed in CSEL)');
  P();
  P(`- Class ii: ${unreconciled.ii.unreconciled} tokens (of ${unreconciled.ii.tokensInCorpus} impossible-as-print tokens in the corpus, ${unreconciled.ii.ofWhichGreekScript} of them Greek script quoted in the text; ${unreconciled.ii.differingSubstitutions} aligned to a different witness token; ${unreconciled.ii.corrected} corrected).`);
  P(`- Class iii: ${unreconciled.iii.unreconciledDiffering} \`<sic>\` tokens differ from the witness and stay (of ${unreconciled.iii.sicTokensInCorpus} \`<sic>\` tokens in the corpus; ${unreconciled.iii.corrected} corrected; ${unreconciled.iii.sicTokensAgreeingOrUncompared} agree with the witness or have no partner).`);
  P(`- Class iv: ${unreconciled.iv.unreconciled} substitutions (never corrected).`);
  P();
  return L.join('\n') + '\n';
}

main();
