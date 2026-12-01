const known = new Set(['client_id', 'redirect_uri', 'response_type', 'response_mode', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource', 'audience', 'nonce', 'prompt']);
const scopes = new Set(['openid', 'profile', 'email', 'phone', 'offline_access', 'name', 'given_name', 'family_name', 'nickname', 'email_verified', 'picture', 'created_at', 'identities', 'address', 'booking:read', 'booking:create', 'booking:cancel']);
const securityHeaders = {
  'cache-control': 'no-store, max-age=0',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};
const escape = (s: string) => s.replace(/[&<>"']/g, c => (({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }) as Record<string,string>)[c]);
export function authorizeChooser(request: Request, config: { issuer: string; clientId: string; resource: string; callbacks: string[] }): Response {
  const respond = (body: string, status: number, type='text/plain; charset=utf-8') => new Response(body,{status,headers:{...securityHeaders,'content-type':type}});
  if (request.method !== 'GET') return respond('Method not allowed.', 405);
  const incoming = new URL(request.url);
  if (incoming.search.length > 5000) return respond('Invalid sign-in request. Return to ChatGPT and try again.', 400);
  const p = incoming.searchParams;
  const keys = [...p.keys()];
  const state = p.get('state') || '';
  const challenge = p.get('code_challenge') || '';
  const nonce = p.get('nonce');
  const scope = p.get('scope');
  const mode = p.get('response_mode');
  const prompt = p.get('prompt');
  if (keys.some(k => !known.has(k)) || new Set(keys).size !== keys.length
      || p.get('client_id') !== config.clientId || !config.callbacks.includes(p.get('redirect_uri') || '')
      || p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256'
      || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !/^[\x21-\x7e]{16,4096}$/.test(state)
      || (mode !== null && mode !== 'query') || (prompt !== null && prompt !== 'login')
      || (nonce !== null && !/^[\x21-\x7e]{1,512}$/.test(nonce))
      || (scope !== null && scope.split(/ +/).some(s => !scopes.has(s)))
      || ['resource','audience'].some(k => p.has(k) && p.get(k) !== config.resource)) {
    return respond('Invalid sign-in request. Return to ChatGPT and try again.', 400);
  }
  const issuer = new URL(config.issuer);
  if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || issuer.hash || issuer.pathname !== '/') {
    return respond('Sign-in is unavailable.', 503);
  }
  const build = (connection: 'sms' | 'Username-Password-Authentication') => {
    const target = new URL('/authorize',issuer);
    target.search = p.toString();
    target.searchParams.set('audience',config.resource);
    target.searchParams.set('prompt','login');
    target.searchParams.set('connection',connection);
    return escape(target.href);
  };
  return respond('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Alex Appliance Repair</title><main><h1>Connect Alex Appliance Repair</h1><p>Customers: sign in with your phone number. You will receive a one-time code by text.</p><p><a href="'+build('sms')+'">Continue with phone (SMS)</a></p><hr><p><a href="'+build('Username-Password-Authentication')+'">OpenAI reviewer sign-in</a></p></main></html>',200,'text/html; charset=utf-8');
}
