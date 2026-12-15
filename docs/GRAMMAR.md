# Grammar coach and verb trainer (v1.8.0)

Approved by Leonidas in plain words on 2026-12-15. Code: `js/coach.js` (loaded after `js/stories.js`).

## What it is
- **Grammar coach**: every grammar point of the lesson packs gets a page (the pack's explanation card, plus
  "Watch out" traps and more examples) and a 10-question drill. Points of units not started yet are marked
  "Unit N" but can be opened.
- **Focus tracks**: longer banks (about 60 questions, 12 per practice) for the forms that hold A2 learners back:
  Spanish preterite vs imperfect, the Spanish subjunctive, French passé composé vs imparfait.
- **Verb trainer**: 12 verb forms per round (about 3 minutes), typed with the accent buttons, verbs of the units
  started plus everyday verbs, tenses of the units started (or the tenses he picks; kept in
  `S.P.settings.verbTenses[lang]`, synced).

The drills are original sentences written by Claude around the books' themes and words. They are **not** in this
repo: they come in a grammar file per language.

## Grammar file (format `lh-grammar`, formatVersion 1)
Imported on each device like a lesson pack (Settings → Import), stored in IndexedDB (`kv` key `grammar`, an object
by `packId`), not synced, included in backups and merged on restore (newer `packVersion` wins).
**Never commit it to this repo.**

```
{ format: 'lh-grammar', formatVersion: 1, packId: 'es-grammar', packVersion: 1, covers, language: { target, ttsLocale },
  persons: ['yo', 'tú', …],                     // prompt labels, one per form slot (French: je tu il elle nous vous ils elles)
  tenses: [{ id: 'pret', name, native, pack?: <packId where it comes in>, tip }],
  verbs:  [{ id: 'es:vb:<slug>', inf, en, item?: <vocab id>, pack?: <first pack>, core?: 1, irr?: 1,
             f: { <tense>: [ form | [accepted forms…] ] } }],      // forms without the subject pronoun
  points: [{ id: <grammar item id of the packs>, traps: [..], examples: [{es, en}], qs: [Q…] }],
  tracks: [{ id: 'es:gt:<slug>', title, short, sub, link: [grammar item ids], card: { explanation, rules, table, examples, traps }, qs: [Q…] }] }
Q = { id: '<lang>:gq:<slug>-NN', k: 'pick' | 'type' | 'why' | 'choose', why,
      pick: text (with ___), en, options, a      type: text, en, accept[]
      why:  text, q, options, a                  choose: q, options, a }
```
- Question ids never change (notebook entries point to them): new questions are only added at the end of a point.
- A point is shown only when its lesson pack is on the device; a verb with `pack` only when that pack is.

## Progress (all in `S.P.cards`, so it syncs)
- `gc:<pointId|trackId>`: box/due like review cards, `pos` = where the next practice starts in the bank, `acc` = last
  score. 80%+ → up a box (next practice after 1, 3, 7… days); less → back tomorrow.
- Drill questions carry `itemIds` = the pack grammar item (only for units already started), so the normal grammar card
  is reinforced too. A wrong answer goes into the mistakes notebook as `gram:<questionId>`.
- `vt:<verbId>|<tense>`: right and quick → up a box; right but slow (over 9 s + 0.45 s per letter) or only the accent
  wrong → box kept, back tomorrow, marked `slow`; wrong → back today, `miss` +1; on the 3rd miss into the notebook as
  `verb:<verbId>|<tense>` (`miss` restarts). Rounds start with due verb forms (missed and slow first), then new
  ones from the unit being studied, everyday irregular verbs, then the rest.
- Answers may be typed with the subject pronoun (`yo tuve`, `j'ai mangé`, `que je parle`).
- Every session counts as the day's review (catch-up plan tick) and earns XP like other practice: 2 per first-try
  right answer, +5 for 5 or more.

## Where it shows
Learn tab: "Grammar coach & verbs" button. Review tab: a card with Verb trainer / Open the grammar coach. Unit guide
("Guide & grammar"): "Practise this" under each grammar point that has drills. Mistakes notebook: grammar entries
under Sentences, verb entries under Words. Settings: the grammar file in the pack list.

## Making or extending a grammar file (Claude)
Tools and sources live in the Claude project's files, `lesson-packs/grammar/` (never in this repo):
- `src/es-*.txt`, `src/fr-*.txt`: points and tracks in a line format (documented at the top of `gbuild.py`).
- `gbuild.py OUT LANG PACKID VERSION "covers" PACKDIR SRC…` builds and checks the file (must end `RESULT: OK`).
  Verb tables come from verbecc (`pip install verbecc` in a venv), cached in `verbs-<lang>.cache.json`.
- `gtest.js <appUrl> <grammar.json> <lesson packs…>` plays every question of every point and track headless, plus
  verb rounds (right, wrong, slow, with pronoun), the notebook, Fix my mistakes, unit guide buttons and a reload
  (`MOBILE=1`, `SHOTS=dir`).

## Tests (2026-12-15)
Headless Chromium, fake voices, phone and laptop sizes. Spanish (units 1-23 imported, 43 points, 2 tracks, 550
questions): 1242 checks pass. French (units 1-18, 26 points, 1 track, 320 questions): 807 checks pass. Lesson
play-throughs unchanged: Spanish 1.1 127/127, French 1.1 148/148.
