# -*- coding: utf-8 -*-
"""Scratch-only test helper (NOT part of the deliverable patch).

Fills the __*_DATA__ / __FONT_*__ placeholders of the patched scratch copy
with the same pilot data build_v2.py would inject, so the scratch file can
be opened in Electron for a visual check. It NEVER runs build_v2.py and
never touches work/built-v2.html or the template — only
driver/visual-fix/scratch-neteq-servers/built-test.html.
"""
import base64
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
V2 = HERE.parents[2]
PILOT = V2 / 'pilot-data'
SRC_DIR = pathlib.Path('/home/hatch/workspace/your_files/payegeh-danesh-app')
OUT = HERE / 'built-test.html'


def read_text(p):
    return pathlib.Path(p).read_text(encoding='utf-8')


def read_json_compact(p):
    return json.dumps(json.loads(read_text(p)), ensure_ascii=False, separators=(',', ':'))


def main():
    tpl = read_text(OUT)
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
    OUT.write_text(tpl, encoding='utf-8')
    print(f'injected pilot data into {OUT} bytes={len(tpl.encode("utf-8"))}')


if __name__ == '__main__':
    main()
