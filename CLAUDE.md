# Hablo – notes for Claude

Leonidas's personal language-learning app (Duolingo-style). Personal use only. He has no programming knowledge: he never edits code; explain everything in plain words.

- **Live app:** https://spanishleo362.github.io/language-app/ (GitHub Pages, branch `main`, repo root). Installed as a PWA on his Windows PC (Edge) and Samsung Galaxy S25 Ultra (Chrome); the phone is his main streak device.
- **Stack:** plain HTML/CSS/JS, no build step: `index.html`, `css/app.css`, `js/app.js`, `sw.js`, `manifest.webmanifest`, `icons/`, `schema/`.
- **No change to the app without his approval in plain words.** Releases: `docs/RELEASING.md` (always bump `VERSION` in `sw.js` and `APP_VERSION` in `js/app.js`; PR into `main`; never push to `main` directly).
- **Book content never enters this public repo.** Lesson packs, book text, per-section build scripts and backups stay in the Claude project's files and on his devices. Check every diff before committing.
- **Lesson packs:** format `docs/FORMAT-NOTES.md` + `schema/lessonpack.schema.json`; how to make one `docs/MAKING-A-PACK.md`; tools `tools/packkit.py`, `tools/validate_pack.py`, pattern `tools/example_build.py`.
- **Storage:** IndexedDB `hablo` per device; backup file format `hablo-backup`, restore merges progress. Don't break stored progress.
- **Sync (v1.1.0):** progress only (never packs) syncs via his own Firebase project (Google sign-in + Firestore, free plan). Design and test notes: `docs/SYNC.md`.
- **v1 rules in the app:** streak = any day with XP; freeze earned every 7-day streak (max 2, start 1); level n needs 100+50(n-1) XP; spaced-repetition boxes 0,1,3,7,14,30,60,120 days; lesson XP 10+2×exercises (+5 perfect); review 2 XP per correct +5.
- **Look (v1.2.0):** "Sunny Mediterranean" chosen by him from 3 mock-ups. Drawing helpers in `js/look.js` (icons, Sol the sun mascot, unit pictures picked from words in the unit title, confetti, Light/Dark/Automatic kept per device in localStorage `hablo-theme`, not synced). Fonts Nunito + Fraunces bundled in `fonts/` (OFL). Add features only after he has used the app daily and asks.
- **Mistakes notebook + mixed reviews (v1.4.0):** see `docs/MISTAKES.md`.
- **Speaking practice (v1.5.0):** `js/speak.js`, see `docs/SPEAKING.md`.
- **Listening and dictation (v1.6.0):** `js/listen.js`, see `docs/LISTENING.md`. Material = one listening file per language (`lh-listening`, book transcripts read by the device voice), kept in the project files like packs, never in this repo.
- **Short stories (v1.7.0):** `js/stories.js`, see `docs/STORIES.md`. Material = one stories file per language (`lh-stories`, original graded stories written by Claude, 3 per unit), kept in the project files like packs, never in this repo.
- **Grammar coach + verb trainer (v1.8.0):** `js/coach.js`, see `docs/GRAMMAR.md`. Material = one grammar file per language (`lh-grammar`: drills for the packs' grammar points, focus tracks, verb tables), kept in the project files like packs, never in this repo.
- **End-of-unit tests (v1.9.0):** `js/tests.js`, see `docs/TESTS.md`. Material = one tests file per language (`lh-tests`: can-do goals, reading/listening/writing/speaking parts, written by Claude), kept in the project files like packs, never in this repo.
- **Typed review fix (v1.10.1):** `formsOf` in `js/app.js` accepts each form of two-form cards ("le vendeur / la vendeuse", "l'avocat(e)").
- **Motivation (v1.10.0):** `js/motivate.js`, see `docs/MOTIVATION.md` (progress map, weekly score, achievements stored as cards `ach:<id>`, welcome tour, freezes max 3, vibration). Car mode planned as v1.12.0.
- **Erase everything (v1.11.0):** Settings button that empties lessons, practice files and progress on all devices and the online copy; see `docs/SYNC.md`.
- **Catch-up plan + reminders (v1.3.0):** finish dates per course and today's target on the Learn tab; phone reminders by Web Push sent by a GitHub Actions job (every 15 min) reading `users/{uid}/remind/*` in Firestore with the `FIREBASE_SERVICE_ACCOUNT` secret. Design, setup and test notes: `docs/REMINDERS.md`.
