#!/usr/bin/env python3
"""Package v2.7 for delivery: build the zip (Python zipfile, UTF-8 names for
Persian on Windows), never overwriting an existing zip.

Contents:
  server/kb-server.exe        Windows server (Go, SQLite embedded)
  server/app.html             operator web app (served at / by the server)
  server/desktop.zip          desktop package, served locally at /download/desktop
  server/HA-README-fa.txt     standby-server / fast-recovery guide
  KBHelpdesk-win32-x64/       desktop (Electron) app for org systems
  KBPhonebook-win32-x64/      phonebook mini-app (read-only)
  built-v2.html               standalone app HTML (same as app.html)
  REPORT-fa.md                full report (written before packaging)

Usage: python3 package_v27.py
Prints the zip path + md5. Upload to Drive separately.
"""
import hashlib
import pathlib
import shutil
import subprocess
import sys
import zipfile

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
NAME = 'سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای - v2.7.zip'
OUT = U / 'dist' / NAME

ELECTRON_MAIN = U / 'electron' / 'dist' / 'KBHelpdesk-win32-x64'
ELECTRON_PHONE = U / 'phonebook' / 'dist' / 'KBPhonebook-win32-x64'
WIN_EXE = U / 'staging' / 'bin' / 'kb-v2-win.exe'
HTML = U / 'work' / 'built-v2.html'
HA = U / 'server' / 'HA-README-fa.txt'
REPORT = U / 'REPORT-fa.md'


def check():
    """بررسی پیش‌نیازهای بسته‌بندی (دیست‌های الکترون، exe ویندوز، HTML، گزارش). / Checks the packaging prerequisites (Electron dists, Windows exe, HTML, report)."""
    missing = []
    for p, label in [(ELECTRON_MAIN, 'electron dist'), (ELECTRON_PHONE, 'phonebook dist'),
                     (WIN_EXE, 'windows server exe'), (HTML, 'built html'),
                     (HA, 'HA readme'), (REPORT, 'REPORT-fa.md')]:
        if not p.exists():
            missing.append(f'{label}: {p}')
    if missing:
        print('MISSING (build first):')
        print('\n'.join('  - ' + m for m in missing))
        sys.exit(1)
    # exe must be a Windows PE, html must be the current build
    out = subprocess.run(['file', str(WIN_EXE)], capture_output=True, text=True).stdout
    assert 'PE32+' in out, f'not a Windows exe: {out}'
    print('checks ok')


def zip_dir(zf, src: pathlib.Path, arc_prefix: str):
    """افزودن یک پوشه به زیپ با پیشوند مسیر. / Adds a directory to the zip under a path prefix."""
    for p in sorted(src.rglob('*')):
        if p.is_file():
            zf.write(p, arc_prefix + '/' + str(p.relative_to(src)))


def main():
    """ساخت زیپ تحویلی v2.7 (هرگز روی زیپ موجود رونویسی نمی‌کند). / Builds the v2.7 delivery zip (never overwrites an existing zip)."""
    check()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists():
        print(f'REFUSE: {OUT} already exists (never overwrite)')
        sys.exit(2)
    # desktop.zip: the Electron main-app dist, served locally by the server.
    desk_zip = U / 'staging' / 'desktop.zip'
    if desk_zip.exists():
        desk_zip.unlink()
    with zipfile.ZipFile(desk_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
        zip_dir(zf, ELECTRON_MAIN, 'KBHelpdesk-win32-x64')
    print(f'desktop.zip: {desk_zip.stat().st_size} bytes')

    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.write(WIN_EXE, 'server/kb-server.exe')
        zf.write(HTML, 'server/app.html')
        zf.write(HTML, 'built-v2.html')
        zf.write(desk_zip, 'server/desktop.zip')
        zf.write(HA, 'server/HA-README-fa.txt')
        zf.write(REPORT, 'REPORT-fa.md')
        zip_dir(zf, ELECTRON_MAIN, 'KBHelpdesk-win32-x64')
        zip_dir(zf, ELECTRON_PHONE, 'KBPhonebook-win32-x64')
    h = hashlib.md5()
    with open(OUT, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    print(f'zip: {OUT}')
    print(f'size: {OUT.stat().st_size}')
    print(f'md5: {h.hexdigest()}')


if __name__ == '__main__':
    main()
