'use strict';
/* Notebook: every note is its own localStorage entry, so notes never leave this device
   unless the person sends them. */
const COLORS = [['prussian','Prussian blue'],['sea','Sea blue'],['pine','Pine green'],['sunset','Sunset coral'],['straw','Straw gold'],['stone','Shore stone']];
const PICS = [['pagoda','Pagoda'],['coast','Village'],['wave','Wave and Fuji'],['lanterns','Lanterns'],['serpent','Serpent'],['tea','Tea']];
const KEY = 'notebook:note:', SETTINGS = 'notebook:settings', TRASH_DAYS = 30, MAX_FILE = 20e6;
const $ = id => document.getElementById(id);
const ICONS = {
  back:'M15 5l-7 7 7 7', plus:'M12 5v14M5 12h14', x:'M6 6l12 12M18 6L6 18', menu:'M5 7h14M5 12h14M5 17h14',
  pin:'M9 4h6l-1 6 4 4H6l4-4zM12 14v6', send:'M4 12l16-8-6 16-3-7z', trash:'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  check:'M4 5h7v7H4zM5.5 8.5l1.7 1.7L10 7M14 8.5h6M4 16h16M4 20h10', picture:'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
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
let notes = new Map(), settings = { color: 'prussian', nextPic: 0 }, open = null, dirty = false, saveTimer = 0;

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
    pinned: !!raw.pinned, created: +raw.created || Date.now(), updated: +raw.updated || Date.now(), deleted: +raw.deleted || 0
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
}
function put(n) {
  notes.set(n.id, n);
  try { localStorage.setItem(KEY + n.id, JSON.stringify(n)); return true; }
  catch { toast('Couldn’t save. Storage is full or blocked. Send a copy of this note before closing.'); return false; }
}
function drop(id) { notes.delete(id); try { localStorage.removeItem(KEY + id); } catch {} }
function saveSettings() { try { localStorage.setItem(SETTINGS, JSON.stringify(settings)); } catch {} }
const isEmpty = n => !n.title.trim() && n.blocks.every(b => !b.text.trim());
const fingerprint = n => JSON.stringify([n.title, n.blocks]);

/* ---------- List ---------- */
function swatches(current, pick, label) {
  return COLORS.map(([id, name]) => h('button', { type: 'button', className: 'sw ' + id, title: name, 'aria-label': label + ': ' + name, 'aria-pressed': String(id === current), onclick: () => pick(id) }));
}
function setAppColor(id) {
  settings.color = id; saveSettings(); applyAppColor();
}
function applyAppColor() {
  document.body.className = settings.color;
  $('appcolors').replaceChildren(...swatches(settings.color, setAppColor, 'App color'));
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).getPropertyValue('--h').trim();
}
function card(n) {
  const lines = h('span', { className: 'lines' });
  if (n.title.trim()) lines.append(h('span', { className: 'title' }, n.title));
  let used = 0;
  for (const b of n.blocks) {
    if (used > 1500) break;
    const text = b.text.slice(0, 1500); used += text.length + 20;
    if (b.type === 'check') lines.append(h('span', { className: 'c' + (b.done ? ' done' : '') }, h('span', { className: 'box' + (b.done ? ' on' : '') }), text || ' '));
    else if (text.trim()) lines.append(h('span', {}, text));
  }
  return h('button', { type: 'button', className: `n card ${n.color}${n.pic === 'coast' ? ' wide' : ''}`, 'aria-label': 'Open note: ' + label(n) + (n.pinned ? ', pinned' : ''), onclick: () => openNote(n.id), 'data-id': n.id },
    h('i', { className: 'g' }), h('i', { className: 't' }), h('i', { className: 'w i-' + n.pic }), n.pinned ? h('span', { className: 'pinmark' }, icon('pin')) : null, lines);
}
function label(n) {
  const t = n.title.trim() || (n.blocks.find(b => b.text.trim()) || { text: '' }).text.trim().split('\n')[0];
  return t ? (t.length > 60 ? t.slice(0, 60) + '…' : t) : 'Untitled note';
}
function render() {
  const q = $('search').value.trim().toLowerCase(), main = $('notes');
  const live = [...notes.values()].filter(n => !n.deleted);
  const hit = live.filter(n => !q || (n.title + '\n' + n.blocks.map(b => b.text).join('\n')).toLowerCase().includes(q)).sort((a, b) => b.updated - a.updated);
  const pinned = hit.filter(n => n.pinned), rest = hit.filter(n => !n.pinned), out = [];
  if (!hit.length) {
    out.push(q ? h('div', { className: 'empty' }, h('p', {}, `No notes match “${$('search').value.trim()}”.`))
      : h('div', { className: 'empty' }, h('p', {}, 'Your notebook is empty. Start a note, or open a file you sent from another device.'),
        h('button', { type: 'button', className: 'icon accent', onclick: () => $('file').click() }, icon('open'), 'Open a file')));
  }
  if (pinned.length) out.push(h('h2', {}, 'Pinned'), h('div', { className: 'grid' }, ...pinned.map(card)));
  if (rest.length) { if (pinned.length) out.push(h('h2', {}, 'Other notes')); out.push(h('div', { className: 'grid' }, ...rest.map(card))); }
  main.replaceChildren(...out);
}

