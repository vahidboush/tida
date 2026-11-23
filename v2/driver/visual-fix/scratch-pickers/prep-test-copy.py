#!/usr/bin/env python3
"""Test-only prep (NOT the build): apply the pickers patch to a COPY of the
template, then substitute the same pilot-data placeholders build_v2.py
uses, so the scratch file loads standalone in Electron. Never touches
template-v2.html or built-v2.html."""
import base64, hashlib, json, pathlib, re, subprocess, sys
BASE = pathlib.Path('/home/hatch/workspace/kb-app/v2')
SCRATCH = BASE / 'driver/visual-fix/scratch-pickers'
SRC_DIR = pathlib.Path('/home/hatch/workspace/your_files/payegeh-danesh-app')
def read_text(p): return pathlib.Path(p).read_text(encoding='utf-8')
def read_json_compact(p): return json.dumps(json.loads(read_text(p)), ensure_ascii=False, separators=(',', ':'))
patched = SCRATCH / 'template-patched.html'
subprocess.run([sys.executable, str(BASE / 'driver/visual-fix/apply-patches-pickers.py'),
                str(BASE / 'work/template-v2.html'), str(patched)], check=True)
tpl = read_text(patched)
repl = {
  '__KB_DATA__': read_text(SRC_DIR / 'kb-data.json'),
  '__LESSONS_DATA__': read_text(SRC_DIR / 'lessons-data.json'),
  '__BOOK_DATA__': read_text(SRC_DIR / 'book-data.json'),
  '__QUIZ_DATA__': read_text(SRC_DIR / 'quiz-data.json'),
  '__DELIVERIES_DATA__': read_json_compact(BASE / 'pilot-data/deliveries.json'),
  '__TICKETS_DATA__': read_json_compact(BASE / 'pilot-data/tickets.json'),
  '__SERVERS_DATA__': read_json_compact(BASE / 'pilot-data/servers.json'),
  '__NETEQ_DATA__': read_json_compact(BASE / 'pilot-data/netequip.json'),
  '__FONT_REG__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim.ttf','rb').read()).decode(),
  '__FONT_BOLD__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim-Bold.ttf','rb').read()).decode(),
}
for ph, val in repl.items():
    assert ph in tpl, f'missing placeholder {ph}'
    assert '</script>' not in val
    tpl = tpl.replace(ph, val)
for ph in repl: assert ph not in tpl, f'placeholder left: {ph}'
users = read_json_compact(BASE / 'pilot-data/users.json')
sup = read_json_compact(BASE / 'pilot-data/sup.json')
roster = read_json_compact(BASE / 'pilot-data/roster.json')
a = "const USERS_BASE = []; /*USER-ACCESS-v1: users start empty; no seed. */"
assert tpl.count(a) == 1; tpl = tpl.replace(a, 'const USERS_BASE = ' + users + ';')
b = "sup: { salt: null, hash: null, recoveryHash: null },"
assert tpl.count(b) == 1; tpl = tpl.replace(b, 'sup: ' + sup + ',')
c = "roster: [], // [{id, name, salt, hash, mustChange}]"
assert tpl.count(c) == 1; tpl = tpl.replace(c, 'roster: ' + roster + ',')
d = "rosterVersion: 0,"
assert tpl.count(d) == 1; tpl = tpl.replace(d, 'rosterVersion: 1,')
out = SCRATCH / 'built-test.html'
out.write_text(tpl, encoding='utf-8')
print(f'built-test bytes={len(tpl.encode("utf-8"))} md5={hashlib.md5(out.read_bytes()).hexdigest()}')
blocks = re.findall(r'<script[^>]*>(.*?)</script>', tpl, re.S)
js = SCRATCH / 'built-test-script.js'
js.write_text(blocks[-1], encoding='utf-8')
r = subprocess.run(['node', '--check', str(js)], capture_output=True, text=True)
print('node --check rc=', r.returncode)
print(r.stdout); print(r.stderr)
sys.exit(r.returncode)
