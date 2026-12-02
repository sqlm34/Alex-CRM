"""Create an UNDEPLOYED version from the verified live bundle and bindings.

Run inside the existing Cloudflare Builds integration. Never prints credentials,
binding values, transcripts, or customer data. Does not activate a deployment.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import urllib.request
from email.parser import BytesParser
from email.policy import default

EXPECTED_PREFIX = '2ea9283f'
REVIEWED_SOURCE_SHA = 'a0ff346e043f6613bf6dd46840d3c8b07b1eb30201ec07e28c9b245a520631ca'
REVIEWED_MODULE_SHA = '97b9257864d19b35d881870dcecc2ae8d5e28c81dde137f669221054b5af7934'
BASE = 'https://api.cloudflare.com/client/v4/accounts/e33cd20566f035890048d7a17b42b410/workers/scripts/alex-crm-api'

def patches(source):
    source = source.replace('\r\n', '\n')
    assert hashlib.sha256(source.encode()).hexdigest() == REVIEWED_SOURCE_SHA, 'Unreviewed active bundle; stop'
    module = Path('releases/emily-reconciliation-20261202.js').read_text()
    assert hashlib.sha256(module.encode()).hexdigest() == REVIEWED_MODULE_SHA, 'Unreviewed recovery module; stop'
    hook = 'async scheduled(_event, env, ctx) {\n    env = nestwiseEnvironment(env);'
    assert source.count(hook) == 1 and 'EmilyCallRecovery20261202' not in source, 'Unexpected scheduler; stop'
    source = source.replace(hook, hook + '\n    ctx.waitUntil(EmilyCallRecovery20261202.reconcileRetellCalls(getSql(env), env).catch(() => console.error("Receptionist recovery unavailable")));')
    diagnostic = 'lastSignedCallAt: connection?.last_signed_call_at ?? null,'
    assert source.count(diagnostic) == 1, 'Unexpected diagnostics; stop'
    source = source.replace(diagnostic, 'recovery: schema.ready ? await EmilyCallRecovery20261202.reconciliationHealth(sql) : null,\n          ' + diagnostic)
    return source + '\n// Reviewed, isolated Retell lifecycle recovery; no booking or messaging.\n' + module

def main():
    token = os.environ.get('CLOUDFLARE_API_TOKEN')
    assert token, 'Cloudflare Builds API credential required'
    def raw_request(path, method='GET', data=None, content_type='application/json'):
        return urllib.request.urlopen(urllib.request.Request(BASE + path, data=data, method=method,
            headers={'Authorization': 'Bearer ' + token, 'Content-Type': content_type}), timeout=45)
    def request(path, method='GET', data=None, content_type='application/json'):
        with raw_request(path, method, data, content_type) as response:
            result = json.load(response)
        assert result.get('success'), 'Cloudflare request failed'
        return result['result']
    def active():
        versions = request('/deployments')['deployments'][0]['versions']
        assert len(versions) == 1 and versions[0]['percentage'] == 100, 'Split deployment; stop'
        return versions[0]['version_id']
    original_id = active()
    assert original_id.startswith(EXPECTED_PREFIX), 'Concurrent release; stop'
    before = request('/versions/' + original_id)
    with raw_request('/content/v2?version=' + original_id) as response:
        mime = BytesParser(policy=default).parsebytes(('Content-Type: ' + response.headers['Content-Type'] + '\r\n\r\n').encode() + response.read())
        assert response.headers['cf-entrypoint'] == 'index.js', 'Unexpected entrypoint'
    parts = list(mime.iter_parts())
    assert len(parts) == 1, 'Unexpected module count'
    original = parts[0].get_payload(decode=True)
    bundle = patches(original.decode()).encode()
    Path('/tmp/emily-candidate.mjs').write_bytes(bundle)
    subprocess.run(['node', '--check', '/tmp/emily-candidate.mjs'], check=True)
    bindings = before['resources']['bindings']
    names = {b['name'] for b in bindings}
    assert {'DATABASE_URL','RETELL_WEBHOOK_API_KEY','ATTACHMENT_IMAGES','ATTACHMENTS_BUCKET','NESTWISE_RECEIVER'} <= names, ('Live configuration incomplete',sorted(names))
    latest = request('/versions')['items'][0]['id']
    latest_bindings = request('/versions/' + latest)['resources']['bindings']
    secret_metadata = lambda values: sorted([b for b in values if b['type'] in ('secret_text','secret_key')],key=lambda b:b['name'])
    assert secret_metadata(latest_bindings) == secret_metadata(bindings), 'Latest and active secrets differ; stop'
    metadata = {**before['resources']['script_runtime'], 'main_module': 'index.js',
        'bindings': [b for b in bindings if b['type'] not in ('secret_text','secret_key')],
        'keep_bindings': ['secret_text','secret_key'],
        'annotations': {'workers/message': 'Retell lifecycle automatic recovery and health; live bindings retained'}}
    boundary = 'emily-code-only-20261202'
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="metadata"\r\nContent-Type: application/json\r\n\r\n' + json.dumps(metadata) + '\r\n').encode()
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="index.js"; filename="index.js"\r\nContent-Type: application/javascript+module\r\n\r\n').encode() + bundle + f'\r\n--{boundary}--\r\n'.encode()
    assert active() == original_id, 'Concurrent release; stop'
    uploaded = request('/versions', 'POST', body, 'multipart/form-data; boundary=' + boundary)
    candidate = request('/versions/' + uploaded['id'])
    assert sorted(candidate['resources']['bindings'],key=lambda b:b['name']) == sorted(bindings,key=lambda b:b['name']), 'Candidate bindings differ; NOT activated'
    assert candidate['resources']['script_runtime'] == before['resources']['script_runtime'], 'Runtime differs; NOT activated'
    assert candidate['resources']['script']['handlers'] == before['resources']['script']['handlers'], 'Handlers differ; NOT activated'
    assert active() == original_id, 'Active changed; NOT activated'
    print(json.dumps({'candidate':uploaded['id'],'activeUnchanged':original_id,'bindingsVerified':len(bindings),
        'sourceSha256':hashlib.sha256(original).hexdigest(),'candidateSha256':hashlib.sha256(bundle).hexdigest(),
        'codeBytes':len(bundle),'activated':False,'recoveryModuleSha256':REVIEWED_MODULE_SHA}))

if __name__ == '__main__':
    main()
