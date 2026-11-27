#!/usr/bin/env python3
"""Build a v2.40 test HTML from the v2 template + pilot data.

Reads v2/work/template-v2.html, injects:
  - kb/lessons/book/quiz from data/ in this repo
    (unchanged reference content, NOT personal data)
  - deliveries/tickets/servers/netequip/projects/tasks/tasktemplates/
    users/sup from pilot-data/ (fake demo data)
  - Samim fonts (base64) from fonts/ in this repo, decoded from .b64
    on demand — no absolute path outside the repo, no manual step.
Writes v2/work/built-test.html and node --checks its script blocks.

v2.40-M6: this script was the dead UNIFIED-v1 test-build path (it wanted
a template file and seed files that no longer exist, and asserted on
UNIFIED-v1 anchors that are gone). It now builds from the current v2 template
with the current v2.40 anchors. No operator seed is injected here.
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
PILOT = U / 'pilot-data'
SRC_DIR = U.parent / 'data'  # reference data lives in the repo — a fresh build must not depend on an absolute path outside the repo
TPL = WORK / 'template-v2.html'
OUT = WORK / 'built-test.html'


def read_text(p):
    return pathlib.Path(p).read_text(encoding='utf-8')


def read_json_compact(p):
    return json.dumps(json.loads(read_text(p)), ensure_ascii=False, separators=(',', ':'))


def ensure_decoded(path):
    """Decode <path>.b64 -> <path> when the decoded file is missing.
    Fonts and brand assets are committed as .b64 only (see .gitignore)
    and decoded at build time, so a fresh clone builds with no manual
    step."""
    p = pathlib.Path(path)
    if p.is_file():
        return p
    b64 = pathlib.Path(str(p) + '.b64')
    if not b64.is_file():
        raise FileNotFoundError(f'{p} missing and no {b64} to decode')
    p.write_bytes(base64.b64decode(b64.read_bytes()))
    print(f'decoded {b64.name} -> {p.name}')
    return p


def brand_data_uri(path, size, fmt='PNG', quality=82):
    """v2.32-BRAND (item 16): resize an org asset to a small data URI."""
    from PIL import Image
    import io
    im = Image.open(ensure_decoded(path))
    im.thumbnail(size, Image.LANCZOS)
    buf = io.BytesIO()
    if fmt == 'JPEG':
        im = im.convert('RGB')
        im.save(buf, 'JPEG', quality=quality)
        mime = 'image/jpeg'
    else:
        im.save(buf, 'PNG')
        mime = 'image/png'
    return 'data:' + mime + ';base64,' + base64.b64encode(buf.getvalue()).decode()


def main():
    tpl = read_text(TPL)
    assert '__TICKETS_DATA__' in tpl and '__SERVERS_DATA__' in tpl, 'template is not the v2 one'
    assert 'v2.40 • شبکه‌ای' in tpl  # v2.40
    assert "const APP_VERSION = '2.40';" in tpl  # v2.40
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
        '__PROJECTS_DATA__': read_json_compact(PILOT / 'projects.json'),
        '__TASKS_DATA__': read_json_compact(PILOT / 'tasks.json'),
        '__TASKTEMPLATES_DATA__': read_json_compact(PILOT / 'tasktemplates.json'),
        '__ABLAGHS_DATA__': '[]',  # no pilot ابلاغs — empty seed
        '__FONT_REG__': base64.b64encode(ensure_decoded(U.parent / 'fonts' / 'Samim.ttf').read_bytes()).decode(),
        '__FONT_BOLD__': base64.b64encode(ensure_decoded(U.parent / 'fonts' / 'Samim-Bold.ttf').read_bytes()).decode(),
        '__ORG_LOGO_DATA__': brand_data_uri(U / 'assets' / 'org-logo.jpg', (360, 360), 'JPEG'),
        '__ORG_ICON_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (48, 48)),
        '__ORG_FAVICON_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (32, 32)),
        '__ORG_TOUCH_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (180, 180)),
    }
    for ph, val in repl.items():
        assert ph in tpl, f'missing placeholder {ph}'
        assert '</script>' not in val, f'{ph} contains </script>'
        tpl = tpl.replace(ph, val)
    for ph in repl:
        assert ph not in tpl, f'placeholder left: {ph}'

    # ---- pilot seeding: users / supervisor (literal defaults) ----
    # No operator seed: the supervisor creates operators in the UI;
    # nothing else is injected here.
    users = read_json_compact(PILOT / 'users.json')
    sup = read_json_compact(PILOT / 'sup.json')
    a = "const USERS_BASE = []; /*USER-ACCESS-v1: users start empty; no seed. */"
    assert tpl.count(a) == 1, 'USERS_BASE anchor'
    tpl = tpl.replace(a, 'const USERS_BASE = ' + users + '; /*v2.40 test build: pilot users (100, fake) */')
    b = "sup: { salt: null, hash: null, recoveryHash: null },"
    assert tpl.count(b) == 1, 'sup anchor'
    tpl = tpl.replace(b, 'sup: ' + sup + ', /*v2.40 test build: pilot supervisor */')

    OUT.write_text(tpl, encoding='utf-8')
    print(f'built {OUT} bytes={len(tpl.encode("utf-8"))} md5={hashlib.md5(OUT.read_bytes()).hexdigest()}')

    # node --check on EVERY script block
    blocks = re.findall(r'<script[^>]*>(.*?)</script>', tpl, re.S)
    for i, b in enumerate(blocks):
        assert '</script>' not in b, f'script block {i} contains </script>'
        js = WORK / 'built-test-script.js'
        js.write_text(b, encoding='utf-8')
        r = subprocess.run(['node', '--check', str(js)], capture_output=True, text=True)
        if r.returncode != 0:
            print(f'node --check failed on script block {i}:\n{r.stderr}')
            sys.exit(1)
    print(f'node --check OK ({len(blocks)} script blocks)')


if __name__ == '__main__':
    main()
