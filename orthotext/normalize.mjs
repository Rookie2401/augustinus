#!/usr/bin/env node
// Orthotext normalization: CSEL EpiDoc (OCR-derived) -> corpus JSON.
// Zero dependencies. Run from R:  node orthotext/normalize.mjs
// Inputs are treated strictly as data. Only whitespace normalization and the
// documented removals are applied; no wording/orthography is altered or supplied.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tokenize } from './xml.mjs';
import { parseConfBook } from './wiki.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const SRC_CONF = argv[0] || path.join(R, 'sources/raw/csel/stoa0040.stoa001.opp-lat1.xml');
const SRC_DCD = argv[1] || path.join(R, 'sources/raw/csel/stoa0040.stoa003.opp-lat3.xml');
const OUT = path.join(R, 'corpus');

const REPO = 'OpenGreekAndLatin/csel-dev';
const COMMIT = '2813e3a52b4206df0324299e5110e5bd0d95cee4';
const LICENCE_URL = 'https://creativecommons.org/licenses/by-sa/4.0/';

// Expectations taken from the task brief (traditional divisions); used only to flag differences.
export const EXPECTED = {
  confessiones: { chapters: [20, 10, 12, 16, 14, 16, 21, 12, 13, 43, 31, 32, 38], sections: [31, 18, 21, 31, 25, 26, 27, 30, 37, 70, 41, 43, 53] },
  'de-civitate-dei': { chapters: [36, 29, 31, 34, 26, 12, 35, 27, 23, 32, 34, 28, 24, 28, 27, 43, 24, 54, 28, 30, 27, 30] },
};

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const wc = (s) => (s.match(/\S+/g) || []).length;
const roman = (s) => {
  const m = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let t = 0;
  for (let i = 0; i < s.length; i++) { const a = m[s[i]], b = m[s[i + 1]] || 0; t += a < b ? -a : a; }
  return t;
};
const LABEL_RE = /^[.\s]*CAPUT\s+([IVXLCDM]+)[.,\s]*$/;
const PREF_RE = /^[.\s]*PRAEFATIO[.\s]*$/;

const LB = '\u0001', REM = '\u0002', NL = '\u0003', SO = '\u0004', SC = '\u0005';
// SO/SC bracket the content of a source <sic> inside paragraph buffers; they never reach corpus text.
const SN = `[${SO}${SC}]*`;
const SENT = new RegExp(`[${SO}${SC}]`, 'g');
const MID = `[\\s${REM}${SO}${SC}]*`;
const MID2 = `[\\s${LB}${REM}${SO}${SC}]*`;
const sentOf = (m) => m.replace(/[^\u0004\u0005]/g, '');
const HY_JOIN = new RegExp(`(\\p{L}${SN})-${MID}${LB}${MID2}(?=${SN}\\p{L})`, 'gu');
const HY_JOIN2 = new RegExp(`(\\p{L}${SN})-${MID}${LB}${MID2}-\\s*(?=${SN}\\p{L})`, 'gu');
const HY_STAY = new RegExp(`(\\p{L}${SN})-${MID}${LB}${MID2}(?!${SN}\\p{L})`, 'gu');

function finalize(raw) {
  const joins = [], kept = [];
  let s = raw.replace(HY_JOIN2, (m, c, off) => {
    joins.push({ before: clean(raw.slice(Math.max(0, off - 12), off + 1)), after: clean(raw.slice(off + m.length, off + m.length + 12)), double: true });
    return c + sentOf(m.slice(c.length));
  });
  s = s.replace(HY_JOIN, (m, c, off) => {
    joins.push({ before: clean(raw.slice(Math.max(0, off - 12), off + 1)), after: clean(raw.slice(off + m.length, off + m.length + 12)) });
    return c + sentOf(m.slice(c.length));
  });
  s.replace(HY_STAY, (m, c, off) => { const flat = s.replace(SENT, ''), p = s.slice(0, off).replace(SENT, '').length; kept.push(cleanK(flat.slice(Math.max(0, p - 12), p + 12))); return m; });
  s = s.replace(new RegExp(`[${LB}${REM}]`, 'g'), ' ');
  const lines = s.split(NL).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const stext = lines.join('\n');
  return { text: stext.replace(SENT, ''), stext, joins, kept };
}
const cleanK = (s) => s.replace(SENT, '').replace(/[\u0001-\u0003\s]+/g, ' ');
const clean = (s) => cleanK(s).trim();

// ------------------------------------------------------------------ walker
function walk(work, file) {
  const buf = fs.readFileSync(file);
  const ev = tokenize(buf.toString('utf8'));
  const log = { sic: [], unclear: [], noteStats: { sic: 0, unclear: 0, foreign: 0 }, anomalies: [], foreignMain: 0, hiMain: [] };
  const books = [];
  const stack = [];
  let inBody = false, noteDepth = 0, book = null, cur = null, pbCur = null;
  let paraBuf = null, titleBuf = null, openLog = null, openHi = null;
  const anomalies = log.anomalies;
  const anomaly = (kind, line, detail) => anomalies.push({ kind, line, detail });
  const activeBuf = () => paraBuf || titleBuf;
  const addMark = (m) => { const b = activeBuf(); if (b) b.s += m; };
  const attach = (item, logs) => { item.logs = logs; };

  const flush = (b, t) => {
    const f = finalize(b.s);
    const item = { t, kind: b.kind, line: b.line, text: f.text, stext: f.stext, joins: f.joins, kept: f.kept, logs: b.logs, pb: pbCur, hasText: b.hasText };
    for (const l of b.logs) {
      if (l.afterAt != null) l.after = clean(b.s.slice(l.afterAt, l.afterAt + 80));
    }
    return item;
  };
  const place = (item) => {
    if (cur) cur.items.push(item);
    else if (book && item.t === 'title') { (book.titles ||= []).push(item); }
    else if (!book && item.t === 'title') { /* work-level title (before first book) */ }
    else if (item.text) anomaly('orphan-' + item.t, item.line, item.text.slice(0, 80));
  };

  for (const e of ev) {
    if (!inBody) { if (e.t === 'open' && e.name === 'body') { inBody = true; stack.push('body'); } continue; }
    if (e.t === 'open') {
      if (!e.selfClose) stack.push(e.name);
      if (e.name === 'note') {
        if (!e.selfClose) {
          if (noteDepth > 0) anomaly('nested-note', e.line, '');
          noteDepth++;
        }
        if (noteDepth === 1 || e.selfClose) addMark(REM);
        continue;
      }
      if (noteDepth > 0) {
        if (e.name === 'sic') log.noteStats.sic++;
        else if (e.name === 'unclear') log.noteStats.unclear++;
        else if (e.name === 'foreign') log.noteStats.foreign++;
        continue;
      }
      switch (e.name) {
        case 'div': {
          const st = e.attrs.subtype;
          if (st === 'book') { book = { n: e.attrs.n, line: e.line, units: [], titles: [] }; books.push(book); cur = null; }
          else if (st === 'chapter' || st === 'section' || st === 'preface') {
            cur = { sub: st, n: e.attrs.n ?? null, line: e.line, items: [], milestones: [], sawText: false };
            if (!book) anomaly('unit-outside-book', e.line, st); else book.units.push(cur);
          }
          break;
        }
        case 'milestone': {
          const wordsBefore = cur ? cur.items.reduce((a, it) => a + (it.t === 'p' ? wc(it.text) : 0), 0) + (paraBuf ? wc(finalize(paraBuf.s).text) : 0) : 0;
          const m = { unit: e.attrs.unit, n: e.attrs.n, line: e.line, textBefore: cur ? cur.sawText : null, wordsBefore };
          if (cur) cur.milestones.push(m); else anomaly('milestone-outside-unit', e.line, `${e.attrs.unit} ${e.attrs.n}`);
          break;
        }
        case 'pb': pbCur = e.attrs.n ?? pbCur; addMark(REM); break;
        case 'lb': addMark(LB); break;
        case 'p':
          if (paraBuf) anomaly('nested-p', e.line, '');
          paraBuf = { s: '', line: e.line, kind: 'p', logs: [], standalone: null, hasText: false };
          break;
        case 'quote': case 'l':
          if (paraBuf) { if (e.name === 'l') paraBuf.s += NL; } // <quote> inside <p> stays inline; each <l> is its own line
          else if (!titleBuf) paraBuf = { s: '', line: e.line, kind: e.name, logs: [], standalone: e.name, hasText: false };
          break;
        case 'title': {
          let kind = 'title';
          for (let k = stack.length - 1; k >= 0; k--) if (stack[k] === 'head' || stack[k] === 'ab') { kind = stack[k]; break; }
          titleBuf = { s: '', line: e.line, kind, logs: [], hasText: false };
          break;
        }
        case 'sic': case 'unclear': {
          const b = activeBuf();
          const entry = { tag: e.name, attrs: e.attrs, line: e.line, text: '', before: b ? clean(b.s.slice(-60)) : '', after: '', afterAt: b ? b.s.length : null, empty: !!e.selfClose, inTitle: !!titleBuf };
          if (b) b.logs.push(entry); else anomaly('sic-unclear-outside-text', e.line, e.name);
          if (!e.selfClose) openLog = entry;
          if (e.name === 'sic' && paraBuf && !titleBuf && !e.selfClose) paraBuf.s += SO;
          break;
        }
        case 'foreign': if (activeBuf()) log.foreignMain++; break;
        case 'hi': if (activeBuf() && !e.selfClose) { openHi = { rend: e.attrs.rend || '', line: e.line, text: '' }; log.hiMain.push(openHi); } break;
        default: break;
      }
    } else if (e.t === 'text') {
      if (noteDepth > 0) continue;
      const nonblank = /\S/.test(e.text);
      if (titleBuf) { titleBuf.s += e.text; if (nonblank) titleBuf.hasText = true; if (openLog) openLog.text += e.text; if (openHi) openHi.text += e.text; }
      else if (paraBuf) { paraBuf.s += e.text; if (nonblank) { paraBuf.hasText = true; if (cur) cur.sawText = true; } if (openLog) openLog.text += e.text; if (openHi) openHi.text += e.text; }
      else if (nonblank) {
        const top = stack[stack.length - 1];
        anomaly('orphan-text', e.line, `<${top}> ${e.text.trim().slice(0, 80)}`);
      }
    } else if (e.t === 'close') {
      const idx = stack.lastIndexOf(e.name);
      if (idx < 0) { if (!['text', 'TEI', 'body'].includes(e.name)) anomaly('unbalanced-close', e.line, e.name); } else stack.length = idx;
      if (e.name === 'note') { noteDepth = Math.max(0, noteDepth - 1); continue; }
      if (noteDepth > 0) continue;
      switch (e.name) {
        case 'p': if (paraBuf) { place(flush(paraBuf, 'p')); paraBuf = null; } break;
        case 'quote': case 'l':
          if (paraBuf && paraBuf.standalone === e.name) { place(flush(paraBuf, 'p')); paraBuf = null; }
          else if (paraBuf && e.name === 'l') paraBuf.s += NL;
          break;
        case 'title': if (titleBuf) { place(flush(titleBuf, 'title')); titleBuf = null; } break;
        case 'sic': case 'unclear': if (e.name === 'sic' && paraBuf && openLog && !openLog.inTitle) paraBuf.s += SC; openLog = null; break;
        case 'hi': openHi = null; break;
        case 'div': break;
        default: break;
      }
    }
  }
  if (noteDepth !== 0) anomaly('unbalanced-note', 0, String(noteDepth));
  // normalize logs into global lists, attach later
  return { books, log, sha: sha256(buf), file };
}

