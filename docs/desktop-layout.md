# The CRM on a computer

Released December 30, 2026: `main` b950c8d (files) and e830b26 (`index.html`), on top of the Calls-open-on-All release. Undo: revert e830b26.

- From 1120 px: the list (Upcoming, History, Clients, Calls) stays on the left and the open order, client, call or new job takes the rest.
  Something is always open: the next visit, the client of the order that was open, the first call. A long order stands in two or three columns.
- From 861 px: every page uses the whole width. Inventory reads like a table, Settings and a client's card have two columns.
- The side menu folds into a column of icons (button beside the logo). The choice is kept in this browser (`alex-crm-side`).
- Up to 860 px nothing changes: `scripts/desktop.browser.mjs phone` compares every screen with the live site to the pixel.
- Code: `src/desktop.css`, `openList` in `src/App.tsx`, `SideToggle` in `src/crmUi.tsx`, the non-modal call in `src/ReceptionistPage.tsx`.

## Release
`main` holds the built site and is not a build of a source branch. Take whatever is live at that moment:

1. `git archive origin/main | tar -x -C <live>`, then `node scripts/desktop-site.mjs <live> <new> desktop-<date>`.
   `scripts/desktop-web-patch.mjs` stops by itself if the live file is not what it expects.
2. Run `scripts/desktop.browser.mjs` on both folders (the workflow `desktop-layout.yml` does it on every push of this branch).
3. Into `main` go only the new `assets/index-desktop-*.js`, `assets/desktop-*.css` and `index.html`. `booking.html` is not touched, so the
   public booking page stays as it is. No Worker or database change, no new Android build.

Undo: revert the commit that changes `index.html`; the previous files stay in `assets/`.
