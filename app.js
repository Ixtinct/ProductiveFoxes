'use strict';
/* Notebook: every note is its own localStorage entry, so notes never leave this device
   unless the person sends them. */
const COLORS = [['prussian','Prussian blue'],['sea','Sea blue'],['pine','Pine green'],['sunset','Sunset coral'],['straw','Straw gold'],['stone','Shore stone']];
const PICS = [['pagoda','Pagoda'],['coast','Village'],['wave','Wave and Fuji'],['lanterns','Lanterns'],['serpent','Serpent'],['tea','Tea']];
const INKS = [['rice','Rice paper'],['moon','Moonlight']];
const SIZES = [['small','Small',62,6],['medium','Medium',76,4],['large','Large',100,2]]; // name, label, desktop square in px, phone columns
const GRAPHS = [['fine','Fine',14,55],['small','Small',20,75],['medium','Medium',28,100],['large','Large',42,100]]; // name, label, square in px, line strength %
const TABS = ['mine', 'ours', 'partner'];
const KEY = 'notebook:note:', SETTINGS = 'notebook:settings', HISTORY = 'notebook:history:', VERSIONS = 15, TRASH_DAYS = 30, TRASH_KEEP = 10, MAX_FILE = 20e6;
const $ = id => document.getElementById(id);
const ICONS = {
  back:'M15 5l-7 7 7 7', plus:'M12 5v14M5 12h14', x:'M6 6l12 12M18 6L6 18', menu:'M5 7h14M5 12h14M5 17h14',
  pin:'M9 4h6l-1 6 4 4H6l4-4zM12 14v6', send:'M4 12l16-8-6 16-3-7z', trash:'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  check:'M4 5h7v7H4zM5.5 8.5l1.7 1.7L10 7M14 8.5h6M4 16h16M4 20h10', picture:'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  users:'M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11zM3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5a3 3 0 0 1 0 5.8M17.5 13.8c2.1.6 3.5 2.5 3.5 5.2',
  copy:'M8 8h11v11H8zM5 15V5h10', file:'M6 3h8l4 4v14H6zM14 3v4h4',
  sync:'M5 10a7 7 0 0 1 12-3l2 2M19 5v4h-4M19 14a7 7 0 0 1-12 3l-2-2M5 19v-4h4',
  history:'M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.8',
  graph:'M4 4h16v16H4zM9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16',
  open:'M4 19V6h6l2 2h8v11zM12 11v5M9.5 13.5h5', save:'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14', restore:'M5 12a7 7 0 1 0 2-5M5 4v4h4'
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name]); s.append(p); return s;
}
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'role') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter(k => k != null)); return e;
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/* ---------- Storage ---------- */
let notes = new Map(), settings = { color: 'prussian', nextPic: 0, ink: 'rice', size: 'medium', graph: 'medium', tab: 'mine' }, open = null, dirty = false, saveTimer = 0;

const span = (v, max) => Number.isInteger(v) && v >= 2 && v <= max ? v : 0; // 0 means the usual size
function clean(raw) { // Accept only known fields; anything from a file passes through here.
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.blocks)) return null;
  const blocks = raw.blocks.slice(0, 5000).filter(b => b && typeof b.text === 'string')
    .map(b => b.type === 'check' ? { type: 'check', text: b.text, done: !!b.done } : { type: 'text', text: b.text });
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    title: typeof raw.title === 'string' ? raw.title : '',
    blocks: blocks.length ? blocks : [{ type: 'text', text: '' }],
    color: COLORS.some(c => c[0] === raw.color) ? raw.color : 'prussian',
    pic: PICS.some(p => p[0] === raw.pic) ? raw.pic : 'pagoda',
    pinned: !!raw.pinned, created: +raw.created || Date.now(), updated: +raw.updated || Date.now(), deleted: +raw.deleted || 0,
    w: span(raw.w, 12), h: span(raw.h, 10), order: Number.isFinite(raw.order) ? raw.order : null,
    space: raw.space === 'ours' ? 'ours' : '', from: typeof raw.from === 'string' ? raw.from : '', seen: !!raw.seen, by: typeof raw.by === 'string' ? raw.by : ''
  };
}
function load() {
  notes = new Map();
  try {
    Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS) || '{}'));
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith(KEY)) continue;
      try { const n = clean(JSON.parse(localStorage.getItem(k))); if (n) notes.set(n.id, n); } catch { /* leave a damaged entry untouched */ }
    }
  } catch { toast('This browser is blocking storage, so notes can’t be saved here.'); }
  if (!COLORS.some(c => c[0] === settings.color)) settings.color = 'prussian';
  if (!INKS.some(c => c[0] === settings.ink)) settings.ink = 'rice';
  if (!SIZES.some(c => c[0] === settings.size)) settings.size = 'medium';
  if (!GRAPHS.some(c => c[0] === settings.graph)) settings.graph = 'medium';
  if (!TABS.includes(settings.tab)) settings.tab = 'mine';
  // Notes from before notes could be moved start in the order they were shown: newest first.
  const unplaced = [...notes.values()].filter(n => n.order === null).sort((a, b) => a.updated - b.updated);
  for (const n of unplaced) { n.order = topOrder(); put(n); }
}
function put(n) { const ok = store(n); Sync.changed(n.id); return ok; }
function store(n) { // Save on this device only
  try { remember(n); } catch { /* history is a bonus; it must never get in the way of saving */ }
  notes.set(n.id, n);
  const text = JSON.stringify(n);
  try { localStorage.setItem(KEY + n.id, text); return true; } catch { for (const k of Object.keys(localStorage)) if (k.startsWith(HISTORY)) localStorage.removeItem(k); } // Make room and try again
  try { localStorage.setItem(KEY + n.id, text); return true; }
  catch { toast('Couldn’t save. Storage is full or blocked. Send a copy of this note before closing.'); return false; }
}
function drop(id) { Sync.dropped(id); try { localStorage.removeItem(HISTORY + id); } catch {} notes.delete(id); try { localStorage.removeItem(KEY + id); } catch {} }
function saveSettings() { try { localStorage.setItem(SETTINGS, JSON.stringify(settings)); } catch {} }
const topOrder = () => Math.min(1, ...[...notes.values()].filter(n => n.order !== null).map(n => n.order)) - 1;
const tabOf = n => n.space === 'ours' ? 'ours' : n.from ? 'partner' : 'mine';
// Notes the recycling bin may erase: older than 30 days, and not among the last 10 deleted.
// Mine and Ours are counted separately, so both people's devices agree about shared notes.
const expired = () => ['', 'ours'].flatMap(space => [...notes.values()].filter(n => n.deleted && n.space === space).sort((a, b) => b.deleted - a.deleted).slice(TRASH_KEEP)).filter(n => Date.now() - n.deleted > TRASH_DAYS * 864e5);