// ------------------------------------------------------------------ assembly
const irregularities = [];
const irr = (work, book, kind, spec, line, detail) => irregularities.push({ key: `${work}|${book}|${kind}|${spec}`, work, book, kind, line, detail });

function collect(registry, unitRef, items, bookN, work) {
  const logs = [], joins = [], kept = [];
  for (const it of items) {
    for (const l of it.logs || []) logs.push(l);
    for (const j of it.joins || []) joins.push({ ...j, line: it.line });
    for (const k of it.kept || []) kept.push({ k, line: it.line });
  }
  for (const l of logs) {
    const rec = { work, ref: unitRef, book: bookN, tag: l.tag, text: l.text.replace(/\s+/g, ' ').trim(), attrs: l.attrs, line: l.line, before: l.before, after: l.after, empty: l.empty, inTitle: l.inTitle };
    (l.tag === 'sic' ? registry.sic : registry.unclear).push(rec);
    if (l.tag === 'unclear' && rec.text === '' && !l.inTitle) irr(work, bookN, 'empty-unclear-gap', `L${l.line}`, l.line, `empty <unclear/> in main text at ${unitRef}; before: "${l.before}" after: "${l.after}"`);
  }
  for (const j of joins) registry.joins.push({ work, ref: unitRef, ...j });
  for (const { k, line } of kept) registry.keptHyphens.push({ work, ref: unitRef, bookN, ctx: k, line });
}

function assembleConf(w, registry, evidence, wit) {
  const work = 'confessiones';
  const out = [];
  for (const b of w.books) {
    const bn = Number(b.n);
    const title = clean(b.titles.map((t) => t.text).join(' '));
    const chapters = []; // {n, heading, sections}
    let chap = null, lastMs = null;
    const newChap = (m) => {
      if (lastMs != null && Number(m.n) !== lastMs + 1) irr(work, bn, 'milestone-sequence-break', `${lastMs}->${m.n}`, m.line, `altchapter milestone ${m.n} follows ${lastMs} (L${m.line})`);
      if (lastMs == null && Number(m.n) !== 1) irr(work, bn, 'milestone-sequence-break', `start->${m.n}`, m.line, `first altchapter milestone is ${m.n}`);
      lastMs = Number(m.n);
      chap = { n: String(m.n), heading: null, line: m.line, sections: [] };
      chapters.push(chap);
    };
    const msLog = [], mids = [];
    for (const u of b.units) {
      if (u.sub !== 'section') { irr(work, bn, 'unexpected-unit', `${u.sub}@L${u.line}`, u.line, `unexpected ${u.sub} div`); continue; }
      const pre = u.milestones.filter((m) => m.unit === 'altchapter' && !m.textBefore);
      const post = u.milestones.filter((m) => m.unit === 'altchapter' && m.textBefore);
      for (const m of u.milestones) if (m.unit !== 'altchapter') irr(work, bn, 'unknown-milestone-unit', `${m.unit}@L${m.line}`, m.line, m.unit);
      if (pre.length > 1) irr(work, bn, 'multiple-milestones-at-section-start', `s${u.n}`, u.line, `section ${u.n} starts with milestones ${pre.map((m) => m.n).join(',')}; the last governs the section`);
      for (const m of pre) newChap(m);
      if (pre.length === 0 && lastMs != null) {
        // A printed chapter numeral at the very start of a section that has no milestone (OCR may read V as Y).
        const first = u.items.find((i) => i.t === 'p' && i.text);
        const pm = first && /^([IVXLCY]{1,7})\.\s/.exec(first.text);
        if (pm && /^[XVI]*[VYI]?[XVI]*$/.test(pm[1]) && roman(pm[1].replace(/Y/g, 'V')) === lastMs + 1) {
          irr(work, bn, 'chapter-inferred-from-printed-numeral', `ch${lastMs + 1}@s${u.n}`, first.line, `section ${u.n} (L${u.line}) has no chapter milestone but opens with the printed numeral "${pm[1]}." (OCR of ${pm[1].replace(/Y/g, 'V')}), which continues the milestone sequence (${lastMs} -> ${lastMs + 1}); chapter ${lastMs + 1} started at this section. The numeral is print apparatus and is removed from the text (FURNITURE-REMOVED.json, rule printed-chapter-numeral).`);
          newChap({ n: String(lastMs + 1), line: u.line });
        }
      }
      const paras = u.items.filter((i) => i.t === 'p' && i.text);
      for (const i of u.items) if (i.t === 'title') irr(work, bn, 'title-inside-section', `s${u.n}@L${i.line}`, i.line, `title "${i.text}" inside section ${u.n}`);
      const text = paras.map((p) => p.text).join('\n');
      const stext = paras.map((p) => p.stext).join('\n');
      const cn = chap ? chap.n : null;
      if (!chap) irr(work, bn, 'section-before-first-milestone', `s${u.n}`, u.line, `section ${u.n} precedes any chapter milestone`);
      const sec = { n: u.n, ref: null, text, stext, line: u.line, items: u.items };
      if (!chap) { chap = { n: null, heading: null, line: u.line, sections: [] }; chapters.push(chap); }
      chap.sections.push(sec);
      msLog.push({ section: u.n, line: u.line, ms: u.milestones.map((m) => m.n), midText: post.map((m) => m.n) });
      for (const m of post) {
        const md = { sec, from: chap, m, wordsBefore: m.wordsBefore, total: wc(text) };
        newChap(m);
        md.to = chap;
        mids.push(md);
      }
    }
    // Mid-section milestones: decide with the witness' section->chapter map (structure only, no wording).
    const wmap = wit.map[bn];
    const decisions = [];
    for (const md of mids) {
      const sn = Number(md.sec.n);
      const wch = wmap.get(sn);
      const P = md.from, Q = md.to;
      const evid = `CSEL: chapter milestone ${Q.n} (L${md.m.line}) falls inside section ${md.sec.n} after ${md.wordsBefore} of ${md.total} words (about ${Math.round(100 * md.wordsBefore / Math.max(1, md.total))}% of the section precede it), so the section straddles chapters ${P.n}|${Q.n}. Witness: heading "${bn}.${wch ?? '?'}.${md.sec.n}" places section ${md.sec.n} in chapter ${wch ?? '(none)'}`;
      let verdict, moved = false;
      if (wch === undefined) verdict = `no witness heading for this section; kept in chapter ${P.n}`;
      else if (String(wch) === P.n) verdict = `witness agrees with the CSEL-derived chapter ${P.n}; no change`;
      else if (String(wch) === Q.n) {
        const remaining = P.sections.filter((s) => s !== md.sec).length;
        if (remaining >= 1) { P.sections = P.sections.filter((s) => s !== md.sec); Q.sections.unshift(md.sec); moved = true; verdict = `INFERENCE: witness chapter ${Q.n} is adjacent to the milestone (consistent with it), so section ${md.sec.n} is assigned to chapter ${Q.n}; chapter ${P.n} keeps ${remaining} section(s)`; }
        else { verdict = `UNRESOLVED: moving section ${md.sec.n} to chapter ${Q.n} would leave chapter ${P.n} with no sections; left in chapter ${P.n}`; irr(work, bn, 'unresolved-chapter-assignment', `s${md.sec.n}`, md.m.line, `${verdict}. ${evid}.`); }
      } else verdict = `witness chapter ${wch} is not adjacent to the milestone (${P.n}|${Q.n}); inconsistent, so the CSEL-derived chapter ${P.n} is kept`;
      irr(work, bn, 'midsection-milestone', `ch${md.m.n}@s${md.sec.n}`, md.m.line, `${evid}. ${verdict}.`);
      decisions.push({ book: bn, section: md.sec.n, milestone: Number(Q.n), line: md.m.line, wordsBefore: md.wordsBefore, wordsTotal: md.total, csel: P.n, witness: wch ?? null, moved, verdict });
    }
    for (const c of chapters) for (const s of c.sections) { s.ref = `${bn}.${c.n}.${s.n}`; collect(registry, s.ref, s.items, bn, work); }
    for (const c of chapters) if (c.sections.length === 0) irr(work, bn, 'empty-chapter', `ch${c.n}`, c.line, `chapter ${c.n} has no sections (FAIL: unresolved)`);
    // Full section->chapter comparison with the witness (reported only; nothing is changed here).
    const cmap = new Map();
    for (const c of chapters) for (const s of c.sections) cmap.set(Number(s.n), Number(c.n));
    const disagreements = [];
    for (const [sn, cc] of cmap) { const wc2 = wmap.get(sn); if (wc2 === undefined) disagreements.push({ book: bn, section: sn, csel: cc, witness: null }); else if (wc2 !== cc) disagreements.push({ book: bn, section: sn, csel: cc, witness: wc2 }); }
    for (const [sn, wc2] of wmap) if (!cmap.has(sn)) disagreements.push({ book: bn, section: sn, csel: null, witness: wc2 });
    evidence.conf[bn] = { msLog, decisions, disagreements, sectionsCompared: cmap.size, units: b.units.map((u) => ({ n: u.n, line: u.line, text: u.items.filter((i) => i.t === 'p').map((i) => i.text).join('\n') })), line: b.line };
    out.push({ n: bn, title, line: b.line, chapters: chapters.map((c) => ({ n: c.n, heading: null, sections: c.sections })) });
  }
  return out;
}

