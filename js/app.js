/* Hablo – personal language app.
   Everything runs on the device. Lesson packs and progress are kept in this
   device's IndexedDB. Only when sync is switched on (js/sync.js) is progress,
   never lesson packs, copied to Leonidas's own Firebase project. */
'use strict';

const APP_VERSION = '1.11.0';
const LANGS = {
  es: { name: 'Spanish', flag: '🇪🇸', locale: 'es-ES', accents: 'á é í ó ú ü ñ ¿ ¡' },
  fr: { name: 'French', flag: '🇫🇷', locale: 'fr-FR', accents: 'à â æ ç é è ê ë î ï ô œ ù û ü ÿ « »' },
  it: { name: 'Italian', flag: '🇮🇹', locale: 'it-IT', accents: 'à è é ì ò ù' },
  de: { name: 'German', flag: '🇩🇪', locale: 'de-DE', accents: 'ä ö ü ß' },
  pt: { name: 'Portuguese', flag: '🇵🇹', locale: 'pt-PT', accents: 'á â ã à ç é ê í ó ô õ ú' }
};
const SR_INTERVALS = [0, 1, 3, 7, 14, 30, 60, 120]; // days, by box
const REVIEW_SIZE = 15;
const MAX_FREEZES = 3; // 2 before 1.10.0

/* ---------------- small helpers ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function dayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(ds, n) { const [y, m, d] = ds.split('-').map(Number); return dayStr(new Date(y, m - 1, d + n)); }
function daysBetween(a, b) { const [y1, m1, d1] = a.split('-').map(Number); const [y2, m2, d2] = b.split('-').map(Number); return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000); }
const today = () => dayStr();

/* Answer checking (FORMAT-NOTES): ignore case, surrounding spaces, ¿ ¡ and punctuation.
   A missing accent is accepted but flagged. */
function norm(s) {
  return String(s || '').normalize('NFC').toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[¿¡]/g, '')
    .replace(/[.,;:!?"“”«»()\[\]…–—]/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function stripAcc(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function checkText(input, accepts) {
  const n = norm(input);
  if (!n) return { ok: false, correct: accepts[0] };
  for (const a of accepts) if (norm(a) === n) return { ok: true, correct: accepts[0], matched: a };
  for (const a of accepts) if (stripAcc(norm(a)) === stripAcc(n)) return { ok: true, accentWarn: true, correct: a, matched: a };
  return { ok: false, correct: accepts[0] };
}
/* Word-level LCS ratio for speak_repeat */
function wordMatch(heard, target) {
  const a = stripAcc(norm(heard)).split(' ').filter(Boolean);
  const b = stripAcc(norm(target)).split(' ').filter(Boolean);
  if (!b.length) return 0;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length] / b.length;
}
/* Accepted typed forms of a vocab/phrase "es" field: "el ocio" -> also "ocio";
   "me vuelve loco / loca" -> "me vuelve loco", "me vuelve loca";
   "le vendeur / la vendeuse" -> "le vendeur", "la vendeuse"; "l'avocat(e)" -> "l'avocat", "l'avocate". */
const ARTICLE = /^(?:(?:el|la|los|las|un|una|unos|unas|le|les|une|des)\s+|l['’])(?=\S)/i;
function formsOf(es) {
  const out = new Set();
  const tidy = (s) => s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const versions = [tidy(es)];
  if (/[oe]\/a\b/i.test(es)) versions.splice(0, 1, tidy(es.replace(/([oe])\/a\b/gi, '$1')), tidy(es.replace(/[oe]\/a\b/gi, 'a'))); // "pequeño/a"
  const opened = tidy(es.replace(/([a-zà-ÿœ])\(([a-zà-ÿ]{1,3})\)/gi, '$1$2')); // the feminine written in brackets
  if (opened !== versions[0]) versions.push(opened);
  for (const v of versions) {
    const parts = v.split(/\s+\/\s+/).filter(Boolean);
    if (parts.length < 2) { out.add(v); continue; }
    const words = parts.map((p) => p.replace(/[!?¡¿.,…]/g, ' ').trim().split(/\s+/));
    const same = (at) => words.every((w) => w.at(at).toLowerCase() === words[0].at(at).toLowerCase());
    const whole = parts.every((p) => ARTICLE.test(p)) || words.every((w) => w.length === 1)
      || (words.every((w) => w.length > 1) && (same(0) || same(-1)));
    if (!whole) { // one word changes inside a longer phrase: "a corto / largo plazo"
      const m = v.match(/^(.*?)(\S+)\s*\/\s*(\S+)(.*)$/);
      if (m) { out.add((m[1] + m[2] + m[4]).trim()); out.add((m[1] + m[3] + m[4]).trim()); }
    }
    const apart = words.every((w) => w.length > 1) || (words[0].length === 1 && !/^(el|la|los|las|le|les|un|une)$/i.test(parts[0]));
    if (whole || apart) parts.forEach((p) => out.add(p));
  }
  for (const f of Array.from(out).concat(es)) {
    const a = f.match(/^(el|la|los|las|un|una|unos|unas)\s+(.+)$/i);
    if (a) out.add(a[2]);
  }
  const list = Array.from(out).filter((f) => !/\s\/\s/.test(f));
  list.push(es); // the card typed exactly as it is shown
  return list;
}

/* ---------------- storage (IndexedDB) ---------------- */
const DB = {
  db: null,
  open() {
    // One shared connection: js/listen.js may ask for it while the app is starting.
    return DB._open || (DB._open = new Promise((res, rej) => {
      const r = indexedDB.open('hablo', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('packs')) db.createObjectStore('packs', { keyPath: 'packId' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      r.onsuccess = () => { DB.db = r.result; res(); };
      r.onerror = () => { DB._open = null; rej(r.error); };
    }));
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = DB.db.transaction(store, mode);
      const s = t.objectStore(store);
      const out = fn(s);
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined);
      t.onerror = () => rej(t.error);
    });
  },
  allPacks() { return DB.tx('packs', 'readonly', (s) => s.getAll()); },
  putPack(p) { return DB.tx('packs', 'readwrite', (s) => s.put(p)); },
  delPack(id) { return DB.tx('packs', 'readwrite', (s) => s.delete(id)); },
  eraseAll(progress) { // lessons, practice files and progress go together or not at all
    return new Promise((res, rej) => {
      const t = DB.db.transaction(['packs', 'kv'], 'readwrite');
      t.objectStore('packs').clear();
      t.objectStore('kv').clear();
      t.objectStore('kv').put(progress, 'progress');
      t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error);
    });
  },
  get(k) { return DB.tx('kv', 'readonly', (s) => s.get(k)); },
  set(k, v) { return DB.tx('kv', 'readwrite', (s) => s.put(v, k)); }
};

/* ---------------- state ---------------- */
function freshProgress() {
  return {
    version: 1,
    lang: 'es',
    settings: { dailyGoal: 30, rate: 0.95, voices: {}, sound: true, plan: { week: 7 }, remind: { morning: '15:00', evening: '18:30' } },
    days: {},
    freezes: 1,
    freezeCheckedUntil: null,
    lessonsDone: {},
    cards: {},
    mistakes: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}
const S = {
  packs: [],      // all packs (all languages)
  P: freshProgress(),
  idx: null,      // index for the current language
  tab: 'learn',
  installEvt: null,
  swWaiting: null
};
let saveTimer = null;
function save(now) {
  S.P.updatedAt = new Date().toISOString();
  clearTimeout(saveTimer);
  if (window.Sync) Sync.soon();
  if (window.Plan) Plan.soon();
  if (now) return DB.set('progress', S.P);
  saveTimer = setTimeout(() => DB.set('progress', S.P), 250);
}

/* Build an index of the current language: merged items (language-scoped ids,
   first definition wins, later examples added), exercises, lessons. */
function buildIndex() {
  const lang = S.P.lang;
  const packs = S.packs.filter((p) => p.language && p.language.target === lang)
    .sort((a, b) => (a.unit.order - b.unit.order) || a.packId.localeCompare(b.packId));
  const items = {}; const ex = {}; const lessons = {}; const exByItem = {};
  for (const p of packs) {
    const add = (arr, cat) => (arr || []).forEach((it) => {
      if (!items[it.id]) items[it.id] = Object.assign({}, it, { cat, packId: p.packId, extraExamples: [] });
      else {
        const base = items[it.id];
        const exs = it.examples || (it.example ? [it.example] : []);
        exs.forEach((e) => base.extraExamples.push(e));
      }
    });
    add(p.items.vocab, 'vocab'); add(p.items.phrases, 'phrase'); add(p.items.grammar, 'grammar');
    for (const L of p.lessons) {
      lessons[L.id] = Object.assign({ packId: p.packId }, L);
      L.exercises.forEach((e) => {
        ex[e.id] = Object.assign({ packId: p.packId, lessonId: L.id }, e);
        (e.itemIds || []).forEach((iid) => { (exByItem[iid] = exByItem[iid] || []).push(e.id); });
      });
    }
  }
  const locale = (packs[0] && packs[0].language.ttsLocale) || (LANGS[lang] && LANGS[lang].locale) || lang;
  S.idx = { lang, packs, items, ex, lessons, exByItem, locale };
  if (window.Stories) Stories.addItems(S.idx); // new words from the short stories (1.7.0)
}
function langsAvailable() {
  const set = new Set(S.packs.map((p) => p.language.target));
  set.add(S.P.lang);
  return Array.from(set);
}

/* ---------------- streak, XP, levels ---------------- */
function dayRec(d = today()) {
  if (!S.P.days[d]) S.P.days[d] = { xp: 0, lessons: 0, reviews: 0, correct: 0, total: 0, skills: {} };
  return S.P.days[d];
}
const isActive = (d) => { const r = S.P.days[d]; return !!(r && r.xp > 0); };
const isFrozen = (d) => { const r = S.P.days[d]; return !!(r && r.frozen); };
function streakInfo() {
  const t = today();
  let d = isActive(t) ? t : addDays(t, -1);
  let n = 0;
  for (let guard = 0; guard < 5000; guard++) {
    if (isActive(d)) n++;
    else if (!isFrozen(d)) break;
    d = addDays(d, -1);
  }
  return { streak: n, today: isActive(t) };
}
function bestStreak() {
  const ds = Object.keys(S.P.days).sort();
  if (!ds.length) return 0;
  let best = 0, cur = 0, prev = null;
  for (let d = ds[0]; d <= today(); d = addDays(d, 1)) {
    if (isActive(d)) cur++;
    else if (!isFrozen(d)) cur = 0;
    best = Math.max(best, cur);
    prev = d;
  }
  return best;
}
/* Called at start-up: if days were missed and there are enough freezes to cover
   all of them, use the freezes so the streak survives. */
function applyFreezes() {
  const y = addDays(today(), -1);
  const ds = Object.keys(S.P.days).filter((d) => d <= y && (isActive(d) || isFrozen(d))).sort();
  if (!ds.length) { S.P.freezeCheckedUntil = y; return null; }
  const last = ds[ds.length - 1];
  const from = S.P.freezeCheckedUntil && S.P.freezeCheckedUntil > last ? S.P.freezeCheckedUntil : last;
  const missed = daysBetween(from, y);
  S.P.freezeCheckedUntil = y;
  if (missed <= 0) return null;
  if (from !== last) return null; // gap already judged earlier
  if (missed <= S.P.freezes) {
    for (let i = 1; i <= missed; i++) { const d = addDays(last, i); dayRec(d).frozen = true; }
    S.P.freezes -= missed;
    save();
    return { used: missed };
  }
  return { lost: true };
}
const totalXP = () => Object.values(S.P.days).reduce((a, r) => a + (r.xp || 0), 0);
function levelInfo(xp = totalXP()) {
  let lvl = 1, need = 100, base = 0;
  while (xp >= base + need) { base += need; lvl++; need = 100 + (lvl - 1) * 50; }
  return { level: lvl, into: xp - base, need, total: xp };
}
/* Records XP for today; returns info for celebrations. */
function addXP(n, extra = {}) {
  const before = streakInfo();
  const lvBefore = levelInfo().level;
  const r = dayRec();
  r.xp += n;
  if (extra.lesson) r.lessons++;
  if (extra.review) r.reviews++;
  const after = streakInfo();
  let freezeEarned = false;
  if (!before.today && after.today && after.streak > 0 && after.streak % 7 === 0 && S.P.freezes < MAX_FREEZES) {
    S.P.freezes++; freezeEarned = true;
  }
  save();
  return {
    streakStarted: !before.today && after.today, streak: after.streak, freezeEarned,
    levelUp: levelInfo().level > lvBefore ? levelInfo().level : 0,
    goalReached: (r.xp - n) < S.P.settings.dailyGoal && r.xp >= S.P.settings.dailyGoal
  };
}
function recordSkill(skill, ok) {
  const r = dayRec();
  r.total++; if (ok) r.correct++;
  const s = r.skills[skill] = r.skills[skill] || [0, 0];
  s[1]++; if (ok) s[0]++;
}

/* ---------------- spaced repetition ---------------- */
/* fresh = an earlier-unit card brought in before it was due (to keep old units
   fresh): a right answer keeps its schedule, a wrong one counts as usual. */
function srUpdate(itemId, ok, fresh) {
  if (!S.idx.items[itemId]) return;
  const t = today();
  const c = S.P.cards[itemId] || { box: 0, due: t, reps: 0, lapses: 0, first: t };
  c.reps++;
  if (fresh && ok && S.P.cards[itemId]) { c.last = new Date().toISOString(); S.P.cards[itemId] = c; return; }
  // A card moves up at most one step per day, however often it is practised that day.
  if (ok) { if (c.upDay !== t) { c.box = Math.min(c.box + 1, SR_INTERVALS.length - 1); c.upDay = t; } }
  else { c.lapses++; c.box = Math.max(0, Math.min(c.box, 2) - 1); }
  c.due = addDays(t, ok ? SR_INTERVALS[c.box] : 0);
  if (!ok) c.due = t;
  c.last = new Date().toISOString();
  S.P.cards[itemId] = c;
}
function dueCards() {
  const t = today();
  return Object.keys(S.P.cards).filter((id) => S.idx.items[id] && S.P.cards[id].due <= t)
    .sort((a, b) => S.P.cards[a].due.localeCompare(S.P.cards[b].due) || S.P.cards[a].box - S.P.cards[b].box);
}
/* New vocab/phrases not yet in SR, from units where the learner has started. */
function newItems() {
  const started = new Set(Object.keys(S.P.lessonsDone).map((l) => S.idx.lessons[l] && S.idx.lessons[l].packId).filter(Boolean));
  return Object.values(S.idx.items).filter((it) => it.cat !== 'grammar' && !it.story && !S.P.cards[it.id] && started.has(it.packId)).map((it) => it.id);
}
function knownCount() { return Object.keys(S.P.cards).filter((id) => S.idx.items[id] && S.P.cards[id].box >= 3).length; }
/* ---------------- mistakes notebook (1.4.0) ----------------
   Entry: { kind: 'ex'|'item', id, added, last, misses, okDay }.
   A mistake is cleared only after a first-try right answer on two different
   days (okDay = the day of the first right answer). A wrong answer resets it. */
const WEAK_MISSES = 3;
const FIX_SIZE = 12;
function mistakesList() { return Object.values(S.P.mistakes).filter((m) => m.kind === 'ex' ? S.idx.ex[m.id] : m.kind === 'say' ? (window.Speak && Speak.known(m.id)) : m.kind === 'hear' ? (window.Listen && Listen.known(m.id)) : (m.kind === 'gram' || m.kind === 'verb') ? (window.Coach && Coach.known(m)) : m.kind === 'utq' ? (window.Tests && Tests.known(m.id)) : S.idx.items[m.id]); }
function mistakesWaiting() { const t = today(); return mistakesList().filter((m) => m.okDay !== t); }
const misses = (m) => m.misses || 1;
const isWeak = (m) => misses(m) >= WEAK_MISSES;
const mLast = (m) => m.last || m.added || '';
function mistakeKey(ex) {
  if (ex._mkey) return ex._mkey;
  if (ex._review) return 'item:' + ex._review;
  return ex.id.startsWith('drill:') ? 'item:' + ex.id.slice(6) : 'ex:' + ex.id;
}
function addMistake(ex) {
  if (!ex || ex._noNote) return;
  const k = mistakeKey(ex); const i = k.indexOf(':'); const old = S.P.mistakes[k]; const t = today();
  S.P.mistakes[k] = { kind: k.slice(0, i), id: k.slice(i + 1), added: old ? old.added : t, last: t, misses: (old ? misses(old) : 0) + 1 };
}
/* Returns 'once' (first right day), 'cleared', or '' when it was not in the notebook. */
function noteRight(ex) {
  if (!ex || ex._noNote) return '';
  const k = mistakeKey(ex); const m = S.P.mistakes[k]; const t = today();
  if (!m) return '';
  if (m.okDay && m.okDay !== t) { delete S.P.mistakes[k]; return 'cleared'; }
  if (!m.okDay) S.P.mistakes[k] = Object.assign({}, m, { okDay: t });
  return 'once';
}
/* Most-missed first, then the ones waiting longest. */
function mistakeOrder(a, b) { return misses(b) - misses(a) || mLast(a).localeCompare(mLast(b)); }
/* Same answer, options in a new order, so the place on screen gives nothing away. */
function reshuffled(e) {
  if (!(e.options && typeof e.answer === 'number')) return Object.assign({}, e);
  const order = shuffle(e.options.map((_, i) => i));
  return Object.assign({}, e, { options: order.map((i) => e.options[i]), answer: order.indexOf(e.answer) });
}
function wordDrillKinds() { return ['recall', 'meaning', 'pickes'].concat(Speech.canSpeak() ? ['listen'] : []); }
function mistakeExercise(m) {
  if (m.kind === 'say') return Speak.mistakeEx(m);
  if (m.kind === 'hear') return Listen.mistakeEx(m);
  if (m.kind === 'gram' || m.kind === 'verb') return Coach.mistakeEx(m);
  if (m.kind === 'utq') return Tests.mistakeEx(m);
  const key = (m.kind === 'ex' ? 'ex:' : 'item:') + m.id;
  let ex = null;
  if (m.kind === 'item') {
    const it = S.idx.items[m.id]; if (!it) return null;
    ex = makeDrill(m.id, it.cat === 'grammar' ? undefined : pick(wordDrillKinds()));
    if (ex && ex._review) ex = reshuffled(ex);
  } else {
    const e = S.idx.ex[m.id]; if (!e) return null;
    const ids = (e.itemIds || []).filter((id) => S.idx.items[id] && S.idx.items[id].cat !== 'grammar');
    const asWord = ids.length === 1 && ['choose', 'translate', 'listen_type', 'listen_choose'].includes(e.type) && Math.random() < 0.4;
    ex = asWord ? makeDrill(ids[0], pick(wordDrillKinds())) : reshuffled(e);
  }
  return ex && Object.assign({}, ex, { _mkey: key });
}
/* What the notebook shows for one entry: question, right answer, text to speak. */
function mistakeView(m) {
  const unitOf = (packId) => { const p = S.idx.packs.find((x) => x.packId === packId); return p ? p.unit.order : '?'; };
  if (m.kind === 'say') return Speak.view(m);
  if (m.kind === 'hear') return Listen.view(m);
  if (m.kind === 'gram' || m.kind === 'verb') return Coach.view(m);
  if (m.kind === 'utq') return Tests.view(m);
  if (m.kind === 'item') {
    const it = S.idx.items[m.id];
    if (it.cat === 'grammar') return { label: 'Grammar', q: it.title, a: it.explanation, unit: unitOf(it.packId) };
    return { label: it.cat === 'phrase' ? 'Phrase' : 'Word', q: it.en, a: it.es, say: it.es.split(' / ')[0].replace(/\s*\([^)]*\)/g, ''), unit: unitOf(it.packId) };
  }
  const e = S.idx.ex[m.id]; const t = e.type;
  const fill = (text, bl) => text.split('___').map((p, i) => p + (bl[i] ? bl[i] : '')).join('');
  let q = e.prompt || '', a = '', say = '';
  if (e.options && typeof e.answer === 'number') {
    a = t === 'fill_blank' ? fill(e.text, [e.options[e.answer]]) : e.options[e.answer];
    if (t === 'fill_blank') q = e.translation || 'Fill the gap';
    if (t === 'listen_choose') { q = (q ? q + ' ' : '') + '(listening)'; say = e.audioText; }
    if (t === 'read_choose' && !q) q = 'Reading question';
  } else if (t === 'translate') a = (e.accept || [])[0];
  else if (t === 'listen_type') { q = 'Type what you hear'; a = e.audioText || (e.accept || [])[0]; }
  else if (t === 'fill_blank' || t === 'listen_fill') {
    const bl = e.blanks || [e.accept];
    a = fill(e.text, bl.map((b) => b[0])); q = e.translation || (t === 'listen_fill' ? 'Listen and fill the gaps' : 'Fill the gaps');
  } else if (t === 'word_bank') a = (e.accept || [])[0] || e.tiles.join(' ');
  else if (t === 'match_pairs') { q = 'Match the pairs'; a = e.pairs.map((p) => p[0] + ' = ' + p[1]).join(' · '); }
  else if (t === 'speak_repeat') { q = 'Say it aloud'; a = e.prompt; }
  else a = (e.modelAnswers || [])[0] || '';
  if (!say) say = (t !== 'speak_repeat' && t !== 'listen_type' && t !== 'match_pairs' && q && looksTarget(e, q)) ? q : (t === 'match_pairs' ? '' : a);
  if (t === 'listen_fill') say = e.audioText;
  return { label: 'Sentence', q, a, say, unit: unitOf(e.packId) };
}

