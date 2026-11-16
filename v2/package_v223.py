#!/usr/bin/env python3
"""Package v2.23 for delivery: build the zip (Python zipfile, UTF-8 names for
Persian on Windows), never overwriting an existing zip.

Web-only (user decision, 12 Nov 2026): no Electron dists, no desktop.zip,
no phonebook dist — the zip is ~15 MB instead of ~364 MB.

Contents:
  server/kb-server.exe        Windows server (Go, SQLite embedded)
  server/kb-server            Linux server (Go, SQLite embedded)
  server/app.html             operator web app (served at / by the server)
  server/HA-README-fa.txt     standby-server / fast-recovery guide
  server/whisper_transcribe.py  faster-whisper transcriber (voice intake)
  built-v2.html               standalone app HTML (same as app.html)
  REPORT-fa.md                full report (written before packaging, incl. §39)

Usage: python3 package_v222.py
Prints the zip path + md5. Upload to Drive separately.
"""
import hashlib
import pathlib
import subprocess
import sys
import zipfile

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
NAME = 'سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای - v2.23.zip'
OUT = U / 'dist' / NAME

WIN_EXE = U / 'staging' / 'bin' / 'kb-v2-windows.exe'  # v2.13: NOT kb-v2-win.exe — that file is a stale pre-G13 build (13:02, no resolveDeliveryNID); the current Windows binary is kb-v2-windows.exe (14:48, md5 e69ba793…), verified by a fresh rebuild reproducing its md5 exactly.
LINUX_BIN = U / 'staging' / 'bin' / 'kb-v2-linux'
HTML = U / 'work' / 'built-v2.html'
HA = U / 'server' / 'HA-README-fa.txt'
WHISPER = U / 'work' / 'whisper_transcribe.py'
REPORT = U / 'REPORT-fa.md'