/* ---------- Editor ---------- */
function newNote() {
  const n = clean({ blocks: [], color: settings.color, pic: PICS[settings.nextPic % PICS.length][0] });
  settings.nextPic = (settings.nextPic + 1) % PICS.length; saveSettings();
  notes.set(n.id, n); openNote(n.id, true);
}
function openNote(id, fresh) {
  const n = notes.get(id); if (!n || n.deleted) return;
  open = n; dirty = false;
  history.pushState({ note: id }, '');
  $('list').hidden = true; $('editor').hidden = false;
  renderEditor();
  if (fresh) $('editor').querySelector('.title').focus();
}
function changed() { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 300); }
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
  open = null; $('editor').hidden = true; $('editor').replaceChildren(); $('list').hidden = false; render();
  const c = document.querySelector(`[data-id="${CSS.escape(id)}"]`); if (c) c.focus({ preventScroll: true });
}
function fit(t) { if (!CSS.supports('field-sizing', 'content')) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; } }
function area(value, props) {
  return h('textarea', { value, rows: 1, spellcheck: true, ...props });
}
function renderEditor() {
  const n = open, ed = $('editor');
  const pin = h('button', { type: 'button', className: 'icon' + (n.pinned ? ' on' : ''), 'aria-pressed': String(n.pinned), onclick: () => { n.pinned = !n.pinned; put(n); pin.classList.toggle('on', n.pinned); pin.setAttribute('aria-pressed', n.pinned); } }, icon('pin'), 'Pin');
  const page = h('div', { className: 'n page' });
  const scroll = h('div', { className: 'scroll', onclick: e => { if (e.target === scroll) focusBlock(n.blocks.length - 1, true); } });
  const foot = h('div', { className: 'bar foot' });
  const paint = () => {
    page.className = `n page ${n.color}${n.pic === 'coast' ? ' i-coast-page' : ''}`;
    page.replaceChildren(h('div', { className: 'clip' }, h('i', { className: 't' }), h('i', { className: 'w i-' + n.pic })), scroll);
    foot.replaceChildren(
      h('button', { type: 'button', className: 'icon', title: 'Checklist', 'aria-label': 'Checklist', onpointerdown: e => e.preventDefault(), onclick: toggleCheck }, icon('check')),
      ...swatches(n.color, c => { n.color = c; put(n); paint(); }, 'Note color'),
      h('button', { type: 'button', className: 'icon', title: 'Picture', 'aria-label': 'Change picture', onclick: () => pictureSheet(p => { n.pic = p; put(n); paint(); }) }, icon('picture')));
  };
  const title = area(n.title, { className: 'title', placeholder: 'Title', 'aria-label': 'Title',
    oninput: () => { if (title.value.includes('\n')) title.value = title.value.replace(/\n+/g, ' '); n.title = title.value; fit(title); changed(); },
    onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); focusBlock(0); } } });
  scroll.append(title, h('div', { id: 'blocks' }));
  ed.replaceChildren(
    h('div', { className: 'bar' },
      h('button', { type: 'button', className: 'icon', onclick: () => history.back() }, icon('back'), 'Notes'), h('span', { className: 'sp' }), pin,
      h('button', { type: 'button', className: 'icon accent', onclick: () => { flush(); isEmpty(n) ? toast('Write something first, then send it.') : sendSheet([n], label(n)); } }, icon('send'), 'Send'),
      h('button', { type: 'button', className: 'icon', title: 'Delete', 'aria-label': 'Delete note', onclick: deleteOpen }, icon('trash'))),
    h('div', { className: 'desk' }, page), foot);
  paint(); renderBlocks(); fit(title);
}
let current = 0;
function renderBlocks(focus, caret) {
  const n = open, box = $('blocks');
  box.replaceChildren(...n.blocks.map((b, i) => {
    const t = area(b.text, { placeholder: b.type === 'check' ? 'List item' : n.blocks.length === 1 ? 'Write a note' : '', 'aria-label': b.type === 'check' ? 'List item' : 'Note text',
      className: b.done ? 'done' : '', onfocus: () => { current = i; },
      oninput: () => {
        if (b.type === 'check' && t.value.includes('\n')) return splitCheck(i, t); // Enter on phone keyboards, or pasted lines
        b.text = t.value; fit(t); changed();
      },
      onkeydown: e => blockKey(e, i, t) });
    if (b.type !== 'check') return t;
    const tick = h('button', { type: 'button', role: 'checkbox', 'aria-checked': String(b.done), 'aria-label': 'Done: ' + (b.text || 'list item'), onclick: () => {
      b.done = !b.done; tick.setAttribute('aria-checked', b.done); tick.firstChild.classList.toggle('on', b.done); t.classList.toggle('done', b.done); changed(); } },
      h('span', { className: 'box' + (b.done ? ' on' : '') }));
    return h('div', { className: 'check' }, tick, t,
      h('button', { type: 'button', className: 'rm', 'aria-label': 'Remove item', onclick: () => { n.blocks.splice(i, 1); if (!n.blocks.length) n.blocks.push({ type: 'text', text: '' }); changed(); renderBlocks(); } }, icon('x')));
  }));
  box.querySelectorAll('textarea').forEach(fit);
  if (focus != null) focusBlock(focus, false, caret);
}
function focusBlock(i, end, caret) {
  const t = $('blocks').querySelectorAll('textarea')[i]; if (!t) return;
  t.focus(); const at = end ? t.value.length : caret ?? 0; t.setSelectionRange(at, at);
}
function splitCheck(i, t) {
  const n = open, parts = t.value.split('\n'), done = n.blocks[i].done;
  if (parts.every(p => !p.trim())) { n.blocks[i] = { type: 'text', text: '' }; changed(); return renderBlocks(i, 0); } // Enter on an empty item ends the list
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
  const n = open, i = Math.min(current, n.blocks.length - 1), b = n.blocks[i], t = $('blocks').querySelectorAll('textarea')[i];
  if (b.type === 'check') { n.blocks[i] = { type: 'text', text: b.text }; changed(); return mergeText(i); }
  const active = document.activeElement === t, s = active ? t.selectionStart : b.text.length, f = active ? t.selectionEnd : s;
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
    toast('Note deleted', 'Undo', () => { n.deleted = 0; put(n); render(); });
  }
  history.back();
}

