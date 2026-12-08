// Shared helpers for normalize.mjs / collate.mjs / validate.mjs (zero dependencies).
export const WORK_IDS = ['confessiones', 'de-civitate-dei'];

// Token = whitespace-delimited item of corpus text (newlines count as whitespace).
export const tokensOf = (text) => text.split(/\s+/).filter(Boolean);

const LETTER = /\p{L}/u;

// Comparison key K0 (as specified): lowercase, strip diacritics, strip punctuation, v->u, j->i.
// Digits are kept (a token with a digit never equals a clean Latin word).
export function key0(tok) {
  let s = tok.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
  s = s.replace(/æ/g, 'ae').replace(/œ/g, 'oe');
  s = s.replace(/[^\p{L}\p{N}]+/gu, '');
  return s.replace(/v/g, 'u').replace(/j/g, 'i');
}

// Token core: the token without leading/trailing non-alphanumerics ("(corr)," -> "corr"); returns [lead, core, trail].
export function splitPunct(tok) {
  const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su.exec(tok);
  return [m[1], m[2], m[3]];
}

// Orthographic folding K1: ordered, named rules applied on top of K0. Each rule maps a K0 string to a K0 string.
const PFX = '(?:in|con|re|per|prae|inter|de|ex|dis|trans|pro|co|ob|sub|ad|e|ne|se|circum|super|supra|com|an|ab|a|su)?';
const asm = (from, to) => [new RegExp('^(' + PFX + ')' + from), (m, p) => p + to];
export const ORTH_RULES = [
  ['ae/oe->e', (k) => k.replace(/ae|oe/g, 'e')],
  ['y->i', (k) => k.replace(/y/g, 'i')],
  ['quu->cu (quur/cur, quum/cum)', (k) => k.replace(/^quu/, 'cu')],
  ['exs->ex (exspectatio/expectatio, exsequitur/exequitur)', (k) => k.replace(/exs/g, 'ex')],
  ['mp before s/t (sumsit/sumpsit, contemta/contempta, promtu/promptu)', (k) => k.replace(/mp(?=[st])/g, 'm')],
  ['tent-/tempt- (tentatio/temptatio)', (k) => k.replace(/^temt(?=at|ar|an)/, 'tent')],
  ['d/t/c before qu (adque/atque, quidquam/quicquam)', (k) => k.replace(/[dtc](?=qu)/g, 't')],
  ['aput/apud', (k) => k.replace(/^apu[dt]$/, 'apud')],
  ['di/dii, dis/diis (plural of deus)', (k) => k.replace(/^dii$/, 'di').replace(/^diis$/, 'dis')],
  ['Sylla/Sulla', (k) => k.replace(/^su(?=ll)/, 'si')],
  ['ph->f, th->t, ch->c', (k) => k.replace(/ph/g, 'f').replace(/th/g, 't').replace(/ch/g, 'c')],
  ['k->c', (k) => k.replace(/k/g, 'c')],
  ['h omission (habundare/abundare, michi/mihi)', (k) => (k.length > 3 ? k.replace(/h/g, '') : k)],
  ['prefix assimilation (adq/acq, adc/acc, inp/imp, conl/coll, subp/supp, obf/off ...)', (k) => {
    const table = [['adc', 'acc'], ['adf', 'aff'], ['adg', 'agg'], ['adl', 'all'], ['adp', 'app'], ['adq', 'acq'], ['adr', 'arr'], ['ads', 'ass'], ['adt', 'att'], ['adn', 'ann'],
      ['inp', 'imp'], ['inb', 'imb'], ['inm', 'imm'], ['inl', 'ill'], ['inr', 'irr'],
      ['conb', 'comb'], ['conl', 'coll'], ['conm', 'comm'], ['conp', 'comp'], ['conr', 'corr'],
      ['subc', 'succ'], ['subf', 'suff'], ['subg', 'sugg'], ['subm', 'summ'], ['subp', 'supp'], ['subr', 'surr'],
      ['obc', 'occ'], ['obf', 'off'], ['obp', 'opp'], ['disf', 'diff']];
    const rx = new RegExp('^(' + PFX + ')(' + table.map((t) => t[0]).join('|') + ')');
    const out = k.replace(rx, (m, p, a) => p + table.find((t) => t[0] === a)[1]);
    return out;
  }],
  ['ci/ti before vowel (iustitia/iusticia, ocium/otium)', (k) => k.replace(/ci(?=[aeou])/g, 'ti')],
  ['-iens/-ies (totiens/toties)', (k) => k.replace(/iens$/, 'ies')],
  ['-is/-es (omnis/omnes)', (k) => k.replace(/(?:is|es)$/, 'es')],
  ['single/double consonant (adpetit/appetit, litera/littera)', (k) => k.replace(/([bcdfglmnprst])\1/g, '$1')],
];
export const ORTH_NAMES = ORTH_RULES.map((r) => r[0]);
export function key1(k0, skip = -1) {
  let k = k0;
  ORTH_RULES.forEach((r, i) => { if (i !== skip) k = r[1](k); });
  return k;
}
// Which orthographic rules are necessary for the two K0 keys to become equal? null if they never become equal.
export function orthRulesNeeded(a0, b0) {
  if (key1(a0) !== key1(b0)) return null;
  const need = [];
  ORTH_RULES.forEach((r, i) => { if (key1(a0, i) !== key1(b0, i)) need.push(r[0]); });
  return need.length ? need : [ORTH_NAMES[0]];
}

// Token impossible as Latin print: digit, internal capital (capital after the first letter in a token that also has lowercase), or non-Latin letter.
export function impossibleReason(tok) {
  if (/\p{N}/u.test(tok)) return 'digit';
  const [, core] = splitPunct(tok);
  const letters = [...core].filter((c) => LETTER.test(c));
  if (letters.some((c) => !/\p{Script=Latin}/u.test(c))) return 'non-Latin';
  if (letters.length > 1 && letters.slice(1).some((c) => c !== c.toLowerCase()) && letters.some((c) => c !== c.toUpperCase())) return 'internal-capital';
  return null;
}
export const isGreek = (tok) => /[\u0370-\u03ff\u1f00-\u1fff]/.test(tok);

export function editDistance(a, b, max = 3) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
