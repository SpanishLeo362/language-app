/* Hablo end-of-unit tests (since 1.9.0). Design: docs/TESTS.md.

   Material comes from a separate "tests file" per language (format 'lh-tests'), kept on the
   device in IndexedDB (kv 'tests'); like lesson packs it is imported on each device and never
   synced. Each unit test has the unit's can-do goals and four parts:
     reading    a new text written for the unit, questions on it
     listening  a new passage read by the device voice, questions, 3 dictation lines
     writing    short tasks marked exactly + one OU-style task (automatic checks + self-marking)
     speaking   short spoken answers marked through the microphone + one OU-style spoken task
   Every question belongs to a goal; the result shows each goal as mastered or needs work.
   Pass: 70% overall (the four parts count equally) and at least 60% in each part.
   A part can be taken again from the next day; the best score of each part counts.

   Progress (in S.P.cards, so it syncs like any card):
     ut:<testId>   { parts: { reading: { best, last, day, tries }, … }, goals: { <goalId>: { <part>: [right, asked] } },
                     passed: <day>, first, last }
   A wrong answer: the words and grammar of the question come due in review today, and the
   question goes into the mistakes notebook ('utq:<questionId>'; reading and listening questions
   put their words in the notebook instead). */
'use strict';

const Tests = (() => {
  const PARTS = [
    { id: 'reading', name: 'Reading', icon: 'book', mins: 5 },
    { id: 'listening', name: 'Listening', icon: 'headphones', mins: 5 },
    { id: 'writing', name: 'Writing', icon: 'pen', mins: 6 },
    { id: 'speaking', name: 'Speaking', icon: 'mic', mins: 4 }
  ];
  const PASS_ALL = 70, PASS_PART = 60, GOAL_OK = 70, PASS_XP = 20;
  const TASK_SHARE = 0.4; // the open task's share of the writing / speaking part
  const GRID = {
    writing: [['Content', 'Every point of the task is covered, with some detail.'], ['Range', 'Varied words and structures from the unit, not only the simplest ones.'],
      ['Accuracy', 'Grammar, verb endings, agreement, spelling and accents.'], ['Organisation', 'Clear order, paragraphs and linking words (y, pero, porque…).']],
    speaking: [['Content', 'Every point of the task is covered, with some detail.'], ['Range', 'Varied words and structures from the unit.'],
      ['Accuracy', 'Grammar and verb endings, as far as you can tell.'], ['Pronunciation and fluency', 'Clear sounds, few long pauses, natural rhythm.']]
  };
  const LEVELS = [['Not yet', 0], ['Partly', 1], ['Yes', 2]];
  const store = () => (S.tests = S.tests || {});

  /* ---------- files ---------- */
  function validate(p) {
    const errs = [];
    if (p.formatVersion !== 1) errs.push('Unsupported tests file version ' + p.formatVersion + '. Update the app.');
    if (!p.packId) errs.push('Missing packId.');
    if (!p.language || !p.language.target) errs.push('Missing language.');
    if (!Array.isArray(p.tests)) errs.push('Missing tests.');
    (p.tests || []).forEach((t) => { if (!t.id || !t.lessonPack || !Array.isArray(t.goals) || PARTS.some((x) => !t[x.id])) errs.push('Bad unit test ' + (t.id || '?')); });
    if (errs.length) throw new Error(errs.slice(0, 5).join(' '));
  }
  async function load() { try { S.tests = (await DB.get('tests')) || {}; } catch (e) { S.tests = {}; } }
  const persist = () => DB.set('tests', store());
  async function importPack(p) {
    validate(p);
    const old = store()[p.packId];
    if (old && (old.packVersion || 1) > (p.packVersion || 1)) {
      const ok = await modal('Older version', `<p>This device already has version ${old.packVersion} of this tests file. Replace it with older version ${p.packVersion || 1}?</p>`, [{ label: 'Keep current', cls: 'ghost' }, { label: 'Replace', value: true }]);
      if (!ok) return;
    }
    store()[p.packId] = p; await persist(); IX = null;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    S.tab = 'learn'; render();
    toast(`${old ? 'Updated' : 'Added'}: unit tests, ${p.tests.length} unit${p.tests.length > 1 ? 's' : ''}`, 3500);
  }
  async function remove(id) { delete store()[id]; await persist(); IX = null; }
  async function merge(packs) {
    let n = 0;
    for (const p of Object.values(packs || {})) { const o = store()[p.packId]; if (!o || (o.packVersion || 1) < (p.packVersion || 1)) { store()[p.packId] = p; n++; } }
    if (n) { await persist(); IX = null; }
  }
  function packsHtml() {
    const ps = Object.values(store()).sort((a, b) => a.language.target.localeCompare(b.language.target));
    if (!ps.length) return '';
    return `<ul class="list">${ps.map((p) => `<li class="row"><span class="lang-code">${esc(p.language.target.toUpperCase())}</span><div class="grow"><b>${Look.icon('trophy')} Unit tests</b><div class="small muted">${esc(p.covers || '')}${p.covers ? ' · ' : ''}version ${p.packVersion || 1} · ${p.tests.length} units</div></div><button class="btn small ghost" data-utdel="${esc(p.packId)}">Remove</button></li>`).join('')}</ul>`;
  }
  function wireSettings(v) {
    $$('[data-utdel]', v).forEach((b) => b.onclick = async () => {
      const ok = await modal('Remove the unit tests?', '<p>The unit tests disappear from this device. Your results are kept, so importing the file again brings everything back.</p>', [{ label: 'Cancel', cls: 'ghost' }, { label: 'Remove', cls: 'danger', value: true }]);
      if (ok) { await remove(b.dataset.utdel); render(); }
    });
  }

  /* ---------- material for the current language ---------- */
  let IX = null;
  function file() { return S.idx ? Object.values(store()).find((p) => p.language.target === S.idx.lang) || null : null; }
  function ix() {
    const f = file();
    if (IX && IX.idx === S.idx && IX.f === f) return IX;
    const out = { idx: S.idx, f, list: [], byId: {}, byPack: {}, q: {} };
    if (f) {
      f.tests.forEach((t0) => {
        const p = S.idx.packs.find((x) => x.packId === t0.lessonPack);
        if (!p) return; // its lesson pack is not on this device
        const t = Object.assign({ unit: p.unit.order, pack: p }, t0);
        out.list.push(t); out.byId[t.id] = t; out.byPack[p.packId] = t;
        PARTS.forEach((pt) => {
          (t[pt.id].qs || []).forEach((q) => { out.q[q.id] = { q, t, part: pt.id }; });
          (t[pt.id].dict || []).forEach((d) => { out.q[d.id] = { q: Object.assign({ k: 'dict' }, d), t, part: pt.id }; });
        });
      });
      out.list.sort((a, b) => a.unit - b.unit);
    }
    IX = out;
    return out;
  }
  const has = () => !!file() && ix().list.length > 0;
  const rec = (t) => S.P.cards['ut:' + t.id] || null;
  function lessonsLeft(t) { return t.pack.lessons.filter((L) => !S.P.lessonsDone[L.id]).length; }
  const open = (t) => lessonsLeft(t) === 0;
  const best = (r, part) => (r && r.parts && r.parts[part] ? r.parts[part].best : null);
  function overall(r) {
    const s = PARTS.map((p) => best(r, p.id));
    return s.some((x) => x == null) ? null : Math.round(s.reduce((a, b) => a + b, 0) / s.length);
  }
  function passes(r) { const o = overall(r); return o != null && o >= PASS_ALL && PARTS.every((p) => best(r, p.id) >= PASS_PART); }
  function status(t) {
    const r = rec(t);
    if (r && r.passed) return 'passed';
    if (!open(t)) return 'locked';
    if (!r || !r.parts || !Object.keys(r.parts).length) return 'ready';
    return overall(r) == null ? 'started' : 'failed';
  }
  /* Goal: right / asked over the latest attempt of each part. */
  function goalState(r, gid) {
    const g = r && r.goals && r.goals[gid];
    if (!g) return null;
    let ok = 0, n = 0; const parts = [];
    Object.entries(g).forEach(([part, [a, b]]) => { ok += a; n += b; parts.push([part, b ? Math.round(a / b * 100) : 0]); });
    return n ? { pct: Math.round(ok / n * 100), parts } : null;
  }
  function doneToday(r, part) { return !!(r && r.parts && r.parts[part] && r.parts[part].day === today()); }

  /* ---------- exercises ---------- */
  function shuf(opts, a) { const order = shuffle(opts.map((_, i) => i)); return { options: order.map((i) => opts[i]), answer: order.indexOf(a) }; }
  function qEx(q, t, part) {
    const base = { id: 'ut:' + q.id, itemIds: (q.items || []).filter((id) => S.idx.items[id]), packId: t.lessonPack, explain: q.why, _ut: { t: t.id, part, q: q.id, g: q.g } };
    const noted = { _mkey: 'utq:' + q.id };
    if (part === 'reading') return Object.assign(base, { type: 'ut_rq', skill: 'reading', instruction: q.ins || 'Answer about the text.', prompt: q.q, _noNote: true }, shuf(q.options, q.a));
    if (part === 'listening' && q.k === 'dict') return Object.assign(base, noted, { type: 'ut_dict', skill: 'listening', instruction: 'Type what you hear.', audioText: q.es, en: q.en });
    if (part === 'listening') return Object.assign(base, { type: 'ut_lq', skill: 'listening', instruction: q.ins || 'Answer about what you heard.', prompt: q.q, _noNote: true }, shuf(q.options, q.a));
    if (q.k === 'pick') return Object.assign(base, noted, { type: 'fill_blank', skill: 'writing', instruction: q.ins || 'Choose the right word(s).', text: q.text, translation: q.en }, shuf(q.options, q.a));
    if (q.k === 'type') return Object.assign(base, noted, { type: 'fill_blank', skill: 'writing', instruction: q.ins || 'Type the missing word(s).', text: q.text, translation: q.en, accept: q.accept, hint: q.hint });
    if (q.k === 'tr') return Object.assign(base, noted, { type: 'translate', skill: 'writing', instruction: q.ins || 'Write this in ' + langName() + '.', prompt: q.en, accept: q.accept });
    if (q.k === 'say') return Object.assign(base, noted, { type: 'ut_say', skill: 'speaking', instruction: q.ins || 'Say this in ' + langName() + '.', prompt: q.en, modelAnswers: q.model, must: q.must || [], _say: 'say' });
    if (q.k === 'ask') return Object.assign(base, noted, { type: 'ut_say', skill: 'speaking', instruction: q.ins || 'Listen and answer in a full sentence.', prompt: q.q, audioText: q.q, modelAnswers: q.model, must: q.must || [], translation: q.en, _say: 'ask' });
    return null;
  }
  function taskEx(task, t, part, n) {
    return { id: 'ut:' + task.id, type: part === 'writing' ? 'ut_write' : 'ut_talk', skill: part, instruction: part === 'writing' ? 'Writing task' : 'Speaking task',
      itemIds: [], packId: t.lessonPack, _noNote: true, _task: task, _ut: { t: t.id, part, q: task.id, g: task.g, w: Math.max(2, n * TASK_SHARE / (1 - TASK_SHARE)) } };
  }

  /* ---------- a part = one session ---------- */
  function startPart(id, part) {
    const t = ix().byId[id]; if (!t) return;
    const P = t[part];
    const q = [];
    if (part === 'reading') q.push({ id: 'ut:' + t.id + ':text', type: 'ut_text', skill: 'reading', instruction: 'Read the text.', itemIds: [], _ut: { t: t.id, part, plain: true } });
    if (part === 'listening') q.push({ id: 'ut:' + t.id + ':passage', type: 'ut_passage', skill: 'listening', instruction: 'Listen to the recording.', itemIds: [], _ut: { t: t.id, part, plain: true } });
    const qs = (P.qs || []).map((x) => qEx(x, t, part)).filter(Boolean);
    q.push(...(part === 'reading' || part === 'listening' ? qs : shuffle(qs)));
    if (part === 'listening') (P.dict || []).forEach((d) => q.push(qEx(Object.assign({ k: 'dict' }, d), t, part)));
    if (P.task) q.push(taskEx(P.task, t, part, qs.length));
    SES = { mode: 'utest', noRetry: true, queue: q, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now(),
      ut: { t: t.id, part, pts: 0, max: 0, goals: {}, missed: [] },
      onFinish: () => finishPart(t, part), extraHtml: () => partResultHtml(t, part), afterFinish: () => afterPart(t, part) };
    $('#session').classList.remove('hidden'); nextExercise();
  }
  function advance(ex) {
    if (!SES) return;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (!(ex.id in SES.firstTry)) { SES.firstTry[ex.id] = null; SES.answered++; }
    SES.pos++; nextExercise();
  }
  /* Called from showFeedback for every first answer. */
  function graded(ex, ok) {
    if (!ex._ut || ex._ut.plain || !SES || !SES.ut) return;
    const w = ex._ut.w || 1;
    const got = ex._frac != null ? ex._frac * w : (ok ? w : 0);
    SES.ut.pts += got; SES.ut.max += w;
    [].concat(ex._ut.g || []).forEach((g) => { const x = SES.ut.goals[g] = SES.ut.goals[g] || [0, 0]; x[0] += got / w; x[1] += 1; });
    if (!ok) {
      SES.ut.missed.push(ex);
      // reading and listening questions: their words go into the notebook
      if (ex._noNote) ex.itemIds.filter((id) => S.idx.items[id] && S.idx.items[id].cat !== 'grammar').forEach((id) => addMistake({ id: 'x', _mkey: 'item:' + id }));
    }
  }
  function finishPart(t, part) {
    const u = SES.ut; const d = today(); const now = new Date().toISOString();
    const pct = u.max ? Math.round(u.pts / u.max * 100) : 0;
    const r = Object.assign({ parts: {}, goals: {}, first: d }, rec(t));
    r.parts = Object.assign({}, r.parts); r.goals = Object.assign({}, r.goals);
    const old = r.parts[part];
    r.parts[part] = { best: Math.max(old ? old.best : 0, pct), last: pct, day: d, tries: (old ? old.tries : 0) + 1 };
    Object.entries(u.goals).forEach(([g, v]) => { r.goals[g] = Object.assign({}, r.goals[g], { [part]: [Math.round(v[0] * 100) / 100, v[1]] }); });
    r.last = now;
    u.pct = pct; u.wasPassed = !!r.passed;
    if (!r.passed && passes(r)) { r.passed = d; u.newPass = true; SES.xpBonus = (SES.xpBonus || 0) + PASS_XP; }
    S.P.cards['ut:' + t.id] = r;
  }
  function verdict(t) {
    const r = rec(t); const o = overall(r);
    const left = PARTS.filter((p) => best(r, p.id) == null).map((p) => p.name);
    const low = PARTS.filter((p) => best(r, p.id) != null && best(r, p.id) < PASS_PART).map((p) => p.name);
    if (r && r.passed) return { cls: 'ok', text: `Unit mastered${o != null ? ` · ${o}% overall` : ''}` };
    if (left.length) return { cls: 'behind', text: `Still to do: ${left.join(', ')}` };
    const why = [];
    if (o < PASS_ALL) why.push(`overall ${o}% (pass: ${PASS_ALL}%)`);
    if (low.length) why.push(`${low.join(', ')} under ${PASS_PART}%`);
    return { cls: 'warn', text: `Not passed yet: ${why.join('; ')}. Take ${low.length ? 'th' + (low.length > 1 ? 'ose parts' : 'at part') : 'your weakest part'} again tomorrow.` };
  }
  function partResultHtml(t, part) {
    const u = SES.ut; const P = PARTS.find((p) => p.id === part);
    const ok = u.pct >= PASS_PART;
    const gl = t.goals.filter((g) => u.goals[g.id]).map((g) => { const v = u.goals[g.id]; const pc = Math.round(v[0] / v[1] * 100); return `<li class="row"><span class="pchip ${pc >= GOAL_OK ? 'ok' : 'warn'}">${pc}%</span><div class="grow small">${esc(g.can)}</div></li>`; }).join('');
    const v = verdict(t);
    return `<div class="card ut-res">${u.newPass ? `<div class="ut-mastered">${Look.icon('trophy', 'big-ic sunfill')}<div><b>Unit ${t.unit} mastered!</b><div class="small muted">You passed every part. +${PASS_XP} XP</div></div></div>` : ''}
      <div class="row">${Look.icon(P.icon, 'big-ic')}<div class="grow"><b>${P.name}: ${u.pct}%</b><div class="small muted">${ok ? `Passed (you need ${PASS_PART}%).` : `You need ${PASS_PART}% to pass this part. You can take it again tomorrow.`}</div></div></div>
      ${gl ? `<ul class="list ut-goals">${gl}</ul>` : ''}
      ${u.missed.length ? `<p class="small">${Look.icon('review')} The words and grammar of the ${u.missed.length} question${u.missed.length > 1 ? 's' : ''} you missed are back in today's review and in your mistakes notebook.</p>` : ''}
      ${u.newPass ? '' : `<p class="small"><span class="pchip ${v.cls}">Unit test</span> ${esc(v.text)}</p>`}</div>`;
  }
  function afterPart(t, part) {
    const tile = $('#session .stat.ok');
    if (tile) { $('.l', tile).textContent = 'Score'; $('.v', tile).textContent = SES.ut.pct + '%'; }
    const h = $('#session .done-screen h1');
    if (h) h.textContent = SES.ut.newPass ? '¡Enhorabuena!' : SES.ut.pct >= PASS_PART ? 'Part passed!' : 'Part finished';
    if (h && S.idx.lang === 'fr' && SES.ut.newPass) h.textContent = 'Félicitations !';
    const sub = $('#session .done-screen > p.muted'); if (sub) sub.textContent = `Unit ${t.unit} test · ${PARTS.find((p) => p.id === part).name}`;
    $('#fin').textContent = 'Back to the unit test';
    $('#fin').onclick = () => { closeSession(); testPage(t.id); };
  }

  /* ---------- notebook (called from app.js) ---------- */
  const known = (id) => has() && !!ix().q[id];
  function mistakeEx(m) {
    const e = ix().q[m.id]; if (!e) return null;
    const ex = e.q.k === 'dict' ? qEx(e.q, e.t, 'listening') : qEx(e.q, e.t, e.part);
    if (!ex || ex._noNote) return null;
    return Object.assign(ex, { _ut: undefined, _mkey: 'utq:' + m.id });
  }
  function view(m) {
    const { q, t } = ix().q[m.id];
    if (q.k === 'dict') return { label: 'Listening', q: 'Type what you hear · Unit ' + t.unit + ' test', a: q.es, say: q.es, unit: t.unit };
    if (q.k === 'pick') return { label: 'Unit test', q: q.en || 'Fill the gap', a: q.text.replace('___', q.options[q.a]), say: q.text.replace('___', q.options[q.a]), unit: t.unit };
    if (q.k === 'type') return { label: 'Unit test', q: q.en || 'Fill the gap', a: q.text.replace('___', q.accept[0]), say: q.text.replace('___', q.accept[0]), unit: t.unit };
    if (q.k === 'tr') return { label: 'Unit test', q: q.en, a: q.accept[0], say: q.accept[0], unit: t.unit };
    return { label: 'Speaking', q: q.k === 'ask' ? q.q : q.en, a: q.model[0], say: q.model[0], unit: t.unit };
  }

  /* ---------- renderers ---------- */
  const words = (s) => (String(s).match(/[^\s.,;:!?¿¡"“”«»()]+/g) || []).length;
  function textHtml(R) { return `<div class="ut-reading"><h3>${esc(R.title)}</h3>${R.paras.map((p) => `<p>${esc(p)}</p>`).join('')}</div>`; }
  function renderText(ex, area) {
    const t = ix().byId[ex._ut.t]; const R = t.reading;
    area.innerHTML = `${textHtml(R)}<div class="card ls-tip small">${Look.icon('bulb')} Read it once for the general idea, then again for detail. The text stays on screen with every question.</div>
      <button class="btn block" id="utGo">Questions</button>`;
    $('#utGo', area).onclick = () => advance(ex);
    return null;
  }
  function renderRQ(ex, area, api) {
    const t = ix().byId[ex._ut.t];
    area.innerHTML = `<details class="ut-textbox" open><summary class="linkbtn">The text</summary>${textHtml(t.reading)}</details>
      <div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>${optionsHtml(ex.options)}`;
    const get = wireOptions(area, api);
    return () => choiceResult(ex, get(), area);
  }
  /* The recording: all lines in a row (a different voice per speaker when the device has several). */
  let playId = 0;
  async function play(L, slow, status) {
    const id = ++playId;
    const vs = Speech.langVoices();
    const sps = Array.from(new Set(L.lines.map((l) => l.sp || '')));
    for (let i = 0; i < L.lines.length; i++) {
      if (id !== playId) return;
      if (status) status(i);
      const l = L.lines[i];
      const v = vs.length > 1 && l.sp ? vs[sps.indexOf(l.sp) % vs.length] : null;
      await say(l.es, slow, v);
      if (id !== playId) return;
      await new Promise((r) => setTimeout(r, slow ? 450 : 250));
    }
    if (status && id === playId) status(-1);
  }
  function say(text, slow, voice) {
    if (!voice) return Speech.say(text, { slow });
    return new Promise((res) => {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.voice = voice; u.lang = voice.lang;
      u.rate = (slow ? 0.65 : 1) * (S.P.settings.rate || 1);
      u.onend = () => res(true); u.onerror = () => res(false);
      speechSynthesis.speak(u);
    });
  }
  function stop() { playId++; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  function playerHtml() {
    return `<div class="listen-row"><button class="speak big" id="utPlay" aria-label="Play">${Look.icon('speaker')}</button><button class="speak slow" id="utSlow" aria-label="Play slowly">${Look.icon('speaker')}<small>slow</small></button></div>
      <div class="small muted ls-status" id="utSt"></div>`;
  }
  function wirePlayer(L, area) {
    const st = $('#utSt', area);
    const s = (i) => { if (st) st.textContent = i < 0 ? 'Finished. You may play it again as often as you like.' : `${L.lines[i].sp ? L.lines[i].sp + ' · ' : ''}${i + 1} of ${L.lines.length}`; };
    $('#utPlay', area).onclick = () => play(L, false, s);
    $('#utSlow', area).onclick = () => play(L, true, s);
    return s;
  }
  function renderPassage(ex, area) {
    const t = ix().byId[ex._ut.t]; const L = t.listening;
    const n = L.lines.reduce((a, l) => a + words(l.es), 0);
    area.innerHTML = `<div class="ls-head"><div class="kicker">Unit ${t.unit} test</div><h3>${esc(L.title)}</h3>${L.intro ? `<div class="small muted">${esc(L.intro)}</div>` : ''}</div>${playerHtml()}
      <div class="card ls-tip small">${Look.icon('bulb')} About ${Math.max(1, Math.round(n / 130))} minute${n > 190 ? 's' : ''}. Listen once without stopping, then again for detail. You can replay it during the questions. ${Speech.canSpeak() ? '' : `<b>No ${esc(langName())} voice on this device:</b> take this part on a device that has one.`}</div>
      <button class="btn block" id="utGo">Questions</button>`;
    const s = wirePlayer(L, area);
    $('#utGo', area).onclick = () => { stop(); advance(ex); };
    setTimeout(() => { if (SES && SES.queue[SES.pos] === ex) play(L, false, s); }, 400);
    return null;
  }
  function renderLQ(ex, area, api) {
    const t = ix().byId[ex._ut.t];
    area.innerHTML = `${playerHtml()}<div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>${optionsHtml(ex.options)}`;
    wirePlayer(t.listening, area);
    const get = wireOptions(area, api);
    return () => { stop(); return choiceResult(ex, get(), area); };
  }
  function renderDict(ex, area, api) {
    area.innerHTML = `${listenButtons(ex.audioText)}<div class="small muted" style="text-align:center;margin-top:-8px">${words(ex.audioText)} words</div>`;
    const t = typedArea(area, api, 'Type what you hear', true); t.rows = 2;
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const cb = $('#checkBtn'); if (cb && !cb.disabled) cb.click(); } });
    setTimeout(() => { if (SES && SES.queue[SES.pos] === ex && !SES.locked) Speech.say(ex.audioText); }, 400);
    return () => {
      t.disabled = true;
      const mean = ex.en ? `Meaning: “${ex.en}”` : '';
      if (window.Listen && Listen.compare) {
        const m = Listen.compare(t.value, ex.audioText);
        if (Listen.passes(m)) return { ok: true, accentWarn: m.soft > 0, correct: ex.audioText, note: mean };
        return { ok: false, correct: ex.audioText, note: `${m.n} of ${m.total} words right. ${mean}`.trim() };
      }
      return Object.assign(checkText(t.value, [ex.audioText]), { note: mean });
    };
  }
  function judgeSay(ex, alts) {
    const n = (s) => stripAcc(norm(s));
    const mustOk = (a) => !ex.must.length || ex.must.some((m) => n(a).includes(n(m.replace(/\*$/, ''))));
    if (ex._say === 'say') {
      const bestM = Math.max(...alts.map((a) => Math.max(...ex.modelAnswers.map((m) => wordMatch(a, m)))));
      const ok = bestM >= 0.7 && alts.some(mustOk);
      return { ok, correct: ex.modelAnswers[0], models: ex.modelAnswers, note: `Match: ${Math.round(bestM * 100)}%`, retryMsg: bestM < 0.7 ? `Match ${Math.round(bestM * 100)}%: you need 70%.` : 'Try to use: ' + ex.must.slice(0, 3).join(' / ') };
    }
    const ok = alts.some((a) => n(a).split(' ').length >= 3 && mustOk(a));
    return { ok, correct: ex.modelAnswers[0], models: ex.modelAnswers, retryMsg: ex.must.length ? 'Answer in a full sentence, using: ' + ex.must.slice(0, 3).join(' / ') : 'Answer in a full sentence.' };
  }
  function renderSay(ex, area, api) {
    return speakUI(Object.assign({}, ex, { type: 'speak_answer' }), area, api, (alts) => judgeSay(ex, alts));
  }

  /* Automatic checks of an open answer: length, points covered, unit words, grammar. */
  function autoCheck(task, text) {
    // l'appartement -> l' appartement, so 'appartement' is found as a word
    const prep = (s) => stripAcc(norm(s)).replace(/'/g, "' ").replace(/\s+/g, ' ').trim();
    const padded = ' ' + prep(text) + ' ';
    const hasForm = (f) => { const x = prep(f); return x && padded.includes(' ' + x + ' '); };
    const hasKw = (k) => { const x = prep(k.replace(/\*$/, '')); return x && (k.endsWith('*') ? padded.includes(' ' + x) : padded.includes(' ' + x + ' ')); };
    const w = words(text);
    const points = (task.points || []).map((p) => ({ t: p.t, ok: (p.kw || []).some(hasKw) }));
    const used = (task.use || []).filter((u) => (u.forms || [u.es]).some(hasForm)).map((u) => u.es);
    const gram = (task.gram || []).map((g) => { let ok = false; try { ok = new RegExp(g.re, 'i').test(stripAcc(norm(text))); } catch (e) { ok = false; } return { name: g.name, ok }; });
    const want = Math.min(task.useMin || 4, (task.use || []).length);
    const lenScore = w >= task.min ? 1 : w >= task.min * 0.7 ? 0.5 : 0;
    const ptScore = points.length ? points.filter((p) => p.ok).length / points.length : 1;
    const useScore = want ? Math.min(1, used.length / want) : 1;
    const gScore = gram.length ? gram.filter((g) => g.ok).length / gram.length : 1;
    return { w, points, used, want, gram, lenScore, ptScore, useScore, gScore, score: (lenScore + 2 * ptScore + useScore + gScore) / 5 };
  }
  function checksHtml(task, c, spoken) {
    const tick = (ok, half) => `<span class="ut-tick ${ok ? 'ok' : half ? 'half' : 'no'}">${ok ? '✓' : half ? '½' : '✗'}</span>`;
    return `<div class="card ut-checks"><b>${Look.icon('check')} Automatic checks</b>
      <ul class="list">
        <li class="row">${tick(c.lenScore === 1, c.lenScore === 0.5)}<div class="grow">Length: <b>${c.w}</b> words${spoken ? ' recognised' : ''} (aim: ${task.min}${task.max ? '–' + task.max : '+'})</div></li>
        ${c.points.map((p) => `<li class="row">${tick(p.ok)}<div class="grow">Point: ${esc(p.t)}</div></li>`).join('')}
        ${(task.use || []).length ? `<li class="row">${tick(c.useScore === 1, c.used.length > 0)}<div class="grow">Unit words used: <b>${c.used.length}</b> (aim: ${c.want})${c.used.length ? `<div class="small muted">${c.used.map(esc).join(', ')}</div>` : ''}</div></li>` : ''}
        ${c.gram.map((g) => `<li class="row">${tick(g.ok)}<div class="grow">Grammar: ${esc(g.name)}</div></li>`).join('')}
      </ul><p class="small muted">The app can see whether you covered the points and used the unit's language. It cannot judge style or every grammar mistake: that is your self-marking below.</p></div>`;
  }
  function gridHtml(part) {
    return `<div class="card ut-grid"><b>Mark yourself against the model answer</b><p class="small muted">Be as strict as an OU tutor would be.</p>
      ${GRID[part].map(([name, help], i) => `<div class="ut-crit"><div><b>${esc(name)}</b><div class="small muted">${esc(help)}</div></div><div class="ut-lv" role="group" aria-label="${esc(name)}">${LEVELS.map(([l, v]) => `<button class="btn small ghost" data-cr="${i}" data-v="${v}">${l}</button>`).join('')}</div></div>`).join('')}
      <button class="btn block" id="utMark" disabled>Finish this task</button></div>`;
  }
  function wireGrid(area, part, autoScore, ex, api, extra) {
    const marks = {};
    $$('[data-cr]', area).forEach((b) => b.onclick = () => {
      marks[b.dataset.cr] = +b.dataset.v;
      $$(`[data-cr="${b.dataset.cr}"]`, area).forEach((x) => { x.classList.toggle('ghost', x !== b); x.setAttribute('aria-pressed', x === b); });
      $('#utMark', area).disabled = Object.keys(marks).length < GRID[part].length;
    });
    $('#utMark', area).onclick = () => {
      const self = Object.values(marks).reduce((a, b) => a + b, 0) / (2 * GRID[part].length);
      const frac = Math.round((0.5 * autoScore() + 0.5 * self) * 100) / 100;
      ex._frac = frac;
      $$('button', area).forEach((b) => { b.disabled = true; });
      api.done({ ok: frac >= PASS_PART / 100, self: true, quiet: true, correct: '', note: `Task score: ${Math.round(frac * 100)}% (automatic checks ${Math.round(autoScore() * 100)}%, your marking ${Math.round(self * 100)}%).${extra ? ' ' + extra() : ''}` });
    };
  }
  function taskHead(task) {
    return `<div class="card ut-task"><p class="ut-prompt">${esc(task.prompt)}</p>${task.promptEs ? `<p class="small muted">${esc(task.promptEs)}</p>` : ''}
      <ul>${(task.points || []).map((p) => `<li>${esc(p.t)}</li>`).join('')}</ul>
      <div class="small muted">${task.min}${task.max ? '–' + task.max : '+'} ${task.spoken ? 'words (about ' + (task.secs || 60) + ' seconds)' : 'words'}${(task.use || []).length ? ` · try to use words from the unit, such as: ${task.use.slice(0, 6).map((u) => esc(u.es)).join(', ')}` : ''}</div></div>`;
  }
  function modelHtml(task) {
    return `<details class="card ut-model" open><summary><b>Model answer</b></summary><div class="row">${speakBtn(task.model)}<div class="grow">${task.model.split('\n').map((p) => `<p>${esc(p)}</p>`).join('')}</div></div>${task.modelEn ? `<details><summary class="linkbtn small">English</summary><p class="small muted">${esc(task.modelEn)}</p></details>` : ''}</details>`;
  }
  function renderWrite(ex, area, api) {
    const task = ex._task;
    area.innerHTML = taskHead(task);
    const t = typedArea(area, api, 'Write in ' + langName() + '…', true);
    t.classList.add('ut-essay'); t.rows = 8;
    area.insertAdjacentHTML('beforeend', `<div class="small muted ut-count" id="utCount">0 words</div><button class="btn block" id="utCheck" disabled>Check my writing</button>`);
    const cb = $('#utCheck', area);
    t.addEventListener('input', () => { const n = words(t.value); $('#utCount', area).textContent = n + ' word' + (n === 1 ? '' : 's'); cb.disabled = n < Math.min(20, task.min / 2); });
    cb.onclick = () => {
      t.disabled = true; cb.remove(); const ab = $('#accBar'); if (ab) ab.remove();
      const c = autoCheck(task, t.value);
      area.insertAdjacentHTML('beforeend', checksHtml(task, c) + modelHtml(task) + gridHtml('writing'));
      wireGrid(area, 'writing', () => c.score, ex, api);
      $('.ut-checks', area).scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    return null;
  }
  /* Continuous recognition for the spoken task; restarts itself after pauses until stopped. */
  function talkRec(onText, onErr) {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    const finals = []; let stopped = false; let r = null; let resolveEnd;
    const ended = new Promise((res) => { resolveEnd = res; });
    const one = () => {
      r = new R(); r.lang = S.idx.locale; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
      r.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) finals.push(x[0].transcript.trim()); else interim += x[0].transcript; }
        onText((finals.join(' ') + ' ' + interim).trim());
      };
      r.onerror = (e) => { if (['not-allowed', 'service-not-allowed', 'network', 'audio-capture'].includes(e.error)) { stopped = true; onErr(e.error); } };
      r.onend = () => { if (!stopped) { try { one(); } catch (e) { stopped = true; resolveEnd(finals.join(' ')); } } else resolveEnd(finals.join(' ')); };
      Speech.current = r;
      r.start();
    };
    try { one(); } catch (e) { stopped = true; onErr('start-failed'); resolveEnd(''); }
    return { stop() { stopped = true; try { r && r.stop(); } catch (e) { resolveEnd(finals.join(' ')); } return ended; } };
  }
  function renderTalk(ex, area, api) {
    const task = ex._task;
    const online = navigator.onLine && Speech.canRecognize();
    area.innerHTML = taskHead(Object.assign({ spoken: true }, task)) + `<p class="small muted">${Look.icon('bulb')} Take a minute to plan in your head (not on paper), then speak without stopping.${online ? ' The app writes down what it hears through the browser’s speech service; no recording is kept.' : ''}</p>`;
    const selfPoints = () => {
      area.insertAdjacentHTML('beforeend', `<div class="card ut-checks"><b>Tick what you did</b><div class="checklist">${(task.points || []).map((p, i) => `<label><input type="checkbox" data-pt="${i}"><span>${esc(p.t)}</span></label>`).join('')}<label><input type="checkbox" data-pt="len"><span>I spoke for about ${task.secs || 60} seconds</span></label></div></div>`);
      const score = () => { const n = (task.points || []).length; const got = $$('[data-pt]', area).filter((c) => c.checked && c.dataset.pt !== 'len').length; const len = $('[data-pt="len"]', area).checked ? 1 : 0; return (len + 2 * (n ? got / n : 1)) / 3; };
      area.insertAdjacentHTML('beforeend', modelHtml(task) + gridHtml('speaking'));
      wireGrid(area, 'speaking', score, ex, api, () => 'Without speech recognition the checks were your own ticks.');
    };
    if (!online) {
      area.insertAdjacentHTML('beforeend', `<div class="card"><b>${navigator.onLine ? 'Speech recognition is not available in this browser.' : 'You are offline.'}</b><p class="small">Speak aloud for about ${task.secs || 60} seconds (you could record yourself with the phone's voice recorder), then mark yourself.</p><button class="btn block" id="utSelf">I've spoken: mark myself</button></div>`);
      $('#utSelf', area).onclick = () => { $('#utSelf', area).disabled = true; selfPoints(); };
      return null;
    }
    area.insertAdjacentHTML('beforeend', `<button class="mic" id="utMic" aria-label="Start speaking">${Look.icon('mic')}</button><div class="ut-timer" id="utTime">0:00</div><div class="heard ut-heard" id="utHeard">Tap the microphone and start speaking. Tap it again when you have finished.</div>`);
    const mic = $('#utMic', area);
    let rec0 = null, t0 = 0, timer = null, text = '', failed = false;
    const fmt = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    mic.onclick = async () => {
      if (!rec0) {
        if ('speechSynthesis' in window) speechSynthesis.cancel();
        mic.classList.add('rec'); t0 = Date.now(); $('#utHeard', area).textContent = 'Listening…';
        timer = setInterval(() => { const el = $('#utTime', area); if (el) el.textContent = fmt(Math.round((Date.now() - t0) / 1000)); }, 500);
        rec0 = talkRec((s) => { text = s; const h = $('#utHeard', area); if (h) h.textContent = s || 'Listening…'; }, (code) => {
          failed = true; clearInterval(timer); mic.classList.remove('rec'); mic.disabled = true;
          $('#utHeard', area).textContent = speechErrorText(code);
          area.insertAdjacentHTML('beforeend', '<p class="small muted" style="text-align:center">You can mark yourself instead:</p>'); selfPoints();
        });
        return;
      }
      mic.disabled = true; mic.classList.remove('rec'); clearInterval(timer);
      const secs = Math.round((Date.now() - t0) / 1000);
      const said = (await rec0.stop()) || text;
      if (failed) return;
      $('#utHeard', area).innerHTML = said ? `<b>The app heard:</b> “${esc(said)}”` : 'The app heard nothing.';
      const c = autoCheck(task, said);
      area.insertAdjacentHTML('beforeend', `<p class="small muted" style="text-align:center">You spoke for ${fmt(secs)}.</p>` + checksHtml(task, c, true) + modelHtml(task) + gridHtml('speaking'));
      wireGrid(area, 'speaking', () => c.score, ex, api);
    };
    return null;
  }

  /* ---------- screens ---------- */
  function chip(t) {
    const st = status(t); const r = rec(t);
    if (st === 'passed') return `<span class="pchip ok">${Look.icon('trophy')} Mastered</span>`;
    if (st === 'locked') return `<span class="pchip behind">${lessonsLeft(t)} lesson${lessonsLeft(t) > 1 ? 's' : ''} to go</span>`;
    if (st === 'ready') return '<span class="pchip kind">Test ready</span>';
    if (st === 'started') return `<span class="pchip behind">${PARTS.filter((p) => best(r, p.id) != null).length}/4 parts</span>`;
    return `<span class="pchip warn">${overall(r)}% · not passed</span>`;
  }
  function testPage(id) {
    const t = ix().byId[id]; if (!t) return;
    const r = rec(t); const st = status(t);
    const v = verdict(t);
    const goals = t.goals.map((g) => {
      const s = goalState(r, g.id);
      const c = !s ? '<span class="pchip kind">not tested yet</span>' : s.pct >= GOAL_OK ? `<span class="pchip ok">${Look.icon('check')} mastered</span>` : `<span class="pchip warn">needs work · ${s.pct}%</span>`;
      const sk = s ? `<div class="small muted">${s.parts.map(([p, pc]) => `${PARTS.find((x) => x.id === p).name} ${pc}%`).join(' · ')}</div>` : '';
      return `<li class="row"><div class="grow"><b>${esc(g.can)}</b>${sk}</div>${c}</li>`;
    }).join('');
    const parts = PARTS.map((p) => {
      const b = best(r, p.id); const today0 = doneToday(r, p.id);
      const n = (t[p.id].qs || []).length + (t[p.id].dict || []).length + (t[p.id].task ? 1 : 0);
      const sc = b == null ? '' : `<span class="pchip ${b >= PASS_PART ? 'ok' : 'warn'}">${b}%</span>`;
      const btn = st === 'locked' ? '' : today0 ? '<span class="small muted">again tomorrow</span>' : `<button class="btn small ${b != null && b >= PASS_PART ? 'ghost' : ''}" data-utp="${p.id}">${b == null ? 'Start' : 'Retake'}</button>`;
      return `<li class="row ut-part">${Look.icon(p.icon, 'big-ic')}<div class="grow"><b>${p.name}</b><div class="small muted">${n} question${n > 1 ? 's' : ''}${t[p.id].task ? ' incl. an OU-style task' : ''} · about ${p.mins} min</div></div>${sc}${btn}</li>`;
    }).join('');
    const o = overall(r);
    const warn = [];
    if (!Speech.canSpeak()) warn.push(`No ${esc(langName())} voice on this device: take the Listening part on a device that has one.`);
    if (!Speech.canRecognize()) warn.push('This browser cannot recognise speech: in the Speaking part you will mark yourself.');
    pageShell(`Unit ${t.unit} test`, `
      <div class="card ut-head"><div class="kicker">Unit ${t.unit} · ${esc(t.pack.unit.title)}</div><h2>${esc(t.title || t.pack.unit.titleEn)}</h2>
        ${st === 'passed' ? `<div class="ut-mastered">${Look.icon('trophy', 'big-ic sunfill')}<div><b>Unit mastered</b><div class="small muted">Passed on ${esc(r.passed)}${o != null ? ` · ${o}% overall` : ''}</div></div></div>` : ''}
        ${st === 'locked' ? `<p>${Look.icon('lock')} Finish the unit's lessons first: <b>${lessonsLeft(t)}</b> to go.</p>` : ''}
        ${st !== 'passed' && st !== 'locked' ? `<p class="small"><span class="pchip ${v.cls}">${o != null ? o + '%' : 'Result'}</span> ${esc(v.text)}</p>` : ''}
        <p class="small muted">Pass: ${PASS_ALL}% overall and at least ${PASS_PART}% in each part. Take the parts in any order, one at a time; each part can be taken again the next day and your best score counts.</p></div>
      <h2>Can-do goals</h2><div class="card"><ul class="list ut-goals">${goals}</ul></div>
      <h2>The four parts</h2><div class="card"><ul class="list">${parts}</ul></div>
      ${warn.length ? `<div class="card small">${warn.map((w) => `<p>${Look.icon('info')} ${w}</p>`).join('')}</div>` : ''}
      <p class="small muted">Questions you miss send their words and grammar back into review and into your mistakes notebook. The writing and speaking tasks follow the OU assignment style: the app checks what it can, and you mark the rest against a model answer.</p>`);
    $$('[data-utp]').forEach((b) => b.onclick = () => { closeSession(); startPart(t.id, b.dataset.utp); });
  }
  function listPage() {
    const items = ix().list.map((t) => `<li class="row"><div class="grow"><b>Unit ${t.unit} · ${esc(t.pack.unit.title)}</b><div class="small muted">${esc(t.title || t.pack.unit.titleEn)}</div></div>${chip(t)}<button class="btn small ${status(t) === 'locked' ? 'ghost' : ''}" data-utt="${esc(t.id)}">Open</button></li>`).join('');
    pageShell('Unit tests', `<div class="card"><ul class="list">${items}</ul></div>`);
    $$('[data-utt]').forEach((b) => b.onclick = () => testPage(b.dataset.utt));
  }
  /* Tests ready now: unit lessons done, not passed, a part still possible today. */
  function ready() { return has() ? ix().list.filter((t) => ['ready', 'started', 'failed'].includes(status(t)) && PARTS.some((p) => !doneToday(rec(t), p.id))) : []; }
  function buttonHtml() {
    const r = ready(); if (!r.length) return '';
    const t = r[0];
    return `<button class="btn ghost block sp-btn" id="utBtn" data-utt="${esc(t.id)}" style="text-transform:none">${Look.icon('trophy')} Unit ${t.unit} test <span class="tag">${status(t) === 'ready' ? 'ready' : 'continue'}</span></button>`;
  }
  function unitBtn(p) {
    if (!has()) return '';
    const t = ix().byPack[p.packId]; if (!t) return '';
    return `<button class="btn small ghost ut-unit ${status(t) === 'passed' ? 'ut-done' : ''}" data-utt="${esc(t.id)}">${Look.icon('trophy')} ${status(t) === 'passed' ? 'Mastered' : 'Unit test'}</button>`;
  }
  function badge(p) { const t = has() && ix().byPack[p.packId]; return t && status(t) === 'passed' ? `<span class="pchip ok ut-badge">${Look.icon('trophy')} Mastered</span>` : ''; }
  function cardHtml() {
    if (!S.idx.packs.length) return '';
    let body;
    if (!file()) body = `<p>Import the ${esc(langName())} tests file to start (Settings → Lesson packs → Import).</p>`;
    else if (!has()) body = '<p>No unit tests for the units on this device yet.</p>';
    else {
      const l = ix().list; const m = l.filter((t) => status(t) === 'passed').length; const r = ready();
      body = `<p><b>${m}</b> of ${l.length} unit${l.length > 1 ? 's' : ''} mastered.${r.length ? ` Ready now: <b>Unit ${r.map((t) => t.unit).join(', ')}</b>.` : ''}</p>`;
    }
    return `<div class="card"><h3>${Look.icon('trophy')} Unit tests</h3>${body}
      <p class="small muted">About 20 minutes per unit, in four parts (reading, listening, writing, speaking) that you can take on different days. Pass with ${PASS_ALL}% overall and ${PASS_PART}% in each part.</p>
      <button class="btn block" id="utList" ${has() ? '' : 'disabled'}>Open the unit tests</button></div>`;
  }
  function wire(v) {
    $$('[data-utt]', v).forEach((b) => b.onclick = () => testPage(b.dataset.utt));
    const l = $('#utList', v); if (l) l.onclick = listPage;
  }

  return { load, importPack, merge, packsHtml, wireSettings, has, ix, status, rec, testPage, listPage, startPart, graded, known, mistakeEx, view, buttonHtml, unitBtn, badge, cardHtml, wire, stop, autoCheck, ready,
    render: { text: renderText, rq: renderRQ, passage: renderPassage, lq: renderLQ, dict: renderDict, say: renderSay, write: renderWrite, talk: renderTalk } };
})();

RENDER.ut_text = (ex, area) => Tests.render.text(ex, area);
RENDER.ut_rq = (ex, area, api) => Tests.render.rq(ex, area, api);
RENDER.ut_passage = (ex, area) => Tests.render.passage(ex, area);
RENDER.ut_lq = (ex, area, api) => Tests.render.lq(ex, area, api);
RENDER.ut_dict = (ex, area, api) => Tests.render.dict(ex, area, api);
RENDER.ut_say = (ex, area, api) => Tests.render.say(ex, area, api);
RENDER.ut_write = (ex, area, api) => Tests.render.write(ex, area, api);
RENDER.ut_talk = (ex, area, api) => Tests.render.talk(ex, area, api);
['ut_text', 'ut_passage', 'ut_say', 'ut_write', 'ut_talk'].forEach((k) => { RENDER[k].noCheck = true; });
MODE_NAMES.utest = 'Unit test';
window.Tests = Tests;
DB.open().then(Tests.load).then(() => { if (S.idx && !SES) render(); }).catch(() => {});