/* Auto-generated review drills for an item (FORMAT-NOTES). */
function makeDrill(itemId, forceKind) {
  const it = S.idx.items[itemId];
  if (!it) return null;
  const card = S.P.cards[itemId];
  const box = card ? card.box : 0;
  if (it.cat === 'grammar' || (box >= 1 && Math.random() < 0.35 && !forceKind)) {
    const exIds = (S.idx.exByItem[itemId] || []).filter((id) => !/^speak_/.test(S.idx.ex[id].type) || Speech.canRecognize());
    if (exIds.length) return Object.assign({}, S.idx.ex[pick(exIds)], { _review: itemId });
    if (it.cat === 'grammar') return null;
  }
  const pool = Object.values(S.idx.items).filter((o) => o.cat === it.cat && o.id !== it.id && o.en !== it.en);
  const pool2 = pool.length >= 3 ? pool : Object.values(S.idx.items).filter((o) => o.cat !== 'grammar' && o.id !== it.id);
  const others = shuffle(pool2).slice(0, 3);
  let kind = forceKind;
  if (!kind) {
    const opts = box <= 1 ? ['meaning', 'pickes'] : ['recall', 'meaning', 'pickes', 'recall'];
    if (box >= 1 && Speech.canSpeak()) opts.push('listen');
    kind = pick(opts);
  }
  const base = { id: 'drill:' + itemId, itemIds: [itemId], packId: it.packId };
  if (kind === 'meaning') {
    const options = shuffle([it.en, ...others.map((o) => o.en)]);
    return Object.assign(base, { type: 'choose', skill: 'reading', instruction: 'What does this mean?', prompt: it.es, speakPrompt: true, options, answer: options.indexOf(it.en), explain: it.note });
  }
  if (kind === 'pickes') {
    const options = shuffle([it.es, ...others.map((o) => o.es)]);
    return Object.assign(base, { type: 'choose', skill: 'reading', instruction: 'Choose the ' + (LANGS[S.idx.lang] ? LANGS[S.idx.lang].name : 'translation') + '.', prompt: it.en, options, answer: options.indexOf(it.es), explain: it.note });
  }
  if (kind === 'listen') {
    return Object.assign(base, { type: 'listen_type', skill: 'listening', instruction: 'Type what you hear.', audioText: it.es.split(' / ')[0].replace(/\s*\([^)]*\)/g, ''), accept: formsOf(it.es), explain: it.en });
  }
  return Object.assign(base, { type: 'translate', skill: 'writing', instruction: 'Write this in ' + (LANGS[S.idx.lang] ? LANGS[S.idx.lang].name : 'the target language') + '.', prompt: it.en, accept: formsOf(it.es), hint: it.note, explain: it.note });
}

/* ---------------- speech ---------------- */
const Speech = {
  voices: [],
  init() {
    if (!('speechSynthesis' in window)) return;
    const load = () => { Speech.voices = speechSynthesis.getVoices(); };
    load();
    speechSynthesis.onvoiceschanged = () => { load(); if (S.tab === 'settings' && !$('#session:not(.hidden)')) render(); };
  },
  canSpeak() { return 'speechSynthesis' in window && !!Speech.voice(); },
  canRecognize() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); },
  langVoices(locale = S.idx.locale) {
    const lang = locale.slice(0, 2).toLowerCase();
    return Speech.voices.filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(lang));
  },
  voice(locale = S.idx.locale) {
    const vs = Speech.langVoices(locale);
    if (!vs.length) return null;
    const chosen = S.P.settings.voices[locale.slice(0, 2)];
    const c = chosen && vs.find((v) => v.voiceURI === chosen);
    if (c) return c;
    const exact = vs.filter((v) => v.lang.replace('_', '-').toLowerCase() === locale.toLowerCase());
    const pref = (arr) => arr.find((v) => /natural|online|google|neural/i.test(v.name)) || arr.find((v) => v.localService) || arr[0];
    return pref(exact.length ? exact : vs);
  },
  say(text, opts = {}) {
    if (!('speechSynthesis' in window)) return Promise.resolve(false);
    speechSynthesis.cancel();
    const v = Speech.voice();
    if (!v) { toast('No ' + langName() + ' voice found on this device. See Settings → Speech.'); return Promise.resolve(false); }
    // Long texts are split into sentences: some browsers stop after ~15 seconds.
    const parts = String(text).match(/[^.!?;]+[.!?;]*|\S+/g) || [text];
    const chunks = [];
    for (const p of parts) {
      if (chunks.length && (chunks[chunks.length - 1] + p).length < 160) chunks[chunks.length - 1] += p; else chunks.push(p);
    }
    return new Promise((res) => {
      chunks.forEach((c, i) => {
        const u = new SpeechSynthesisUtterance(c.trim());
        u.voice = v; u.lang = v.lang;
        u.rate = (opts.slow ? 0.65 : 1) * (S.P.settings.rate || 1);
        if (i === chunks.length - 1) { u.onend = () => res(true); u.onerror = () => res(false); }
        speechSynthesis.speak(u);
      });
    });
  },
  /* One recognition attempt. Resolves {text, alts} or rejects with {code}. */
  listen(locale = S.idx.locale, onInterim) {
    return new Promise((res, rej) => {
      const R = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!R) return rej({ code: 'unsupported' });
      if (!navigator.onLine) return rej({ code: 'offline' });
      const r = new R();
      r.lang = locale; r.interimResults = true; r.maxAlternatives = 3; r.continuous = false;
      let finalAlts = []; let interim = ''; let done = false;
      r.onresult = (e) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res0 = e.results[i];
          if (res0.isFinal) finalAlts = Array.from(res0).map((a) => a.transcript);
          else interim += res0[0].transcript;
        }
        if (onInterim) onInterim(finalAlts[0] || interim);
      };
      r.onerror = (e) => { if (!done) { done = true; rej({ code: e.error }); } };
      r.onend = () => {
        if (done) return; done = true;
        const alts = finalAlts.length ? finalAlts : (interim ? [interim] : []);
        if (!alts.length) rej({ code: 'no-speech' }); else res({ text: alts[0], alts });
      };
      Speech.current = r;
      try { r.start(); } catch (err) { done = true; rej({ code: 'start-failed' }); }
    });
  },
  stop() { try { Speech.current && Speech.current.stop(); } catch (e) { /* ignore */ } }
};
const langName = () => (LANGS[S.P.lang] ? LANGS[S.P.lang].name : S.P.lang);

/* Sounds (generated, no files) */
let actx = null;
function beep(ok) {
  if (window.Motivate) Motivate.buzz(ok ? 35 : [70, 60, 70]); // phone vibration (1.10.0), its own switch
  if (!S.P.settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = ok ? [660, 880] : [220, 180];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(); const g = actx.createGain();
      o.type = ok ? 'sine' : 'triangle'; o.frequency.value = f;
      const t0 = actx.currentTime + i * 0.11;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
      o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.2);
    });
  } catch (e) { /* ignore */ }
}

