/* Hablo listening and dictation practice (since 1.6.0). Design: docs/LISTENING.md.

   Material comes from a separate "listening pack" per language (format 'lh-listening'):
   the book's audio and video transcripts, cleaned of hesitations, split into lines with an
   English translation, plus comprehension questions. Hablo's own voice reads them
   (the OU recordings are not used). Listening packs are kept on the device in IndexedDB
   (kv 'listening'); like lesson packs they are imported on each device and never synced.

   One session = one passage, about 8-10 minutes:
     1 listen (text hidden): normal or slow, whole passage or line by line
     2 3-4 comprehension questions (multiple choice)
     3 dictation of 3-5 lines (forgiving check, accent buttons, word-by-word colours)
     4 read along: the whole transcript with English, tap a line to hear it
   A passage unlocks once a lesson of its unit is finished. Progress per passage is a card
   in S.P.cards under 'listen:<passageId>' (same boxes as review cards; it syncs like any
   card). Dictation misses go to the mistakes notebook as 'hear:<passageId>#<line>'. */
'use strict';

const Listen = (() => {
  const KEY = 'listen:';
  const store = () => (S.listen = S.listen || {});

  /* ---------- packs ---------- */
  function validate(p) {
    const errs = [];
    if (p.formatVersion !== 1) errs.push('Unsupported listening format version ' + p.formatVersion + '. Update the app.');
    if (!p.packId) errs.push('Missing packId.');
    if (!p.language || !p.language.target) errs.push('Missing language.');
    if (!Array.isArray(p.passages) || !p.passages.length) errs.push('No passages.');
    (p.passages || []).forEach((x) => { if (!x.id || !x.lessonPack || !Array.isArray(x.lines) || !x.lines.length) errs.push('Bad passage ' + (x.id || '?')); });
    if (errs.length) throw new Error(errs.slice(0, 5).join(' '));
  }
  async function load() { try { S.listen = (await DB.get('listening')) || {}; } catch (e) { S.listen = {}; } }
  const persist = () => DB.set('listening', store());
  async function importPack(p) {
    validate(p);
    const old = store()[p.packId];
    if (old && (old.packVersion || 1) > (p.packVersion || 1)) {
      const ok = await modal('Older version', `<p>This device already has version ${old.packVersion} of this listening pack. Replace it with older version ${p.packVersion || 1}?</p>`, [{ label: 'Keep current', cls: 'ghost' }, { label: 'Replace', value: true }]);
      if (!ok) return;
    }
    store()[p.packId] = p; await persist(); reindex();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    S.tab = 'learn'; render();
    toast(`${old ? 'Updated' : 'Added'}: listening practice, ${p.passages.length} passages`, 3500);
  }
  async function remove(id) { delete store()[id]; await persist(); reindex(); }
  /* Backup restore: keep the newer version of each listening pack. */
  async function merge(packs) {
    let n = 0;
    for (const p of Object.values(packs || {})) { const o = store()[p.packId]; if (!o || (o.packVersion || 1) < (p.packVersion || 1)) { store()[p.packId] = p; n++; } }
    if (n) { await persist(); reindex(); }
  }
  function packsHtml() {
    const ps = Object.values(store()).sort((a, b) => a.language.target.localeCompare(b.language.target));
    if (!ps.length) return '';
    return `<ul class="list">${ps.map((p) => `<li class="row"><span class="lang-code">${esc(p.language.target.toUpperCase())}</span><div class="grow"><b>${Look.icon('headphones')} Listening practice</b><div class="small muted">${esc((p.books || []).map((b) => b.short || b.bookTitle).join(', '))} · version ${p.packVersion || 1} · ${p.passages.length} passages</div></div><button class="btn small ghost" data-ldel="${esc(p.packId)}">Remove</button></li>`).join('')}</ul>`;
  }
  function wireSettings(v) {
    $$('[data-ldel]', v).forEach((b) => b.onclick = async () => {
      const ok = await modal('Remove listening practice?', '<p>The passages disappear from this device. Your progress is kept, so importing the file again brings everything back.</p>', [{ label: 'Cancel', cls: 'ghost' }, { label: 'Remove', cls: 'danger', value: true }]);
      if (ok) { await remove(b.dataset.ldel); render(); }
    });
  }

  /* ---------- material ---------- */
  let IDX = null;
  function reindex() { IDX = null; }
  /* Passages of the current language whose lesson pack is on this device, in course order. */
  function all() {
    if (IDX && IDX.idx === S.idx) return IDX;
    const order = {}; S.idx.packs.forEach((p) => { order[p.packId] = p.unit.order; });
    const list = [];
    for (const p of Object.values(store())) {
      if (p.language.target !== S.idx.lang) continue;
      p.passages.forEach((x, i) => { if (order[x.lessonPack]) list.push(Object.assign({ unit: order[x.lessonPack], seq: (x.order || i), locale: p.language.ttsLocale }, x)); });
    }
    list.sort((a, b) => a.unit - b.unit || a.seq - b.seq);
    const byId = {}; list.forEach((x) => { byId[x.id] = x; });
    IDX = { idx: S.idx, list, byId };
    return IDX;
  }
  function studied() { return new Set(Object.keys(S.P.lessonsDone).map((l) => S.idx.lessons[l] && S.idx.lessons[l].packId).filter(Boolean)); }
  function pool() { const st = studied(); return all().list.filter((x) => st.has(x.lessonPack)); }
  const card = (id) => S.P.cards[KEY + id];
  function dueList() {
    const t = today();
    return pool().filter((x) => { const c = card(x.id); return c && c.due <= t; }).sort((a, b) => card(a.id).due.localeCompare(card(b.id).due));
  }
  function counts() { const p = pool(); return { total: p.length, due: dueList().length, fresh: p.filter((x) => !card(x.id)).length, heard: p.filter((x) => card(x.id)).length }; }
  function available() { return pool().length > 0; }
  /* Next passage: a due one, else a new one from the unit being worked on (then earlier units, book order),
     else the one not heard for longest. */
  function choose() {
    const d = dueList(); if (d.length) return d[0];
    const cur = latestUnit();
    const nw = pool().filter((x) => !card(x.id));
    const n = nw.find((x) => x.unit === cur) || nw[0];
    if (n) return n;
    return pool().slice().sort((a, b) => (card(a.id).last || '').localeCompare(card(b.id).last || ''))[0] || null;
  }

  /* ---------- words and checking ---------- */
  const NUMS = {
    es: { cero: 0, un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100, mil: 1000 },
    fr: { zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, mille: 1000 }
  };
  /* Words as typed: lower case, accents kept (to flag them), punctuation and hyphens out, ’ = '. */
  function toks(t) {
    return norm(String(t).replace(/[’‘`´]/g, "'").replace(/-/g, ' ')).replace(/'/g, "' ").split(' ').filter(Boolean);
  }
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 1) return 2;
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i].concat(new Array(b.length).fill(0)));
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length];
  }
  /* 2 = exact, 1 = right but for accents or a one-letter slip in a long word, 0 = different. */
  function same(typed, target) {
    if (typed === target) return 2;
    const nt = NUMS[S.P.lang] || {};
    const a = stripAcc(typed), b = stripAcc(target);
    if (a === b) return 1;
    if ((nt[a] !== undefined && String(nt[a]) === b) || (nt[b] !== undefined && String(nt[b]) === a)) return 2;
    if (b.length >= 6 && lev(a, b) <= 1) return 1;
    return 0;
  }
  /* Align typed words with the target words (longest common subsequence). */
  function compare(typed, target) {
    const a = toks(typed), b = toks(target);
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      dp[i][j] = same(a[i - 1], b[j - 1]) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    const mark = new Array(b.length).fill(0);
    let i = a.length, j = b.length;
    while (i > 0 && j > 0) {
      const s = same(a[i - 1], b[j - 1]);
      if (s && dp[i][j] === dp[i - 1][j - 1] + 1) { mark[j - 1] = s; i--; j--; } else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--;
    }
    const n = mark.filter(Boolean).length;
    return { mark, n, total: b.length, extra: a.length - n, soft: mark.filter((m) => m === 1).length };
  }
  /* Right when every word is there and nothing extra. */
  const passes = (m) => m.total > 0 && m.n === m.total && m.extra === 0;
  function colourHtml(target, mark) {
    let k = 0;
    return String(target).split(/(\s+)/).map((tok) => {
      if (!tok || /^\s+$/.test(tok)) return tok;
      const n = toks(tok).length;
      if (!n) return esc(tok);
      const ms = mark.slice(k, k + n); k += n;
      const cls = ms.every((m) => m === 2) ? 'hit' : ms.every(Boolean) ? 'soft' : 'miss';
      return `<span class="w ${cls}">${esc(tok)}</span>`;
    }).join('');
  }

  /* ---------- playing (several voices when the device has them) ---------- */
  const Play = { token: 0 };
  function voiceFor(speaker, speakers) {
    const vs = Speech.langVoices();
    const base = Speech.voice();
    if (!vs.length || !base) return base;
    const i = Math.max(0, speakers.indexOf(speaker));
    if (i === 0 || vs.length < 2) return base;
    const others = vs.filter((v) => v !== base && v.lang.slice(0, 2) === base.lang.slice(0, 2));
    return others.length ? others[(i - 1) % others.length] : base;
  }
  function speakersOf(x) { const s = []; x.lines.forEach((l) => { if (l.sp && !s.includes(l.sp)) s.push(l.sp); }); return s; }
  function stop() { Play.token++; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  /* Play lines [from, to) one after another; onLine(i) as each starts. Resolves true when finished. */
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
        u.rate = (slow ? 0.65 : 1) * (S.P.settings.rate || 1);
        u.onend = () => setTimeout(() => next(i + 1), slow ? 450 : 250);
        u.onerror = () => next(i + 1);
        speechSynthesis.speak(u);
      };
      next(from);
    });
  }

  /* ---------- session ---------- */
  function dictLines(x) {
    const c = card(x.id); const said = new Set((c && c.said) || []);
    const ok = x.lines.map((l, i) => ({ i, n: toks(l.es).length, l })).filter((o) => o.n >= 4 && o.n <= 16 && !o.l.noDict);
    const words = x.lines.reduce((a, l) => a + toks(l.es).length, 0);
    const want = Math.min(ok.length, words > 160 ? 5 : words > 80 ? 4 : 3);
    const fresh = shuffle(ok.filter((o) => !said.has(o.i))), old = shuffle(ok.filter((o) => said.has(o.i)));
    return fresh.concat(old).slice(0, want).map((o) => o.i).sort((a, b) => a - b);
  }
  function dictEx(x, i) {
    return { id: 'ld:' + x.id + '#' + i, type: 'listen_dictation', skill: 'listening', instruction: 'Type what you hear.', itemIds: [], _pid: x.id, _line: i, _mkey: 'hear:' + x.id + '#' + i };
  }
  function start(pid) {
    if (!Object.keys(store()).length) return toast('Import the listening file first (Settings → Lesson packs).', 3500);
    if (!S.idx.packs.length) return toast('Import a lesson pack first.');
    const x = pid ? all().byId[pid] : choose();
    if (!x) return toast(all().list.length ? 'Finish a lesson first: listening uses the units you have studied.' : 'No listening passages for these units yet.', 3500);
    const q = [{ id: 'lp:' + x.id, type: 'listen_passage', skill: 'listening', instruction: 'Listen to the passage.', itemIds: [], _pid: x.id, _plain: true }];
    shuffle(x.questions || []).forEach((qq, k) => {
      const order = shuffle(qq.options.map((_, i) => i));
      q.push({ id: 'lq:' + x.id + '#' + k, type: 'listen_question', skill: 'listening', instruction: 'Answer about what you heard.', itemIds: [], _pid: x.id, _noNote: true,
        prompt: qq.q, options: order.map((i) => qq.options[i]), answer: order.indexOf(qq.answer), explain: qq.explain });
    });
    dictLines(x).forEach((i) => q.push(dictEx(x, i)));
    q.push({ id: 'lr:' + x.id, type: 'listen_read', skill: 'listening', instruction: 'Read along.', itemIds: [], _pid: x.id, _plain: true });
    SES = { mode: 'listen', pid: x.id, queue: q, keepLast: true, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now() };
    $('#session').classList.remove('hidden'); nextExercise();
  }
  /* Move past a screen that is not marked (the listening and read-along screens). */
  function advance(ex) {
    if (!SES) return;
    stop();
    const key = ex.id;
    if (!(key in SES.firstTry)) { SES.firstTry[key] = null; SES.answered++; }
    SES.pos++; nextExercise();
  }
  /* Called from showFeedback for every first answer. */
  function graded(ex, ok) {
    if (!ex._pid || !SES || SES.mode !== 'listen') return;
    SES.lscore = SES.lscore || { n: 0, ok: 0 };
    SES.lscore.n++; if (ok) SES.lscore.ok++;
    if (ex.type === 'listen_dictation') {
      const c = card(ex._pid);
      if (c) { c.said = Array.from(new Set((c.said || []).concat([ex._line]))); }
      else (SES.said = SES.said || []).push(ex._line);
    }
  }
  /* Passage card: up a box when 70%+ was right on the first try, otherwise back. */
  function update(pid) {
    if (!SES || SES.lupdated) return;
    SES.lupdated = true;
    const sc = SES.lscore || { n: 0, ok: 0 };
    const ok = !sc.n || sc.ok / sc.n >= 0.7;
    const t = today(); const k = KEY + pid;
    const c = S.P.cards[k] || { box: 0, due: t, reps: 0, lapses: 0, first: t };
    c.reps++;
    if (ok) { if (c.upDay !== t) { c.box = Math.min(c.box + 1, SR_INTERVALS.length - 1); c.upDay = t; } c.due = addDays(t, SR_INTERVALS[c.box]); }
    else { c.lapses++; c.box = Math.max(0, Math.min(c.box, 2) - 1); c.due = addDays(t, 1); }
    c.said = Array.from(new Set((c.said || []).concat(SES.said || [])));
    if (c.said.length >= dictCount(pid)) c.said = [];
    c.last = new Date().toISOString();
    S.P.cards[k] = c; save();
  }
  function dictCount(pid) { const x = all().byId[pid]; return x ? x.lines.filter((l) => { const n = toks(l.es).length; return n >= 4 && n <= 16 && !l.noDict; }).length : 0; }

  /* ---------- screens ---------- */
  function head(x) {
    return `<div class="ls-head"><div class="kicker">Unit ${x.unit} · ${esc(x.ref || '')}</div><h3>${esc(x.title)}</h3>${x.titleEn ? `<div class="small muted">${esc(x.titleEn)}</div>` : ''}</div>`;
  }
  function playerHtml(x, opts = {}) {
    return `<div class="ls-player">
      <div class="listen-row"><button class="speak big" id="lsAll" aria-label="Play">${Look.icon('speaker')}</button><button class="speak slow" id="lsSlow" aria-label="Play slowly">${Look.icon('speaker')}<small>slow</small></button></div>
      ${opts.lines ? `<div class="ls-lines"><button class="btn ghost small" id="lsPrev" aria-label="Previous line">‹</button><button class="btn ghost small grow" id="lsOne">${Look.icon('speaker')} Line <b id="lsN">1</b> of ${x.lines.length}</button><button class="btn ghost small" id="lsSlowOne" title="This line slowly">slow</button><button class="btn ghost small" id="lsNext" aria-label="Next line">›</button></div>` : ''}
      <div class="small muted ls-status" id="lsStatus">${opts.status || ''}</div></div>`;
  }
  function wirePlayer(x, area, onLine) {
    let cur = 0;
    const st = $('#lsStatus', area);
    const say = (i) => { if (st) st.textContent = i < 0 ? '' : (x.lines[i].sp ? x.lines[i].sp + ' · ' : '') + `line ${i + 1} of ${x.lines.length}`; if (onLine) onLine(i); };
    $('#lsAll', area).onclick = () => play(x, 0, x.lines.length, false, say);
    $('#lsSlow', area).onclick = () => play(x, 0, x.lines.length, true, say);
    const n = $('#lsN', area);
    if (n) {
      const set = (i) => { cur = clamp(i, 0, x.lines.length - 1); n.textContent = cur + 1; };
      $('#lsOne', area).onclick = () => play(x, cur, cur + 1, false, say);
      $('#lsSlowOne', area).onclick = () => play(x, cur, cur + 1, true, say);
      $('#lsPrev', area).onclick = () => { set(cur - 1); play(x, cur, cur + 1, false, say); };
      $('#lsNext', area).onclick = () => { set(cur + 1); play(x, cur, cur + 1, false, say); };
    }
  }
  function renderPassage(ex, area) {
    const x = all().byId[ex._pid];
    const sps = speakersOf(x);
    const words = x.lines.reduce((a, l) => a + toks(l.es).length, 0);
    area.innerHTML = `${head(x)}${playerHtml(x, { lines: true, status: `${x.lines.length} lines · about ${Math.max(1, Math.round(words / 130))} min` })}
      ${sps.length ? `<p class="small muted">Speakers: ${sps.map(esc).join(', ')}${sps.length > 1 && Speech.langVoices().length > 1 ? ' (each in a different voice)' : ''}.</p>` : ''}
      <div class="card ls-tip small">${Look.icon('bulb')} Listen once at normal speed without stopping. Then use <b>slow</b> or go line by line for the parts you missed. The text comes at the end.</div>
      <button class="btn block" id="lsGo">I've listened: questions</button>`;
    wirePlayer(x, area);
    $('#lsGo', area).onclick = () => advance(ex);
    setTimeout(() => { if (SES && SES.queue[SES.pos] === ex) play(x, 0, x.lines.length, false, (i) => { const s = $('#lsStatus'); if (s) s.textContent = i < 0 ? 'Finished. Play it again, or go on to the questions.' : (x.lines[i].sp ? x.lines[i].sp + ' · ' : '') + `line ${i + 1} of ${x.lines.length}`; }); }, 400);
    return null;
  }
  function renderQuestion(ex, area, api) {
    const x = all().byId[ex._pid];
    area.innerHTML = `<div class="listen-row small-row"><button class="speak" id="lsAll" aria-label="Play the passage again">${Look.icon('speaker')}</button><button class="speak slow" id="lsSlow" aria-label="Play slowly">${Look.icon('speaker')}<small>slow</small></button><span class="small muted ls-status" id="lsStatus">Play the passage again</span></div>
      <div class="ex-prompt"><span class="t">${esc(ex.prompt)}</span></div>${optionsHtml(ex.options)}`;
    wirePlayer(x, area);
    const get = wireOptions(area, api);
    return () => { stop(); return choiceResult(ex, get(), area); };
  }
  function renderDictation(ex, area, api) {
    const x = all().byId[ex._pid];
    const l = x && x.lines[ex._line];
    if (!l) { setTimeout(() => api.done({ skipped: true }), 0); return null; }
    const one = () => play(x, ex._line, ex._line + 1, false);
    const slow = () => play(x, ex._line, ex._line + 1, true);
    area.innerHTML = `<div class="small muted ls-src">${esc(x.title)}${l.sp ? ' · ' + esc(l.sp) : ''}</div>
      <div class="listen-row"><button class="speak big" id="ldPlay" aria-label="Play">${Look.icon('speaker')}</button><button class="speak slow" id="ldSlow" aria-label="Play slowly">${Look.icon('speaker')}<small>slow</small></button></div>
      <div class="small muted" style="text-align:center;margin-top:-8px">${toks(l.es).length} words</div>`;
    $('#ldPlay', area).onclick = one; $('#ldSlow', area).onclick = slow;
    const t = typedArea(area, api, 'Type what you hear', true);
    t.rows = 2;
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const cb = $('#checkBtn'); if (cb && !cb.disabled) cb.click(); } });
    setTimeout(() => { if (SES && SES.queue[SES.pos] === ex && !SES.locked) one(); }, 400);
    return () => {
      stop(); t.disabled = true;
      const m = compare(t.value, l.es);
      const ok = passes(m);
      const mean = l.en ? `Meaning: “${l.en}”` : '';
      if (ok) return { ok: true, accentWarn: m.soft > 0, correct: l.es, note: mean };
      const wrong = m.total - m.n;
      return { ok: false, html: true, correct: colourHtml(l.es, m.mark),
        note: `${m.n} of ${m.total} words right${m.extra > 0 ? `, ${m.extra} extra` : ''}.${wrong ? ' Red words were missed or misspelt.' : ''}${m.soft ? ' Orange words need an accent or a spelling fix.' : ''} ${mean}`.trim() };
    };
  }
  function renderRead(ex, area) {
    const x = all().byId[ex._pid];
    update(x.id);
    // the speaker's name is shown when the speaker changes
    const rows = x.lines.map((l, i) => `<li class="ls-line" data-i="${i}"><button class="speak" data-li="${i}" aria-label="Play line">${Look.icon('speaker')}</button><div class="grow">${l.sp && (i === 0 || x.lines[i - 1].sp !== l.sp) ? `<div class="ls-sp">${esc(l.sp)}</div>` : ''}<span class="es">${esc(l.es)}</span>${l.en ? `<div class="small muted">${esc(l.en)}</div>` : ''}</div></li>`).join('');
    area.innerHTML = `${head(x)}${playerHtml(x)}<ul class="list ls-read">${rows}</ul>
      ${x.note ? `<p class="small muted">${esc(x.note)}</p>` : ''}
      <p class="small muted">${Look.icon('book')} ${esc(x.source || '')}${x.ref ? ', ' + esc(x.ref.replace(/^[^,]*, /, '')) : ''}. Read by Hablo's voice from the book's transcript (hesitations left out).</p>
      <button class="btn block" id="lsFin">Finish</button>`;
    const hi = (i) => { $$('.ls-line', area).forEach((r) => r.classList.toggle('on', +r.dataset.i === i)); const r = $(`.ls-line[data-i="${i}"]`, area); if (r && r.scrollIntoView) r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
    wirePlayer(x, area, hi);
    $$('[data-li]', area).forEach((b) => b.onclick = (e) => { e.stopPropagation(); const i = +b.dataset.li; play(x, i, i + 1, false, hi); });
    $('#lsFin', area).onclick = () => advance(ex);
    const sk = $('#skipBtn'); if (sk) sk.remove();
    return null;
  }

  /* ---------- mistakes notebook ---------- */
  function split(id) { const k = id.lastIndexOf('#'); return [id.slice(0, k), +id.slice(k + 1)]; }
  function known(id) { const [p, i] = split(id); const x = all().byId[p]; return !!(x && x.lines[i]); }
  function view(m) {
    const [p, i] = split(m.id); const x = all().byId[p]; const l = x.lines[i];
    return { label: 'Listening', q: 'Type what you hear · ' + x.title, a: l.es, say: l.es, unit: x.unit };
  }
  function mistakeEx(m) { const [p, i] = split(m.id); const x = all().byId[p]; return x && x.lines[i] ? dictEx(x, i) : null; }

  /* ---------- Learn-tab button, Review-tab card, passage list ---------- */
  function buttonHtml() {
    if (!S.idx.packs.length || !available()) return '';
    const c = counts();
    const tag = c.due ? `${c.due} due` : (c.fresh ? `${c.fresh} new` : 'practise');
    return `<button class="btn ghost block sp-btn" id="lsnBtn" style="text-transform:none">${Look.icon('headphones')} Listening practice <span class="tag">${tag}</span></button>`;
  }
  function cardHtml() {
    if (!S.idx.packs.length) return '';
    const have = all().list.length;
    const c = counts();
    let body;
    if (!Object.values(store()).some((p) => p.language.target === S.idx.lang)) body = `<p>Import the ${esc(langName())} listening file to start (Settings → Lesson packs → Import).</p>`;
    else if (!have) body = '<p>No listening passages for the units on this device yet.</p>';
    else body = `<p>${c.total ? `${c.heard} of ${c.total} passages heard.${c.due ? ` <b>${c.due}</b> due today.` : ''}` : 'Finish a lesson first: passages unlock with the units you study.'}</p>`;
    return `<div class="card"><h3>${Look.icon('headphones')} Listening practice</h3>${body}
      <p class="small muted">About 8 to 10 minutes: hear a passage from the book (normal or slow), answer questions, type 3 to 5 sentences you hear, then read it with the English.</p>
      <button class="btn block" id="lsnBtn2" ${c.total ? '' : 'disabled'}>${Look.icon('headphones')} Start listening practice</button>
      ${have ? '<button class="btn ghost block" id="lsnList" style="margin-top:8px">Choose a passage</button>' : ''}</div>`;
  }
  function listPage() {
    const st = studied(); const t = today();
    const byUnit = {};
    all().list.forEach((x) => { (byUnit[x.unit] = byUnit[x.unit] || []).push(x); });
    const html = Object.keys(byUnit).sort((a, b) => a - b).map((u) => {
      const xs = byUnit[u]; const open = st.has(xs[0].lessonPack);
      const p = S.idx.packs.find((q) => q.packId === xs[0].lessonPack);
      return `<div class="card"><h3>Unit ${u} · ${esc(p ? p.unit.title : '')}</h3>${open ? '' : '<p class="small muted">Finish a lesson of this unit to unlock these.</p>'}
        <ul class="list">${xs.map((x) => { const c = card(x.id); const tag = !c ? 'new' : c.due <= t ? 'due' : 'heard';
          return `<li class="row"><div class="grow"><b>${esc(x.title)}</b><div class="small muted">${esc(x.ref || '')}${x.titleEn ? ' · ' + esc(x.titleEn) : ''}</div></div>${open ? `<span class="pchip ${tag === 'due' ? 'warn' : tag === 'heard' ? 'ok' : 'kind'}">${tag}</span><button class="btn small" data-lsp="${esc(x.id)}">Start</button>` : `<span class="small muted">${Look.icon('lock') || 'locked'}</span>`}</li>`; }).join('')}</ul></div>`;
    }).join('');
    pageShell('Listening passages', html || '<div class="card"><p class="muted">Nothing here yet.</p></div>');
    $$('[data-lsp]').forEach((b) => b.onclick = () => { closeSession(); start(b.dataset.lsp); });
  }
  function wire(v) {
    const a = $('#lsnBtn', v); if (a) a.onclick = () => start();
    const b = $('#lsnBtn2', v); if (b) b.onclick = () => start();
    const c = $('#lsnList', v); if (c) c.onclick = listPage;
  }

  return { load, importPack, merge, packsHtml, wireSettings, start, advance, graded, known, view, mistakeEx, buttonHtml, cardHtml, wire, stop, counts, compare, passes, all, pool, choose, reindex,
    render: { passage: renderPassage, question: renderQuestion, dictation: renderDictation, read: renderRead } };
})();

RENDER.listen_passage = (ex, area) => Listen.render.passage(ex, area);
RENDER.listen_question = (ex, area, api) => Listen.render.question(ex, area, api);
RENDER.listen_dictation = (ex, area, api) => Listen.render.dictation(ex, area, api);
RENDER.listen_read = (ex, area) => Listen.render.read(ex, area);
window.Listen = Listen;
/* The listening packs are read once the database is open; the screens are redrawn when they arrive. */
DB.open().then(Listen.load).then(() => { if (!SES && S.idx) render(); }).catch(() => {});