function assembleDcd(w, registry, evidence) {
  const work = 'de-civitate-dei';
  const out = [];
  for (const b of w.books) {
    const bn = Number(b.n);
    const title = clean(b.titles.map((t) => t.text).join(' '));
    const chapters = [];
    evidence.dcd[bn] = { divs: [], line: b.line };
    const hfp = [], hfpUnresolved = [];
    for (const u of b.units) {
      if (u.sub === 'section') { irr(work, bn, 'unexpected-unit', `section@L${u.line}`, u.line, 'section div in De civitate Dei'); continue; }
      const isPref = u.sub === 'preface';
      const hasContent = u.items.some((i) => i.text);
      evidence.dcd[bn].divs.push({ n: u.n, sub: u.sub, line: u.line, empty: !hasContent, pb: u.items.length ? null : null });
      if (!hasContent) {
        irr(work, bn, 'empty-unnumbered-div', `${u.sub}${u.n == null ? '-nonum' : ':' + u.n}@L${u.line}`, u.line, `${u.sub} div ${u.n == null ? 'without n' : 'n=' + u.n} at L${u.line} contains no text or titles; dropped`);
        continue;
      }
      if (u.n == null && !isPref) irr(work, bn, 'unnumbered-div-with-content', `L${u.line}`, u.line, `chapter div without n has content`);
      if (u.milestones.length) irr(work, bn, 'unexpected-milestone', `L${u.line}`, u.line, 'milestone inside De civitate Dei unit');
      // segment items
      let seg = null;
      const segs = [];
      const open = (n, line, how) => { seg = { n, line, label: null, heads: [], paras: [], how, items: [] }; segs.push(seg); };
      open(isPref ? 'pr' : u.n, u.line, 'div');
      for (const it of u.items) {
        if (!it.text) continue;
        const lm = !isPref && LABEL_RE.exec(it.text);
        if (isPref && it.t === 'title' && PREF_RE.test(it.text) && !seg.label) { seg.label = it.text; seg.items.push(it); continue; }
        if (lm) {
          const v = roman(lm[1]);
          if (seg.paras.length === 0 && seg.heads.length === 0 && !seg.label) {
            seg.label = it.text; seg.items.push(it);
            if (seg.n == null) { seg.n = String(v); irr(work, bn, 'n-derived-from-label', `L${it.line}`, it.line, `chapter div at L${u.line} has no n; derived ${v} from printed label "${it.text}" (L${it.line})`); }
            else if (String(v) !== seg.n) irr(work, bn, 'label-n-mismatch', `n${seg.n}!=${v}`, it.line, `div n=${seg.n} but printed label "${it.text}" = ${v} (L${it.line})`);
          } else {
            open(String(v), it.line, 'label-split');
            seg.label = it.text; seg.items.push(it); seg.splitFrom = true;
            const prev = segs[segs.length - 2];
            irr(work, bn, 'chapter-split-at-label', `${prev.n}|${v}@L${it.line}`, it.line, `printed heading "${it.text}" (L${it.line}, ${it.t === 'title' ? '<ab><title>' : '<p>'}) occurs inside div n=${prev.n} (L${u.line}) after body text; chapter ${v} started here, number taken from the printed numeral`);
          }
          continue;
        }
        seg.items.push(it);
        if (it.t === 'title') {
          if (seg.paras.length) irr(work, bn, 'mid-chapter-title', `ch${seg.n}@L${it.line}`, it.line, `non-label title "${it.text.slice(0, 60)}" after body text in chapter ${seg.n}`);
          seg.heads.push(it);
        } else seg.paras.push(it);
      }
      for (const s of segs) {
        // heading from first <p> when a printed label is present but no heading element exists
        if (!isPref && s.label && s.heads.length === 0 && s.paras.length > 1) {
          const h = s.paras.shift();
          s.heads.push(h);
          hfp.push({ n: s.n, line: h.line, words: wc(h.text) });
        } else if (!isPref && s.label && s.heads.length === 0) {
          hfpUnresolved.push({ n: s.n, line: s.line });
        }
        const heading = s.heads.length ? s.heads.map((h) => h.text).join(' ') : null;
        const text = s.paras.map((p) => p.text).join('\n');
        const stext = s.paras.map((p) => p.stext).join('\n');
        const refN = s.n;
        const ref = `${bn}.${refN ?? '?'}`;
        collect(registry, ref, s.items, bn, work);
        chapters.push({ n: refN, heading, sections: [{ n: null, ref, text, stext, line: s.line }], line: s.line, how: s.how });
      }
    }
    if (hfp.length) irr(work, bn, 'heading-from-p', 'book', hfp[0].line, `${hfp.length} chapter(s) have a printed "CAPUT n" label but no <ab><title> capitulum; the first <p> after the label (heading-like, ${Math.min(...hfp.map((x) => x.words))}-${Math.max(...hfp.map((x) => x.words))} words) was taken as the heading. Chapters: ${hfp.map((x) => x.n + '@L' + x.line).join(', ')}`);
    if (hfpUnresolved.length) irr(work, bn, 'label-without-heading', 'book', hfpUnresolved[0].line, `${hfpUnresolved.length} chapter(s) have a label, no heading element and only one paragraph; heading left null: ${hfpUnresolved.map((x) => x.n + '@L' + x.line).join(', ')}`);
    out.push({ n: bn, title, line: b.line, chapters: chapters.map((c) => ({ n: c.n, heading: c.heading, sections: c.sections, line: c.line })) });
  }
  return out;
}

