# New CRM look: how it is released

- Branch `main` holds the built site that Hostinger serves. `index.html` loads the CRM.
- `/booking` is served from `booking.html` (rule in `.htaccess`), which still loads the bundle that was
  live before the new look (`index-no-splash-21f1e4527481.js`). The public booking page is therefore
  byte for byte what it was. A later change to the booking page has to update `booking.html` as well.
- Build: `npm run build` with `VITE_GOOGLE_MAPS_API_KEY` and `VITE_NESTWISE_SYNC_UI=true` in
  `.env.production.local` (ignored by git). Copy the new files of `dist/assets` and `dist/index.html`.
- The Android app opens the live site, so it needs no new build for this.
- Undo: revert the release commit on `main`. The old files are all still there.
