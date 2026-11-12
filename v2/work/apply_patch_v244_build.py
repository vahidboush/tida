#!/usr/bin/env python3
"""Patch v2.4.4 (build) — wire esbuild minify into build_v2.py (item 3).

  - esbuild lives durably at ~/workspace/tools/esbuild (npm install
    esbuild, v0.28.2; the platform binary is
    node_modules/@esbuild/linux-x64/bin/esbuild). Overridable with
    ESBUILD_BIN. A missing binary or a non-zero esbuild exit aborts the
    build — never silently ship unminified.
  - JS: --minify-whitespace --minify-syntax --charset=utf8, NO
    --minify-identifiers: the template's script blocks reference each
    other and the HTML calls functions by name from inline handlers,
    so names must stay. --charset=utf8 is REQUIRED: the default escapes
    non-ASCII as \\uXXXX and made the main script 20% BIGGER (the bulk
    of it is Persian JSON data); with utf8 it shrinks.
  - CSS: --minify --charset=utf8 (no class renaming — esbuild CSS
    minify never renames selectors).
  - node --check now runs on EVERY script block after minify (was: only
    the last one), and every minified script block is asserted free of
    a literal </script>.
  - Version assertion v2.4.3 -> v2.4.4.

Measured on the v2.4.3 build (before/after, same data): JS 3,718,286 ->
~3,462,829 bytes; CSS 322,879 -> ~303,490; HTML 4,125,171 -> ~3,850,325
(-6.7%). The bulk of the file is seed data + base64 fonts, not code —
that is why minify only buys ~7%, and the number is reported honestly.

Usage: python3 apply_patch_v244_build.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')

REPS = [
    # ---- 1) imports: os for the ESBUILD_BIN override ----
    (U / 'build_v2.py',
     'import base64\nimport hashlib\nimport json\nimport pathlib\nimport re\nimport subprocess\nimport sys',
     'import base64\nimport hashlib\nimport json\nimport os\nimport pathlib\nimport re\nimport subprocess\nimport sys', 1),
    # ---- 2) esbuild helper, after the OUT constant ----
    (U / 'build_v2.py',
     '''TPL = WORK / 'template-v2.html'
OUT = WORK / 'built-v2.html'
''',
     '''TPL = WORK / 'template-v2.html'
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
    \\\\uXXXX and made the Persian-heavy main script 20% bigger."""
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
        print(f'esbuild failed ({loader}):\\n{r.stderr.decode("utf-8", "replace")[:2000]}')
        sys.exit(1)
    return r.stdout.decode('utf-8')
''', 1),
    # ---- 3) version assertion ----
    (U / 'build_v2.py',
     "    assert 'v2.4.3 • شبکه‌ای' in tpl",
     "    assert 'v2.4.4 • شبکه‌ای' in tpl", 1),
    # ---- 4) minify step before writing OUT ----
    (U / 'build_v2.py',
     '''    OUT.write_text(tpl, encoding='utf-8')
    print(f'built {OUT} bytes={len(tpl.encode("utf-8"))} md5={hashlib.md5(OUT.read_bytes()).hexdigest()}')

    # node --check on the main script block
    blocks = re.findall(r'<script[^>]*>(.*?)</script>', tpl, re.S)
    js = WORK / 'built-test-script.js'
    js.write_text(blocks[-1], encoding='utf-8')
    r = subprocess.run(['node', '--check', str(js)], capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr)
        sys.exit(1)
    print('node --check OK')''',
     '''    # ---- v2.4.4: minify JS/CSS with esbuild (after data injection,
    # so the measured sizes are the shipped ones) ----
    size_before = len(tpl.encode('utf-8'))

    def _min_js(m):
        inner = m.group(2)
        out = esbuild_minify(inner, 'js')
        assert '</script>' not in out, 'minified script contains </script>'
        print(f'  minify js: {len(inner.encode("utf-8"))} -> {len(out.encode("utf-8"))} bytes')
        return m.group(1) + out + m.group(3)

    def _min_css(m):
        inner = m.group(2)
        out = esbuild_minify(inner, 'css')
        print(f'  minify css: {len(inner.encode("utf-8"))} -> {len(out.encode("utf-8"))} bytes')
        return m.group(1) + out + m.group(3)

    tpl = re.sub(r'(<script[^>]*>)(.*?)(</script>)', _min_js, tpl, flags=re.S)
    tpl = re.sub(r'(<style[^>]*>)(.*?)(</style>)', _min_css, tpl, flags=re.S)
    print(f'minify total: {size_before} -> {len(tpl.encode("utf-8"))} bytes')

    OUT.write_text(tpl, encoding='utf-8')
    print(f'built {OUT} bytes={len(tpl.encode("utf-8"))} md5={hashlib.md5(OUT.read_bytes()).hexdigest()}')

    # node --check on EVERY script block after minify (was: only the last)
    blocks = re.findall(r'<script[^>]*>(.*?)</script>', tpl, re.S)
    for i, b in enumerate(blocks):
        assert '</script>' not in b, f'script block {i} contains </script>'
        js = WORK / 'built-test-script.js'
        js.write_text(b, encoding='utf-8')
        r = subprocess.run(['node', '--check', str(js)], capture_output=True, text=True)
        if r.returncode != 0:
            print(f'node --check failed on script block {i}:\\n{r.stderr}')
            sys.exit(1)
    print(f'node --check OK ({len(blocks)} script blocks)')''', 1),
]

fails = 0
for path, old, new, expected in REPS:
    text = path.read_text(encoding='utf-8')
    if new in text and old not in text:
        print(f'SKIP (already applied): {path.name}: {old[:60]!r}')
        continue
    count = text.count(old)
    if count != expected:
        print(f'FAIL: {path}: expected {expected}x {old[:70]!r}, found {count}x')
        fails += 1
        continue
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {path.name}: {old[:60]!r} ({count}x)')

if fails:
    print(f'{fails} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v244_build.py: all replacements applied.')
