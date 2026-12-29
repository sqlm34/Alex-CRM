import { McpError, type McpEnv } from './security'

export function guestConfirmationPage(env: McpEnv) {
  if (!env.TURNSTILE_SITE_KEY) throw new McpError('human_verification_unavailable', 503)
  const nonce = crypto.randomUUID()
  const siteKey = JSON.stringify(env.TURNSTILE_SITE_KEY).replace(/</g, '\\u003c')
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirm appointment | Alex Appliance Repair</title>
<style nonce="${nonce}">body{margin:0;font:16px system-ui;color:#183a3c;background:#f4f9fa}main{max-width:560px;margin:24px auto;padding:24px}dt{font-weight:600;margin-top:12px}dd{margin:4px 0;overflow-wrap:anywhere;white-space:pre-wrap}button{margin-top:16px;padding:12px 16px;background:#154b70;color:#fff;border:0;border-radius:6px;font:inherit}button:disabled{opacity:.5}#challenge{margin-top:24px}#error{color:#92242e}a{color:#154b70}footer{margin-top:32px;padding-top:16px;border-top:1px solid #cfdde0;font-size:14px}</style>
<main><h1>Alex Appliance Repair</h1><h2 id="title">Review your appointment</h2><p id="status" role="status">Loading your request…</p><dl id="details"></dl><div id="challenge"></div><button id="confirm" hidden disabled>Confirm appointment</button><button id="calendar" hidden>Add to calendar</button><p id="error" role="alert"></p>
<footer><p id="fee" hidden></p><p id="call">Questions or changes? Please call Alex Appliance Repair.</p><p><a href="https://aleksappliancerepair.com/booking-terms.html" target="_blank" rel="noopener">Booking terms</a> · <a href="https://aleksappliancerepair.com/booking-privacy.html" target="_blank" rel="noopener">Privacy policy</a></p></footer></main>
<script nonce="${nonce}">
const $ = id => document.getElementById(id);
const started = Date.now();
const intent = new URLSearchParams(location.hash.slice(1)).get('intent');
let challenge = '', widget, visit, phone = '';
async function post(path, data) {
  const response = await fetch('/mcp/confirm/guest/' + path, {
    method: 'POST', credentials: 'omit', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'unavailable');
  return result;
}
const callUs = () => 'call Alex Appliance Repair' + (phone ? ' at ' + phone : '');
const readableDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone:'UTC', weekday:'long', month:'long', day:'numeric', year:'numeric'});
function showCall() {
  if (!phone) return;
  const link = document.createElement('a');
  link.href = 'tel:+1' + phone.replace(/[^0-9]/g, ''); link.textContent = phone;
  $('call').replaceChildren('Questions or changes? Call ', link, '.');
}
// Indianapolis wall time to UTC, so the calendar entry is right in every time zone.
function utc(date, time) {
  const parts = time.trim().split(/[: ]/), hour = Number(parts[0]) % 12 + (parts[2] === 'PM' ? 12 : 0);
  const wall = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), hour, Number(parts[1]));
  const seen = new Date(new Date(wall).toLocaleString('en-US', {timeZone:'America/Indiana/Indianapolis', hourCycle:'h23'}) + ' UTC').getTime();
  return new Date(wall + wall - seen).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
}
function saveCalendar() {
  const [from, to] = visit.window.split(' - ');
  const text = value => String(value).replace(/[\\\\,;]/g, ' ').replace(/\\s+/g, ' ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Alex Appliance Repair//Booking//EN', 'BEGIN:VEVENT', 'UID:' + visit.bookingId + '@aleksappliancerepair.com',
    'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', 'DTSTART:' + utc(visit.date, from), 'DTEND:' + utc(visit.date, to),
    'SUMMARY:Alex Appliance Repair visit', 'LOCATION:' + text(visit.address), 'DESCRIPTION:Booking ' + visit.bookingId + '. To change or cancel ' + callUs() + '.', 'END:VEVENT', 'END:VCALENDAR'];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\\r\\n')], {type:'text/calendar'})); link.download = 'alex-appliance-repair.ics';
  document.body.append(link); link.click(); link.remove();
}
function showError(error) {
  const messages = {
    confirmation_not_found: 'This link has expired. Ask the assistant for a new confirmation link.',
    slot_unavailable: 'This arrival window is no longer available. Ask the assistant to check another time.',
    manual_review_required: 'Please ' + callUs() + ' to finish scheduling.'
  };
  $('error').textContent = messages[error.message] || 'We could not confirm this appointment. Please try again or ' + callUs() + '.';
}
let reported = false;
function checkFailed() {
  showError(Error('unavailable'));
  if (!reported) { reported = true; post('problem', {intent}).catch(() => {}); }
}
function loadVerification() {
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  // The library's ready() throws for a script added from code, and then the button never wakes up. Render directly.
  script.onload = () => {
    try {
      widget = turnstile.render('#challenge', {sitekey:${siteKey}, callback: value => {
        challenge = value;
        $('confirm').disabled = false;
      }, 'expired-callback': () => { challenge = ''; $('confirm').disabled = true; }, 'error-callback': checkFailed});
    } catch { checkFailed(); }
  };
  script.onerror = checkFailed;
  document.head.append(script);
}
async function review() {
  if (!intent) throw Error('confirmation_not_found');
  const d = await post('details', {intent});
  visit = d; phone = d.contactPhone || ''; showCall();
  if (d.diagnosticFee) { $('fee').textContent = (/fee/i.test(d.diagnosticFee) ? '' : 'Diagnostic fee: ') + d.diagnosticFee; $('fee').hidden = false; }
  const fields = {Name:d.customer, Phone:d.phone, Address:d.address, 'ZIP code':d.zip,
    Appliance:d.service.appliance, Problem:d.service.issue, Date:readableDate(d.date), 'Arrival window':d.window + ' (Indianapolis time)'};
  for (const [label, value] of Object.entries(fields)) {
    const term = document.createElement('dt'), detail = document.createElement('dd');
    term.textContent = label; detail.textContent = value; $('details').append(term, detail);
  }
  $('status').textContent = 'Your appointment is not booked yet.';
  $('confirm').hidden = false;
  loadVerification();
}
$('confirm').onclick = async () => {
  if (!challenge) return;
  $('confirm').disabled = true;
  $('error').textContent = '';
  try {
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 4100 - (Date.now() - started))));
    let device = localStorage.getItem('mcp-device');
    if (!device) { device = 'mcp-' + crypto.randomUUID(); localStorage.setItem('mcp-device', device); }
    const saved = await post('finish', {intent, device_id:device, started_at:started, turnstile_token:challenge, website:''});
    if (!saved.confirmed || !saved.bookingId) throw Error('unavailable');
    $('status').textContent = 'Your confirmation number is ' + saved.bookingId + '. Please save it: no email or text message is sent. To change or cancel, ' + callUs() + '.';
    visit.bookingId = saved.bookingId;
    $('title').textContent = 'Appointment booked';
    $('calendar').hidden = false;
    window.scrollTo(0, 0); // the button is at the bottom, the booking number at the top
    $('confirm').hidden = true;
    $('challenge').hidden = true;
  } catch (error) {
    showError(error);
    challenge = '';
    if (widget !== undefined) turnstile.reset(widget);
  }
};
$('calendar').onclick = saveCalendar;
review().catch(error => { $('status').textContent = ''; showError(error); });
</script></html>`
  return new Response(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; style-src 'nonce-${nonce}'; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
  } })
}
