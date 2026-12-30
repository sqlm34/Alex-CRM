# The marked date in the schedule follows the scroll

- Before, the date strip only knew the last date that was tapped. Now the schedule tells it which day is under the strip.
- Code: `viewedDay` in `src/App.tsx` and the second effect of `ScheduleTimeline`. It only marks the date and never moves the list. While a tapped
  date is being scrolled to, the days on the way are not marked; the wheel or a finger ends that wait.
- Site release: `scripts/schedule-day-web-patch.mjs` puts the same change into the exact live bundle. No server, database or Android change.
- Live since Dec 30, 2026: `main` e0fbb14 (`assets/index-schedule-day-20261230.js`, made from `index-hide-tests-20261230.js`).
  Undo: `git revert e0fbb14` on `main` and push; the previous file is still in `assets/`.
- Checks: `.github/workflows/schedule-day.yml` walks the schedule at 360, 390, 900, 1280 and 1600 px on invented orders.
