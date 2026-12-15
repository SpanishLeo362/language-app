/* Hablo graded short stories (since 1.7.0). Design: docs/STORIES.md.

   Material comes from a separate "stories file" per language (format 'lh-stories'): short
   original stories and dialogues written for each unit, using the words of that unit and
   earlier ones (95%+ known) plus up to 5 new words. Every word carries its meaning, so any
   word can be tapped. Hablo's own voice reads them. Stories files live in IndexedDB (kv
   'stories'); like lesson packs they are imported on each device and never synced.

   One session = one story, about 5-8 minutes:
     1 listen (text hidden), normal or slow
     2 read and listen: sentences light up as they are read; tap a word for its meaning,
       tap the bubble after a sentence for the English
     3 4-5 questions (multiple choice)
     4 read it again with the English, new words listed
   Stories of a unit unlock one by one: after the first lesson, at half the unit, at the end.
   Progress per story is a card 'story:<storyId>' in S.P.cards (it syncs like any card).
   New words become review cards when the story is finished. A tapped word that is a lesson
   word comes back sooner in review; tapped 3 times (on different readings) it goes into the
   mistakes notebook. Tap counts are kept as 'tap:<itemId>' entries in S.P.cards. */
'use strict';

const Stories = (() => {
  const KEY = 'story:';
  const TAPS_TO_NOTE = 3;
  const READ_XP = 10;
  const store = () => (S.stories = S.stories || {});

  /* ---------- files ---------- */
  function validate(p) {
    const errs = [];
    if (p.formatVersion !== 1) errs.push('Unsupported stories format version ' + p.formatVersion + '. Update the app.');
    if (!p.packId) errs.push('Missing packId.');
    if (!p.language || !p.language.target) errs.push('Missing language.');
    if (!Array.isArray(p.stories) || !p.stories.length) errs.push('No stories.');
    (p.stories || []).forEach((x) => { if (!x.id || !x.lessonPack || !Array.isArray(x.lines) || !x.lines.length || !Array.isArray(x.g)) errs.push('Bad story ' + (x.id || '?')); });
    if (errs.length) throw new Error(errs.slice(0, 5).join(' '));
  }
  async function load() { try { S.stories = (await DB.get('stories')) || {}; } catch (e) { S.stories = {}; } }
  const persist = () => DB.set('stories', store());
  async function importPack(p) {
    validate(p);
    const old = store()[p.packId];
    if (old && (old.packVersion || 1) > (p.packVersion || 1)) {
      const ok = await modal('Older version', `<p>This device already has version ${old.packVersion} of these stories. Replace it with older version ${p.packVersion || 1}?</p>`, [{ label: 'Keep current', cls: 'ghost' }, { label: 'Replace', value: true }]);
      if (!ok) return;
    }
    store()[p.packId] = p; await persist(); refresh();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    S.tab = 'learn'; render();
    toast(`${old ? 'Updated' : 'Added'}: short stories, ${p.stories.length} stories`, 3500);
  }
  async function remove(id) { delete store()[id]; await persist(); refresh(); }
  /* Backup restore: keep the newer version of each stories file. */
  async function merge(packs) {
    let n = 0;
    for (const p of Object.values(packs || {})) { const o = store()[p.packId]; if (!o || (o.packVersion || 1) < (p.packVersion || 1)) { store()[p.packId] = p; n++; } }
    if (n) { await persist(); refresh(); }
  }
  /* The story words are part of the word index, so a new file means a new index. */
  function refresh() { IDX = null; if (S.idx) buildIndex(); }
  function packsHtml() {
    const ps = Object.values(store()).sort((a, b) => a.language.target.localeCompare(b.language.target));
    if (!ps.length) return '';
    return `<ul class="list">${ps.map((p) => `<li class="row"><span class="lang-code">${esc(p.language.target.toUpperCase())}</span><div class="grow"><b>${Look.icon('book')} Short stories</b><div class="small muted">${esc(p.covers || '')}${p.covers ? ' · ' : ''}version ${p.packVersion || 1} · ${p.stories.length} stories</div></div><button class="btn small ghost" data-stdel="${esc(p.packId)}">Remove</button></li>`).join('')}</ul>`;
  }
  function wireSettings(v) {
    $$('[data-stdel]', v).forEach((b) => b.onclick = async () => {
      const ok = await modal('Remove the short stories?', '<p>The stories disappear from this device. Your progress is kept, so importing the file again brings everything back.</p>', [{ label: 'Cancel', cls: 'ghost' }, { label: 'Remove', cls: 'danger', value: true }]);
      if (ok) { await remove(b.dataset.stdel); render(); }
    });
  }

  /* ---------- story words in the word index (called from buildIndex) ---------- */
  function addItems(idx) {
    const order = {}; idx.packs.forEach((p) => { order[p.packId] = true; });
    for (const p of Object.values(store())) {
      if (p.language.target !== idx.lang) continue;
      p.stories.forEach((x) => {
        if (!order[x.lessonPack]) return;
        (x.newWords || []).forEach((w) => {
          if (idx.items[w.id]) return;
          idx.items[w.id] = { id: w.id, es: w.es, en: w.en, note: w.note, pos: w.pos, cat: 'vocab', packId: x.lessonPack, story: x.id, extraExamples: [], example: w.example };
        });
      });
    }
  }

  /* ---------- material ---------- */
  let IDX = null;
  function all() {
    if (IDX && IDX.idx === S.idx) return IDX;
    const order = {}; S.idx.packs.forEach((p) => { order[p.packId] = p.unit.order; });
    const list = [];
    for (const p of Object.values(store())) {
      if (p.language.target !== S.idx.lang) continue;
      p.stories.forEach((x, i) => { if (order[x.lessonPack]) list.push(Object.assign({ unit: order[x.lessonPack], locale: p.language.ttsLocale, seq: x.seq || (i + 1) }, x)); });
    }
    list.sort((a, b) => a.unit - b.unit || a.seq - b.seq);
    const byId = {}; const byPack = {};
    list.forEach((x) => { byId[x.id] = x; (byPack[x.lessonPack] = byPack[x.lessonPack] || []).push(x); });
    IDX = { idx: S.idx, list, byId, byPack };
    return IDX;
  }
  /* Lessons finished / lessons in the unit of a story. */
  function unitDone(packId) {
    const p = S.idx.packs.find((q) => q.packId === packId);
    if (!p) return [0, 1];
    return [p.lessons.filter((L) => S.P.lessonsDone[L.id]).length, p.lessons.length];
  }
  /* Story 1 after the first lesson, story 2 at half the unit, story 3 (and later) at the end. */
  function needed(x) {
    const [, n] = unitDone(x.lessonPack);
    const sibs = all().byPack[x.lessonPack] || [x];
    const k = sibs.indexOf(x);
    if (k <= 0) return 1;
    if (k === sibs.length - 1) return n;
    return Math.max(1, Math.ceil(n * k / (sibs.length - 1)));
  }
  function isOpen(x) { return unitDone(x.lessonPack)[0] >= needed(x); }
  function lockText(x) {
    const need = needed(x); const [d, n] = unitDone(x.lessonPack);
    if (need >= n) return 'Unlocks when you finish the unit';
    return `Unlocks after ${need} lesson${need > 1 ? 's' : ''} of this unit (${d} done)`;
  }
  const card = (id) => S.P.cards[KEY + id];
  function pool() { return all().list.filter(isOpen); }
  function dueList() {
    const t = today();
    return pool().filter((x) => { const c = card(x.id); return c && c.due <= t; }).sort((a, b) => card(a.id).due.localeCompare(card(b.id).due));
  }
  function counts() { const p = pool(); return { total: p.length, due: dueList().length, fresh: p.filter((x) => !card(x.id)).length, read: p.filter((x) => card(x.id)).length }; }
  /* Next story: a new one from the unit being worked on, else a due one, else an earlier new one,
     else the one read longest ago. */
  function choose() {
    const cur = latestUnit();
    const nw = pool().filter((x) => !card(x.id));
    const n = nw.find((x) => x.unit === cur);
    if (n) return n;
    const d = dueList(); if (d.length) return d[0];
    if (nw.length) return nw[0];
    return pool().slice().sort((a, b) => (card(a.id).last || '').localeCompare(card(b.id).last || ''))[0] || null;
  }
  const words = (x) => x.words || x.lines.reduce((a, l) => a + l.w.filter((s) => Array.isArray(s)).length, 0);

  /* ---------- playing (each speaker in a different voice when the device has several) ---------- */
  const Play = { token: 0 };
  function speakersOf(x) { const s = []; x.lines.forEach((l) => { if (l.sp && !s.includes(l.sp)) s.push(l.sp); }); return s; }
  function voiceFor(speaker, speakers) {
    const vs = Speech.langVoices(); const base = Speech.voice();
    if (!vs.length || !base) return base;
    const i = Math.max(0, speakers.indexOf(speaker));
    if (i === 0 || vs.length < 2) return base;
    const others = vs.filter((v) => v !== base && v.lang.slice(0, 2) === base.lang.slice(0, 2));
    return others.length ? others[(i - 1) % others.length] : base;
  }
  function stop() { Play.token++; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  function play(x, from, to, slow, onLine) {
    stop();
    if (!('speechSynthesis' in window) || !Speech.voice()) { toast('No ' + langName() + ' voice found on this device. See Settings → Speech.'); return Promise.resolve(false); }
    const tok = Play.token; const sps = speakersOf(x);
    return new Promise((res) => {
      const next = (i) => {
        if (tok !== Play.token) return res(false);
        if (i >= to) { if (onLine) onLine(-1); return res(true); }
        if (onLine) onLine(i);
        const l = x.lines[i];
        const u = new SpeechSynthesisUtterance(l.es);
        const v = voiceFor(l.sp, sps); u.voice = v; u.lang = v.lang;
        u.rate = (slow ? 0.7 : 1) * (S.P.settings.rate || 1);
        u.onend = () => setTimeout(() => next(i + 1), slow ? 400 : 200);
        u.onerror = () => next(i + 1);
        speechSynthesis.speak(u);
      };
      next(from);
    });
  }

  /* ---------- session ---------- */
  function start(sid) {
    if (!Object.keys(store()).length) return toast('Import the stories file first (Settings → Lesson packs).', 3500);
    if (!S.idx.packs.length) return toast('Import a lesson pack first.');
    const x = sid ? all().byId[sid] : choose();
    if (!x) return toast(all().list.length ? 'Finish a lesson first: stories unlock with the units you study.' : 'No stories for these units yet.', 3500);
    if (!isOpen(x)) return toast(lockText(x) + '.', 3500);
    const q = [{ id: 'sl:' + x.id, type: 'story_listen', skill: 'listening', instruction: 'Listen to the story first.', itemIds: [], _sid: x.id, _plain: true },
      { id: 'sr:' + x.id, type: 'story_read', skill: 'reading', instruction: 'Read and listen.', itemIds: [], _sid: x.id, _plain: true }];
    (x.questions || []).forEach((qq, k) => {
      const order = shuffle(qq.options.map((_, i) => i));
      q.push({ id: 'sq:' + x.id + '#' + k, type: 'story_question', skill: 'reading', instruction: 'Answer about the story.', itemIds: [], _sid: x.id, _noNote: true,
        prompt: qq.q, options: order.map((i) => qq.options[i]), answer: order.indexOf(qq.answer), explain: qq.explain });
    });
    q.push({ id: 'se:' + x.id, type: 'story_end', skill: 'reading', instruction: 'Read it again with the English.', itemIds: [], _sid: x.id, _plain: true });
    SES = { mode: 'story', sid: x.id, queue: q, keepLast: true, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now(), taps: new Set(), xpBonus: card(x.id) ? Math.round(READ_XP / 2) : READ_XP };
    $('#session').classList.remove('hidden'); nextExercise();
  }
  function advance(ex) {
    if (!SES) return;
    stop(); closePop();
    if (!(ex.id in SES.firstTry)) { SES.firstTry[ex.id] = null; SES.answered++; }
    SES.pos++; nextExercise();
  }
  function graded(ex, ok) {
    if (!ex._sid || !SES || SES.mode !== 'story') return;
    SES.sscore = SES.sscore || { n: 0, ok: 0 };
    SES.sscore.n++; if (ok) SES.sscore.ok++;
  }
  /* Bookkeeping when the last screen opens: the story card, new words, tapped words. */
  function update(sid) {
    if (!SES || SES.supdated) return;
    SES.supdated = true;
    const x = all().byId[sid];
    const sc = SES.sscore || { n: 0, ok: 0 };
    const ok = !sc.n || sc.ok / sc.n >= 0.7;
    const t = today(); const k = KEY + sid; const now = new Date().toISOString();
    const c = S.P.cards[k] || { box: 0, due: t, reps: 0, lapses: 0, first: t };
    c.reps++;
    if (ok) { if (c.upDay !== t) { c.box = Math.min(c.box + 1, SR_INTERVALS.length - 1); c.upDay = t; } c.due = addDays(t, SR_INTERVALS[Math.max(c.box, 2)]); }
    else { c.lapses++; c.box = Math.max(0, Math.min(c.box, 2) - 1); c.due = addDays(t, 2); }
    c.last = now;
    S.P.cards[k] = c;
    // new words of the story start in review tomorrow
    (x.newWords || []).forEach((w) => { if (S.idx.items[w.id] && !S.P.cards[w.id]) S.P.cards[w.id] = { box: 0, due: addDays(t, 1), reps: 0, lapses: 0, first: t, last: now }; });
    // tapped lesson words come back sooner; tapped on 3 readings they go into the notebook
    SES.tapped = [];
    SES.taps.forEach((id) => {
      const it = S.idx.items[id]; if (!it || it.cat === 'grammar') return;
      const cc = S.P.cards[id];
      if (!cc) S.P.cards[id] = { box: 0, due: t, reps: 0, lapses: 0, first: t, last: now };
      else if (cc.due > addDays(t, 1)) { cc.due = addDays(t, 1); cc.last = now; }
      const tk = 'tap:' + id; const tc = S.P.cards[tk] || { n: 0 };
      tc.n = (tc.n || 0) + 1; tc.last = now;
      if (tc.n >= TAPS_TO_NOTE) {
        if (!S.P.mistakes['item:' + id]) { addMistake({ id: 'drill:' + id, itemIds: [id] }); SES.noted = (SES.noted || 0) + 1; }
        tc.n = 0;
      }
      S.P.cards[tk] = tc;
      SES.tapped.push(id);
    });
    save();
  }

  /* ---------- screens ---------- */
  const kindName = (x) => x.kind === 'dialogue' ? 'Dialogue' : 'Story';
  function head(x, art) {
    const sibs = all().byPack[x.lessonPack] || [x];
    const p = S.idx.packs.find((q) => q.packId === x.lessonPack);
    return `${art && p ? `<div class="st-art">${Look.unitArt(p.unit)}</div>` : ''}<div class="ls-head"><div class="kicker">Unit ${x.unit} · ${kindName(x)} ${sibs.indexOf(x) + 1} of ${sibs.length}</div><h3>${esc(x.title)}</h3>${x.titleEn ? `<div class="small muted">${esc(x.titleEn)}</div>` : ''}</div>`;
  }
  function playerHtml() {
    return `<div class="ls-player"><div class="listen-row"><button class="speak big" id="stAll" aria-label="Play">${Look.icon('speaker')}</button><button class="speak slow" id="stSlow" aria-label="Play slowly">${Look.icon('speaker')}<small>slow</small></button></div>
      <div class="small muted ls-status" id="stStatus"></div></div>`;
  }
  function wirePlayer(x, area, onLine) {
    const st = $('#stStatus', area);
    const say = (i) => { if (st) st.textContent = i < 0 ? '' : (x.lines[i].sp ? x.lines[i].sp + ' · ' : '') + `sentence ${i + 1} of ${x.lines.length}`; if (onLine) onLine(i); };
    $('#stAll', area).onclick = () => play(x, 0, x.lines.length, false, say);
    $('#stSlow', area).onclick = () => play(x, 0, x.lines.length, true, say);
    return say;
  }
  function renderListen(ex, area) {
    const x = all().byId[ex._sid];
    const sps = speakersOf(x);
    area.innerHTML = `${head(x, true)}${playerHtml()}
      ${sps.length ? `<p class="small muted">${sps.map(esc).join(', ')}${sps.length > 1 && Speech.langVoices().length > 1 ? ' (each in a different voice)' : ''}.</p>` : ''}
      <div class="card ls-tip small">${Look.icon('bulb')} Listen once without the text and catch what you can. About ${words(x)} words, ${Math.max(1, Math.round(words(x) / 120))} min. Then read it with the voice.</div>
      <button class="btn block" id="stGo">Read the ${x.kind === 'dialogue' ? 'dialogue' : 'story'}</button>`;
    const say = wirePlayer(x, area);
    $('#stGo', area).onclick = () => advance(ex);
    if (Speech.canSpeak()) setTimeout(() => { if (SES && SES.queue[SES.pos] === ex) play(x, 0, x.lines.length, false, (i) => { say(i); if (i < 0) { const s = $('#stStatus'); if (s) s.textContent = 'Finished. Play it again, or go on and read it.'; } }); }, 400);
    else $('#stStatus', area).textContent = 'No ' + langName() + ' voice on this device: go straight to reading.';
    return null;
  }
  /* The text, word by word: each word can be tapped. */
  function textHtml(x, opts = {}) {
    const seg = (s) => Array.isArray(s) ? `<span class="st-w${x.g[s[1]] && x.g[s[1]].n ? ' new' : ''}" data-g="${s[1]}">${esc(s[0])}</span>` : esc(s);
    const bubble = (i) => `<button class="st-tr" data-tr="${i}" aria-label="Sentence in English">${Look.icon('speech')}</button>`;
    if (x.kind === 'dialogue' || opts.lines) {
      return `<div class="st-text st-lines">${x.lines.map((l, i) => `<div class="st-line">${l.sp && (i === 0 || x.lines[i - 1].sp !== l.sp || opts.lines) ? `<div class="ls-sp">${esc(l.sp)}</div>` : ''}<span class="st-s" data-i="${i}">${l.w.map(seg).join('')}</span>${opts.en ? `<div class="small muted st-en">${esc(l.en)}</div>` : ' ' + bubble(i)}</div>`).join('')}</div>`;
    }
    let html = '<div class="st-text"><p>';
    x.lines.forEach((l, i) => {
      if (l.p && i > 0) html += '</p><p>';
      html += `<span class="st-s" data-i="${i}">${l.w.map(seg).join('')}</span>${bubble(i)} `;
    });
    return html + '</p></div>';
  }
  function unitOf(it) { const p = S.idx.packs.find((q) => q.packId === it.packId); return p ? p.unit.order : null; }
  /* What a tapped word shows. */
  function wordInfo(x, gi, surface) {
    const g = x.g[gi] || {};
    const it = g.i && S.idx.items[g.i];
    const base = it ? it.es : (g.b || surface);
    const en = it ? it.en : (g.en || '');
    let where;
    if (g.n) where = '<span class="pchip warn">New word</span> It goes into your reviews when you finish.';
    else if (it && it.story) where = '<span class="pchip kind">Story word</span> From an earlier story.';
    else if (it) where = `<span class="pchip kind">Unit ${unitOf(it)}</span> A word from your lessons.`;
    else if (g.x) where = '<span class="pchip behind">Explained here</span> Not in your lessons yet.';
    else where = '<span class="pchip ok">Everyday word</span>';
    const bare = stripAcc(norm(base)).replace(/^(el|la|los|las|un|una|le|les|l'|l’)\s*/, '').split(/[\s,/(]/)[0];
    const sameForm = bare === stripAcc(norm(surface));
    return `<div class="row"><button class="speak" id="popSay" aria-label="Listen">${Look.icon('speaker')}</button><div class="grow"><div class="st-pw">${esc(surface)}</div>
      ${sameForm ? '' : `<div class="small muted">from <b>${esc(base)}</b>${g.f ? ' · ' + esc(g.f) : ''}</div>`}${sameForm && g.f ? `<div class="small muted">${esc(g.f)}</div>` : ''}</div><button class="x" id="popX" aria-label="Close">✕</button></div>
      <div class="st-pm">${esc(en)}</div><div class="small muted">${where}</div>`;
  }
  function pop(html, sayText) {
    let p = $('#stPop');
    if (!p) { p = document.createElement('div'); p.id = 'stPop'; p.className = 'st-pop'; $('#session').appendChild(p); }
    p.innerHTML = html; p.classList.remove('hidden');
    $('#popX', p).onclick = closePop;
    const s = $('#popSay', p); if (s) s.onclick = () => { stop(); Speech.say(sayText); };
  }
  function closePop() { const p = $('#stPop'); if (p) p.remove(); $$('.st-w.pick, .st-s.pick').forEach((e) => e.classList.remove('pick')); }
  function wireText(x, area, opts = {}) {
    $$('.st-w', area).forEach((w) => w.onclick = (e) => {
      e.stopPropagation(); closePop(); w.classList.add('pick');
      const gi = +w.dataset.g; const g = x.g[gi] || {};
      if (g.i && SES && SES.taps && !opts.noCount && !g.n) SES.taps.add(g.i);
      pop(wordInfo(x, gi, w.textContent), w.textContent);
      if (Speech.canSpeak()) { stop(); Speech.say(w.textContent); }
    });
    $$('.st-tr', area).forEach((b) => b.onclick = (e) => {
      e.stopPropagation(); closePop();
      const i = +b.dataset.tr; const l = x.lines[i];
      const s = $(`.st-s[data-i="${i}"]`, area); if (s) s.classList.add('pick');
      pop(`<div class="row"><button class="speak" id="popSay" aria-label="Listen">${Look.icon('speaker')}</button><div class="grow small muted">${l.sp ? esc(l.sp) + ' · ' : ''}Sentence ${i + 1}</div><button class="x" id="popX" aria-label="Close">✕</button></div>
        <div class="st-pes">${esc(l.es)}</div><div class="st-pm">${esc(l.en)}</div>`, l.es);
      const ps = $('#popSay'); if (ps) ps.onclick = () => play(x, i, i + 1, false, hiFn(area));
    });
  }
  const hiFn = (area) => (i) => {
    $$('.st-s', area).forEach((r) => r.classList.toggle('on', +r.dataset.i === i));
    const r = $(`.st-s[data-i="${i}"]`, area); if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  function renderRead(ex, area) {
    const x = all().byId[ex._sid];
    const nNew = (x.newWords || []).length;
    area.innerHTML = `${head(x)}${playerHtml()}
      <div class="small muted st-help">Tap any word for its meaning, or ${Look.icon('speech')} for the sentence in English.${nNew ? ` <span class="st-demo">Underlined</span> words are new (${nNew}).` : ''}</div>
      ${textHtml(x)}
      <button class="btn block" id="stQ" style="margin-top:14px">${(x.questions || []).length ? 'Questions' : 'Finish reading'}</button><div class="st-room"></div>`;
    wirePlayer(x, area, hiFn(area));
    wireText(x, area);
    $('#stQ', area).onclick = () => advance(ex);
    return null;
  }
  function renderQuestion(ex, area, api) {
    const x = all().byId[ex._sid];
    area.innerHTML = `<div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>${optionsHtml(ex.options)}
      <details class="st-peek"><summary class="linkbtn">${Look.icon('book')} Look at the text again</summary>${textHtml(x)}</details>`;
    wireText(x, area, { noCount: true });
    const get = wireOptions(area, api);
    return () => { stop(); closePop(); return choiceResult(ex, get(), area); };
  }
  function renderEnd(ex, area) {
    const x = all().byId[ex._sid];
    update(x.id);
    const nw = (x.newWords || []).filter((w) => S.idx.items[w.id]);
    const tapped = (SES.tapped || []).map((id) => S.idx.items[id]).filter(Boolean);
    area.innerHTML = `${head(x)}${playerHtml()}${textHtml(x, { lines: true, en: true })}
      ${nw.length ? `<div class="card st-new"><h3>${Look.icon('sparkle')} New words, now in your reviews</h3><ul class="list">${nw.map((w) => `<li class="row">${speakBtn(w.es.split(' / ')[0])}<div class="grow"><b>${esc(w.es)}</b><div class="small muted">${esc(w.en)}</div></div></li>`).join('')}</ul></div>` : ''}
      ${tapped.length ? `<div class="card"><h3>${Look.icon('review')} Words you looked up</h3><p class="small muted">They come back in your next review${SES.noted ? `; ${SES.noted} looked up three times ${SES.noted > 1 ? 'are' : 'is'} now in your mistakes notebook` : ''}.</p><p>${tapped.map((it) => `<b>${esc(it.es)}</b> <span class="muted">${esc(it.en)}</span>`).join(' · ')}</p></div>` : ''}
      <button class="btn block" id="stFin">Finish</button>`;
    wirePlayer(x, area, hiFn(area));
    wireText(x, area, { noCount: true });
    $$('.st-s', area).forEach((s) => s.addEventListener('click', (e) => { if (e.target.closest('.st-w')) return; const i = +s.dataset.i; play(x, i, i + 1, false, hiFn(area)); }));
    $('#stFin', area).onclick = () => advance(ex);
    return null;
  }

  /* ---------- Learn tab, Review tab, story list ---------- */
  function buttonHtml() {
    if (!S.idx.packs.length || !pool().length) return '';
    const c = counts();
    const tag = c.fresh ? `${c.fresh} new` : (c.due ? `${c.due} to re-read` : 'read again');
    return `<button class="btn ghost block sp-btn" id="stBtn" style="text-transform:none">${Look.icon('book')} Read a story <span class="tag">${tag}</span></button>`;
  }
  /* Small button on each unit card. */
  function unitBtn(p) {
    const xs = (all().byPack || {})[p.packId];
    if (!xs || !xs.length) return '';
    const read = xs.filter((x) => card(x.id)).length;
    return `<button class="btn small ghost" data-stu="${esc(p.packId)}">${Look.icon('book')} Stories ${read === xs.length ? Look.icon('check') : `${read}/${xs.length}`}</button>`;
  }
  function cardHtml() {
    if (!S.idx.packs.length) return '';
    const have = all().list.length;
    const c = counts();
    let body;
    if (!Object.values(store()).some((p) => p.language.target === S.idx.lang)) body = `<p>Import the ${esc(langName())} stories file to start (Settings → Lesson packs → Import).</p>`;
    else if (!have) body = '<p>No stories for the units on this device yet.</p>';
    else body = `<p>${c.total ? `${c.read} of ${c.total} open stories read.${c.due ? ` <b>${c.due}</b> to re-read today.` : ''}` : 'Finish a lesson first: stories unlock with the units you study.'}</p>`;
    return `<div class="card"><h3>${Look.icon('book')} Short stories</h3>${body}
      <p class="small muted">About 5 to 8 minutes: listen to a short story or dialogue at your level, read it with the voice (tap any word), answer a few questions, then read it with the English.</p>
      <button class="btn block" id="stBtn2" ${c.total ? '' : 'disabled'}>${Look.icon('book')} Read a story</button>
      ${have ? '<button class="btn ghost block" id="stList" style="margin-top:8px">Choose a story</button>' : ''}</div>`;
  }
  function listPage(onlyPack) {
    const t = today();
    const byUnit = {};
    all().list.filter((x) => !onlyPack || x.lessonPack === onlyPack).forEach((x) => { (byUnit[x.unit] = byUnit[x.unit] || []).push(x); });
    const html = Object.keys(byUnit).sort((a, b) => a - b).map((u) => {
      const xs = byUnit[u];
      const p = S.idx.packs.find((q) => q.packId === xs[0].lessonPack);
      return `<div class="card"><h3>Unit ${u} · ${esc(p ? p.unit.title : '')}</h3>
        <ul class="list">${xs.map((x) => { const c = card(x.id); const open = isOpen(x); const tag = !c ? 'new' : c.due <= t ? 're-read' : 'read';
          return `<li class="row"><div class="grow"><b>${esc(x.title)}</b><div class="small muted">${kindName(x)} · ${esc(x.titleEn || '')}${open ? '' : ' · ' + esc(lockText(x))}</div></div>${open ? `<span class="pchip ${tag === 're-read' ? 'warn' : tag === 'read' ? 'ok' : 'kind'}">${tag}</span><button class="btn small" data-sts="${esc(x.id)}">${c ? 'Read' : 'Start'}</button>` : `<span class="small muted">${Look.icon('lock')}</span>`}</li>`; }).join('')}</ul></div>`;
    }).join('');
    pageShell(onlyPack ? 'Stories' : 'Short stories', html || '<div class="card"><p class="muted">Nothing here yet.</p></div>');
    $$('[data-sts]').forEach((b) => b.onclick = () => { closeSession(); start(b.dataset.sts); });
  }
  function wire(v) {
    const a = $('#stBtn', v); if (a) a.onclick = () => start();
    const b = $('#stBtn2', v); if (b) b.onclick = () => start();
    const c = $('#stList', v); if (c) c.onclick = () => listPage();
    $$('[data-stu]', v).forEach((u) => u.onclick = () => listPage(u.dataset.stu));
  }

  return { load, importPack, merge, packsHtml, wireSettings, addItems, start, advance, graded, buttonHtml, unitBtn, cardHtml, wire, stop, counts, all, pool, choose, isOpen, needed, refresh,
    render: { listen: renderListen, read: renderRead, question: renderQuestion, end: renderEnd } };
})();

RENDER.story_listen = (ex, area) => Stories.render.listen(ex, area);
RENDER.story_read = (ex, area) => Stories.render.read(ex, area);
RENDER.story_question = (ex, area, api) => Stories.render.question(ex, area, api);
RENDER.story_end = (ex, area) => Stories.render.end(ex, area);
window.Stories = Stories;
/* The stories are read once the database is open; the index and screens are rebuilt when they arrive. */
DB.open().then(Stories.load).then(() => { if (S.idx) { buildIndex(); if (!SES) render(); } }).catch(() => {});
