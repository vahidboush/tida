#!/usr/bin/env python3
"""Patch v2.4.4 (build) part 2 — fix the minify splicing bug found by
node --check (script block 2: SyntaxError: Unexpected token ')').

Root cause: the app's JS strings contain literal <style>...</style>
fragments (print/transfer HTML inside template literals). The CSS
regex ran over the whole document and "minified" those embedded
styles, corrupting the JS. (esbuild itself was innocent — a direct run
on the script block passes node --check.)

Fix: extract the <script> blocks FIRST, replace them with NUL-delimited
placeholder tokens, minify the <style> blocks in the remaining HTML
(now there is no script content for the CSS regex to see), then minify
each extracted script block and restore it. Placeholders are asserted
present exactly once before restore.

Usage: python3 apply_patch_v244_build2.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')

REPS = [
    (U / 'build_v2.py',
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
    print(f'minify total: {size_before} -> {len(tpl.encode("utf-8"))} bytes')''',
     '''    # ---- v2.4.4: minify JS/CSS with esbuild (after data injection,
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
        return f'\\x00SCRIPT{len(scripts) - 1}\\x00'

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
        token = f'\\x00SCRIPT{i}\\x00'
        assert tpl.count(token) == 1, f'script placeholder {i} lost'
        tpl = tpl.replace(token, open_tag + out + close_tag, 1)
    print(f'minify total: {size_before} -> {len(tpl.encode("utf-8"))} bytes')''', 1),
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
print('apply_patch_v244_build2.py: all replacements applied.')
