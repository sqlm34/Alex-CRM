# The number on Calls

- It shows the calls that came after the owner last looked at the Calls page. Before Dec 29, 2026 it showed every open call back request, old ones too.
- `receptionist_calls_seen` holds one row per CRM user: the start time of the newest call that user has seen. Calls and call backs are not changed, so
  "Call back" on the page keeps its own list and number.
- `GET /api/receptionist/stats` returns `new_calls`; `POST /api/receptionist/calls-seen` `{"call_id": "..."}` marks the newest loaded call as seen.
- The page marks calls only after they have loaded, while it is on screen and somebody touched it in the last 5 minutes. So a CRM left open on a computer does not
  clear the number on the phone.
- Release: `scripts/calls-badge-live-patch.mjs` (server, base Worker 11466be8) first, then `scripts/calls-badge-web-patch.mjs` (site, base main 9f068bb).
- Live since Dec 29, 2026, 7:27 PM (Indianapolis): Worker 5365ce4b, site main 9621ea8.
- Undo: revert 9621ea8 on `main`, then promote Worker 11466be8. The table can stay.
