// Hablo reminder service (since 1.3.0). Run by .github/workflows/reminders.yml every 15 minutes.
//
// Reads users/{uid}/remind/state in Leonidas's Firebase project (written by the app, js/plan.js),
// decides whether the daily reminder, the evening nudge or a requested test is due now in his
// time zone, sends it by Web Push to each device that switched reminders on, and records what
// was sent in users/{uid}/remind/sent.
//
// Secret: FIREBASE_SERVICE_ACCOUNT (the service-account key file of the Firebase project, pasted
// into the repository's Actions secrets). Without it the job does nothing.
//
// The repository is public, so its logs are public: this script never prints progress, times,
// messages or addresses, only counts.

import admin from 'firebase-admin';
import webpush from 'web-push';

const WINDOW_MIN = 180;              // a reminder may still go out this long after its time (late timers)
const SUBJECT = 'https://spanishleo362.github.io/language-app/';

/* ---------- pure helpers (also used by the test) ---------- */
export function localNow(tz, now = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: (+p.hour) * 60 + (+p.minute) };
}
const toMin = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
function addDays(ds, n) { const d = new Date(ds + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function daysBetween(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000); }
function practiceDays(from, to, week) { const n = daysBetween(from, to) + 1; return n <= 0 ? 0 : Math.max(1, Math.round((n * week) / 7)); }
const due = (min, at) => at != null && min >= at && min < at + WINDOW_MIN;

/* Merge the per-device status entries: latest practice day wins; plans and times from the newest entry. */
export function combineStatus(statusMap) {
  const list = Object.values(statusMap || {}).filter(Boolean);
  if (!list.length) return null;
  const newest = list.slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
  let best = null;
  for (const s of list) if (s.lastActive && (!best || s.lastActive > best.lastActive || (s.lastActive === best.lastActive && (s.streak || 0) > (best.streak || 0)))) best = s;
  return Object.assign({}, newest, { lastActive: best ? best.lastActive : null, streak: best ? best.streak : 0 });
}

/* What to say. kind = 'morning' | 'evening' | 'test'. Returns null if nothing should be sent. */
export function message(kind, st, day) {
  const practised = st.lastActive === day;
  const streak = st.lastActive === day || st.lastActive === addDays(day, -1) ? (st.streak || 0) : 0;
  if (kind === 'evening') {
    if (practised) return null;
    if (streak > 0) return { title: `🔥 Your ${streak}-day streak ends at midnight`, body: 'One 5-minute lesson or review saves it.', tag: 'hablo-evening' };
    return { title: 'Still time for today', body: 'One 5-minute lesson starts a new streak.', tag: 'hablo-evening' };
  }
  const parts = [];
  for (const p of Object.values(st.plans || {})) {
    const left = st.day === day ? p.leftStart : p.left;
    if (!(left > 0)) continue;
    const pdl = practiceDays(day, p.date, st.week || 7);
    if (pdl <= 0) { parts.push(`${p.name}: target date passed`); continue; }
    const n = Math.ceil(left / pdl);
    parts.push(`${n} ${p.name} lesson${n > 1 ? 's' : ''}`);
  }
  if (st.reviewDue) parts.push('a review');
  let body = parts.length ? 'Today: ' + parts.join(', ').replace(/, ([^,]*)$/, ' and $1') + '.' : 'Time for a little practice.';
  if (streak > 0) body += ` 🔥 ${streak}-day streak.`;
  if (kind === 'test') return { title: 'Hablo test reminder ✓', body: 'Reminders reach this device. ' + body, tag: 'hablo-test' };
  if (practised) return null; // already practised today: no need to remind
  return { title: '☀️ Time for Hablo', body, tag: 'hablo-morning' };
}

/* ---------- the run ---------- */
async function run() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) { console.log('No FIREBASE_SERVICE_ACCOUNT secret yet: nothing to do.'); return; }
  let cred;
  try { cred = JSON.parse(raw); } catch { console.log('The FIREBASE_SERVICE_ACCOUNT secret is not a valid key file.'); return; }
  admin.initializeApp({ credential: admin.credential.cert(cred) });
  const db = admin.firestore();
  const snaps = await db.collectionGroup('remind').get();
  const users = new Map();
  snaps.forEach((d) => { const uid = d.ref.parent.parent.id; const u = users.get(uid) || {}; u[d.id] = d; users.set(uid, u); });
  let sent = 0, gone = 0, users_ = 0;
  for (const [, docs] of users) {
    if (!docs.state) continue;
    users_++;
    const state = docs.state.data();
    const sentRef = docs.state.ref.parent.doc('sent');
    const done = docs.sent ? docs.sent.data() : {};
    const upd = { lastRun: new Date().toISOString(), lastError: admin.firestore.FieldValue.delete() };
    try {
      const st = combineStatus(state.status);
      const subs = Object.entries(state.subs || {}).filter(([, v]) => v && v.sub && v.sub.endpoint);
      if (st && subs.length && state.vapid) {
        const tz = st.tz || 'Europe/Nicosia';
        const { day, min } = localNow(tz);
        // What is due now, and the field that records it as done (so it is sent once).
        const todo = [];
        if (state.testAt && state.testAt !== done.testDone) todo.push(['test', 'testDone', state.testAt]);
        if (done.morning !== day && due(min, toMin(st.morning))) todo.push(['morning', 'morning', day]);
        if (done.evening !== day && due(min, toMin(st.evening))) todo.push(['evening', 'evening', day]);
        const opts = { vapidDetails: { subject: SUBJECT, publicKey: state.vapid.pub, privateKey: state.vapid.priv }, TTL: 4 * 3600, urgency: 'high' };
        for (const [kind, field, value] of todo) {
          const msg = message(kind, st, day);
          let failed = false;
          if (msg) for (const [devId, v] of subs) {
            try { await webpush.sendNotification(v.sub, JSON.stringify(msg), opts); sent++; }
            catch (e) {
              if (e.statusCode === 404 || e.statusCode === 410) { await docs.state.ref.set({ subs: { [devId]: null } }, { merge: true }); gone++; }
              else { failed = true; upd.lastError = `sending failed (${e.statusCode || e.code || 'error'})`; }
            }
          }
          if (!failed) upd[field] = value; // on a passing failure the next run tries again
        }
      }
    } catch (e) { upd.lastError = 'service error (' + (e.code || e.name || 'unknown') + ')'; }
    await sentRef.set(upd, { merge: true });
  }
  console.log(`Checked ${users_} account(s); sent ${sent} notification(s); removed ${gone} expired subscription(s).`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  run().catch((e) => { console.log('Reminder run failed: ' + (e.code || e.name || 'error')); });
}
