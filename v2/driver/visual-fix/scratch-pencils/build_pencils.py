#!/usr/bin/env python3
"""Build v2 HTML from the v2 template (template-v2.html) + pilot data.

Reads unified-v1/work/template-patched.html, injects:
  - kb/lessons/book/quiz from ~/workspace/your_files/payegeh-danesh-app/
    (unchanged reference content, NOT personal data)
  - deliveries/tickets/servers/netequip/users/roster/sup from pilot-data/
    (fake, realistic-looking demo data; real seed files are untouched)
  - Samim fonts (base64) like build_v3.py
Writes unified-v1/work/built-test.html and node --checks its script block.
"""
import base64
import hashlib
import json
import pathlib
import re
import subprocess
import sys

U = pathlib.Path(__file__).resolve().parent
WORK = U / 'work'
PILOT = pathlib.Path('/home/hatch/workspace/kb-app/v2/pilot-data')
SRC_DIR = pathlib.Path('/home/hatch/workspace/your_files/payegeh-danesh-app')
TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-pencils/template-pencils.html')
OUT = pathlib.Path('/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-pencils/built-pencils.html')


def read_text(p):
    return pathlib.Path(p).read_text(encoding='utf-8')


def read_json_compact(p):
    return json.dumps(json.loads(read_text(p)), ensure_ascii=False, separators=(',', ':'))


def main():
    tpl = read_text(TPL)
    assert '__TICKETS_DATA__' in tpl and '__SERVERS_DATA__' in tpl, 'template is not the v2 one'
    assert 'v2 • شبکه‌ای' in tpl
    assert 'DEFAULT_OP_PASSWORD' not in tpl, 'shared default password still in template'

    repl = {
        '__KB_DATA__': read_text(SRC_DIR / 'kb-data.json'),
        '__LESSONS_DATA__': read_text(SRC_DIR / 'lessons-data.json'),
        '__BOOK_DATA__': read_text(SRC_DIR / 'book-data.json'),
        '__QUIZ_DATA__': read_text(SRC_DIR / 'quiz-data.json'),
        '__DELIVERIES_DATA__': read_json_compact(PILOT / 'deliveries.json'),
        '__TICKETS_DATA__': read_json_compact(PILOT / 'tickets.json'),
        '__SERVERS_DATA__': read_json_compact(PILOT / 'servers.json'),
        '__NETEQ_DATA__': read_json_compact(PILOT / 'netequip.json'),
        '__FONT_REG__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim.ttf', 'rb').read()).decode(),
        '__FONT_BOLD__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim-Bold.ttf', 'rb').read()).decode(),
    }
    for ph, val in repl.items():
        assert ph in tpl, f'missing placeholder {ph}'
        assert '</script>' not in val, f'{ph} contains </script>'
        tpl = tpl.replace(ph, val)
    for ph in repl:
        assert ph not in tpl, f'placeholder left: {ph}'

    # ---- pilot seeding: users / supervisor / roster (literal defaults) ----
    users = read_json_compact(PILOT / 'users.json')
    sup = read_json_compact(PILOT / 'sup.json')
    roster = read_json_compact(PILOT / 'roster.json')
    a = "const USERS_BASE = []; /*USER-ACCESS-v1: users start empty; no seed. */"
    assert tpl.count(a) == 1, 'USERS_BASE anchor'
    tpl = tpl.replace(a, 'const USERS_BASE = ' + users + '; /*v2: pilot users (100, fake) */')
    b = "sup: { salt: null, hash: null, recoveryHash: null },"
    assert tpl.count(b) == 1, 'sup anchor'
    tpl = tpl.replace(b, 'sup: ' + sup + ', /*v2: pilot supervisor (password 1234) */')
    c = "roster: [], // [{id, name, salt, hash, mustChange}]"
    assert tpl.count(c) == 1, 'roster anchor'
    tpl = tpl.replace(c, 'roster: ' + roster + ', /*v2: pilot roster (31, passwords 1234) */')
    d = "rosterVersion: 0,"
    assert tpl.count(d) == 1, 'rosterVersion anchor'
    tpl = tpl.replace(d, 'rosterVersion: 1,')

    OUT.write_text(tpl, encoding='utf-8')
    print(f'built {OUT} bytes={len(tpl.encode("utf-8"))} md5={hashlib.md5(OUT.read_bytes()).hexdigest()}')

    # node --check on the main script block
    blocks = re.findall(r'<script[^>]*>(.*?)</script>', tpl, re.S)
    js = pathlib.Path('/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-pencils/built-test-script.js')
    js.write_text(blocks[-1], encoding='utf-8')
    r = subprocess.run(['node', '--check', str(js)], capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr)
        sys.exit(1)
    print('node --check OK')


if __name__ == '__main__':
    main()
