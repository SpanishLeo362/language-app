# Sync between devices (since v1.1.0)

Progress, never lesson packs, is copied to Leonidas's own Firebase project (free Spark plan) so the phone and the computer show the same streak, XP, review cards, lessons done, mistakes and settings (daily goal, speed, sound; voices stay per device).

## Pieces
- Google sign-in (Firebase Authentication, popup; redirect if the popup is blocked). The domain `spanishleo362.github.io` must be listed under Authentication → Settings → Authorized domains.
- Cloud Firestore, path `users/{uid}/devices/{deviceId}`. Each device writes only its own document and reads all of them. Body: `{ v, name, app, updatedAt, gz }`, where `gz` is the gzip of the JSON `{ base, own, cards, lessonsDone, freezeCheckedUntil }`.
- Security rules (set in the Firebase console):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{rest=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```
  (His live rules also require his own e-mail address; it is kept out of this public repo.)

## Merge rules (js/sync.js)
- `base`: the device's progress when it first signed in. Days are combined across devices by the higher value (like Backup/Restore), so history already shared by a manual restore is not counted twice.
- `own`: what the device added since. Found by comparing progress with `S.P.sync.snap` (taken right after every sync) and summed across devices, so XP from both devices on the same day adds up.
- Review cards: most recent `last` wins. Lessons done: best accuracy / most times / latest date. Mistakes and settings: latest change wins (changes are kept as timestamped operations, so a cleared mistake stays cleared). Freezes: highest base plus all devices' changes, capped at 2. `freezeCheckedUntil`: latest.
- Never syncs during a lesson. At start-up the app waits up to 6 s for the first sync before deciding about streak freezes.
- Triggers: start-up, end of a session, a save (4 s later), back online, app shown again, every 3 min while visible, "Sync now".
- A device that is reset or reinstalled joins as a new device; old device documents keep counting. Do not delete device documents.

## Erase everything (v1.11.0)
Settings → App → "Erase everything" (approved by him 2026-12-31). Signed in: writes `devices/_erase` = `{ id, at }`, blanks every device document (`{ erased: true }`), then empties this device (packs, practice files, progress; settings and reminder times stay, catch-up targets go) and reloads.
- Each device keeps the last erase id in `S.P.eraseId` and writes it on its own document as `erase`. A device document whose `erase` differs from the current id is ignored, so an old copy uploaded late (an app not yet updated) cannot bring old progress back.
- A device that has synced before and finds a new erase id empties itself too and shows a message. A device that never synced only takes over the id: lessons already imported there stay.
- The device id stays the same, so reminder subscriptions keep working.
- Not signed in: this device only (the button's text says so).

## Rebuilding the Firebase bundle
```
npm i firebase esbuild
# entry.js exports: initializeApp; getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
# getRedirectResult, onAuthStateChanged, signOut, connectAuthEmulator, signInWithCredential;
# from firebase/firestore/lite: getFirestore, connectFirestoreEmulator, doc, setDoc, getDocs, collection, Bytes, serverTimestamp
npx esbuild entry.js --bundle --format=esm --minify --target=es2020 --legal-comments=eof --outfile=js/vendor/firebase.js
```

## Testing
Use the Firebase emulators (`firebase emulators:start --only auth,firestore`, project `demo-hablo`) and serve a test `sync-config.js` through a Playwright route with `emulator: { auth: 'http://127.0.0.1:9099', host: '127.0.0.1', port: 8080 }`. `Sync._testSignIn(sub, email)` signs in without a popup (emulator only). Simulate two devices with two browser contexts. The v1.1.0 test covered: first-sync merge of existing progress, same-day XP adding up, offline lessons syncing later, cleared mistakes, settings, a new device, another account refused, sign-out.