// ------------------------------------------------------------------ page furniture, sic flags, corrections
// Token model: {w, sic, nl}. w = token text; sic = token lies (partly) inside a source <sic>; nl = starts a new line (paragraph / verse line).
function toTokens(stext) {
  const toks = [];
  let sic = false;
  stext.split('\n').forEach((line, li) => {
    let first = true;
    for (const raw of line.split(' ')) {
      if (raw === '') continue;
      let w = '', any = false;
      for (const ch of raw) { if (ch === SO) sic = true; else if (ch === SC) sic = false; else { w += ch; if (sic) any = true; } }
      if (w === '') continue;
      toks.push({ w, sic: any, nl: li > 0 && first });
      first = false;
    }
  });
  return toks;
}
const render = (toks) => toks.map((t, i) => (i === 0 ? '' : t.nl ? '\n' : ' ') + t.w).join('');
const ctxBefore = (toks, i) => toks.slice(Math.max(0, i - 12), i).map((t) => t.w).join(' ').slice(-40);
const ctxAfter = (toks, i) => toks.slice(i, i + 12).map((t) => t.w).join(' ').slice(0, 40);
const rm = (toks, i, n = 1) => { const nl = toks[i].nl; toks.splice(i, n); if (nl && toks[i]) toks[i].nl = true; };
const MARGINAL_MIN = 5, MARGINAL_MAX = 50;
const isMarginalValue = (w) => /^\d{1,2}$/.test(w) && String(Number(w)) === w && Number(w) % 5 === 0 && Number(w) >= MARGINAL_MIN && Number(w) <= MARGINAL_MAX;
const startsWord = (w) => /^[^\p{L}\p{N}]*\p{L}/u.test(w);
const ROMANTOK = /^[IVXLCDM]+[.,]?$/;

function processSection(work, ref, chapN, sec, furn) {
  const toks = toTokens(sec.stext);
  const log = (rule, removed, srcTokens, i, extra = {}) => furn.removals.push({ work, ref, rule, removed, srcTokens, before: ctxBefore(toks, i), after: ctxAfter(toks, i), ...extra });
  // Rule 3: running head leaked into text (De civitate Dei 18.28): "<x>ciuitate dei lib. XVIII . cap 27. 28.305"
  const RH = /^u?ciuitate dei lib\.? [IVXL]+\.?(?: \.)? cap\.? \d+\.? \d+\.\d{3}$/;
  for (let i = 0; i < toks.length; i++) {
    for (const n of [8, 7]) {
      const t = toks.slice(i, i + n).map((x) => x.w);
      if (t.length === n && RH.test(t.join(' '))) { log('running-head', t.join(' '), t, i); rm(toks, i, n); i--; break; }
    }
  }
  // Rule 4a: printed chapter numeral ("XYI." = OCR of XVI) opening the first section of a chapter.
  if (work === 'confessiones' && toks.length && /^[IVXLCY]{1,7}\.$/.test(toks[0].w) && roman(toks[0].w.slice(0, -1).replace(/Y/g, 'V')) === Number(chapN) && !toks[0].sic) {
    const first = sec.chapterFirst;
    if (first) { log('printed-chapter-numeral', toks[0].w, [toks[0].w], 0, { chapter: chapN, note: 'OCR of ' + toks[0].w.slice(0, -1).replace(/Y/g, 'V') }); rm(toks, 0); }
  }
  // Rule 4b: remaining printed "CAPUT n." labels inside section text.
  for (let i = 0; i + 1 < toks.length; i++) {
    if (/^\.?CAPUT$/.test(toks[i].w) && ROMANTOK.test(toks[i + 1].w)) { log('caput-label', toks[i].w + ' ' + toks[i + 1].w, [toks[i].w, toks[i + 1].w], i); rm(toks, i, 2); i--; }
  }
  // Rules 1 + 2: marginal line numbers (multiples of 5, standing alone between words) and the hyphen joins they leave behind.
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], prev = toks[i - 1], next = toks[i + 1];
    const att = /^(\p{L}+)-(\d{1,2})$/u.exec(t.w);
    if (att && isMarginalValue(att[2]) && next && startsWord(next.w)) {
      // number glued to an end-of-line hyphen: "Si-10 byllam"
      const src = [t.w, next.w], joined = att[1] + next.w;
      log('marginal-line-number', att[2], [att[2]], i, { form: 'attached to end-of-line hyphen', hyphenJoin: true });
      furn.removals.push({ work, ref, rule: 'hyphen-join', removed: '-', srcTokens: src, joined, before: ctxBefore(toks, i), after: ctxAfter(toks, i + 2) });
      const nx = toks[i + 1];
      toks[i] = { w: joined, sic: t.sic || nx.sic, nl: t.nl };
      toks.splice(i + 1, 1);
      continue;
    }
    if (!isMarginalValue(t.w) || !next || !startsWord(next.w)) continue;
    if (i === 0) { log('marginal-line-number', t.w, [t.w], i, { form: 'unit-initial (first token of the section)' }); rm(toks, i); i--; continue; }
    if (/\p{L}-$/u.test(prev.w)) {
      const src = [prev.w, t.w, next.w], joined = prev.w.slice(0, -1) + next.w;
      log('marginal-line-number', t.w, [t.w], i, { form: 'after end-of-line hyphen', hyphenJoin: true });
      furn.removals.push({ work, ref, rule: 'hyphen-join', removed: '-', srcTokens: src, joined, before: ctxBefore(toks, i - 1), after: ctxAfter(toks, i + 2) });
      toks[i - 1] = { w: joined, sic: prev.sic || next.sic, nl: prev.nl };
      toks.splice(i, 2); i--;
      continue;
    }
    log('marginal-line-number', t.w, [t.w], i, { form: 'between words' });
    rm(toks, i); i--;
  }
  // Remaining tokens that contain a digit are left untouched and listed.
  toks.forEach((t, i) => { if (/\d/.test(t.w)) furn.remainingDigitTokens.push({ work, ref, token: t.w, bare: /^\d+$/.test(t.w), index: i, before: ctxBefore(toks, i), after: ctxAfter(toks, i + 1) }); });
  return toks;
}

function processWork(work, books, furn, corr, side) {
  for (const b of books) for (const c of b.chapters) for (const s of c.sections) {
    s.chapterFirst = c.sections[0] === s;
    const toks = processSection(work, s.ref, c.n, s, furn);
    // corrections generated by collate.mjs (applied only when the token at the index is exactly the recorded original)
    for (const k of corr.byRef.get(s.ref) || []) {
      if (toks[k.idx] && toks[k.idx].w === k.original) { side.corrections.push({ ...k }); toks[k.idx] = { ...toks[k.idx], w: k.corrected }; furn.correctionsApplied++; }
      else furn.correctionsStale.push({ ref: s.ref, idx: k.idx, original: k.original, found: toks[k.idx] ? toks[k.idx].w : null });
    }
    // editorial supplements (orthotext/supplements.json): letters lost to physical damage in the scanned copy,
    // supplied inside angle brackets from a named edition. Each must match exactly one token (original + preceding token).
    for (const u of (corr.supplements || []).filter((x) => x.work === work && x.ref === s.ref)) {
      const at = []; toks.forEach((t, i) => { if (t.w === u.original && i > 0 && toks[i - 1].w === u.before) at.push(i); });
      if (at.length !== 1) throw new Error(`supplements.json: ${u.work} ${u.ref} "${u.before} ${u.original}" matches ${at.length} tokens, expected 1`);
      side.corrections.push({ ref: s.ref, idx: at[0], original: u.original, corrected: u.corrected, class: 'supplement', reason: u.reason, evidence: u.evidence });
      toks[at[0]] = { ...toks[at[0]], w: u.corrected };
      u.applied = true;
    }
    s.text = render(toks);
    const sicIdx = []; toks.forEach((t, i) => { if (t.sic) sicIdx.push(i); });
    if (sicIdx.length) side.sic[s.ref] = sicIdx;
    delete s.stext; delete s.items; delete s.chapterFirst;
  }
}

// ------------------------------------------------------------------ output
function writeJSON(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const s = JSON.stringify(obj, null, 2) + '\n';
  fs.writeFileSync(p, s);
  return Buffer.from(s);
}

function buildWork(meta, books, srcSha, srcFileName, registry) {
  const dir = path.join(OUT, meta.id);
  const bookRows = [];
  for (const b of books) {
    const bj = {
      work: meta.id, book: b.n, title: b.title,
      chapters: b.chapters.map((c) => ({ n: c.n, heading: c.heading, sections: c.sections.map((s) => ({ n: s.n, ref: s.ref, text: s.text })) })),
    };
    const file = `book-${String(b.n).padStart(2, '0')}.json`;
    const buf = writeJSON(path.join(dir, file), bj);
    let words = 0, secs = 0;
    for (const c of b.chapters) for (const s of c.sections) { words += wc(s.text); secs++; }
    bookRows.push({ n: b.n, title: b.title, file, chapters: b.chapters.length, sections: secs, words, sha256: sha256(buf) });
  }
  const work = {
    id: meta.id, title: meta.title, author: 'Aurelius Augustinus', language: 'la', refScheme: meta.refScheme,
    edition: meta.edition,
    source: { repo: REPO, commit: COMMIT, file: srcFileName, sha256: srcSha, licence: 'CC BY-SA 4.0', licenceUrl: LICENCE_URL },
    modifications: 'Adapted from the source TEI: critical apparatus, footnotes, page and line furniture removed; lines rejoined; a small number of OCR errors corrected against a second witness (every change is logged in CORRECTIONS.json and FURNITURE-REMOVED.json). Wording and orthography otherwise follow the printed edition.' + (meta.id === 'de-civitate-dei' ? ' In 1.7, letters hidden by an ink blot on the scanned page are supplied inside angle brackets (⟨ill⟩e, ⟨V⟩isitabo) from the Teubner edition of Dombart.' : ''),
    books: bookRows,
  };
  writeJSON(path.join(dir, 'work.json'), work);
  return bookRows;
}

