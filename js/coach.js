/* Hablo grammar coach and verb trainer (since 1.8.0). Design: docs/GRAMMAR.md.

   Material comes from a separate "grammar file" per language (format 'lh-grammar'), kept on
   the device in IndexedDB (kv 'grammar'); like lesson packs it is imported on each device and
   never synced. It holds:
     points  extra material for the grammar points of the lesson packs (same ids): traps,
             examples and a bank of drill questions
     tracks  focus tracks for the forms that hold A2 learners back (preterite vs imperfect,
             the subjunctive, passé composé vs imparfait): an explanation card and a bank
     verbs   the verbs of the lesson packs (plus everyday verbs) with their forms by tense
     tenses  the tenses the verb trainer knows, and the unit where each one comes in

   Progress (all in S.P.cards, so it syncs like any card):
     gc:<pointId or trackId>   one card per grammar point / track (box, due, pos = rotation)
     vt:<verbId>|<tense>       one card per verb and tense. Right and quick: up a box. Right but
                               slow (or only the accent wrong): back tomorrow. Wrong: back today,
                               and on the 3rd miss into the mistakes notebook ('verb:<key>').
   A drill question answered wrongly goes into the notebook as 'gram:<questionId>'.
   Every session counts as the day's review (catch-up plan) and earns XP like other practice. */
'use strict';

