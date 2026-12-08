// Fetch Latin Wikisource wikitext for Augustine's Confessiones and De civitate Dei.
// Data-only collection script. Page content is saved verbatim and never executed.
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.join(ROOT, 'sources', 'raw', 'wikisource');
const API = 'https://la.wikisource.org/w/api.php';
const UA = 'corpus-collation-script/1.0';
const DELAY_MS = 1000;

const ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX','XXI','XXII'];
const CONF_NAMES = ['Primus','Secundus','Tertius','Quartus','Quintus','Sextus','Septimus','Octavus','Nonus','Decimus','Undecimus','Duodecimus','Tertius Decimus'];

const items = [];
CONF_NAMES.forEach((n, i) => items.push({
  work: 'confessiones', file: `confessiones/book-${String(i + 1).padStart(2, '0')}.wiki`,
  title: `Confessiones/Liber ${n}`,
}));
items.push({ work: 'de-civitate-dei', file: 'de-civitate-dei/prologus.wiki', title: 'De civitate Dei/Prologus' });
ROMAN.forEach((r, i) => items.push({
  work: 'de-civitate-dei', file: `de-civitate-dei/book-${String(i + 1).padStart(2, '0')}.wiki`,
  title: `De civitate Dei/Liber ${r}`,
}));
// Index pages (read for Fons/Editio; saved for reference)
items.push({ work: 'index', file: 'index-confessiones.wiki', title: 'Confessiones', role: 'index' });
items.push({ work: 'index', file: 'index-de-civitate-dei.wiki', title: 'De civitate Dei', role: 'index' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiGet(title) {
  const url = `${API}?action=query&prop=revisions&rvprop=ids|timestamp|content&rvslots=main&format=json&formatversion=2&titles=${encodeURIComponent(title)}`;
  let lastErr;
  for (let attempt = 1; attempt <= 6; attempt++) {
    let waitMs = 5000 * attempt;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after'));
        if (ra > 0) waitMs = Math.max(waitMs, ra * 1000);
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const page = data?.query?.pages?.[0];
      if (!page) throw new Error('no pages array in response');
      return page;
    } catch (e) {
      lastErr = e;
      console.log(`  retry ${attempt} for ${title} after ${e.message}; waiting ${waitMs / 1000}s`);
      await sleep(waitMs);
    }
  }
  throw lastErr;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const permalink = (revid) => `https://la.wikisource.org/w/index.php?oldid=${revid}`;

await mkdir(OUT, { recursive: true });
await mkdir(path.join(OUT, 'confessiones'), { recursive: true });
await mkdir(path.join(OUT, 'de-civitate-dei'), { recursive: true });

const entries = [];
for (let i = 0; i < items.length; i++) {
  const it = items[i];
  if (i > 0) await sleep(DELAY_MS);
  const base = { requested_title: it.title, file: it.file ? `sources/raw/wikisource/${it.file}` : null, role: it.role ?? 'text' };
  let page;
  try {
    page = await apiGet(it.title);
  } catch (e) {
    entries.push({ ...base, status: 'error', error: String(e.message ?? e) });
    console.log(`ERROR  ${it.title}: ${e.message ?? e}`);
    continue;
  }
  if (page.missing || page.invalid) {
    entries.push({ ...base, status: 'missing', pageid: null, note: page.invalid ? 'invalid title' : 'page does not exist' });
    console.log(`MISSING ${it.title}`);
    continue;
  }
  const rev = page.revisions?.[0];
  const content = rev?.slots?.main?.content;
  if (typeof content !== 'string') {
    entries.push({ ...base, status: 'error', pageid: page.pageid, error: 'no revision content returned' });
    console.log(`ERROR  ${it.title}: no content`);
    continue;
  }
  if (/^\s*#(REDIRECT|WEITERLEITUNG)\b/i.test(content)) {
    entries.push({ ...base, status: 'redirect', pageid: page.pageid, revid: rev.revid, note: 'page is a redirect; not substituted' });
    console.log(`REDIRECT ${it.title}`);
    continue;
  }
  const buf = Buffer.from(content, 'utf8');
  await writeFile(path.join(OUT, it.file), buf);
  entries.push({
    ...base,
    status: 'saved',
    page_title: page.title,
    pageid: page.pageid,
    revid: rev.revid,
    timestamp: rev.timestamp,
    bytes: buf.length,
    sha256: sha256(buf),
    permalink: permalink(rev.revid),
  });
  console.log(`saved  ${it.file} (${buf.length} bytes) rev ${rev.revid}`);
}

const manifest = {
  generated_at: new Date().toISOString(),
  api: API,
  user_agent: UA,
  license_note: 'Wikisource text; see the permalink for the exact revision.',
  counts: {
    saved: entries.filter((e) => e.status === 'saved').length,
    missing: entries.filter((e) => e.status === 'missing').length,
    redirect: entries.filter((e) => e.status === 'redirect').length,
    error: entries.filter((e) => e.status === 'error').length,
  },
  files: entries,
};
await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('counts', JSON.stringify(manifest.counts));