// ------------------------------------------------------------------ main
const REPO_FILE = {
  confessiones: 'data/stoa0040/stoa001/stoa0040.stoa001.opp-lat1.xml',
  'de-civitate-dei': 'data/stoa0040/stoa003/stoa0040.stoa003.opp-lat3.xml',
};

// Witness chapter map (structure only): section number -> chapter number, from the "== b.c.s ==" headings.
function loadWitnessMap() {
  const map = {}, anomalies = [];
  for (let b = 1; b <= 13; b++) {
    const { units, anomalies: an } = parseConfBook(path.join(R, 'sources/raw/wikisource/confessiones', `book-${String(b).padStart(2, '0')}.wiki`), b);
    const m = new Map();
    for (const u of units) { if (m.has(u.section)) anomalies.push(`book ${b}: duplicate witness section ${u.section}`); m.set(u.section, u.chapter); }
    map[b] = m;
    for (const a of an) if (!/__NOTOC__/.test(a)) anomalies.push(`book ${b}: ${a}`);
  }
  return { map, anomalies };
}

function loadCorrections() {
  const file = path.join(HERE, 'corrections.generated.json');
  const byRef = new Map();
  let n = 0;
  if (fs.existsSync(file)) {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const c of j.corrections || []) { if (!byRef.has(c.ref)) byRef.set(c.ref, []); byRef.get(c.ref).push(c); n++; }
  }
  const supFile = path.join(HERE, 'supplements.json');
  const supplements = fs.existsSync(supFile) ? JSON.parse(fs.readFileSync(supFile, 'utf8')).supplements : [];
  return { byRef, n, present: fs.existsSync(file), supplements };
}

function main() {
  const registry = { sic: [], unclear: [], joins: [], keptHyphens: [] };
  const evidence = { conf: {}, dcd: {} };
  const wc1 = walk('confessiones', SRC_CONF);
  const wd = walk('de-civitate-dei', SRC_DCD);
  for (const [w, id] of [[wc1, 'confessiones'], [wd, 'de-civitate-dei']]) {
    for (const a of w.log.anomalies) irr(id, 0, 'markup-' + a.kind, `L${a.line}`, a.line, a.detail);
  }
  const wit = loadWitnessMap();
  const confBooks = assembleConf(wc1, registry, evidence, wit);
  const dcdBooks = assembleDcd(wd, registry, evidence);

  // page furniture, sic flags, generated corrections
  const corr = loadCorrections();
  const furn = { removals: [], remainingDigitTokens: [], correctionsApplied: 0, correctionsStale: [] };
  const side = { sic: {}, corrections: [] };
  processWork('confessiones', confBooks, furn, corr, side);
  processWork('de-civitate-dei', dcdBooks, furn, corr, side);
  for (const k of registry.keptHyphens) {
    const resolved = furn.removals.some((r) => r.rule === 'hyphen-join' && r.ref === k.ref && k.ctx.includes(r.srcTokens[0].slice(-8)));
    if (!resolved) irr(k.work, k.bookN, 'unjoined-eol-hyphen', `${k.ref}:${k.ctx}`, k.line, `hyphen before line break not followed by a letter at ${k.ref} (paragraph starting L${k.line}): "${k.ctx}" (hyphen kept; next token is not a marginal line number of the recognised kind)`);
  }

  const confRows = buildWork({
    id: 'confessiones', title: 'Confessiones', refScheme: ['book', 'chapter', 'section'],
    edition: { editor: 'Pius Knöll', series: 'Corpus scriptorum ecclesiasticorum Latinorum', volume: '33', year: '1896', publisher: 'F. Tempsky; G. Freytag (Prague, Vienna, Leipzig)' },
  }, confBooks, wc1.sha, REPO_FILE.confessiones, registry);
  const dcdRows = buildWork({
    id: 'de-civitate-dei', title: 'De civitate Dei', refScheme: ['book', 'chapter'],
    edition: { editor: 'Emmanuel Hoffmann', series: 'Corpus scriptorum ecclesiasticorum Latinorum', volume: '40', year: '1899-1900', publisher: 'F. Tempsky; G. Freytag (Prague, Vienna, Leipzig)' },
  }, dcdBooks, wd.sha, REPO_FILE['de-civitate-dei'], registry);
  writeJSON(path.join(OUT, 'index.json'), { works: [
    { id: 'confessiones', title: 'Confessiones', path: 'confessiones/work.json' },
    { id: 'de-civitate-dei', title: 'De civitate Dei', path: 'de-civitate-dei/work.json' },
  ] });

  // furniture log, side log, corrections log
  const byRule = {};
  for (const r of furn.removals) { byRule[r.rule] ||= { confessiones: 0, 'de-civitate-dei': 0 }; byRule[r.rule][r.work]++; }
  writeJSON(path.join(OUT, 'FURNITURE-REMOVED.json'), {
    description: 'Print apparatus removed from section text by normalize.mjs (decision A). Each entry: ref, rule, removed (exact string), srcTokens (tokens as printed), 40 chars of context before/after. A hyphen-join entry records an end-of-line hyphenated word rejoined after its marginal number was removed (srcTokens -> joined).',
    countsByRule: byRule,
    removals: furn.removals,
    remainingDigitTokens: furn.remainingDigitTokens,
  });
  writeJSON(path.join(OUT, 'normalize-side.json'), { description: 'Side log (not corpus text): sic = token indexes (0-based whitespace tokens of the final section text) lying inside a source <sic>; corrections = corrections applied in this run (ref, idx = token index, original, corrected).', sic: side.sic, corrections: side.corrections });
  writeJSON(path.join(OUT, 'CORRECTIONS.json'), {
    description: 'The only wording changes made to the corpus: class (ii)/(iii) tokens replaced by the CSEL-attested spelling of the aligned witness token (see COLLATION.md). Generated by collate.mjs, applied by normalize.mjs. Entries with class "supplement" are editorial supplements from orthotext/supplements.json: letters lost to damage in the scanned copy, shown in the text inside angle brackets, with the evidence recorded on each entry.',
    count: side.corrections.length,
    corrections: side.corrections,
  });

  // leak heuristics over normalized main text
  const leakRes = [
    ['lemma/line-number bracket "N]"', /\b\d{1,3}\]/],
    ['apparatus abbreviation (om./add./corr./ras./edd/m. 2)', /\b(om|add|corr|ras|sup|exp|del)\.\s|\bm\.\s?[123]\b|\bedd\b/],
    ['run of >=3 single capital letters (sigla)', /(?:^|\s)(?:[A-Z]\s){2,}[A-Z](?:\s|$)/],
    ['"Aug." / "CSEL" / "conff." page-head wording', /\bAug\.\s*\d|\bCSEL\b|\bconff\./],
    ['digits-only token (not "0")', /(?:^|\s)(?!0(?:\s|$))\d+(?:\s|$)/],
    ['running-head wording ("lib. XVIII", "cap 27", "28.305")', /\blib\.\s*[IVXL]+\b|\bcap\.?\s*\d+|\b\d{1,2}\.\d{3}\b/],
    ['uppercase run of >=2 words (>=4 letters each)', /\b[A-Z]{4,}\s+[A-Z]{4,}\b/],
  ];
  const leaks = [];
  const scan = (work, books) => {
    for (const b of books) for (const c of b.chapters) for (const s of c.sections) {
      for (const [name, re] of leakRes) {
        const m = re.exec(s.text);
        if (m) leaks.push({ work, ref: s.ref, pattern: name, context: s.text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\n/g, ' / ') });
      }
    }
  };
  scan('confessiones', confBooks); scan('de-civitate-dei', dcdBooks);

  const logObj = {
    generatedFrom: { confessiones: wc1.sha, 'de-civitate-dei': wd.sha },
    irregularities: irregularities.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    counts: {
      hyphenJoins: { confessiones: registry.joins.filter((j) => j.work === 'confessiones').length, 'de-civitate-dei': registry.joins.filter((j) => j.work === 'de-civitate-dei').length },
      sic: { confessiones: registry.sic.filter((j) => j.work === 'confessiones').length, 'de-civitate-dei': registry.sic.filter((j) => j.work === 'de-civitate-dei').length },
      unclear: { confessiones: registry.unclear.filter((j) => j.work === 'confessiones').length, 'de-civitate-dei': registry.unclear.filter((j) => j.work === 'de-civitate-dei').length },
      inNotesExcluded: { confessiones: wc1.log.noteStats, 'de-civitate-dei': wd.log.noteStats },
      furnitureByRule: byRule,
      correctionsApplied: furn.correctionsApplied,
      correctionsStale: furn.correctionsStale.length,
    },
    furnitureStaleCorrections: furn.correctionsStale,
    witnessMapAnomalies: wit.anomalies,
    chapterStructure: { confessiones: Object.fromEntries(Object.entries(evidence.conf).map(([b, e]) => [b, { decisions: e.decisions, disagreements: e.disagreements, sectionsCompared: e.sectionsCompared }])) },
    sic: registry.sic, unclear: registry.unclear, hyphenJoins: registry.joins, leaks,
  };
  writeJSON(path.join(OUT, 'normalize-log.json'), logObj);

  const collPath = path.join(OUT, 'collation.json');
  const collation = fs.existsSync(collPath) ? JSON.parse(fs.readFileSync(collPath, 'utf8')) : null;
  fs.writeFileSync(path.join(OUT, 'REPORT.md'), buildReport({ confRows, dcdRows, confBooks, dcdBooks, registry, logObj, evidence, wc1, wd, leaks, furn, side, wit, corr, collation }));
  console.log('normalize: wrote corpus/. irregularities:', irregularities.length, ' furniture removals:', furn.removals.length, ' corrections applied:', furn.correctionsApplied, '(stale ' + furn.correctionsStale.length + ')', ' sic:', registry.sic.length);
}

