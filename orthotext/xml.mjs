// Minimal tolerant XML tokenizer (zero dependencies). Treats input as data only.
// Yields events: {t:'open',name,attrs,line,selfClose}, {t:'close',name,line}, {t:'text',text,line}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return ENT[e] ?? m;
  });
}
export function tokenize(src) {
  const ev = [];
  let i = 0, line = 1;
  const n = src.length;
  const countNl = (s) => { let c = 0; for (let k = 0; k < s.length; k++) if (s.charCodeAt(k) === 10) c++; return c; };
  while (i < n) {
    if (src[i] !== '<') {
      let j = src.indexOf('<', i); if (j < 0) j = n;
      const raw = src.slice(i, j);
      ev.push({ t: 'text', text: decodeEntities(raw), line });
      line += countNl(raw); i = j; continue;
    }
    if (src.startsWith('<!--', i)) {
      const j = src.indexOf('-->', i + 4); const e = j < 0 ? n : j + 3;
      line += countNl(src.slice(i, e)); i = e; continue;
    }
    if (src.startsWith('<?', i)) {
      const j = src.indexOf('?>', i + 2); const e = j < 0 ? n : j + 2;
      line += countNl(src.slice(i, e)); i = e; continue;
    }
    if (src.startsWith('<![CDATA[', i)) {
      const j = src.indexOf(']]>', i); const e = j < 0 ? n : j + 3;
      const raw = src.slice(i + 9, j < 0 ? n : j);
      ev.push({ t: 'text', text: raw, line }); line += countNl(src.slice(i, e)); i = e; continue;
    }
    if (src.startsWith('<!', i)) {
      const j = src.indexOf('>', i); const e = j < 0 ? n : j + 1;
      line += countNl(src.slice(i, e)); i = e; continue;
    }
    if (src[i + 1] === '/') {
      const j = src.indexOf('>', i); const e = j < 0 ? n : j + 1;
      ev.push({ t: 'close', name: src.slice(i + 2, j < 0 ? n : j).trim(), line });
      line += countNl(src.slice(i, e)); i = e; continue;
    }
    // open tag; find end respecting quotes
    let j = i + 1, q = null;
    while (j < n) {
      const c = src[j];
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '>') break;
      j++;
    }
    const body = src.slice(i + 1, j);
    const selfClose = body.endsWith('/');
    const inner = selfClose ? body.slice(0, -1) : body;
    const nm = /^[^\s/>]+/.exec(inner);
    const name = nm ? nm[0] : '';
    const attrs = {};
    for (const a of inner.slice(name.length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decodeEntities(a[2] ?? a[3]);
    ev.push({ t: 'open', name, attrs, line, selfClose });
    line += countNl(src.slice(i, j + 1)); i = j + 1;
  }
  return ev;
}