/* ---------- History: what a note said before something was removed. Kept on this device. ---------- */
const settled = new Map(); // Note id -> its text before the current burst of editing
const linesOf = v => [v.title, ...v.blocks.flatMap(b => b.text.split('\n'))].map(x => x.trim()).filter(Boolean);
const missing = (was, now) => { const all = linesOf(now); return linesOf(was).filter(x => !all.some(y => y.includes(x))); };
function versions(id) { try { const v = JSON.parse(localStorage.getItem(HISTORY + id)); return Array.isArray(v) ? v : []; } catch { return []; } } // Newest first
function keepVersion(id, v) {
  const list = versions(id); if (list[0] && !missing(v, list[0]).length) return; // Already covered
  list.unshift({ at: Date.now(), title: v.title, blocks: v.blocks });
  let text = JSON.stringify(list.slice(0, VERSIONS)); while (text.length > 2e5 && list.length > 1) { list.pop(); text = JSON.stringify(list.slice(0, VERSIONS)); }
  if (text.length < 4e5) localStorage.setItem(HISTORY + id, text);
}
function remember(n) {
  const old = JSON.parse(localStorage.getItem(KEY + n.id)); if (!old || old.title === n.title && Merge.same(old.blocks, n.blocks)) return;
  let s = settled.get(n.id); const now = Date.now();
  if (!s || now - s.at > 20000) settled.set(n.id, s = { was: { title: old.title, blocks: old.blocks } }); s.at = now;
  // Fixing a typo isn't worth a version. Losing a line, or a good part of one, is.
  const kept = linesOf(n), real = was => { const fewer = kept.length < linesOf(was).length;
    return x => fewer ? x.length > 1 : x.length - Math.max(0, ...kept.map(y => { const [p, q] = Merge.ends(x, y); return p + q; })) >= 4; };
  if (missing(s.was, n).some(real(s.was))) keepVersion(n.id, s.was);
  if (missing(old, n).some(real(old))) keepVersion(n.id, old); // Added and removed within the same burst
}
const isEmpty = n => !n.title.trim() && n.blocks.every(b => !b.text.trim());
const fingerprint = n => JSON.stringify([n.title, n.blocks]);

/* ---------- List ---------- */
function swatches(current, pick, label) {
  return COLORS.map(([id, name]) => h('button', { type: 'button', className: 'sw ' + id, title: name, 'aria-label': label + ': ' + name, 'aria-pressed': String(id === current), onclick: () => pick(id) }));
}
function setAppColor(id) {
  settings.color = id; saveSettings(); applyAppColor();
}
function applyGraph() {
  const g = GRAPHS.find(x => x[0] === settings.graph); document.body.style.setProperty('--graph', g[2] + 'px'); document.body.style.setProperty('--line', g[3] + '%');
}
function nextGraph() { // The quick button in an open note steps through the sizes
  const i = GRAPHS.findIndex(x => x[0] === settings.graph), g = GRAPHS[(i + 1) % GRAPHS.length];
  settings.graph = g[0]; saveSettings(); applyGraph(); toast('Graph paper: ' + g[1]);
}
function applyAppColor() {
  document.body.className = settings.color + ' ink-' + settings.ink;
  applyGraph();
  $('appcolors').replaceChildren(...swatches(settings.color, setAppColor, 'App color'));
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).getPropertyValue('--h').trim();
}

