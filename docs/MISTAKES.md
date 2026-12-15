# Mistakes notebook, "Fix my mistakes" and mixed reviews (v1.4.0)

Approved by Leonidas in plain words on 2026-12-15.

## Stored data
`progress.mistakes['ex:<exerciseId>' | 'item:<itemId>'] = { kind, id, added, last, misses, okDay }`
(entries from before 1.4.0 have only `kind, id, added`; they count as missed once).

- Wrong first try anywhere (lesson, review, fix session): `misses + 1`, `last = today`, `okDay` removed.
- Right first try: if `okDay` is empty it becomes today ("right once"); if `okDay` is an earlier day the entry is cleared.
  So a mistake clears only after a right answer on two different days. A right answer on the in-session retry does not count.
- A real exercise used to review an item (`_review`) is filed under the item.
- `misses >= 3` = weak word.

## Sessions
- **Fix my mistakes**: up to 12 entries not already right today, most-missed first. Words come back as a random drill
  (type it, pick meaning, pick Spanish/French, listen); choice exercises get their options reshuffled; a sentence built
  around one word is sometimes asked as a word drill. Counts as the day's review for the catch-up plan.
- **Review** (15): up to 3 waiting mistakes (weak first), then due cards; at least a third come from units before the
  latest unit with a finished lesson. If too few earlier-unit cards are due, the ones not seen for longest are added
  (`_fresh`): a right answer leaves their schedule alone, a wrong one counts as usual.

## Sync
`js/sync.js` records a mistake op whenever an entry is added, changed (e.g. `okDay` set) or removed; the newest op wins.