// ------------------------------------------------------------------ report
function buildReport(ctx) {
  const { confRows, dcdRows, confBooks, dcdBooks, registry, logObj, evidence, leaks } = ctx;
  const L = [];
  const P = (s = '') => L.push(s);
  const tbl = (rows, exp, pref = new Set()) => {
    P('| Book | Title | Chapters | Sections | Words |' + (exp ? ' Expected ch. (brief) |' : ''));
    P('|---|---|---|---|---|' + (exp ? '---|' : ''));
    let c = 0, s = 0, w = 0;
    rows.forEach((r, i) => { P(`| ${r.n} | ${r.title} | ${r.chapters} | ${r.sections} | ${r.words} |` + (exp ? ` ${exp[i]}${pref.has(r.n) ? ' + preface' : ''}${exp[i] + (pref.has(r.n) ? 1 : 0) !== r.chapters ? ' **differs**' : ''} |` : '')); c += r.chapters; s += r.sections; w += r.words; });
    P(`| **Total** | | **${c}** | **${s}** | **${w}** |` + (exp ? ' |' : ''));
  };
  P('# Orthotext normalization report');
  P();
  P('Generated by `orthotext/normalize.mjs` (deterministic). Sources: OpenGreekAndLatin/csel-dev @ ' + COMMIT + ', CC BY-SA 4.0. Words = whitespace-delimited tokens of section text (headings and book titles excluded).');
  P();
  P('## Per-book counts');
  P(); P('### Confessiones (CSEL 33, Knöll 1896)'); P(); tbl(confRows, EXPECTED.confessiones.chapters);
  P(); P('Sections per book vs brief: ' + confRows.map((r, i) => `${r.n}:${r.sections}${r.sections === EXPECTED.confessiones.sections[i] ? '' : '(brief ' + EXPECTED.confessiones.sections[i] + ')'}`).join(' ') + '.');
  P(); P('### De civitate Dei (CSEL 40, Hoffmann 1899-1900)'); P(); tbl(dcdRows, EXPECTED['de-civitate-dei'].chapters, new Set(dcdBooks.filter((b) => b.chapters[0].n === 'pr').map((b) => b.n)));
  P(); P('Chapter counts include the four prefaces (books 1, 5, 6, 7; chapter n "pr"), so those books show numbered chapters + 1. "Expected ch." is the brief\'s numbered-chapter count; books 14 and 17 use the traditional 28 and 24, which the source reaches only through the two chapter splits documented below.');
  P();

  P('## Specific investigations');
  P();
  P('### (a) Confessiones book 6: chapter count');
  P();
  const e6 = evidence.conf[6];
  const b6 = confBooks.find((b) => b.n === 6);
  const msN = e6.msLog.reduce((a, m) => a + m.ms.length, 0);
  P(`Book 6 has ${msN} chapter milestones (<milestone unit="altchapter">), numbered 1..${msN} without gaps; the brief expects 16. No milestone number is skipped: the 16th milestone is simply absent from the markup. Section-to-milestone map (section : milestone at its start):`);
  P();
  P('`' + e6.msLog.filter((m) => m.ms.length).map((m) => `s${m.section}:ch${m.ms.join('+')}(L${m.line})`).join(' ') + '`');
  P();
  const lastMsSec = [...e6.msLog].reverse().find((m) => m.ms.length);
  const after = e6.msLog.filter((m) => Number(m.section) > Number(lastMsSec.section));
  P(`The final milestone (chapter ${lastMsSec.ms.join(',')}) is at section ${lastMsSec.section} (L${lastMsSec.line}). It is followed by ${after.length} section(s) with no milestone: ${after.map((m) => 's' + m.section + ' (L' + m.line + ')').join(', ')}.`);
  const q = (n) => { const u = e6.units.find((x) => x.n === String(n)); return u ? u.text.replace(/\s+/g, ' ').slice(0, 170) : ''; };
  const tail = (n) => { const u = e6.units.find((x) => x.n === String(n)); return u ? u.text.replace(/\s+/g, ' ').slice(-170) : ''; };
  P();
  P(`Surrounding text, quoted from the normalized output. Section ${lastMsSec.section} opens: "${q(lastMsSec.section)} ..." and ends: "... ${tail(lastMsSec.section)}". The next section ${Number(lastMsSec.section) + 1} opens: "${q(Number(lastMsSec.section) + 1)} ...".`);
  P();
  const inf = logObj.irregularities.filter((r) => r.kind === 'chapter-inferred-from-printed-numeral' && r.book === 6);
  P(inf.length ? `Evidence for the missing chapter: the text of section ${after.map((m) => m.section).join(',')} itself begins with a printed chapter numeral (see the quoted opening above: "XYI." = OCR of "XVI", with Y misread for V). It is the only place in the Confessiones main text where a printed chapter numeral survives. Because the preceding milestone is 15, the numeral continues the sequence (15 -> 16) and is not ambiguous. Treatment: section ${after.map((m) => m.section).join(',')} was placed in a chapter numbered 16 (ref 6.16.${after.map((m) => m.section).join(',')}); the numeral is print apparatus and is removed from the text (FURNITURE-REMOVED.json, rule printed-chapter-numeral; the quoted opening above is the pre-removal source text) and the inference is recorded in KNOWN-GAPS.json (key ${inf[0].key}). Book 6 therefore has ${b6.chapters.length} chapters, matching the brief.` : `Treatment: no chapter number was invented; section ${after.map((m) => m.section).join(',')} stays in chapter ${lastMsSec.ms.slice(-1)[0]}; book flagged ${b6.chapters.length} vs 16.`);
  P();
  P('### (b) De civitate Dei: the four chapter divs without n');
  P();
  for (const bn of Object.keys(evidence.dcd)) {
    const ds = evidence.dcd[bn].divs;
    ds.forEach((d, i) => {
      if (d.n == null && d.sub === 'chapter') {
        const prev = ds[i - 1], next = ds[i + 1];
        P(`- Book ${bn}, source L${d.line}: \`<div subtype="chapter">\` with no n. Content: ${d.empty ? 'EMPTY (no text, no titles, no notes)' : 'NON-EMPTY'}. It sits between chapter ${prev ? prev.n : '?'} (L${prev ? prev.line : '?'}) and chapter ${next ? next.n : '?'} (L${next ? next.line : '?'}), directly after a \`<pb>\`. Action: dropped (it contains nothing); no chapter number derived or consumed. Numbered chapters ${prev ? prev.n : '?'} and ${next ? next.n : '?'} are consecutive, so the empty div is an encoding artefact rather than a missing chapter.`);
      }
    });
  }
  P();
  P('### (c) De civitate Dei books 14 and 17');
  P();
  for (const bn of [14, 17]) {
    const bk = dcdBooks.find((b) => b.n === bn);
    const divs = evidence.dcd[bn].divs.filter((d) => d.sub === 'chapter' && !d.empty);
    P(`- Book ${bn}: ${divs.length} numbered chapter divs (n=${divs[0].n}..${divs[divs.length - 1].n}, contiguous: ${divs.every((d, i) => Number(d.n) === i + 1)}). After normalization: ${bk.chapters.length} chapters (n=${bk.chapters[0].n}..${bk.chapters[bk.chapters.length - 1].n}).`);
  }
  for (const r of logObj.irregularities.filter((x) => x.kind === 'chapter-split-at-label' || x.kind === 'heading-from-p')) P(`  - ${r.work} book ${r.book}: ${r.detail}`);
  P();
  P('Both books lacked their last chapter as a `<div>`: the printed heading ("CAPUT XXVIII." in book 14, "CAPUT XXIIII." in book 17) is present inside the previous chapter\'s div (book 14 as an `<ab><title>` with a stray leading full stop; book 17 as a `<p>`). The chapter numeral comes from that printed heading only. See inferences below.');
  P();
  P('### (d) Footnote material outside `<note>` in main text');
  P();
  P(`Structural check: ${logObj.irregularities.filter((x) => x.kind.startsWith('markup-orphan-text') || x.kind === 'markup-nested-note' || x.kind === 'markup-unbalanced-note').length} orphan-text / nested-note / unbalanced-note anomalies were found by the walker (text outside p/title; notes are balanced and never nested). Heuristic text scan of the normalized main text (patterns: lemma brackets "N]", apparatus abbreviations, sigla runs, page-head wording, bare numbers, upper-case runs): ${leaks.length} hit(s).`);
  P();
  if (leaks.length) { for (const k of leaks.slice(0, 40)) P(`- ${k.work} ${k.ref} [${k.pattern}]: "${k.context}"`); if (leaks.length > 40) P(`- ... ${leaks.length - 40} more in normalize-log.json`); }
  else P('No hits.');
  P();
  P('Hits are candidates only; each must be read in context (many are genuine Latin or editorial brackets from the edition, which are kept verbatim).');
  P();
  const rh = leaks.filter((k) => k.pattern.startsWith('running-head'));
  for (const k of rh) {
    const sics = registry.sic.filter((x) => x.work === k.work && x.ref === k.ref && x.text === 'cap');
    P(`**Confirmed running-head leak**: ${k.work} ${k.ref}: the printed running head "de ciuitate dei lib. XVIII. cap 27. 28." plus page number 305 sits in the main text as the first line after \`<pb n="305"/>\` (source L${sics.length ? sics[0].line : '?'}; its \`<sic>cap</sic>\` marks it), outside any \`<note>\`. Context: "${k.context}". Removed (rule running-head).`);
    P();
  }
  const numLeaks = leaks.filter((k) => k.pattern.startsWith('digits-only'));
  let digTok = 0, zeroTok = 0;
  for (const bks of [confBooks, dcdBooks]) for (const b of bks) for (const c of b.chapters) for (const t of [c.heading || '', ...c.sections.map((x) => x.text)]) for (const tok of t.split(/\s+/)) { if (/\d/.test(tok)) digTok++; if (tok === '0') zeroTok++; }
  P(`Marginal line numbers (the edition's 5/10/15/... line counter, OCR'd into the running text) appeared as bare digit tokens mid-sentence (16 units flagged before the furniture rules; ${numLeaks.length} unit(s) still flagged by the digits-only heuristic after removal, see below). Those that fit the marginal pattern are now removed (see section "Page furniture removed"); the rest are left and listed there. Tokens that merely contain digits inside OCR noise (e.g. "abundante1", "facinus1") are not flagged individually; main-text tokens containing a digit total ${digTok} (including ${zeroTok} bare "0", which are OCR of the letter O, e.g. "0 uera uita").`);
  P();
  for (const [id, w] of [['Confessiones', ctx.wc1], ['De civitate Dei', ctx.wd]]) {
    const hi = w.log.hiMain, byRend = {};
    for (const h of hi) byRend[h.rend || '(none)'] = (byRend[h.rend || '(none)'] || 0) + 1;
    P(`\`<hi>\` elements inside main text (notes excluded), ${id}: ${hi.length} (${Object.entries(byRend).map(([k, v]) => k + ':' + v).join(', ')}). Italic ones are the usual carrier of apparatus siglas, so they were listed: ` + (hi.filter((h) => h.rend === 'italic').slice(0, 25).map((h) => `L${h.line} "${h.text.replace(/\s+/g, ' ').trim().slice(0, 30)}"`).join('; ') || 'none') + '.');
    P();
  }
  extraSections(ctx, P);
  P('## Short and long units');
  P();
  const sl = [];
  for (const [wk, bks] of [['confessiones', confBooks], ['de-civitate-dei', dcdBooks]]) for (const b of bks) for (const c of b.chapters) for (const s of c.sections) { const n = wc(s.text); if (n < 15 || n > 4000) sl.push(`${wk} ${s.ref}: ${n} words`); }
  P(`Units under 15 words or over 4000 words (${sl.length}): ` + (sl.join('; ') || 'none') + '.');
  P();

  P('## Structural irregularities and inferences (all)');
  P();
  P('Every entry has a key used by `corpus/KNOWN-GAPS.json`. Line numbers refer to the raw source files.');
  P();
  const groups = {};
  for (const r of logObj.irregularities) (groups[r.kind] ||= []).push(r);
  for (const [k, arr] of Object.entries(groups)) {
    P(`### ${k} (${arr.length})`);
    P();
    for (const r of arr.slice(0, 60)) P(`- \`${r.key}\` (L${r.line}): ${r.detail}`);
    if (arr.length > 60) P(`- ... ${arr.length - 60} more in normalize-log.json`);
    P();
  }
  if (!logObj.irregularities.length) { P('None.'); P(); }

  P('## Hyphen joins');
  P();
  P(`Words split across \`<lb/>\` with a trailing hyphen were rejoined (hyphen removed): Confessiones ${logObj.counts.hyphenJoins.confessiones}, De civitate Dei ${logObj.counts.hyphenJoins['de-civitate-dei']}, total ${registry.joins.length}. First 15: ` + registry.joins.slice(0, 15).map((j) => `${j.work === 'confessiones' ? 'C' : 'D'} ${j.ref} "${j.before} | ${j.after}"`).join('; ') + '.');
  P();
  P('Source headings also contain literal "hyphen + space" fragments that are not line-break joins (e.g. "uasta- tione"); these are preserved verbatim.');
  P();
  P('## `<sic>` items (main text)');
  P();
  P(`Count: Confessiones ${logObj.counts.sic.confessiones}, De civitate Dei ${logObj.counts.sic['de-civitate-dei']} (in-note occurrences are excluded with their notes: Confessiones ${logObj.counts.inNotesExcluded.confessiones.sic}, De civitate Dei ${logObj.counts.inNotesExcluded['de-civitate-dei'].sic}). Text is kept verbatim. First 40:`);
  P();
  registry.sic.slice(0, 40).forEach((s) => P(`- ${s.ref} (L${s.line}): "${s.text}" ${JSON.stringify(s.attrs)}`));
  P();
  P('## `<unclear>` items (main text)');
  P();
  P(`Count: Confessiones ${logObj.counts.unclear.confessiones}, De civitate Dei ${logObj.counts.unclear['de-civitate-dei']} (in notes, excluded: Confessiones ${logObj.counts.inNotesExcluded.confessiones.unclear}, De civitate Dei ${logObj.counts.inNotesExcluded['de-civitate-dei'].unclear}). Empty \`<unclear/>\` elements are logged gaps; the two in De civitate Dei 1.7 carry marked editorial supplements (orthotext/supplements.json). First 40:`);
  P();
  registry.unclear.slice(0, 40).forEach((s) => P(`- ${s.ref} (L${s.line}): ${s.empty ? 'EMPTY gap' : '"' + s.text + '"'}; before "${s.before}" after "${s.after}"`));
  P();
  return L.join('\n') + '\n';
}