/* ---------- Sheets ---------- */
const sheet = $('sheet');
function showSheet(title, ...kids) {
  sheet.replaceChildren(h('h3', { id: 'sheetTitle' }, title), ...kids);
  if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0;
}
sheet.addEventListener('click', e => { if (e.target === sheet) { const r = sheet.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) sheet.close(); } });
const row = (ic, text, sub, onclick, cls = '') => h('button', { type: 'button', className: 'row ' + cls, onclick }, icon(ic), h('span', {}, text, sub ? h('small', {}, sub) : null));
const closeBtn = () => h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: () => sheet.close() }, 'Close'));

function menuSheet() {
  const live = [...notes.values()].filter(n => !n.deleted), bin = notes.size - live.length;
  const colors = h('div', { className: 'colors' });
  const paint = () => colors.replaceChildren(...swatches(settings.color, c => { setAppColor(c); paint(); }, 'App color')); paint();
  showSheet('Menu',
    row('open', 'Open a file', 'Add notes sent from another device', () => { sheet.close(); $('file').click(); }),
    row('send', 'Send whole notebook', 'Also a good way to back up', () => live.length ? sendSheet(live, 'Notebook') : toast('There are no notes to send yet.')),
    row('trash', 'Recently deleted', bin === 1 ? '1 note' : bin + ' notes', trashSheet),
    h('h4', {}, 'App color'), colors, closeBtn());
}
function pictureSheet(pick) {
  const grid = h('div', { className: 'pics' }, ...PICS.map(([id, name]) => h('button', { type: 'button', className: 'pic', 'aria-pressed': String(open.pic === id), onclick: () => { pick(id); sheet.close(); } }, h('i', { className: 'i-' + id }), h('b', {}, name))));
  showSheet('Picture', grid, closeBtn());
}
function trashSheet() {
  const bin = [...notes.values()].filter(n => n.deleted).sort((a, b) => b.deleted - a.deleted);
  showSheet('Recently deleted', h('p', {}, bin.length ? `Notes are erased ${TRASH_DAYS} days after you delete them.` : 'Nothing here.'),
    ...bin.map(n => h('div', { className: 'row' }, h('span', {}, label(n)),
      h('button', { type: 'button', className: 'icon accent', onclick: () => { n.deleted = 0; put(n); render(); trashSheet(); } }, icon('restore'), 'Restore'),
      h('button', { type: 'button', className: 'icon danger', 'aria-label': 'Erase forever: ' + label(n), title: 'Erase forever', onclick: () => eraseSheet(n) }, icon('trash')))), closeBtn());
}
function eraseSheet(n) {
  showSheet('Erase this note?', h('p', {}, `“${label(n)}” will be gone for good on this device.`),
    h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: trashSheet }, 'Keep it'),
      h('button', { type: 'button', className: 'icon danger', onclick: () => { drop(n.id); trashSheet(); } }, icon('trash'), 'Erase')));
}

