// Assembles the GitHub Pages site from the published reader in `edition/`:
//   node edition.mjs            -> site/  (git-ignored; what the Pages workflow uploads)
//
// `edition/` is the built Augustinus edition of Biblia (go-v0, packages/biblia, `npm run biblia:build-standalone-augustinus`), committed here
// as built; `edition/BUILD.json` names the source commit. This script changes nothing in it. It copies it to `site/`, adds the Pages files
// (.nojekyll, 404.html), the licence notice of the Latin text and the provenance logs, and then checks three things before anything is
// deployed: that the edition's text files were made from the corpus in this repository (same source commit and checksum per work, and the
// same number of books), that no file uses a root-absolute address (the site lives at /<repo>/), and that everything index.html names exists.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOT_FOUND_HTML, PROVENANCE_FROM_CORPUS, checkSite, licenceCorpusMd } from './pages.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

export class EditionError extends Error {}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const swapOnce = (text, from, to) => {
  if (text.split(from).length !== 2) throw new EditionError(`The licence notice no longer has the sentence this script rewrites: ${from.slice(0, 60)}…`);
  return text.replace(from, () => to);
};

/** The licence notice of the Latin text, as pages.mjs words it, with the two sentences that spoke of the first reader's layout set right. */
export function editionLicenceMd(works) {
  let md = licenceCorpusMd(works);
  md = swapOnce(md, 'The Latin texts in the `corpus/` folder of this site are licensed under the',
    'The Latin texts of this site (the files in `data/la/`, made from the `corpus/` folder of the repository) are licensed under the');
  md = swapOnce(md, 'The files in `corpus/` are **not** the original files.', 'The files in `data/la/` are **not** the original files.');
  md = swapOnce(md, 'They are an adaptation of the source TEI/XML (reformatted as JSON and\nchanged as described below).',
    'They are an adaptation of the source TEI/XML (reformatted as JSON,\nchanged as described below, and divided into sentences by the reader; the division is listed in `data/la/SOURCES.json`).');
  md = swapOnce(md, 'This notice covers the Latin text only. The licence of the application code (HTML, CSS and JavaScript) has not been decided.',
    'This notice covers the Latin text only. The reader is an edition of Biblia; its code is not covered by this notice, and the type (EB Garamond) is under the SIL Open Font License 1.1 (see `fonts/`).');
  return md;
}

/** The edition's text files against this repository's corpus: a list of problems (empty = they agree). */
export function checkAgainstCorpus(editionDir, corpusDir) {
  const problems = [];
  const sourcesPath = path.join(editionDir, 'data', 'la', 'SOURCES.json');
  if (!fs.existsSync(sourcesPath)) return [`${path.relative(ROOT, sourcesPath)}: missing`];
  const shipped = readJson(sourcesPath).works ?? [];
  const index = readJson(path.join(corpusDir, 'index.json'));
  const works = index.works.map((w) => readJson(path.join(corpusDir, w.path)));
  if (shipped.length !== works.length) problems.push(`the edition names ${shipped.length} works, the corpus has ${works.length}`);
  for (const w of works) {
    const s = shipped.find((x) => x.title === w.title);
    if (!s) { problems.push(`${w.title}: not named in the edition's SOURCES.json`); continue; }
    if (s.source?.commit !== w.source?.commit) problems.push(`${w.title}: source commit ${s.source?.commit} in the edition, ${w.source?.commit} in the corpus`);
    if (s.source?.sha256 !== w.source?.sha256) problems.push(`${w.title}: source checksum differs between the edition and the corpus`);
    if (s.source?.file !== w.source?.file) problems.push(`${w.title}: source file differs between the edition and the corpus`);
  }
  const corpusBooks = index.works.reduce((n, w) => n + fs.readdirSync(path.dirname(path.join(corpusDir, w.path))).filter((f) => /^book-\d+\.json$/.test(f)).length, 0);
  const editionBooks = fs.readdirSync(path.join(editionDir, 'data', 'la')).filter((f) => /^(Conf|Civ)\d+\.json$/.test(f)).length;
  if (corpusBooks !== editionBooks) problems.push(`the corpus has ${corpusBooks} books, the edition ${editionBooks}`);
  return problems;
}

export function assemble({ editionDir = path.join(ROOT, 'edition'), outDir = path.join(ROOT, 'site'), corpusDir = path.join(ROOT, 'corpus'), gatherDir = path.join(ROOT, 'gather') } = {}) {
  if (!fs.existsSync(path.join(editionDir, 'index.html'))) throw new EditionError(`No built edition in ${editionDir} (index.html is missing).`);
  if (path.resolve(outDir) !== path.join(ROOT, 'site')) throw new EditionError('The output folder is site/ and nothing else.');
  const against = checkAgainstCorpus(editionDir, corpusDir);
  if (against.length) throw new EditionError('The edition does not match the corpus:\n  - ' + against.join('\n  - '));

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.cpSync(editionDir, outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
  fs.writeFileSync(path.join(outDir, '404.html'), NOT_FOUND_HTML);
  const index = readJson(path.join(corpusDir, 'index.json'));
  fs.writeFileSync(path.join(outDir, 'LICENSE-CORPUS.md'), editionLicenceMd(index.works.map((w) => readJson(path.join(corpusDir, w.path)))));
  const prov = path.join(outDir, 'provenance');
  fs.mkdirSync(prov, { recursive: true });
  const missing = [];
  const copy = (src, name) => { if (fs.existsSync(src)) fs.copyFileSync(src, path.join(prov, name)); else missing.push(src); };
  for (const f of PROVENANCE_FROM_CORPUS) copy(path.join(corpusDir, f), f);
  copy(path.join(gatherDir, 'PROVENANCE.md'), 'PROVENANCE.md');
  if (missing.length) throw new EditionError('Missing provenance files:\n  - ' + missing.join('\n  - '));

  const problems = checkSite(outDir);
  if (problems.length) throw new EditionError('Site check failed:\n  - ' + problems.join('\n  - '));
  const count = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(dir, e.name)) : 1), 0);
  return { outDir, files: count(outDir), build: fs.existsSync(path.join(editionDir, 'BUILD.json')) ? readJson(path.join(editionDir, 'BUILD.json')) : undefined };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const r = assemble();
    console.log(`Edition matches the corpus; site check OK. Assembled ${r.outDir}: ${r.files} files${r.build ? ` (go-v0 ${r.build.sourceCommit}, build ${r.build.buildId})` : ''}.`);
  } catch (e) {
    if (e instanceof EditionError) { console.error(e.message); process.exit(1); }
    throw e;
  }
}
