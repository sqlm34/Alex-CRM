import { McpError, type McpEnv } from './security'

export function guestConfirmationPage(env: McpEnv) {
  if (!env.TURNSTILE_SITE_KEY) throw new McpError('human_verification_unavailable', 503)
  const nonce = crypto.randomUUID()
  const siteKey = JSON.stringify(env.TURNSTILE_SITE_KEY).replace(/</g, '\\u003c')
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirm appointment | Alex Appliance Repair</title>
<style nonce="${nonce}">body{margin:0;font:16px system-ui;color:#183a3c;background:#f4f9fa}main{max-width:560px;margin:24px auto;padding:24px}dt{font-weight:600;margin-top:12px}dd{margin:4px 0;overflow-wrap:anywhere;white-space:pre-wrap}button{margin-top:16px;padding:12px 16px;background:#154b70;color:#fff;border:0;border-radius:6px;font:inherit}button:disabled{opacity:.5}#challenge{margin-top:24px}#error{color:#92242e}</style>
<main><h1>Alex Appliance Repair</h1><h2>Review your appointment</h2><p id="status" role="status">Loading your request…</p><dl id="details"></dl><div id="challenge"></div><button id="confirm" hidden disabled>Confirm appointment</button><p id="error" role="alert"></p></main>
<script nonce="${nonce}">
const $ = id => document.getElementById(id);
const started = Date.now();
const intent = new URLSearchParams(location.hash.slice(1)).get('intent');
let challenge = '', widget;
async function post(path, data) {
  const response = await fetch('/mcp/confirm/guest/' + path, {
    method: 'POST', credentials: 'omit', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'unavailable');
  return result;
}
function showError(error) {
  const messages = {
    confirmation_not_found: 'This link has expired. Ask the assistant for a new confirmation link.',
    slot_unavailable: 'This arrival window is no longer available. Ask the assistant to check another time.',
    manual_review_required: 'Please call Alex Appliance Repair to finish scheduling.'
  };
  $('error').textContent = messages[error.message] || 'We could not confirm this appointment. Please try again or call Alex Appliance Repair.';
}
function loadVerification() {
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onload = () => turnstile.ready(() => {
    widget = turnstile.render('#challenge', {sitekey:${siteKey}, callback: value => {
      challenge = value;
      $('confirm').disabled = false;
    }, 'expired-callback': () => { challenge = ''; $('confirm').disabled = true; }, 'error-callback': showError});
  });
  script.onerror = () => showError(Error('unavailable'));
  document.head.append(script);
}
async function review() {
  if (!intent) throw Error('confirmation_not_found');
  const d = await post('details', {intent});
  const fields = {Name:d.customer, Phone:d.phone, Address:d.address, 'ZIP code':d.zip,
    Appliance:d.service.appliance, Problem:d.service.issue, Date:d.date, 'Arrival window':d.window};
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
    $('status').textContent = 'Appointment booked. Your confirmation number is ' + saved.bookingId + '.';
    $('confirm').hidden = true;
    $('challenge').hidden = true;
  } catch (error) {
    showError(error);
    challenge = '';
    if (widget !== undefined) turnstile.reset(widget);
  }
};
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
