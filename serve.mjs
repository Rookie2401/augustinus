// Tiny static server. Usage: node serve.mjs [--root dist|app|site] [--corpus <dir>] [--port N] [--host 127.0.0.1] [--base /prefix/]
// --base mounts the root under a URL prefix (like GitHub Pages project sites): paths outside the prefix are 404,
// and the prefix without its trailing slash redirects (301, relative Location) to the prefix with it.
// If the root contains 404.html it is served (status 404) for missing paths inside the prefix, as GitHub Pages does.
// --corpus mounts a corpus directory at /corpus/ (overriding any corpus inside the root). --port 0 picks a free port.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

/** Resolve a URL path inside baseDir; returns null if it would escape. */
export function safeResolve(baseDir, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  const base = path.resolve(baseDir);
  const full = path.resolve(base, '.' + path.posix.normalize('/' + p));
  const rel = path.relative(base, full);
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : full;
}

/** '/a/b', 'a/b/' -> '/a/b/'; '' or '/' -> '/'. Rejects '.'/'..' segments, backslashes, whitespace, '?' and '#'. */
export function normalizeBase(base = '/') {
  const b = String(base ?? '/').trim();
  if (/[\\?#\s]/.test(b) || b.split('/').some((seg) => seg === '..' || seg === '.')) throw new Error(`Invalid --base: ${base}`);
  const segs = b.split('/').filter(Boolean);
  return segs.length ? `/${segs.join('/')}/` : '/';
}

export function createServer({ root, corpus = null, base = '/' }) {
  base = normalizeBase(base);
  return http.createServer((req, res) => {
    const send = (code, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed');
    const rawUrl = req.url || '/';
    const qi = rawUrl.indexOf('?');
    let urlPath = (qi >= 0 ? rawUrl.slice(0, qi) : rawUrl).split('#')[0];
    const search = qi >= 0 ? rawUrl.slice(qi) : '';
    if (base !== '/') {
      if (urlPath === base.slice(0, -1)) {   // '/augustinus' -> relative 'augustinus/' (works behind any proxy prefix)
        const last = base.split('/').filter(Boolean).pop();
        res.writeHead(301, { Location: `${last}/${search}`, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : 'Moved permanently');
      }
      if (!urlPath.startsWith(base)) return send(404, 'Not found');
      urlPath = '/' + urlPath.slice(base.length);
    }
    let file;
    if (corpus && (urlPath === '/corpus' || urlPath.startsWith('/corpus/'))) file = safeResolve(corpus, urlPath.slice('/corpus'.length) || '/');
    else file = safeResolve(root, urlPath);
    if (!file) return send(400, 'Bad request');
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      send(200, fs.readFileSync(file), MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
    } catch {
      try { send(404, fs.readFileSync(path.join(root, '404.html')), MIME['.html']); } catch { send(404, 'Not found'); }
    }
  });
}

function parseArgs(argv) {
  const o = { root: null, corpus: null, port: 8080, host: '127.0.0.1', base: '/' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const v = () => { if (argv[i + 1] === undefined) throw new Error(`Missing value for ${key}`); return argv[++i]; };
    if (key === '--root') o.root = v(); else if (key === '--corpus') o.corpus = v();
    else if (key === '--port') o.port = Number(v()); else if (key === '--host') o.host = v(); else if (key === '--base') o.base = normalizeBase(v());
    else throw new Error(`Unknown argument: ${key}`);
  }
  return o;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const o = parseArgs(process.argv.slice(2));
    const root = path.resolve(ROOT, o.root ?? (fs.existsSync(path.join(ROOT, 'dist')) ? 'dist' : 'app'));
    if (!fs.existsSync(root)) throw new Error(`Root not found: ${root}`);
    const corpus = o.corpus ? path.resolve(o.corpus) : (path.basename(root) === 'app' ? path.join(ROOT, 'corpus') : null);
    if (corpus && !fs.existsSync(corpus)) console.warn(`Warning: corpus directory not found: ${corpus}`);
    const server = createServer({ root, corpus, base: o.base });
    server.listen(o.port, o.host, () => {
      console.log(`Serving ${root}${corpus ? ` (corpus: ${corpus})` : ''}\nhttp://${o.host}:${server.address().port}${o.base}`);
    });
  } catch (e) { console.error(e.message); process.exit(1); }
}
