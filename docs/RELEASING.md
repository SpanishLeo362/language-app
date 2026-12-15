# Releasing an app update

The app is plain HTML/CSS/JS with no build step, hosted on GitHub Pages from the root of the `main` branch:
https://spanishleo362.github.io/language-app/

1. Leonidas approves the change **in plain words** before any change to the app is made.
2. Work on the session's own branch. Bump `VERSION` in `sw.js` (e.g. `hablo-v1.0.1`) **and** `APP_VERSION` in `js/app.js` (same number). Without the bump, installed copies keep the old version.
3. Test headless with Playwright (serve the repo with `python3 -m http.server`; Chromium is pre-installed; mock speech). Use a lesson pack from the project files for the test; never commit it.
4. Open a pull request into `main`. Explain the change to Leonidas in plain words.
5. Merge only after he says yes. If the merge cannot be done from Claude's side, give him the PR link and tell him to press the green **Merge pull request** button, then **Confirm merge**.
6. Pages republishes within about two minutes. On each device Hablo shows "New version ready → Update"; he taps Update.

## Never
- Commit lesson packs, book text, build scripts with book extracts, or backups (`hablo-backup-*.json`).
- Change the IndexedDB name (`hablo`), the pack format version, or item ids without a migration: his progress lives on his devices.
- Push straight to `main`.

## Progress, sync and backups
Progress is stored per device (IndexedDB `hablo`). Since v1.1.0 it also syncs automatically between devices through Leonidas's own Firebase project: see `docs/SYNC.md`. Backup → file → Restore still works and merges progress (safety net).

## Sync files
- `js/sync.js`: sync logic and the Settings card. `js/sync-config.js`: the Firebase web-app settings (public by design, not a secret; `null` hides sync). `js/vendor/firebase.js`: Firebase SDK bundle, see `docs/SYNC.md` to rebuild it.
- Any new file the app needs offline must be added to `SHELL` in `sw.js`.
- Reminders: `js/plan.js`, `.github/workflows/reminders.yml`, `tools/reminders/` (see `docs/REMINDERS.md`). Keep `cache: 'reload'` in the `sw.js` install step.
