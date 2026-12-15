# Short stories (v1.7.0)

Approved by Leonidas in plain words on 2026-12-15. Code: `js/stories.js` (loaded after `js/listen.js`).

## What it is
Graded reading and listening: each unit gets three short original texts (two stories and one dialogue) written by
Claude around the unit's theme, words and grammar. They are **not** taken from the OU books. At least 95% of the
running words are known (lesson-pack words of that unit and earlier ones, plus everyday A1-A2 words); at most 5 new
words per story, each used at least twice. Hablo's device voice reads them.

## Stories file (format `lh-stories`, formatVersion 1)
One file per language, kept in the Claude project's files and imported on each device like a lesson pack
(Settings → Import). It is personal study material: **never commit it to this repo.** Stored on the device in
IndexedDB (`kv` key `stories`, an object by `packId`); not synced; included in backup files and merged on restore
(newer `packVersion` wins).

```
{ format: 'lh-stories', formatVersion: 1, packId: 'es-stories', packVersion: 1, covers: 'units 1-9',
  language: { target: 'es', ttsLocale: 'es-ES' },
  stories: [{ id: 'es:st:u09-1', lessonPack: 'es-l116-libro2-s3.1', seq: 1, kind: 'story' | 'dialogue',
              title, titleEn, words, known,
              g: [{ i?: itemId, b: base form, en: meaning, n?: 1 (new word), x?: 1 (explained here only) }],
              lines: [{ es, en, sp?, p?: 1 (new paragraph), w: [ 'text between words' | [word, gIndex] ] }],
              newWords: [{ id: 'es:sv:<slug>', es, en, note?, example? }],
              questions: [{ q, options: [..], answer }] }] }
```
- `id` never changes (progress is keyed on it). Add units by rebuilding the same file with a higher `packVersion`.
- A story is shown only if its `lessonPack` is on the device. Story 1 of a unit opens after the unit's first lesson,
  story 2 at half the unit, story 3 at the end.
- `w` holds every word of the line with an index into `g`, so any word can be tapped. `g.i` links to a lesson item
  (meaning, dictionary form and unit come from the pack); `b`/`en` are kept as a fallback.
- `newWords` are added to the word index (`S.idx.items`, with `story: <storyId>`) by `Stories.addItems`, called at the
  end of `buildIndex`. They are never offered as "new words" in review (`newItems` skips `it.story`); they get a review
  card only when the story is finished.

## A session (about 5-8 minutes, one story)
1. **Listen** (text hidden): normal or slow; the unit picture; plays by itself. Dialogue speakers get different voices
   when the device has more than one voice.
2. **Read and listen**: sentences light up as they are read. Tap a word: meaning, dictionary form, where it comes from
   (Unit N / New word / Everyday word / Explained here); the word is spoken. Tap the bubble after a sentence: the
   sentence in English, with a play button. New words are underlined.
3. **Questions**: 4-5 multiple choice (English in Libro 1 / Livre 1, some in the target language from Libro 2). The
   text can be opened again under the question. Wrong answers come back once at the end (`SES.keepLast`); they are not
   noted in the mistakes notebook (`_noNote`).
4. **Read again with the English**, new words listed, words looked up listed; tap a sentence to hear it.

## Progress
- Story card `S.P.cards['story:<storyId>']`: same boxes as review cards. Up a box when 70%+ of the questions were right
  on the first try (next re-read after at least 3 days), otherwise down (back in 2 days). Cards already sync.
- New words: card box 0, due tomorrow.
- Tapped lesson words (once per reading): due tomorrow at the latest (a card is created if there was none). A count is
  kept in `S.P.cards['tap:<itemId>']`; on the third reading where it was tapped, the word goes into the mistakes
  notebook (`item:<itemId>`) and the count restarts.
- XP: 2 per first-try right answer (+5 for 5 questions, as other practice) plus 10 for reading (5 for a re-read).
  It counts as the day's review, so it ticks the catch-up plan.
- Next story: a new one from the unit being studied, else a due re-read, else an earlier new one, else the one read
  longest ago. Learn tab: "Read a story" and a "Stories n/3" button on each unit; Review tab: a card and "Choose a story".

## Making or extending a stories file (Claude)
Tools and sources are in the Claude project's files, `lesson-packs/stories/` (never in this repo):
- `src/es-uNN.txt`, `src/fr-uNN.txt`: one file per unit, written by hand:
  `== id | lessonPack | seq | story/dialogue | title | English title`, `^` starts a paragraph,
  `[Speaker] text || English`, `@names A, B`, `@new slug | forms | dictionary form | English`,
  `@w form = base : English` (explained word) or `@w form = item:<id>`, `? question | *right | other | other`.
- `core-es.txt`, `core-fr.txt`: everyday A1-A2 words that count as known (lemma | pos | English).
- `inflect.py`: verb, noun and adjective forms used to recognise words; `sbuild.py` checks and builds:
  `python3 sbuild.py out.json es es-stories <version> <lesson-pack folder> src/es-u*.txt` (must end `RESULT: OK`).
  It fails on any unknown word, known share under 95%, more than 5 new words, a new word used once, or not 4-5
  questions; it warns when a story re-uses fewer than 10 words from earlier units.
- `stest.js <appUrl> <stories.json> <lesson packs…>` plays every story headless with fake voices
  (`SHOTS=dir`, `MOBILE=1`, `ONLY=<id>`): unlock rules, every word tappable, popups, questions, cards, XP,
  notebook after three taps, review card, list page, no page errors.

## Tests (2026-12-15)
Headless Chromium, fake voices. Spanish units 1-9 (27 stories, 9 lesson packs) and French unit 1 (3 stories), phone
and laptop sizes: all checks pass (see the PR). Lesson play-throughs unchanged: Spanish 1.1 127/127, French 1.1 148/148.
