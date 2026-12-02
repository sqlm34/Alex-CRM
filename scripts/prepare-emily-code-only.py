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

EXPECTED_PREFIX = 'a1a3f970'
BASE = 'https://api.cloudflare.com/client/v4/accounts/e33cd20566f035890048d7a17b42b410/workers/scripts/alex-crm-api'

def patches(source):
    replacements = [
        ('const raw = await limitedBody(request);\n    stage = "signature";',
         'const raw = await limitedBody(request, path2 === "/providers/retell/webhook" ? 1048576 : 65536);\n    stage = "signature";'),
        ("(select count(*)::int from receptionist_callbacks where status='pending') as pending_callbacks",
         "(select count(*)::int from receptionist_callbacks where status='pending' and kind<>'abandoned') as pending_callbacks"),
    ]
    for index, (old, new) in enumerate(replacements):
        if '\r\n' in source:
            old, new = old.replace('\n', '\r\n'), new.replace('\n', '\r\n')
        assert source.count(old) == 1, ('Unexpected live code; stop for review', index,
            source.count(old), source.count(new), len(source),
            source[max(0,source.rfind('stage = "signature"')-150):source.rfind('stage = "signature"')+25])
        source = source.replace(old, new)
    return source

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
    assert {'DATABASE_URL','AI_RECEPTIONIST_ENABLED','RETELL_AGENT_ID','RETELL_WEBHOOK_API_KEY','RETELL_TEST_PHONE',
            'ATTACHMENT_IMAGES','ATTACHMENTS_BUCKET','NESTWISE_RECEIVER'} <= names, 'Live configuration incomplete'
    metadata = {**before['resources']['script_runtime'], 'main_module': 'index.js',
        'bindings': [b for b in bindings if b['type'] not in ('secret_text','secret_key')],
        'keep_bindings': ['secret_text','secret_key'],
        'annotations': {'workers/message': 'Emily webhook 1MiB and consented callback count; live bindings retained'}}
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
        'codeBytes':len(bundle),'activated':False}))

if __name__ == '__main__':
    main()
