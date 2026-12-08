import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'corpus');

/** fetch() stand-in serving files from the fixture corpus; records requested URLs. */
export function fixtureFetch(calls = []) {
  return async (url) => {
    calls.push(url);
    const rel = url.replace(/^corpus\//, '');
    const file = path.join(FIXTURE, rel);
    if (!fs.existsSync(file)) return { ok: false, status: 404, json: async () => { throw new Error('no body'); } };
    const text = fs.readFileSync(file, 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  };
}

export function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _m: m };
}
