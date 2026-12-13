# Hablo – personal language app

A small installable web app (PWA) for practising a language from **lesson packs** made from my own books.

- Runs entirely on the device: lesson packs and progress are stored in the browser (IndexedDB). No accounts, no server.
- **No book content is in this repository.** Lesson packs are imported from files on each device.
- Works offline after the first visit (reading and writing exercises; text-to-speech if the device has an offline voice). Speech recognition needs internet; offline, speaking exercises switch to self-check.

## Features (v1)
- 12 exercise types: choose, match pairs, fill the gap, word bank, translate, listen & choose, listen & type, listen & fill, read & choose, repeat aloud, answer aloud, free writing.
- Spaced repetition (language-scoped item ids, so later packs reinforce the same cards), mistakes review.
- Daily streak, streak freezes (earned every 7 days, max 2), XP, levels, daily goal, weekly progress.
- Backup / restore to a file; restoring combines progress from both devices (manual sync until v2).
- Language picker: a language appears once a pack for it is imported (Spanish first, French later).

## Lesson-pack format
`schema/lessonpack.schema.json` (format version 1), notes in `docs/FORMAT-NOTES.md`. Making a pack: `docs/MAKING-A-PACK.md`. Tools (no book content): `tools/packkit.py`, `tools/validate_pack.py`, `tools/example_build.py`.

## Hosting and releases
GitHub Pages from the root of `main`. See `docs/RELEASING.md`: bump `VERSION` in `sw.js` and `APP_VERSION` in `js/app.js` on each release so devices pick up the update.
