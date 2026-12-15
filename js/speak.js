/* Hablo speaking practice (since 1.5.0). Design: docs/SPEAKING.md.

   A daily session of 10 sentences taken from the units already studied
   (pack sentences, and phrases through their example sentence).
   Each sentence climbs three steps:
     1  listen to Hablo, then repeat (text shown)
     2  read it aloud without hearing it first
     3  see only the English and say it in the target language
   Progress per sentence is a card in S.P.cards under 'speak:<id>' (same boxes and
   spacing as review cards; synced and backed up like any card; never counted as
   a review word because it is not in S.idx.items). Step = box 0 → 1, box 1 → 2,
   box 2+ → 3 (longer than STEP3_MAX words stay at step 2).
   Misses go to the mistakes notebook as 'say:<id>'.
   Recognition is the browser's (Google in Chrome, Microsoft in Edge; needs internet).
   "Record and compare" records the learner's own voice on the device only: kept in
   memory until the next sentence, never stored or synced. */
'use strict';

const Speak = (() => {
  const SIZE = 10;
  const STEP3_MAX = 12;
  const KEY = 'speak:';

  /* ---------- material ---------- */
  function unitOrder(packId) { const p = S.idx.packs.find((x) => x.packId === packId); return p ? p.unit.order : 0; }
  /* All speakable sentences of the current language, by id. Built lazily per index. */
  function all() {
    if (S.idx._speak) return S.idx._speak;
    const out = {};
    for (const p of S.idx.packs) {
      (p.items.sentences || []).forEach((s) => {
        if (!s.es || out[s.id]) return;
        out[s.id] = { id: s.id, text: s.es, en: s.en || '', packId: p.packId, unit: p.unit.order, speaker: s.speaker || '' };
      });
      (p.items.phrases || []).forEach((ph) => {
        if (out[ph.id]) return;
        const ex = ph.example && ph.example.es ? ph.example : (ph.examples && ph.examples[0]) || null;
        const text = ex ? ex.es : clean(ph.es);
        const en = ex ? (ex.en || ph.en) : ph.en;
        if (!text || words(text).length < 2) return;
        out[ph.id] = { id: ph.id, text, en: en || '', packId: p.packId, unit: p.unit.order, phrase: ph.es };
      });
    }
    S.idx._speak = out;
    return out;
  }
  function clean(t) { // 'me vuelve loco / loca' -> 'me vuelve loco'; '(a)' notes removed
    return String(t).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s*\/\s*\S+/g, '').replace(/…/g, '').replace(/\s+/g, ' ').trim();
  }
  function studiedPacks() {
    return new Set(Object.keys(S.P.lessonsDone).map((l) => S.idx.lessons[l] && S.idx.lessons[l].packId).filter(Boolean));
  }
  function pool() { const st = studiedPacks(); return Object.values(all()).filter((s) => st.has(s.packId)); }
  const card = (id) => S.P.cards[KEY + id];
  function stepOf(s) {
    const c = card(s.id);
    const st = !c ? 1 : c.box <= 0 ? 1 : c.box === 1 ? 2 : 3;
    return st === 3 && words(s.text).length > STEP3_MAX ? 2 : st;
  }
  function dueList() {
    const t = today();
    return pool().filter((s) => { const c = card(s.id); return c && c.due <= t; })
      .sort((a, b) => card(a.id).due.localeCompare(card(b.id).due) || card(a.id).box - card(b.id).box);
  }
  function newList() { return pool().filter((s) => !card(s.id)); }
  function counts() { return { due: dueList().length, fresh: newList().length, total: pool().length }; }
  function available() { return pool().length > 0; }

  /* ---------- progress ---------- */
  function update(id, ok) {
    const t = today();
    const k = KEY + id;
    const c = S.P.cards[k] || { box: 0, due: t, reps: 0, lapses: 0, first: t };
    c.reps++;
    if (ok) { if (c.upDay !== t) { c.box = Math.min(c.box + 1, SR_INTERVALS.length - 1); c.upDay = t; } c.due = addDays(t, SR_INTERVALS[c.box]); }
    else { c.lapses++; c.box = Math.max(0, Math.min(c.box, 2) - 1); c.due = t; }
    c.last = new Date().toISOString();
    S.P.cards[k] = c;
  }

  /* ---------- session ---------- */
  /* Due sentences first; at least a third from earlier units when there are any;
     the rest new sentences, current unit first in book order. Mistakes from
     speaking come first (up to 3). */
  function build() {
    const cur = latestUnit();
    const t = today();
    const mis = mistakesWaiting().filter((m) => m.kind === 'say' && all()[m.id]).sort(mistakeOrder).slice(0, 3);
    const chosen = new Set(mis.map((m) => m.id));
    const out = mis.map((m) => all()[m.id]);
    const room = () => SIZE - out.length;
    const take = (arr, n) => { for (const s of arr) { if (n <= 0 || room() <= 0) break; if (!chosen.has(s.id)) { chosen.add(s.id); out.push(s); n--; } } };
    const due = dueList();
    const early = (s) => s.unit < cur;
    const wantEarly = Math.ceil(SIZE / 3);
    take(due.filter(early), wantEarly);
    take(due, room());
    const nw = newList();
    const haveEarly = out.filter(early).length;
    if (haveEarly < wantEarly) take(shuffle(nw.filter(early)), wantEarly - haveEarly);
    take(nw.filter((s) => s.unit === cur), room());
    take(nw.filter((s) => s.unit > cur), room());
    take(shuffle(nw), room());
    // nothing new or due left: practise the ones not said for longest
    if (out.length < SIZE) {
      const old = pool().filter((s) => card(s.id) && card(s.id).due > t).sort((a, b) => (card(a.id).last || '').localeCompare(card(b.id).last || ''));
      take(old, room());
    }
    return shuffle(out);
  }
  function exercise(s) {
    return { id: 'say:' + s.id, type: 'speak_practice', skill: 'speaking', packId: s.packId, itemIds: [], _say: s.id, _mkey: 'say:' + s.id,
      prompt: s.text, translation: s.en, step: stepOf(s), speaker: s.speaker || '' };
  }
  function start() {
    if (!S.idx.packs.length) return toast('Import a lesson pack first.');
    if (!available()) return toast('Finish a lesson first: speaking practice uses the sentences of the units you have studied.');
    const queue = build().map(exercise);
    if (!queue.length) return toast('Nothing to practise yet.');
    SES = { mode: 'speak', queue, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now() };
    $('#session').classList.remove('hidden'); nextExercise();
  }

  /* ---------- matching ---------- */
  const NUM = {
    es: { cero: 0, un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, mil: 1000 },
    fr: { zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, mille: 1000 }
  };
  /* Words for comparing: no case, accents, punctuation; ’ = '; hyphens split; numbers as digits. */
  function words(t) {
    return stripAcc(norm(String(t).replace(/[’‘`´]/g, "'").replace(/-/g, ' '))).replace(/'/g, "' ").split(' ').filter(Boolean);
  }
  function canon(t) {
    const tab = NUM[S.P.lang] || {};
    return words(t).map((w) => (w in tab ? String(tab[w]) : w));
  }
  /* Longest common subsequence of words: which target words were heard. */
  function align(heard, target) {
    const a = canon(heard), b = canon(target);
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    const hit = new Array(b.length).fill(false);
    let i = a.length, j = b.length;
    while (i > 0 && j > 0) {
      if (a[i - 1] === b[j - 1]) { hit[j - 1] = true; i--; j--; } else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--;
    }
    const n = hit.filter(Boolean).length;
    return { hit, n, total: b.length, extra: Math.max(0, a.length - n) };
  }
  /* Right when nearly every word is there in order: all words up to 4 words,
     otherwise one slip allowed per 5 words (80%), and not padded with many extra words. */
  function passes(m) {
    if (!m.total) return false;
    const need = m.total <= 4 ? m.total : Math.min(Math.ceil(0.8 * m.total), m.total - 1);
    return m.n >= need && m.extra <= Math.max(2, Math.ceil(m.total / 3));
  }
  function best(alts, target) {
    let b = null;
    for (const h of alts) { const m = align(h, target); m.heard = h; if (!b || m.n - m.extra * 0.01 > b.n - b.extra * 0.01) b = m; }
    return b;
  }
  /* Target text split for colouring, keeping punctuation; one span per compared word. */
  function colourHtml(target, hit, hideMissed) {
    const toks = String(target).split(/(\s+)/);
    let k = 0;
    return toks.map((tok) => {
      if (/^\s+$/.test(tok) || !tok) return tok;
      const n = words(tok).length;
      if (!n) return esc(tok);
      const hs = hit.slice(k, k + n); k += n;
      const ok = hs.every(Boolean);
      if (!ok && hideMissed) return `<span class="w miss">${'_'.repeat(Math.min(8, Math.max(3, tok.length)))}</span>`;
      return `<span class="w ${ok ? 'hit' : 'miss'}">${esc(tok)}</span>`;
    }).join('');
  }

  /* ---------- record and compare (own voice stays on the device) ---------- */
  const Rec = { url: null, rec: null, stream: null, timer: null, audio: null };
  const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  function releaseMic() {
    clearTimeout(Rec.timer);
    if (Rec.stream) Rec.stream.getTracks().forEach((t) => t.stop());
    Rec.stream = null; Rec.rec = null;
  }
  function forget() {
    releaseMic();
    if (Rec.audio) { try { Rec.audio.pause(); } catch (e) { /* ignore */ } Rec.audio = null; }
    if (Rec.url) URL.revokeObjectURL(Rec.url);
    Rec.url = null;
  }
  function playMine() {
    return new Promise((res) => {
      if (!Rec.url) return res(false);
      const a = new Audio(Rec.url); Rec.audio = a;
      a.onended = () => res(true); a.onerror = () => res(false);
      a.play().catch(() => res(false));
    });
  }
  async function compare(text) { if (await playMine()) await new Promise((r) => setTimeout(r, 350)); return Speech.say(text); }
  async function record(btn, text, onDone) {
    if (Rec.rec) { try { Rec.rec.stop(); } catch (e) { releaseMic(); } return; }
    Speech.stop(); if ('speechSynthesis' in window) speechSynthesis.cancel();
    forget();
    try { Rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) {
      toast(e && e.name === 'NotAllowedError' ? 'Hablo may not use the microphone. Allow it in the browser’s site settings.' : 'Could not start recording on this device.', 3500);
      releaseMic(); return;
    }
    const chunks = [];
    const r = new MediaRecorder(Rec.stream); Rec.rec = r;
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      releaseMic();
      btn.classList.remove('rec'); btn.innerHTML = `${Look.icon('mic')} Record and compare`;
      if (!chunks.length) return;
      Rec.url = URL.createObjectURL(new Blob(chunks, { type: chunks[0].type || 'audio/webm' }));
      onDone();
      compare(text);
    };
    r.start();
    btn.classList.add('rec'); btn.innerHTML = `${Look.icon('mic')} Stop recording`;
    Rec.timer = setTimeout(() => { try { r.state !== 'inactive' && r.stop(); } catch (e) { /* ignore */ } }, 10000);
  }

  /* ---------- the exercise ---------- */
  const STEP_LABEL = ['', 'Listen, then repeat', 'Read it aloud', 'Say it in '];
  function render(ex, area, api) {
    forget();
    const step = ex.step || 1;
    const target = ex.prompt;
    const online = navigator.onLine && Speech.canRecognize();
    const L = langName();
    const dots = [1, 2, 3].map((n) => `<i class="${n <= step ? 'on' : ''}"></i>`).join('');
    const stepHtml = `<div class="sp-step"><span class="sp-dots">${dots}</span>Step ${step} of 3 · ${esc(STEP_LABEL[step] + (step === 3 ? L : ''))}</div>`;
    const textHtml = step === 3
      ? `<div class="ex-prompt sp-en"><span class="t">${esc(ex.translation)}</span></div>
         <div class="sp-target hidden" id="spTarget"></div>
         <button class="linkbtn" id="spHint">Show a hint</button>`
      : `${listenButtons(target)}<div class="ex-prompt"><span class="t sp-target" id="spTarget">${esc(target)}</span></div>
         ${ex.translation ? `<details class="ex-trans"><summary class="linkbtn">Show English</summary>${esc(ex.translation)}</details>` : ''}`;
    area.innerHTML = `${stepHtml}${ex.speaker ? `<div class="small muted">${esc(ex.speaker)}:</div>` : ''}${textHtml}
      ${online ? `<button class="mic" id="mic" aria-label="Speak">${Look.icon('mic')}</button><div class="heard" id="heard">${step === 1 ? 'Listen, then tap the microphone and say it' : 'Tap the microphone and speak'}</div>`
      : `<div class="card"><b>${navigator.onLine ? 'Speech recognition is not available in this browser.' : 'You are offline.'}</b><p class="small">Say it aloud, then tap “Show answer” and check yourself honestly.</p><button class="btn block" id="selfBtn">Show answer</button></div>`}
      ${canRecord() ? `<button class="btn ghost small block sp-rec${step === 3 ? ' hidden' : ''}" id="spRec">${Look.icon('mic')} Record and compare</button>
      <div class="row sp-play hidden" id="spPlay"><button class="btn ghost small grow" id="spMine">${Look.icon('speaker')} My voice</button><button class="btn ghost small grow" id="spHablo">${Look.icon('speaker')} Hablo</button></div>` : ''}`;
    if (step === 1) setTimeout(() => { if (SES && SES.queue[SES.pos] === ex && !SES.locked) Speech.say(target); }, 350);
    const tgt = $('#spTarget');
    const reveal = () => { if (step === 3 && tgt) { tgt.classList.remove('hidden'); tgt.innerHTML = `${speakBtn(target)}<span class="t">${esc(target)}</span>`; } };
    const hb = $('#spHint');
    if (hb) hb.onclick = () => {
      const w = String(target).split(/\s+/);
      tgt.classList.remove('hidden'); tgt.innerHTML = `<span class="t">${esc(w.slice(0, Math.min(2, Math.max(1, w.length - 1))).join(' '))} …</span>`;
      hb.remove(); ex._hint = true;
    };
    const rb = $('#spRec');
    if (rb) {
      rb.onclick = () => record(rb, target, () => { $('#spPlay').classList.remove('hidden'); });
      $('#spMine').onclick = () => playMine();
      $('#spHablo').onclick = () => Speech.say(target);
    }
    let attempts = 0;
    // At step 3 "Record and compare" would give the answer away, so it appears after the answer.
    const finish = (v) => { reveal(); const r = $('#spRec'); if (r) r.classList.remove('hidden'); api.done(v); };
    const selfCheck = () => {
      reveal();
      area.insertAdjacentHTML('beforeend', `<div class="card"><b>Answer:</b><div class="model row">${speakBtn(target)}<span>${esc(target)}</span></div>
        <div class="row" style="margin-top:12px"><button class="btn ghost grow" id="selfNo">Not yet</button><button class="btn okc grow" id="selfYes">I said it right</button></div></div>`);
      const rr = $('#spRec'); if (rr) rr.classList.remove('hidden');
      $('#selfNo').onclick = () => api.done({ ok: false, self: true, correct: target });
      $('#selfYes').onclick = () => api.done({ ok: true, self: true, correct: target });
      const sb = $('#selfBtn'); if (sb) sb.disabled = true;
    };
    const sbtn = $('#selfBtn'); if (sbtn) sbtn.onclick = selfCheck;
    const mic = $('#mic');
    if (!mic) return null;
    let busy = false;
    mic.onclick = async () => {
      if (busy) { Speech.stop(); return; }
      if (Rec.rec) { try { Rec.rec.stop(); } catch (e) { /* ignore */ } }
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      busy = true; mic.classList.add('rec'); $('#heard').textContent = 'Listening…';
      try {
        const r = await Speech.listen(S.idx.locale, (t) => { $('#heard').textContent = t || 'Listening…'; });
        busy = false; mic.classList.remove('rec'); attempts++;
        const m = best(r.alts, target);
        const ok = passes(m);
        const pct = Math.round((m.n / m.total) * 100);
        const coloured = colourHtml(target, m.hit, step === 3 && !ok && attempts < 3);
        if (step !== 3 && tgt) tgt.innerHTML = coloured;
        if (ok || attempts >= 3) {
          $('#heard').textContent = '“' + m.heard + '”';
          return finish({ ok, correct: colourHtml(target, m.hit, false), html: true, heard: m.heard,
            note: ok ? (m.n < m.total ? `${m.total - m.n} word${m.total - m.n > 1 ? 's' : ''} missed (red), close enough.` : 'Every word understood.') : `${pct}% of the words understood. Red words were missed.` });
        }
        $('#heard').innerHTML = `“${esc(m.heard)}”${step === 3 ? `<div class="sp-target sp-try">${coloured}</div>` : ''}<br><span class="accent-warn">${pct}% understood. Red words were missed. Try again (${3 - attempts} tr${3 - attempts === 1 ? 'y' : 'ies'} left).</span>`;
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

  /* Called from showFeedback for every first answer. */
  function graded(ex, ok) { if (ex._say) update(ex._say, ok); }

  /* Notebook line for a 'say:' mistake. */
  function view(m) {
    const s = all()[m.id];
    return { label: 'Speaking', q: s.en || 'Say it aloud', a: s.text, say: s.text, unit: s.unit };
  }
  function mistakeEx(m) { const s = all()[m.id]; return s ? exercise(s) : null; }
  function known(id) { return !!all()[id]; }

  /* Learn-tab button and Review-tab card. */
  function buttonHtml() {
    if (!S.idx.packs.length || !available()) return '';
    const c = counts();
    const tag = c.due ? `${c.due} due` : (c.fresh ? `${c.fresh} new` : 'practise');
    return `<button class="btn ghost block sp-btn" id="spkBtn" style="text-transform:none">${Look.icon('mic')} Speaking practice <span class="tag">${tag}</span></button>`;
  }
  function cardHtml() {
    if (!S.idx.packs.length) return '';
    const c = counts();
    const said = pool().filter((s) => card(s.id)).length;
    const top = pool().filter((s) => card(s.id) && stepOf(s) === 3).length;
    return `<div class="card"><h3>${Look.icon('mic')} Speaking practice</h3>
      <p>${c.total ? `${said} of ${c.total} sentences practised${top ? `, <b>${top}</b> at step 3 (from English)` : ''}.${c.due ? ` <b>${c.due}</b> due today.` : ''}` : 'Finish a lesson first: the sentences come from the units you have studied.'}</p>
      <p class="small muted">About 5 minutes, ${SIZE} sentences. Each one climbs three steps: repeat after Hablo, read it aloud, then say it from the English. Needs internet; your voice is turned into text by ${/Edg\//.test(navigator.userAgent) ? 'Microsoft (Edge)' : 'Google (Chrome)'} and Hablo keeps no recordings.</p>
      <button class="btn block" id="spkBtn2" ${c.total ? '' : 'disabled'}>${Look.icon('mic')} Start speaking practice</button></div>`;
  }
  function wire(v) {
    const a = $('#spkBtn', v); if (a) a.onclick = start;
    const b = $('#spkBtn2', v); if (b) b.onclick = start;
  }

  return { start, render, graded, view, mistakeEx, known, buttonHtml, cardHtml, wire, forget, counts, align, passes, build, stepOf, all, pool };
})();

RENDER.speak_practice = (ex, area, api) => Speak.render(ex, area, api);
window.Speak = Speak;
