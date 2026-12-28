'use strict';
/* Combining two people's edits. Everything compares against `base`, the last version both sides had. */
const Merge = (() => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ends = (a, b) => { let p = 0, q = 0; const m = Math.min(a.length, b.length); while (p < m && a[p] === b[p]) p++; while (q < m - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++; return [p, q]; };
  // For each item in `a`, the matching index in `b`, or -1. `score` returns 0 for "not the same item".
  function align(a, b, score) {
    const map = new Array(a.length).fill(-1); let lo = 0, ea = a.length, eb = b.length;
    while (lo < ea && lo < eb && score(a[lo], b[lo]) === 1) { map[lo] = lo; lo++; }
    while (ea > lo && eb > lo && score(a[ea - 1], b[eb - 1]) === 1) { ea--; eb--; map[ea] = eb; }
    const n = ea - lo, m = eb - lo; if (!n || !m || n * m > 4e6) return map;
    const w = m + 1, best = new Float32Array((n + 1) * w), sc = new Float32Array(n * m);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      const s = sc[i * m + j] = score(a[lo + i], b[lo + j]);
      best[i * w + j] = Math.max(best[(i + 1) * w + j], best[i * w + j + 1], s ? s + best[(i + 1) * w + j + 1] : 0);
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      const s = sc[i * m + j], here = best[i * w + j];
      if (s && Math.abs(here - (s + best[(i + 1) * w + j + 1])) < 1e-4) map[lo + i++] = lo + j++;
      else if (here === best[(i + 1) * w + j]) i++; else j++;
    }
    return map;
  }
  const blockScore = (a, b) => {
    if (a.type === b.type && a.text === b.text) return a.done === b.done ? 1 : .95;
    if (!a.text || !b.text) return .3;
    const [p, q] = ends(a.text, b.text), s = (p + q) / Math.max(a.text.length, b.text.length);
    return s > .35 ? s * .9 : 0;
  };
  const inserts = (list, map) => { // Items in `list` that match nothing, grouped by the base item they come before
    const out = Array.from({ length: map.length + 1 }, () => []); let at = 0;
    for (let i = 0; i <= map.length; i++) { const end = i < map.length ? map[i] : list.length; if (end < 0) continue; let slot = i; while (slot > 0 && map[slot - 1] < 0) slot--; while (at < end) out[slot].push(list[at++]); at = end + 1; }
    return out;
  };
  function text(base, mine, theirs) { // Word by word. When both change the same words, the later save wins.
    const cut = s => s.split(/(\s+)/).filter(Boolean), eq = (a, b) => a === b ? 1 : 0;
    const b = cut(base), m = cut(mine), t = cut(theirs), mm = align(b, m, eq), tm = align(b, t, eq); let out = '', i = 0, x = 0, y = 0;
    while (true) {
      let k = i; while (k < b.length && (mm[k] < 0 || tm[k] < 0)) k++;
      const end = k >= b.length, B = b.slice(i, k).join(''), M = m.slice(x, end ? m.length : mm[k]).join(''), T = t.slice(y, end ? t.length : tm[k]).join('');
      if (M === B) out += T; else if (T === B || T === M) out += M;
      else if (!B) out += T + (/\s$/.test(T) || /^\s/.test(M) ? '' : ' ') + M;
      else out += M.startsWith(B) && T.startsWith(B) ? T + M.slice(B.length) : M;
      if (end) return out;
      out += b[k]; x = mm[k] + 1; y = tm[k] + 1; i = k + 1;
    }
  }
  function blocks(base, mine, theirs, live) {
    let clash = false; const mm = align(base, mine, blockScore), tm = align(base, theirs, blockScore), mi = inserts(mine, mm), ti = inserts(theirs, tm), out = [];
    for (let i = 0; i <= base.length; i++) {
      out.push(...ti[i]); if (!same(mi[i], ti[i])) out.push(...mi[i]);
      if (i === base.length) break;
      const b = base[i], m = mine[mm[i]], t = theirs[tm[i]];
      if (!m || !t) { const left = m || t; if (left && !same(left, b)) out.push(left); continue; } // Deleted by one, unless the other changed it
      const three = f => m[f] === b[f] ? t[f] : m[f];
      let words = three('text'); if (m.text !== b.text && t.text !== b.text && m.text !== t.text) { clash = true; if (live) words = text(b.text, m.text, t.text); }
      out.push(three('type') === 'check' ? { type: 'check', text: words, done: !!three('done') } : { type: 'text', text: words });
    }
    return { blocks: out.length ? out : [{ type: 'text', text: '' }], clash };
  }
  return { same, ends, align, blockScore, text, blocks };
})();
