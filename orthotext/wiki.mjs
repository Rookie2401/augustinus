// Parser for the Latin Wikisource witness wikitext (EVIDENCE ONLY; never copied into the corpus).
// Zero dependencies. Input files are untrusted data.
import fs from 'node:fs';
import path from 'node:path';

export const romanVal = (s) => {
  const m = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let t = 0;
  for (let i = 0; i < s.length; i++) { const a = m[s[i]], b = m[s[i + 1]] || 0; t += a < b ? -a : a; }
  return t;
};

// Remove wiki furniture, keep running text. Angle-bracket tokens such as <et> are Latin quotation marks in the
// witness, so only a closed list of real tags is stripped.
export function cleanWiki(s) {
  s = s.replace(/\{\{[\s\S]*?\}\}/g, ' ');
  s = s.replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, ' '); // footnote content is editorial, not text
  s = s.replace(/<\/?(?:div|poem|ref|br|span|small|sup|sub|center|nowiki|references)\b[^>]*>/gi, ' ');
  s = s.replace(/\[\[(?:[a-z]{2,3}:)[^\]]*\]\]/g, ' ');
  s = s.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, '$1');
  s = s.replace(/'''?/g, '');
  return s;
}

const readLines = (f) => fs.readFileSync(f, 'utf8').replace(/^﻿/, '').split(/\r?\n/);

// Confessiones: headings "== b.c.s ==". Returns [{book, chapter, section, text, line}] and anomalies.
export function parseConfBook(file, bookNo) {
  const lines = readLines(file);
  const units = [], anomalies = [];
  let cur = null, pre = [];
  const body = lines.join('\n');
  // work on cleaned text but keep headings: clean templates first
  const cleaned = cleanWiki(body).split('\n');
  cleaned.forEach((l, i) => {
    const m = /^==\s*(\d+)\.(\d+)\.(\d+)\s*==\s*$/.exec(l);
    if (m) { cur = { book: +m[1], chapter: +m[2], section: +m[3], text: '', line: i + 1 }; units.push(cur); if (+m[1] !== bookNo) anomalies.push(`heading ${l.trim()} in book file ${bookNo}`); return; }
    if (/^=+/.test(l)) { anomalies.push(`unrecognised heading "${l.trim()}"`); return; }
    if (cur) cur.text += ' ' + l; else if (l.trim()) pre.push(l.trim());
  });
  if (pre.length) anomalies.push(`text before first heading: "${pre.join(' ').slice(0, 80)}"`);
  for (const u of units) u.text = u.text.replace(/\s+/g, ' ').trim();
  return { units, anomalies };
}

// De civitate Dei: unit markers "[XIV]", "==[XIV]==", "==XIV==" or "[Pr]" at line start (text may follow on the same line).
export function parseDcdFile(file) {
  const lines = cleanWiki(readLines(file).join('\n')).split('\n');
  const units = [], anomalies = [], pre = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m = /^\s*(?:==\s*)?\[\s*(Pr|[IVXLCDM]+)\s*\]\s*(?:==)?\s*(.*)$/.exec(l) || /^\s*==\s*(Pr|[IVXLCDM]+)\s*==\s*(.*)$/.exec(l);
    if (m) { cur = { label: m[1], text: m[2] || '', line: i + 1, how: /^\s*==/.test(l) ? 'heading' : 'inline' }; units.push(cur); continue; }
    if (/^=+/.test(l)) { anomalies.push(`unrecognised heading "${l.trim()}" (line ${i + 1})`); continue; }
    if (cur) cur.text += ' ' + l; else if (l.trim()) pre.push(l.trim());
  }
  for (const u of units) u.text = u.text.replace(/\s+/g, ' ').trim();
  return { units, anomalies, pre: pre.join(' ').replace(/\s+/g, ' ').trim() };
}

export function loadWitness(R) {
  const base = path.join(R, 'sources/raw/wikisource');
  const conf = [], dcd = [];
  for (let b = 1; b <= 13; b++) conf.push({ book: b, ...parseConfBook(path.join(base, 'confessiones', `book-${String(b).padStart(2, '0')}.wiki`), b) });
  for (let b = 1; b <= 22; b++) dcd.push({ book: b, ...parseDcdFile(path.join(base, 'de-civitate-dei', `book-${String(b).padStart(2, '0')}.wiki`)) });
  const prologus = parseDcdFile(path.join(base, 'de-civitate-dei', 'prologus.wiki'));
  return { conf, dcd, prologus };
}
