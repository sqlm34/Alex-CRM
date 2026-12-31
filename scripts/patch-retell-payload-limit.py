"""Raise the Retell request size limit in the LIVE CRM Worker bundle.

Use on Alex's computer (ALEX-and-IRINA), next to scripts/crm-code-release.py:
  1) python scripts/crm-code-release.py --expected-version <ACTIVE_VERSION_ID>
     (dry run: saves the live code to artifacts/worker-before.js)
  2) python patch_live_bundle.py
     (writes artifacts/worker-after.js; changes only the default size limit of limitedBody)
  3) python scripts/crm-code-release.py --expected-version <ACTIVE_VERSION_ID> --bundle artifacts/worker-after.js --apply --message "Retell: allow tool/webhook bodies up to 1 MB (long calls got 413)"
Rollback: the release script prints the old version id; redeploy it.
"""
import re
from pathlib import Path

src = Path('artifacts/worker-before.js').read_text(encoding='utf-8')
# limitedBody(request, limit = 65536) -> the default is used only by the Retell tool/webhook route;
# explicit calls (1024 for small API bodies, 65536 for settings) keep their own limits.
pattern = re.compile(r'(async function limitedBody\(\s*\w+(?:\s*:\s*\w+)?\s*,\s*\w+\s*=\s*)65536(\s*\))')
matches = pattern.findall(src)
assert len(matches) == 1, f'expected exactly one limitedBody default, found {len(matches)}; review by hand'
out = pattern.sub(r'\g<1>1048576\g<2>', src)
assert out.count('1048576') == src.count('1048576') + 1
Path('artifacts/worker-after.js').write_text(out, encoding='utf-8')
print('OK: limitedBody default 65536 -> 1048576 (1 MB). Wrote artifacts/worker-after.js')
