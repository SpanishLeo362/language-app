# Motivation and finish (v1.10.0)

Code: `js/motivate.js` (hooks in `js/app.js`: Learn tab strip, Progress tab cards, `finishSession`, Settings, `boot`).

## What it adds
- **Progress map** (Progress tab → Open). One road per book (`source.bookId`) of the current course; each unit shows lessons done (ring), done (green tick) or mastered (gold trophy, from the unit-test result). Pins: *You are here* (unit of the next lesson), *Plan says here today* (from the catch-up plan's start, start count and date, same formula as `js/plan.js`), *Target by …*. Head line: behind / ahead / on the plan. Chart: lessons finished for the first time per Monday–Sunday week (8 weeks) against the weekly pace the target needs. The language buttons switch the course, as the plan card does.
- **Weekly score**: XP Monday–Sunday against the best earlier week and last week; 10-week chart with the best week as a dashed line. Finishing a session that lifts this week above the best shows "New personal best week!".
- **Achievements**: 34 badges (list `A` in `js/motivate.js`; ids are stored, never rename). Worked out from synced progress; earned ones are kept as `S.P.cards['ach:<id>'] = { earned, last }` so they sync. Anything already earned is awarded at the first start of 1.10.0 with that day's date.
- **Welcome tour** (4 screens) for a new install (no progress, no packs); existing users see a one-time "What's new" screen instead. Replay in Settings → App. Seen flag per device: localStorage `hablo-tour`.
- **Streak freezes**: maximum raised from 2 to 3 (`MAX_FREEZES`, also used by sync). Learn tab shows days to the next freeze and, the day after a freeze was used, a note (dismiss per day: localStorage `hablo-freeze-note`).
- **Sound and vibration**: new sounds for personal best, badge, level up, freeze earned; phone vibration on right (short), wrong (double), finish and celebrations. Vibration switch per device in Settings → Speech (localStorage `hablo-vibrate`); sound switch unchanged (synced).

## Testing
Headless Playwright, phone (412×900, touch) and laptop (1280×860), with Spanish Libro 1 + 3.1/3.2 and French 1.1/1.2 packs and both test files imported, fabricated 40-day history, catch-up targets, a frozen yesterday and one passed unit test. Checks: tour for new install, what's new for existing user, retroactive badges, freeze note, week strip, map pins and ahead/behind line in both languages, personal-best and new-badge cards after a lesson, vibration calls, Settings switches, dark mode, no page errors.

## Next
Step 2, hands-free car mode, is planned as v1.11.0 (approved with this step, built after he has used 1.10.0).
