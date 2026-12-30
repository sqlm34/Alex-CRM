# Calls opens on All

- Before: Calls opened on Call back whenever somebody was waiting for a call. Now it always opens on All; Call back (with its number), Hung up and Sales are one tap away. The back arrow of Emily settings also leads to All. A tapped notification still opens its own call.
- Code: `src/ReceptionistPage.tsx`. Site release: `scripts/calls-all-web-patch.mjs` on the exact live bundle. No server, database or Android change.
- Live since Dec 30, 2026: `main` a568d80 (`assets/index-calls-all-20261230.js`, made from `index-schedule-day-20261230.js`). Undo: `git revert a568d80` on `main` and push.
- Checks: `.github/workflows/calls-all.yml`, at 360, 390, 900, 1280 and 1600 px on invented calls.