/* ---------- Links: notes keep the full address, screens show a short one ---------- */
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
function linkInfo(raw) {
  let u; try { u = new URL(/^www\./i.test(raw) ? 'https://' + raw : raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
  let host = u.hostname.replace(/^www\./, ''); if (host.length > 30) host = host.slice(0, 29) + '…';
  const tail = u.pathname.replace(/\/$/, '') + u.search + u.hash, parts = u.pathname.split('/').filter(Boolean);
  let shown = host + tail;
  if (shown.length > 28) shown = parts.length > 1 && parts[0].length < 16 ? `${host}/${parts[0]}/…` : `${host}/${(parts[0] || '').slice(0, 6)}…`;
  return { href: u.href, shown };
}
// Split text into plain and link pieces. A link touching `typingAt` stays full length while it is being typed.
function pieces(text, typingAt = -1) {
  const out = []; let at = 0;
  const add = (raw, link) => { if (raw) out.push(link ? { raw, shown: link.shown, href: link.href } : { raw, shown: raw }); };
  for (const m of text.matchAll(LINK)) {
    let raw = m[0].replace(/[.,;:!?'’”]+$/, '');
    while (raw.endsWith(')') && raw.split('(').length < raw.split(')').length) raw = raw.slice(0, -1);
    const link = linkInfo(raw); if (!link) continue;
    if (typingAt > m.index && typingAt <= m.index + raw.length) link.shown = raw;
    add(text.slice(at, m.index)); add(raw, link); at = m.index + raw.length;
  }
  add(text.slice(at)); return out;
}
const shownText = ps => ps.map(p => p.shown).join('');
function toShown(ps, raw) { let r = 0, s = 0; for (const p of ps) { if (raw <= r + p.raw.length) return p.raw === p.shown ? s + raw - r : raw === r ? s : s + p.shown.length; r += p.raw.length; s += p.shown.length; } return s; }
function toRaw(ps, shown, side) { // Positions inside a short link move to its start or end, so a link is edited as one piece.
  let r = 0, s = 0;
  for (const p of ps) {
    if (shown <= s + p.shown.length) return p.raw === p.shown ? r + shown - s : shown === s ? r : shown === s + p.shown.length ? r + p.raw.length : side === 'start' ? r : r + p.raw.length;
    r += p.raw.length; s += p.shown.length;
  }
  return r;
}
function anchor(p) { return h('a', { href: p.href, target: '_blank', rel: 'noopener noreferrer', title: p.href, draggable: false }, p.shown); }
const linked = ps => ps.map(p => p.href ? anchor(p) : p.shown);

/* ---------- Cards ---------- */
function card(n) {
  const lines = h('div', { className: 'lines' });
  if (n.title.trim()) lines.append(h('div', { className: 'title' }, n.title));
  let used = 0;
  for (const b of n.blocks) {
    if (used > 2500) break;
    if (!b.text.trim()) continue;
    const text = b.text.slice(0, 2500); used += text.length + 20;
    lines.append(b.type === 'check' ? h('div', { className: 'c' + (b.done ? ' done' : '') }, h('span', { className: 'box' + (b.done ? ' on' : '') }), ...linked(pieces(text))) : h('div', { className: 'txt' }, ...linked(pieces(text))));
  }
  const name = label(n), art = h('i', { className: 'w' });
  const c = h('div', { className: 'n card ' + n.color, 'data-id': n.id },
    h('i', { className: 'g' }), h('i', { className: 't' }), art,
    h('button', { type: 'button', className: 'cover', 'aria-label': 'Open note: ' + name + (n.pinned ? ', pinned' : ''), title: '', onclick: () => openNote(n.id), onkeydown: e => {
      const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!e.altKey || !d) return;
      e.preventDefault(); const to = d < 0 ? c.previousElementSibling : c.nextElementSibling;
      if (to) { d < 0 ? to.before(c) : to.after(c); place(c); e.target.focus(); } } }),
    lines, footer(n), n.pinned ? h('span', { className: 'pinmark' }, icon('pin')) : null,
    h('button', { type: 'button', className: 'grip', title: 'Pull to resize', 'aria-label': 'Resize note: ' + name + '. Use the arrow keys.', onkeydown: e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
      e.preventDefault(); const [w, k] = dims(n); resize(c, n, w + d[0], k + d[1]); put(n); } }));
  c.querySelector('.grip').addEventListener('pointerdown', e => startResize(e, c, n));
  c.addEventListener('pointerdown', e => startMove(e, c));
  applySize(c, n); watcher.observe(c); return c;
}
function footer(n) { // Who touched it, for notes that involve someone else
  const tab = tabOf(n); if (tab === 'mine') return null;
  const live = tab === 'ours' && Sync.editorOf(n.id);
  const text = tab === 'partner' ? (n.seen ? 'From ' : 'New from ') + Sync.nameOf(n.from) : live ? live + ' is editing now' : n.by ? 'Edited by ' + Sync.nameOf(n.by) : 'Shared';
  return h('div', { className: 'who' + (live || tab === 'partner' && !n.seen ? ' hot' : '') }, text);
}
const phone = matchMedia('(max-width:699px)');
let columns = 4, square = 76, gap = 22;
function measure() { // Work out the grid for this window and the chosen note size.
  const s = SIZES.find(x => x[0] === settings.size), main = $('notes'), cs = getComputedStyle(main);
  const room = main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  gap = phone.matches ? 18 : 22;
  if (phone.matches) { columns = s[3]; square = (room - gap * (columns - 1)) / columns; }
  else { square = s[2]; columns = Math.max(2, Math.floor((room + gap) / (square + gap))); }
  main.style.setProperty('--cols', columns); main.style.setProperty('--c', square + 'px'); main.style.setProperty('--gap', gap + 'px');
}
function dims(n) { return [Math.min(n.w || (n.pic === 'coast' ? 4 : 2), columns), n.h || 3]; }
function applySize(c, n) { const [w, k] = dims(n); c.style.gridColumn = 'span ' + w; c.style.gridRow = 'span ' + k; }
function resize(c, n, w, k) { n.w = Math.max(2, Math.min(columns, 12, w)); n.h = Math.max(2, Math.min(10, k)); applySize(c, n); }
function paintArt(c) { // Show the whole picture, whatever shape the note is.
  const n = notes.get(c.dataset.id), W = c.clientWidth, H = c.clientHeight, el = c.querySelector('.w'); if (!n || !W || !el) return;
  let pic = n.pic, ratio = 600 / 760;
  if (pic === 'coast') { if (W / H > 1.15) ratio = 1600 / 893; else pic = 'coast-tall'; }
  let w = W, k = W / ratio; if (k > H && W / H > ratio * 1.25) { k = H; w = H * ratio; }
  const fade = w < W - 2 ? 'linear-gradient(90deg,transparent,#000 22%)' : k < H - 2 ? 'linear-gradient(transparent,#000 16%)' : 'none';
  el.className = 'w i-' + pic;
  Object.assign(el.style, { width: w + 'px', height: Math.min(k, H) + 'px', backgroundSize: `${w}px ${k}px`, webkitMask: fade, mask: fade });
}
const watcher = new ResizeObserver(es => es.forEach(e => paintArt(e.target)));

function startResize(e, c, n) {
  if (e.button) return; e.preventDefault(); e.stopPropagation();
  const grip = e.currentTarget, [w, k] = dims(n), x = e.clientX, y = e.clientY + scrollY; grip.setPointerCapture(e.pointerId); c.classList.add('sizing');
  const move = v => resize(c, n, w + Math.round((v.clientX - x) / (square + gap)), k + Math.round((v.clientY + scrollY - y) / (square * .78 + gap)));
  const end = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end); c.classList.remove('sizing'); put(n); };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
}
let moving = null;
function startMove(e, c) { // Mouse: drag straight away. Touch: press and hold first, so scrolling still works.
  if (e.button || moving) return;
  const touch = e.pointerType !== 'mouse', m = { c, on: false, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, last: 0, id: e.pointerId };
  const begin = () => { m.on = true; c.classList.add('moving'); document.body.classList.add('dragging'); getSelection().removeAllRanges(); if (touch && navigator.vibrate) navigator.vibrate(15); tick(); };
  const tick = () => { if (!m.on) return; const edge = 70, top = 60; // Scroll when held near the top or bottom
    if (m.y < top + edge) scrollBy(0, -Math.ceil((top + edge - m.y) / 7)); else if (m.y > innerHeight - edge) scrollBy(0, Math.ceil((m.y - innerHeight + edge) / 7));
    shift(m); m.raf = requestAnimationFrame(tick); };
  const move = v => { if (v.pointerId !== m.id) return; m.x = v.clientX; m.y = v.clientY; if (m.on) return;
    if (Math.hypot(m.x - m.sx, m.y - m.sy) > 7) touch ? stop() : begin(); };
  const block = v => { if (m.on) v.preventDefault(); };
  const stop = () => {
    clearTimeout(m.hold); cancelAnimationFrame(m.raf); removeEventListener('pointermove', move); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); removeEventListener('touchmove', block); moving = null;
    if (!m.on) return; m.on = false; c.classList.remove('moving'); document.body.classList.remove('dragging'); place(c);
    const swallow = v => { v.preventDefault(); v.stopPropagation(); }; addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => removeEventListener('click', swallow, true), 60); // A drag is not a tap
  };
  moving = m; if (touch) m.hold = setTimeout(begin, 380);
  addEventListener('pointermove', move); addEventListener('pointerup', stop); addEventListener('pointercancel', stop); addEventListener('touchmove', block, { passive: false });
}
function shift(m) {
  if (performance.now() - m.last < 150) return;
  const over = document.elementsFromPoint(m.x, m.y).map(q => q.closest('.card')).filter(Boolean);
  if (!over.length || over.includes(m.c) || over[0].parentNode !== m.c.parentNode) return; // Pinned notes stay among pinned notes
  m.last = performance.now(); const all = [...m.c.parentNode.children];
  all.indexOf(m.c) < all.indexOf(over[0]) ? over[0].after(m.c) : over[0].before(m.c);
}
function place(c) { // Save the new position between its neighbors.
  const n = notes.get(c.dataset.id), at = el => el ? notes.get(el.dataset.id).order : null; if (!n) return;
  const a = at(c.previousElementSibling), b = at(c.nextElementSibling);
  n.order = a === null ? (b === null ? n.order : b - 1) : b === null ? a + 1 : (a + b) / 2;
  if (a !== null && b !== null && !(a < n.order && n.order < b)) { // No room left between them: renumber
    const seq = [...c.parentNode.children].map(x => notes.get(x.dataset.id)), rest = [...notes.values()].filter(x => !seq.includes(x)).sort((p, q) => p.order - q.order);
    [...seq, ...rest].forEach((x, i) => { x.order = i; put(x); });
  } else put(n);
}
function label(n) {
  const t = n.title.trim() || (n.blocks.find(b => b.text.trim()) || { text: '' }).text.trim().split('\n')[0];
  return t ? (t.length > 60 ? t.slice(0, 60) + '…' : t) : 'Untitled note';
}
function renderTabs() {
  const fresh = [...notes.values()].filter(n => !n.deleted && tabOf(n) === 'partner' && !n.seen).length;
  const names = { mine: 'Mine', ours: 'Ours', partner: 'From ' + Sync.partnerName() };
  $('tabs').hidden = !Sync.available;
  $('tabs').replaceChildren(...TABS.map(t => h('button', { type: 'button', className: 'tab', 'aria-pressed': String(settings.tab === t), onclick: () => showTab(t) }, h('span', {}, names[t]),
    t === 'partner' && fresh ? h('b', { className: 'badge', 'aria-label': fresh + ' new' }, String(fresh)) : null)));
}
function showTab(t) { settings.tab = t; saveSettings(); if (open) return; $('search').value = ''; render(); scrollTo(0, 0); }
function render() {
  const typed = $('search').value.trim(), q = typed.toLowerCase(), main = $('notes');
  if (!Sync.available) settings.tab = 'mine';
  watcher.disconnect(); measure(); renderTabs();
  const live = [...notes.values()].filter(n => !n.deleted);
  const hit = live.filter(n => !q || (n.title + '\n' + n.blocks.map(b => b.text).join('\n')).toLowerCase().includes(q)).sort((a, b) => a.order - b.order);
  const out = [], grid = list => h('div', { className: 'grid' }, ...list.map(card));
  if (q) { // Search looks through every tab
    for (const [t, name] of [['mine', 'Mine'], ['ours', 'Ours'], ['partner', 'From ' + Sync.partnerName()]]) { const l = hit.filter(n => tabOf(n) === t); if (l.length) { if (Sync.available) out.push(h('h2', {}, name)); out.push(grid(l)); } }
    if (!out.length) out.push(h('div', { className: 'empty' }, h('p', {}, `No notes match “${typed}”.`)));
  } else {
    const tab = settings.tab, here = hit.filter(n => tabOf(n) === tab), pinned = here.filter(n => n.pinned), rest = here.filter(n => !n.pinned), trouble = tab !== 'mine' && Sync.sharingProblem();
    if (trouble) out.push(h('div', { className: 'notice' }, h('span', {}, trouble), Sync.on ? null : h('button', { type: 'button', className: 'icon accent', onclick: Sync.panel }, 'Sign in')));
    if (!here.length && !trouble) {
      const text = tab === 'ours' ? 'Nothing here yet. Tap New to start a note you both can edit, or open one of yours and choose Share.' : tab === 'partner' ? `Notes ${Sync.partnerName()} sends you show up here.`
        : 'Your notebook is empty. Start a note, or open a file you sent from another device.';
      out.push(h('div', { className: 'empty' }, h('p', {}, text), tab === 'mine' ? h('button', { type: 'button', className: 'icon accent', onclick: () => $('file').click() }, icon('open'), 'Open a file') : null));
    }
    if (pinned.length) out.push(h('h2', {}, 'Pinned'), grid(pinned));
    if (rest.length) { if (pinned.length) out.push(h('h2', {}, 'Other notes')); out.push(grid(rest)); }
  }
  main.replaceChildren(...out);
}

