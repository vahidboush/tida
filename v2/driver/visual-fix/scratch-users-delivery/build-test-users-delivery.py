#!/usr/bin/env python3
"""Scratch-only replica of ~/workspace/kb-app/v2/build_v2.py for the
users-delivery card: reads scratch-users-delivery/patched-template.html,
injects pilot data + fonts exactly like build_v2.py, writes
scratch-users-delivery/built-test.html, and node --checks the last
<script> block (js written to scratch-users-delivery/built-test-script.js).
Never touches work/built-v2.html or work/built-test-script.js."""
import base64
import hashlib
import json
import pathlib
import re
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = V2 / 'work'
PILOT = V2 / 'pilot-data'
SRC_DIR = pathlib.Path('/home/hatch/workspace/your_files/payegeh-danesh-app')


def read_text(p):
    return pathlib.Path(p).read_text(encoding='utf-8')


def read_json_compact(p):
    return json.dumps(json.loads(read_text(p)), ensure_ascii=False, separators=(',', ':'))


def main():
    tpl = read_text(HERE / 'patched-template.html')
    assert '__TICKETS_DATA__' in tpl and '__SERVERS_DATA__' in tpl
    assert 'v2 • شبکه‌ای' in tpl
    assert 'DEFAULT_OP_PASSWORD' not in tpl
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
    out = HERE / 'built-test.html'
    out.write_text(tpl, encoding='utf-8')
    print(f'built {out} bytes={len(tpl.encode("utf-8"))} md5={hashlib.md5(out.read_bytes()).hexdigest()}')
    blocks = re.findall(r'<script[^>]*>(.*?)</script>', tpl, re.S)
    js = HERE / 'built-test-script.js'
    js.write_text(blocks[-1], encoding='utf-8')
    r = subprocess.run(['node', '--check', str(js)], capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr)
        sys.exit(1)
    print('node --check OK')


if __name__ == '__main__':
    main()
