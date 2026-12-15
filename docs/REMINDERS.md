# Catch-up plan and reminders (since v1.3.0)

## Catch-up plan (js/plan.js, no server)
- Settings > Catch-up plan: per course, "finish up to and including section X by date D", and practice days a week (7/6/5). Stored in `S.P.settings.plan = { week, es: { unit, section, date, start, startLeft }, fr: … }`, synced like the other settings (latest change wins).
- Lessons in scope = every lesson of that language's packs with `unit.order <= unit`. A lesson counts as done when it is in `lessonsDone`. Since 1.3.0 `lessonsDone[id].first` records the day it was first finished (the earliest wins in sync and restore); older records without it count as done before today, unless `last` is today and `times` is 1.
- Today's target = ceil(lessons left at the start of today / practice days left including today). Practice days = round(calendar days × week / 7), at least 1.
- States: on track; behind by N (compared with an even pace from the day the plan was saved); too tight (target above 5 a day: shows the date reached at 4 a day); target reached; date passed.
- The Learn tab card adds "plus one review session" when review cards are due.

## Reminders
Pieces:
1. **App** (js/plan.js). "Turn on reminders on this device" asks for notification permission, subscribes to Web Push and stores the subscription in Firestore `users/{uid}/remind/state` under `subs.{deviceId}`. The push key pair (VAPID) is made by the app on first use (WebCrypto P-256) and kept in the same document (`vapid`); the security rules already limit `users/{uid}/**` to his account. Every device also writes `status.{deviceId}`: day, time zone, last day with XP, streak, freezes, reminder times, and per course only the counts (lessons left, left at the start of the day, target date, section number). No lesson content.
2. **Service worker** (sw.js) shows the push as a notification (`push`) and opens Hablo when it is tapped (`notificationclick`). Badge icon: icons/badge-96.png.
3. **Sender**: `.github/workflows/reminders.yml` runs `tools/reminders/send.mjs` every 15 minutes (GitHub may start it late). It reads every `remind/state` with the Firebase Admin SDK, merges the device statuses (latest practice day wins), and in the stored time zone sends:
   - the daily reminder at the morning time, unless he has already practised today;
   - the evening nudge at the evening time, only if he has not practised today;
   - a test, when the app asked for one (`testAt`).
   Each is sent once per day (`remind/sent`: `morning`, `evening`, `testDone`), up to 3 hours late; after a passing failure the next run tries again. Expired subscriptions (404/410) are removed. `remind/sent.lastRun` and `lastError` are shown in the app's Reminders card, which warns when the service has been silent for over 26 hours.
   The repository is public, so the logs are public: the script prints counts only.
   GitHub pauses timed workflows after 60 days without repository activity; the workflow re-enables itself about once a day.

Free plans only: Firebase Spark (Firestore reads/writes far below the limits), Web Push is free, GitHub Actions is free for public repositories. Firebase Cloud Functions would need the paid plan, hence GitHub Actions.

## One-time setup (Leonidas)
1. Firebase console > Project settings > Service accounts > Generate new private key. A .json file downloads.
2. GitHub > the repository > Settings > Secrets and variables > Actions > New repository secret. Name `FIREBASE_SERVICE_ACCOUNT`, value = the whole content of that file. Then delete the file from Downloads. The key must never be sent in a chat or committed.
3. Phone: Hablo > Settings > Reminders > Turn on reminders > Allow. Samsung: Settings > Battery > Background usage limits: Chrome must not be in "Sleeping apps" or "Deep sleeping apps".
4. Hablo > Settings > Reminders > Send a test reminder (arrives within about 30 minutes).

## Testing
Firebase emulators (auth + firestore, project `demo-hablo`) as in docs/SYNC.md. Headless Chromium has no push service: stub `PushManager.prototype.subscribe/getSubscription` to return a subscription whose endpoint is a local HTTPS server holding a P-256 key pair, decrypt what `send.mjs` posts there with `http_ece` (aes128gcm), and run `send.mjs` with `FIRESTORE_EMULATOR_HOST`, a throw-away service-account JSON and `NODE_TLS_REJECT_UNAUTHORIZED=0` (test only). Run the sender with an asynchronous spawn, not spawnSync, or the local server cannot answer. The 1.3.0 test (28 checks) covered: plan maths and states, Learn and Settings cards, turning reminders on, morning/evening/test messages, no repeats, no nudge after practice, expired subscription removal, the service worker handlers, plan and `first` syncing to a second device.
