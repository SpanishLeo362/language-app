# End-of-unit tests (v1.9.0)

Approved by Leonidas in plain words on 2026-12-15 ("Approve as planned"). Code: `js/tests.js` (loaded after `js/coach.js`).

## What it is
One test per unit that checks the unit's can-do goals in four parts, about 20 minutes in all:
- **Reading**: a new text written for the unit's topic (not copied from the book) and about 8 questions.
- **Listening**: a new passage read by the device voice (normal or slow, replay as often as wanted), about 5 questions
  and 3 dictation lines.
- **Writing**: short tasks marked exactly (choose, fill the gap, translate; accent buttons) and one OU-style task of
  80–150 words.
- **Speaking**: short spoken answers marked through speech recognition and one OU-style spoken task of about a minute.

The test opens when all the unit's lessons are done. Parts can be taken in any order and on different days; a part
can be taken again from the next day, and the best score of each part counts.
**Pass**: 70% overall (the four parts count equally) and at least 60% in each part. A pass marks the unit "Mastered"
(badge on the Learn tab unit card) and gives +20 XP.

Every question belongs to one of the unit's can-do goals (4–6 per unit, written from the packs' `unit.canDo` and the
books' section introductions). The test page shows each goal as mastered (70%+), needs work, or not tested yet.

## Open tasks: what is and is not marked automatically
No AI service is used. A writing or speaking task scores half on automatic checks and half on self-marking:
- Automatic: length (words written, or words recognised for speech), each point of the task covered (keywords),
  unit words used (forms of lesson items), and the unit's grammar used (a pattern per structure).
- Self-marking against a model answer, on an OU-style grid of four criteria (Content, Range, Accuracy,
  Organisation / Pronunciation and fluency), each Not yet / Partly / Yes.
The app does not judge style or find every grammar mistake. Without speech recognition (offline, or a browser without
it) the spoken task's checks become the learner's own ticks. The spoken task uses continuous recognition that
restarts after pauses; no recording is kept.

## Tests file (format `lh-tests`, formatVersion 1)
Imported on each device like a lesson pack (Settings → Import), stored in IndexedDB (`kv` key `tests`, an object by
`packId`), not synced, included in backups and merged on restore (newer `packVersion` wins).
**Never commit it to this repo**: the content is made from the books' themes and kept in the Claude project files.

```
{ format: 'lh-tests', formatVersion: 1, packId: 'es-tests', packVersion: 1, covers, language: { target, ttsLocale },
  tests: [{ id: 'es:ut:u01', lessonPack, title, goals: [{ id: 'g1', can }],
    reading:   { title, paras: [..], qs: [Q] },
    listening: { title, intro, lines: [{ sp?, es, en }], qs: [Q], dict: [{ id, g, es, en, items }] },
    writing:   { qs: [Q], task: T },
    speaking:  { qs: [Q], task: T } }] }
Q (reading / listening) = { id, g, q, options, a, items, why? }
Q (writing)  = { id, k: 'pick' | 'type' | 'tr', g, text?, en, options?, a?, accept?, items }
Q (speaking) = { id, k: 'say' | 'ask', g, en, q?, model: [..], must: [..], items }
T = { id, g: [..], prompt, points: [{ t, kw: [..] }], min, max?, secs?, use: [{ id?, es, forms }], useMin, gram: [{ name, re }], model, modelEn? }
```
Question ids are positional and never change (notebook entries point to them): new questions only go at the end.
`items` = lesson item ids the question practises (this and earlier units).

## Progress (in `S.P.cards`, so it syncs)
`ut:<testId>` = `{ parts: { reading: { best, last, day, tries }, … }, goals: { g1: { reading: [right, asked], … } },
passed: <day>, first, last }`. Goal status uses the latest attempt of each part.
A wrong answer: its lesson items come due today (normal spaced-repetition update) and, for writing, speaking and
dictation questions, the question goes into the mistakes notebook as `utq:<questionId>` (Fix my mistakes asks it
again). Reading and listening questions put their words in the notebook instead. In a test a wrong answer does not
come back at the end of the part. Every part counts as the day's review (catch-up plan) and earns practice XP.

## Where it shows
Learn tab: "Unit N test" button when a test is ready; a "Unit test" / "Mastered" button on each unit card and a
Mastered badge next to the unit title. Review tab: Unit tests card with the list. Settings: the tests file in the pack
list.

## Making or extending a tests file (Claude)
Tools and sources live in the Claude project's files, `lesson-packs/tests/` (never in this repo):
- `src/es-uNN.txt`, `src/fr-uNN.txt`: one unit test per file, in a line format documented at the top of `tbuild.py`.
- `tbuild.py OUT LANG PACKID VERSION "covers" PACKDIR SRC…` builds and checks the file (must end `RESULT: OK`):
  options, blanks, goals used, keywords; the model answers must pass their own automatic checks. It reports words of
  the texts not found in the packs (names and cognates are expected).
- `ttest.js <appUrl> <tests.json> <lesson packs…>` plays every part of every test headless with fake voices and fake
  speech recognition (`MOBILE=1`, `DARK=1`, `SHOTS=dir`, `ONLY=n`).

## Tests (2026-12-15)
Headless Chromium, phone and laptop sizes. Spanish units 1–9 (279 questions): 703 checks pass on laptop, 700 on phone.
French units 1–6 (186 questions): 482 checks pass.