def check():
    """بررسی پیش‌نیازهای بسته‌بندی (exeها، HTML، گزارش). / Checks the packaging prerequisites (binaries, HTML, report)."""
    missing = []
    for p, label in [(WIN_EXE, 'windows server exe'), (LINUX_BIN, 'linux server binary'),
                     (HTML, 'built html'), (HA, 'HA readme'), (WHISPER, 'whisper script'),
                     (REPORT, 'REPORT-fa.md')]:
        if not p.exists():
            missing.append(f'{label}: {p}')
    if missing:
        print('MISSING (build first):')
        print('\n'.join('  - ' + m for m in missing))
        sys.exit(1)
    # exe must be a Windows PE, linux binary must be ELF, html must be the v2.21 build
    out = subprocess.run(['file', str(WIN_EXE)], capture_output=True, text=True).stdout
    assert 'PE32+' in out, f'not a Windows exe: {out}'
    out = subprocess.run(['file', str(LINUX_BIN)], capture_output=True, text=True).stdout
    assert 'ELF' in out, f'not a Linux binary: {out}'
    html = HTML.read_text(encoding='utf-8')
    assert 'v2.23 • شبکه‌ای' in html, 'built html is not the v2.23 build'
    # v2.23: records pull every 5s (was 30s) — minified 5e3, no 3e4.
    assert 'v2StartRecPull=function' in html, 'built html lacks the v2.23 records pull'
    assert ',5e3))' in html, 'built html lacks the v2.23 5s pull interval'
    assert 'v2.23-POLL' not in html, 'built html unexpectedly contains the template-only v2.23-POLL comment (minifier should strip it)'
    assert 'یوزرنیم' not in html, 'built html still contains «یوزرنیم»'
    # v2.21: server-status button (markers live in the template only —
    # esbuild strips comments when minifying, so assert on surviving
    # identifiers).
    assert 'showServerStatus' in html, 'built html lacks the v2.21 server-status button handler'
    assert 'netStatus' in html, 'built html lacks the v2.21 netStatus badge'
    assert 'نام کاربری سرپرست' in html, 'built html lacks the v2.21 «نام کاربری سرپرست» label'
    # v2.21: pilot roster rebuild + ablagh prompt after «کاربر تازه».
    assert 'PILOT_ROSTER_V218' in html, 'built html lacks the v2.21 pilot roster'
    assert 'v218AskAblagh' in html, 'built html lacks the v2.21 ablagh prompt'
    assert 'adminPilotRebuildBtn' in html, 'built html lacks the v2.21 rebuild button'
    assert 'rebuildPilotRoster' in html, 'built html lacks rebuildPilotRoster'
    # v2.21: departments + fine-grained perms + coordination row.
    assert 'renderDepartmentsMgr' in html, 'built html lacks the v2.21 departments manager'
    assert 'DEPARTMENT_SEED' in html, 'built html lacks the v2.21 department seed'
    assert 'PERM_CATALOG' in html, 'built html lacks the v2.21 perm catalog'
    assert 'canManageServers' in html, 'built html lacks the v2.21 server-perm mirror'
    assert 'serverCoordinationText' in html, 'built html lacks the v2.21 coordination helper'
    assert '"departments"' in html and 'V2_REC_COLLS' in html, 'built html lacks the v2.21 record-sync registration'
    assert 'کارشناسان و راهبرها' in html, 'built html lacks the v2.21 renamed roster card'
    assert 'افزودن کارشناس و راهبر' in html, 'built html lacks the v2.21 renamed add button'
    # v2.21: web servers, SSL + contracts, resource-increase requests,
    # setup projects (incl. role-sw creation), management panel, login
    # busy state, always-live page.
    assert 'serverKindFa' in html, 'built html lacks the v2.21 server kind helper'
    assert 'webserver' in html, 'built html lacks the v2.21 webserver kind'
    assert 'sslExpiry' in html, 'built html lacks the v2.21 SSL expiry field'
    assert 'renderResourceRequests' in html, 'built html lacks the v2.21 resource requests'
    assert 'canCreateSetupProject' in html, 'built html lacks the v2.21 setup-project gate'
    assert 'view-settings' in html, 'built html lacks the v2.21 management panel view'
    assert 'setLoginBusy' in html, 'built html lacks the v2.21 login busy state'
    assert 'checkAppVersion' in html, 'built html lacks the v2.21 live-page version check'
    assert 'updateBanner' in html, 'built html lacks the v2.21 update banner'
    # v2.22: project linking (project = hub), website monitoring + traffic,
    # global app log + debug toggle, instant report builder, «پنل تنظیمات».
    assert 'projectLink' in html, 'built html lacks the v2.22 project link helper'
    assert 'openProjectLink' in html, 'built html lacks the v2.22 openProjectLink'
    assert 'mzLinkBox' in html, 'built html lacks the v2.22 link box'
    assert 'renderWebsiteMonitor' in html, 'built html lacks the v2.22 website monitor'
    assert 'websiteMonitorBox' in html, 'built html lacks the v2.22 website monitor box'
    assert 'trafficSource' in html, 'built html lacks the v2.22 traffic source field'
    assert 'trafficNote' in html, 'built html lacks the v2.22 traffic note field'
    assert 'kb-applog-v1' in html, 'built html lacks the v2.22 app log storage key'
    assert 'renderDebugSection' in html, 'built html lacks the v2.22 debug section'
    assert 'REPORT_SECTIONS' in html, 'built html lacks the v2.22 report sections'
    assert 'reportBodyHtml' in html, 'built html lacks the v2.22 report body builder'
    assert 'downloadUnifiedReportCsv' in html, 'built html lacks the v2.22 report CSV download'
    assert 'reportBuilder' in html, 'built html lacks the v2.22 report builder area'
    # v2.22: item 14 renamed «پنل مدیریتی» -> «پنل تنظیمات» (user decision).
    assert 'پنل تنظیمات' in html, 'built html lacks the v2.22 renamed «پنل تنظیمات»'
    assert 'پنل مدیریتی' not in html, 'built html still contains «پنل مدیریتی»'
    # v2.21: referral box + scope picker (kept from v2.7 / v2.14).
    assert 'referToSel' in html and 'referNoteInp' in html, 'built html lacks the referral box'
    assert 'scopeDlg' in html and 'openScopePicker' in html, 'built html lacks the v2.14 scope picker'
    # v2.15: Windows auto-login (Kerberos/SPNEGO).
    assert 'verify-negotiate' in html, 'built html lacks the v2.15 negotiate endpoint'
    assert 'v2KerberosAutoLogin' in html, 'built html lacks the v2.15 auto-login function'
    assert 'adminKerbBtn' in html, 'built html lacks the v2.15 auto-login button'
    assert 'aiCmdInput' in html and 'aiVoiceBtn' in html, 'built html lacks the AI command view / voice button'
    assert 'aiEmbedModel' in html and 'aiWhisperCmd' in html, 'built html lacks the v2.11 settings fields'
    assert 'abSearch' in html and 'ablaghDiffBox' in html, 'built html lacks the v2.11 ablagh search/diff box'
    assert 'uEmploymentType' in html and 'employmentTypeSet' in html, 'built html lacks the v2.11 employment type'
    assert 'appearanceSettingsBox' in html and 'deliverySettingsBox' in html, 'built html lacks the v2.11 settings sections'
    assert 'mergeDuplicateNationalIds' in html, 'built html lacks the v2.11 merge'
    assert 'delivery-settings' in html, 'built html lacks the v2.11 delivery-settings client'
    assert 'mzProjectFilter=c.dataset.mzproject' in html, 'built html lacks the v2.11 mz project click'
    assert "data-kpi=\"ustatus:__active__\"" in html, 'built html lacks the v2.11 stats cards'

    report = REPORT.read_text(encoding='utf-8')
    assert '§۴۰' in report, 'REPORT-fa.md has no §39 yet (write it before packaging)'
    print('checks ok')


def main():
    """ساخت زیپ تحویلی v2.23 (هرگز روی زیپ موجود رونویسی نمی‌کند). / Builds the v2.23 delivery zip (never overwrites an existing zip)."""
    check()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists():
        print(f'REFUSE: {OUT} already exists (never overwrite)')
        sys.exit(2)

    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.write(WIN_EXE, 'server/kb-server.exe')
        zf.write(LINUX_BIN, 'server/kb-server')
        zf.write(HTML, 'server/app.html')
        zf.write(HTML, 'built-v2.html')
        zf.write(HA, 'server/HA-README-fa.txt')
        zf.write(WHISPER, 'server/whisper_transcribe.py')
        zf.write(REPORT, 'REPORT-fa.md')
    h = hashlib.md5()
    with open(OUT, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    print(f'zip: {OUT}')
    print(f'size: {OUT.stat().st_size}')
    print(f'md5: {h.hexdigest()}')
    with zipfile.ZipFile(OUT, 'r') as zf:
        print('entries:')
        for n in zf.namelist():
            print(f'  - {n}')


if __name__ == '__main__':
    main()
