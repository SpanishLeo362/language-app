/* Hablo motivation (since 1.10.0): progress map, weekly score against your own
   best, achievements, welcome tour / what's new, streak-freeze notes, sound and
   vibration. See docs/MOTIVATION.md.

   Nothing new is stored except earned achievements, kept as progress cards
   S.P.cards['ach:<id>'] = { earned: 'YYYY-MM-DD', last: ISO } so they sync with
   the rest of the progress. Everything else is worked out from the progress that
   already syncs (days, lessonsDone, cards, unit-test results, catch-up plan).
   Per device only (localStorage): vibration on/off, tour seen, dismissed notes. */
'use strict';

const Motivate = (() => {
  const ACH = 'ach:';
  const LS_VIB = 'hablo-vibrate';
  const LS_TOUR = 'hablo-tour';
  const LS_FZNOTE = 'hablo-freeze-note';
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };

  /* ---------- sound and vibration ---------- */
  const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const vibOn = () => ls.get(LS_VIB) !== 'off';
  function buzz(pattern) { if (!canVibrate() || !vibOn()) return; try { navigator.vibrate(pattern); } catch (e) { /* ignore */ } }
  let ctx = null;
  function tones(list, type = 'sine', vol = 0.15) {
    if (!S.P.settings.sound) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      list.forEach(([f, at, len]) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = type; o.frequency.value = f;
        const t0 = ctx.currentTime + at;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
        o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + len + 0.05);
      });
    } catch (e) { /* ignore */ }
  }
  const SFX = {
    badge: () => { tones([[988, 0, 0.18], [1319, 0.1, 0.18], [1568, 0.2, 0.18], [1976, 0.3, 0.5]], 'sine', 0.12); buzz([30, 60, 30, 60, 80]); },
    level: () => { tones([[392, 0, 0.2], [523, 0.13, 0.2], [659, 0.26, 0.2], [784, 0.39, 0.2], [1047, 0.52, 0.6]], 'triangle', 0.15); buzz([60, 50, 60, 50, 160]); },
    best: () => { tones([[523, 0, 0.16], [659, 0.1, 0.16], [784, 0.2, 0.16], [1047, 0.3, 0.16], [784, 0.42, 0.14], [1047, 0.52, 0.6]], 'triangle', 0.14); buzz([40, 40, 40, 40, 200]); },
    freeze: () => { tones([[1568, 0, 0.25], [2093, 0.12, 0.4]], 'sine', 0.08); buzz([20, 80, 20]); }
  };

  /* ---------- weeks (Monday to Sunday) ---------- */
  function monday(ds) { const [y, m, d] = ds.split('-').map(Number); const wd = (new Date(y, m - 1, d).getDay() + 6) % 7; return addDays(ds, -wd); }
  function weekXP() { // { 'monday': xp }
    const w = {};
    for (const [d, r] of Object.entries(S.P.days)) if (r && r.xp > 0) { const k = monday(d); w[k] = (w[k] || 0) + r.xp; }
    return w;
  }
  function weekScore() {
    const w = weekXP(); const cur = monday(today()); const last = addDays(cur, -7);
    let best = 0, bestWk = null;
    for (const [k, x] of Object.entries(w)) if (k < cur && x > best) { best = x; bestWk = k; }
    return { cur, now: w[cur] || 0, last: w[last] || 0, best, bestWk, weeks: w };
  }
  function fmtDay(ds, withYear) { const [y, m, d] = ds.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: withYear ? 'numeric' : undefined }); }

  /* ---------- streak freezes ---------- */
  function nextFreeze() {
    if (S.P.freezes >= MAX_FREEZES) return { full: true };
    const st = streakInfo(); return { days: 7 - (st.streak % 7) };
  }
  function freezeNote() { // yesterday was saved by a freeze
    const y = addDays(today(), -1);
    if (!isFrozen(y) || isActive(y) || ls.get(LS_FZNOTE) === today()) return '';
    let n = 0; for (let d = y; isFrozen(d) && !isActive(d); d = addDays(d, -1)) n++;
    const st = streakInfo();
    return `<div class="banner freeze-note">${Look.icon('snow')}<span class="grow"><b>A streak freeze saved your ${st.streak}-day streak.</b> You missed ${n > 1 ? n + ' days' : 'yesterday'}; ${S.P.freezes} freeze${S.P.freezes === 1 ? '' : 's'} left. Practise today to keep it going.</span><button class="x" id="fzOk" aria-label="Hide">✕</button></div>`;
  }

  /* ---------- statistics for achievements ---------- */
  const LANG_RE = /^(es|fr|it|de|pt)[:\-]/;
  function cardDay(c) { if (!c) return null; if (c.last) { const d = new Date(c.last); if (!isNaN(d)) return dayStr(d); } return c.first || null; }
  function stats() {
    const cards = S.P.cards; const keys = Object.keys(cards);
    const pre = (p) => keys.filter((k) => k.startsWith(p));
    const ld = Object.entries(S.P.lessonsDone);
    const goal = S.P.settings.dailyGoal;
    const s = {
      best: bestStreak(), xp: totalXP(), level: levelInfo().level,
      lessons: ld.length, perfect: ld.filter(([, l]) => l.bestAcc >= 1).length,
      goalDays: Object.values(S.P.days).filter((r) => r.xp >= goal).length,
      frozen: Object.values(S.P.days).some((r) => r.frozen),
      speak: pre('speak:').length, listen: pre('listen:').length, stories: pre('story:').length,
      gram: pre('gc:').length, verbs: new Set(pre('vt:').map((k) => k.slice(3).split('|')[0])).size,
      mastered: pre('ut:').filter((k) => cards[k] && cards[k].passed).length,
      known: keys.filter((k) => LANG_RE.test(k) && !k.startsWith('tap:') && cards[k].box >= 3).length,
      units: 0, books: 0, both: false, beatBest: false
    };
    // units and books finished (from the packs on this device)
    const byBook = {};
    for (const p of S.packs) {
      const done = p.lessons.every((L) => S.P.lessonsDone[L.id]);
      if (done) s.units++;
      const b = (p.source && p.source.bookId) || p.packId; (byBook[b] = byBook[b] || []).push(done);
    }
    s.books = Object.values(byBook).filter((a) => a.length >= 2 && a.every(Boolean)).length;
    // both languages on one day
    const per = {};
    const mark = (lang, d) => { if (d) (per[lang] = per[lang] || new Set()).add(d); };
    for (const [id, l] of ld) { const m = id.match(LANG_RE); if (m) { mark(m[1], l.last); mark(m[1], l.first); } }
    for (const k of keys) { const id = k.replace(/^(speak|listen|story|gc|vt|ut):/, ''); const m = id.match(LANG_RE); if (m) mark(m[1], cardDay(cards[k])); }
    const langs = Object.values(per);
    if (langs.length >= 2) s.both = Array.from(langs[0]).some((d) => langs.slice(1).some((set) => set.has(d)));
    // a week that beat every earlier week
    const w = weekXP(); let top = 0;
    for (const k of Object.keys(w).sort()) { if (top > 0 && w[k] > top) s.beatBest = true; top = Math.max(top, w[k]); }
    return s;
  }

  /* ---------- the achievements (ids never change: they are stored) ---------- */
  const G = { streak: 'Streaks', xp: 'XP and levels', lessons: 'Lessons and units', skills: 'Skills', words: 'Words and habits' };
  const A = [
    ['streak-3', 'streak', 'flame', 'Warming up', 'A 3-day streak', (s) => s.best >= 3],
    ['streak-7', 'streak', 'flame', 'One week strong', 'A 7-day streak', (s) => s.best >= 7],
    ['streak-30', 'streak', 'flame', 'Habit formed', 'A 30-day streak', (s) => s.best >= 30],
    ['streak-100', 'streak', 'flame', 'Centurion', 'A 100-day streak', (s) => s.best >= 100],
    ['streak-365', 'streak', 'flame', 'A whole year', 'A 365-day streak', (s) => s.best >= 365],
    ['freeze-saved', 'streak', 'snow', 'Saved by the ice', 'A streak freeze kept your streak alive', (s) => s.frozen],
    ['xp-500', 'xp', 'star', 'Getting going', '500 XP in total', (s) => s.xp >= 500],
    ['xp-2500', 'xp', 'star', 'Serious learner', '2,500 XP in total', (s) => s.xp >= 2500],
    ['xp-10000', 'xp', 'star', 'Ten thousand', '10,000 XP in total', (s) => s.xp >= 10000],
    ['level-5', 'xp', 'star', 'Level 5', 'Reach level 5', (s) => s.level >= 5],
    ['level-10', 'xp', 'star', 'Level 10', 'Reach level 10', (s) => s.level >= 10],
    ['week-best', 'xp', 'chart', 'Personal best', 'Beat your best week ever', (s) => s.beatBest],
    ['lesson-1', 'lessons', 'play', 'First step', 'Finish your first lesson', (s) => s.lessons >= 1],
    ['lesson-50', 'lessons', 'play', 'Fifty lessons', 'Finish 50 lessons', (s) => s.lessons >= 50],
    ['lesson-200', 'lessons', 'play', 'Two hundred', 'Finish 200 lessons', (s) => s.lessons >= 200],
    ['perfect-1', 'lessons', 'check', 'Flawless', 'A lesson with every answer right first time', (s) => s.perfect >= 1],
    ['perfect-25', 'lessons', 'check', 'Perfectionist', '25 perfect lessons', (s) => s.perfect >= 25],
    ['unit-1', 'lessons', 'book', 'Unit complete', 'Finish every lesson of a unit', (s) => s.units >= 1],
    ['book-1', 'lessons', 'book', 'Book finished', 'Finish every unit of a book', (s) => s.books >= 1],
    ['mastered-1', 'lessons', 'trophy', 'Mastered', 'Pass your first end-of-unit test', (s) => s.mastered >= 1],
    ['mastered-5', 'lessons', 'trophy', 'Five units mastered', 'Pass 5 end-of-unit tests', (s) => s.mastered >= 5],
    ['speak-25', 'skills', 'mic', 'Finding your voice', 'Practise 25 sentences aloud', (s) => s.speak >= 25],
    ['speak-100', 'skills', 'mic', 'Chatterbox', 'Practise 100 sentences aloud', (s) => s.speak >= 100],
    ['listen-10', 'skills', 'headphones', 'All ears', 'Finish 10 listening passages', (s) => s.listen >= 10],
    ['listen-50', 'skills', 'headphones', 'Tuned in', 'Finish 50 listening passages', (s) => s.listen >= 50],
    ['story-1', 'skills', 'book', 'Once upon a time', 'Read your first short story', (s) => s.stories >= 1],
    ['story-10', 'skills', 'book', 'Bookworm', 'Read 10 short stories', (s) => s.stories >= 10],
    ['gram-10', 'skills', 'pen', 'Grammar fan', 'Practise 10 grammar points', (s) => s.gram >= 10],
    ['verbs-50', 'skills', 'pen', 'Verb collector', 'Train 50 different verbs', (s) => s.verbs >= 50],
    ['known-100', 'words', 'cards', 'A hundred words', 'Know 100 words or phrases well', (s) => s.known >= 100],
    ['known-500', 'words', 'cards', 'Word hoard', 'Know 500 words or phrases well', (s) => s.known >= 500],
    ['goal-7', 'words', 'target', 'On target', 'Reach your daily goal on 7 days', (s) => s.goalDays >= 7],
    ['goal-30', 'words', 'target', 'Goal getter', 'Reach your daily goal on 30 days', (s) => s.goalDays >= 30],
    ['both-langs', 'words', 'sparkle', 'Bilingual day', 'Practise Spanish and French on the same day', (s) => s.both]
  ].map(([id, group, ic, name, how, test]) => ({ id, group, ic, name, how, test }));
  const earned = (id) => S.P.cards[ACH + id] || null;
  /* Award everything now earned; returns the new ones. */
  function check() {
    const s = stats(); const t = today(); const now = new Date().toISOString(); const fresh = [];
    for (const a of A) if (!earned(a.id) && a.test(s)) { S.P.cards[ACH + a.id] = { earned: t, last: now }; fresh.push(a); }
    if (fresh.length) save();
    return fresh;
  }
  const badgeHtml = (a, small) => { const e = earned(a.id); return `<div class="ach ${e ? 'on' : 'off'} ${small ? 'small' : ''}" title="${esc(a.how)}"><span class="ach-ic">${Look.icon(e ? a.ic : 'lock')}</span><b>${esc(a.name)}</b>${small ? '' : `<span class="small muted">${esc(a.how)}</span><span class="small ${e ? 'ach-date' : 'muted'}">${e ? 'Earned ' + esc(fmtDay(e.earned, true)) : 'Not yet'}</span>`}</div>`; };

  /* ---------- after a finished session (called by finishSession) ---------- */
  function afterSession(info, xp) {
    const out = []; let sound = null;
    if (xp > 0) {
      const w = weekScore(); const before = w.now - xp;
      if (w.best > 0 && before <= w.best && w.now > w.best) {
        out.push(`<div class="card row reward best-card">${Look.icon('chart', 'big-ic')}<div class="grow"><b>New personal best week!</b><div class="small muted">${w.now} XP this week, beating your best of ${w.best} XP.</div></div></div>`);
        sound = 'best';
      }
    }
    const fresh = check();
    if (fresh.length) {
      out.push(`<div class="card reward ach-new"><b>${fresh.length > 1 ? fresh.length + ' new achievements' : 'New achievement'}</b><div class="ach-grid">${fresh.map((a) => badgeHtml(a)).join('')}</div></div>`);
      sound = sound || 'badge';
    }
    if (info && info.levelUp) sound = 'level';
    else if (info && info.freezeEarned && !sound) sound = 'freeze';
    return { html: out.join(''), sound, big: !!sound };
  }
  function play(kind) { if (kind && SFX[kind]) SFX[kind](); }

  /* ---------- Learn tab: one slim row ---------- */
  function homeHtml() {
    const w = weekScore(); const nf = nextFreeze();
    const vsBest = w.best ? (w.now > w.best ? `<span class="pchip ok">New best!</span>` : `<span class="small muted">best ${w.best}</span>`) : '';
    const fz = nf.full ? `${S.P.freezes} freezes (full)` : `next freeze in ${nf.days} day${nf.days > 1 ? 's' : ''}`;
    return freezeNote() + `<button class="week-strip" id="wkStrip">${Look.icon('chart')}<span class="grow"><b>This week ${w.now} XP</b> ${vsBest}</span><span class="small muted">${Look.icon('snow', 'ice-c')} ${fz}</span></button>`;
  }
  function wireHome(v) {
    const b = $('#wkStrip', v); if (b) b.onclick = () => { S.tab = 'progress'; render(); window.scrollTo(0, 0); };
    const f = $('#fzOk', v); if (f) f.onclick = () => { ls.set(LS_FZNOTE, today()); render(); };
  }

  /* ---------- Progress tab cards ---------- */
  function weekBars(w, n = 10) {
    const cols = []; let k = addDays(w.cur, -7 * (n - 1));
    for (let i = 0; i < n; i++, k = addDays(k, 7)) cols.push([k, w.weeks[k] || 0]);
    const best = Math.max(w.best, w.now);
    const max = Math.max(10, ...cols.map((c) => c[1]), best);
    const bars = cols.map(([k, x]) => `<div class="col"><span class="v">${x || ''}</span><div class="b ${k === w.cur ? 'cur' : ''} ${x && x === best ? 'top' : ''}" style="height:${(x / max) * 100}%"></div><span class="d ${k === w.cur ? 'today' : ''}">${k === w.cur ? 'Now' : esc(fmtDay(k))}</span></div>`).join('');
    return `<div class="week weeks">${best ? `<div class="goal-line best-line" style="bottom:${(best / max) * 100 * 0.78 + 22}%"></div>` : ''}${bars}</div>`;
  }
  function progressHtml() {
    const w = weekScore(); const nf = nextFreeze();
    const got = A.filter((a) => earned(a.id));
    const latest = got.slice().sort((a, b) => earned(b.id).earned.localeCompare(earned(a.id).earned)).slice(0, 4);
    const diff = w.best ? w.now - w.best : 0;
    const msg = !w.best ? (w.now ? 'Your first week: this sets your best to beat.' : 'Practise this week to set your first score.')
      : diff > 0 ? `New personal best, ${diff} XP above your old best.` : `${-diff + 1} XP more beats your best week.`;
    return `<div class="card map-card"><div class="row"><div class="grow"><h3>${Look.icon('target')} Progress map</h3><div class="small muted">Each book as a road of its units, where you are and where your plan says you should be.</div></div><button class="btn small" id="mapBtn">Open</button></div></div>
      <div class="card"><h3>Weekly score</h3><p class="small muted">Monday to Sunday, against your own best week.</p>
        <div class="stat-grid"><div class="stat xp"><div class="v">${w.now}</div><div class="l">This week</div></div><div class="stat"><div class="v">${w.last}</div><div class="l">Last week</div></div><div class="stat fire"><div class="v">${Look.icon('trophy')} ${w.best}</div><div class="l">Best week${w.bestWk ? ' · ' + esc(fmtDay(w.bestWk)) : ''}</div></div></div>
        <p class="small"><b>${esc(msg)}</b></p>${weekBars(w)}<p class="small muted">Dashed line = your best week. Dates show the Monday of each week.</p>
        <div class="row"><div class="grow">${Look.icon('snow', 'ice-c')} Streak freezes</div><b>${S.P.freezes} of ${MAX_FREEZES}</b></div>
        <p class="small muted">${nf.full ? 'You hold the most freezes allowed.' : `Keep your streak ${nf.days} more day${nf.days > 1 ? 's' : ''} to earn the next one.`} A freeze is used automatically on a day you miss.</p></div>
      <div class="card"><div class="row"><div class="grow"><h3>${Look.icon('trophy')} Achievements</h3><div class="small muted">${got.length} of ${A.length} earned</div></div><button class="btn small ghost" id="achBtn">See all</button></div>
        <div class="bar dark"><i style="width:${(got.length / A.length) * 100}%"></i></div>
        ${latest.length ? `<div class="ach-grid">${latest.map((a) => badgeHtml(a, true)).join('')}</div>` : '<p class="small muted">Finish a lesson to earn your first badge.</p>'}</div>`;
  }
  function wireProgress(v) {
    const m = $('#mapBtn', v); if (m) m.onclick = () => mapPage();
    const a = $('#achBtn', v); if (a) a.onclick = () => achPage();
  }
  function achPage() {
    const groups = Object.entries(G).map(([g, name]) => {
      const list = A.filter((a) => a.group === g);
      return `<h2>${esc(name)} <span class="small muted">${list.filter((a) => earned(a.id)).length}/${list.length}</span></h2><div class="ach-grid wide">${list.map((a) => badgeHtml(a)).join('')}</div>`;
    }).join('');
    pageShell('Achievements', `<div class="card row">${Look.sol('cheer')}<div class="grow"><b>${A.filter((a) => earned(a.id)).length} of ${A.length} earned</b><div class="small muted">Badges count both Spanish and French. They sync between your phone and laptop.</div></div></div>${groups}`);
  }

  /* ---------- progress map ---------- */
  function planPace(lang) {
    const p = S.P.settings.plan || {}; const c = p[lang];
    const s = window.Plan ? Plan.status(lang) : null;
    if (!s || !c) return null;
    const out = { s, c, expectedDone: null, ahead: 0 };
    if (c.start && c.startLeft != null && (s.state === 'ontrack' || s.state === 'behind' || s.state === 'tooMuch')) {
      const p0 = Plan._practiceDays(c.start, c.date, p.week || 7);
      const pdl = Plan._practiceDays(today(), c.date, p.week || 7);
      const elapsed = Math.max(0, p0 - pdl);
      const expectedLeft = c.startLeft - (c.startLeft * elapsed) / Math.max(1, p0);
      out.expectedDone = Math.max(0, Math.round(s.total - expectedLeft));
      if (!s.behind) out.ahead = Math.max(0, Math.round(expectedLeft - s.left));
      out.perWeek = Math.ceil((s.leftStart || s.left) / Math.max(1, pdl) * (p.week || 7));
    }
    return out;
  }
  function langPacks(lang) { return S.packs.filter((p) => p.language && p.language.target === lang).sort((a, b) => (a.unit.order - b.unit.order) || a.packId.localeCompare(b.packId)); }
  function bookName(p) { const t = (p.source && p.source.bookTitle) || ''; const i = t.lastIndexOf(', '); return i > 0 ? t.slice(i + 2) : (t || 'Book'); }
  function lessonsPerWeek(lang, n = 8) {
    const ids = new Set(); langPacks(lang).forEach((p) => p.lessons.forEach((L) => ids.add(L.id)));
    const cur = monday(today()); const w = {};
    for (const [id, l] of Object.entries(S.P.lessonsDone)) {
      if (!ids.has(id)) continue;
      const d = l.first || (l.times === 1 ? l.last : null); if (!d) continue;
      const k = monday(d); w[k] = (w[k] || 0) + 1;
    }
    const cols = []; let k = addDays(cur, -7 * (n - 1));
    for (let i = 0; i < n; i++, k = addDays(k, 7)) cols.push([k, w[k] || 0]);
    return { cols, cur };
  }
  function mapPage(lang) {
    // The map shows the current course; its language buttons switch the course (as the plan card does).
    if (lang && lang !== S.P.lang) { S.P.lang = lang; save(); buildIndex(); }
    lang = S.P.lang;
    const langs = Object.keys(LANGS).filter((k) => langPacks(k).length);
    const packs = langPacks(lang);
    const pace = planPace(lang);
    const order = []; packs.forEach((p) => p.lessons.slice().sort((a, b) => a.order - b.order).forEach((L) => order.push([p.packId, L.id])));
    const nl = order.find(([, id]) => !S.P.lessonsDone[id]);
    const hereUnit = nl ? nl[0] : null;
    let shouldUnit = null;
    if (pace && pace.expectedDone != null) {
      const tgt = order.filter(([pid]) => { const p = packs.find((x) => x.packId === pid); return p.unit.order <= pace.c.unit; });
      const e = tgt[Math.min(tgt.length - 1, pace.expectedDone)]; shouldUnit = e ? e[0] : null;
    }
    const tests = window.Tests && Tests.has() ? Tests.ix().byPack || {} : {};
    const books = []; const seen = {};
    for (const p of packs) { const b = (p.source && p.source.bookId) || 'book'; if (!seen[b]) { seen[b] = { name: bookName(p), packs: [] }; books.push(seen[b]); } seen[b].packs.push(p); }
    const roads = books.map((b) => {
      const total = b.packs.reduce((a, p) => a + p.lessons.length, 0);
      const done = b.packs.reduce((a, p) => a + p.lessons.filter((L) => S.P.lessonsDone[L.id]).length, 0);
      const stops = b.packs.map((p, i) => {
        const n = p.lessons.length; const d = p.lessons.filter((L) => S.P.lessonsDone[L.id]).length;
        const t = tests[p.packId]; const passed = !!t && Tests.status(t) === 'passed';
        const cls = passed ? 'mastered' : d === n ? 'done' : d ? 'part' : 'todo';
        const tags = [];
        if (p.packId === hereUnit) tags.push(`<span class="pin here">${Look.icon('play')} You are here</span>`);
        if (p.packId === shouldUnit && shouldUnit !== hereUnit) tags.push(`<span class="pin should">${Look.icon('target')} Plan says here today</span>`);
        if (pace && p.unit.order === pace.c.unit) tags.push(`<span class="pin goal">${Look.icon('flame')} Target by ${esc(pace.s.by)}</span>`);
        const testTxt = passed ? `<span class="pchip ok">${Look.icon('trophy')} Mastered</span>` : t ? (d === n ? '<span class="pchip kind">Test ready</span>' : '') : '';
        return `<div class="stop ${cls} ${i % 2 ? 'r' : 'l'}"><div class="dot" style="--p:${(d / n) * 100}%">${passed ? Look.icon('trophy') : d === n ? Look.icon('check') : p.unit.order}</div>
          <div class="stop-t"><b>${esc(p.unit.title)}</b><span class="small muted">Section ${esc(p.source.section)} · ${d}/${n} lessons</span>${testTxt}${tags.length ? `<div>${tags.join('')}</div>` : ''}</div></div>`;
      }).join('');
      return `<div class="card road-card"><div class="row"><h3 class="grow">${esc(b.name)}</h3><b>${done}/${total}</b></div><div class="bar fire"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div><div class="road">${stops}</div></div>`;
    }).join('');
    let head = '';
    if (pace) {
      const s = pace.s;
      const where = s.state === 'reached' ? 'Target reached. Well done!'
        : s.state === 'passed' ? 'The target date has passed: pick a new one in Settings.'
          : s.behind ? `${s.behind} lesson${s.behind > 1 ? 's' : ''} behind the plan.`
            : pace.ahead ? `${pace.ahead} lesson${pace.ahead > 1 ? 's' : ''} ahead of the plan.` : 'Right on the plan.';
      head = `<div class="card"><h3>${Look.icon('target')} Target: section ${esc(s.c.section)} by ${esc(s.by)}</h3><p><b>${esc(where)}</b> ${s.total - s.left} of ${s.total} lessons done, ${s.left} to go.</p>
        ${s.state !== 'reached' && s.state !== 'passed' ? `<p class="small muted">Today's share: ${s.target || 0} lesson${s.target === 1 ? '' : 's'}${pace.perWeek ? `, about ${pace.perWeek} a week` : ''}.</p>` : ''}</div>`;
    } else head = `<div class="card"><p class="small muted">No catch-up target for ${esc(LANGS[lang] ? LANGS[lang].name : lang)}. Set one in Settings to see where you should be.</p></div>`;
    const lw = lessonsPerWeek(lang);
    const need = pace && pace.perWeek ? pace.perWeek : 0;
    const max = Math.max(4, need, ...lw.cols.map((c) => c[1]));
    const bars = lw.cols.map(([k, x]) => `<div class="col"><span class="v">${x || ''}</span><div class="b ${k === lw.cur ? 'cur' : ''} ${need && x >= need ? 'met' : ''}" style="height:${(x / max) * 100}%"></div><span class="d ${k === lw.cur ? 'today' : ''}">${k === lw.cur ? 'Now' : esc(fmtDay(k))}</span></div>`).join('');
    const chart = `<div class="card"><h3>New lessons per week</h3><div class="week weeks">${need ? `<div class="goal-line" style="bottom:${(need / max) * 100 * 0.78 + 22}%"></div>` : ''}${bars}</div>
      <p class="small muted">${need ? `Dashed line = the ${need} lessons a week your target needs. Red bars reached it.` : 'Lessons finished for the first time, Monday to Sunday.'}</p></div>`;
    const tabs = langs.length > 1 ? `<div class="seg map-langs">${langs.map((k) => `<button data-maplang="${k}" class="${k === lang ? 'on' : ''}">${esc(LANGS[k].name)}</button>`).join('')}</div>` : '';
    pageShell('Progress map', tabs + head + (roads || '<div class="card"><p class="muted">Import a lesson pack first.</p></div>') + chart);
    $$('[data-maplang]').forEach((b) => b.onclick = () => mapPage(b.dataset.maplang));
  }

  /* ---------- welcome tour and what's new ---------- */
  const TOUR = [
    ['happy', '¡Hola! I\'m Sol.', 'Hablo turns your own Open University books into short daily lessons. Everything you study comes from your course.'],
    ['happy', 'Learn: a little every day', 'The Learn tab shows your next lesson, today\'s goal and your catch-up plan. Any day with XP keeps your streak; a streak freeze covers a missed day.'],
    ['cheer', 'Review: make it stick', 'Words come back just before you forget them. There is also speaking, listening, short stories, grammar, a mistakes notebook and a test at the end of each unit.'],
    ['cheer', 'Progress, phone and laptop', 'The Progress tab has your map, weekly score and achievements. Sign in under Settings to sync your phone and laptop, and import new lesson files there too.']
  ];
  const NEW = [
    ['target', 'Progress map', 'Each book as a road of units, with where you are and where your plan says you should be (Progress tab).'],
    ['chart', 'Weekly score', 'This week\'s XP against your best week ever.'],
    ['trophy', 'Achievements', `${A.length} badges. The ones you had already earned are yours from today.`],
    ['snow', 'Streak freezes', `Hold up to ${MAX_FREEZES} now, and see when the next one comes.`],
    ['speaker', 'Sound and vibration', 'New sounds for finishing, levelling up and badges; the phone buzzes on right and wrong answers (switch in Settings).']
  ];
  function tour(step = 0) {
    const s = $('#session');
    const [mood, h, p] = TOUR[step];
    s.innerHTML = `<div class="s-inner tour"><div class="s-body done-screen">${Look.sol(mood, 'hero')}<h1>${esc(h)}</h1><p>${esc(p)}</p>
      <div class="tour-dots">${TOUR.map((_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div></div>
      <div class="s-foot">${step ? '<button class="btn ghost" id="tBack">Back</button>' : '<button class="btn ghost" id="tSkip">Skip</button>'}<button class="btn" id="tNext">${step === TOUR.length - 1 ? 'Start learning' : 'Next'}</button></div></div>`;
    s.classList.remove('hidden');
    const end = () => { ls.set(LS_TOUR, APP_VERSION); s.classList.add('hidden'); s.innerHTML = ''; render(); };
    $('#tNext').onclick = () => (step === TOUR.length - 1 ? end() : tour(step + 1));
    const b = $('#tBack'); if (b) b.onclick = () => tour(step - 1);
    const k = $('#tSkip'); if (k) k.onclick = end;
  }
  function whatsNew(awarded) {
    const s = $('#session');
    s.innerHTML = `<div class="s-inner tour"><div class="s-body">${Look.sol('cheer', 'hero tour-sol')}<h1 class="tour-h">New in Hablo ${esc(APP_VERSION)}</h1>
      <div class="card">${NEW.map(([ic, h, p]) => `<div class="row new-row">${Look.icon(ic, 'big-ic')}<div class="grow"><b>${esc(h)}</b><div class="small muted">${esc(p)}</div></div></div>`).join('')}</div>
      ${awarded ? `<p class="small"><b>${awarded} achievement${awarded > 1 ? 's' : ''}</b> awarded for what you have already done.</p>` : ''}</div>
      <div class="s-foot"><button class="btn ghost" id="tTour">Show the welcome tour</button><button class="btn" id="tOk">Got it</button></div></div>`;
    s.classList.remove('hidden');
    const end = () => { ls.set(LS_TOUR, APP_VERSION); s.classList.add('hidden'); s.innerHTML = ''; render(); };
    $('#tOk').onclick = end;
    $('#tTour').onclick = () => tour(0);
  }
  /* Called once at start-up after sync: award badges, show tour or what's new. */
  function boot() {
    const fresh = check();
    if (SES || !$('#session').classList.contains('hidden')) return;
    const seen = ls.get(LS_TOUR);
    if (seen) return;
    const newUser = !Object.keys(S.P.days).length && !S.packs.length;
    if (newUser) tour(0); else whatsNew(fresh.length);
  }

  /* ---------- Settings ---------- */
  function settingsRow() {
    const v = canVibrate() ? `<div class="seg"><button data-vib="1" class="${vibOn() ? 'on' : ''}">On</button><button data-vib="0" class="${vibOn() ? '' : 'on'}">Off</button></div>` : '<span class="small muted">Not on this device</span>';
    return `<div class="set-row"><span class="lbl">Vibration (phone)</span>${v}</div>`;
  }
  function tourRow() { return '<div class="set-row"><span class="lbl">Welcome tour</span><button class="btn small ghost" id="tourAgain">Show again</button></div>'; }
  function wireSettings(v) {
    $$('[data-vib]', v).forEach((b) => b.onclick = () => { ls.set(LS_VIB, b.dataset.vib === '1' ? 'on' : 'off'); render(); buzz(40); });
    const t = $('#tourAgain', v); if (t) t.onclick = () => tour(0);
  }

  return { buzz, play, check, afterSession, homeHtml, wireHome, progressHtml, wireProgress, mapPage, achPage, tour, whatsNew, boot, settingsRow, tourRow, wireSettings, stats, weekScore, nextFreeze, LIST: A };
})();
window.Motivate = Motivate;