const Coach = (() => {
  const POINT_SIZE = 10;
  const TRACK_SIZE = 12;
  const VERB_SIZE = 12;
  const MISSES_TO_NOTE = 3;
  const store = () => (S.grammar = S.grammar || {});

  /* ---------- files ---------- */
  function validate(p) {
    const errs = [];
    if (p.formatVersion !== 1) errs.push('Unsupported grammar file version ' + p.formatVersion + '. Update the app.');
    if (!p.packId) errs.push('Missing packId.');
    if (!p.language || !p.language.target) errs.push('Missing language.');
    if (!Array.isArray(p.points) || !Array.isArray(p.tracks) || !Array.isArray(p.verbs) || !Array.isArray(p.tenses)) errs.push('Missing points, tracks, verbs or tenses.');
    (p.points || []).concat(p.tracks || []).forEach((x) => { if (!x.id || !Array.isArray(x.qs)) errs.push('Bad grammar point ' + (x.id || '?')); });
    if (errs.length) throw new Error(errs.slice(0, 5).join(' '));
  }
  async function load() { try { S.grammar = (await DB.get('grammar')) || {}; } catch (e) { S.grammar = {}; } }
  const persist = () => DB.set('grammar', store());
  async function importPack(p) {
    validate(p);
    const old = store()[p.packId];
    if (old && (old.packVersion || 1) > (p.packVersion || 1)) {
      const ok = await modal('Older version', `<p>This device already has version ${old.packVersion} of this grammar file. Replace it with older version ${p.packVersion || 1}?</p>`, [{ label: 'Keep current', cls: 'ghost' }, { label: 'Replace', value: true }]);
      if (!ok) return;
    }
    store()[p.packId] = p; await persist(); IX = null;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    S.tab = 'learn'; render();
    toast(`${old ? 'Updated' : 'Added'}: grammar coach, ${p.points.length} grammar points, ${p.verbs.length} verbs`, 3500);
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
    return `<ul class="list">${ps.map((p) => `<li class="row"><span class="lang-code">${esc(p.language.target.toUpperCase())}</span><div class="grow"><b>${Look.icon('bulb')} Grammar coach</b><div class="small muted">${esc(p.covers || '')}${p.covers ? ' · ' : ''}version ${p.packVersion || 1} · ${p.points.length} points · ${p.verbs.length} verbs</div></div><button class="btn small ghost" data-gcdel="${esc(p.packId)}">Remove</button></li>`).join('')}</ul>`;
  }
  function wireSettings(v) {
    $$('[data-gcdel]', v).forEach((b) => b.onclick = async () => {
      const ok = await modal('Remove the grammar coach?', '<p>The grammar drills and verb trainer disappear from this device. Your progress is kept, so importing the file again brings everything back.</p>', [{ label: 'Cancel', cls: 'ghost' }, { label: 'Remove', cls: 'danger', value: true }]);
      if (ok) { await remove(b.dataset.gcdel); render(); }
    });
  }

  /* ---------- material for the current language ---------- */
  let IX = null;
  function file() { return S.idx ? Object.values(store()).find((p) => p.language.target === S.idx.lang) || null : null; }
  function ix() {
    const f = file();
    if (IX && IX.idx === S.idx && IX.f === f) return IX;
    const unitOf = {}; S.idx.packs.forEach((p) => { unitOf[p.packId] = p.unit.order; });
    const out = { idx: S.idx, f, points: [], tracks: [], byId: {}, q: {}, verbs: [], verb: {}, tenses: [], tense: {}, unitOf };
    if (f) {
      f.points.forEach((pt) => {
        const it = S.idx.items[pt.id];
        if (!it) return; // its lesson pack is not on this device
        const x = Object.assign({ kind: 'point', item: it, unit: unitOf[it.packId] || 0, packId: it.packId }, pt);
        out.points.push(x); out.byId[x.id] = x;
      });
      out.points.sort((a, b) => a.unit - b.unit);
      f.tracks.forEach((t) => { const x = Object.assign({ kind: 'track' }, t); out.tracks.push(x); out.byId[x.id] = x; });
      out.points.concat(out.tracks).forEach((x) => x.qs.forEach((q) => { out.q[q.id] = { q, owner: x }; }));
      f.tenses.forEach((t) => { const x = Object.assign({ unit: t.pack ? (unitOf[t.pack] || 99) : 0 }, t); out.tenses.push(x); out.tense[x.id] = x; });
      f.verbs.forEach((v) => {
        if (v.pack && !unitOf[v.pack]) return;
        const f = {}; // a person's forms: a string (one form) or a list of accepted forms
        Object.keys(v.f || {}).forEach((t) => { f[t] = v.f[t].map((x) => Array.isArray(x) ? x : [x]); });
        const x = Object.assign({ unit: v.pack ? unitOf[v.pack] : 0 }, v, { f });
        out.verbs.push(x); out.verb[x.id] = x;
      });
    }
    IX = out;
    return out;
  }
  const has = () => !!file();
  function started() { return new Set(Object.keys(S.P.lessonsDone).map((l) => S.idx.lessons[l] && S.idx.lessons[l].packId).filter(Boolean)); }
  const card = (id) => S.P.cards['gc:' + id];
  const unitTitle = (u) => { const p = S.idx.packs.find((q) => q.unit.order === u); return p ? p.unit.title : ''; };

  /* ---------- drill questions ---------- */
  /* Grammar items of the lesson packs that a question practises (only in units already started,
     so normal review does not pull in exercises from units not reached yet). */
  function linkIds(owner) {
    const st = started();
    const ids = owner.kind === 'point' ? [owner.id] : (owner.link || []);
    return ids.filter((id) => S.idx.items[id] && st.has(S.idx.items[id].packId));
  }
  function qEx(q, owner) {
    const base = { id: 'gc:' + q.id, itemIds: linkIds(owner), packId: owner.packId, explain: q.why, _mkey: 'gram:' + q.id, _gq: q.id, _gown: owner.id };
    const shuf = (opts, a) => { const order = shuffle(opts.map((_, i) => i)); return { options: order.map((i) => opts[i]), answer: order.indexOf(a) }; };
    if (q.k === 'pick') return Object.assign(base, { type: 'fill_blank', skill: 'reading', instruction: q.ins || 'Choose the right form.', text: q.text, translation: q.en }, shuf(q.options, q.a));
    if (q.k === 'type') return Object.assign(base, { type: 'fill_blank', skill: 'writing', instruction: q.ins || 'Type the missing word(s).', text: q.text, translation: q.en, accept: q.accept, hint: q.hint });
    if (q.k === 'why') return Object.assign(base, { type: 'read_choose', skill: 'reading', instruction: q.ins || 'Read and choose.', passage: q.text, prompt: q.q }, shuf(q.options, q.a));
    return Object.assign(base, { type: 'choose', skill: 'reading', instruction: q.ins || 'Choose the right answer.', prompt: q.q, speakPrompt: q.say ? true : undefined }, shuf(q.options, q.a));
  }
  /* The whole right sentence, for the notebook. */
  function qAnswer(q) {
    if (q.k === 'pick' || q.k === 'type') return q.text.replace('___', q.k === 'pick' ? q.options[q.a] : q.accept[0]);
    return q.options[q.a];
  }

  /* ---------- verbs ---------- */
  const PRON = {
    es: [/^(yo|t[uú]|[eé]l|ella|usted|ud\.?|nosotros|nosotras|vosotros|vosotras|ellos|ellas|ustedes|uds\.?)\s+/i],
    fr: [/^(que\s+|qu['’])/i, /^(je\s+|j['’]|tu\s+|il\s+|elle\s+|on\s+|nous\s+|vous\s+|ils\s+|elles\s+)/i]
  };
  function stripPron(s) { let t = s.trim(); (PRON[S.idx.lang] || []).forEach((re) => { if (re.test(t) && t.replace(re, '').trim()) t = t.replace(re, ''); }); return t; }
  const vkey = (v, t) => v + '|' + t;
  /* Subject + form: 'yo tuve', 'j'ai mangé', 'il est allé'. */
  function withPron(pron, form) {
    const p = pron.split(' / ')[0];
    if (S.idx.lang === 'fr' && p === 'je' && /^[aeiouyéèêâîôûœh]/i.test(form) && !/^h(a[iï]|u|o[cnt])/i.test(form)) return "j'" + form;
    return p + ' ' + form;
  }
  const vcard = (k) => S.P.cards['vt:' + k];
  function chosenTenses() {
    const all = ix().tenses;
    const pref = ((S.P.settings.verbTenses || {})[S.idx.lang]);
    if (Array.isArray(pref) && pref.length) return all.filter((t) => pref.includes(t.id));
    return all.filter(tenseOpen);
  }
  function tenseOpen(t) { return !t.pack || started().has(t.pack); }
  /* Verbs to practise: verbs of the units started, plus the everyday verbs. */
  function verbPool() {
    const st = started();
    const vs = ix().verbs.filter((v) => !v.pack || st.has(v.pack));
    return vs;
  }
  function verbsDue() {
    const t = today(); const pre = 'vt:' + S.idx.lang + ':';
    return Object.keys(S.P.cards).filter((k) => k.startsWith(pre) && S.P.cards[k].due <= t).map((k) => k.slice(3)).filter((k) => { const [v, tn] = k.split('|'); return ix().verb[v] && ix().tense[tn]; });
  }
  function slowCount() { const pre = 'vt:' + S.idx.lang + ':'; return Object.keys(S.P.cards).filter((k) => k.startsWith(pre) && S.P.cards[k].slow).length; }
  function personFor(v, tn) {
    const n = v.f[tn].length;
    // vosotros (Spanish) half as often; French: il/elle and ils/elles share a turn
    const w = S.idx.lang === 'es' ? [1, 1, 1, 1, 0.5, 1] : [1, 1, 0.5, 0.5, 1, 1, 0.5, 0.5];
    let r = Math.random() * w.slice(0, n).reduce((a, b) => a + b, 0);
    for (let i = 0; i < n; i++) { r -= w[i]; if (r <= 0) return i; }
    return 0;
  }
  function verbEx(v, tn, person) {
    const f = file(); const t = ix().tense[tn];
    const p = person == null ? personFor(v, tn) : person;
    const k = vkey(v.id, tn);
    const inBook = !!S.P.mistakes['verb:' + k];
    const ex = { id: 'vt:' + k + '|' + p, type: 'verb_form', skill: 'writing', instruction: 'Write the verb form.', itemIds: [], _vt: { v: v.id, t: tn, p }, explain: t.tip };
    if (inBook) ex._mkey = 'verb:' + k; else ex._noNote = true;
    ex._pron = f.persons[p];
    return ex;
  }
  function startVerbs(only) {
    if (!has()) return toast('Import the grammar file first (Settings → Lesson packs → Import).', 3500);
    const tenses = chosenTenses().map((t) => t.id);
    if (!tenses.length) return toast('Choose at least one tense.');
    const pool = verbPool().filter((v) => tenses.some((t) => v.f[t]));
    if (!pool.length) return toast('No verbs yet: finish a lesson first.', 3500);
    const t = today(); const picked = []; const seen = new Set();
    const add = (v, tn) => { const k = vkey(v.id, tn); if (seen.has(k) || !v.f[tn] || !tenses.includes(tn)) return; seen.add(k); picked.push([v, tn]); };
    if (only) { const [v, tn] = only.split('|'); const vv = ix().verb[v]; if (vv) for (let i = 0; i < 4; i++) picked.push([vv, tn]); }
    // 1 due ones (missed and slow first)
    verbsDue().map((k) => [k, vcard(k)]).sort((a, b) => a[1].box - b[1].box || a[1].due.localeCompare(b[1].due))
      .forEach(([k]) => { if (picked.length < 8) { const [v, tn] = k.split('|'); add(ix().verb[v], tn); } });
    // 2 new pairs: verbs of the unit being studied first, then everyday irregular verbs, then the rest
    const cur = latestUnit();
    const fresh = [];
    pool.forEach((v) => tenses.forEach((tn) => { if (v.f[tn] && !vcard(vkey(v.id, tn))) fresh.push([v, tn]); }));
    const score = ([v]) => (v.unit === cur ? 0 : v.core && v.irr ? 1 : v.core ? 2 : v.unit < cur ? 3 : 4) + Math.random();
    fresh.sort((a, b) => score(a) - score(b)).slice(0, Math.max(0, VERB_SIZE - 3 - picked.length)).forEach(([v, tn]) => add(v, tn));
    // 3 fill with the ones practised longest ago
    if (picked.length < VERB_SIZE) {
      const old = [];
      pool.forEach((v) => tenses.forEach((tn) => { const c = vcard(vkey(v.id, tn)); if (c) old.push([v, tn, c.last || '']); }));
      old.sort((a, b) => a[2].localeCompare(b[2]));
      old.forEach(([v, tn]) => { if (picked.length < VERB_SIZE) add(v, tn); });
    }
    if (picked.length < VERB_SIZE) shuffle(fresh).forEach(([v, tn]) => { if (picked.length < VERB_SIZE) add(v, tn); });
    const queue = shuffle(picked.slice(0, VERB_SIZE)).map(([v, tn]) => verbEx(v, tn));
    SES = { mode: 'verbs', queue, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now(), vlog: [], vnoted: 0, extraHtml: verbsEndHtml };
    $('#session').classList.remove('hidden'); nextExercise();
  }
  function renderVerb(ex, area, api) {
    const v = ix().verb[ex._vt.v]; const t = ix().tense[ex._vt.t];
    area.innerHTML = `<div class="vt-card"><div class="vt-tense"><span class="pchip kind">${esc(t.name)}</span>${t.native ? ` <span class="small muted">${esc(t.native)}</span>` : ''}</div>
      <div class="vt-inf">${speakBtn(v.inf)}<b>${esc(v.inf)}</b></div><div class="small muted">${esc(v.en || '')}</div>
      <div class="vt-pron">${esc(ex._pron)} <span class="vt-dots">…</span></div></div>`;
    const tin = typedArea(area, api, 'Type the verb form', false);
    tin.setAttribute('autocapitalize', 'off');
    ex._t0 = Date.now();
    return () => {
      tin.disabled = true;
      const accept = v.f[ex._vt.t][ex._vt.p];
      let r = checkText(tin.value, accept);
      if (!r.ok || r.accentWarn) { const r2 = checkText(stripPron(tin.value), accept); if (r2.ok && (!r.ok || !r2.accentWarn)) r = r2; }
      ex._ms = Date.now() - ex._t0; ex._acc = !!(r.ok && r.accentWarn);
      const full = (a) => withPron(ex._pron, a);
      return Object.assign(r, { correct: full(accept[0]), models: accept.length > 1 ? accept.map(full) : undefined, say: full(accept[0]) });
    };
  }
  /* Bookkeeping after the first answer to a verb form. */
  function gradedVerb(ex, ok) {
    const k = vkey(ex._vt.v, ex._vt.t); const t = today(); const now = new Date().toISOString();
    const v = ix().verb[ex._vt.v];
    const form = v.f[ex._vt.t][ex._vt.p][0];
    const slow = ok && ((ex._ms || 0) > 9000 + 450 * form.length || ex._acc);
    const c = vcard(k) || { box: 0, due: t, reps: 0, lapses: 0, first: t };
    c.reps++; c.last = now; c.ms = ex._ms || 0;
    if (ok && !slow) { if (c.upDay !== t) { c.box = Math.min(c.box + 1, SR_INTERVALS.length - 1); c.upDay = t; } c.due = addDays(t, SR_INTERVALS[Math.max(1, c.box)]); delete c.slow; }
    else if (ok) { c.box = Math.min(c.box, 2); c.due = addDays(t, 1); c.slow = 1; }
    else {
      c.lapses++; c.box = Math.max(0, Math.min(c.box, 2) - 1); c.due = t; c.slow = 1;
      c.miss = (c.miss || 0) + 1;
      if (c.miss >= MISSES_TO_NOTE && !S.P.mistakes['verb:' + k]) { addMistake({ id: 'x', _mkey: 'verb:' + k }); c.miss = 0; if (SES) SES.vnoted = (SES.vnoted || 0) + 1; }
    }
    S.P.cards['vt:' + k] = c;
    if (SES && SES.vlog) SES.vlog.push({ k, ok, slow, form: withPron(ex._pron, form), ms: ex._ms });
  }
  function verbsEndHtml() {
    const log = SES.vlog || [];
    const back = log.filter((x) => !x.ok || x.slow);
    const fast = log.filter((x) => x.ok && !x.slow).length;
    const name = (k) => { const [v, tn] = k.split('|'); return `${esc(ix().verb[v].inf)} · ${esc(ix().tense[tn].name)}`; };
    return `<div class="card vt-end"><div class="row">${Look.icon('pen', 'big-ic')}<div class="grow"><b>${fast} of ${log.length} quick and right</b><div class="small muted">Quick right answers come back in a few days.</div></div></div>
      ${back.length ? `<p class="small"><b>Coming back sooner</b> (missed or slow):</p><ul class="list small">${back.map((x) => `<li class="row"><span class="pchip ${x.ok ? 'behind' : 'warn'}">${x.ok ? 'slow' : 'missed'}</span><div class="grow"><b>${esc(x.form)}</b> <span class="muted">${name(x.k)}</span></div>${x.ms ? `<span class="small muted">${Math.round(x.ms / 1000)} s</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${SES.vnoted ? `<p class="small">${SES.vnoted} verb form${SES.vnoted > 1 ? 's' : ''} missed three times ${SES.vnoted > 1 ? 'are' : 'is'} now in your mistakes notebook.</p>` : ''}</div>`;
  }

  /* ---------- grammar point and track sessions ---------- */
  function pickQs(x, size) {
    const st = card(x.id) || {};
    const inBook = x.qs.filter((q) => S.P.mistakes['gram:' + q.id] && S.P.mistakes['gram:' + q.id].okDay !== today());
    const rest = x.qs.filter((q) => !inBook.includes(q));
    const pos = (st.pos || 0) % Math.max(1, rest.length);
    const rot = rest.slice(pos).concat(rest.slice(0, pos));
    const take = inBook.slice(0, Math.ceil(size / 3)).concat(rot).slice(0, size);
    return { qs: take, nextPos: (pos + take.length - Math.min(inBook.length, Math.ceil(size / 3))) % Math.max(1, rest.length) };
  }
  function startDrill(id) {
    const x = ix().byId[id]; if (!x) return;
    const { qs, nextPos } = pickQs(x, x.kind === 'track' ? TRACK_SIZE : POINT_SIZE);
    if (!qs.length) return toast('No questions for this point yet.');
    const queue = shuffle(qs).map((q) => qEx(q, x));
    SES = { mode: 'coach', queue, pos: 0, firstTry: {}, retried: {}, correct: 0, answered: 0, started: Date.now(), gown: x.id,
      onFinish: (acc) => {
        const t = today(); const now = new Date().toISOString();
        const c = card(x.id) || { box: 0, due: t, reps: 0, lapses: 0, first: t };
        c.reps++; c.last = now; c.pos = nextPos; c.acc = Math.round(acc * 100);
        if (acc >= 0.8) { if (c.upDay !== t) { c.box = Math.min(c.box + 1, SR_INTERVALS.length - 1); c.upDay = t; } c.due = addDays(t, SR_INTERVALS[Math.max(1, c.box)]); }
        else { c.lapses++; c.box = Math.max(0, Math.min(c.box, 2) - 1); c.due = addDays(t, 1); }
        S.P.cards['gc:' + x.id] = c;
      },
      extraHtml: () => { const c = card(x.id); return c ? `<div class="card row">${Look.icon('bulb', 'big-ic')}<div class="grow"><b>${esc(x.title || x.item.title)}</b><div class="small muted">${c.acc >= 80 ? 'Well done. Next practice in ' + daysBetween(today(), c.due) + ' days.' : 'Comes back tomorrow; the questions you missed are in your mistakes notebook.'}</div></div></div>` : ''; } };
    $('#session').classList.remove('hidden'); nextExercise();
  }

  /* ---------- notebook (called from app.js) ---------- */
  function known(m) {
    if (!has()) return false;
    if (m.kind === 'gram') return !!ix().q[m.id];
    const [v, tn] = m.id.split('|'); const vv = ix().verb[v];
    return !!(vv && vv.f[tn] && ix().tense[tn]);
  }
  function mistakeEx(m) {
    if (m.kind === 'gram') { const e = ix().q[m.id]; return e ? Object.assign(qEx(e.q, e.owner), { _mkey: 'gram:' + m.id }) : null; }
    const [v, tn] = m.id.split('|'); const vv = ix().verb[v];
    return vv ? Object.assign(verbEx(vv, tn), { _mkey: 'verb:' + m.id, _noNote: undefined }) : null;
  }
  function view(m) {
    if (m.kind === 'gram') {
      const { q, owner } = ix().q[m.id];
      const a = qAnswer(q);
      return { label: 'Grammar', q: q.k === 'why' || q.k === 'choose' ? q.q : (q.en || owner.title || owner.item.title), a: q.k === 'why' ? q.text + ' → ' + a : a, say: q.k === 'why' ? q.text : (q.k === 'choose' ? (q.say ? a : '') : a), unit: owner.unit || '·' };
    }
    const [v, tn] = m.id.split('|'); const vv = ix().verb[v]; const t = ix().tense[tn]; const f = file();
    const forms = vv.f[tn].map((x, i) => withPron(f.persons[i], x[0]));
    return { label: 'Verb', q: `${vv.inf} · ${t.name}`, a: forms.join(', '), say: forms[0], unit: vv.unit || '·' };
  }

  /* ---------- screens ---------- */
  function cardTip(c, title) {
    return `<div class="card tip"><span class="tag">grammar</span><h3>${esc(title)}</h3>${c.explanation ? `<p>${esc(c.explanation)}</p>` : ''}
      ${c.rules ? `<ul>${c.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
      ${c.table ? `<div style="overflow-x:auto"><table class="gt"><tr>${c.table.columns.map((x) => `<th>${esc(x)}</th>`).join('')}</tr>${c.table.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</table></div>` : ''}
      ${(c.examples || []).map((e) => `<div class="row" style="margin:6px 0">${speakBtn(e.es)}<div><div><b>${esc(e.es)}</b></div><div class="small muted">${esc(e.en)}</div></div></div>`).join('')}</div>`;
  }
  function trapsHtml(x) {
    const ex = x.examples || [];
    return `${(x.traps || []).length ? `<div class="card gc-traps"><h3>${Look.icon('target')} Watch out</h3><ul>${x.traps.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
      ${ex.length ? `<div class="card"><h3>${Look.icon('speech')} More examples</h3>${ex.map((e) => `<div class="row" style="margin:6px 0">${speakBtn(e.es)}<div><div><b>${esc(e.es)}</b></div><div class="small muted">${esc(e.en)}</div></div></div>`).join('')}</div>` : ''}`;
  }
  function stateChip(x) {
    const c = card(x.id); const t = today();
    if (x.kind === 'point' && !started().has(x.packId)) return `<span class="pchip behind">Unit ${x.unit}</span>`;
    if (!c) return '<span class="pchip kind">new</span>';
    if (c.due <= t) return '<span class="pchip warn">practise</span>';
    return `<span class="pchip ok">${c.acc != null ? c.acc + '%' : 'done'}</span>`;
  }
  function pointPage(id) {
    const x = ix().byId[id]; if (!x) return;
    const later = x.kind === 'point' && !started().has(x.packId);
    const n = Math.min(x.qs.length, x.kind === 'track' ? TRACK_SIZE : POINT_SIZE);
    const head = x.kind === 'track' ? cardTip(x.card, x.title) : itemTipHtml(Object.assign({}, x.item, { cat: 'grammar' }));
    pageShell(x.kind === 'track' ? 'Focus: ' + (x.short || x.title) : 'Grammar coach',
      `${later ? `<div class="card small">${Look.icon('lock')} This comes in Unit ${x.unit} (${esc(unitTitle(x.unit))}). You can practise it already.</div>` : ''}
      ${x.kind === 'point' ? `<div class="kicker gc-kick">Unit ${x.unit} · ${esc(unitTitle(x.unit))}</div>` : `<p class="muted">${esc(x.sub || '')}</p>`}
      ${head}${trapsHtml(x.kind === 'track' ? x.card : x)}
      <button class="btn block" id="gcGo">${Look.icon('play')} Practise: ${n} questions</button>
      <p class="small muted" style="text-align:center">${x.qs.length} questions in all; each practice brings the next ones. Mistakes go into your notebook.</p>`);
    $('#gcGo').onclick = () => startDrill(x.id);
  }
  function tenseChips() {
    const on = new Set(chosenTenses().map((t) => t.id));
    return `<div class="gc-tenses">${ix().tenses.map((t) => `<button class="btn small ${on.has(t.id) ? '' : 'ghost'}" data-tn="${esc(t.id)}" aria-pressed="${on.has(t.id)}">${esc(t.name)}${tenseOpen(t) ? '' : ` <small>U${t.unit}</small>`}</button>`).join('')}</div>`;
  }
  function home() {
    if (!has()) {
      pageShell('Grammar coach', `<div class="card"><p>Import the ${esc(langName())} grammar file to start (Settings → Lesson packs → Import).</p></div>`);
      return;
    }
    const t = today();
    const due = verbsDue().length; const slow = slowCount();
    const st = started();
    const byUnit = {};
    ix().points.forEach((x) => { (byUnit[x.unit] = byUnit[x.unit] || []).push(x); });
    const units = Object.keys(byUnit).map(Number).sort((a, b) => a - b);
    const cur = latestUnit();
    const unitHtml = units.map((u) => {
      const xs = byUnit[u]; const open = xs.some((x) => st.has(x.packId));
      return `<details class="card gc-unit" ${u === cur || (!cur && u === units[0]) ? 'open' : ''}><summary><b>Unit ${u}</b> · ${esc(unitTitle(u))} <span class="small muted">${xs.length} point${xs.length > 1 ? 's' : ''}${open ? '' : ' · not started'}</span></summary>
        <ul class="list">${xs.map((x) => `<li class="row"><div class="grow"><b>${esc(x.item.title)}</b></div>${stateChip(x)}<button class="btn small ${card(x.id) && card(x.id).due > t ? 'ghost' : ''}" data-gcp="${esc(x.id)}">Open</button></li>`).join('')}</ul></details>`;
    }).join('');
    pageShell('Grammar coach', `
      <div class="card"><h3>${Look.icon('pen')} Verb trainer</h3>
        <p>${due ? `<b>${due}</b> verb form${due > 1 ? 's' : ''} due today` : 'No verb forms due'}${slow ? `, ${slow} slow or missed one${slow > 1 ? 's' : ''} in the mix` : ''}.</p>
        <p class="small muted">12 verb forms, about 3 minutes, verbs from your own units. A verb you miss or answer slowly comes back sooner; missed three times, it goes into your mistakes notebook.</p>
        <p class="small"><b>Tenses</b> <span class="muted">(tap to choose)</span></p>${tenseChips()}
        <button class="btn block" id="vtGo" style="margin-top:10px">${Look.icon('play')} Start the verb trainer</button></div>
      ${ix().tracks.length ? `<h2>Focus tracks</h2>${ix().tracks.map((x) => { const c = card(x.id); return `<div class="card gc-track"><div class="row"><div class="grow"><b>${esc(x.title)}</b><div class="small muted">${esc(x.sub || '')}</div></div>${stateChip(x)}</div><button class="btn small ${c && c.due > t ? 'ghost' : ''}" data-gcp="${esc(x.id)}" style="margin-top:8px">Open</button></div>`; }).join('')}` : ''}
      <h2>Grammar by unit</h2>${unitHtml || '<div class="card"><p class="muted">No grammar points for the units on this device yet.</p></div>'}`);
    $('#vtGo').onclick = () => startVerbs();
    $$('[data-gcp]').forEach((b) => b.onclick = () => pointPage(b.dataset.gcp));
    $$('[data-tn]').forEach((b) => b.onclick = () => {
      const cur2 = new Set(chosenTenses().map((x) => x.id));
      if (cur2.has(b.dataset.tn)) cur2.delete(b.dataset.tn); else cur2.add(b.dataset.tn);
      const vt = Object.assign({}, S.P.settings.verbTenses || {}); vt[S.idx.lang] = Array.from(cur2);
      S.P.settings.verbTenses = vt; save();
      home();
    });
  }
  /* Points due for practice: practised before and due, in units started. */
  function pointsDue() { const t = today(); return ix().points.concat(ix().tracks).filter((x) => { const c = card(x.id); return c && c.due <= t; }).length; }

  /* ---------- Learn tab, Review tab, unit guide ---------- */
  function buttonHtml() {
    if (!S.idx.packs.length || !has()) return '';
    const n = verbsDue().length + pointsDue();
    return `<button class="btn ghost block sp-btn" id="gcBtn" style="text-transform:none">${Look.icon('bulb')} Grammar coach &amp; verbs <span class="tag">${n ? n + ' due' : 'practise'}</span></button>`;
  }
  function cardHtml() {
    if (!S.idx.packs.length) return '';
    const body = has() ? `<p>${verbsDue().length ? `<b>${verbsDue().length}</b> verb forms due.` : 'No verb forms due.'} ${pointsDue() ? `<b>${pointsDue()}</b> grammar point${pointsDue() > 1 ? 's' : ''} to practise again.` : ''}</p>`
      : `<p>Import the ${esc(langName())} grammar file to start (Settings → Lesson packs → Import).</p>`;
    return `<div class="card"><h3>${Look.icon('bulb')} Grammar coach</h3>${body}
      <p class="small muted">Short explanations and focused drills for each grammar point, three focus tracks, and a 3-minute verb trainer where slow verbs come back more often.</p>
      <button class="btn block" id="vtBtn2" ${has() ? '' : 'disabled'}>${Look.icon('pen')} Verb trainer</button>
      <button class="btn ghost block" id="gcBtn2" style="margin-top:8px" ${has() ? '' : 'disabled'}>Open the grammar coach</button></div>`;
  }
  function guideBtn(id) { return has() && ix().byId[id] ? `<button class="btn small gc-guide" data-gcg="${esc(id)}">${Look.icon('play')} Practise this</button>` : ''; }
  function wire(v) {
    const a = $('#gcBtn', v); if (a) a.onclick = home;
    const b = $('#gcBtn2', v); if (b) b.onclick = home;
    const c = $('#vtBtn2', v); if (c) c.onclick = () => startVerbs();
    $$('[data-gcg]', v).forEach((g) => g.onclick = () => pointPage(g.dataset.gcg));
  }
  function graded(ex, ok) { if (ex._vt) gradedVerb(ex, ok); }

  return { load, importPack, merge, packsHtml, wireSettings, has, ix, home, pointPage, startDrill, startVerbs, known, mistakeEx, view, buttonHtml, cardHtml, guideBtn, wire, graded, verbsDue, chosenTenses, stripPron,
    render: { verb: renderVerb } };
})();

RENDER.verb_form = (ex, area, api) => Coach.render.verb(ex, area, api);
MODE_NAMES.coach = 'Grammar coach';
MODE_NAMES.verbs = 'Verb trainer';
window.Coach = Coach;
DB.open().then(Coach.load).then(() => { if (S.idx && !SES) render(); }).catch(() => {});
