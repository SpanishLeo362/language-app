# Lesson-pack format v1

- Schema: `schema/lessonpack.schema.json` (JSON Schema draft 2020-12). No book content.
- Builder helpers: `tools/packkit.py`; checker: `tools/validate_pack.py`; pattern: `tools/example_build.py` (invented text).
- Real packs and their build scripts contain book extracts. They live only in the Claude project's files and on Leonidas's devices, never in this public repo. How to make one: `docs/MAKING-A-PACK.md`.

## One pack = one book section = one app unit
`packId` = `<lang>-<book>-s<section>` (e.g. `es-l116-libro1-s1.1`). `unit.order` gives course order. `packVersion` goes up on corrections; ids never change, so progress survives a re-import.

## Ids and spaced repetition
- Vocab `es:v:<slug>`, phrases `es:p:<slug>`, grammar `es:g:<slug>` are **language-scoped**. If a later pack reuses an id, the app merges it into the same SR card (keep the first definition, add new examples). This is how a word from Section 1.1 gets reinforced in 2.3.
- Sentences, lessons, exercises are pack-scoped (`<packId>:s:01`, `<packId>:L01`, `<packId>:L01:e01`).
- Each exercise lists `itemIds`. Correct answer = success for every listed item; wrong = failure, and the exercise goes into Mistakes review.
- Every vocab/phrase item becomes an SR card even if no hand-written exercise uses it: the app auto-generates review drills (choose meaning, type the Spanish, listen and type) from `es`/`en`/`example`.

## Exercise types (12)
choose, match_pairs, fill_blank (typed `accept` or `options`+`answer`), word_bank (`tiles` in correct order + `distractors`), translate (`accept`, first = model answer), listen_choose, listen_type, listen_fill (`blanks` per `___`), read_choose (`passage`), speak_repeat, speak_answer (`mustIncludeAny`, `modelAnswers`), write_free (self-assessed against `modelAnswers` + `checklist`).
Skill tag on each: reading / writing / listening / speaking.

## Answer checking (app rules, not in the pack)
Ignore case, surrounding spaces, ¿ ¡ and final punctuation. Missing accent = accepted but flagged "watch the accent". Speech: Web Speech API in `language.ttsLocale`; speak_repeat passes on ≥80% word match; speak_answer passes if transcript contains one of `mustIncludeAny`, then shows the model answer. Listening uses text-to-speech of `audioText` (the OU audio is not embedded).

## French / other books
Change `language` (`fr`, `fr-FR`) and the id prefix (`fr:v:…`). The key `es` in items/examples means "target-language text" whatever the language.

## XP
`lesson.xp` = 10 + 2 × exercises (suggested; app may override).

## Listening files
A separate file per language (`format: 'lh-listening'`) holds the book transcripts for listening practice: see `docs/LISTENING.md`. Lesson packs are unchanged.
