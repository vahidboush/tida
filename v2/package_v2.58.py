#!/usr/bin/env python3
"""Package v2.58 dist zip — 7 entries, exactly modeled on the v2.40 zip (v2.58: full audit (complete battery + org/scale/matrix/visual, ~2100 checks) — one real product bug fixed: the website monitor did not refresh after adding/editing/deleting a webserver (v2.56 MAP-PERF5 regression); stale v2.54 version checks fixed in visual-v25/visual-v244; new driver check V222-13b; v3 design tokens inventory).
Usage: python3 package_v2.58.py [--clean]   (from ~/workspace/kb-app/v2)
Verifies: testzip OK, entry md5s match their sources, ELF/PE32+ types.
The REPORT inside the zip has the zip id as PENDING (standing convention).
NOTE on the name: package_v244.py is the legacy v2.4.4 script (old version
line), so this file is package_v2.58.py to avoid colliding with it.
"""
import hashlib
import os
import subprocess
import sys
import zipfile

V = 'v2.58'
CLEAN = '--clean' in sys.argv
ZIP_NAME = 'سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای - v2.58%s.zip' % ('-clean' if CLEAN else '')
ZIP = os.path.join('dist', ZIP_NAME)
HTML_SRC = 'work/built-v2-clean.html' if CLEAN else 'work/built-v2.html'

ENTRIES = [
    ('server/kb-server.exe', 'staging/bin/kb-v2.58-windows.exe'),
    ('server/kb-server', 'staging/bin/kb-v2.58-linux'),
    ('server/app.html', HTML_SRC),
    ('built-v2.html', HTML_SRC),
    ('server/HA-README-fa.txt', 'server/HA-README-fa.txt'),
    ('server/whisper_transcribe.py', 'work/whisper_transcribe.py'),
    ('REPORT-fa.md', 'REPORT-fa.md'),
]


def md5(path):
    h = hashlib.md5()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def main():
    for _, src in ENTRIES:
        if not os.path.exists(src):
            sys.exit('FAIL missing source: %s' % src)
    if os.path.exists(ZIP):
        os.remove(ZIP)  # never zip onto an existing file (duplicate entries)
    with zipfile.ZipFile(ZIP, 'w', zipfile.ZIP_DEFLATED) as z:
        for arc, src in ENTRIES:
            z.write(src, arc)
    print('zip:', ZIP, os.path.getsize(ZIP), 'bytes, md5', md5(ZIP))
    with zipfile.ZipFile(ZIP) as z:
        bad = z.testzip()
        assert bad is None, 'testzip bad file: %s' % bad
        names = z.namelist()
        assert names == [a for a, _ in ENTRIES], 'entry order/names differ: %r' % names
        for arc, src in ENTRIES:
            got = hashlib.md5(z.read(arc)).hexdigest()
            want = md5(src)
            assert got == want, 'md5 mismatch %s: zip %s != src %s' % (arc, got, want)
            print('OK  %-28s %d bytes md5 %s' % (arc, z.getinfo(arc).file_size, got))
    exe = subprocess.run(['file', 'staging/bin/kb-v2.58-windows.exe'],
                         capture_output=True, text=True).stdout
    elf = subprocess.run(['file', 'staging/bin/kb-v2.58-linux'],
                         capture_output=True, text=True).stdout
    assert 'PE32+' in exe, exe
    assert 'ELF 64-bit' in elf, elf
    print('OK  windows binary is PE32+; linux binary is ELF 64-bit')
    print('zip md5:', md5(ZIP))


if __name__ == '__main__':
    main()
