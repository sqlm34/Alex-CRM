# Retell requests up to 1 MB (Emily HTTP 413 fix) — released Jan 1, 2027

Why: Retell posts the whole call (with the growing transcript) on every tool call.
Long calls went over 64 KB and createBooking / requestCallback failed with
HTTP 413 "Payload too large" (Dec 31, 5:20 PM call, not booked).

Released in the Cloudflare dashboard quick editor on Worker alex-crm-api,
on top of the live version ada7142f (invoice release). Only number changes,
bindings/secrets and runtime unchanged (71 bindings, compared by API):

1. live bundle, worker/receptionist/routes.ts, Retell route:
   `limitedBody(request, path === "/providers/retell/webhook" ? 1048576 : 65536)`
   -> `... ? 1048576 : 1048576)`  (tool calls now 1 MB like the webhook)
2. worker/receptionist/retell.ts `limitedBody(request, limit = 65536)` -> `1048576`
3. second copy in the bundle: `var RETELL_TOOL_BODY_LIMIT = 65536;` -> `1048576`

Versions: 66d033de (changes 2+3), then 3a4a2851 (change 1) = LIVE, 100%.
Undo: Cloudflare > alex-crm-api > Deployments > roll back to ada7142f.
Explicit small limits (settings 65536, 1024, 2048) untouched.

Checked on live after release (unsigned requests, nothing booked):
tool call 10 B / 100 KB / 900 KB -> 401 Invalid signature (size passes, signature still required);
2 MB -> 413; webhook 150 KB -> 401; /api/jobs without login -> 401; /api/health -> 200.

Note: the live routes.ts is newer than branch `source` (webhook already had 1 MB there);
the source change on this branch covers retell.ts only.
