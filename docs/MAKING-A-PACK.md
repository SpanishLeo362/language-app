# Making a lesson pack

One book section = one pack = one unit in the app. Claude makes the pack; Leonidas only downloads it and imports it.

## Where things live
| What | Where | In this repo? |
|---|---|---|
| Book text (e.g. OU L116 Libro 1, with Clave and Transcripciones) | Claude project files | **Never** |
| Finished packs `es-<book>-s<section>.json` | Claude project files `lesson-packs/` and his devices | **Never** |
| Build script per section `build_s<section>.py` (holds book extracts) | Claude project files `lesson-packs/tools/` | **Never** |
| Schema, `packkit.py`, `validate_pack.py`, `example_build.py`, these notes | this repo | Yes (no book text) |

`.gitignore` blocks pack files, `tools/build_*.py`, `*.txt`, `*.pdf`, `books/` as a safety net. Before any commit, check `git diff --cached` holds no book sentences.

## Steps
1. **Read the section** in the book text, plus its answers in the *Clave* and its audio/video scripts in the *Transcripciones*. Use only what the book contains.
2. **Collect earlier ids.** Load every earlier pack of the same language with `ids_from_pack()` and pass them as `known_ids`. When a word, phrase or grammar point already exists, reuse its exact slug (e.g. `es:v:gustar`) so the app reinforces the same card. Only add a new definition when the word is new.
3. **Write `lesson-packs/tools/build_s<section>.py`** in the project files, following `tools/example_build.py` (pattern) and `lesson-packs/tools/build_s11.py` (the approved real example, Section 1.1). Import `packkit` from the repo clone.
4. **Content standard** (approved with Section 1.1, which had 124 vocab, 25 phrases, 8 grammar points, 16 sentences, 10 lessons, 127 exercises):
   - all useful vocabulary and idioms of the section, each with English meaning, gender, and a book example with page/audio ref;
   - every grammar point explained briefly in plain English, with rules, a table where useful, and book examples;
   - 8–12 lessons, roughly 10–15 exercises each, easy to hard; every lesson mixes reading, writing, listening and speaking;
   - book exercises turned into app exercises, with answers taken from the Clave (accept reasonable variants);
   - listening uses `audioText` from the Transcripciones (text-to-speech; the OU audio is not embedded);
   - `unit.order` continues the course: Libro 1 sections 1.1–1.4 = 1–4, 2.1–2.4 = 5–8; next book continues from 9.
5. **Build and check:** `python3 build_s<section>.py <out.json>` (it validates before writing), then
   `python3 <repo>/tools/validate_pack.py <out.json> <earlier packs…>` must end `RESULT: OK`.
6. **Test in the app** before delivery: serve the repo locally (`python3 -m http.server`), open it with Playwright (Chromium is pre-installed), import the pack through the import button, and play every lesson with the correct answers (mock speech recognition). Fix anything that fails.
7. **Deliver:** save the pack to the project files `lesson-packs/` and attach it to the reply. Tell Leonidas: download it on the phone and on the PC, open Hablo, tap Import, choose the file.

## Corrections to an existing pack
Fix the build script, raise `pack_version` by 1, never change existing ids (progress is keyed on them), rebuild, validate, deliver. Importing the new version replaces the old one and keeps his progress.

## French
`Pack(..., lang="fr")`: ids become `fr:v:…`, text-to-speech `fr-FR`. The key `es` in items still means "target-language text".
