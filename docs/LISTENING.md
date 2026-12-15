# Listening and dictation practice (v1.6.0)

Approved by Leonidas in plain words on 2026-12-15. Code: `js/listen.js` (loaded after `js/speak.js`).

## Where the material comes from
- The OU recordings are **not** used: the project only has the printed books. Each book prints the full transcript of
  its audio and video clips; Hablo's own voice (the device's text-to-speech) reads them.
- Transcripts are cleaned for listening: hesitations ("eh", "euh", repeated words, broken-off words) are left out,
  long clips are split into parts of about 100-200 words, and clips that only repeat another clip or are lists of
  single words (pronunciation drills) are skipped.
- Every line has an English translation; every passage (or part) has 2-4 multiple-choice questions in English.
- Real recordings could be added later per book (a recording would play instead of the voice); not built.

## Listening file (format `lh-listening`, formatVersion 1)
One file per language, kept in the Claude project's files and imported on each device like a lesson pack
(Settings → Import). It is **book content: never commit it to this repo.** Stored on the device in IndexedDB
(`kv` key `listening`, an object by `packId`); not synced; included in backup files and merged on restore
(newer `packVersion` wins).

```
{ format: 'lh-listening', formatVersion: 1, packId: 'es-l116-listening', packVersion: 1,
  language: { target: 'es', ttsLocale: 'es-ES' }, books: [{ bookId, short, bookTitle, privateUseOnly }],
  passages: [{ id: 'es:l:libro1-a1.14', lessonPack: 'es-l116-libro1-s1.2', ref, source, title, titleEn, order, note?,
               lines: [{ sp?, es, en }], questions: [{ q, options: [..], answer }] }] }
```
- `id` never changes (progress is keyed on it). Add books by rebuilding the same file with a higher `packVersion`.
- `lessonPack` ties a passage to a book section: it is shown only if that lesson pack is on the device and unlocks
  when one lesson of that unit is finished.
- `es` is the target-language text whatever the language (as in lesson packs).

## A session (about 8-10 minutes, one passage)
1. **Listen**: text hidden; Normal and Slow (0.65×) for the whole passage, and line by line (‹ line › and slow).
   Different speakers get different voices when the device has more than one voice for the language.
2. **Questions**: the passage's questions, options shuffled, with a replay button.
3. **Dictation**: 3-5 lines of 4-16 words (3 up to 80 words, 4 up to 160, else 5), preferring lines not dictated
   before. Typed in a box with the accent buttons; Enter checks.
   Checking: word by word (longest common subsequence), case and punctuation ignored, ’ = ', hyphens split,
   number words = digits. A missing accent, or a one-letter slip in a word of 6+ letters, counts as right but is
   flagged (orange). Right only when every word is there and nothing extra. Wrong words are shown in red.
4. **Read along**: the whole transcript with English, speaker names when the speaker changes, tap a line to hear it.

Wrong answers come back once at the end, before the read-along screen (`SES.keepLast`).

## Progress
- Passage card `S.P.cards['listen:<passageId>']`: same boxes as review cards. Up a box when 70%+ of the questions and
  dictation were right on the first try, otherwise down (back tomorrow). `said` = line numbers already dictated.
  These ids are not in `S.idx.items`, so they never count as words. Cards already sync (newest `last` wins).
- Next passage: due first, else a new one from the latest unit studied, else earlier units in book order, else the
  one heard longest ago. "Choose a passage" on the Review tab lists them all by unit.
- Dictation misses go to the mistakes notebook as `hear:<passageId>#<line>` (shown as "Listening", under Sentences)
  and come back in Fix my mistakes as a dictation. Wrong questions are not noted (`_noNote`).
- A session counts as the day's review (XP 2 per first-try right + 5), so it counts for the catch-up plan.

## Making or extending a listening file (Claude)
Tools and sources are in the Claude project's files, `lesson-packs/listening/src/` (never in this repo):
- `extract.py` / `clean.py`: pull the transcript section of a book text into a draft per clip.
- One source file per group of sections (`es-libro1-u1.txt` …), written by hand from the draft:
  `@book`, `== KEY | section | title | English title`, `? question | *right | other | other`,
  `[Speaker] text || English`, `! note`. Keys: `A1.14`, `V2.2#3/5` (part 3 of 5), `A1.22-1.24` (several clips).
- `lbuild.py out.json lang packId version src…` checks and builds (must end `RESULT: OK`).
- `ltest.js <appUrl> <listening.json> <lesson packs…>` plays every passage headless with fake voices
  (`SHOTS=dir`, `MOBILE=1`, `ONLY=<id>` for screenshots).

## Tests (2026-12-15)
Headless Chromium, fake voices: Spanish Libro 1 (53 passages, 8 lesson packs) 724/724 checks; French Livre 1
(32 passages, 6 packs) 449/449 (the one other failure is a Spanish-only number rule tested in French).
Lesson play-throughs unchanged: Spanish 1.1 127/127, French 1.1 148/148.
