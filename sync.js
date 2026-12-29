'use strict';
/* Syncs notes through Firebase. Uses the notes, store() and other helpers in app.js.
   Notes always live on the device first, so everything works offline and catches up later.
   For each note we remember the version last agreed with the server ("base"). Comparing base,
   this device and the server shows who changed what, so nothing is overwritten by accident.

   In the database:  users/<uid>/notes/<id>  private notes, plus copies a partner sent (from: their uid)
                     shared/<id>             notes both people edit
                     people/<uid>            name, and which shared note is open  */
const Sync = (() => {
  const FIELDS = ['title', 'blocks', 'color', 'pic', 'pinned', 'order', 'created', 'updated', 'deleted', 'from', 'seen'];
  const BASE = 'notebook:base:', GONE = 'notebook:gone:', OWNER = 'notebook:owner';
  const RULES = 'Sharing needs the new Firestore rules. Publish them in Firebase, then choose Menu, Sync, Sync now.';
  let backend = null, user = null, stopPeople = null, people = new Map(), session = 0, retry = 0;
  let touched = false, status = 'out', problem = '', lastTime = 0, composing = 0, editingId = '', beat = 0;

  const same = Merge.same, clone = structuredClone;
  const pick = n => { const c = clean(clone(n)), o = {}; for (const f of FIELDS) o[f] = c[f]; return o; };
  const sameText = (a, b) => a.title === b.title && same(a.blocks, b.blocks);

  function merge(b, mine, theirs, live) {
    if (!b) { // Never compared before
      if (!sameText(mine, theirs)) return { out: theirs, conflict: true };
      return { out: mine.updated > theirs.updated ? mine : theirs, conflict: false };
    }
    const out = {}; let conflict = false; const newer = mine.updated > theirs.updated;
    for (const f of FIELDS) {
      if (same(mine[f], b[f]) || same(mine[f], theirs[f])) out[f] = theirs[f];
      else if (same(theirs[f], b[f])) out[f] = mine[f];
      else if (f === 'blocks') { const m = Merge.blocks(b.blocks, mine.blocks, theirs.blocks, live); out.blocks = m.blocks; if (m.clash) conflict = true; }
      else if (f === 'title') { if (live) out.title = Merge.text(b.title, mine.title, theirs.title); else { out.title = theirs.title; conflict = true; } }
      else out[f] = newer ? mine[f] : theirs[f];
    }
    if (live) conflict = false; // Same words at once in a shared note: the later save wins
    if (conflict) { out.title = theirs.title; out.blocks = theirs.blocks; } // The other version becomes its own note
    out.updated = Math.max(mine.updated, theirs.updated);
    // Deleting on one device never throws away new writing from another.
    if (out.deleted && !(mine.deleted && theirs.deleted) && !sameText(mine.deleted ? theirs : mine, b)) out.deleted = 0;
    return { out, conflict };
  }

  /* ----- Changing notes on this device ----- */
  const dropLocal = id => { touched = true; if (open && open.id === id) leaveOpen(); notes.delete(id); try { localStorage.removeItem(KEY + id); } catch {} };
  function write(id, data, extra = {}) {
    touched = true; const n = notes.get(id);
    if (!n) return void store({ id, w: 0, h: 0, space: '', by: '', ...clone(data), ...extra });
    Object.assign(n, extra);
    if (open === n) { patchOpen(n, data); store(n); if (data.deleted) leaveOpen(); } else { Object.assign(n, clone(data)); store(n); }
  }
  function leaveOpen() { dirty = false; history.back(); }
  function redraw() { if (touched && !open && !moving && !document.querySelector('.sizing')) { touched = false; render(); } }

  /* ----- One synced collection: private notes, or shared ones ----- */
  function Channel(space) {
    const live = space === 'ours', base = new Map(), gone = new Set(), queue = new Set();
    let ready = false, stop = null, dead = '', busy = 0, timer = 0, due = 0, chain = Promise.resolve();
    const tag = () => (live ? 'ours-' : '') + user.uid + ':', where = () => live ? ['shared'] : ['users', user.uid, 'notes'];
    const here = n => n.space === space, author = raw => live && raw.by ? { by: raw.by } : {};
    function setBase(id, data, rev) { base.set(id, { data, rev }); try { localStorage.setItem(BASE + tag() + id, JSON.stringify({ data, rev })); } catch {} }
    function forget(id) { base.delete(id); try { localStorage.removeItem(BASE + tag() + id); } catch {} }
    function setGone(id, on) { on ? gone.add(id) : gone.delete(id); try { on ? localStorage.setItem(GONE + tag() + id, '1') : localStorage.removeItem(GONE + tag() + id); } catch {} }
    function recall() {
      base.clear(); gone.clear(); queue.clear(); const b = BASE + tag(), g = GONE + tag();
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith(b)) { try { const x = JSON.parse(localStorage.getItem(k)); base.set(k.slice(b.length), { data: pick(x.data), rev: x.rev }); } catch {} }
        else if (k.startsWith(g)) gone.add(k.slice(g.length));
      }
    }
    // One job at a time. Phone keyboards hold a word open while typing, so give them a moment first.
    const run = job => (chain = chain.then(async () => { while (composing && Date.now() - composing < 1500) await new Promise(r => setTimeout(r, 150)); return job(); }).catch(failed));
    function keepBoth(mine, id) {
      const n = notes.get(id), copy = { id: newId(), w: 0, h: 0, by: '', ...clone(mine), space, deleted: 0, order: ((n && n.order) ?? 0) + 1e-4 };
      touched = true; store(copy); queue.add(copy.id); toast('A note changed in two places at once. Both versions are kept.');
    }
    function receive(id, raw) {
      const b = base.get(id), n = notes.get(id), rev = raw.rev || 0;
      if (b && rev <= b.rev) return; // Old news
      if (raw.gone) {
        if (n && (!b || !sameText(pick(n), b.data))) { queue.add(id); return; } // Written to since: bring it back
        if (n) dropLocal(id); forget(id); setGone(id, false); return;
      }
      if (gone.has(id)) return; // Erased here, and the server is about to hear about it
      const theirs = pick({ id, ...raw });
      if (!n) { write(id, theirs, { space, ...author(raw) }); setBase(id, theirs, rev); return; }
      const mine = pick(n), m = merge(b && b.data, mine, theirs, live);
      write(id, m.out, author(raw)); setBase(id, theirs, rev);
      if (m.conflict) keepBoth(mine, id);
      if (!same(m.out, theirs)) queue.add(id);
    }
    function first(list) {
      const remote = new Map(list.map(x => [x.id, x.data]));
      for (const [id, b] of [...base]) { const r = remote.get(id); if (!r || (r.rev || 0) < b.rev) forget(id); } // The server started over
      if (!live) { // Copies already sent by file have different ids on each device. Match them instead of doubling them.
        const loose = [...notes.values()].filter(n => here(n) && !remote.has(n.id) && !base.has(n.id) && !n.deleted);
        for (const [id, r] of remote) {
          if (r.gone || r.deleted || r.from || notes.has(id) || gone.has(id)) continue;
          const i = loose.findIndex(n => fingerprint(n) === fingerprint(pick({ id, ...r }))); if (i < 0) continue;
          const n = loose.splice(i, 1)[0]; notes.delete(n.id); try { localStorage.removeItem(KEY + n.id); const past = localStorage.getItem(HISTORY + n.id); if (past) { localStorage.setItem(HISTORY + id, past); localStorage.removeItem(HISTORY + n.id); } } catch {}
          touched = true; n.id = id; store(n);
        }
      }
      for (const [id, r] of remote) receive(id, r);
      for (const n of notes.values()) if (here(n) && (!base.has(n.id) || !same(pick(n), base.get(n.id).data))) queue.add(n.id);
      for (const id of base.keys()) if (!notes.has(id)) setGone(id, true); // Erased while signed out
      for (const n of expired()) if (here(n)) drop(n.id);
      ready = true; dead = '';
    }
    async function send(id) {
      const mark = session, n = notes.get(id), b = base.get(id), me = user.uid, sign = x => live ? { ...x, by: me } : x;
      if (!n) {
        if (!gone.has(id)) return;
        const r = await backend.transact(where(), id, raw => {
          if (!raw || raw.gone) return {};
          if (b && raw.rev > b.rev && !sameText(pick({ id, ...raw }), b.data)) return { back: raw }; // Edited elsewhere: keep it
          return { write: { gone: true, rev: (raw.rev || 0) + 1 } };
        });
        if (mark !== session) return;
        setGone(id, false); forget(id); if (r.back) receive(id, r.back); return;
      }
      if (!here(n) || isEmpty(n) && !b) return;
      const mine = pick(n); if (b && same(mine, b.data)) return;
      const r = await backend.transact(where(), id, raw => {
        const rev = ((raw && raw.rev) || 0) + 1, make = out => ({ out, rev, write: sign({ ...out, rev }) });
        if (!raw) return make(mine);
        if (raw.gone) return b && sameText(mine, b.data) ? { gone: true } : make(mine);
        const theirs = pick({ id, ...raw }), m = merge(b && b.data, mine, theirs, live);
        return same(m.out, theirs) ? { out: theirs, rev: raw.rev || 0, conflict: m.conflict } : { ...make(m.out), conflict: m.conflict };
      });
      if (mark !== session) return;
      const now = notes.get(id);
      if (r.gone) { if (now) dropLocal(id); forget(id); return; }
      setBase(id, r.out, r.rev);
      if (r.conflict) keepBoth(mine, id);
      if (!now) return; // Erased or moved while sending; that is queued separately
      const cur = pick(now), m = merge(mine, cur, r.out, live), out = m.conflict ? cur : m.out; // Keep anything typed while this was on its way
      if (!same(out, cur)) write(id, out);
      if (r.write && live && now.by !== me) { now.by = me; store(now); touched = true; if (open === now) ui.paint(); }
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
      if (queue.size && mark === session) later(live ? 100 : 1200);
    }
    function later(ms) { const at = Date.now() + ms; if (timer && due <= at && live) return; clearTimeout(timer); due = at; timer = setTimeout(() => { timer = 0; run(pump); }, ms); }
    return {
      queue, gone, base, later, here,
      get ready() { return ready; }, get dead() { return dead; }, get idle() { return ready && !queue.size && !gone.size && !busy && !timer; },
      open() {
        const mark = session; ready = false; dead = ''; recall(); if (stop) stop();
        stop = backend.listen(where(), (list, all) => run(async () => {
          if (mark !== session) return;
          if (all) first(list); else for (const x of list) receive(x.id, x.data);
          if (live && all) touched = true;
          redraw(); lastTime = Date.now(); set('ok'); later(0);
        }), e => { if (mark !== session) return; dead = String(e.code || 'error').replace('firestore/', ''); ready = false; if (live && dead === 'permission-denied') { touched = true; redraw(); return; } failed(e); });
      },
      close() { if (stop) stop(); stop = null; ready = false; dead = ''; clearTimeout(timer); timer = 0; },
      changed(id) { queue.add(id); later(live ? 60 : 1200); },
      dropped(id) { if (!base.has(id) && !queue.has(id)) return false; queue.delete(id); setGone(id, true); later(300); return true; }
    };
  }
  const mine = Channel(''), ours = Channel('ours'), both = [mine, ours];
  const forNote = n => n && n.space === 'ours' ? ours : mine;

  function failed(e) {
    if (!user) return;
    const code = String(e && e.code || '').replace('firestore/', '');
    if (code === 'permission-denied') { problem = 'This account isn’t allowed in the database yet. Check the Firebase rules.'; set('error'); return; }
    if (code === 'resource-exhausted') { problem = 'Today’s free limit is used up. Syncing starts again tomorrow.'; set('error'); }
    else if (!navigator.onLine || ['unavailable', 'deadline-exceeded', 'aborted'].includes(code)) set('offline');
    else { problem = 'Syncing hit a problem and will try again.'; set('error'); console.warn('Notebook sync:', e); }
    clearTimeout(retry); retry = setTimeout(wake, 30000);
  }
  function wake() { if (!user) return; if (both.some(c => c.dead && c.dead !== 'permission-denied')) connect(); else for (const c of both) c.later(0); }

  /* ----- The other person ----- */
  const others = () => [...people.entries()].filter(([id]) => user && id !== user.uid);
  const partnerName = () => { const o = others()[0]; return o && o[1].name || 'partner'; };
  const nameOf = id => user && id === user.uid ? 'you' : people.get(id) && people.get(id).name || 'partner';
  function editorOf(id) { const o = others().find(([, p]) => p.editing === id && Date.now() - (p.editingAt || 0) < 150000); return o ? o[1].name || 'Partner' : ''; }
  function savePerson(data) { if (user && backend) backend.save(['people'], user.uid, data).catch(() => {}); }
  function editing(id) {
    clearInterval(beat); if (!id && !editingId) return; editingId = id;
    const say = () => { if (!document.hidden) savePerson({ editing: editingId, editingAt: Date.now() }); }; say(); if (id) beat = setInterval(say, 60000);
  }
  function listenPeople() {
    const mark = session, me = user;
    stopPeople = backend.listen(['people'], (list, all) => {
      if (mark !== session) return;
      for (const x of list) people.set(x.id, x.data);
      if (all && !(people.get(me.uid) || {}).name) savePerson({ name: me.email.split('@')[0].slice(0, 24) });
      touched = true; if (open && ui) ui.paint(); redraw();
    }, () => {});
  }
  function sharingProblem() {
    if (!user) return 'Sign in to share notes inside the app.';
    if (ours.dead === 'permission-denied') return RULES;
    return '';
  }
  async function sendCopy(n) {
    const to = others()[0];
    if (!to) throw new Error('Your partner needs to sign in to Notebook once before you can send notes.');
    if (!navigator.onLine) throw new Error('You’re offline. Try sending again when you’re connected.');
    const now = Date.now(), data = { ...pick(n), pinned: false, order: -now / 1000, created: now, updated: now, deleted: 0, from: user.uid, seen: false, rev: 1 };
    try { await Promise.race([backend.save(['users', to[0], 'notes'], newId(), data), new Promise((_, no) => setTimeout(() => no({ code: 'slow' }), 15000))]); }
    catch (e) { throw new Error(/permission/.test(e.code) ? RULES : e.code === 'slow' ? 'Couldn’t confirm it was sent. Check with your partner before you try again.' : 'That didn’t send. Try again in a moment.'); }
  }

  /* ----- Account ----- */
  function connect() {
    close(); set(navigator.onLine ? 'busy' : 'offline');
    for (const c of both) c.open(); listenPeople();
  }
  function close() { session++; for (const c of both) c.close(); if (stopPeople) stopPeople(); stopPeople = null; people = new Map(); clearTimeout(retry); clearInterval(beat); }
  function wipe() { // Clear this device only. Nothing is erased from the account.
    for (const id of [...notes.keys()]) { notes.delete(id); try { localStorage.removeItem(KEY + id); } catch {} }
    for (const k of Object.keys(localStorage)) if (k.startsWith(BASE) || k.startsWith(GONE) || k.startsWith(HISTORY)) localStorage.removeItem(k);
    localStorage.removeItem(OWNER); render();
  }
  function signedIn(u) {
    const owner = localStorage.getItem(OWNER);
    const go = () => { user = u; try { localStorage.setItem(OWNER, u.uid); } catch {} connect(); touched = true; redraw(); if (sheet.open) panel(); };
    if (owner && owner !== u.uid && notes.size) {
      showSheet('Whose notes are these?', h('p', {}, `This device has notes from a different account. Add them to ${u.email}, or clear them from this device first?`),
        row('plus', 'Add them to this account', '', () => { sheet.close(); go(); }), row('trash', 'Clear them from this device', 'They stay in the other account if they were synced', () => { wipe(); sheet.close(); go(); }),
        h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: () => { sheet.close(); backend.signOut(); } }, 'Cancel')));
      return;
    }
    go();
  }
  const available = () => !!(self.NOTEBOOK_FIREBASE && self.NOTEBOOK_FIREBASE.projectId);
  function start() {
    if (!available()) return;
    addEventListener('compositionstart', () => { composing = Date.now(); }); addEventListener('compositionupdate', () => { composing = Date.now(); });
    addEventListener('compositionend', () => { composing = 0; }); addEventListener('focusout', () => { composing = 0; });
    addEventListener('online', () => setTimeout(wake, 300)); addEventListener('offline', () => { if (user) set('offline'); });
    document.addEventListener('visibilitychange', () => { if (!user) return; if (document.hidden) { if (editingId) savePerson({ editing: '' }); } else { if (editingId) editing(editingId); wake(); } });
    setInterval(() => { if (others().some(([, p]) => p.editing) && !document.hidden) { touched = true; if (open && ui) ui.paint(); redraw(); } }, 60000); // Let "is editing now" run out
    const s = document.createElement('script'); s.src = 'firebase.js';
    s.onerror = () => { problem = 'The sync file didn’t load. Reload to try again.'; set('error'); };
    s.onload = () => {
      backend = self.NotebookBackend(self.NOTEBOOK_FIREBASE);
      backend.onUser(u => { if (u) { if (!user || user.uid !== u.uid) signedIn(u); } else { close(); user = null; set('out'); touched = true; redraw(); } });
    };
    document.head.append(s);
  }

  /* ----- Screens ----- */
  function describe() {
    if (status === 'out') return 'Sign in to sync your devices and share notes';
    if (status === 'busy') return 'Syncing…';
    if (status === 'offline') return 'Waiting for the internet. Your notes are saved here.';
    if (status === 'error') return problem;
    const m = Math.floor((Date.now() - lastTime) / 60000); return m < 1 ? 'Up to date' : `Up to date as of ${new Date(lastTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  function set(s) { status = s; for (const e of document.querySelectorAll('.syncline')) e.textContent = describe(); }
  function menuRow() {
    if (!available()) return null;
    const r = row('sync', 'Sync and sharing', describe(), panel); r.querySelector('small').className = 'syncline'; return r;
  }
  function panel() {
    if (!backend) return toast('Sync is still starting. Try again in a moment.');
    if (!user) return signInSheet();
    const o = others()[0], name = h('input', { id: 'syName', maxLength: 24, autocomplete: 'nickname', value: (people.get(user.uid) || {}).name || user.email.split('@')[0], onchange: () => { const v = name.value.trim(); if (v) { people.set(user.uid, { ...people.get(user.uid), name: v }); savePerson({ name: v }); toast('Name saved.'); } } });
    showSheet('Sync and sharing', h('p', {}, 'Signed in as ' + user.email), h('p', { className: 'syncline', role: 'status' }, describe()),
      h('p', {}, sharingProblem() || (o ? `Sharing with ${partnerName()}.` : 'Your partner hasn’t signed in yet.')),
      h('div', { className: 'form' }, h('label', { htmlFor: 'syName' }, 'Your name, as your partner sees it'), name),
      row('sync', 'Sync now', '', () => connect()),
      row('x', 'Sign out', 'You choose whether notes stay on this device', signOutSheet), closeBtn());
  }
  function signInSheet() {
    const email = h('input', { type: 'email', id: 'syEmail', autocomplete: 'username', required: true }), pass = h('input', { type: 'password', id: 'syPass', autocomplete: 'current-password', required: true });
    const msg = h('p', { className: 'formmsg', role: 'alert' }), go = h('button', { type: 'submit', className: 'primary' }, 'Sign in');
    const say = e => { const c = String(e.code || ''); msg.textContent = /invalid-credential|wrong-password|user-not-found|invalid-email/.test(c) ? 'That email and password don’t match.' : /too-many/.test(c) ? 'Too many tries. Wait a few minutes, then try again.' : /network/.test(c) ? 'Couldn’t reach the internet. Try again when you’re online.' : 'Sign-in didn’t work (' + (c || 'unknown') + ').'; };
    showSheet('Sign in', h('form', { className: 'form', onsubmit: async e => { e.preventDefault(); msg.textContent = ''; go.textContent = 'Signing in…'; try { await backend.signIn(email.value.trim(), pass.value); } catch (x) { say(x); go.textContent = 'Sign in'; } } },
      h('label', { htmlFor: 'syEmail' }, 'Email'), email, h('label', { htmlFor: 'syPass' }, 'Password'), pass, msg,
      h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: async () => { if (!email.value.trim()) { msg.textContent = 'Type your email first.'; return email.focus(); } try { await backend.reset(email.value.trim()); msg.textContent = 'If that account exists, a reset email is on its way.'; } catch (x) { say(x); } } }, 'Forgot password'), go)));
    email.focus();
  }
  function signOutSheet() {
    const waiting = [...notes.values()].some(n => !isEmpty(n) && !(forNote(n).base.get(n.id) && same(pick(n), forNote(n).base.get(n.id).data))) || both.some(c => c.gone.size);
    const leave = async clear => { sheet.close(); editing(''); close(); await backend.signOut(); if (clear) wipe(); };
    showSheet('Sign out?', h('p', {}, waiting ? 'Some changes haven’t synced yet, so notes have to stay on this device for now.' : 'Your notes stay in your account either way.'),
      row('check', 'Keep notes on this device', '', () => leave(false)), waiting ? null : row('trash', 'Remove notes from this device', 'Good for a shared or borrowed computer', () => leave(true), 'danger'),
      h('div', { className: 'acts' }, h('button', { type: 'button', className: 'icon', onclick: panel }, 'Cancel')));
  }
  return {
    start, menuRow, panel, merge, partnerName, nameOf, editorOf, editing, sharingProblem, sendCopy,
    changed(id) { if (user) forNote(notes.get(id)).changed(id); },
    dropped(id) { if (user) mine.dropped(id) || ours.dropped(id); },
    get available() { return available(); }, get on() { return !!user; }, get idle() { return both.every(c => c.idle || c.dead === 'permission-denied'); }
  };
})();
