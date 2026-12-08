// GitHub Pages extras for `node build.mjs --pages`: .nojekyll, 404.html, licence/attribution docs, provenance logs,
// and the site check (no root-absolute URLs; every file index.html references exists).
import fs from 'node:fs';
import path from 'node:path';

export const CC_URL = 'https://creativecommons.org/licenses/by-sa/4.0/';
export const PROVENANCE_FROM_CORPUS = ['CORRECTIONS.json', 'CORRECTIONS-REJECTED.json', 'FURNITURE-REMOVED.json', 'KNOWN-GAPS.json', 'REPORT.md', 'COLLATION.md'];

export class PagesError extends Error {}

export const NOT_FOUND_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found · Augustinus</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%238a2a1c'/%3E%3C/svg%3E">
<style>
  body { margin: 0; font: 1.1rem/1.6 Georgia, "Times New Roman", serif; background: #fbf8f1; color: #231f1a; }
  main { max-width: 36rem; margin: 0 auto; padding: 2rem 1rem; }
  a { color: #8a2a1c; display: inline-block; padding: .6rem 0; min-height: 44px; }
  @media (prefers-color-scheme: dark) { body { background: #17140f; color: #e9e2d3; } a { color: #e59a82; } }
</style>
</head>
<body>
<main>
<h1>Page not found</h1>
<p>This address does not exist. Augustinus is a single-page app: its pages live after the <code>#</code> in the address.</p>
<p><a id="home" href="./">Back to the library</a></p>
</main>
<script>
// Project sites on github.io live at /<repo>/; elsewhere the app is at the root. (No absolute asset URLs are used.)
(function () {
  var base = '/';
  if (/\\.github\\.io$/i.test(location.hostname)) {
    var seg = location.pathname.split('/')[1];
    if (seg) base = '/' + seg + '/';
  }
  document.getElementById('home').setAttribute('href', base);
})();
</script>
</body>
</html>
`;

const editionLine = (w) => {
  const e = w.edition || {};
  const bits = [e.editor && `ed. ${e.editor}`, e.series && (e.volume ? `${e.series} ${e.volume}` : e.series), e.year, e.publisher].filter(Boolean);
  return bits.join(', ');
};
const repoUrl = (s = {}) => (/^[\w.-]+\/[\w.-]+$/.test(s.repo ?? '') ? `https://github.com/${s.repo}` : s.repo ?? '');

function worksFromCorpus(corpusDir) {
  const idx = JSON.parse(fs.readFileSync(path.join(corpusDir, 'index.json'), 'utf8'));
  return idx.works.map((w) => JSON.parse(fs.readFileSync(path.join(corpusDir, w.path), 'utf8')));
}

function workSection(w) {
  const s = w.source || {};
  return [
    `### ${w.title} (${w.author})`, '',
    `- Edition: ${editionLine(w)}`,
    `- Digital source: ${repoUrl(s)} (commit \`${s.commit}\`), file \`${s.file}\``,
    `- Source file SHA-256: \`${s.sha256}\``,
    `- Licence of the source: ${s.licence} (${s.licenceUrl})`,
    `- Changes made: ${w.modifications ?? 'not stated'}`, '',
  ].join('\n');
}

export function licenceCorpusMd(works) {
  return `# Licence of the Latin text (corpus)

The Latin texts in the \`corpus/\` folder of this site are licensed under the
**Creative Commons Attribution-ShareAlike 4.0 International** licence (CC BY-SA 4.0):
${CC_URL}

## Editions

${works.map((w) => `- ${w.title}: ${editionLine(w)}`).join('\n')}

The editions were digitised at the University of Leipzig and published by Open Greek and Latin.

## Source

${[...new Set(works.map((w) => `${repoUrl(w.source)} at commit \`${w.source?.commit}\``))].map((l) => `- ${l}`).join('\n')}

## This corpus is an adaptation

The files in \`corpus/\` are **not** the original files. They are an adaptation of the source TEI/XML (reformatted as JSON and
changed as described below). They are shared under the same licence, CC BY-SA 4.0. No endorsement by the original authors,
editors or publishers is implied.

${works.map(workSection).join('\n')}
## What was changed

${[...new Set(works.map((w) => w.modifications).filter(Boolean))].map((m) => `- ${m}`).join('\n')}

Every individual change is logged in the files bundled in \`provenance/\`:
CORRECTIONS.json (OCR corrections applied), CORRECTIONS-REJECTED.json (candidates rejected), FURNITURE-REMOVED.json
(apparatus and page/line furniture removed), KNOWN-GAPS.json, REPORT.md, COLLATION.md and PROVENANCE.md.

## Not covered by this licence

This notice covers the Latin text only. The licence of the application code (HTML, CSS and JavaScript) has not been decided.
`;
}

