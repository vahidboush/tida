#!/usr/bin/env python3
"""Rebuild scratch-tickets/built-test.html from the template ONLY for testing.

Steps: copy template -> apply apply-patches-tickets.py -> inject the same
placeholders + pilot seeding (users/sup/roster) that build_v2.py injects.
Never touches work/built-v2.html or the template itself.
"""
import base64
import json
import pathlib
import shutil
import subprocess
import sys

V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
SCRATCH = V2 / 'driver/visual-fix/scratch-tickets'
SRC_DIR = pathlib.Path('/home/hatch/workspace/your_files/payegeh-danesh-app')
PILOT = V2 / 'pilot-data'

shutil.copyfile(V2 / 'work/template-v2.html', SCRATCH / 'built-test.html')
r = subprocess.run([sys.executable, str(V2 / 'driver/visual-fix/apply-patches-tickets.py'),
                    str(V2 / 'work/template-v2.html'), str(SCRATCH / 'built-test.html')],
                   capture_output=True, text=True)
print(r.stdout)
if r.returncode != 0:
    print(r.stderr)
    sys.exit(1)

p = SCRATCH / 'built-test.html'
tpl = p.read_text(encoding='utf-8')


def rc(path):
    return json.dumps(json.loads(pathlib.Path(path).read_text(encoding='utf-8')),
                      ensure_ascii=False, separators=(',', ':'))


repl = {
    '__KB_DATA__': (SRC_DIR / 'kb-data.json').read_text(encoding='utf-8'),
    '__LESSONS_DATA__': (SRC_DIR / 'lessons-data.json').read_text(encoding='utf-8'),
    '__BOOK_DATA__': (SRC_DIR / 'book-data.json').read_text(encoding='utf-8'),
    '__QUIZ_DATA__': (SRC_DIR / 'quiz-data.json').read_text(encoding='utf-8'),
    '__DELIVERIES_DATA__': rc(PILOT / 'deliveries.json'),
    '__TICKETS_DATA__': rc(PILOT / 'tickets.json'),
    '__SERVERS_DATA__': rc(PILOT / 'servers.json'),
    '__NETEQ_DATA__': rc(PILOT / 'netequip.json'),
    '__FONT_REG__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim.ttf', 'rb').read()).decode(),
    '__FONT_BOLD__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim-Bold.ttf', 'rb').read()).decode(),
}
for ph, val in repl.items():
    assert ph in tpl, f'missing {ph}'
    assert '</script>' not in val
    tpl = tpl.replace(ph, val)
for ph in repl:
    assert ph not in tpl, ph

# pilot seeding (same anchors as build_v2.py)
a = "const USERS_BASE = []; /*USER-ACCESS-v1: users start empty; no seed. */"
assert tpl.count(a) == 1, 'USERS_BASE anchor'
tpl = tpl.replace(a, 'const USERS_BASE = ' + rc(PILOT / 'users.json') + '; /*v2: pilot users (100, fake) */')
b = "sup: { salt: null, hash: null, recoveryHash: null },"
assert tpl.count(b) == 1, 'sup anchor'
tpl = tpl.replace(b, 'sup: ' + rc(PILOT / 'sup.json') + ', /*v2: pilot supervisor (password 1234) */')
c = "roster: [], // [{id, name, salt, hash, mustChange}]"
assert tpl.count(c) == 1, 'roster anchor'
tpl = tpl.replace(c, 'roster: ' + rc(PILOT / 'roster.json') + ', /*v2: pilot roster (31, passwords 1234) */')
d = "rosterVersion: 0,"
assert tpl.count(d) == 1, 'rosterVersion anchor'
tpl = tpl.replace(d, 'rosterVersion: 1,')

p.write_text(tpl, encoding='utf-8')
print(f'rebuilt {p} chars={len(tpl)}')