/* ---------- Editor ---------- */
function newNote() {
  const ours = settings.tab === 'ours' && Sync.on; if (settings.tab !== 'mine' && !ours) settings.tab = 'mine';
  const n = clean({ blocks: [], space: ours ? 'ours' : '', order: topOrder(), color: settings.color, pic: PICS[settings.nextPic % PICS.length][0] });
  settings.nextPic = (settings.nextPic + 1) % PICS.length; saveSettings();
  notes.set(n.id, n); openNote(n.id, true);
}
function openNote(id, fresh) {
  const n = notes.get(id); if (!n || n.deleted) return;
  open = n; dirty = false;
  if (n.from && !n.seen) { n.seen = true; put(n); }
  Sync.editing(n.space === 'ours' ? id : '');
  history.pushState({ note: id }, '');
  $('list').hidden = true; $('editor').hidden = false;
  renderEditor();
  if (fresh) $('editor').querySelector('.title').focus();
}
let dirtySince = 0;
function changed() { // Save shortly after a pause. Shared notes also save while you keep typing, so the other person can follow along.
  if (!dirty) dirtySince = Date.now(); dirty = true; clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, open && open.space === 'ours' ? Math.max(0, Math.min(300, dirtySince + 800 - Date.now())) : 300);
}
function flush() {
  clearTimeout(saveTimer);
  if (!open || !dirty) return;
  dirty = false; open.updated = Date.now(); put(open);
}
function finishClose() { // Runs after Back, whether from the button or the phone's gesture.
  if (!open) return;
  flush();
  const id = open.id;
  if (isEmpty(open)) drop(id);
  Sync.editing(''); ui = null;
  open = null; $('editor').hidden = true; $('editor').replaceChildren(); $('list').hidden = false; render();
  const c = document.querySelector(`[data-id="${CSS.escape(id)}"]`); if (c) c.querySelector('.cover').focus({ preventScroll: true });
}
function fit(t) { if (!CSS.supports('field-sizing', 'content')) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; } }
function area(value, props) {
  return h('textarea', { value, rows: 1, spellcheck: true, ...props });
}
let ui = null; // Parts of the open note that can change while it is open
function renderEditor() {
  const n = open, ed = $('editor');
  const pin = h('button', { type: 'button', className: 'icon' + (n.pinned ? ' on' : ''), 'aria-pressed': String(n.pinned), onclick: () => { n.pinned = !n.pinned; put(n); pin.classList.toggle('on', n.pinned); pin.setAttribute('aria-pressed', n.pinned); } }, icon('pin'), h('span', { className: 'wide-only' }, 'Pin'));
  pin.setAttribute('aria-label', 'Pin'); pin.title = 'Pin';
  const page = h('div', { className: 'n page' });
  const scroll = h('div', { className: 'scroll', onclick: e => { if (e.target === scroll) focusBlock(n.blocks.length - 1, true); } });
  const foot = h('div', { className: 'bar foot' });
  const clip = h('div', { className: 'clip' }), who = h('span', { className: 'whobar', role: 'status' }); page.append(clip, scroll);
  const paint = () => {
    page.className = `n page ${n.color}${n.pic === 'coast' ? ' i-coast-page' : ''}`;
    clip.replaceChildren(h('i', { className: 't' }), h('i', { className: 'w i-' + n.pic }));
    pin.classList.toggle('on', n.pinned); pin.setAttribute('aria-pressed', n.pinned);
    const f = footer(n); who.textContent = f ? f.textContent : ''; who.className = 'whobar' + (f && f.classList.contains('hot') ? ' hot' : '');
    foot.replaceChildren(
      h('button', { type: 'button', className: 'icon', title: 'Checklist', 'aria-label': 'Checklist', onpointerdown: e => e.preventDefault(), onclick: toggleCheck }, icon('check')),
      ...swatches(n.color, c => { n.color = c; put(n); paint(); }, 'Note color'),
      h('button', { type: 'button', className: 'icon', title: 'Picture', 'aria-label': 'Change picture', onclick: () => pictureSheet(p => { n.pic = p; put(n); paint(); }) }, icon('picture')),
      h('button', { type: 'button', className: 'icon', title: 'Graph paper size', 'aria-label': 'Change graph paper size', onpointerdown: e => e.preventDefault(), onclick: nextGraph }, icon('graph')));
  };
  const title = area(n.title, { className: 'title', placeholder: 'Title', 'aria-label': 'Title',
    oninput: () => { if (title.value.includes('\n')) title.value = title.value.replace(/\n+/g, ' '); n.title = title.value; fit(title); changed(); },
    onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); focusBlock(0); } } });
  scroll.append(title, h('div', { id: 'blocks' }));
  ed.replaceChildren(
    h('div', { className: 'bar' },
      h('button', { type: 'button', className: 'icon', onclick: () => history.back() }, icon('back'), 'Notes'), h('span', { className: 'sp' }), who, h('span', { className: 'sp' }), pin,
      h('button', { type: 'button', className: 'icon accent', onclick: () => { flush(); isEmpty(n) ? toast('Write something first, then share it.') : shareSheet(n); } }, icon('send'), 'Share'),
      h('button', { type: 'button', className: 'icon', title: 'History', 'aria-label': 'History: bring back deleted items', onclick: () => { flush(); historySheet(n); } }, icon('history')),
      h('button', { type: 'button', className: 'icon', title: 'Delete', 'aria-label': 'Delete note', onclick: deleteOpen }, icon('trash'))),
    h('div', { className: 'desk' }, page), foot);
  ui = { n, paint, title }; paint(); renderBlocks(); fit(title);
}
const rows = new WeakMap(); // Block -> its line on screen
let current = null;
/* Bring in someone else's changes without disturbing the line being typed on. */
function patchOpen(n, data) {
  const { title, blocks: next, ...rest } = structuredClone(data); Object.assign(n, rest);
  if (title !== n.title) {
    const t = ui.title, focused = document.activeElement === t, at = moveCaret(n.title, title, t.selectionEnd);
    n.title = t.value = title; if (focused) t.setSelectionRange(at, at); fit(t);
  }
  if (!Merge.same(n.blocks, next)) {
    const old = n.blocks, map = Merge.align(old, next, Merge.blockScore), box = $('blocks'), keep = new Map();
    old.forEach((b, i) => { const m = map[i] < 0 ? null : next[map[i]]; if (m && m.type === b.type) keep.set(map[i], b); else if (rows.get(b)) rows.get(b).el.remove(); });
    n.blocks = next.map((m, i) => { const b = keep.get(i) || m; if (b !== m) { b.done = m.done; if (b.text !== m.text) rows.get(b).setText(m.text); rows.get(b).mark(); } return b; });
    let spot = box.firstChild;
    for (const b of n.blocks) { const row = rows.get(b) && rows.get(b).el.isConnected ? rows.get(b) : makeRow(b); if (row.el === spot) spot = spot.nextSibling; else box.insertBefore(row.el, spot); }
    box.querySelectorAll('textarea').forEach(fit);
  }
  ui.paint();
}
function moveCaret(before, after, at) { const [p, q] = Merge.ends(before, after); return at <= p ? at : at >= before.length - q ? at + after.length - before.length : Math.min(p, after.length); }
/* A line in the editor. The box shows short links; b.text always holds the full addresses. */
function lineEditor(b, props, onText) {
  const view = h('div', { className: 'view', 'aria-hidden': 'true' });
  const t = area('', { ...props });
  let base = [], before = '';
  const sync = (typingAt, caret) => {
    const ps = pieces(b.text, typingAt), s = shownText(ps);
    if (t.value !== s) { t.value = s; if (caret != null) { const c = toShown(ps, caret); t.setSelectionRange(c, c); } }
    base = ps; before = s; view.hidden = false;
    view.replaceChildren(...linked(ps).map(x => { if (x.tagName) x.tabIndex = -1; return x; })); fit(t);
  };
  t.rawAt = side => toRaw(base, side === 'end' ? t.selectionEnd : t.selectionStart, 'end');
  t.setText = text => { const focused = document.activeElement === t, at = focused ? moveCaret(b.text, text, t.rawAt('end')) : null; b.text = text; sync(-1, at); };
  t.setRaw = raw => { const c = toShown(base, raw); t.setSelectionRange(c, c); };
  t.addEventListener('input', e => {
    // Compare with the last known text to find the one stretch that changed.
    const now = t.value; let p = 0, q = 0; const max = Math.min(now.length, before.length), caret = t.selectionEnd;
    while (p < max && p < caret && now[p] === before[p]) p++;
    while (q < max - p && now[now.length - 1 - q] === before[before.length - 1 - q]) q++;
    let ins = now.slice(p, now.length - q); const gone = before.length - q - p;
    const from = toRaw(base, p, gone ? 'start' : 'end'), to = toRaw(base, before.length - q, 'end'), old = b.text, cutOut = old.slice(from, to);
    const pasted = /(?:https?:\/\/|www\.)\S+\.\S+$/i.test(ins) && ins.length > 9 && (e.inputType === 'insertFromPaste' || !e.isComposing);
    if (pasted && !/^\s/.test(old.slice(to))) ins += ' ';
    b.text = old.slice(0, from) + ins + old.slice(to); changed();
    if (onText && onText()) return;
    // Keep an address full length only while it is being typed or corrected, not when backspacing up to a short one.
    let r0 = 0; const midLink = base.some(x => { const hit = x.href && x.raw === x.shown && from > r0 && from <= r0 + x.raw.length; r0 += x.raw.length; return hit; });
    const at = from + ins.length, typingAt = ins || midLink ? at : -1, next = pieces(b.text, typingAt);
    if (e.isComposing && shownText(next) !== now) { view.hidden = true; return fit(t); } // Let the phone keyboard finish its word first
    sync(typingAt, at);
    if (!ins && !midLink && pieces(cutOut).some(x => x.href && x.shown !== x.raw) && gone < 3) toast('Link removed', 'Undo', () => { if (open && open.blocks.includes(b)) { b.text = old; changed(); renderBlocks(); } });
  });
  t.addEventListener('compositionend', () => setTimeout(() => { if (t.isConnected && view.hidden) { const at = b.text.length - (t.value.length - t.selectionEnd); sync(at, at); } }));
  t.addEventListener('blur', () => { if (t.isConnected) sync(); });
  const raw = kind => e => { if (t.selectionStart === t.selectionEnd) return; // Copying gives the full address
    const a = toRaw(base, t.selectionStart, 'start'), z = toRaw(base, t.selectionEnd, 'end'); e.preventDefault(); e.clipboardData.setData('text/plain', b.text.slice(a, z));
    if (kind === 'cut') { b.text = b.text.slice(0, a) + b.text.slice(z); changed(); sync(-1, a); } };
  t.addEventListener('copy', raw('copy')); t.addEventListener('cut', raw('cut'));
  sync();
  return { t, el: h('div', { className: 'line' }, t, view) };
}
function makeRow(b) {
  const n = open, check = b.type === 'check', at = () => n.blocks.indexOf(b);
  const { t, el } = lineEditor(b, { placeholder: check ? 'List item' : n.blocks.length === 1 ? 'Write a note' : '', 'aria-label': check ? 'List item' : 'Note text',
    onfocus: () => { current = b; }, onkeydown: e => blockKey(e, at(), t) },
    () => check && b.text.includes('\n') ? (splitCheck(at()), true) : false); // Enter on phone keyboards, or pasted lines
  const row = { el, setText: t.setText, mark() {} };
  if (check) {
    const tick = h('button', { type: 'button', role: 'checkbox', 'aria-label': 'Done: ' + (b.text || 'list item'), onclick: () => { b.done = !b.done; row.mark(); changed(); } }, h('span', { className: 'box' }));
    row.mark = () => { tick.setAttribute('aria-checked', b.done); tick.firstChild.classList.toggle('on', b.done); t.classList.toggle('done', b.done); };
    row.el = h('div', { className: 'check' }, tick, el,
      h('button', { type: 'button', className: 'rm', 'aria-label': 'Remove item', onclick: () => { n.blocks.splice(at(), 1); if (!n.blocks.length) n.blocks.push({ type: 'text', text: '' }); changed(); renderBlocks(); } }, icon('x')));
    row.mark();
  }
  rows.set(b, row); return row;
}
function renderBlocks(focus, caret) {
  const box = $('blocks');
  box.replaceChildren(...open.blocks.map(b => makeRow(b).el));
  box.querySelectorAll('textarea').forEach(fit);
  if (focus != null) focusBlock(focus, false, caret);
}
function focusBlock(i, end, caret) {
  const t = $('blocks').querySelectorAll('textarea')[i]; if (!t) return;
  t.focus(); if (end) t.setSelectionRange(t.value.length, t.value.length); else t.setRaw(caret ?? 0);
}
function splitCheck(i) {
  const n = open, parts = n.blocks[i].text.split('\n'), done = n.blocks[i].done;
  if (parts.length > 1 && parts.every(p => !p.trim())) { n.blocks[i] = { type: 'text', text: '' }; changed(); return renderBlocks(i, 0); } // Enter on an empty item ends the list
  n.blocks.splice(i, 1, ...parts.map((text, k) => ({ type: 'check', text, done: k ? false : done })));
  changed(); renderBlocks(i + parts.length - 1, 0);
}
function blockKey(e, i, t) {
  const n = open, b = n.blocks[i], atStart = t.selectionStart === 0 && t.selectionEnd === 0;
  if (e.key === 'Backspace' && atStart && !e.isComposing) {
    if (b.type === 'check') { e.preventDefault(); n.blocks[i] = { type: 'text', text: b.text }; mergeText(i); changed(); }
    else if (i > 0) { e.preventDefault(); const prev = n.blocks[i - 1], at = prev.text.length; prev.text += b.text; n.blocks.splice(i, 1); changed(); renderBlocks(i - 1, at); }
  } else if (e.key === 'ArrowUp' && atStart && i > 0) { e.preventDefault(); focusBlock(i - 1, true); }
  else if (e.key === 'ArrowDown' && t.selectionStart === t.value.length && i < n.blocks.length - 1) { e.preventDefault(); focusBlock(i + 1); }
}
function mergeText(i) { // Join text block i with text neighbors, keeping the caret where it was.
  const bs = open.blocks; let caret = 0;
  if (bs[i + 1] && bs[i + 1].type === 'text') { bs[i].text += '\n' + bs[i + 1].text; bs.splice(i + 1, 1); }
  if (i > 0 && bs[i - 1].type === 'text') { caret = bs[i - 1].text.length + 1; bs[i - 1].text += '\n' + bs[i].text; bs.splice(i, 1); i--; }
  renderBlocks(i, caret);
}
function toggleCheck() {
  const n = open, i = n.blocks.includes(current) ? n.blocks.indexOf(current) : n.blocks.length - 1, b = n.blocks[i], t = $('blocks').querySelectorAll('textarea')[i];
  if (b.type === 'check') { n.blocks[i] = { type: 'text', text: b.text }; changed(); return mergeText(i); }
  const active = document.activeElement === t, s = active ? t.rawAt('start') : b.text.length, f = active ? t.rawAt('end') : s;
  const from = b.text.lastIndexOf('\n', s - 1) + 1; let to = b.text.indexOf('\n', f); if (to < 0) to = b.text.length;
  const out = [];
  if (from > 0) out.push({ type: 'text', text: b.text.slice(0, from - 1) });
  const items = b.text.slice(from, to).split('\n'); items.forEach(text => out.push({ type: 'check', text, done: false }));
  const last = i + out.length - 1;
  if (to < b.text.length) out.push({ type: 'text', text: b.text.slice(to + 1) });
  n.blocks.splice(i, 1, ...out); changed(); renderBlocks(last, items.length === 1 ? s - from : items.at(-1).length);
}
function deleteOpen() {
  const n = open; flush();
  if (!isEmpty(n)) {
    n.deleted = Date.now(); n.pinned = false; put(n);
    toast(n.space === 'ours' ? 'Deleted for both of you' : 'Note deleted', 'Undo', () => { n.deleted = 0; put(n); render(); });
  }
  history.back();
}