export function attributionMd(works) {
  return `# Attribution

## Latin text

The Latin text of this reader is adapted from the digital CSEL editions published by Open Greek and Latin
(OpenGreekAndLatin/csel-dev), digitised at the University of Leipzig, and is licensed CC BY-SA 4.0 (${CC_URL}).

${works.map((w) => `- **${w.title}**, ${editionLine(w)}.`).join('\n')}

${works.map(workSection).join('\n')}
## Known limitations

- The text is corrected OCR of the printed editions and still contains OCR errors.
- De civitate Dei 1.7 has two lacunae in the digital source; nothing has been inserted there (see provenance/REPORT.md).

## Provenance

Logs of every change are in the \`provenance/\` folder (CORRECTIONS.json, CORRECTIONS-REJECTED.json, FURNITURE-REMOVED.json,
KNOWN-GAPS.json, REPORT.md, COLLATION.md, PROVENANCE.md). See also LICENSE-CORPUS.md.

## Application code

The licence of the application code is to be decided by the owner; no code licence is granted by this file.
`;
}

/** Adds the Pages-specific files to outDir (already containing the app + corpus). */
export function addPagesFiles({ outDir, corpusDir, gatherDir }) {
  const works = worksFromCorpus(corpusDir);
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
  fs.writeFileSync(path.join(outDir, '404.html'), NOT_FOUND_HTML);
  fs.writeFileSync(path.join(outDir, 'LICENSE-CORPUS.md'), licenceCorpusMd(works));
  fs.writeFileSync(path.join(outDir, 'ATTRIBUTION.md'), attributionMd(works));
  const prov = path.join(outDir, 'provenance');
  fs.mkdirSync(prov, { recursive: true });
  const missing = [];
  const copy = (src, name) => { if (fs.existsSync(src)) fs.copyFileSync(src, path.join(prov, name)); else missing.push(src); };
  for (const f of PROVENANCE_FROM_CORPUS) copy(path.join(corpusDir, f), f);
  copy(path.join(gatherDir, 'PROVENANCE.md'), 'PROVENANCE.md');
  if (missing.length) throw new PagesError('Missing provenance files:\n  - ' + missing.join('\n  - '));
}

// ---- site check
const ROOT_ABS = [
  [/\b(?:href|src|action|poster|data-src)\s*=\s*["']\//gi, 'root-absolute attribute URL'],
  [/\burl\(\s*["']?\//gi, 'root-absolute url()'],
  [/\bfetch\(\s*["'`]\//g, "root-absolute fetch('/…')"],
  [/\b(?:from|import)\s*\(?\s*["'`]\//g, "root-absolute import from '/…'"],
  [/\bnew URL\(\s*["'`]\//g, "root-absolute new URL('/…')"],
];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/** Returns a list of problems (empty = OK). */
export function checkSite(siteDir) {
  const problems = [];
  const rel = (p) => path.relative(siteDir, p).split(path.sep).join('/');
  for (const f of walk(siteDir)) {
    if (!/\.(html|css|js|mjs)$/i.test(f)) continue;
    const src = fs.readFileSync(f, 'utf8');
    for (const [re, label] of ROOT_ABS) {
      for (const m of src.matchAll(re)) {
        const line = src.slice(0, m.index).split('\n').length;
        problems.push(`${rel(f)}:${line}: ${label}: ${m[0]}`);
      }
    }
    // relative static imports must resolve
    if (/\.m?js$/i.test(f)) {
      for (const m of src.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
        if (!fs.existsSync(path.resolve(path.dirname(f), m[1]))) problems.push(`${rel(f)}: imported file not found: ${m[1]}`);
      }
    }
  }
  const indexPath = path.join(siteDir, 'index.html');
  if (!fs.existsSync(indexPath)) problems.push('index.html: missing');
  else {
    const h = fs.readFileSync(indexPath, 'utf8');
    for (const m of h.matchAll(/\b(?:href|src)\s*=\s*["']([^"']*)["']/gi)) {
      const u = m[1].trim();
      if (!u || u.startsWith('#') || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(u)) continue;   // anchors, data:, https:, mailto:
      const target = path.resolve(siteDir, decodeURIComponent(u.split(/[?#]/)[0]));
      if (!fs.existsSync(target)) problems.push(`index.html: referenced file not found: ${u}`);
    }
  }
  return problems;
}
