// Token diff utilities (zero dependencies): Myers O(ND) diff on key arrays with prefix/suffix trimming,
// patience-style anchoring fallback for very different sequences, and Needleman-Wunsch pairing inside change blocks.
import { editDistance } from './lib.mjs';

// Returns ascending array of matched index pairs [i, j] with a[i] === b[j], or null if more than maxD edits are needed.
function myersMid(A, B, maxD) {
  const N = A.length, M = B.length;
  const max = Math.min(N + M, maxD);
  const off = max + 1;
  const V = new Int32Array(2 * max + 3);
  const saves = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    saves.push(V.slice(off - d, off + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && V[off + k - 1] < V[off + k + 1])) x = V[off + k + 1]; else x = V[off + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      V[off + k] = x;
      if (x >= N && y >= M) { found = d; break; }
    }
  }
  if (found < 0) return null;
  const out = [];
  let x = N, y = M;
  for (let d = found; d > 0; d--) {
    const Vd = saves[d];
    const k = x - y;
    const prevk = (k === -d || (k !== d && Vd[k - 1 + d] < Vd[k + 1 + d])) ? k + 1 : k - 1;
    const prevx = Vd[prevk + d];
    const prevy = prevx - prevk;
    const startx = prevk === k + 1 ? prevx : prevx + 1;
    while (x > startx) { x--; y--; out.push([x, y]); }
    x = prevx; y = prevy;
  }
  while (x > 0 && y > 0) { x--; y--; out.push([x, y]); }
  return out.reverse();
}

function lis(pairs) { // pairs sorted by i; longest increasing subsequence on j
  const tails = [], idx = [], prev = new Array(pairs.length).fill(-1);
  pairs.forEach((p, n) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][1] < p[1]) lo = mid + 1; else hi = mid; }
    if (lo > 0) prev[n] = tails[lo - 1];
    tails[lo] = n;
  });
  const res = [];
  let c = tails.length ? tails[tails.length - 1] : -1;
  while (c >= 0) { res.push(pairs[c]); c = prev[c]; }
  return res.reverse();
}

export function diffKeys(a, b, maxD = 2000, depth = 0) {
  const n = a.length, m = b.length;
  let pre = 0;
  while (pre < n && pre < m && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;
  const A = a.slice(pre, n - suf), B = b.slice(pre, m - suf);
  const res = [];
  for (let i = 0; i < pre; i++) res.push([i, i]);
  if (A.length && B.length) {
    let mid = myersMid(A, B, maxD);
    if (!mid) {
      mid = [];
      if (depth < 6) {
        const ca = new Map(), cb = new Map();
        A.forEach((k) => ca.set(k, (ca.get(k) || 0) + 1));
        B.forEach((k) => cb.set(k, (cb.get(k) || 0) + 1));
        const posB = new Map();
        B.forEach((k, j) => { if (cb.get(k) === 1) posB.set(k, j); });
        const cand = [];
        A.forEach((k, i) => { if (ca.get(k) === 1 && posB.has(k)) cand.push([i, posB.get(k)]); });
        const anchors = lis(cand);
        let pi = 0, pj = 0;
        for (const [ai, bj] of [...anchors, [A.length, B.length]]) {
          const sub = diffKeys(A.slice(pi, ai), B.slice(pj, bj), maxD, depth + 1);
          for (const [x, y] of sub) mid.push([x + pi, y + pj]);
          if (ai < A.length) mid.push([ai, bj]);
          pi = ai + 1; pj = bj + 1;
        }
      }
    }
    for (const [x, y] of mid) res.push([x + pre, y + pre]);
  }
  for (let i = suf; i > 0; i--) res.push([n - i, m - i]);
  return res;
}

// Change blocks between matched pairs: [{ai, alen, bi, blen}] (only blocks where at least one side is non-empty).
export function blocksOf(matches, n, m) {
  const out = [];
  let pa = 0, pb = 0;
  for (const [i, j] of [...matches, [n, m]]) {
    if (i > pa || j > pb) out.push({ ai: pa, alen: i - pa, bi: pb, blen: j - pb });
    pa = i + 1; pb = j + 1;
  }
  return out;
}

// Pair tokens inside a change block by similarity (Needleman-Wunsch); returns [[ai, bj], ...] ascending, absolute indexes.
export function pairBlock(blk, ka, kb, accept = 0.6) {
  const { ai, alen, bi, blen } = blk;
  if (!alen || !blen || alen * blen > 40000) return [];
  const GAP = 0.75;
  const cost = [];
  for (let i = 0; i < alen; i++) {
    cost.push([]);
    for (let j = 0; j < blen; j++) {
      const x = ka[ai + i], y = kb[bi + j];
      const L = Math.max(x.length, y.length);
      const ed = L ? editDistance(x, y, Math.ceil(L * accept) + 1) : 0;
      cost[i].push(L ? ed / L : 0);
    }
  }
  const D = Array.from({ length: alen + 1 }, () => new Float64Array(blen + 1));
  for (let i = 1; i <= alen; i++) D[i][0] = i * GAP;
  for (let j = 1; j <= blen; j++) D[0][j] = j * GAP;
  for (let i = 1; i <= alen; i++) for (let j = 1; j <= blen; j++) {
    D[i][j] = Math.min(D[i - 1][j] + GAP, D[i][j - 1] + GAP, D[i - 1][j - 1] + (cost[i - 1][j - 1] <= accept ? cost[i - 1][j - 1] : 2 * GAP + 1));
  }
  const pairs = [];
  let i = alen, j = blen;
  while (i > 0 && j > 0) {
    const c = cost[i - 1][j - 1];
    if (c <= accept && Math.abs(D[i][j] - (D[i - 1][j - 1] + c)) < 1e-9) { pairs.push([ai + i - 1, bi + j - 1]); i--; j--; }
    else if (Math.abs(D[i][j] - (D[i - 1][j] + GAP)) < 1e-9) i--;
    else j--;
  }
  return pairs.reverse();
}