/* ---------- Sheets ---------- */
const sheet = $('sheet');
function showSheet(title, ...kids) {
  sheet.replaceChildren(h('h3', { id: 'sheetTitle' }, title), ...kids.filter(Boolean));
  if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0;
}
sheet.addEventListener('click', e => { if (e.target === sheet) { const r = sheet.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) sheet.close(); } });
const row = (ic, text, sub, onclick, cls = '') => h('button', { type: 'button', className: 'row ' + cls, onclick }, icon(ic), h('span', {}, text, sub ? h('small', {}, sub) : null));
const closeBtn = () => h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: () => sheet.close() }, 'Close'));

function choice(title, list, key, then) {
  const row = h('div', { className: 'choice', role: 'group', 'aria-label': title });
  const paint = () => row.replaceChildren(...list.map(([id, name]) => h('button', { type: 'button', className: key === 'ink' ? 'ink-' + id : '', 'aria-pressed': String(settings[key] === id), onclick: () => { settings[key] = id; saveSettings(); paint(); then(); } }, key === 'ink' ? h('i', { className: 'drop' }) : null, name)));
  paint(); return h('div', {}, h('h4', {}, title), row);
}
function menuSheet() {
  const live = [...notes.values()].filter(n => !n.deleted), bin = notes.size - live.length;
  const colors = h('div', { className: 'colors' });
  const paint = () => colors.replaceChildren(...swatches(settings.color, c => { setAppColor(c); paint(); }, 'App color')); paint();
  showSheet('Menu', Sync.menuRow(),
    row('open', 'Open a file', 'Add notes sent from another device', () => { sheet.close(); $('file').click(); }),
    row('send', 'Send whole notebook', 'Also a good way to back up', () => live.length ? sendSheet(live, 'Notebook') : toast('There are no notes to send yet.')),
    row('trash', 'Recycling bin', bin === 1 ? '1 note' : bin + ' notes', trashSheet),
    choice('Note size', SIZES, 'size', () => { if (!open) render(); }), choice('Graph paper', GRAPHS, 'graph', applyGraph), choice('Ink', INKS, 'ink', applyAppColor),
    h('h4', {}, 'App color'), colors, closeBtn());
}
function shareSheet(n) {
  if (!Sync.available) return sendSheet([n], label(n));
  const who = Sync.partnerName(), tab = tabOf(n), trouble = Sync.sharingProblem();
  const together = () => { rehome(n, 'ours'); sheet.close(); showTab('ours'); ui.paint(); toast(`Now in Ours. ${who} can edit it too.`); };
  const mine = () => { rehome(n, ''); sheet.close(); showTab('mine'); ui.paint(); toast(tab === 'ours' ? `Now private. It’s gone from ${who}’s notebook.` : 'Moved to Mine.'); };
  const send = async () => { sheet.close(); toast('Sending…'); try { await Sync.sendCopy(n); toast(`Sent to ${who}.`); } catch (e) { toast(e.message); } };
  showSheet('Share', h('p', {}, tab === 'ours' ? `You and ${who} can both edit this note.` : tab === 'partner' ? `${Sync.nameOf(n.from)} sent you this copy. Only you see your changes.` : 'This note is private.'),
    trouble ? h('div', { className: 'notice' }, h('span', {}, trouble), Sync.on ? null : h('button', { type: 'button', className: 'icon accent', onclick: Sync.panel }, 'Sign in')) : null,
    ...(trouble ? [] : [
      row('send', 'Send a copy to ' + who, 'Theirs to keep, separate from yours', send),
      tab === 'ours' ? row('copy', 'Copy to Mine', 'The shared note stays in Ours', () => { put(clean({ ...structuredClone(n), id: newId(), space: '', from: '', by: '', order: topOrder(), pinned: false })); sheet.close(); toast('Copied to Mine.'); })
        : row('users', 'Work on it together', 'Moves to Ours, where you can both edit it', together),
      tab === 'mine' ? null : row('check', tab === 'ours' ? 'Make private' : 'Move to Mine', tab === 'ours' ? `Moves to Mine and leaves ${who}’s notebook` : '', mine)]),
    row('file', 'Send as a file', 'For email, other apps or a backup', () => sendSheet([n], label(n))), closeBtn());
}
function rehome(n, space) { // Moving between Mine and Ours gives the note a new id, so the two places never mix
  flush(); const old = n.id, was = n.space, left = { ...structuredClone(n), deleted: Date.now(), pinned: false };
  Object.assign(n, { id: newId(), space, from: '', seen: false, by: '', order: topOrder(), updated: Date.now() }); put(n);
  const past = localStorage.getItem(HISTORY + old); if (past) try { localStorage.setItem(HISTORY + n.id, past); } catch {}
  if (was === 'ours') put(clean(left)); else drop(old); // Leaving Ours: it stays in Recently deleted for a while
  Sync.editing(space === 'ours' ? n.id : '');
}
function when(at) {
  const d = new Date(at), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), day = x => new Date(x).toDateString();
  return day(at) === day(Date.now()) ? 'Today, ' + t : day(at) === day(Date.now() - 864e5) ? 'Yesterday, ' + t : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + t;
}
function historySheet(n) {
  const list = versions(n.id), now = linesOf(n), seen = new Set(), items = [];
  for (const v of list) for (const b of v.blocks) { // Every line that used to be here and isn't anymore, once each
    const text = b.text.split('\n').filter(x => { const y = x.trim(); if (!y || seen.has(y) || now.some(z => z.includes(y))) return false; seen.add(y); return true; }).join('\n');
    if (text) items.push({ at: v.at, block: { ...b, text } });
  }
  const show = blocks => { n.blocks = blocks; changed(); flush(); renderBlocks(); };
  const back = i => { show([...n.blocks.filter((b, k) => b.text.trim() || k < n.blocks.length - 1), { ...i.block }]); historySheet(n); toast('Put back at the end of the note.'); };
  const restore = v => { try { keepVersion(n.id, { title: n.title, blocks: structuredClone(n.blocks) }); } catch {} n.title = ui.title.value = v.title; fit(ui.title); show(structuredClone(v.blocks)); sheet.close(); toast('Earlier version restored. What you had is in History.'); };
  const act = (name, fn) => h('button', { type: 'button', className: 'icon accent', onclick: fn }, icon('restore'), name), short = t => t.length > 90 ? t.slice(0, 90) + '…' : t, plain = t => shownText(pieces(t));
  showSheet('History', h('p', {}, list.length ? 'Kept on this device only.' : 'Nothing yet. When something is removed from this note, you can bring it back from here.'),
    items.length ? h('h4', {}, 'Deleted or changed') : null, ...items.slice(0, 25).map(i => h('div', { className: 'row' }, h('span', {}, short(plain(i.block.text)), h('small', {}, when(i.at))), act('Put back', () => back(i)))),
    list.length ? h('h4', {}, 'Whole note, earlier') : null, ...list.map(v => h('div', { className: 'row' }, h('span', {}, when(v.at), h('small', {}, short(linesOf(v).map(plain).join(', ')))), act('Restore', () => restore(v)))), closeBtn());
}
function pictureSheet(pick) {
  const grid = h('div', { className: 'pics' }, ...PICS.map(([id, name]) => h('button', { type: 'button', className: 'pic', 'aria-pressed': String(open.pic === id), onclick: () => { pick(id); sheet.close(); } }, h('i', { className: 'i-' + id }), h('b', {}, name))));
  showSheet('Picture', grid, closeBtn());
}
function trashSheet() {
  const bin = [...notes.values()].filter(n => n.deleted).sort((a, b) => b.deleted - a.deleted);
  showSheet('Recycling bin', h('p', {}, bin.length ? `Your last ${TRASH_KEEP} deleted notes always stay here. Older ones are erased after ${TRASH_DAYS} days.` : 'Nothing here.'),
    ...bin.map(n => h('div', { className: 'row' }, h('span', {}, label(n), n.space === 'ours' ? h('small', {}, 'From Ours') : ''),
      h('button', { type: 'button', className: 'icon accent', onclick: () => { n.deleted = 0; put(n); render(); trashSheet(); } }, icon('restore'), 'Restore'),
      h('button', { type: 'button', className: 'icon danger', 'aria-label': 'Erase forever: ' + label(n), title: 'Erase forever', onclick: () => eraseSheet(n) }, icon('trash')))), closeBtn());
}
function eraseSheet(n) {
  showSheet('Erase this note?', h('p', {}, `“${label(n)}” will be gone for good${n.space === 'ours' ? ' for both of you' : Sync.on ? ' on all your devices' : ' on this device'}.`),
    h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: trashSheet }, 'Keep it'),
      h('button', { type: 'button', className: 'icon danger', onclick: () => { drop(n.id); trashSheet(); } }, icon('trash'), 'Erase')));
}

