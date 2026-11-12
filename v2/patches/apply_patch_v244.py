#!/usr/bin/env python3
"""Patch v2.4.4 (template) — visible version strings v2.4.3 -> v2.4.4.

Only the two user-visible spots (sidebar + footer). Historical markers
(CACHE-ENC-v2.4.3, IDB-CACHE-v2.4.3f, ...) are left alone: they record
which version introduced that code.

Usage: python3 apply_patch_v244.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

REPS = [
    (WORK / 'template-v2.html',
     '<div class="side-ver">v2.4.3 • شبکه‌ای</div>',
     '<div class="side-ver">v2.4.4 • شبکه‌ای</div>', 1),
    (WORK / 'template-v2.html',
     ' — v2.4.3 • <span id="footStats"></span></footer>',
     ' — v2.4.4 • <span id="footStats"></span></footer>', 1),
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
print('apply_patch_v244.py: all replacements applied.')
