#!/usr/bin/env python3
"""Build v2 HTML from the v2 template (template-v2.html) + pilot data.

Reads work/template-v2.html, injects:
  - kb/lessons/book/quiz from data/ in this repo
    (unchanged reference content, NOT personal data)
  - deliveries/tickets/servers/netequip/users/sup from pilot-data/
    (fake, realistic-looking demo data; real seed files are untouched)
  - Samim fonts (base64) like build_v3.py
Writes work/built-v2.html (or built-v2-clean.html with --clean) and node --checks all 3 script blocks.
"""
import base64
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile

U = pathlib.Path(__file__).resolve().parent
WORK = U / 'work'
PILOT = U / 'pilot-data'
SRC_DIR = U.parent / 'data'  # v2.40-QUIZ-FIX: reference data lives in the repo — a fresh build must not depend on an absolute path outside the repo
TPL = WORK / 'template-v2.html'
OUT = WORK / 'built-v2.html'
# v2.4.4: esbuild for JS/CSS minify — durable install under ~/workspace
# (never /tmp: tmpfs is wiped). Overridable with ESBUILD_BIN.
ESBUILD = pathlib.Path(os.environ.get(
    'ESBUILD_BIN',
    str(U.parent.parent / 'tools' / 'esbuild' / 'node_modules' / '.bin' / 'esbuild')))


def esbuild_minify(code, loader):
    """Minify one JS/CSS block with esbuild. Fail-loud: a missing binary
    or a non-zero exit aborts the build (never silently ship unminified).
    JS uses --minify-whitespace --minify-syntax WITHOUT identifier
    mangling (cross-block references + inline handlers call functions by
    name); --charset=utf8 is required — the default escapes non-ASCII as
    \\uXXXX and made the Persian-heavy main script 20% bigger."""
    if not ESBUILD.is_file():
        print(f'esbuild not found at {ESBUILD} — install it under ~/workspace/tools/esbuild (npm install esbuild)')
        sys.exit(1)
    args = [str(ESBUILD), '--loader=' + loader, '--charset=utf8']
    if loader == 'js':
        args += ['--minify-whitespace', '--minify-syntax']
    else:
        args += ['--minify']
    r = subprocess.run(args, input=code.encode('utf-8'), capture_output=True)
    if r.returncode != 0:
        print(f'esbuild failed ({loader}):\n{r.stderr.decode("utf-8", "replace")[:2000]}')
        sys.exit(1)
    return r.stdout.decode('utf-8')


def read_text(p):
    """خواندن فایل متنی با UTF-8. / Reads a text file as UTF-8."""
    return pathlib.Path(p).read_text(encoding='utf-8')


def ensure_decoded(path):
    """Decode <path>.b64 -> <path> when the decoded file is missing.
    Fonts and brand assets are committed as .b64 only (see .gitignore)
    and decoded at build time, so a fresh clone builds with no manual
    step and no absolute path outside the repo is ever needed."""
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
    """v2.32-BRAND (item 16): resize an org asset to a small data URI.
    The login logo (1536x408 JPEG) becomes ~360px wide; the icon
    (512x512 PNG, 143KB) becomes 48px (header), 32px (favicon) or 180px
    (apple-touch). The full files are never inlined."""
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


def read_json_compact(p):
    """خواندن JSON و برگرداندن نسخه فشرده (بدون فاصله). / Reads JSON and returns a compact (no-space) version."""
    return json.dumps(json.loads(read_text(p)), ensure_ascii=False, separators=(',', ':'))


