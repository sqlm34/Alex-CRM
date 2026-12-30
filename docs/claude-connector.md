# Booking through Claude: connector and directory submission

Server address for Claude: `https://alex-crm-api.alexeasyrepair.workers.dev/mcp/claude`. Six tools, no sign-in, Streamable HTTP. Code: `worker/mcp/claude.ts`
(tool texts) and `buildClaudeServer` in `worker/mcp/server.ts`. The backend, calendar, block list, "not a robot" check and Workiz link are the ones ChatGPT uses.
ChatGPT keeps `/mcp` with its eight tools: its published listing depends on that list, so it is not changed here.

Why a separate address: Claude's directory wants a title and hints on every tool, texts that describe the tool and don't instruct Claude, and no tool that
only answers "please call" (`getBookingStatus` and `cancelBooking` need a sign-in, which guests don't have).

An order from Claude has `booking_source_detail='claude_assistant'` and shows as "Claude" in the CRM, statistics, push and email. The Worker widens the
column check by itself on its five-minute schedule (`allowClaudeSource`); until then such an order is saved as `mcp_assistant`.

## Live since Dec 30, 2026, 7:14 AM
Released on the owner's word. Server: Worker 3b281b69 (undo: promote 5365ce4b). Site: `main` 4d462a8, commits c5537bf and 4d462a8 (undo: revert 4d462a8, then c5537bf).
Checked live: `/mcp` eight tools, `/mcp/claude` six with titles, the five reading tools answer, both addresses give the same open times, the CRM shows the same
seven visits, statistics open, client data without a sign-in answers 401. No test booking was made on the live CRM. Steps 1 to 3 below are done; the next patch starts from this base.

## Prepared, not live: own address with the logo, clearer answers (needs the owner's yes)
1. Company site (sqlm34/Alex-Appliance-Repair): `connector-site/`, see its README. New address `https://alex-repair.com/claude`. Undo: revert that commit.
2. Server, base Worker 3b281b69: `node scripts/claude-answers-live-patch.mjs <live-worker.js> <output.js>`. Checking a ZIP code no longer names steps that Claude's list lacks, and
   free times outside the area answer "does not serve this ZIP code". ChatGPT's answers stay as they are. Undo: promote 3b281b69.
3. CRM site: `public/booking-claude.html` with the new address.
4. The owner removes the connector and adds it again by the new address: Claude picks the icon when it is added.
5. Submit with the new address: it can't simply be edited after publication, so it goes first.

## Release (only after the owner's yes)
1. Server, base Worker 5365ce4b: `node scripts/claude-live-patch.mjs <live-worker.js> <output.js>`, then promote. Undo: promote 5365ce4b.
2. Site, base `main` 9621ea8: `node scripts/claude-web-patch.mjs` on `assets/index-calls-badge-20261229.js` under a new file name, `index.html` points to it,
   and copy `public/booking-claude.html` and `public/booking-privacy.html`. Undo: revert the commit.
3. Check `/mcp` still lists eight tools, `/mcp/claude` six, booking page and health answer 200.
4. Add the address as a custom connector in the owner's Claude (with the owner's yes) and call every tool. `createBooking` only gives a link; nothing is booked until the button.
5. Submit.

## Submission, field by field (claude.ai/directory/manage > Submit new > MCP connector)
Checked against Anthropic's pages on Dec 30, 2026.

| Step | Field | Value |
| - | - | - |
| Connection | Server URL | `https://alex-repair.com/claude` after the release above, not `https://alex-crm-api.alexeasyrepair.workers.dev/mcp/claude` (everyone uses the same URL) |
| Tools | | Sync by themselves: 5 read-only, 1 write |
| Listing | Name | Alex Appliance Repair |
| | One-liner | Check service area, fees and open times, and request an appliance repair visit in the Indianapolis area. |
| | Description | see below |
| | Categories | the closest to home services or lifestyle that the form offers |
| | Documentation URL | `https://www.aleksappliancerepair.com/booking-claude.html` |
| | Privacy policy URL | `https://www.aleksappliancerepair.com/booking-privacy.html` |
| | Support contact | alexeasyrepair@gmail.com |
| | Icon | `public/pwa-512.png` (512 x 512) |
| | URL slug (permanent) | `alex-appliance-repair` |
| Use cases | Primary use cases | the three prompts below |
| | Before connecting | Nothing. No account, plan or setup with Alex Appliance Repair is needed. The service address must be in the Indianapolis, Indiana area. |
| | Reads or writes | Both |
| Company | Name, website | Aksenov LLC (Alex Appliance Repair), `https://alex-repair.com` |
| | Primary contact | the owner, alexeasyrepair@gmail.com |
| Authentication | Requirement | No sign-in |
| Data handling | Underlying API | Our own first-party API |
| | Personal health data | No |
| | Sponsored content | No |
| Test & launch | Ran every tool | the owner confirms, after step 4 of the release |
| Compliance | Seven acknowledgments | the owner reads and ticks them |
| Review | Submit | the owner. After approval the listing appears only once **Publish** is pressed |

### Description
Alex Appliance Repair fixes home appliances in Carmel, Fishers, Noblesville, Westfield, Zionsville, McCordsville and the north side of Indianapolis, Indiana. This connector lets you arrange a repair visit from a chat with Claude.

With it, Claude can:
- check whether a ZIP code or street address is in the service area
- list the appliances that are repaired: refrigerators, freezers, ice makers, washers, dryers, dishwashers, ovens and cooktops
- show the diagnostic fee and the kinds of repair that are not offered
- read the open two-hour arrival windows for a day
- prepare an appointment request

You stay in control of the booking. Claude gives you a link to a review page on our server, where you check your name, phone number, address, problem and time. The appointment is saved only when you press Confirm appointment there, and the page shows your booking number. No payment is taken.

No account or sign-in is needed. We receive only the details needed for the visit, not the rest of your chat. The connector can't show, change or cancel existing appointments; for that, call (463) 248-8429.

### Example prompts
1. Does Alex Appliance Repair serve ZIP code 46032, and what does the visit cost?
2. My washer won't drain. What repair times are open next Tuesday at my address in Carmel, Indiana?
3. Book the 9 to 11 AM window for my refrigerator that isn't cooling.

### The seven acknowledgments, and what is true here
- Directory guidelines: tools have titles and hints, texts describe the tools, errors say what to do.
- First-party API: the server is the company's own.
- Financial transactions: none. No payment is taken or moved.
- AI media generation: none.
- Prompt injection: tool texts hold no instructions to Claude and no hidden text.
- Conversation data: only the details of the visit are received; the log holds no customer data.
- Public documentation: the page above, once step 2 is live.