/* ---------- Send and open files ---------- */
function makeFile(list, name) {
  const safe = name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Note';
  const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const data = { app: 'notebook', version: 1, notes: list.map(({ deleted, ...n }) => n) };
  // .txt because Android's share sheet refuses unfamiliar file types.
  return new File([JSON.stringify(data, null, 1)], `${safe}${list.length > 1 || name === 'Notebook' ? ' ' + day : ''}.notebook.txt`, { type: 'text/plain' });
}
function sendSheet(list, name) {
  const file = makeFile(list, name), can = navigator.canShare && navigator.canShare({ files: [file] });
  showSheet(list.length > 1 ? `Send ${list.length} notes` : 'Send a copy',
    h('p', {}, 'On the other device, open Notebook, then Menu, then Open a file. The copy is separate from this one.'),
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
    for (const raw of data.notes) {
      const n = clean(raw); if (!n || isEmpty(n)) continue;
      if (have.has(fingerprint(n))) { same++; continue; }
      n.id = newId(); n.deleted = 0; // Always a new copy, so nothing here is overwritten.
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
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && open && !sheet.open) history.back(); });
addEventListener('storage', () => { // Another tab changed something: reload, but keep the note being edited here.
  const mine = open; load(); if (mine) notes.set(mine.id, mine); applyAppColor(); if (!mine) render();
});
load();
for (const n of [...notes.values()]) if (n.deleted && Date.now() - n.deleted > TRASH_DAYS * 864e5) drop(n.id);
if (history.state) history.replaceState(null, '');
applyAppColor(); render();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
if (new URLSearchParams(location.search).has('shared')) (async () => { // Files shared to the app from Android
  history.replaceState(null, '', location.pathname);
  try { const c = await caches.open('notebook-inbox'), r = await c.match('shared'); if (r) { const t = await r.json(); await c.delete('shared'); importTexts(t); } } catch { toast('Couldn’t open the shared file.'); }
})();