function fanfare() {
  if (!S.P.settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    [523, 659, 784, 1047].forEach((f, i) => {
      const o = actx.createOscillator(); const g = actx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      const t0 = actx.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + (i === 3 ? 0.5 : 0.2));
      o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.55);
    });
  } catch (e) { /* ignore */ }
}

/* ---------------- UI primitives ---------------- */
let toastTimer = null;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
function modal(title, bodyHtml, buttons = [{ label: 'OK' }]) {
  return new Promise((res) => {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-box"><h3>${esc(title)}</h3><div>${bodyHtml}</div><div class="row wrap">${buttons.map((b, i) => `<button class="btn small ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    m.classList.remove('hidden');
    $$('button[data-i]', m).forEach((b) => b.onclick = () => { m.classList.add('hidden'); m.innerHTML = ''; res(buttons[+b.dataset.i].value); });
  });
}
const speakBtn = (text, cls = '') => `<button class="speak ${cls}" data-say="${esc(text)}" title="Listen" aria-label="Listen">${Look.icon('speaker')}</button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-say]');
  if (b) { e.preventDefault(); Speech.say(b.dataset.say, { slow: b.dataset.slow === '1' }); }
});
function strengthBars(id) {
  const c = S.P.cards[id]; const n = c ? Math.min(5, c.box) : 0;
  return `<span class="strength" title="Memory strength">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
}

/* ---------------- top bar & tabs ---------------- */
function renderTop() {
  const st = streakInfo(); const L = LANGS[S.P.lang] || { flag: '🌐', name: S.P.lang };
  $('#topbar').innerHTML = `
    <button class="lang-pill" id="langBtn" aria-label="Choose language"><span class="lang-code">${esc(S.P.lang.toUpperCase())}</span><span>${esc(L.name)}</span><svg class="ic chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    <div class="stat-chips">
      <span class="chip fire ${st.today ? '' : 'off'}" title="Day streak">${Look.icon('flame')} ${st.streak}</span>
      <span class="chip ice" title="Streak freezes">${Look.icon('snow')} ${S.P.freezes}</span>
      <span class="chip xp" title="Level">${Look.icon('star', 'sunfill')} ${levelInfo().level}</span>
    </div>`;
  $('#langBtn').onclick = chooseLanguage;
  const due = S.idx ? dueCards().length + mistakesWaiting().length : 0;
  $$('#tabs .tab').forEach((t) => {
    t.classList.toggle('on', t.dataset.tab === S.tab);
    const old = $('.badge', t); if (old) old.remove();
    if (t.dataset.tab === 'review' && due) t.insertAdjacentHTML('beforeend', `<span class="badge">${due}</span>`);
  });
}
async function chooseLanguage() {
  const langs = langsAvailable();
  const rows = Object.entries(LANGS).map(([k, v]) => {
    const has = S.packs.some((p) => p.language.target === k);
    return { k, v, has };
  }).filter((r) => r.has || r.k === 'es' || r.k === 'fr' || langs.includes(r.k));
  const html = `<p class="muted small">A language appears here once you import a lesson pack for it.</p>` +
    rows.map((r) => `<button class="opt" style="width:100%;margin:6px 0" data-lang="${r.k}" ${r.has || r.k === S.P.lang ? '' : 'disabled'}><span style="font-size:24px">${r.v.flag}</span><span class="grow"><b>${r.v.name}</b><br><span class="small muted">${r.has ? S.packs.filter((p) => p.language.target === r.k).length + ' unit(s)' : 'No lesson packs yet'}</span></span>${r.k === S.P.lang ? '✔' : ''}</button>`).join('');
  const m = $('#modal');
  m.innerHTML = `<div class="modal-box"><h3>Choose language</h3>${html}<div class="row"><button class="btn small ghost" id="mClose">Close</button></div></div>`;
  m.classList.remove('hidden');
  $('#mClose').onclick = () => m.classList.add('hidden');
  $$('[data-lang]', m).forEach((b) => b.onclick = () => {
    S.P.lang = b.dataset.lang; save(); buildIndex(); m.classList.add('hidden'); render();
  });
}
$$('#tabs .tab').forEach((t) => t.onclick = () => { S.tab = t.dataset.tab; render(); window.scrollTo(0, 0); });

function render() {
  if (!render.iconsDone) { render.iconsDone = true; $$('#tabs .tab').forEach((t) => { const ti = $('.ti', t); if (ti) ti.innerHTML = Look.icon({ learn: 'home', review: 'review', progress: 'chart', settings: 'gear' }[t.dataset.tab]); }); }
  renderTop();
  const v = $('#view');
  ({ learn: renderLearn, review: renderReview, progress: renderProgress, settings: renderSettings })[S.tab](v);
}