/* ---------- Send and open files ---------- */
function makeFile(list, name) {
  const safe = name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Note';
  const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const data = { app: 'notebook', version: 1, notes: list.map(({ deleted, space, from, seen, by, ...n }) => n) };
  // .txt because Android's share sheet refuses unfamiliar file types.
  return new File([JSON.stringify(data, null, 1)], `${safe}${list.length > 1 || name === 'Notebook' ? ' ' + day : ''}.notebook.txt`, { type: 'text/plain' });
}
function sendSheet(list, name) {
  const file = makeFile(list, name), can = navigator.canShare && navigator.canShare({ files: [file] });
  showSheet(list.length > 1 ? `Send ${list.length} notes` : 'Send a copy',
    h('p', {}, 'On the other device, open Notebook, then Menu, then Open a file.'),
    can ? row('send', 'Share', 'Quick Share, email, Drive and more', async () => {
      try { await navigator.share({ files: [file], title: file.name }); sheet.close(); }
      catch (e) { if (e.name !== 'AbortError') toast('Sharing didn’t work here. Try Save as a file.'); }
    }) : null,
    row('save', 'Save as a file', 'Goes to your Downloads folder', () => {
      const url = URL.createObjectURL(file), a = h('a', { href: url, download: file.name }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000); sheet.close(); toast('Saved ' + file.name);
    }), closeBtn());
}
function importTexts(texts) {
  let added = 0, same = 0, bad = 0, failed = 0;
  const have = new Set([...notes.values()].filter(n => !n.deleted).map(fingerprint));
  for (const text of texts) {
    let data; try { data = JSON.parse(text); } catch { bad++; continue; }
    if (!data || data.app !== 'notebook' || !Array.isArray(data.notes)) { bad++; continue; }
    const incoming = data.notes.map(clean).filter(n => n && !isEmpty(n)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).reverse();
    for (const n of incoming) {
      if (have.has(fingerprint(n))) { same++; continue; }
      n.id = newId(); n.deleted = 0; n.space = n.from = n.by = ''; n.order = topOrder(); // Always a new copy, so nothing here is overwritten.
      if (put(n)) { added++; have.add(fingerprint(n)); } else { notes.delete(n.id); failed++; }
    }
  }
  render();
  const s = [];
  if (added) s.push(`Added ${added} ${added === 1 ? 'note' : 'notes'}.`);
  if (same) s.push(`${same} already here.`);
  if (failed) s.push(`${failed} didn’t fit in storage.`);
  if (bad) s.push(bad === 1 ? 'One file isn’t a Notebook file.' : `${bad} files aren’t Notebook files.`);
  toast(s.join(' ') || 'That file has no notes in it.');
}
async function importFiles(files) {
  const texts = [];
  for (const f of files) texts.push(f.size > MAX_FILE ? '' : await f.text().catch(() => ''));
  if (texts.length) importTexts(texts);
}
$('file').addEventListener('change', async e => { const f = [...e.target.files]; e.target.value = ''; await importFiles(f); });
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); if (!open) importFiles([...e.dataTransfer.files]); else toast('Go back to your notes first, then drop the file.'); } });

