# Speaking practice (v1.5.0)

Approved by Leonidas in plain words on 2026-12-15. Code: `js/speak.js` (loaded after `js/app.js`).

## What it does
- **Speaking practice** button on the Learn tab and a card on the Review tab: 10 sentences, about 5 minutes.
- Material: the `sentences` of every pack whose unit has a finished lesson, plus `phrases` (their example sentence
  when they have one, otherwise the phrase itself). Nothing new is needed in packs.
- Choice: up to 3 speaking mistakes, then due sentences (at least a third from earlier units when there are some),
  then new ones (current unit first), then the ones not said for longest.
- Three steps per sentence: 1 listen then repeat (text shown, voice plays first); 2 read it aloud; 3 see only the
  English and say it (a hint shows the first words). Sentences over 12 words stay at step 2.

## Stored data
- `S.P.cards['speak:<sentenceOrPhraseId>']`: the same card shape and boxes as review cards. Step = box 0 → 1,
  box 1 → 2, box 2+ → 3. These ids are not in `S.idx.items`, so they never appear in word reviews or "known" counts.
  Cards already sync (newest `last` wins) and merge on Restore: no sync change was needed.
- Misses go to the mistakes notebook as `say:<id>` (kind `say`, shown as "Speaking", filed under Sentences) and come
  back in Fix my mistakes and reviews.
- A session counts as the day's review (XP 2 per first-try right + 5) and records the Speaking skill.

## Checking
- Browser speech recognition (Google in Chrome, Microsoft in Edge; needs internet), 3 alternatives, 3 tries.
- Compared word by word (longest common subsequence) ignoring case, accents, punctuation, hyphens, ’ vs ';
  number words = digits ("dos" = "2"; "un/una/uno/une" = 1).
- Right when: up to 4 words, every word; longer, 80% of the words in order with at least one slip allowed;
  and not padded with many extra words. Missed words show red; at step 3 they show as blanks until the last try.
- No recognition or offline: "say it aloud, then check yourself".
- **Record and compare**: MediaRecorder, up to 10 seconds, then plays his recording and Hablo's voice. Separate from
  recognition because Android Chrome may not share the microphone. The recording stays in memory only and is
  discarded on the next sentence; never stored or synced. At step 3 the button appears only after the answer.

## Tests (2026-12-15)
Headless Chromium with mocked recognition and a fake microphone: 75/75 checks (matching rules, session make-up,
steps, mistakes, XP and review count, skip, self-check, record and compare, French, every sentence of every pack
matches itself). Lesson play-throughs unchanged: Spanish 1.1 127/127, French 1.1 148/148.