/* ---------------- Learn tab ---------------- */
function nextLesson() {
  for (const p of S.idx.packs) for (const L of p.lessons.slice().sort((a, b) => a.order - b.order)) if (!S.P.lessonsDone[L.id]) return L.id;
  return null;
}
function renderLearn(v) {
  const banners = [];
  if (S.swWaiting) banners.push(`<div class="banner">${Look.icon('sparkle')}<span class="grow">A new version of the app is ready.</span><button class="btn small" id="updBtn">Update</button></div>`);
  if (S.installEvt) banners.push(`<div class="banner">${Look.icon('phone')}<span class="grow">Install this app for quick access and offline use.</span><button class="btn small" id="instBtn">Install</button></div>`);
  if (!S.idx.packs.length) {
    v.innerHTML = banners.join('') + `<div class="card empty">${Look.sol('happy', 'big')}<h2>Welcome!</h2>
      <p>Add your first lesson pack to start learning ${esc(langName())}.</p>
      <p class="muted small">A lesson pack is a <b>.json</b> file made from your book. Save it on this device (for example in Downloads), then tap the button below and pick it.</p>
      <button class="btn block" id="impBtn">Import a lesson pack</button></div>`;
    $('#impBtn').onclick = () => openFile();
    wireBanners(); return;
  }
  const r = S.P.days[today()] || { xp: 0 };
  const goal = S.P.settings.dailyGoal;
  const st = streakInfo();
  const due = dueCards().length, mis = mistakesWaiting().length, nw = newItems().length;
  const nl = nextLesson();
  const hr = new Date().getHours();
  const hello = S.P.lang === 'fr' ? (hr < 18 ? 'Bonjour !' : 'Bonsoir !')
    : S.P.lang === 'es' ? (hr < 12 ? '¡Buenos días!' : hr < 20 ? '¡Buenas tardes!' : '¡Buenas noches!') : 'Hello!';
  const left = Math.max(0, goal - r.xp);
  const msg = r.xp >= goal ? (st.today ? `Daily goal done and your ${st.streak}-day streak is safe.` : 'Daily goal done!')
    : st.today ? `${r.xp} of ${goal} XP today. Streak safe; ${left} XP to your goal.`
      : st.streak ? `One lesson or review today keeps your ${st.streak}-day streak.` : 'Finish a lesson to start a streak.';
  let html = banners.join('') + `
    <div class="card goal-card">${Look.sol(r.xp >= goal ? 'cheer' : 'happy')}
      <div class="grow"><h3>${esc(hello)}</h3><div class="small muted">${esc(msg)}</div>
      <div class="bar" title="${r.xp} / ${goal} XP today"><i style="width:${clamp(r.xp / goal, 0, 1) * 100}%"></i></div></div>
    </div>
    ${window.Plan ? Plan.homeHtml() : ''}
    ${window.Motivate ? Motivate.homeHtml() : ''}
    <div class="quick">
      <button class="btn ${nl ? '' : 'ghost'}" id="contBtn">${Look.icon('play')} ${nl ? 'Continue' : 'All done!'}</button>
      <button class="btn purple" id="revBtn">${Look.icon('review')} Review ${due ? `<span class="n">${due}</span>` : (nw ? '<span class="n">new</span>' : '')}</button>
    </div>
    ${mis ? `<button class="btn ghost block" id="misBtn" style="text-transform:none">${Look.icon('target')} Fix my mistakes <span class="tag">${mis} waiting</span></button>` : ''}
    ${window.Speak ? Speak.buttonHtml() : ''}
    ${window.Listen ? Listen.buttonHtml() : ''}
    ${window.Stories ? Stories.buttonHtml() : ''}
    ${window.Coach ? Coach.buttonHtml() : ''}
    ${window.Tests ? Tests.buttonHtml() : ''}`;
  const offs = [4, 20, 34, 20, 4, 12, 26, 12];
  for (const p of S.idx.packs) {
    const ls = p.lessons.slice().sort((a, b) => a.order - b.order);
    const done = ls.filter((L) => S.P.lessonsDone[L.id]).length;
    html += `<section class="unit-card">${Look.unitArt(p.unit)}<div class="body"><div class="kicker">Unit ${p.unit.order} · Section ${esc(p.source.section)}</div>
      <h2>${esc(p.unit.title)}${window.Tests ? Tests.badge(p) : ''}</h2><div class="sub">${esc(p.unit.titleEn)}</div>
      <div class="row"><div class="bar fire grow"><i style="width:${(done / ls.length) * 100}%"></i></div><b>${done}/${ls.length}</b></div>
      <div class="row wrap"><button class="btn small ghost" data-unit="${esc(p.packId)}" data-what="guide">${Look.icon('book')} Guide &amp; grammar</button><button class="btn small ghost" data-unit="${esc(p.packId)}" data-what="words">${Look.icon('cards')} Words</button>${window.Stories ? Stories.unitBtn(p) : ''}${window.Tests ? Tests.unitBtn(p) : ''}</div></div></section>
      <div class="path">`;
    ls.forEach((L, i) => {
      const d = S.P.lessonsDone[L.id];
      const cls = d ? 'done' : (L.id === nl ? 'next' : 'todo');
      html += `<div class="node-wrap" style="margin-left:${offs[i % offs.length]}%"><button class="node ${cls}" data-lesson="${esc(L.id)}" aria-label="Lesson ${L.order}: ${esc(L.title)}">${d ? Look.icon('check') : (L.id === nl ? Look.icon('play') : L.order)}</button>
        <div class="node-label">${L.id === nl ? '<span class="go">START</span><br>' : ''}${esc(L.title)}<small>${esc(L.titleEn)}</small></div></div>`;
    });
    html += `</div>`;
  }
  v.innerHTML = html;
  $('#contBtn').onclick = () => nl ? lessonSheet(nl) : toast('You have finished every lesson. Use Review to keep it fresh!');
  $('#revBtn').onclick = () => startReview();
  if (mis) $('#misBtn').onclick = () => startMistakes();
  if (window.Speak) Speak.wire(v);
  if (window.Listen) Listen.wire(v);
  if (window.Stories) Stories.wire(v);
  if (window.Coach) Coach.wire(v);
  if (window.Tests) Tests.wire(v);
  $$('[data-lesson]', v).forEach((b) => b.onclick = () => lessonSheet(b.dataset.lesson));
  $$('[data-unit]', v).forEach((b) => b.onclick = () => b.dataset.what === 'guide' ? unitGuide(b.dataset.unit) : unitWords(b.dataset.unit));
  if (window.Plan) Plan.wireHome(v);
  if (window.Motivate) Motivate.wireHome(v);
  wireBanners();
}
function wireBanners() {
  const u = $('#updBtn'); if (u) u.onclick = () => { S.swWaiting.postMessage('skipWaiting'); };
  const i = $('#instBtn'); if (i) i.onclick = async () => { S.installEvt.prompt(); await S.installEvt.userChoice; S.installEvt = null; render(); };
}
function itemTipHtml(it) {
  if (it.cat === 'grammar') {
    return `<div class="card tip"><span class="tag">${esc((it.kind || 'grammar').replace('-', ' '))}</span><h3>${esc(it.title)}</h3><p>${esc(it.explanation)}</p>
      ${it.rules ? `<ul>${it.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
      ${it.table ? `<div style="overflow-x:auto"><table class="gt"><tr>${it.table.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${it.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>` : ''}
      ${(it.examples || []).map((e) => `<div class="row" style="margin:6px 0">${speakBtn(e.es)}<div><div><b>${esc(e.es)}</b></div><div class="small muted">${esc(e.en)}</div></div></div>`).join('')}</div>`;
  }
  const exs = (it.example ? [it.example] : []).concat(it.extraExamples || []);
  return `<div class="card tip"><div class="row">${speakBtn(it.es.split(' / ')[0])}<div class="grow"><div class="es">${esc(it.es)}</div><div>${esc(it.en)}${it.literal ? ` <span class="muted small">(lit. ${esc(it.literal)})</span>` : ''}</div></div></div>
    ${it.note ? `<p class="small muted" style="margin:8px 0 0">${Look.icon('bulb')} ${esc(it.note)}</p>` : ''}
    ${exs.slice(0, 2).map((e) => `<div class="row" style="margin-top:8px">${speakBtn(e.es)}<div><div>${esc(e.es)}</div><div class="small muted">${esc(e.en)}</div></div></div>`).join('')}</div>`;
}
function lessonSheet(lessonId) {
  const L = S.idx.lessons[lessonId]; if (!L) return;
  const d = S.P.lessonsDone[lessonId];
  const m = $('#modal');
  m.innerHTML = `<div class="modal-box sheet-lesson"><div class="small muted">Lesson ${L.order}</div><h3>${esc(L.title)} <span class="muted">· ${esc(L.titleEn)}</span></h3>
    <p class="goal">${esc(L.goal)}</p>
    <p class="small muted">${L.exercises.length} exercises · up to ${lessonXP(L) + 5} XP${d ? ` · best score ${Math.round(d.bestAcc * 100)}%` : ''}</p>
    <div class="row wrap"><button class="btn ghost small" id="mClose">Close</button>${(L.teaches || []).length ? `<button class="btn ghost small" id="mTips">${Look.icon('book')} Tips</button>` : ''}<button class="btn small" id="mStart">${d ? 'Practise again' : 'Start'}</button></div></div>`;
  m.classList.remove('hidden');
  $('#mClose').onclick = () => m.classList.add('hidden');
  $('#mStart').onclick = () => { m.classList.add('hidden'); startLesson(lessonId, !d); };
  const tb = $('#mTips'); if (tb) tb.onclick = () => { m.classList.add('hidden'); startLesson(lessonId, true); };
}
const lessonXP = (L) => L.xp || (10 + 2 * L.exercises.length);

function pageShell(title, inner) {
  const s = $('#session');
  s.innerHTML = `<div class="s-inner"><div class="s-top"><button class="x" id="pgClose" aria-label="Close">✕</button><b class="grow">${esc(title)}</b></div><div class="s-body">${inner}</div></div>`;
  s.classList.remove('hidden');
  $('#pgClose').onclick = closeSession;
}
function unitGuide(packId) {
  const p = S.idx.packs.find((x) => x.packId === packId);
  const g = p.items.grammar.map((x) => itemTipHtml(Object.assign({}, S.idx.items[x.id] || x, { cat: 'grammar' })) + (window.Coach ? Coach.guideBtn(x.id) : '')).join('');
  const ph = p.items.phrases.map((x) => itemTipHtml(Object.assign({}, x, { cat: 'phrase', extraExamples: [] }))).join('');
  pageShell(p.unit.title, `<div class="card"><h3>${esc(p.unit.titleEn)}</h3><p>${esc(p.unit.summary || '')}</p>
    ${p.unit.canDo ? `<b>By the end you can:</b><ul>${p.unit.canDo.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    <p class="small muted">From: ${esc(p.source.bookTitle)}, section ${esc(p.source.section)}${p.source.pages ? ', pp. ' + esc(p.source.pages) : ''}</p></div>
    <h2>Grammar &amp; notes</h2>${g}<h2>Expressions &amp; idioms</h2>${ph}`);
  if (window.Coach) Coach.wire($('#session'));
}
function unitWords(packId) {
  const p = S.idx.packs.find((x) => x.packId === packId);
  const rows = p.items.vocab.map((w) => `<li class="row">${speakBtn(w.es)}<div class="grow"><b>${esc(w.es)}</b>${w.gender ? ` <span class="small muted">(${w.gender})</span>` : ''}<div class="small muted">${esc(w.en)}</div></div>${strengthBars(w.id)}</li>`).join('');
  pageShell('Words · ' + p.unit.title, `<div class="card"><p class="small muted">${p.items.vocab.length} words. Bars show how well you know each word; they grow with review.</p><ul class="list">${rows}</ul></div>`);
}

/* ---------------- Review tab ---------------- */
function renderReview(v) {
  if (!S.idx.packs.length) { v.innerHTML = `<div class="card empty">${Look.sol('sleepy', 'big')}<p>Import a lesson pack first (Settings → Lesson packs).</p></div>`; return; }
  const due = dueCards().length, nw = newItems().length;
  const all = mistakesList(), mis = mistakesWaiting().length, weak = all.filter(isWeak).length, once = all.length - mis;
  const learning = Object.keys(S.P.cards).filter((id) => S.idx.items[id]).length;
  v.innerHTML = `<h1>Review</h1>
    <div class="card"><h3>${Look.icon('review')} Spaced repetition</h3>
      <p>${due ? `<b>${due}</b> item${due > 1 ? 's are' : ' is'} due today.` : 'Nothing due right now.'} ${nw ? `${nw} new words waiting from the units you've started.` : ''}</p>
      <p class="small muted">Items come back after 1, 3, 7, 14, 30… days. Get one wrong and it comes back sooner. Each review also brings back words from earlier units and a few of your mistakes.</p>
      <button class="btn purple block" id="rv" ${due || nw || learning ? '' : 'disabled'}>${due ? 'Start review' : (nw ? 'Learn new words' : (learning ? 'Practise anyway' : 'All caught up'))}</button></div>
    <div class="card"><h3>${Look.icon('target')} Fix my mistakes</h3>
      <p>${all.length ? `<b>${all.length}</b> in your mistakes notebook${weak ? `, <b>${weak}</b> weak word${weak > 1 ? 's' : ''} (missed 3+ times)` : ''}.` : 'Your mistakes notebook is empty. Nice!'}</p>
      ${once ? `<p class="small muted">${once} fixed once today: get ${once > 1 ? 'them' : 'it'} right again tomorrow to clear ${once > 1 ? 'them' : 'it'}.</p>` : ''}
      <p class="small muted">About 5 minutes, ${FIX_SIZE} questions, most-missed first. A mistake leaves the notebook when you get it right on two different days.</p>
      <button class="btn fire block" id="mr" ${mis ? '' : 'disabled'}>${mis ? `Fix my mistakes (${mis} waiting)` : (all.length ? 'Come back tomorrow' : 'Nothing to fix')}</button>
      <button class="btn ghost block" id="nb" style="margin-top:8px" ${all.length ? '' : 'disabled'}>${Look.icon('book')} Open the notebook</button></div>
    ${window.Speak ? Speak.cardHtml() : ''}
    ${window.Listen ? Listen.cardHtml() : ''}
    ${window.Stories ? Stories.cardHtml() : ''}
    ${window.Coach ? Coach.cardHtml() : ''}
    ${window.Tests ? Tests.cardHtml() : ''}
    <div class="card"><h3>${Look.icon('chart')} Your memory</h3>
      <div class="row"><div class="grow">Learning</div><b>${learning}</b></div>
      <div class="row"><div class="grow">Known well (reviewed 3+ times correctly)</div><b>${knownCount()}</b></div></div>`;
  $('#rv').onclick = () => startReview();
  $('#mr').onclick = () => startMistakes();
  $('#nb').onclick = () => mistakesNotebook();
  if (window.Speak) Speak.wire(v);
  if (window.Listen) Listen.wire(v);
  if (window.Stories) Stories.wire(v);
  if (window.Coach) Coach.wire(v);
  if (window.Tests) Tests.wire(v);
}
function mistakesNotebook(filter = 'all') {
  const t = today();
  const all = mistakesList().sort((a, b) => mLast(b).localeCompare(mLast(a)) || mistakeOrder(a, b));
  const inF = (m, f) => f === 'all' || (f === 'weak' ? isWeak(m) : (f === 'words' ? (m.kind === 'item' || m.kind === 'verb') : (m.kind !== 'item' && m.kind !== 'verb')));
  const shown = all.filter((m) => inF(m, filter));
  const ago = (d) => { const n = daysBetween(d, t); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
  const rows = shown.map((m) => {
    const w = mistakeView(m);
    const chips = [`<span class="pchip kind">${esc(w.label)}</span>`];
    if (isWeak(m)) chips.push('<span class="pchip warn">Weak</span>');
    if (m.okDay === t) chips.push('<span class="pchip ok">Fixed once today</span>');
    else if (m.okDay) chips.push('<span class="pchip ok">Right once</span>');
    return `<li class="row nb-row">${w.say ? speakBtn(w.say) : '<span class="speak-gap"></span>'}<div class="grow"><div class="small muted">${esc(w.q)}</div><div class="es">${esc(w.a)}</div>
      <div class="nb-meta small muted">${chips.join('')} Unit ${esc(w.unit)} · missed ${misses(m)}× · last ${ago(mLast(m))}</div></div></li>`;
  }).join('');
  const tabs = [['all', 'All'], ['weak', 'Weak'], ['words', 'Words'], ['sent', 'Sentences']]
    .map(([k, l]) => `<button class="btn small ${k === filter ? '' : 'ghost'}" data-nbf="${k}">${l} ${all.filter((m) => inF(m, k)).length}</button>`).join('');
  const waiting = mistakesWaiting().length;
  pageShell('Mistakes notebook', `<div class="card"><p class="small muted">Everything you got wrong in ${esc(langName())}, newest first. Get each one right on two different days to clear it.</p>
    <div class="row wrap">${tabs}</div>
    ${waiting ? `<button class="btn fire block" id="nbFix" style="margin-top:10px">Fix my mistakes (${waiting} waiting)</button>` : ''}</div>
    <div class="card">${rows ? `<ul class="list">${rows}</ul>` : '<p class="muted">Nothing here.</p>'}</div>`);
  $$('[data-nbf]').forEach((b) => b.onclick = () => mistakesNotebook(b.dataset.nbf));
  const f = $('#nbFix'); if (f) f.onclick = () => startMistakes();
}

/* ---------------- Progress tab ---------------- */
function weekDays(offset = 0) {
  const out = []; for (let i = 6; i >= 0; i--) out.push(addDays(today(), -i - offset)); return out;
}
function sumDays(ds) {
  const t = { xp: 0, lessons: 0, reviews: 0, correct: 0, total: 0, met: 0, skills: {} };
  ds.forEach((d) => {
    const r = S.P.days[d]; if (!r) return;
    t.xp += r.xp; t.lessons += r.lessons || 0; t.reviews += r.reviews || 0; t.correct += r.correct || 0; t.total += r.total || 0;
    if (r.xp >= S.P.settings.dailyGoal) t.met++;
    Object.entries(r.skills || {}).forEach(([k, [c, n]]) => { const s = t.skills[k] = t.skills[k] || [0, 0]; s[0] += c; s[1] += n; });
  });
  return t;
}
function renderProgress(v) {
  const lv = levelInfo(); const st = streakInfo();
  const wk = weekDays(); const w = sumDays(wk); const pw = sumDays(weekDays(7));
  const goal = S.P.settings.dailyGoal;
  const max = Math.max(goal * 1.25, ...wk.map((d) => (S.P.days[d] || {}).xp || 0));
  const dn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const bars = wk.map((d) => {
    const r = S.P.days[d] || {}; const x = r.xp || 0;
    const [y, m, dd] = d.split('-').map(Number); const wd = dn[new Date(y, m - 1, dd).getDay()];
    return `<div class="col"><span class="v">${x || (r.frozen ? Look.icon('snow') : '')}</span><div class="b ${r.frozen && !x ? 'frozen' : (x >= goal ? 'met' : '')}" style="height:${r.frozen && !x ? 8 : (x / max) * 100}%"></div><span class="d ${d === today() ? 'today' : ''}">${wd}</span></div>`;
  }).join('');
  const trend = pw.xp ? Math.round(((w.xp - pw.xp) / pw.xp) * 100) : null;
  const skills = ['reading', 'writing', 'listening', 'speaking'].map((k) => {
    const [c, n] = w.skills[k] || [0, 0];
    return `<div class="skillrow"><span>${Look.icon({ reading: 'book', writing: 'pen', listening: 'headphones', speaking: 'speech' }[k])} ${k[0].toUpperCase() + k.slice(1)}</span><div class="bar dark"><i style="width:${n ? (c / n) * 100 : 0}%"></i></div><span class="small muted">${n ? Math.round((c / n) * 100) + '% · ' + n : '—'}</span></div>`;
  }).join('');
  v.innerHTML = `<h1>Progress</h1>
    <div class="card"><div class="row"><div class="lvl-star">${Look.icon('star')}</div><div class="grow"><h3>Level ${lv.level}</h3><div class="bar dark purple"><i style="width:${(lv.into / lv.need) * 100}%"></i></div><div class="small muted">${lv.into} / ${lv.need} XP to level ${lv.level + 1} · ${lv.total} XP in total</div></div></div></div>
    <div class="stat-grid"><div class="stat fire"><div class="v">${Look.icon('flame')} ${st.streak}</div><div class="l">Day streak</div></div><div class="stat"><div class="v">${Look.icon('trophy')} ${bestStreak()}</div><div class="l">Best streak</div></div><div class="stat"><div class="v">${Look.icon('snow', 'ice-c')} ${S.P.freezes}</div><div class="l">Freezes</div></div></div>
    ${window.Motivate ? Motivate.progressHtml() : ''}
    <div class="card"><h3>Last 7 days</h3>
      <div class="week"><div class="goal-line" style="bottom:${(goal / max) * 100 * 0.78 + 22}%"></div>${bars}</div>
      <p class="small muted">Red = daily goal met · gold = some practice · blue = streak freeze used</p>
      <div class="stat-grid"><div class="stat xp"><div class="v">${w.xp}</div><div class="l">XP</div></div><div class="stat"><div class="v">${w.met}/7</div><div class="l">Goal days</div></div><div class="stat ok"><div class="v">${w.total ? Math.round((w.correct / w.total) * 100) + '%' : '—'}</div><div class="l">Accuracy</div></div></div>
      <div class="row"><div class="grow">Lessons completed</div><b>${w.lessons}</b></div>
      <div class="row"><div class="grow">Review sessions</div><b>${w.reviews}</b></div>
      <div class="row"><div class="grow">Compared with last week</div><b>${trend === null ? (w.xp ? 'first week!' : '—') : (trend >= 0 ? '▲ ' : '▼ ') + Math.abs(trend) + '%'}</b></div>
    </div>
    <div class="card"><h3>Skills this week</h3>${skills}<p class="small muted">Accuracy on first tries, and the number of exercises.</p></div>
    <div class="card"><h3>Course</h3>
      <div class="row"><div class="grow">Lessons finished</div><b>${Object.keys(S.P.lessonsDone).filter((l) => S.idx.lessons[l]).length} / ${Object.keys(S.idx.lessons).length}</b></div>
      <div class="row"><div class="grow">Words &amp; phrases learning</div><b>${Object.keys(S.P.cards).filter((id) => S.idx.items[id]).length}</b></div>
      <div class="row"><div class="grow">Known well</div><b>${knownCount()}</b></div></div>`;
  if (window.Motivate) Motivate.wireProgress(v);
}

/* ---------------- Settings tab ---------------- */
function renderSettings(v) {
  const locale = S.idx.locale;
  const vs = Speech.langVoices(locale); const cur = Speech.voice(locale);
  const packs = S.packs.slice().sort((a, b) => a.language.target.localeCompare(b.language.target) || a.unit.order - b.unit.order);
  v.innerHTML = `<h1>Settings</h1>
    <div class="card"><h3>${Look.icon('book')} Lesson packs</h3>
      ${packs.length ? `<ul class="list">${packs.map((p) => `<li class="row"><span class="lang-code">${esc(p.language.target.toUpperCase())}</span><div class="grow"><b>${esc(p.unit.title)}</b><div class="small muted">Section ${esc(p.source.section)} · version ${p.packVersion || 1} · ${p.lessons.length} lessons</div></div><button class="btn small ghost" data-del="${esc(p.packId)}">Remove</button></li>`).join('')}</ul>` : '<p class="muted">No packs yet.</p>'}
      ${window.Listen ? Listen.packsHtml() : ''}
      ${window.Stories ? Stories.packsHtml() : ''}
      ${window.Coach ? Coach.packsHtml() : ''}
      ${window.Tests ? Tests.packsHtml() : ''}
      <button class="btn block" id="impBtn">Import lesson pack</button>
      <p class="small muted">Importing a newer version of a pack keeps your progress. Listening files are imported the same way.</p></div>
    <div class="card"><h3>${Look.icon('target')} Daily goal</h3><div class="seg">${[10, 20, 30, 50].map((g) => `<button data-goal="${g}" class="${S.P.settings.dailyGoal === g ? 'on' : ''}">${g} XP</button>`).join('')}</div>
      <p class="small muted">About ${Math.round(S.P.settings.dailyGoal / 30)}–${Math.ceil(S.P.settings.dailyGoal / 20)} lesson(s) a day. Your streak grows on any day you finish a lesson or review.</p></div>
    ${window.Sync ? Sync.cardHtml() : ''}
    ${window.Plan ? Plan.settingsHtml() : ''}
    <div class="card"><h3>${Look.icon('moon')} Appearance</h3><div class="seg">${[['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button data-theme-set="${k}" class="${Look.Theme.get() === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="small muted">Automatic follows your device's light or dark setting. This choice is kept separately on each device.</p></div>
    <div class="card"><h3>${Look.icon('speaker')} Speech</h3>
      <div class="set-row"><span class="lbl">${esc(langName())} voice</span>${vs.length ? `<select id="voiceSel">${vs.map((x) => `<option value="${esc(x.voiceURI)}" ${cur && cur.voiceURI === x.voiceURI ? 'selected' : ''}>${esc(x.name)} (${esc(x.lang)})</option>`).join('')}</select>` : `<span class="accent-warn small">No ${esc(langName())} voice found</span>`}</div>
      <div class="set-row"><span class="lbl">Speaking speed</span><div class="seg">${[[0.8, 'Slower'], [0.95, 'Normal'], [1.1, 'Faster']].map(([r, l]) => `<button data-rate="${r}" class="${S.P.settings.rate === r ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="set-row"><span class="lbl">Test</span><button class="btn small ghost" id="tVoice">${Look.icon('speaker')} Play</button><button class="btn small ghost" id="tMic">${Look.icon('mic')} Microphone</button></div>
      <div class="set-row"><span class="lbl">Sound effects</span><div class="seg"><button data-snd="1" class="${S.P.settings.sound ? 'on' : ''}">On</button><button data-snd="0" class="${S.P.settings.sound ? '' : 'on'}">Off</button></div></div>
      ${window.Motivate ? Motivate.settingsRow() : ''}
      <p class="small muted">${vs.length ? '' : 'Add a voice: on Android, Settings → General management → Text-to-speech → Google → install Spanish. On Windows, Settings → Time & language → Speech → Add voices → Spanish (Spain). '}Speech recognition (speaking exercises) needs an internet connection. Offline, speaking exercises switch to "say it aloud and check yourself".</p></div>
    <div class="card"><h3>${Look.icon('save')} Backup &amp; move to another device</h3>
      <p class="small muted">The backup file holds your progress and lesson packs. Restore it on your other device to bring it up to date: progress from both devices is combined, nothing is lost.</p>
      <div class="row wrap"><button class="btn" id="bkBtn">Save backup file</button>${navigator.canShare ? '<button class="btn ghost" id="shBtn">Share backup…</button>' : ''}<button class="btn ghost" id="rsBtn">Restore from backup</button></div>
      <p class="small muted">Last saved: ${S.P.lastBackup ? new Date(S.P.lastBackup).toLocaleString() : 'never'}</p></div>
    <div class="card"><h3>ℹ️ App</h3>
      ${S.installEvt ? '<div class="set-row"><span class="lbl">Install on this device</span><button class="btn small" id="instBtn">Install</button></div>' : ''}
      ${window.Motivate ? Motivate.tourRow() : ''}
      <div class="set-row"><span class="lbl">Version</span><span class="muted">${APP_VERSION}</span><button class="btn small ghost" id="updChk">Check for update</button></div>
      <div class="set-row"><span class="lbl">Start over (deletes progress on this device)</span><button class="btn small danger" id="resetBtn">Reset</button></div>
      <div class="set-row"><span class="lbl">Start completely clean (deletes all lessons, practice files and progress${window.Sync && Sync.active() ? ', on all your devices' : ' on this device'})</span><button class="btn small danger" id="eraseBtn">Erase everything</button></div></div>`;
  $('#impBtn').onclick = () => openFile();
  if (window.Listen) Listen.wireSettings(v);
  if (window.Stories) Stories.wireSettings(v);
  if (window.Coach) Coach.wireSettings(v);
  if (window.Tests) Tests.wireSettings(v);
  $$('[data-del]', v).forEach((b) => b.onclick = async () => {
    const ok = await modal('Remove this pack?', '<p>The lessons disappear from this device. Your progress is kept, so importing the pack again brings everything back.</p>', [{ label: 'Cancel', cls: 'ghost' }, { label: 'Remove', cls: 'danger', value: true }]);
    if (!ok) return;
    await DB.delPack(b.dataset.del); S.packs = S.packs.filter((p) => p.packId !== b.dataset.del); buildIndex(); render();
  });
  $$('[data-theme-set]', v).forEach((b) => b.onclick = () => { Look.Theme.set(b.dataset.themeSet); render(); });
  $$('[data-goal]', v).forEach((b) => b.onclick = () => { S.P.settings.dailyGoal = +b.dataset.goal; save(); render(); });
  $$('[data-rate]', v).forEach((b) => b.onclick = () => { S.P.settings.rate = +b.dataset.rate; save(); render(); Speech.say(sampleSentence()); });
  $$('[data-snd]', v).forEach((b) => b.onclick = () => { S.P.settings.sound = b.dataset.snd === '1'; save(); render(); beep(true); });
  const vsel = $('#voiceSel'); if (vsel) vsel.onchange = () => { S.P.settings.voices[locale.slice(0, 2)] = vsel.value; save(); Speech.say(sampleSentence()); };
  $('#tVoice').onclick = () => Speech.say(sampleSentence());
  $('#tMic').onclick = async () => {
    toast('Speak now… say: ' + sampleSentence(), 4000);
    try { const r = await Speech.listen(); toast('I heard: “' + r.text + '”', 4000); }
    catch (e) { toast(speechErrorText(e.code), 5000); }
  };
  if (window.Sync) Sync.wire();
  if (window.Plan) Plan.wireSettings(v);
  if (window.Motivate) Motivate.wireSettings(v);
  $('#bkBtn').onclick = () => backup(false);
  const sh = $('#shBtn'); if (sh) sh.onclick = () => backup(true);
  $('#rsBtn').onclick = () => openFile();
  $('#updChk').onclick = async () => {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (!reg) return toast('Updates work once the app is opened from its web address.');
    await reg.update(); setTimeout(() => toast(S.swWaiting ? 'Update ready – see the Learn tab.' : 'You have the latest version.'), 1500);
  };
  $('#resetBtn').onclick = async () => {
    const ok = await modal('Reset everything on this device?', '<p>This deletes your streak, XP and review progress on <b>this device</b>. Lesson packs stay. Save a backup first if unsure.</p>', [{ label: 'Cancel', cls: 'ghost' }, { label: 'Delete progress', cls: 'danger', value: true }]);
    if (!ok) return;
    const keep = S.P.settings; S.P = freshProgress(); S.P.settings = keep; await save(true); buildIndex(); render(); toast('Progress reset.');
  };
  $('#eraseBtn').onclick = async () => {
    const all = window.Sync && Sync.active();
    const what = '<p>This deletes <b>all lessons, all practice files, your streak, XP and all review progress</b>. It cannot be undone.</p>';
    const where = all ? '<p>It clears this device and the online copy now. Your other devices clear themselves the next time you open Hablo there with internet. Your settings and reminder times stay.</p>'
      : `<p>It clears <b>this device only</b>.${window.Sync && Sync.enabled() ? ' You are not signed in to sync, so your online copy stays and would come back when you sign in. To clear everything everywhere, press Cancel and sign in first.' : ''}</p>`;
    const ok = await modal('Erase everything?', what + where, [{ label: 'Cancel', cls: 'ghost' }, { label: 'Erase everything', cls: 'danger', value: true }]);
    if (!ok) return;
    if (all && !navigator.onLine) return void modal('No internet', '<p>Nothing was erased. Connect to the internet and try again, so the online copy is cleared too.</p>');
    toast('Erasing…', 8000);
    try { if (window.Sync) await Sync.eraseEverything(); }
    catch (e) { modal('Nothing was erased', `<p>${esc(e.message || String(e))}</p>`); }
  };
  wireBanners();
}
const sampleSentence = () => ({ es: 'Hola, ¿qué tal? Me encanta aprender español.', fr: 'Bonjour, ça va ? J’adore apprendre le français.' }[S.P.lang] || 'Hola');
function speechErrorText(code) {
  return ({
    offline: 'You are offline. Speech recognition needs internet.',
    network: 'Speech recognition needs internet; it could not connect.',
    'not-allowed': 'The microphone is blocked. Allow it for this app in the browser settings (tap the padlock next to the address).',
    'service-not-allowed': 'Speech recognition is not allowed in this browser.',
    'no-speech': 'I did not hear anything. Try again, a little closer to the microphone.',
    'audio-capture': 'No microphone found.',
    unsupported: 'This browser has no speech recognition. Use Chrome or Edge.'
  })[code] || ('Speech recognition problem: ' + code);
}

/* ---------------- import / backup ---------------- */
function openFile() { const f = $('#fileInput'); f.value = ''; f.click(); }
$('#fileInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  for (const f of files) {
    try {
      const txt = await f.text();
      const data = JSON.parse(txt.replace(/^﻿/, ''));
      if (data.format === 'lh-lessonpack') await importPack(data);
      else if (data.format === 'lh-listening') await Listen.importPack(data);
      else if (data.format === 'lh-stories') await Stories.importPack(data);
      else if (data.format === 'lh-grammar') await Coach.importPack(data);
      else if (data.format === 'lh-tests') await Tests.importPack(data);
      else if (data.format === 'hablo-backup') await restoreBackup(data);
      else throw new Error('This file is not a lesson pack or a backup.');
    } catch (err) {
      await modal('Could not open ' + f.name, `<p>${esc(err.message || err)}</p>`);
    }
  }
});
function validatePack(p) {
  const errs = [];
  if (p.formatVersion !== 1) errs.push('Unsupported format version ' + p.formatVersion + '. Update the app.');
  if (!p.packId) errs.push('Missing packId.');
  if (!p.language || !p.language.target) errs.push('Missing language.');
  if (!p.unit || typeof p.unit.order !== 'number') errs.push('Missing unit.');
  if (!p.items || !Array.isArray(p.items.vocab)) errs.push('Missing items.');
  if (!Array.isArray(p.lessons) || !p.lessons.length) errs.push('No lessons.');
  const types = new Set(['choose', 'match_pairs', 'fill_blank', 'word_bank', 'translate', 'listen_choose', 'listen_type', 'listen_fill', 'read_choose', 'speak_repeat', 'speak_answer', 'write_free']);
  (p.lessons || []).forEach((L) => (L.exercises || []).forEach((x) => { if (!types.has(x.type)) errs.push('Unknown exercise type ' + x.type + ' in ' + x.id); }));
  if (errs.length) throw new Error(errs.slice(0, 5).join(' '));
  ['vocab', 'phrases', 'sentences', 'grammar'].forEach((k) => { p.items[k] = p.items[k] || []; });
}
async function importPack(p) {
  validatePack(p);
  const old = S.packs.find((x) => x.packId === p.packId);
  if (old && (old.packVersion || 1) > (p.packVersion || 1)) {
    const ok = await modal('Older version', `<p>This device already has version ${old.packVersion} of this pack. Replace it with older version ${p.packVersion || 1}?</p>`, [{ label: 'Keep current', cls: 'ghost' }, { label: 'Replace', value: true }]);
    if (!ok) return;
  }
  await DB.putPack(p);
  S.packs = S.packs.filter((x) => x.packId !== p.packId).concat([p]);
  if (!S.packs.some((x) => x.language.target === S.P.lang) || S.packs.length === 1) S.P.lang = p.language.target;
  save(); buildIndex();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  S.tab = 'learn'; render();
  toast((old ? 'Updated: ' : 'Added: ') + p.unit.title + ' (' + p.lessons.length + ' lessons)', 3500);
}
async function backup(share) {
  S.P.lastBackup = new Date().toISOString(); await save(true);
  const data = { format: 'hablo-backup', version: 1, app: APP_VERSION, savedAt: S.P.lastBackup, device: navigator.userAgent.includes('Android') ? 'phone' : 'pc', progress: S.P, packs: S.packs, listening: S.listen || {}, stories: S.stories || {}, grammar: S.grammar || {}, tests: S.tests || {} };
  const name = `hablo-backup-${today()}-${data.device}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  if (share) {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Hablo backup' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup saved: ' + name + ' (in Downloads)', 4000);
  if (S.tab === 'settings') render();
}
/* Combine a backup with this device's progress (manual sync until v2). */
function mergeProgress(a, b) {
  const out = JSON.parse(JSON.stringify(a));
  for (const [d, r] of Object.entries(b.days || {})) {
    const o = out.days[d];
    if (!o) { out.days[d] = r; continue; }
    ['xp', 'lessons', 'reviews', 'correct', 'total'].forEach((k) => { o[k] = Math.max(o[k] || 0, r[k] || 0); });
    o.frozen = !!(o.frozen || r.frozen);
    for (const [k, v] of Object.entries(r.skills || {})) { const s = o.skills[k] || [0, 0]; o.skills[k] = [Math.max(s[0], v[0]), Math.max(s[1], v[1])]; }
  }
  for (const [id, c] of Object.entries(b.cards || {})) { const o = out.cards[id]; if (!o || (c.last || '') > (o.last || '')) out.cards[id] = c; }
  for (const [id, l] of Object.entries(b.lessonsDone || {})) {
    const o = out.lessonsDone[id];
    out.lessonsDone[id] = o ? { bestAcc: Math.max(o.bestAcc, l.bestAcc), times: Math.max(o.times, l.times), last: (o.last > l.last ? o.last : l.last) } : l;
    const f = o && [o.first, l.first].filter(Boolean).sort()[0]; if (f) out.lessonsDone[id].first = f;
  }
  Object.assign(out.mistakes, b.mistakes || {});
  out.freezes = Math.max(out.freezes, b.freezes || 0);
  return out;
}
async function restoreBackup(data) {
  const n = (data.packs || []).length;
  const ok = await modal('Restore this backup?', `<p>Saved ${data.savedAt ? new Date(data.savedAt).toLocaleString() : ''} on the ${esc(data.device || 'other device')}. It holds ${n} lesson pack(s).</p><p>Progress from the backup will be <b>combined</b> with the progress on this device.</p>`, [{ label: 'Cancel', cls: 'ghost' }, { label: 'Restore', value: true }]);
  if (!ok) return;
  for (const p of data.packs || []) {
    const old = S.packs.find((x) => x.packId === p.packId);
    if (!old || (old.packVersion || 1) < (p.packVersion || 1)) { await DB.putPack(p); S.packs = S.packs.filter((x) => x.packId !== p.packId).concat([p]); }
  }
  if (data.listening && window.Listen) await Listen.merge(data.listening);
  if (data.stories && window.Stories) await Stories.merge(data.stories);
  if (data.grammar && window.Coach) await Coach.merge(data.grammar);
  if (data.tests && window.Tests) await Tests.merge(data.tests);
  if (data.progress) S.P = mergeProgress(S.P, data.progress);
  await save(true); buildIndex(); S.tab = 'learn'; render();
  toast('Backup restored and combined.', 3500);
}

/* ---------------- sessions (lesson / review / mistakes) ---------------- */
let SES = null;
function closeSession() {
  if (window.Speak) Speak.forget();
  if (window.Listen) Listen.stop();
  if (window.Stories) Stories.stop();
  if (window.Tests) Tests.stop();
  Speech.stop(); if ('speechSynthesis' in window) speechSynthesis.cancel();
  $('#session').classList.add('hidden'); $('#session').innerHTML = ''; SES = null; render();
  if (window.Sync) Sync.soon(1500);
}
async function confirmQuit() {
  if (!SES || SES.finished || SES.pos === 0) return closeSession();
  const ok = await modal('Quit now?', '<p>You will lose the progress of this session.</p>', [{ label: 'Keep going', cls: '' }, { label: 'Quit', cls: 'ghost', value: true }]);
  if (ok) closeSession();
}
function startLesson(lessonId, showTips) {
  const L = S.idx.lessons[lessonId];
  SES = { mode: 'lesson', lesson: L, queue: L.exercises.map((e) => S.idx.ex[e.id]), pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now() };
  const s = $('#session'); s.classList.remove('hidden');
  if (showTips && (L.teaches || []).length) return showTipsScreen(L);
  nextExercise();
}
function showTipsScreen(L) {
  const s = $('#session');
  const tips = (L.teaches || []).map((id) => S.idx.items[id]).filter(Boolean);
  s.innerHTML = `<div class="s-inner"><div class="s-top"><button class="x" id="sx">✕</button><b class="grow">Before you start</b></div>
    <div class="s-body tips"><h2>${esc(L.title)}</h2><p class="muted">${esc(L.goal)}</p>${tips.map(itemTipHtml).join('')}</div>
    <div class="s-foot"><button class="btn" id="go">Start lesson</button></div></div>`;
  $('#sx').onclick = closeSession;
  $('#go').onclick = nextExercise;
}
/* The unit being worked on now: the highest unit with a finished lesson. */
function latestUnit() {
  let u = 0;
  for (const id of Object.keys(S.P.lessonsDone)) { const L = S.idx.lessons[id]; if (!L) continue; const p = S.idx.packs.find((x) => x.packId === L.packId); if (p && p.unit.order > u) u = p.unit.order; }
  return u;
}
/* Review: due cards, 2-3 mistakes, and at least a third from earlier units. */
function buildReview() {
  const unitOrder = {}; S.idx.packs.forEach((p) => { unitOrder[p.packId] = p.unit.order; });
  const unitOf = (id) => unitOrder[S.idx.items[id].packId] || 0;
  const cur = latestUnit();
  const mis = mistakesWaiting().sort((a, b) => (isWeak(b) - isWeak(a)) || mistakeOrder(a, b)).slice(0, 3);
  const misQ = mis.map(mistakeExercise).filter(Boolean);
  const skip = new Set(mis.filter((m) => m.kind === 'item').map((m) => m.id));
  const room = REVIEW_SIZE - misQ.length;
  let ids = dueCards().filter((id) => !skip.has(id)).slice(0, room);
  const fresh = new Set();
  const want = Math.ceil(REVIEW_SIZE / 3);
  const early = (id) => unitOf(id) < cur;
  const have = ids.filter(early).length;
  if (cur > 1 && have < want) {
    const chosen = new Set(ids);
    const older = Object.keys(S.P.cards).filter((id) => S.idx.items[id] && early(id) && !chosen.has(id) && !skip.has(id))
      .sort((a, b) => (S.P.cards[a].last || '').localeCompare(S.P.cards[b].last || ''));
    const add = older.slice(0, want - have);
    while (ids.length + add.length > room) { let i = -1; for (let j = ids.length - 1; j >= 0; j--) if (!early(ids[j])) { i = j; break; } if (i < 0) break; ids.splice(i, 1); }
    add.slice(0, room - ids.length).forEach((id) => { ids.push(id); fresh.add(id); });
  }
  if (ids.length + misQ.length < 10) ids = ids.concat(shuffle(newItems().filter((id) => !skip.has(id))).slice(0, 10 - ids.length - misQ.length));
  return { ids, fresh, misQ };
}
function startReview() {
  const { ids, fresh, misQ } = buildReview();
  const queue = shuffle(ids.map((id) => { const d = makeDrill(id); return d && fresh.has(id) ? Object.assign(d, { _fresh: true }) : d; }).filter(Boolean).concat(misQ));
  if (!queue.length) return toast('Nothing to review yet. Finish a lesson first!');
  ids.forEach((id) => { if (!S.P.cards[id]) S.P.cards[id] = { box: 0, due: today(), reps: 0, lapses: 0, first: today() }; });
  SES = { mode: 'review', queue, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now() };
  $('#session').classList.remove('hidden'); nextExercise();
}
/* "Fix my mistakes": about 5 minutes, most-missed first. */
function startMistakes() {
  const list = mistakesWaiting().sort(mistakeOrder).slice(0, FIX_SIZE);
  const queue = shuffle(list).map(mistakeExercise).filter(Boolean);
  if (!queue.length) return toast(mistakesList().length ? 'All your mistakes were fixed once today. Come back tomorrow to clear them.' : 'No mistakes to fix. Nice!');
  SES = { mode: 'mistakes', queue, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now() };
  $('#session').classList.remove('hidden'); nextExercise();
}
const MODE_NAMES = { review: 'Review session', speak: 'Speaking practice', listen: 'Listening practice', story: 'Short story', mistakes: 'Fix my mistakes' };
function sessionTitle() { return SES.mode === 'lesson' ? SES.lesson.title : MODE_NAMES[SES.mode] || 'Practice'; }

function nextExercise() {
  if (!SES) return;
  if (window.Speak) Speak.forget();
  if (window.Listen) Listen.stop();
  if (window.Stories) Stories.stop();
  if (window.Tests) Tests.stop();
  $('#toast').classList.add('hidden');
  if (SES.pos >= SES.queue.length) return finishSession();
  const ex = SES.queue[SES.pos];
  const s = $('#session');
  const firstCount = SES.queue.length - Object.keys(SES.retried).length;
  const prog = Math.min(SES.answered, firstCount) / firstCount;
  s.innerHTML = `<div class="s-inner"><div class="s-top"><button class="x" id="sx" aria-label="Quit">✕</button><div class="bar"><i style="width:${prog * 100}%"></i></div></div>
    <div class="s-body" id="exBody"></div><div id="exFoot"></div></div>`;
  $('#sx').onclick = confirmQuit;
  renderExercise(ex, $('#exBody'), $('#exFoot'));
}
function footHtml(opts = {}) {
  return `<div class="s-foot">${opts.skip ? `<button class="btn ghost" id="skipBtn">${esc(opts.skip)}</button>` : ''}${opts.noCheck ? '' : '<button class="btn" id="checkBtn" disabled>Check</button>'}</div>`;
}

/* Each renderer gets: ex, body, api { ready(bool), done(result) }.
   It returns a check() function for the Check button (or null if it calls done itself). */
const RENDER = {};
function renderExercise(ex, body, foot) {
  const kind = ex.type;
  const isListen = /^listen_/.test(kind);
  const isSpeak = /^speak_/.test(kind);
  const skip = isListen ? "Can't listen now" : isSpeak ? "Can't speak now" : null;
  let check = null;
  const api = {
    ready(on) { const b = $('#checkBtn'); if (b) b.disabled = !on; },
    done(result) { showFeedback(ex, result); }
  };
  foot.innerHTML = footHtml({ skip, noCheck: ['match_pairs', 'speak_repeat', 'speak_answer', 'speak_practice', 'write_free', 'listen_passage', 'listen_read', 'story_listen', 'story_read', 'story_end'].includes(kind) || !!(RENDER[kind] && RENDER[kind].noCheck) });
  const head = `<div class="ex-instr">${esc(ex.instruction || defaultInstr(kind))}</div>`;
  body.innerHTML = head + '<div id="exArea"></div>';
  check = RENDER[kind](ex, $('#exArea'), api);
  addAccentBar($('#exArea'));
  const cb = $('#checkBtn');
  if (cb) cb.onclick = () => { if (!cb.disabled && check) api.done(check()); };
  const sb = $('#skipBtn');
  if (sb) sb.onclick = () => showFeedback(ex, { skipped: true });
  if (ex.hint) body.insertAdjacentHTML('beforeend', `<details class="hint"><summary class="linkbtn">${Look.icon('bulb')} Hint</summary><p>${esc(ex.hint)}</p></details>`);
  if (isListen && ex.audioText) setTimeout(() => Speech.say(ex.audioText), 350);
  const first = $('input.text-in, input.blank-in, textarea.text-in', body);
  if (first && window.matchMedia('(pointer: fine)').matches) first.focus();
}
/* Accent buttons (v1.2.1): a row of the course's special letters under any typed answer.
   Clicking one puts the letter where the cursor is, in the box last used. */
function addAccentBar(area) {
  const boxes = $$('input.text-in, input.blank-in, textarea.text-in', area);
  const L = LANGS[S.P.lang];
  if (!boxes.length || !L || !L.accents) return;
  let target = boxes[0], caps = false;
  boxes.forEach((b) => b.addEventListener('focus', () => { target = b; }));
  const chars = L.accents.split(' ');
  const html = `<div class="accent-bar" id="accBar" role="group" aria-label="Accented letters">${chars.map((c) => `<button type="button" class="acc" data-c="${esc(c)}" tabindex="-1">${esc(c)}</button>`).join('')}<button type="button" class="acc caps" id="accCaps" tabindex="-1" aria-pressed="false" title="Capital letters">Aa</button></div>`;
  const done = $('#wDone', area);
  if (done) done.insertAdjacentHTML('beforebegin', html); else area.insertAdjacentHTML('beforeend', html);
  const bar = $('#accBar', area);
  /* Keep the cursor (and the phone keyboard) in the answer box while clicking. */
  bar.addEventListener('mousedown', (e) => e.preventDefault());
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'accCaps') {
      caps = !caps; b.classList.toggle('on', caps); b.setAttribute('aria-pressed', String(caps));
      $$('.acc[data-c]', bar).forEach((x) => { x.textContent = caps ? x.dataset.c.toUpperCase() : x.dataset.c; });
      return;
    }
    if (!target || target.disabled) return;
    const ch = caps ? b.dataset.c.toUpperCase() : b.dataset.c;
    const st = target.selectionStart ?? target.value.length, en = target.selectionEnd ?? st;
    target.setRangeText(ch, st, en, 'end');
    target.focus({ preventScroll: true });
    target.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function defaultInstr(k) {
  return ({ choose: 'Choose the right answer.', match_pairs: 'Match the pairs.', fill_blank: 'Fill in the gap.', word_bank: 'Build the sentence.', translate: 'Translate.', listen_choose: 'Listen and choose.', listen_type: 'Type what you hear.', listen_fill: 'Listen and fill the gaps.', read_choose: 'Read and answer.', speak_repeat: 'Say this aloud.', speak_answer: 'Answer aloud.', speak_practice: 'Say it aloud.', write_free: 'Write your answer.' })[k];
}
/* Does a text look like target-language text from the pack? (for 🔊 buttons) */
function looksTarget(ex, text) {
  if (ex.speakPrompt) return true;
  const n = stripAcc(norm(text));
  return (ex.itemIds || []).some((id) => { const it = S.idx.items[id]; return it && it.es && n.includes(stripAcc(norm(it.es.split(' / ')[0]))); }) || /[ñ¿¡áéíóú]/i.test(text);
}
document.addEventListener('keydown', (e) => {
  if (!SES) return;
  if (/^[1-9]$/.test(e.key) && !/INPUT|TEXTAREA/.test(e.target.tagName)) {
    const o = $(`#exArea .opt[data-i="${+e.key - 1}"]`); if (o && !o.disabled) o.click(); return;
  }
  if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return;
  const cont = $('#contBtn2'); if (cont) { e.preventDefault(); cont.click(); return; }
  const cb = $('#checkBtn'); if (cb && !cb.disabled) { e.preventDefault(); cb.click(); }
});

function optionsHtml(options) {
  return `<div class="options">${options.map((o, i) => `<button class="opt" data-i="${i}"><span class="k">${i + 1}</span><span>${esc(o)}</span></button>`).join('')}</div>`;
}
function wireOptions(area, api, onSel) {
  let sel = -1;
  $$('.opt', area).forEach((b) => b.onclick = () => {
    $$('.opt', area).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); sel = +b.dataset.i; api.ready(true); onSel && onSel(sel);
  });
  return () => sel;
}
function choiceResult(ex, sel, area) {
  const ok = sel === ex.answer;
  $$('.opt', area).forEach((b) => { b.disabled = true; const i = +b.dataset.i; if (i === ex.answer) b.classList.add('right'); else if (i === sel) b.classList.add('wrong'); });
  return { ok, correct: ex.options[ex.answer] };
}
RENDER.choose = (ex, area, api) => {
  area.innerHTML = `${ex.prompt ? `<div class="ex-prompt">${looksTarget(ex, ex.prompt) ? speakBtn(ex.prompt) : ''}<span class="t">${esc(ex.prompt)}</span></div>` : ''}${optionsHtml(ex.options)}`;
  const get = wireOptions(area, api);
  return () => choiceResult(ex, get(), area);
};
RENDER.read_choose = (ex, area, api) => {
  area.innerHTML = `<div class="passage">${esc(ex.passage)} <span style="float:right">${speakBtn(ex.passage)}</span></div>${ex.prompt ? `<div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>` : ''}${optionsHtml(ex.options)}`;
  const get = wireOptions(area, api);
  return () => choiceResult(ex, get(), area);
};
function listenButtons(text) {
  return `<div class="listen-row"><button class="speak big" data-say="${esc(text)}" aria-label="Play">${Look.icon('speaker')}</button><button class="speak slow" data-say="${esc(text)}" data-slow="1" aria-label="Play slowly">${Look.icon('speaker')}<small>slow</small></button></div>`;
}
RENDER.listen_choose = (ex, area, api) => {
  area.innerHTML = `${listenButtons(ex.audioText)}${ex.prompt ? `<div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>` : ''}${optionsHtml(ex.options)}`;
  const get = wireOptions(area, api);
  return () => Object.assign(choiceResult(ex, get(), area), { transcript: ex.audioText });
};
function typedArea(area, api, placeholder, multiline) {
  area.insertAdjacentHTML('beforeend', multiline ? `<textarea class="text-in" id="tin" placeholder="${esc(placeholder)}" autocapitalize="sentences" spellcheck="false"></textarea>`
    : `<input class="text-in" id="tin" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="sentences" spellcheck="false">`);
  const t = $('#tin'); t.oninput = () => api.ready(t.value.trim().length > 0);
  return t;
}
RENDER.translate = (ex, area, api) => {
  area.innerHTML = `<div class="ex-prompt">${looksTarget(ex, ex.prompt) && !(ex.accept || []).some((a) => looksTarget(ex, a)) ? speakBtn(ex.prompt) : ''}<span class="t">${esc(ex.prompt)}</span></div>`;
  const t = typedArea(area, api, 'Type your answer', false);
  return () => { t.disabled = true; return checkText(t.value, ex.accept); };
};
RENDER.listen_type = (ex, area, api) => {
  area.innerHTML = listenButtons(ex.audioText);
  const t = typedArea(area, api, 'Type what you hear', false);
  return () => { t.disabled = true; return Object.assign(checkText(t.value, ex.accept), { transcript: ex.audioText }); };
};
function blanksHtml(text, cls) {
  const parts = text.split('___');
  return parts.map((p, i) => esc(p) + (i < parts.length - 1 ? `<input class="blank-in ${cls}" data-b="${i}" autocomplete="off" autocapitalize="off" spellcheck="false">` : '')).join('');
}
function wireBlanks(area, api) {
  const ins = $$('.blank-in', area);
  const upd = () => { api.ready(ins.every((i) => i.value.trim())); ins.forEach((i) => { i.style.width = Math.max(7, i.value.length + 2) + 'ch'; }); };
  ins.forEach((i) => i.oninput = upd);
  return ins;
}
function checkBlanks(ins, blanks) {
  let ok = true, accentWarn = false; const fixes = [];
  ins.forEach((inp, i) => {
    const acc = blanks[i] || [''];
    const r = checkText(inp.value, acc);
    inp.disabled = true;
    inp.style.borderBottomColor = r.ok ? 'var(--ok)' : 'var(--bad)';
    if (!r.ok) { ok = false; fixes.push(acc[0]); } else if (r.accentWarn) { accentWarn = true; }
  });
  return { ok, accentWarn, correct: blanks.map((b) => b[0]).join(' … '), wrongParts: fixes };
}
RENDER.fill_blank = (ex, area, api) => {
  if (ex.options && typeof ex.answer === 'number') {
    const parts = ex.text.split('___');
    area.innerHTML = `<div class="fill-text">${esc(parts[0])}<span class="gap-mark" id="gap">&nbsp;</span>${esc(parts.slice(1).join('___'))}</div>${ex.translation ? `<div class="ex-trans">${esc(ex.translation)}</div>` : ''}${optionsHtml(ex.options)}`;
    const get = wireOptions(area, api, (i) => { $('#gap').textContent = ex.options[i]; });
    return () => choiceResult(ex, get(), area);
  }
  area.innerHTML = `<div class="fill-text">${blanksHtml(ex.text, '')}</div>${ex.translation ? `<div class="ex-trans">${esc(ex.translation)}</div>` : ''}`;
  const ins = wireBlanks(area, api);
  const blanks = ex.blanks || (ins.length === 1 ? [ex.accept] : ex.accept.map((a) => [a]));
  return () => {
    const r = checkBlanks(ins, blanks);
    return Object.assign(r, { correct: ex.text.split('___').map((p, i) => esc(p) + (i < blanks.length ? '<u>' + esc(blanks[i][0]) + '</u>' : '')).join(''), html: true });
  };
};
RENDER.listen_fill = (ex, area, api) => {
  area.innerHTML = `${listenButtons(ex.audioText)}<div class="fill-text" style="font-size:17px">${blanksHtml(ex.text, '')}</div>`;
  const ins = wireBlanks(area, api);
  return () => Object.assign(checkBlanks(ins, ex.blanks), { correct: ex.text.split('___').map((p, i) => esc(p) + (i < ex.blanks.length ? '<u>' + esc(ex.blanks[i][0]) + '</u>' : '')).join(''), html: true, transcript: ex.audioText });
};
RENDER.word_bank = (ex, area, api) => {
  const all = shuffle(ex.tiles.concat(ex.distractors || []));
  area.innerHTML = `<div class="ex-prompt">${looksTarget(ex, ex.prompt) && !looksTarget(ex, ex.tiles.join(' ')) ? speakBtn(ex.prompt) : ''}<span class="t">${esc(ex.prompt)}</span></div>
    <div class="answer-line" id="ansLine"></div><div class="tiles" id="bank">${all.map((t, i) => `<button class="tile" data-t="${i}">${esc(t)}</button>`).join('')}</div>`;
  const chosen = [];
  const draw = () => {
    $('#ansLine').innerHTML = chosen.map((i, k) => `<button class="tile" data-k="${k}">${esc(all[i])}</button>`).join('');
    $$('#bank .tile').forEach((b) => b.classList.toggle('used', chosen.includes(+b.dataset.t)));
    $$('#ansLine .tile').forEach((b) => b.onclick = () => { chosen.splice(+b.dataset.k, 1); draw(); });
    api.ready(chosen.length > 0);
  };
  $$('#bank .tile').forEach((b) => b.onclick = () => { if (!chosen.includes(+b.dataset.t)) { chosen.push(+b.dataset.t); draw(); } });
  return () => {
    const said = chosen.map((i) => all[i]).join(' ');
    $$('.tile', area).forEach((b) => { b.disabled = true; });
    return checkText(said, (ex.accept || []).concat([ex.tiles.join(' ')]));
  };
};
RENDER.match_pairs = (ex, area, api) => {
  const left = shuffle(ex.pairs.map((p, i) => ({ t: p[0], i })));
  const right = shuffle(ex.pairs.map((p, i) => ({ t: p[1], i })));
  area.innerHTML = `<div class="pairs"><div class="col">${left.map((x) => `<button class="pair" data-s="L" data-i="${x.i}">${esc(x.t)}</button>`).join('')}</div>
    <div class="col">${right.map((x) => `<button class="pair" data-s="R" data-i="${x.i}">${esc(x.t)}</button>`).join('')}</div></div>`;
  let selL = null, selR = null, errors = 0, matched = 0;
  const tryMatch = () => {
    if (!selL || !selR) return;
    const a = selL, b = selR; selL = selR = null;
    if (a.dataset.i === b.dataset.i) {
      [a, b].forEach((x) => { x.classList.remove('sel'); x.classList.add('matched'); x.disabled = true; });
      matched++;
      if (matched === ex.pairs.length) setTimeout(() => api.done({ ok: errors === 0, correct: ex.pairs.map((p) => p[0] + ' = ' + p[1]).join(' · '), note: errors ? `${errors} wrong match${errors > 1 ? 'es' : ''}.` : '' }), 300);
    } else {
      errors++;
      [a, b].forEach((x) => { x.classList.remove('sel'); x.classList.add('err'); setTimeout(() => x.classList.remove('err'), 500); });
    }
  };
  $$('.pair', area).forEach((b) => b.onclick = () => {
    if (b.dataset.s === 'L') {
      $$('.pair[data-s="L"]', area).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); selL = b;
      if (Speech.canSpeak() && isTargetSide(ex, 0)) Speech.say(b.textContent);
    } else { $$('.pair[data-s="R"]', area).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); selR = b; if (Speech.canSpeak() && isTargetSide(ex, 1)) Speech.say(b.textContent); }
    tryMatch();
  });
  return null;
};
function isTargetSide(ex, side) {
  const sample = ex.pairs.map((p) => p[side]).join(' ');
  const other = ex.pairs.map((p) => p[1 - side]).join(' ');
  const score = (t) => (t.match(/[ñáéíóú¿¡]/gi) || []).length + (ex.itemIds || []).filter((id) => { const it = S.idx.items[id]; return it && it.es && stripAcc(norm(t)).includes(stripAcc(norm(it.es.split(' / ')[0]).replace(/^(el|la|los|las) /, ''))); }).length;
  return score(sample) > score(other);
}

