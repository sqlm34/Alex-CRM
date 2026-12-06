import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authorizeChooser} from '../worker/mcp/connect.ts';
const config = { issuer:'https://auth.example/', clientId:'public-registered-client', resource:'https://worker.example/mcp', callbacks:['https://chatgpt.com/connector_platform_oauth_redirect','https://chatgpt.com/connector/oauth/exact'] };
const input = () => new URLSearchParams({client_id:config.clientId,redirect_uri:config.callbacks[0],response_type:'code',code_challenge:'A'.repeat(43),code_challenge_method:'S256',state:'KeepOriginalState1234',scope:'openid booking:read',resource:config.resource});
const run = (p, method='GET')=>authorizeChooser(new Request('https://worker.example/mcp/connect?'+p,{method}),config);
test('both choices preserve client, callback, state, resource, scope and PKCE while pinning Auth0 routes',async()=>{
  for(const callback of config.callbacks) {
    const p=input(); p.set('redirect_uri',callback);
    const r=run(p);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('referrer-policy'),'no-referrer');
    assert.match(r.headers.get('cache-control'),/no-store/);
    assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    const links=[...(await r.text()).matchAll(/href="([^"]+)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&')));
    assert.equal(links.length,2);
    assert.deepEqual(links.map(x=>x.searchParams.get('connection')),['sms','Username-Password-Authentication']);
    for(const u of links){assert.equal(u.origin,'https://auth.example'); assert.equal(u.pathname,'/authorize'); assert.equal(u.searchParams.get('prompt'),'login'); for(const [k,v] of p) assert.equal(u.searchParams.get(k),v);}
  }
});
test('rejects unauthorized callbacks, duplicate parameters, alternate client and provider, missing PKCE, or unsolicited login hints',()=>{
  const changes=[['redirect_uri','https://chatgpt.com.evil.example/'],['client_id','other'],['connection','other'],['login_hint','some-user'],['response_type','token'],['code_challenge_method','plain'],['state',''],['code_challenge','too-short'],['scope','openid admin'],['audience','https://other.example/mcp']];
  for(const [k,v] of changes){const p=input();p.set(k,v);assert.equal(run(p).status,400,k);}
  const p=input();p.append('state','newstate');assert.equal(run(p).status,400);
  assert.equal(run(input(),'POST').status,405);
});