main();

// ------------------------------------------------------------------ report: furniture, structure decisions, collation
function extraSections(ctx, P) {
  const { furn, logObj, evidence, wit, side } = ctx;
  const confl = (r) => (r.work === 'confessiones' ? 'C' : 'D');
  P('## Page furniture removed (decision A)');
  P();
  P('Full log with context: `corpus/FURNITURE-REMOVED.json`. Removals by rule (Confessiones / De civitate Dei):');
  P();
  P('| Rule | Confessiones | De civitate Dei | Total |');
  P('|---|---|---|---|');
  const by = logObj.counts.furnitureByRule;
  let tc = 0, td = 0;
  for (const [rule, v] of Object.entries(by)) { P(`| ${rule} | ${v.confessiones} | ${v['de-civitate-dei']} | ${v.confessiones + v['de-civitate-dei']} |`); tc += v.confessiones; td += v['de-civitate-dei']; }
  P(`| **Total log entries** | **${tc}** | **${td}** | **${tc + td}** |`);
  P();
  P('Rules: (1) marginal-line-number = a standalone token of 1-2 digits whose value is a multiple of 5 between 5 and 50, followed by a word, either between two words, or as the very first token of a unit, or glued to an end-of-line hyphen ("Si-10 byllam"); (2) hyphen-join = when the number sat right after an end-of-line hyphen the word is rejoined ("pos- 25 semus" -> "possemus"); (3) running-head = "<u>ciuitate dei lib. N . cap n. p.ppp" (De civitate Dei 18.28); (4) printed-chapter-numeral = "XYI." at the start of Confessiones 6.16.26 (OCR of XVI, equals the chapter number) and caput-label = any "CAPUT n." label left inside section text (none left). Every other digit-bearing token is left untouched.');
  P();
  for (const r of furn.removals) P(`- ${r.ref} [${r.rule}] removed \`${r.removed}\`${r.form ? ' (' + r.form + ')' : ''}${r.joined ? ' -> ' + r.joined : ''}: ...${r.before} | ${r.after}...`);
  P();
  const rd = furn.remainingDigitTokens;
  P(`### Digit tokens that remain in the text (${rd.length}; none removed because they do not fit the marginal pattern)`);
  P();
  const bare = rd.filter((x) => x.bare);
  P(`Bare digit tokens (${bare.length}): ` + bare.map((x) => `${x.ref} "${x.token}" (...${x.before.slice(-24)} [] ${x.after.slice(0, 20)}...)`).join('; ') + '.');
  P();
  P('Reasons they stay: "0" is the OCR of the interjection O (not a line number); "1" after "profun-" / "salutem" (8.4.9), "1" in "cae- 1 u m" (11.31.41), "216" (8.9.21), "9" (15.7), "108" in "ange- 108 suos" (20.5) are not multiples of 5 in 5..50, so they are not recognised as marginal numbers (108 is probably an OCR of the word "los"; "1 u m" an OCR of "lum": left, not guessed). Mixed tokens (digit glued to letters, e.g. "deus1", "est.3", "7cvoVjv,") are OCR damage or footnote marks and are class ii candidates for the collation corrections. The full list is in FURNITURE-REMOVED.json (remainingDigitTokens).');
  P();
  P('## Chapter structure of the Confessiones (decision B)');
  P();
  P('The witness headings "== b.c.s ==" give a section->chapter map for all 453 sections (witness map anomalies: ' + (logObj.witnessMapAnomalies.length ? logObj.witnessMapAnomalies.join('; ') : 'none') + '). It was compared with the CSEL milestone-derived map.');
  P();
  const cs = logObj.chapterStructure.confessiones;
  const compared = Object.values(cs).reduce((a, e) => a + e.sectionsCompared, 0);
  const dis = Object.values(cs).flatMap((e) => e.disagreements);
  P(`Sections compared: ${compared}. Disagreements after the decisions below: ${dis.length}${dis.length ? ' (' + dis.map((d) => `${d.book}.s${d.section}: CSEL ch ${d.csel} vs witness ch ${d.witness}`).join('; ') + ')' : ''}. No chapter is empty (checked in validate).`);
  P();
  P('The six chapter milestones that fall inside a section (words preceding the milestone are counted in the source text before hyphen joins and furniture removal):');
  P();
  P('| Section | Milestone (chapter) | Words before milestone / section words | CSEL-derived chapter | Witness chapter | Decision |');
  P('|---|---|---|---|---|---|');
  for (const e of Object.values(cs)) for (const d of e.decisions) P(`| ${d.book}.${d.section} | ${d.milestone} (L${d.line}) | ${d.wordsBefore} / ${d.wordsTotal} | ${d.csel} | ${d.witness ?? '-'} | ${d.moved ? 'moved to chapter ' + d.milestone + ' (inference)' : /UNRESOLVED/.test(d.verdict) ? 'UNRESOLVED' : 'kept in chapter ' + d.csel + (String(d.witness) === d.csel ? ' (witness agrees)' : '')} |`);
  P();
  P('Evidence per case (also logged as irregularity kind midsection-milestone):');
  P();
  for (const r of logObj.irregularities.filter((x) => x.kind === 'midsection-milestone' || x.kind === 'unresolved-chapter-assignment')) P(`- \`${r.key}\`: ${r.detail}`);
  P();
  P('Note: in all five "kept" cases the milestone falls after 90-100% of the section text (the milestone is effectively at the section end); in book 3 section 21 (the moved one) it falls after 1 of 216 words (effectively at the section start). Both patterns are consistent with the witness assignment.');
  P();
  P('## Lacunae in the digital source: De civitate Dei 1.7');
  P();
  const gaps = logObj.unclear.filter((u) => u.work === 'de-civitate-dei' && u.ref === '1.7' && u.empty);
  P(`The CSEL TEI has two empty \`<unclear/>\` elements in 1.7 (source L${gaps.map((g) => g.line).join(', ')}). They are gaps in the digital source caused by an ink blot on the scanned page (see gather/PROVENANCE.md), not lacunae in the edition. The missing letters are supplied in the corpus as marked editorial supplements, ⟨ill⟩e and ⟨V⟩isitabo (orthotext/supplements.json; logged in CORRECTIONS.json with class "supplement"). The source as it stands: first gap: after "ille terruit, ille frenauit." and before the fragment "e mirabiliter temperauit, ..." (the unsupplemented source text reads "... ille frenauit. e mirabiliter temperauit, qui per prophetam tanto ante dixit: isitabo in uirga ..."). Second gap: after "dixit:" and before the fragment "isitabo in uirga".`);
  P();
  const wtxt = fs.readFileSync(path.join(R, 'sources/raw/wikisource/de-civitate-dei/book-01.wiki'), 'utf8');
  const wi = wtxt.indexOf('ille frenauit');
  P('What the witness (la.wikisource, revision ids in the manifest) has at the same spot, quoted as evidence only: "' + (wi >= 0 ? wtxt.slice(wi - 30, wi + 140).replace(/\s+/g, ' ') : '(not found)') + '". So at the first gap the witness has "ille" where the CSEL text has the fragment "e" (the witness reading continues ", ille mirabiliter temperauit"), and at the second gap the witness has "Visitabo" where CSEL has the fragment "isitabo". The supplements rest on the page image, the silent apparatus of Hoffmann and the printed text of Dombart, not on the witness alone; the gaps stay recorded in KNOWN-GAPS.json (empty-unclear-gap).');
  P();
  P('## Headings that sit in the body text (found by the collation; not changed)');
  P();
  const col = ctx.collation;
  if (col) {
    const hl = col.flaggedUnitsNotRatioOutliers.concat(col.outliers).filter((o) => o.flags.includes('extra-in-csel'));
    P('The completeness check found CSEL units whose first paragraph (a capitulum summary) is absent from the witness: ' + hl.map((o) => o.unit).join(', ') + '. In these chapters the capitulum was not recognised as a heading (heading null, or "CAPUT n" taken as heading) and stays as the first paragraph of the section text. For completeness: De civitate Dei chapters with a null heading (non-preface): ' + ctx.dcdBooks.flatMap((b) => b.chapters.filter((c) => c.n !== 'pr' && !c.heading).map((c) => b.n + '.' + c.n)).join(', ') + '; chapters whose heading field starts with the printed label "CAPUT": ' + ctx.dcdBooks.flatMap((b) => b.chapters.filter((c) => c.heading && /^CAPUT/.test(c.heading)).map((c) => b.n + '.' + c.n)).join(', ') + '. Not changed (outside decisions A-D); see COLLATION.md.');
  } else P('(collation not yet run)');
  P();
  P('## Collation summary (decision C)');
  P();
  if (!col) { P('corpus/collation.json not found: run node orthotext/collate.mjs, then normalize again (see orthotext/README.md).'); P(); return; }
  P(`Full report: \`corpus/COLLATION.md\`. Units compared: ${col.totals.units}. Completeness outliers (ratio outside ${col.parameters.ratioRange.join('-')} or similarity < ${col.parameters.minSimilarity} or unit absent): ${col.outliers.length}; further units with unmatched runs of >=${col.parameters.runMin} words: ${col.flaggedUnitsNotRatioOutliers.length}. Units flagged "text missing in CSEL": ${col.textMissingInCsel.length}${col.textMissingInCsel.length ? ' (' + col.textMissingInCsel.join(', ') + ')' : ''}.`);
  P();
  P('Outliers: ' + col.outliers.map((o) => `${o.work === 'confessiones' ? 'Conf' : 'DCD'} ${o.unit} [${o.flags.join(', ')}]`).join('; ') + '.');
  P();
  const sums = {};
  for (const r of col.differences.byBook) { const k = r.work; sums[k] ||= { i: 0, ii: 0, iii: 0, iv: 0 }; for (const c of ['i', 'ii', 'iii', 'iv']) sums[k][c] += r[c]; }
  P('Aligned substitutions by class: ' + Object.entries(sums).map(([k, v]) => `${k}: i=${v.i}, ii=${v.ii}, iii=${v.iii}, iv=${v.iv}`).join('; ') + '.');
  P();
  const u = col.unreconciled;
  P(`Corrections applied to the corpus: ${side.corrections.length} (generated: ${col.corrections.count}; class ii ${col.corrections.byClass.ii}, class iii ${col.corrections.byClass.iii}); stale (not applicable): ${logObj.counts.correctionsStale}. Unreconciled (left as printed): class ii ${u.ii.unreconciled}, class iii (sic, differing from witness) ${u.iii.unreconciledDiffering}, class iv ${u.iv.unreconciled}.`);
  P();
}