/* Speaking: recognition online; self-check fallback offline or unsupported. */
function speakUI(ex, area, api, judge) {
  const target = ex.type === 'speak_repeat' ? ex.prompt : null;
  const online = navigator.onLine && Speech.canRecognize();
  area.innerHTML = `
    ${ex.type === 'speak_answer' ? `${ex.audioText ? listenButtons(ex.audioText) : ''}<div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>` : `<div class="ex-prompt">${speakBtn(ex.prompt)}<span class="t">${esc(ex.prompt)}</span></div>`}
    ${ex.translation ? `<details class="ex-trans"><summary class="linkbtn">Show English</summary>${esc(ex.translation)}</details>` : ''}
    ${online ? `<button class="mic" id="mic" aria-label="Speak">${Look.icon('mic')}</button><div class="heard" id="heard">Tap the microphone and speak</div>`
    : `<div class="card"><b>${navigator.onLine ? 'Speech recognition is not available in this browser.' : 'You are offline.'}</b><p class="small">Say your answer aloud, then tap “Show answer” and check yourself honestly.</p><button class="btn block" id="selfBtn">Show answer</button></div>`}`;
  if (ex.type === 'speak_answer' && ex.audioText) setTimeout(() => Speech.say(ex.audioText), 350);
  let attempts = 0;
  const selfCheck = () => {
    const models = ex.type === 'speak_repeat' ? [ex.prompt] : ex.modelAnswers;
    area.insertAdjacentHTML('beforeend', `<div class="card"><b>Model answer${models.length > 1 ? 's' : ''}:</b>${models.map((m) => `<div class="model row">${speakBtn(m)}<span>${esc(m)}</span></div>`).join('')}
      <div class="row" style="margin-top:12px"><button class="btn ghost grow" id="selfNo">Not yet</button><button class="btn okc grow" id="selfYes">I said it right</button></div></div>`);
    $('#selfNo').onclick = () => api.done({ ok: false, self: true, correct: models[0] });
    $('#selfYes').onclick = () => api.done({ ok: true, self: true, correct: models[0] });
    const sb = $('#selfBtn'); if (sb) sb.disabled = true;
  };
  const sbtn = $('#selfBtn'); if (sbtn) sbtn.onclick = selfCheck;
  const mic = $('#mic');
  if (!mic) return null;
  let busy = false;
  mic.onclick = async () => {
    if (busy) { Speech.stop(); return; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    busy = true; mic.classList.add('rec'); $('#heard').textContent = 'Listening…';
    try {
      const r = await Speech.listen(S.idx.locale, (t) => { $('#heard').textContent = t || 'Listening…'; });
      busy = false; mic.classList.remove('rec'); attempts++;
      $('#heard').textContent = '“' + r.text + '”';
      const v = judge(r.alts);
      if (v.ok || attempts >= 3) return api.done(Object.assign(v, { heard: r.text }));
      $('#heard').innerHTML = `“${esc(r.text)}”<br><span class="accent-warn">${esc(v.retryMsg || 'Not quite. Try again.')} (${3 - attempts} tr${3 - attempts === 1 ? 'y' : 'ies'} left)</span>`;
    } catch (e) {
      busy = false; mic.classList.remove('rec');
      $('#heard').textContent = speechErrorText(e.code);
      if (['offline', 'network', 'not-allowed', 'service-not-allowed', 'unsupported', 'audio-capture'].includes(e.code) && !$('#selfNo')) {
        area.insertAdjacentHTML('beforeend', `<p class="small muted" style="text-align:center">You can check yourself instead:</p>`); selfCheck();
      }
    }
  };
  return null;
}
RENDER.speak_repeat = (ex, area, api) => speakUI(ex, area, api, (alts) => {
  const best = Math.max(...alts.map((a) => wordMatch(a, ex.prompt)));
  return { ok: best >= 0.8, correct: ex.prompt, note: `Match: ${Math.round(best * 100)}%`, retryMsg: `Match ${Math.round(best * 100)}% – you need 80%.` };
});
RENDER.speak_answer = (ex, area, api) => speakUI(ex, area, api, (alts) => {
  const must = ex.mustIncludeAny || [];
  const hit = alts.some((a) => {
    const n = stripAcc(norm(a));
    return must.length ? must.some((m) => n.includes(stripAcc(norm(m)))) : n.split(' ').length >= 3;
  });
  return { ok: hit, correct: ex.modelAnswers[0], models: ex.modelAnswers, retryMsg: must.length ? 'Try to use: ' + must.slice(0, 3).join(' / ') : 'Say a full sentence.' };
});
RENDER.write_free = (ex, area, api) => {
  area.innerHTML = `<div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>`;
  const t = typedArea(area, api, 'Write in ' + langName() + '…', true);
  area.insertAdjacentHTML('beforeend', `<button class="btn block" id="wDone" style="margin-top:12px" disabled>Done – compare</button>`);
  const wd = $('#wDone');
  t.addEventListener('input', () => { wd.disabled = t.value.trim().split(/\s+/).length < 3; });
  wd.onclick = () => {
    t.disabled = true; wd.remove(); const ab = $('#accBar'); if (ab) ab.remove();
    area.insertAdjacentHTML('beforeend', `<div class="card"><b>Check your writing:</b><div class="checklist">${(ex.checklist || []).map((c, i) => `<label><input type="checkbox" data-c="${i}"><span>${esc(c)}</span></label>`).join('')}</div>
      <b>Model answer:</b>${ex.modelAnswers.map((m) => `<div class="model">${esc(m)}</div>`).join('')}
      <p class="small muted">Tick each point your text gets right.</p>
      <div class="row"><button class="btn ghost grow" id="wNo">Needs work</button><button class="btn okc grow" id="wYes">I'm happy with it</button></div></div>`);
    $('#wNo').onclick = () => api.done({ ok: false, self: true, correct: ex.modelAnswers[0], quiet: true });
    $('#wYes').onclick = () => api.done({ ok: true, self: true, correct: ex.modelAnswers[0], quiet: true });
    $('#wYes').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  return null;
};

/* Feedback + bookkeeping after each exercise. */
function showFeedback(ex, r) {
  if (!SES || SES.locked) return;
  SES.locked = true;
  const accBar = $('#accBar'); if (accBar) accBar.remove();
  const key = ex.id + (ex._review ? '#r' : '') + (ex._mkey ? '#m' : '');
  const first = !(key in SES.firstTry);
  if (!r.skipped) {
    if (first) {
      SES.firstTry[key] = r.ok; SES.answered++;
      if (r.ok) SES.correct++;
      recordSkill(ex.skill || 'reading', r.ok);
      const ids = ex._review ? [ex._review] : (ex.itemIds || []);
      ids.forEach((id) => srUpdate(id, r.ok, ex._fresh));
      if (window.Speak) Speak.graded(ex, r.ok);
      if (window.Listen) Listen.graded(ex, r.ok);
      if (window.Stories) Stories.graded(ex, r.ok);
      if (window.Coach) Coach.graded(ex, r.ok);
      if (window.Tests) Tests.graded(ex, r.ok);
      if (r.ok) r.fixed = noteRight(ex);
      else addMistake(ex);
      // a wrong answer comes back once at the end (before the closing screen of a listening session)
      if (!r.ok && !SES.retried[key] && !SES.noRetry) { SES.retried[key] = true; SES.queue.splice(SES.queue.length - (SES.keepLast ? 1 : 0), 0, ex); }
      if (r.fixed === 'cleared') SES.cleared = (SES.cleared || 0) + 1;
    }
    // a right answer on the retry within the same session does not clear the mistake
    save();
  } else {
    if (first) { SES.firstTry[key] = null; SES.answered++; }
  }
  beep(r.skipped ? true : r.ok);
  const fb = document.createElement('div');
  let cls, title, bodyH = '';
  if (r.skipped) { cls = 'neutral'; title = 'Skipped – no penalty'; bodyH = ex.audioText ? `<div>${esc(ex.audioText)}</div>` : (ex.prompt ? `<div>${esc(ex.prompt)}</div>` : ''); }
  else if (r.ok) {
    cls = 'ok'; title = pick(['¡Muy bien!', '¡Excelente!', '¡Perfecto!', 'Correct!', '¡Genial!']);
    if (r.accentWarn) bodyH += `<div class="accent-warn">Watch the accent: ${esc(r.correct)}</div>`;
    if (r.html && ex.type === 'speak_practice') bodyH += `<div class="sp-target">${r.correct}</div>`;
  } else {
    cls = 'bad'; title = r.self ? 'Keep practising' : 'Not quite';
    if (!r.quiet) bodyH += `<div>Correct answer: <b>${r.html ? r.correct : esc(r.correct)}</b></div>`;
    if (r.heard) bodyH += `<div class="small">I heard: “${esc(r.heard)}”</div>`;
  }
  if (r.models && r.models.length > 1 && !r.skipped) bodyH += `<div class="small">Also: ${r.models.slice(1).map(esc).join(' · ')}</div>`;
  if (r.note && !r.skipped) bodyH += `<div class="small">${esc(r.note)}</div>`;
  if (ex.explain && !r.skipped) bodyH += `<div class="small" style="margin-top:4px">${Look.icon('bulb')} ${esc(ex.explain)}</div>`;
  if (r.transcript && !r.ok && !r.skipped) bodyH += `<div class="small" style="margin-top:4px">${Look.icon('headphones')} ${esc(r.transcript)}</div>`;
  if (ex.ref) bodyH += `<div class="small muted" style="margin-top:4px">${Look.icon('book')} ${esc(ex.ref)}</div>`;
  if (r.fixed === 'cleared') bodyH += `<div class="small fixed-note">${Look.icon('check')} Fixed: out of your mistakes notebook.</div>`;
  else if (r.fixed === 'once') bodyH += `<div class="small fixed-note">${Look.icon('check')} Right once. Get it right on another day to clear it.</div>`;
  fb.className = 'feedback ' + cls;
  fb.innerHTML = `<div class="fb-title">${Look.icon(r.skipped ? 'skip' : r.ok ? 'check' : 'cross', 'fb-ic')} ${esc(title)}</div><div class="fb-body">${bodyH}</div><button class="btn" id="contBtn2">Continue</button>`;
  const foot = $('#exFoot'); foot.innerHTML = ''; foot.appendChild(fb);
  $$('#exArea button.opt, #exArea .tile, #exArea .mic').forEach((b) => { b.disabled = true; });
  if (r.skipped && /^listen_|^speak_/.test(ex.type)) SES.skipKind = ex.type.split('_')[0];
  $('#contBtn2').onclick = () => {
    SES.locked = false; SES.pos++;
    // "Can't listen/speak now" skips the rest of that kind for this session.
    if (SES.skipKind) {
      const kind = SES.skipKind;
      SES.queue = SES.queue.slice(0, SES.pos).concat(SES.queue.slice(SES.pos).filter((x) => !x.type.startsWith(kind + '_')));
      SES.skipKind = null;
    }
    nextExercise();
  };
  setTimeout(() => { const c = $('#contBtn2'); if (c) c.focus({ preventScroll: true }); }, 50);
}

function finishSession() {
  SES.finished = true;
  const graded = Object.values(SES.firstTry).filter((v) => v !== null);
  const acc = graded.length ? graded.filter(Boolean).length / graded.length : 1;
  let xp = 0;
  if (SES.onFinish) SES.onFinish(acc); // grammar coach: the point's own card (1.8.0); unit tests (1.9.0)
  if (SES.mode === 'lesson') {
    const L = SES.lesson;
    xp = lessonXP(L) + (acc === 1 ? 5 : 0);
    const d = S.P.lessonsDone[L.id];
    S.P.lessonsDone[L.id] = { bestAcc: Math.max(d ? d.bestAcc : 0, acc), times: (d ? d.times : 0) + 1, last: today() };
    const first = d ? d.first : today(); if (first) S.P.lessonsDone[L.id].first = first;
  } else {
    xp = graded.filter(Boolean).length * 2 + (graded.length >= 5 ? 5 : 0) + (SES.xpBonus || 0);
  }
  const info = xp > 0 ? addXP(xp, { lesson: SES.mode === 'lesson', review: SES.mode !== 'lesson' }) : { streak: streakInfo().streak };
  save(true);
  const mins = Math.max(1, Math.round((Date.now() - SES.started) / 60000));
  const cheers = acc === 1 ? [SES.mode === 'lesson' ? 'Perfect lesson!' : 'Perfect!', '¡Perfecto!'] : acc >= 0.8 ? ['Great work!', '¡Muy bien!'] : ['Lesson complete!', '¡Bien hecho!'];
  const extra = [];
  const st = streakInfo();
  if (st.streak > 0 && st.today) {
    const dl = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const dots = weekDays().map((d) => {
      const r = S.P.days[d] || {}; const [y, m, dd] = d.split('-').map(Number);
      const c = d === today() ? 'today' : (r.xp ? 'on' : (r.frozen ? 'frozen' : ''));
      return `<div class="wd">${dl[new Date(y, m - 1, dd).getDay()]}<i class="${c}">${c === 'frozen' ? Look.icon('snow') : ''}</i></div>`;
    }).join('');
    const head = info.streakStarted ? (info.streak === 1 ? 'Streak started!' : `${info.streak}-day streak kept!`) : `${st.streak}-day streak: safe today`;
    const sub = info.goalReached ? 'Daily goal reached!' : (info.streakStarted ? 'Come back tomorrow to keep it going.' : `${(S.P.days[today()] || {}).xp || 0} XP today`);
    extra.push(`<div class="card streak-card"><div class="row">${Look.icon('flame', 'big-flame')}<div class="grow"><b>${head}</b><div class="small muted">${sub}</div></div></div><div class="week-dots">${dots}</div></div>`);
  } else if (info.goalReached) extra.push(`<div class="card row">${Look.icon('target', 'big-ic')}<b>Daily goal reached!</b></div>`);
  if (SES.extraHtml) extra.push(SES.extraHtml());
  if (SES.cleared) extra.push(`<div class="card row reward">${Look.icon('target', 'big-ic')}<div class="grow"><b>${SES.cleared} mistake${SES.cleared > 1 ? 's' : ''} fixed for good</b><div class="small muted">Out of your notebook: right on two different days.</div></div></div>`);
  if (info.freezeEarned) extra.push(`<div class="card row reward">${Look.icon('snow', 'big-ic ice')}<div class="grow"><b>You earned a streak freeze</b><div class="small muted">It protects your streak automatically if you miss a day.</div></div></div>`);
  if (info.levelUp) extra.push(`<div class="card row reward">${Look.icon('star', 'big-ic sunfill')}<div class="grow"><b>Level ${info.levelUp}!</b><div class="small muted">Keep going, you're on a roll.</div></div></div>`);
  const mot = window.Motivate ? Motivate.afterSession(info, xp) : { html: '' }; // weekly best + new badges (1.10.0)
  if (mot.html) extra.push(mot.html);
  $('#session').innerHTML = `<div class="s-inner"><div class="s-body done-screen">${Look.sol('cheer', 'hero')}<h1>${esc(pick(cheers))}</h1>
    <p class="muted">${SES.mode === 'lesson' ? esc(SES.lesson.title) : esc(MODE_NAMES[SES.mode] || '')}</p>
    <div class="stat-grid tiles"><div class="stat xp"><div class="l">XP</div><div class="v">+${xp}</div></div><div class="stat ok"><div class="l">Accuracy</div><div class="v">${Math.round(acc * 100)}%</div></div><div class="stat fire"><div class="l">Time</div><div class="v">${mins}′</div></div></div>
    ${extra.join('')}</div><div class="s-foot"><button class="btn" id="fin">Continue</button></div></div>`;
  Look.confetti($('#session'), info.freezeEarned || info.levelUp || mot.big ? 80 : 46);
  $('#fin').onclick = closeSession;
  if (SES.afterFinish) SES.afterFinish();
  fanfare();
  if (mot.sound) setTimeout(() => Motivate.play(mot.sound), 650);
  else if (window.Motivate) Motivate.buzz([50, 40, 50]);
}

/* ---------------- start-up ---------------- */
async function boot() {
  try { await DB.open(); } catch (e) { $('#view').innerHTML = '<div class="card">This browser cannot store data (private window?). Open the app normally.</div>'; return; }
  const P = await DB.get('progress');
  if (P) S.P = Object.assign(freshProgress(), P, { settings: Object.assign(freshProgress().settings, P.settings || {}) });
  S.packs = (await DB.allPacks()) || [];
  buildIndex();
  Speech.init();
  render();
  // With sync on, fetch the other device's progress first, so a day studied
  // there is not mistaken for a missed day (and a streak freeze wasted).
  if (window.Sync && Sync.enabled()) { Sync.init(); await Sync.ready(6000); }
  const fr = applyFreezes();
  save();
  render();
  if (fr && fr.used) toast(`${fr.used} streak freeze${fr.used > 1 ? 's' : ''} used – your streak is safe!`, 4500);
  let erased = null; try { erased = sessionStorage.getItem('hablo-erased'); sessionStorage.removeItem('hablo-erased'); } catch (e) { /* no message */ }
  if (erased) await modal('Hablo is empty and ready', erased === 'other' ? '<p>You erased everything on your other device, so this one was cleared too. You can import your lessons now.</p>'
    : erased === 'all' ? '<p>All lessons and progress are gone from this device and from the online copy.</p><p><b>Next:</b> open Hablo on your other device and wait for this same message there. Then import your lessons on each device.</p>'
      : '<p>All lessons and progress are gone from this device. You can import your lessons now.</p>');
  if (window.Motivate) Motivate.boot(); // achievements already earned; welcome tour or what's new (1.10.0)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      const watch = (w) => { if (!w) return; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { S.swWaiting = w; if (!SES) render(); } }); };
      if (reg.waiting && navigator.serviceWorker.controller) { S.swWaiting = reg.waiting; render(); }
      reg.addEventListener('updatefound', () => watch(reg.installing));
      let reloaded = false;
      const hadController = !!navigator.serviceWorker.controller; // first install: no reload needed
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
    } catch (e) { /* offline support unavailable */ }
  }
  // A new day while the app stays open: refresh the header.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save(true);
    else if (!SES) {
      if (window.Sync && Sync.active()) Sync.now().then(() => { if (!SES) { applyFreezes(); render(); } });
      else { applyFreezes(); render(); }
    }
  });
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; if (!SES) render(); });
window.addEventListener('appinstalled', () => { S.installEvt = null; toast('App installed!'); });
window.__hablo = { S, get SES() { return SES; }, checkText, wordMatch, formsOf, mergeProgress, streakInfo, levelInfo, applyFreezes, addDays, today };
boot();
