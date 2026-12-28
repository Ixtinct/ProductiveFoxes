'use strict';
/* Syncs notes between a person's devices. Uses the notes, store() and other helpers in app.js.
   Notes always live on the device first, so everything works offline and catches up later.
   For each note we remember the version last agreed with the server ("base"). Comparing base,
   this device and the server shows who changed what, so nothing is overwritten by accident. */
const Sync = (() => {
  const FIELDS = ['title', 'blocks', 'color', 'pic', 'pinned', 'order', 'created', 'updated', 'deleted'];
  const BASE = 'notebook:base:', GONE = 'notebook:gone:', OWNER = 'notebook:owner';
  let backend = null, user = null, stop = null, ready = false, chain = Promise.resolve(), timer = 0, retry = 0, busy = 0, session = 0;
  let touched = false, status = 'out', problem = '', lastTime = 0, composing = false;
  const base = new Map(), gone = new Set(), queue = new Set();

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const pick = n => { const c = clean(JSON.parse(JSON.stringify(n))), o = {}; for (const f of FIELDS) o[f] = c[f]; return o; };
  const sameText = (a, b) => a.title === b.title && same(a.blocks, b.blocks);

  function merge(b, mine, theirs) {
    if (!b) { // Never compared before
      if (!sameText(mine, theirs)) return { out: theirs, conflict: true };
      return { out: mine.updated > theirs.updated ? mine : theirs, conflict: false };
    }
    const out = {}; let conflict = false; const newer = mine.updated > theirs.updated;
    for (const f of FIELDS) {
      if (same(mine[f], b[f]) || same(mine[f], theirs[f])) out[f] = theirs[f];
      else if (same(theirs[f], b[f])) out[f] = mine[f];
      else { out[f] = newer ? mine[f] : theirs[f]; if (f === 'title' || f === 'blocks') conflict = true; }
    }
    if (conflict) { out.title = theirs.title; out.blocks = theirs.blocks; } // The other version becomes its own note
    out.updated = Math.max(mine.updated, theirs.updated);
    // Deleting on one device never throws away new writing from another.
    if (out.deleted && !(mine.deleted && theirs.deleted) && !sameText(mine.deleted ? theirs : mine, b)) out.deleted = 0;
    return { out, conflict };
  }

  /* ----- What we remember on this device ----- */
  const baseKey = id => `${BASE}${user.uid}:${id}`, goneKey = id => `${GONE}${user.uid}:${id}`;
  function setBase(id, data, rev) { base.set(id, { data, rev }); try { localStorage.setItem(baseKey(id), JSON.stringify({ data, rev })); } catch {} }
  function forget(id) { base.delete(id); try { localStorage.removeItem(baseKey(id)); } catch {} }
  function setGone(id, on) { on ? gone.add(id) : gone.delete(id); try { on ? localStorage.setItem(goneKey(id), '1') : localStorage.removeItem(goneKey(id)); } catch {} }
  function recall() {
    base.clear(); gone.clear(); queue.clear();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(baseKey(''))) { try { base.set(k.slice(baseKey('').length), JSON.parse(localStorage.getItem(k))); } catch {} }
      else if (k.startsWith(goneKey(''))) gone.add(k.slice(goneKey('').length));
    }
  }

  /* ----- Changing notes here ----- */
  function redraw() { if (touched && !open && !moving && !document.querySelector('.sizing')) { touched = false; render(); } }
  function write(id, data) {
    touched = true;
    const n = notes.get(id), textChanged = !n || !sameText(n, data), look = !n || n.color !== data.color || n.pic !== data.pic;
    if (!n) store({ id, w: 0, h: 0, ...structuredClone(data) });
    else { Object.assign(n, structuredClone(data)); store(n); }
    if (open && open.id === id) { if (data.deleted) leaveOpen(); else if (textChanged || look) refreshOpen(); }
  }
  function leaveOpen() { dirty = false; history.back(); }
  function refreshOpen() { // Redraw the open note but keep the cursor where it was
    const all = [...$('editor').querySelectorAll('textarea')], i = all.indexOf(document.activeElement), t = all[i];
    const at = !t ? 0 : t.rawAt ? t.rawAt('end') : t.selectionEnd, top = $('editor').querySelector('.scroll').scrollTop;
    renderEditor();
    if (i === 0) { const x = $('editor').querySelector('.title'); x.focus(); x.setSelectionRange(at, at); } else if (i > 0) focusBlock(Math.min(i - 1, open.blocks.length - 1), false, at);
    $('editor').querySelector('.scroll').scrollTop = top;
  }
  function keepBoth(mine, id) {
    const n = notes.get(id), copy = { id: newId(), w: 0, h: 0, ...structuredClone(mine), deleted: 0, order: ((n && n.order) ?? 0) + 1e-4 };
    touched = true; store(copy); queue.add(copy.id); toast('A note changed in two places at once. Both versions are kept.');
  }
  const run = job => (chain = chain.then(async s => { while (composing) await new Promise(r => setTimeout(r, 200)); return job(); }).catch(failed));

  /* ----- Notes arriving from the server ----- */
  function receive(id, raw) {
    const b = base.get(id), n = notes.get(id), rev = raw.rev || 0;
    if (b && rev <= b.rev) return; // Old news
    if (raw.gone) {
      touched = true;
      if (n && (!b || !sameText(pick(n), b.data))) { queue.add(id); return; } // Written to since: bring it back
      if (open && open.id === id) leaveOpen();
      notes.delete(id); try { localStorage.removeItem(KEY + id); } catch {}
      forget(id); setGone(id, false); return;
    }
    if (gone.has(id)) return; // Erased here, and the server is about to hear about it
    const theirs = pick({ id, ...raw });
    if (!n) { write(id, theirs); setBase(id, theirs, rev); return; }
    const mine = pick(n), m = merge(b && b.data, mine, theirs);
    write(id, m.out); setBase(id, theirs, rev);
    if (m.conflict) keepBoth(mine, id);
    if (!same(m.out, theirs)) queue.add(id);
  }
  function first(list) {
    const remote = new Map(list.map(x => [x.id, x.data]));
    for (const [id, b] of [...base]) { const r = remote.get(id); if (!r || (r.rev || 0) < b.rev) forget(id); } // The server started over
    // Copies already sent by file have different ids on each device. Match them instead of doubling them.
    const loose = [...notes.values()].filter(n => !remote.has(n.id) && !base.has(n.id) && !n.deleted);
    for (const [id, r] of remote) {
      if (r.gone || r.deleted || notes.has(id) || gone.has(id)) continue;
      const i = loose.findIndex(n => fingerprint(n) === fingerprint(pick({ id, ...r }))); if (i < 0) continue;
      const n = loose.splice(i, 1)[0]; notes.delete(n.id); try { localStorage.removeItem(KEY + n.id); } catch {}
      n.id = id; store(n);
    }
    for (const [id, r] of remote) receive(id, r);
    for (const n of notes.values()) if (!base.has(n.id) || !same(pick(n), base.get(n.id).data)) queue.add(n.id);
    for (const id of base.keys()) if (!notes.has(id)) setGone(id, true); // Erased while signed out
    for (const n of [...notes.values()]) if (n.deleted && Date.now() - n.deleted > TRASH_DAYS * 864e5) drop(n.id);
    ready = true;
  }

  /* ----- Sending notes to the server ----- */
  async function send(id) {
    const mark = session, uid = user.uid, n = notes.get(id), b = base.get(id);
    if (!n) {
      if (!gone.has(id)) return;
      const r = await backend.transact(uid, id, raw => {
        if (!raw || raw.gone) return {};
        if (b && raw.rev > b.rev && !sameText(pick({ id, ...raw }), b.data)) return { back: raw }; // Edited elsewhere: keep it
        return { write: { gone: true, rev: (raw.rev || 0) + 1 } };
      });
      if (mark !== session) return;
      setGone(id, false); forget(id); if (r.back) receive(id, r.back); return;
    }
    if (isEmpty(n) && !b) return;
    const mine = pick(n); if (b && same(mine, b.data)) return;
    const r = await backend.transact(uid, id, raw => {
      const rev = ((raw && raw.rev) || 0) + 1;
      if (!raw) return { out: mine, rev, write: { ...mine, rev } };
      if (raw.gone) return b && sameText(mine, b.data) ? { gone: true } : { out: mine, rev, write: { ...mine, rev } };
      const theirs = pick({ id, ...raw }), m = merge(b && b.data, mine, theirs);
      return same(m.out, theirs) ? { out: theirs, rev: raw.rev || 0, conflict: m.conflict } : { out: m.out, rev, conflict: m.conflict, write: { ...m.out, rev } };
    });
    if (mark !== session) return;
    const now = notes.get(id);
    if (r.gone) { touched = true; if (now) { if (open && open.id === id) leaveOpen(); notes.delete(id); try { localStorage.removeItem(KEY + id); } catch {} } forget(id); return; }
    setBase(id, r.out, r.rev);
    if (r.conflict) keepBoth(mine, id);
    if (!now) return; // Erased while sending; that is queued separately
    const cur = pick(now), m = merge(mine, cur, r.out); // Keep anything typed while this was on its way
    const out = m.conflict ? cur : m.out;
    if (!same(out, cur)) write(id, out);
    if (!same(out, r.out)) queue.add(id);
  }
  async function pump() {
    if (!user || !ready || !queue.size && !gone.size) return;
    const mark = session; busy++; set('busy');
    try {
      for (const id of new Set([...queue, ...gone])) {
        if (mark !== session) return;
        queue.delete(id);
        try { await send(id); } catch (e) {
          if (mark !== session) return;
          if (e.code === 'invalid-argument') { toast(`“${label(notes.get(id) || { title: '', blocks: [] })}” is too large to sync. It’s still saved on this device.`); continue; }
          queue.add(id); throw e;
        }
      }
      if (mark === session) { lastTime = Date.now(); set('ok'); }
    } finally { busy--; redraw(); }
    if (queue.size && mark === session) later(1200);
  }
  function later(ms) { clearTimeout(timer); timer = setTimeout(() => run(pump), ms); }
  function failed(e) {
    if (!user) return;
    const code = String(e && e.code || '').replace('firestore/', '');
    if (code === 'permission-denied') { problem = 'This account isn’t allowed in the database yet. Check the Firebase rules.'; set('error'); return; }
    if (code === 'resource-exhausted') { problem = 'Today’s free limit is used up. Syncing starts again tomorrow.'; set('error'); }
    else if (!navigator.onLine || ['unavailable', 'deadline-exceeded', 'aborted'].includes(code)) set('offline');
    else { problem = 'Syncing hit a problem and will try again.'; set('error'); console.warn('Notebook sync:', e); }
    clearTimeout(retry); retry = setTimeout(() => later(0), 30000);
  }

  /* ----- Account ----- */
  function connect() {
    if (stop) stop(); ready = false; const mark = ++session; set(navigator.onLine ? 'busy' : 'offline');
    stop = backend.listen(user.uid, (list, all) => run(async () => {
      if (mark !== session) return;
      if (all) first(list); else for (const x of list) receive(x.id, x.data);
      redraw(); lastTime = Date.now(); set('ok'); later(0);
    }), e => { if (mark === session) failed(e); });
  }
  function disconnect() { session++; if (stop) stop(); stop = null; ready = false; clearTimeout(timer); clearTimeout(retry); }
  function wipe() { // Clear this device only. Nothing is erased from the account.
    for (const id of [...notes.keys()]) { notes.delete(id); try { localStorage.removeItem(KEY + id); } catch {} }
    for (const k of Object.keys(localStorage)) if (k.startsWith(BASE) || k.startsWith(GONE)) localStorage.removeItem(k);
    localStorage.removeItem(OWNER); render();
  }
  function signedIn(u) {
    const owner = localStorage.getItem(OWNER);
    const go = () => { user = u; try { localStorage.setItem(OWNER, u.uid); } catch {} recall(); connect(); if (sheet.open) panel(); };
    if (owner && owner !== u.uid && notes.size) {
      showSheet('Whose notes are these?', h('p', {}, `This device has notes from a different account. Add them to ${u.email}, or clear them from this device first?`),
        row('plus', 'Add them to this account', '', () => { sheet.close(); go(); }), row('trash', 'Clear them from this device', 'They stay in the other account if they were synced', () => { wipe(); sheet.close(); go(); }),
        h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: () => { sheet.close(); backend.signOut(); } }, 'Cancel')));
      return;
    }
    go();
  }
  function start() {
    const config = self.NOTEBOOK_FIREBASE; if (!config || !config.projectId) return;
    addEventListener('compositionstart', () => { composing = true; }); addEventListener('compositionend', () => { composing = false; }); addEventListener('focusout', () => { composing = false; });
    addEventListener('online', () => later(300)); addEventListener('offline', () => { if (user) set('offline'); });
    document.addEventListener('visibilitychange', () => { if (user && ready) later(0); });
    const s = document.createElement('script'); s.src = 'firebase.js';
    s.onerror = () => { problem = 'The sync file didn’t load. Reload to try again.'; set('error'); };
    s.onload = () => {
      backend = self.NotebookBackend(config);
      backend.onUser(u => { if (u) { if (!user || user.uid !== u.uid) signedIn(u); } else { disconnect(); user = null; set('out'); } });
    };
    document.head.append(s);
  }

  /* ----- Screens ----- */
  function describe() {
    if (status === 'out') return 'Sign in to share notes between your devices';
    if (status === 'busy') return 'Syncing…';
    if (status === 'offline') return 'Waiting for the internet. Your notes are saved here.';
    if (status === 'error') return problem;
    const m = Math.floor((Date.now() - lastTime) / 60000); return m < 1 ? 'Up to date' : `Up to date as of ${new Date(lastTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  function set(s) { status = s; for (const e of document.querySelectorAll('.syncline')) e.textContent = describe(); }
  function menuRow() {
    if (!self.NOTEBOOK_FIREBASE) return null;
    const r = row('sync', 'Sync', describe(), panel); r.querySelector('small').className = 'syncline'; return r;
  }
  function panel() {
    if (!backend) return toast('Sync is still starting. Try again in a moment.');
    if (!user) return signInSheet();
    showSheet('Sync', h('p', {}, 'Signed in as ' + user.email), h('p', { className: 'syncline', role: 'status' }, describe()),
      row('sync', 'Sync now', '', () => { ready ? later(0) : connect(); set('busy'); }),
      row('x', 'Sign out', 'You choose whether notes stay on this device', signOutSheet), closeBtn());
  }
  function signInSheet() {
    const email = h('input', { type: 'email', id: 'syEmail', autocomplete: 'username', required: true }), pass = h('input', { type: 'password', id: 'syPass', autocomplete: 'current-password', required: true });
    const msg = h('p', { className: 'formmsg', role: 'alert' }), go = h('button', { type: 'submit', className: 'primary' }, 'Sign in');
    const say = e => { const c = String(e.code || ''); msg.textContent = /invalid-credential|wrong-password|user-not-found|invalid-email/.test(c) ? 'That email and password don’t match.' : /too-many/.test(c) ? 'Too many tries. Wait a few minutes, then try again.' : /network/.test(c) ? 'Couldn’t reach the internet. Try again when you’re online.' : 'Sign-in didn’t work (' + (c || 'unknown') + ').'; };
    showSheet('Sign in to sync', h('form', { className: 'form', onsubmit: async e => { e.preventDefault(); msg.textContent = ''; go.textContent = 'Signing in…'; try { await backend.signIn(email.value.trim(), pass.value); } catch (x) { say(x); go.textContent = 'Sign in'; } } },
      h('label', { htmlFor: 'syEmail' }, 'Email'), email, h('label', { htmlFor: 'syPass' }, 'Password'), pass, msg,
      h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: async () => { if (!email.value.trim()) { msg.textContent = 'Type your email first.'; return email.focus(); } try { await backend.reset(email.value.trim()); msg.textContent = 'If that account exists, a reset email is on its way.'; } catch (x) { say(x); } } }, 'Forgot password'), go)));
    email.focus();
  }
  function signOutSheet() {
    const waiting = queue.size + gone.size + [...notes.values()].filter(n => !isEmpty(n) && !(base.get(n.id) && same(pick(n), base.get(n.id).data))).length;
    const leave = async clear => { sheet.close(); disconnect(); await backend.signOut(); if (clear) wipe(); };
    showSheet('Sign out?', h('p', {}, waiting ? 'Some changes haven’t synced yet, so notes have to stay on this device for now.' : 'Your notes stay in your account either way.'),
      row('check', 'Keep notes on this device', '', () => leave(false)), waiting ? null : row('trash', 'Remove notes from this device', 'Good for a shared or borrowed computer', () => leave(true), 'danger'),
      h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: panel }, 'Cancel')));
  }
  return {
    start, menuRow, merge,
    changed(id) { if (user) { queue.add(id); later(1200); } },
    dropped(id) { if (user && base.has(id)) { queue.delete(id); setGone(id, true); later(300); } },
    get on() { return !!user; }, get idle() { return ready && !queue.size && !gone.size && !busy; }
  };
})();