/* ---------- Toast ---------- */
let toastTimer = 0;
function toast(text, action, fn) {
  const t = $('toast'); clearTimeout(toastTimer);
  t.replaceChildren(h('span', {}, text)); if (action) t.append(h('button', { type: 'button', onclick: () => { t.hidden = true; fn(); } }, action));
  (sheet.open ? sheet : document.body).append(t); // Stay visible above an open sheet
  t.hidden = false; toastTimer = setTimeout(() => { t.hidden = true; document.body.append(t); }, action ? 8000 : 5000);
}
sheet.addEventListener('close', () => document.body.append($('toast')));

/* ---------- Start ---------- */
$('menuBtn').append(icon('menu')); $('newBtn').append(icon('plus'), 'New');
$('menuBtn').onclick = menuSheet; $('newBtn').onclick = newNote; $('search').oninput = render;
addEventListener('popstate', () => { if (sheet.open) sheet.close(); finishClose(); });
addEventListener('pagehide', flush);
let lastWidth = innerWidth;
addEventListener('resize', () => { if (innerWidth !== lastWidth && !open) render(); lastWidth = innerWidth; });
$('notes').addEventListener('contextmenu', e => { if (moving) e.preventDefault(); }); // Press and hold moves a note
addEventListener('dragstart', e => { if (e.target.closest && e.target.closest('.card')) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && open && !sheet.open) history.back(); });
addEventListener('storage', e => { if (e.key && !e.key.startsWith(KEY) && e.key !== SETTINGS) return; // Another tab changed something: reload, but keep the note being edited here.
  const mine = open; load(); if (mine) notes.set(mine.id, mine); applyAppColor(); if (!mine) render();
});
load();
if (!localStorage.getItem('notebook:owner')) for (const n of expired()) { notes.delete(n.id); try { localStorage.removeItem(KEY + n.id); } catch {} }
for (const k of Object.keys(localStorage)) if (k.startsWith(HISTORY) && !notes.has(k.slice(HISTORY.length))) localStorage.removeItem(k); // Left over from erased notes
if (history.state) history.replaceState(null, '');
applyAppColor(); render();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
if (new URLSearchParams(location.search).has('shared')) (async () => { // Files shared to the app from Android
  history.replaceState(null, '', location.pathname);
  try { const c = await caches.open('notebook-inbox'), r = await c.match('shared'); if (r) { const t = await r.json(); await c.delete('shared'); importTexts(t); } } catch { toast('Couldn’t open the shared file.'); }
})();
Sync.start();
