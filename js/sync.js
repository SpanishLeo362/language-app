/* Hablo sync (v2): keeps progress the same on all of Leonidas's devices.
   Only progress goes online (XP days, review cards, lessons done, mistakes,
   freezes, daily goal / speed / sound). Lesson packs never leave the device.

   How it works
   - Each device keeps working from its own IndexedDB, online or offline.
   - In the cloud each device has one document: users/{uid}/devices/{deviceId}.
     A device only ever writes its own document and reads all of them.
   - A device's document holds
       base: its progress at the moment it joined sync (merged with the others
             by taking the higher value, as Backup/Restore does), and
       own:  everything it has added since (summed with the others), so XP
             earned on two devices on the same day adds up.
     Review cards: the most recent review wins. Lessons done: best score kept.
     Mistakes and settings: the latest change wins.
   - Changes made since the last sync are found by comparing the progress with
     a snapshot taken right after the last sync (S.P.sync.snap). */
'use strict';

const Sync = (() => {
  const CFG = window.HABLO_SYNC_CONFIG || null;
  const SYNC_SETTINGS = ['dailyGoal', 'rate', 'sound', 'plan', 'remind', 'verbTenses']; // voices differ per device
  const FIELDS = ['xp', 'lessons', 'reviews', 'correct', 'total'];
  const st = { phase: 'off', email: '', error: '' }; // off | loading | signedout | syncing | ok | error
  let fb = null, auth = null, db = null, user = null;
  const ERASE_DOC = '_erase'; let erasing = false;
  let running = null, again = false, timer = null, applying = false, lastUpload = '';
  let readyRes; const readyP = new Promise((r) => { readyRes = r; });
  const clone = (o) => JSON.parse(JSON.stringify(o == null ? null : o));
  const enabled = () => !!(CFG && CFG.apiKey && CFG.projectId);

  /* ---------- merge helpers (pure) ---------- */
  const emptyRec = () => ({ xp: 0, lessons: 0, reviews: 0, correct: 0, total: 0, skills: {} });
  function maxRec(a, b) {
    if (!a) return clone(b);
    const o = clone(a);
    FIELDS.forEach((k) => { o[k] = Math.max(o[k] || 0, b[k] || 0); });
    if (b.frozen) o.frozen = true;
    o.skills = o.skills || {};
    for (const [k, v] of Object.entries(b.skills || {})) { const s = o.skills[k] || [0, 0]; o.skills[k] = [Math.max(s[0], v[0]), Math.max(s[1], v[1])]; }
    return o;
  }
  function addRec(a, b) {
    const o = a ? clone(a) : emptyRec();
    FIELDS.forEach((k) => { o[k] = (o[k] || 0) + (b[k] || 0); });
    if (b.frozen) o.frozen = true;
    o.skills = o.skills || {};
    for (const [k, v] of Object.entries(b.skills || {})) { const s = o.skills[k] || [0, 0]; o.skills[k] = [s[0] + v[0], s[1] + v[1]]; }
    return o;
  }
  function diffRec(cur, old) {
    old = old || emptyRec();
    const d = emptyRec(); let any = false;
    FIELDS.forEach((k) => { d[k] = (cur[k] || 0) - (old[k] || 0); if (d[k]) any = true; });
    if (cur.frozen && !old.frozen) { d.frozen = true; any = true; }
    for (const [k, v] of Object.entries(cur.skills || {})) {
      const s = (old.skills || {})[k] || [0, 0];
      if (v[0] !== s[0] || v[1] !== s[1]) { d.skills[k] = [v[0] - s[0], v[1] - s[1]]; any = true; }
    }
    return any ? d : null;
  }
  /* 'first' = the day a lesson was first finished (since 1.3.0); the earliest one wins. */
  function keepFirst(o, a, b) { const f = [a.first, b.first].filter(Boolean).sort()[0]; if (f) o.first = f; return o; }
  const pickSettings = (s) => { const o = {}; SYNC_SETTINGS.forEach((k) => { o[k] = s[k]; }); return o; };
  function snapOf(P) { return { days: clone(P.days), freezes: P.freezes, mistakes: clone(P.mistakes), settings: clone(pickSettings(P.settings)) }; }

  /* Fold changes made on this device since the last sync into sy.own. */
  function recordLocalChanges(P, now) {
    const sy = P.sync; const snap = sy.snap; const own = sy.own;
    for (const [d, r] of Object.entries(P.days)) {
      const dr = diffRec(r, snap.days[d]);
      if (dr) own.days[d] = addRec(own.days[d], dr);
    }
    own.freezes += (P.freezes || 0) - (snap.freezes || 0);
    for (const k of Object.keys(P.mistakes)) if (JSON.stringify(P.mistakes[k]) !== JSON.stringify(snap.mistakes[k])) own.mistakeOps[k] = { t: now, v: P.mistakes[k] };
    for (const k of Object.keys(snap.mistakes)) if (!P.mistakes[k]) own.mistakeOps[k] = { t: now, v: null };
    const s = pickSettings(P.settings);
    if (JSON.stringify(s) !== JSON.stringify(snap.settings)) own.settings = { t: now, v: clone(s) };
  }

  /* Combine all device documents into one progress. docs = [{base, own, cards, lessonsDone, freezeCheckedUntil}] */
  function combine(docs, maxFreezes) {
    const days = {};
    docs.forEach((x) => { for (const [d, r] of Object.entries(x.base.days || {})) days[d] = maxRec(days[d], r); });
    docs.forEach((x) => { for (const [d, r] of Object.entries(x.own.days || {})) days[d] = addRec(days[d], r); });
    for (const r of Object.values(days)) FIELDS.forEach((k) => { if (r[k] < 0) r[k] = 0; });
    const fz = Math.max(0, ...docs.map((x) => x.base.freezes || 0)) + docs.reduce((a, x) => a + (x.own.freezes || 0), 0);
    const mistakes = {};
    docs.forEach((x) => Object.assign(mistakes, x.base.mistakes || {}));
    const ops = []; docs.forEach((x) => { for (const [k, o] of Object.entries(x.own.mistakeOps || {})) ops.push([k, o]); });
    ops.sort((a, b) => (a[1].t < b[1].t ? -1 : a[1].t > b[1].t ? 1 : 0));
    ops.forEach(([k, o]) => { if (o.v) mistakes[k] = o.v; else delete mistakes[k]; });
    let settings = null;
    docs.forEach((x) => { if (x.own.settings && (!settings || x.own.settings.t > settings.t)) settings = x.own.settings; });
    const cards = {};
    docs.forEach((x) => { for (const [id, c] of Object.entries(x.cards || {})) { const o = cards[id]; if (!o || (c.last || '') > (o.last || '')) cards[id] = c; } });
    const lessonsDone = {};
    docs.forEach((x) => { for (const [id, l] of Object.entries(x.lessonsDone || {})) {
      const o = lessonsDone[id];
      lessonsDone[id] = o ? keepFirst({ bestAcc: Math.max(o.bestAcc || 0, l.bestAcc || 0), times: Math.max(o.times || 0, l.times || 0), last: ((o.last || '') > (l.last || '') ? o.last : l.last) }, o, l) : l;
    } });
    let fcu = null; docs.forEach((x) => { if (x.freezeCheckedUntil && (!fcu || x.freezeCheckedUntil > fcu)) fcu = x.freezeCheckedUntil; });
    return { days, freezes: Math.max(0, Math.min(maxFreezes, fz)), mistakes, settings, cards, lessonsDone, freezeCheckedUntil: fcu };
  }

  function join(P) {
    const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
    P.sync = {
      deviceId: id, joined: new Date().toISOString(), last: null,
      base: { days: clone(P.days), freezes: P.freezes, mistakes: clone(P.mistakes) },
      own: { days: {}, freezes: 0, mistakeOps: {}, settings: null },
      snap: snapOf(P)
    };
  }
  const myDoc = (P) => ({ base: P.sync.base, own: P.sync.own, cards: P.cards, lessonsDone: P.lessonsDone, freezeCheckedUntil: P.freezeCheckedUntil });

  /* ---------- storage format: gzip JSON as Firestore bytes ---------- */
  async function pack(obj) {
    const txt = JSON.stringify(obj);
    if (typeof CompressionStream === 'undefined') return { json: txt };
    const buf = await new Response(new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    return { gz: fb.Bytes.fromUint8Array(new Uint8Array(buf)) };
  }
  async function unpack(d) {
    if (d.json) return JSON.parse(d.json);
    const u8 = d.gz.toUint8Array();
    return JSON.parse(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  }
  const deviceName = () => (/Android|iPhone|iPad/i.test(navigator.userAgent) ? 'phone' : 'computer');

  /* ---------- the sync itself ---------- */
  async function runSync() {
    if (!user || !db || erasing) return false;
    if (typeof SES !== 'undefined' && SES) { again = true; return false; } // never during a lesson
    if (!navigator.onLine) { st.phase = 'offline'; refresh(); return false; }
    st.phase = 'syncing'; st.error = ''; refresh();
    try {
      const col = fb.collection(db, 'users', user.uid, 'devices');
      const snapList = await fb.getDocs(col);
      const remote = [];
      const mark = snapList.docs.filter((d) => d.id === ERASE_DOC).map((d) => d.data().id)[0] || null;
      if (mark && S.P.eraseId !== mark) {
        // Everything was erased from another device since this one last synced: start clean here too.
        // A device that never joined sync has nothing old to lose and simply joins.
        if (S.P.sync && !(typeof SES !== 'undefined' && SES)) { await wipeDevice(mark, 'other'); return true; }
        if (!S.P.sync) S.P.eraseId = mark; else { again = true; st.phase = 'ok'; refresh(); return false; }
      }
      for (const d of snapList.docs) {
        if (d.id === ERASE_DOC || (S.P.sync && d.id === S.P.sync.deviceId)) continue;
        const x = d.data();
        if (x.erased || (mark && x.erase !== mark)) continue; // progress from before "Erase everything"
        try { remote.push(await unpack(x)); } catch (e) { console.warn('Hablo sync: skipped unreadable device data', d.id, e); }
      }
      if (typeof SES !== 'undefined' && SES) { again = true; st.phase = 'ok'; refresh(); return false; }
      // From here to the upload snapshot nothing awaits, so no change can slip in between.
      const P = S.P; const stamp = new Date().toISOString();
      const first = !P.sync;
      if (first) join(P); else recordLocalChanges(P, stamp);
      const before = JSON.stringify([P.days, P.freezes, P.cards, P.lessonsDone, P.mistakes, pickSettings(P.settings)]);
      const m = combine([myDoc(P)].concat(remote), typeof MAX_FREEZES === 'number' ? MAX_FREEZES : 2);
      P.days = m.days; P.freezes = m.freezes; P.mistakes = m.mistakes; P.cards = m.cards; P.lessonsDone = m.lessonsDone;
      if (m.freezeCheckedUntil) P.freezeCheckedUntil = m.freezeCheckedUntil;
      if (m.settings) Object.assign(P.settings, clone(m.settings.v));
      P.sync.snap = snapOf(P);
      const changed = before !== JSON.stringify([P.days, P.freezes, P.cards, P.lessonsDone, P.mistakes, pickSettings(P.settings)]);
      const payloadObj = myDoc(P);
      const payloadTxt = JSON.stringify(payloadObj);
      applying = true; try { await save(true); } finally { applying = false; }
      if (payloadTxt !== lastUpload) {
        const body = await pack(payloadObj);
        await fb.setDoc(fb.doc(db, 'users', user.uid, 'devices', P.sync.deviceId), Object.assign({ v: 1, name: deviceName(), app: APP_VERSION, updatedAt: stamp, erase: P.eraseId || null }, body));
        lastUpload = payloadTxt;
      }
      P.sync.last = stamp;
      applying = true; try { await save(true); } finally { applying = false; }
      st.phase = 'ok'; refresh(changed);
      if (window.Plan) Plan.synced();
      if (first && remote.length) toast('🔄 Synced: progress from your other device has been combined with this one.', 4500);
      return changed;
    } catch (e) {
      st.phase = 'error'; st.error = plainError(e); refresh();
      return false;
    }
  }

  /* ---------- "Erase everything" (since 1.11.0), see docs/SYNC.md ---------- */
  async function wipeDevice(eraseId, why) {
    erasing = true;
    clearTimeout(timer);
    const old = S.P; const keep = clone(old.settings);
    keep.plan = { week: (keep.plan && keep.plan.week) || 7 }; delete keep.verbTenses; // the targets go, times and voices stay
    const P = freshProgress(); P.lang = old.lang; P.settings = Object.assign(P.settings, keep);
    if (eraseId) {
      P.eraseId = eraseId;
      if (old.sync) { join(P); P.sync.deviceId = old.sync.deviceId; } // same device, so its reminders keep working
    }
    clearTimeout(saveTimer); S.P = P; // first, so that no late save can write the old progress back
    try { await DB.eraseAll(P); } catch (e) { S.P = old; erasing = false; throw e; }
    S.packs = []; S.listen = {}; S.stories = {}; S.grammar = {}; S.tests = {};
    try { localStorage.removeItem('hablo-plan-hint'); sessionStorage.setItem('hablo-erased', why); } catch (e) { /* only the message is lost */ }
    location.reload();
    await new Promise(() => {}); // the page is going away: nothing may run after this
  }
  /* Everywhere when signed in (the online copy first, then this device; the others
     follow when they next sync). Not signed in: this device only. */
  async function eraseEverything() {
    if (!user || !db) { await wipeDevice(S.P.eraseId || null, 'local'); return; }
    if (running) await running;
    erasing = true;
    try {
      const col = fb.collection(db, 'users', user.uid, 'devices');
      const list = await fb.getDocs(col);
      const id = String(Date.now()) + Math.random().toString(36).slice(2);
      const at = new Date().toISOString();
      const put = (docId, data) => fb.setDoc(fb.doc(db, 'users', user.uid, 'devices', docId), data);
      await put(ERASE_DOC, { v: 1, id, at });
      // From here on older copies are ignored everywhere; blanking them removes the data itself.
      for (const d of list.docs) if (d.id !== ERASE_DOC) { try { await put(d.id, { v: 1, erased: true, updatedAt: at }); } catch (e) { console.warn('Hablo erase: could not blank', d.id, e); } }
      await wipeDevice(id, 'all');
    } catch (e) { erasing = false; throw new Error(plainError(e)); }
  }
  function now() {
    if (!running) running = runSync().finally(() => { running = null; if (again) { again = false; soon(1500); } });
    return running;
  }
  function soon(ms = 4000) {
    if (!user || applying) return;
    clearTimeout(timer); timer = setTimeout(() => { if (typeof SES !== 'undefined' && SES) { again = true; return; } now(); }, ms);
  }
  function refresh(dataChanged) {
    if (typeof S === 'undefined' || (typeof SES !== 'undefined' && SES)) return;
    if (dataChanged) { if (typeof buildIndex === 'function') buildIndex(); render(); return; }
    const el = document.getElementById('syncStatus'); if (el) el.innerHTML = statusHtml();
  }
  function plainError(e) {
    const c = (e && e.code) || '';
    if (/unauthorized-domain/.test(c)) return 'This web address is not yet allowed in your Firebase project (setup guide, "Authorized domains").';
    if (/popup-closed|cancelled-popup|user-cancelled/.test(c)) return 'Sign-in was closed before it finished.';
    if (/network|unavailable|deadline/.test(c)) return 'No connection to the sync service. It will try again later.';
    if (/permission-denied/.test(c)) return 'The sync service refused access. Check the security rules step in the setup guide.';
    if (/operation-not-allowed/.test(c)) return 'Google sign-in is not switched on in your Firebase project (setup guide, "Sign-in method").';
    return 'Sync problem: ' + ((e && (e.code || e.message)) || e);
  }

  /* ---------- sign-in ---------- */
  async function load() {
    if (fb) return;
    fb = await import('./vendor/firebase.js');
    const app = fb.initializeApp(CFG);
    auth = fb.getAuth(app); db = fb.getFirestore(app);
    if (CFG.emulator) { fb.connectAuthEmulator(auth, CFG.emulator.auth, { disableWarnings: true }); fb.connectFirestoreEmulator(db, CFG.emulator.host, CFG.emulator.port); }
  }
  async function init() {
    if (!enabled()) { readyRes(); return; }
    st.phase = 'loading';
    try { await load(); } catch (e) { st.phase = 'error'; st.error = 'The sync part of the app could not load (offline?). It will load next time.'; readyRes(); return; }
    fb.getRedirectResult(auth).catch((e) => { st.phase = 'error'; st.error = plainError(e); refresh(); });
    let firstCall = true;
    fb.onAuthStateChanged(auth, async (u) => {
      user = u; st.email = u ? (u.email || '') : '';
      if (typeof SES !== 'undefined' && !SES && S.tab === 'settings') render(); // swap the sign-in / sign-out buttons
      if (!u) { st.phase = 'signedout'; refresh(); if (firstCall) { firstCall = false; readyRes(); } return; }
      await now();
      if (firstCall) { firstCall = false; readyRes(); }
    });
    window.addEventListener('online', () => soon(1000));
    setInterval(() => { if (document.visibilityState === 'visible') soon(10); }, 3 * 60 * 1000);
  }
  async function signIn() {
    try {
      await load();
      const prov = new fb.GoogleAuthProvider(); prov.setCustomParameters({ prompt: 'select_account' });
      await fb.signInWithPopup(auth, prov);
    } catch (e) {
      if (e && /popup-blocked|operation-not-supported/.test(e.code || '')) return fb.signInWithRedirect(auth, new fb.GoogleAuthProvider());
      st.phase = 'error'; st.error = plainError(e); refresh();
    }
  }
  async function signOutNow() { if (auth) await fb.signOut(auth); lastUpload = ''; }

  /* ---------- Settings card ---------- */
  function ago(iso) {
    if (!iso) return 'never';
    const s = Math.round((Date.now() - new Date(iso)) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(iso).toLocaleString();
  }
  function statusHtml() {
    const last = S.P.sync && S.P.sync.last;
    switch (st.phase) {
      case 'loading': return '<span class="muted">Starting…</span>';
      case 'signedout': return '<span class="muted">Not signed in on this device.</span>';
      case 'syncing': return '<span class="muted">Syncing…</span>';
      case 'offline': return `<span class="muted">Offline. Your progress is safe on this device and will sync when you are back online. Last synced: ${ago(last)}.</span>`;
      case 'error': return `<span class="accent-warn">${esc(st.error)}</span>`;
      default: return `<span class="muted">✅ Synced ${ago(last)}.</span>`;
    }
  }
  function cardHtml() {
    if (!enabled()) return '';
    const inn = !!user;
    return `<div class="card"><h3>🔄 Sync between your devices</h3>
      <p class="small muted">${inn ? `Signed in as <b>${esc(st.email)}</b>. Your progress stays the same on your phone and computer by itself.` : 'Sign in with the same Google account on your phone and computer, once, and your progress stays the same on both by itself. Lesson packs are not synced: import each pack on both devices.'}</p>
      <p class="small" id="syncStatus">${statusHtml()}</p>
      <div class="row wrap">${st.phase === 'loading' ? '' : inn ? '<button class="btn" id="syncNow">Sync now</button><button class="btn ghost" id="syncOut">Sign out</button>' : '<button class="btn" id="syncIn">Sign in with Google</button>'}</div></div>`;
  }
  function wire() {
    const a = document.getElementById('syncIn'); if (a) a.onclick = () => signIn();
    const b = document.getElementById('syncNow'); if (b) b.onclick = () => now();
    const c = document.getElementById('syncOut'); if (c) c.onclick = async () => {
      const ok = await modal('Sign out of sync?', '<p>Your progress stays on this device, but it will no longer sync until you sign in again.</p>', [{ label: 'Cancel', cls: 'ghost' }, { label: 'Sign out', value: true }]);
      if (ok) { await signOutNow(); render(); }
    };
  }

  /* ---------- reminders (js/plan.js): small documents under users/{uid}/remind ---------- */
  async function remindWrite(id, data) {
    if (!user || !db) throw new Error('not signed in');
    await fb.setDoc(fb.doc(db, 'users', user.uid, 'remind', id), data, { merge: true });
  }
  async function remindRead() {
    if (!user || !db) throw new Error('not signed in');
    const out = {};
    (await fb.getDocs(fb.collection(db, 'users', user.uid, 'remind'))).docs.forEach((d) => { out[d.id] = d.data(); });
    return out;
  }

  return {
    init, now, soon, eraseEverything, cardHtml, wire, enabled, remindWrite, remindRead,
    deviceId: () => (S.P.sync && S.P.sync.deviceId) || null,
    active: () => !!user,
    ready: (ms) => Promise.race([readyP, new Promise((r) => setTimeout(r, ms))]),
    _combine: combine, _recordLocalChanges: recordLocalChanges, _join: join,
    _testSignIn: async (sub, email) => {
      if (!CFG || !CFG.emulator) throw new Error('test sign-in only with the emulator');
      await load();
      return fb.signInWithCredential(auth, fb.GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true })));
    }
  };
})();
window.Sync = Sync;
