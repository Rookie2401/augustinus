// Build: R/app + a corpus directory -> R/dist, plus dist/build-manifest.json (sha256 of every file).
// Usage: node build.mjs [--corpus <dir>] [--out <dir>] [--pages]
// --pages builds the GitHub Pages site (default out: site/): dist + .nojekyll, 404.html, licence/attribution docs, provenance/, then checks it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { addPagesFiles, checkSite, PagesError } from './pages.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

export class BuildError extends Error {}

/** Verify every book referenced by every work.json exists and parses. Returns {works, books}; throws BuildError listing all problems. */
export function verifyCorpus(dir) {
  const errors = [];
  const readJson = (p, label) => {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
    catch (e) { errors.push(`${label}: ${e.code === 'ENOENT' ? 'missing' : 'invalid JSON (' + e.message + ')'}`); return null; }
  };
  const idx = readJson(path.join(dir, 'index.json'), 'index.json');
  let works = 0, books = 0;
  if (idx) {
    if (!Array.isArray(idx.works)) errors.push('index.json: "works" is not an array');
    else for (const w of idx.works) {
      const work = readJson(path.join(dir, w.path ?? ''), w.path);
      if (!work) continue;
      works++;
      if (work.id !== w.id) errors.push(`${w.path}: id "${work.id}" does not match index id "${w.id}"`);
      if (!Array.isArray(work.books)) { errors.push(`${w.path}: "books" is not an array`); continue; }
      for (const b of work.books) {
        const rel = path.posix.join(path.posix.dirname(w.path), b.file);
        const data = readJson(path.join(dir, rel), rel);
        if (!data) continue;
        books++;
        if (!Array.isArray(data.chapters)) errors.push(`${rel}: "chapters" is not an array`);
        if (data.book !== b.n) errors.push(`${rel}: book number ${data.book} does not match work.json (${b.n})`);
      }
    }
  }
  if (errors.length) throw new BuildError('Corpus verification failed:\n  - ' + errors.join('\n  - '));
  return { works, books };
}

function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}

export function build({ corpusDir = path.join(ROOT, 'corpus'), outDir = path.join(ROOT, 'dist'), appDir = path.join(ROOT, 'app'), pages = false, gatherDir = path.join(ROOT, 'gather') } = {}) {
  corpusDir = path.resolve(corpusDir); outDir = path.resolve(outDir); appDir = path.resolve(appDir);
  if (!fs.existsSync(corpusDir) || !fs.statSync(corpusDir).isDirectory())
    throw new BuildError(`Corpus directory not found: ${corpusDir}\nGenerate it first, or pass --corpus <dir> (e.g. app/test/fixtures/corpus).`);
  const within = (p, parent) => { const r = path.relative(parent, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  if (within(appDir, outDir) || within(corpusDir, outDir) || within(ROOT, outDir))
    throw new BuildError(`Refusing to clean an output directory that contains sources: ${outDir}`);
  if (!within(outDir, ROOT)) throw new BuildError(`Output directory must be inside ${ROOT}`);

  const verified = verifyCorpus(corpusDir);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.cpSync(appDir, outDir, { recursive: true, filter: (src) => path.relative(appDir, src).split(path.sep)[0] !== 'test' });
  fs.cpSync(corpusDir, path.join(outDir, 'corpus'), { recursive: true });
  verifyCorpus(path.join(outDir, 'corpus'));   // verify what actually shipped

  if (pages) {
    try { addPagesFiles({ outDir, corpusDir, gatherDir }); } catch (e) { if (e instanceof PagesError) throw new BuildError(e.message); throw e; }
    const problems = checkSite(outDir);
    if (problems.length) throw new BuildError('Site check failed:\n  - ' + problems.join('\n  - '));
  }

  const files = {};
  for (const f of listFiles(outDir)) {
    if (f === 'build-manifest.json') continue;
    const buf = fs.readFileSync(path.join(outDir, f));
    files[f] = { sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
  }
  const manifest = { builtAt: new Date().toISOString(), works: verified.works, books: verified.books, fileCount: Object.keys(files).length, files };
  fs.writeFileSync(path.join(outDir, 'build-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { outDir, ...verified, fileCount: manifest.fileCount };
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--pages') { o.pages = true; continue; }
    if (key !== '--corpus' && key !== '--out') throw new BuildError(`Unknown argument: ${key}`);
    const val = argv[++i];
    if (val === undefined) throw new BuildError(`Missing value for ${key}`);
    if (key === '--corpus') o.corpusDir = val; else o.outDir = val;
  }
  return o;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.pages && !args.outDir) args.outDir = path.join(ROOT, 'site');
    const r = build(args);
    console.log(`${args.pages ? 'Pages site check OK (no root-absolute URLs; index.html references resolve).\n' : ''}Built ${r.outDir}: ${r.works} works, ${r.books} books, ${r.fileCount} files (manifest written).`);
  } catch (e) {
    if (e instanceof BuildError) { console.error(e.message); process.exit(1); }
    throw e;
  }
}