def main():
    """ساخت built-v2.html از قالب + دیتای پایلوت و node --check روی هر ۳ بلاک اسکریپت. / Builds built-v2.html from the template + pilot data and node --checks all 3 script blocks.
    --clean: نسخه تمیز بدون دیتای نمایشی پایلوت (برای استقرار واقعی با ورود دستی دیتا) — خروجی built-v2-clean.html. / --clean: clean build without pilot demo data (for real deployment with manual data entry) — output built-v2-clean.html.
    """
    clean = '--clean' in sys.argv
    if clean:
        print('clean build: pilot demo data SKIPPED (users/servers/deliveries/tickets/netequip/projects/tasks/sup stay empty)')
    tpl = read_text(TPL)
    if clean:
        # v2.40-SCRUB: the clean build is for real deployment with manual
        # data entry, so it must carry NO personal names. The units data
        # lives in the template itself (not a placeholder), so blank the
        # supervisor fields here — fields stay present but empty, the org
        # view keeps working and shows "راهبر ندارد". The seed files are
        # untouched: the pilot/full build keeps all 6 supervisors.
        tpl, n_sup = re.subn(r"sup: '[^']*'", "sup: ''", tpl)
        tpl, n_supid = re.subn(r"supId: '[^']*'", "supId: ''", tpl)
        assert n_sup == 6 and n_supid == 6, f'clean scrub expected 6 sup + 6 supId, got {n_sup} + {n_supid}'
        print(f'clean scrub: blanked {n_sup} sup + {n_supid} supId values (no personal names)')
    assert '__TICKETS_DATA__' in tpl and '__SERVERS_DATA__' in tpl, 'template is not the v2 one'
    assert 'v2.43 • شبکه‌ای' in tpl  # v2.40
    assert "const APP_VERSION = '2.43';" in tpl  # v2.40 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).
    assert 'DEFAULT_OP_PASSWORD' not in tpl, 'shared default password still in template'

    repl = {
        '__KB_DATA__': read_text(SRC_DIR / 'kb-data.json'),
        '__LESSONS_DATA__': read_text(SRC_DIR / 'lessons-data.json'),
        '__BOOK_DATA__': read_text(SRC_DIR / 'book-data.json'),
        '__QUIZ_DATA__': read_text(SRC_DIR / 'quiz-data.json'),
        '__DELIVERIES_DATA__': '[]' if clean else read_json_compact(PILOT / 'deliveries.json'),
        '__TICKETS_DATA__': '[]' if clean else read_json_compact(PILOT / 'tickets.json'),
        '__SERVERS_DATA__': '[]' if clean else read_json_compact(PILOT / 'servers.json'),
        '__NETEQ_DATA__': '[]' if clean else read_json_compact(PILOT / 'netequip.json'),
        '__PROJECTS_DATA__': '[]' if clean else read_json_compact(PILOT / 'projects.json'),  # v2.3: Mizito
        '__TASKS_DATA__': '[]' if clean else read_json_compact(PILOT / 'tasks.json'),  # v2.3: Mizito
        '__TASKTEMPLATES_DATA__': '[]' if clean else read_json_compact(PILOT / 'tasktemplates.json'),  # v2.4: Mizito — task templates
        '__ABLAGHS_DATA__': '[]',  # v2.7: no pilot ابلاغs — empty seed
        '__FONT_REG__': base64.b64encode(ensure_decoded(U.parent / 'fonts' / 'Samim.ttf').read_bytes()).decode(),  # v2.40-M4: repo fonts, decoded from .b64 on demand
        '__FONT_BOLD__': base64.b64encode(ensure_decoded(U.parent / 'fonts' / 'Samim-Bold.ttf').read_bytes()).decode(),
        '__ORG_LOGO_DATA__': brand_data_uri(U / 'assets' / 'org-logo.jpg', (360, 360), 'JPEG'),  # v2.32-BRAND (item 16): login-page logo
        '__ORG_ICON_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (48, 48)),  # v2.32-BRAND: header icon
        '__ORG_FAVICON_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (32, 32)),  # v2.32-BRAND: favicon
        '__ORG_TOUCH_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (180, 180)),  # v2.32-BRAND: apple-touch-icon
    }
    for ph, val in repl.items():
        assert ph in tpl, f'missing placeholder {ph}'
        assert '</script>' not in val, f'{ph} contains </script>'
        tpl = tpl.replace(ph, val)
    for ph in repl:
        assert ph not in tpl, f'placeholder left: {ph}'
    # v2.32-BRAND: the full 143KB org icon must never be inlined whole —
    # only the small resized versions above go into the HTML.
    _full_icon_b64 = base64.b64encode(ensure_decoded(U / 'assets' / 'org-icon.png').read_bytes()).decode()
    assert _full_icon_b64[:200] not in tpl, 'full org icon inlined!'

    # ---- pilot seeding: users / supervisor (literal defaults) ----
    # --clean: skip all three replacements — the template defaults stay
    # (USERS_BASE=[], sup nulls, roster=[], rosterVersion 0) so a fresh
    # install starts truly empty; the first-run bootstrap creates the
    # supervisor account and the supervisor creates real operators.
    if not clean:
        users = read_json_compact(PILOT / 'users.json')
        sup = read_json_compact(PILOT / 'sup.json')
        a = "const USERS_BASE = []; /*USER-ACCESS-v1: users start empty; no seed. */"
        assert tpl.count(a) == 1, 'USERS_BASE anchor'
        tpl = tpl.replace(a, 'const USERS_BASE = ' + users + '; /*v2: pilot users (100, fake) */')
        b = "sup: { salt: null, hash: null, recoveryHash: null },"
        assert tpl.count(b) == 1, 'sup anchor'
        tpl = tpl.replace(b, 'sup: ' + sup + ', /*v2: pilot supervisor (password 1234) */')

    # ---- v2.4.4: minify JS/CSS with esbuild (after data injection,
    # so the measured sizes are the shipped ones). The script blocks are
    # extracted FIRST and replaced by placeholders: the app's JS strings
    # contain literal <style>...</style> fragments (print/transfer HTML
    # in template literals), and a naive CSS regex would "minify" those
    # and corrupt the JS (caught by node --check: a </style> inside a JS
    # string was treated as a real style element). ----
    size_before = len(tpl.encode('utf-8'))
    scripts = []

    def _take_js(m):
        scripts.append((m.group(1), m.group(2), m.group(3)))
        return f'\x00SCRIPT{len(scripts) - 1}\x00'

    tpl = re.sub(r'(<script[^>]*>)(.*?)(</script>)', _take_js, tpl, flags=re.S)

    def _min_css(m):
        inner = m.group(2)
        out = esbuild_minify(inner, 'css')
        print(f'  minify css: {len(inner.encode("utf-8"))} -> {len(out.encode("utf-8"))} bytes')
        return m.group(1) + out + m.group(3)

    tpl = re.sub(r'(<style[^>]*>)(.*?)(</style>)', _min_css, tpl, flags=re.S)

    for i, (open_tag, code, close_tag) in enumerate(scripts):
        out = esbuild_minify(code, 'js')
        assert '</script>' not in out, 'minified script contains </script>'
        print(f'  minify js: {len(code.encode("utf-8"))} -> {len(out.encode("utf-8"))} bytes')
        token = f'\x00SCRIPT{i}\x00'
        assert tpl.count(token) == 1, f'script placeholder {i} lost'
        tpl = tpl.replace(token, open_tag + out + close_tag, 1)
    print(f'minify total: {size_before} -> {len(tpl.encode("utf-8"))} bytes')

    out_path = WORK / 'built-v2-clean.html' if clean else OUT
    out_path.write_text(tpl, encoding='utf-8')
    print(f'built {out_path} bytes={len(tpl.encode("utf-8"))} md5={hashlib.md5(out_path.read_bytes()).hexdigest()}')

    # node --check on EVERY script block after minify (was: only the last)
    # v2.43-TESTSCRIPT: built-test-script.js holds the LAST script block of
    # the STANDARD build only. Before this fix the clean build overwrote it
    # with the clean variant (DELIVERIES_BASE=[]), so the committed file
    # depended on which build ran last (std md5 5b62332f… vs clean a6b04442…)
    # and a fresh rebuild did not reproduce it. In clean mode the check now
    # uses a throwaway temp file and leaves built-test-script.js untouched.
    blocks = re.findall(r'<script[^>]*>(.*?)</script>', tpl, re.S)
    check_js = WORK / 'built-test-script.js' if not clean else pathlib.Path(tempfile.mkstemp(suffix='-check.js')[1])
    for i, b in enumerate(blocks):
        assert '</script>' not in b, f'script block {i} contains </script>'
        check_js.write_text(b, encoding='utf-8')
        r = subprocess.run(['node', '--check', str(check_js)], capture_output=True, text=True)
        if r.returncode != 0:
            print(f'node --check failed on script block {i}:\n{r.stderr}')
            sys.exit(1)
    if clean:
        check_js.unlink(missing_ok=True)
    print(f'node --check OK ({len(blocks)} script blocks)')


if __name__ == '__main__':
    main()
