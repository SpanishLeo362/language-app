/* Hablo catch-up plan and reminders (since 1.3.0).

   Catch-up plan: for each course Leonidas picks a section to finish and a date.
   Hablo counts the lessons left up to and including that section, spreads them
   over the practice days left, and shows today's share on the Learn tab.
   Settings live in S.P.settings.plan = { week: 7, es: { unit, section, date, start, startLeft }, fr: … }
   and S.P.settings.remind = { morning: 'HH:MM', evening: 'HH:MM' } (both synced).

   Reminders: a device that switches them on subscribes to Web Push and stores
   the subscription in Firestore (users/{uid}/remind/state). Every device writes
   a short status there (lessons left, last day practised, streak). A timed job
   on GitHub (.github/workflows/reminders.yml, tools/reminders/) reads it and
   sends the daily reminder and, only on days without practice, the evening nudge.
   The push keys are made by the app itself and kept in the same owner-only document.
   No book text and no lesson content ever goes there. */
'use strict';

const Plan = (() => {
  const MAX_PER_DAY = 5;      // above this the date is called unrealistic
  const REAL_PACE = 4;        // pace used to suggest a realistic date
  const STALE_HOURS = 26;     // reminder service silent for longer = warn
  const LS_ON = 'hablo-remind';

  const cfg = () => { const p = S.P.settings.plan = S.P.settings.plan || { week: 7 }; if (!p.week) p.week = 7; return p; };
  const times = () => { const r = S.P.settings.remind = S.P.settings.remind || {}; r.morning = r.morning || '15:00'; r.evening = r.evening || '18:30'; return r; };

  /* ---------- the maths ---------- */
  function practiceDays(from, to, week) { // calendar days from..to inclusive, scaled to practice days a week
    const n = daysBetween(from, to) + 1;
    if (n <= 0) return 0;
    return Math.max(1, Math.round((n * week) / 7));
  }
  function langPacks(lang) {
    return S.packs.filter((p) => p.language && p.language.target === lang).sort((a, b) => (a.unit.order - b.unit.order) || a.packId.localeCompare(b.packId));
  }
  function targetLessons(lang, unit) {
    const out = [];
    for (const p of langPacks(lang)) if (p.unit.order <= unit) for (const L of p.lessons) out.push(L.id);
    return out;
  }
  function doneToday(ld, t) { return ld.first ? ld.first === t : (ld.last === t && ld.times === 1); }
  function leftCounts(lang, c, t = today()) {
    const ids = targetLessons(lang, c.unit);
    let done = 0, todayN = 0;
    for (const id of ids) { const ld = S.P.lessonsDone[id]; if (ld) { done++; if (doneToday(ld, t)) todayN++; } }
    return { total: ids.length, left: ids.length - done, leftStart: ids.length - done + todayN, todayN };
  }
  function fmtDate(ds) { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: (y !== new Date().getFullYear() ? 'numeric' : undefined) }); }

  /* Everything the home card needs for one course, or null if no target. */
  function status(lang) {
    const p = cfg(); const c = p[lang];
    if (!c || !c.unit || !c.date) return null;
    const t = today();
    const n = leftCounts(lang, c, t);
    const base = { lang, c, label: `section ${c.section}`, by: fmtDate(c.date), total: n.total, left: n.left, todayDone: n.todayN };
    if (!n.total) return Object.assign(base, { state: 'nopacks' });
    if (n.left <= 0) return Object.assign(base, { state: 'reached' });
    const pdl = practiceDays(t, c.date, p.week);
    if (pdl <= 0) return Object.assign(base, { state: 'passed' });
    const target = Math.ceil(n.leftStart / pdl);
    let behind = 0;
    if (c.start && c.startLeft != null && c.start < t) {
      const p0 = practiceDays(c.start, c.date, p.week);
      const elapsed = Math.max(0, p0 - pdl);
      const expectedLeft = c.startLeft - (c.startLeft * elapsed) / Math.max(1, p0);
      behind = Math.max(0, Math.round(n.leftStart - expectedLeft));
    }
    const real = target > MAX_PER_DAY ? addDays(t, Math.ceil((n.leftStart / REAL_PACE) * (7 / p.week)) - 1) : null;
    return Object.assign(base, { state: real ? 'tooMuch' : (behind > 0 ? 'behind' : 'ontrack'), target, behind, real, realBy: real && fmtDate(real), pdl });
  }
  function anyDue() { const t = today(); return Object.values(S.P.cards).some((c) => c.due <= t) || Object.values(S.P.mistakes || {}).some((m) => m.okDay !== t); }

  /* ---------- Learn tab card ---------- */
  function homeHtml() {
    const p = cfg();
    const langs = Object.keys(LANGS).filter((k) => p[k] && p[k].unit);
    if (!langs.length) {
      if (localStorage.getItem('hablo-plan-hint') === 'off') return '';
      return `<div class="card plan-card plan-empty">${Look.icon('target')}<div class="grow"><b>Behind in the book?</b><div class="small muted">Pick a finish date and Hablo works out how much to do each day.</div></div><button class="btn small" id="planSet">Set a date</button><button class="x" id="planHide" aria-label="Hide">✕</button></div>`;
    }
    const rows = langs.map((k) => status(k)).filter(Boolean).map((s) => {
      const L = LANGS[s.lang];
      let line, chip;
      if (s.state === 'reached') { line = `Finished up to ${esc(s.label)}. Well done!`; chip = '<span class="pchip ok">Target reached</span>'; }
      else if (s.state === 'passed') { line = `${s.left} lesson${s.left > 1 ? 's' : ''} left; the date (${esc(s.by)}) has passed.`; chip = '<span class="pchip warn">Pick a new date</span>'; }
      else if (s.state === 'nopacks') { line = 'The lesson packs for this target are not on this device.'; chip = ''; }
      else {
        const rem = Math.max(0, s.target - s.todayDone);
        line = rem ? `Today: <b>${rem}</b> more lesson${rem > 1 ? 's' : ''} (${s.todayDone}/${s.target} done)` : `Today's ${s.target} lesson${s.target > 1 ? 's' : ''} done ✓`;
        line += `<br><span class="small muted">${s.left} left up to ${esc(s.label)} by ${esc(s.by)}</span>`;
        chip = s.state === 'tooMuch' ? `<span class="pchip warn">Too tight: about ${esc(s.realBy)} at ${REAL_PACE} a day</span>`
          : s.state === 'behind' ? `<span class="pchip behind">Behind by ${s.behind} lesson${s.behind > 1 ? 's' : ''}</span>`
            : '<span class="pchip ok">On track</span>';
      }
      const pct = s.state === 'ontrack' || s.state === 'behind' || s.state === 'tooMuch' ? Math.min(1, s.todayDone / s.target) : (s.state === 'reached' ? 1 : 0);
      return `<button class="plan-row" data-plang="${s.lang}"><span class="lang-code">${esc(s.lang.toUpperCase())}</span><span class="grow"><b>${esc(L ? L.name : s.lang)}</b> ${chip}<span class="pline">${line}</span><span class="bar"><i style="width:${pct * 100}%"></i></span></span></button>`;
    }).join('');
    const rv = (S.P.days[today()] || {}).reviews > 0;
    const review = anyDue() || rv ? `<div class="plan-review small">${Look.icon('review')} ${rv ? 'Today\'s review done ✓' : 'Plus one review session today'}</div>` : '';
    return `<div class="card plan-card"><h3>${Look.icon('target')} Catch-up plan</h3>${rows}${review}</div>`;
  }
  function wireHome(v) {
    const a = $('#planSet', v); if (a) a.onclick = () => { S.tab = 'settings'; render(); setTimeout(() => { const c = $('#planCard'); if (c) c.scrollIntoView({ behavior: 'smooth' }); }, 50); };
    const h = $('#planHide', v); if (h) h.onclick = () => { localStorage.setItem('hablo-plan-hint', 'off'); render(); };
    $$('[data-plang]', v).forEach((b) => b.onclick = () => {
      if (b.dataset.plang !== S.P.lang) { S.P.lang = b.dataset.plang; save(); buildIndex(); render(); }
      else { const n = nextLesson(); if (n) lessonSheet(n); }
    });
  }

  /* ---------- Settings: plan card ---------- */
  function settingsHtml() {
    const p = cfg(); const r = times();
    const courses = Object.keys(LANGS).filter((k) => langPacks(k).length || p[k]);
    const rows = courses.map((k) => {
      const c = p[k] || {};
      const opts = langPacks(k).map((pk) => `<option value="${pk.unit.order}|${esc(pk.source.section)}" ${c.unit === pk.unit.order ? 'selected' : ''}>Section ${esc(pk.source.section)} · ${esc(pk.unit.title)}</option>`).join('');
      return `<div class="plan-set" data-pl="${k}"><b>${esc(LANGS[k].name)}</b>
        <div class="set-row"><span class="lbl">Finish up to and including</span><select data-f="unit"><option value="">No target</option>${opts}</select></div>
        <div class="set-row"><span class="lbl">By</span><input type="date" data-f="date" value="${esc(c.date || '')}" min="${today()}"></div></div>`;
    }).join('');
    return `<div class="card" id="planCard"><h3>${Look.icon('target')} Catch-up plan</h3>
      <p class="small muted">Choose where you want to be and by when. The Learn tab then shows how many lessons to do each day. Missed days are spread over the days left.</p>
      ${rows || '<p class="muted">Import a lesson pack first.</p>'}
      <div class="set-row"><span class="lbl">Days a week I practise</span><div class="seg">${[7, 6, 5].map((w) => `<button data-week="${w}" class="${p.week === w ? 'on' : ''}">${w}</button>`).join('')}</div></div>
      <button class="btn block" id="planSave">Save plan</button></div>
      ${remindHtml(r)}`;
  }
  function wireSettings(v) {
    $$('[data-week]', v).forEach((b) => b.onclick = () => { cfg().week = +b.dataset.week; save(); render(); });
    const sv = $('#planSave', v);
    if (sv) sv.onclick = () => {
      const p = cfg(); let bad = '';
      $$('[data-pl]', v).forEach((box) => {
        const k = box.dataset.pl;
        const u = $('[data-f="unit"]', box).value; const d = $('[data-f="date"]', box).value;
        if (!u) { delete p[k]; return; }
        if (!d) { bad = `Pick a date for ${LANGS[k].name}.`; return; }
        if (d < today()) { bad = `The ${LANGS[k].name} date is in the past.`; return; }
        const [unit, section] = [+u.split('|')[0], u.split('|').slice(1).join('|')];
        const old = p[k] || {};
        const c = { unit, section, date: d };
        if (old.unit === unit && old.date === d && old.start) { c.start = old.start; c.startLeft = old.startLeft; }
        else { c.start = today(); c.startLeft = leftCounts(k, c).leftStart; }
        p[k] = c;
      });
      if (bad) return toast(bad, 3500);
      save(); toast('Plan saved. See the Learn tab for today\'s target.'); render();
    };
    wireRemind(v);
  }

  /* ---------- reminders ---------- */
  const R = { busy: false, info: null, err: '' };
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const onHere = () => localStorage.getItem(LS_ON) === 'on';
  function ago(iso) {
    const h = (Date.now() - new Date(iso)) / 3600000;
    return h < 1 ? Math.max(1, Math.round(h * 60)) + ' min ago' : h < 48 ? Math.round(h) + ' h ago' : new Date(iso).toLocaleString();
  }
  function remindHtml(r) {
    const signed = window.Sync && Sync.active();
    let state;
    if (!supported()) state = '<span class="accent-warn">This browser cannot show reminders.</span>';
    else if (!signed) state = '<span class="muted">Sign in to sync (above) first; reminders use the same account.</span>';
    else if (Notification.permission === 'denied') state = '<span class="accent-warn">Notifications are blocked for Hablo. Allow them in the phone\'s settings (Apps → Chrome → Notifications, or long-press the Hablo icon → App info → Notifications), then try again.</span>';
    else if (onHere()) state = '✅ <b>On for this device.</b>';
    else state = '<span class="muted">Off on this device.</span>';
    const sent = R.info && R.info.sent;
    let svc = '';
    if (signed && onHere()) {
      if (!sent || !sent.lastRun) svc = '<p class="small muted">Waiting for the reminder service\'s first check (set-up step on GitHub). It checks every 15–30 minutes.</p>';
      else if ((Date.now() - new Date(sent.lastRun)) / 3600000 > STALE_HOURS) svc = `<p class="small accent-warn">The reminder service has not checked in since ${ago(sent.lastRun)}. Reminders may have stopped: tell Claude.</p>`;
      else svc = `<p class="small muted">Reminder service last checked ${ago(sent.lastRun)}.${sent.lastError ? ` <span class="accent-warn">Last problem: ${esc(sent.lastError)}</span>` : ''}</p>`;
    }
    return `<div class="card" id="remindCard"><h3>${Look.icon('bell')} Reminders</h3>
      <p class="small muted">A daily reminder with today's target, and an evening nudge only on days you have not practised yet. They arrive even when Hablo is closed, usually within half an hour of the time set.</p>
      <div class="set-row"><span class="lbl">Daily reminder</span><input type="time" id="rmMorning" value="${esc(r.morning)}"></div>
      <div class="set-row"><span class="lbl">Evening nudge (only if not practised)</span><input type="time" id="rmEvening" value="${esc(r.evening)}"></div>
      <p class="small" id="rmState">${state}${R.err ? `<br><span class="accent-warn">${esc(R.err)}</span>` : ''}</p>${svc}
      <div class="row wrap">${signed && supported() ? (onHere() ? '<button class="btn" id="rmTest">Send a test reminder</button><button class="btn ghost" id="rmOff">Turn off on this device</button>' : '<button class="btn" id="rmOn">Turn on reminders on this device</button>') : ''}</div></div>`;
  }
  function wireRemind(v) {
    const m = $('#rmMorning', v), e = $('#rmEvening', v);
    const setT = () => { const r = times(); if (m.value) r.morning = m.value; if (e.value) r.evening = e.value; save(); toast('Reminder times saved.'); };
    if (m) m.onchange = setT; if (e) e.onchange = setT;
    const on = $('#rmOn', v); if (on) on.onclick = () => turnOn();
    const off = $('#rmOff', v); if (off) off.onclick = () => turnOff();
    const ts = $('#rmTest', v); if (ts) ts.onclick = () => test();
    if (window.Sync && Sync.active() && !R.loading && (!R.info || Date.now() - R.infoAt > 60000)) {
      R.loading = true;
      Sync.remindRead().then((x) => { R.info = x; R.infoAt = Date.now(); }).catch(() => {}).finally(() => { R.loading = false; if (S.tab === 'settings' && !SES) { const c = $('#remindCard'); if (c) { c.outerHTML = remindHtml(times()); wireRemind($('#view')); } } });
    }
  }

  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  async function vapidKeys(stateDoc) {
    if (stateDoc && stateDoc.vapid && stateDoc.vapid.pub && stateDoc.vapid.priv) return { keys: stateDoc.vapid, fresh: false };
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    const priv = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;
    return { keys: { pub, priv }, fresh: true };
  }
  async function subscribe() {
    const reg = await navigator.serviceWorker.ready;
    const docs = await Sync.remindRead();
    const { keys, fresh } = await vapidKeys(docs.state);
    let sub = await reg.pushManager.getSubscription();
    if (sub) {
      const k = sub.options && sub.options.applicationServerKey ? b64u(sub.options.applicationServerKey) : null;
      if (k !== keys.pub) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(keys.pub) });
    const data = { subs: { [Sync.deviceId()]: { sub: sub.toJSON(), name: /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'phone' : 'computer', at: new Date().toISOString() } } };
    if (fresh) data.vapid = keys;
    await Sync.remindWrite('state', data);
    return sub;
  }
  async function turnOn() {
    if (R.busy) return; R.busy = true; R.err = '';
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { R.err = 'Notifications were not allowed.'; return; }
      if (!Sync.deviceId()) await Sync.now();
      await subscribe();
      localStorage.setItem(LS_ON, 'on');
      await pushStatus(true);
      const reg = await navigator.serviceWorker.ready;
      reg.showNotification('Hablo reminders are on', { body: `Daily reminder at ${times().morning}, evening nudge at ${times().evening} if you haven't practised.`, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: 'hablo-on' }).catch(() => {});
      toast('Reminders are on for this device.');
    } catch (e) { R.err = 'Could not turn on reminders: ' + ((e && (e.code || e.message)) || e); }
    finally { R.busy = false; render(); }
  }
  async function turnOff() {
    if (R.busy) return; R.busy = true; R.err = '';
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe();
      localStorage.removeItem(LS_ON);
      if (Sync.deviceId()) await Sync.remindWrite('state', { subs: { [Sync.deviceId()]: null } });
      toast('Reminders are off on this device.');
    } catch (e) { R.err = 'Could not turn off: ' + ((e && (e.code || e.message)) || e); }
    finally { R.busy = false; render(); }
  }
  async function test() {
    try {
      await Sync.remindWrite('state', { testAt: new Date().toISOString() });
      toast('Test requested. The reminder service sends it at its next check, usually within 30 minutes.', 5000);
    } catch (e) { toast('Could not request a test: ' + ((e && e.message) || e), 4000); }
  }

  /* Status for the reminder service. One entry per device; the service takes
     the latest practice day across devices, so a device that has not synced yet
     cannot cause a wrong "you haven't practised" nudge. */
  function statusObj() {
    const t = today(); const p = cfg();
    let last = null; for (const d of Object.keys(S.P.days)) if (S.P.days[d].xp > 0 && (!last || d > last)) last = d;
    const st = streakInfo();
    const plans = {};
    for (const k of Object.keys(LANGS)) {
      const c = p[k]; if (!c || !c.unit || !c.date) continue;
      const n = leftCounts(k, c, t);
      if (!n.total) continue;
      plans[k] = { name: LANGS[k].name, section: c.section, date: c.date, left: n.left, leftStart: n.leftStart };
    }
    return {
      day: t, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Nicosia',
      lastActive: last, streak: st.streak, freezes: S.P.freezes, week: p.week, plans,
      reviewDue: anyDue(), morning: times().morning, evening: times().evening, app: APP_VERSION
    };
  }
  let timer = null, lastSent = '';
  async function pushStatus(force) {
    if (!window.Sync || !Sync.active() || !Sync.deviceId()) return;
    const s = statusObj();
    const txt = JSON.stringify(s);
    if (!force && txt === lastSent) return;
    try {
      await Sync.remindWrite('state', { status: { [Sync.deviceId()]: Object.assign(s, { at: new Date().toISOString() }) } });
      lastSent = txt;
    } catch (e) { /* offline: next save or sync tries again */ }
  }
  function soon() { clearTimeout(timer); timer = setTimeout(() => pushStatus(false), 5000); }
  function synced() { soon(); if (onHere() && !R.checked) { R.checked = true; recheck(); } }
  /* Once per start: if reminders are on here but the browser dropped the subscription, make a new one quietly. */
  async function recheck() {
    try {
      if (!supported() || Notification.permission !== 'granted') return;
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const docs = await Sync.remindRead();
      const mine = docs.state && docs.state.subs && docs.state.subs[Sync.deviceId()];
      if (!sub || !mine || mine.sub.endpoint !== sub.endpoint) await subscribe();
    } catch (e) { /* try again next start */ }
  }

  return { homeHtml, wireHome, settingsHtml, wireSettings, status, soon, synced, pushStatus, _practiceDays: practiceDays, _statusObj: statusObj };
})();
window.Plan = Plan;
