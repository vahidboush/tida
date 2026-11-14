#!/usr/bin/env python3
"""v2.22 patch — project linking (item 11), website monitoring + traffic
(item 4), global app log + debug toggle (item 13), instant report builder
with CSV (item 17), integration review (item 12). Also closes the v2.21
dark-theme visual pass (step 0: clean, 5/5 — no fix needed).
FA+EN comments; anchor-based, fail-loud, idempotent (skips already-applied).
Applies to work/template-v2.html, work/main.go, work/webserver_v221_test.go,
build_v2.py, driver/*.js (version asserts sweep).
Run from ~/workspace/kb-app/v2.
"""
import pathlib
import re
import sys

def _norm_ws(s):
    return re.sub(r'[ \t]+', ' ', s)

def rep(path, old, new, count=1):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    if new in t or _norm_ws(new) in _norm_ws(t):
        print(f'SKIP (already applied): {path}: {old[:60]!r}')
        return
    n = t.count(old)
    assert n == count, f'{path}: anchor found {n}x, want {count}: {old[:100]!r}'
    with open(path, 'w', encoding='utf-8') as f:
        f.write(t.replace(old, new, count))
    print(f'OK: {path}: {old[:60]!r}')

def rep_re(path, pat, new, count=1):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    if new in t:
        print(f'SKIP (already applied): {path}: {pat[:60]!r}')
        return
    ms = re.findall(pat, t, flags=re.DOTALL)
    assert len(ms) == count, f'{path}: regex found {len(ms)}x, want {count}: {pat[:100]!r}'
    t2, n = re.subn(pat, lambda m: new, t, count=count, flags=re.DOTALL)
    assert n == count, f'{path}: regex replaced {n}x, want {count}'
    with open(path, 'w', encoding='utf-8') as f:
        f.write(t2)
    print(f'OK(re): {path}: {pat[:60]!r}')

T = 'work/template-v2.html'
G = 'work/main.go'
B = 'build_v2.py'

# ================= 0. version bump v2.21 -> v2.22 =================
rep(T, '<div class="side-ver">v2.21 • شبکه‌ای</div> <!--v2.21-->',
       '<div class="side-ver">v2.22 • شبکه‌ای</div> <!--v2.22-->')
rep(T, 'شهرداری اراک — v2.21 • <span id="footStats"></span>',
       'شهرداری اراک — v2.22 • <span id="footStats"></span>')
rep(B, "    assert 'v2.21 • شبکه‌ای' in tpl  # v2.21",
       "    assert 'v2.22 • شبکه‌ای' in tpl  # v2.22")
rep(G, 'const appVersion = "2.21"', 'const appVersion = "2.22"')
rep('work/webserver_v221_test.go', 'if got.AppVersion != "2.21" {',
       'if got.AppVersion != "2.22" {')
rep('work/webserver_v221_test.go', 't.Fatalf("health appVersion: want 2.21, got %q", got.AppVersion)',
       't.Fatalf("health appVersion: want 2.22, got %q", got.AppVersion)')

# 0b. old drivers: version asserts sweep (v2.21 lesson — every vX.YY in
# assert lines moves with the bump; comments and historical markers stay).
# Only lines that contain a check( call are touched; the frozen v2.21
# dark-pass probe and the v2.21 panel probe are intentionally NOT swept.
for f in sorted(pathlib.Path('driver').glob('check-*.js')):
    name = f.name
    if name in ('check-v221-dark-pass.js', 'check-v221-panel-probe.js', 'check-v222.js'):
        continue
    with open(f, encoding='utf-8') as fh:
        lines = fh.readlines()
    changed = False
    out = []
    for ln in lines:
        if 'check(' in ln and 'v2.21' in ln and not ln.lstrip().startswith('//'):
            ln = ln.replace('v2.21', 'v2.22')
            changed = True
        out.append(ln)
    if changed:
        with open(f, 'w', encoding='utf-8') as fh:
            fh.writelines(out)
        print(f'OK(sweep): {f}: v2.21 -> v2.22 in assert lines')

# ================= 1. item 11 — project linking (project = hub) =================
# ---- 1a. normalizeProject: link fields ----
rep(T, "  p.ticketId = p.ticketId || ''; /* v2.21-SETUP: تیکت مرتبط از اداره نرم‌افزار */",
       "  p.ticketId = p.ticketId || ''; /* v2.21-SETUP: تیکت مرتبط از اداره نرم‌افزار */\n  p.linkType = ['server', 'project'].indexOf(p.linkType) >= 0 ? p.linkType : ''; p.linkId = p.linkId || ''; /* v2.22-LINK (item 11): اتصال پروژه به سرور/سامانه/وب‌سرویس (server) یا پروژه اجرایی دیگر (project) */")

# ---- 1b. link helpers (before normalizeTask) ----
rep(T, "// نرمال‌سازی وظیفه.\n// Normalizes the task.",
"""/* ---- v2.22-LINK (item 11): اتصال پروژه‌ها — پروژه = هاب ---- */
// Returns the effective link of a project: a setup project's link IS its
// rollout target (serverId); a general project uses linkType/linkId.
function projectLink(p) {
  if (!p) return null;
  if (p.kind === 'setup' && p.serverId) return { type: 'server', id: p.serverId };
  if (p.linkType && p.linkId) return { type: p.linkType, id: p.linkId };
  return null;
}
// Resolves the linked record (server/system/webserver, or another project).
function projectLinkTarget(p) {
  const l = projectLink(p);
  if (!l) return null;
  if (l.type === 'server') { const s = servers.find(x => x.id === l.id); return s ? { kind: 'server', rec: s } : null; }
  const q = projects.find(x => x.id === l.id);
  return q ? { kind: 'project', rec: q } : null;
}
// Display label of the link, or '' when unlinked / target gone.
function projectLinkLabel(p) {
  const t = projectLinkTarget(p);
  if (!t) return '';
  if (t.kind === 'server') return serverKindFa(t.rec) + ' «' + (t.rec.name || '') + '»' + (t.rec.retired ? ' (خارج از سرویس)' : '');
  return 'پروژه «' + (t.rec.name || '') + '»' + (t.rec.status === 'archived' ? ' (بایگانی‌شده)' : '');
}
// Opens the linked target: server detail, or the linked project's board.
function openProjectLink(p) {
  const t = projectLinkTarget(p);
  if (!t) { toast('این پروژه به چیزی متصل نیست.'); return; }
  if (t.kind === 'server') {
    if (!inScopeServer(t.rec) || !inServerScope(t.rec)) { toast('به این سرور/سامانه دسترسی ندارید.'); return; }
    showView('servers'); openServerDetail(t.rec.id); return;
  }
  if (!inScopeProject(t.rec)) { toast('به این پروژه دسترسی ندارید.'); return; }
  mzProjectFilter = t.rec.id; showView('mizito'); renderMizito();
  toast('پروژه «' + (t.rec.name || '') + '» باز شد.');
}
// نرمال‌سازی وظیفه.
// Normalizes the task.""")

# ---- 1c. drawer: link box + render ----
rep(T, '    <div id="mzSetupBox"></div><!-- v2.21-SETUP -->',
       '    <div id="mzSetupBox"></div><!-- v2.21-SETUP -->\n    <div id="mzLinkBox"></div><!-- v2.22-LINK -->')
rep(T, "  renderMzSetupSection(isSetup || (p && p.kind === 'setup') ? (p || {}) : null); /* v2.21-SETUP */",
       "  renderMzSetupSection(isSetup || (p && p.kind === 'setup') ? (p || {}) : null); /* v2.21-SETUP */\n  renderMzLinkSection(p); /* v2.22-LINK */")
rep(T, "// ذخیره‌ی پروژه.\n// Saves the project.",
"""// رندر بخش اتصال پروژه (آیتم ۱۱).
// Renders the project-link section of the drawer.
function renderMzLinkSection(p) {
  const box = document.getElementById('mzLinkBox'); if (!box) return;
  if (p && p.kind === 'setup') {
    /* A setup project's link IS its rollout target — shown read-only. */
    const s = p.serverId ? servers.find(x => x.id === p.serverId) : null;
    box.innerHTML = '<div class="box" style="margin-top:8px"><div class="box-header"><h3 class="box-title">اتصال</h3></div><p class="meta">اتصال این پروژه همان سرور/سامانه هدف راه‌اندازی است' + (s ? ': <b>' + esc(s.name) + '</b> <button type="button" class="btn btn-sm" id="mzLinkOpenSetup">باز کردن</button>' : ' (هنوز انتخاب نشده)') + '</p></div>';
    const b = document.getElementById('mzLinkOpenSetup');
    if (b) b.onclick = () => openProjectLink(p);
    return;
  }
  const lt = (p && p.linkType) || '';
  const li = (p && p.linkId) || '';
  const others = scopedProjects().filter(x => !p || x.id !== p.id);
  box.innerHTML = '<div class="box" style="margin-top:8px"><div class="box-header"><h3 class="box-title">اتصال به سامانه / سرور / پروژه اجرایی</h3></div>'
    + '<label>متصل به<select id="mzLinkType"><option value="">— بدون اتصال —</option><option value="server"' + (lt === 'server' ? ' selected' : '') + '>سرور / سامانه / وب‌سرویس</option><option value="project"' + (lt === 'project' ? ' selected' : '') + '>پروژه اجرایی دیگر</option></select></label>'
    + '<label>هدف اتصال<select id="mzLinkTarget"></select></label>'
    + '<p class="hint">از داخل پروژه بازشده می‌شود وارد قسمت سامانه / وب‌سرور / سرور یا پروژه اجرایی متصل شد — پروژه هاب است.</p></div>';
  const fillTargets = () => {
    const t = document.getElementById('mzLinkType').value;
    const sel = document.getElementById('mzLinkTarget');
    if (t === 'server') sel.innerHTML = serverOptionsHtml(li, ['server', 'system', 'webserver']);
    else if (t === 'project') sel.innerHTML = '<option value="">— انتخاب —</option>' + others.map(x => '<option value="' + esc(x.id) + '"' + (x.id === li ? ' selected' : '') + '>' + esc(x.name) + (x.status === 'archived' ? ' (بایگانی‌شده)' : '') + '</option>').join('');
    else sel.innerHTML = '<option value="">—</option>';
  };
  document.getElementById('mzLinkType').onchange = fillTargets;
  fillTargets();
}
// ذخیره‌ی پروژه.
// Saves the project.""")

# ---- 1d. saveProject: persist the link (edit + create) ----
rep(T, "      if (document.getElementById('mzSetupServer')) { p.kind = 'setup'; p.serverId = document.getElementById('mzSetupServer').value; p.contractor = document.getElementById('mzSetupContractor').value.trim(); p.ticketId = document.getElementById('mzSetupTicket').value; p.resSoftware = document.getElementById('mzSetupResSw').value.trim(); p.resHardware = document.getElementById('mzSetupResHw').value.trim(); p.resVersions = document.getElementById('mzSetupResVer').value.trim(); p.resWindows = document.getElementById('mzSetupResWin').value.trim(); p.resLinux = document.getElementById('mzSetupResLin').value.trim(); } /* v2.21-SETUP */",
       "      if (document.getElementById('mzSetupServer')) { p.kind = 'setup'; p.serverId = document.getElementById('mzSetupServer').value; p.contractor = document.getElementById('mzSetupContractor').value.trim(); p.ticketId = document.getElementById('mzSetupTicket').value; p.resSoftware = document.getElementById('mzSetupResSw').value.trim(); p.resHardware = document.getElementById('mzSetupResHw').value.trim(); p.resVersions = document.getElementById('mzSetupResVer').value.trim(); p.resWindows = document.getElementById('mzSetupResWin').value.trim(); p.resLinux = document.getElementById('mzSetupResLin').value.trim(); } /* v2.21-SETUP */\n      if (document.getElementById('mzLinkType')) { const _lt = document.getElementById('mzLinkType').value; const _li = document.getElementById('mzLinkTarget').value; if (_lt === 'project' && _li === p.id) { err.textContent = 'پروژه نمی‌تواند به خودش متصل شود.'; return; } p.linkType = _lt; p.linkId = _lt ? _li : ''; } /* v2.22-LINK */")
rep(T, "phases: phases, status: status, kind: document.getElementById('mzSetupServer') ? 'setup' : 'general',",
       "phases: phases, status: status, linkType: document.getElementById('mzLinkType') ? document.getElementById('mzLinkType').value : '', linkId: document.getElementById('mzLinkTarget') ? document.getElementById('mzLinkTarget').value : '', kind: document.getElementById('mzSetupServer') ? 'setup' : 'general',")
# NOTE (v2.22-LINK): a copy deliberately does NOT copy the link — same rule as
# the v2.21-SETUP copy (a copy starts as a fresh general project); the user
# links the copy herself. normalizeProject defaults linkType/linkId to ''.

# ---- 1e. project card: link line + open button ----
rep(T, "      + (p.kind === 'setup' && mzSetupSummary(p) ? '<div class=\"meta\">' + esc(mzSetupSummary(p)) + '</div>' : '') /* v2.21-SETUP */",
       "      + (p.kind === 'setup' && mzSetupSummary(p) ? '<div class=\"meta\">' + esc(mzSetupSummary(p)) + '</div>' : '') /* v2.21-SETUP */\n      + (projectLinkLabel(p) ? '<div class=\"meta\">متصل به: ' + esc(projectLinkLabel(p)) + ' <button type=\"button\" class=\"btn btn-sm\" data-mzplink=\"' + p.id + '\">باز کردن</button></div>' : '') /* v2.22-LINK */")
rep(T, "  el.querySelectorAll('[data-mzparch]').forEach(b => b.onclick = () => { const p = projectById(b.dataset.mzparch); if (p) mzArchiveProject(p, b.dataset.arch === '1'); });",
       "  el.querySelectorAll('[data-mzparch]').forEach(b => b.onclick = () => { const p = projectById(b.dataset.mzparch); if (p) mzArchiveProject(p, b.dataset.arch === '1'); });\n  el.querySelectorAll('[data-mzplink]').forEach(b => b.onclick = ev => { ev.stopPropagation(); const p = projectById(b.dataset.mzplink); if (p) openProjectLink(p); }); /* v2.22-LINK */")

# ---- 1f. opened-project link bar on the board ----
rep(T, "  const list = mzFilteredTasks();\n  board.innerHTML = ['todo', 'doing', 'done'].map(st => {",
       "  const list = mzFilteredTasks();\n  const _lp = mzProjectFilter ? projectById(mzProjectFilter) : null;\n  const _lbar = (_lp && projectLinkLabel(_lp)) ? '<div class=\"mz-linkbar\">پروژه باز: <b>' + esc(_lp.name) + '</b> • متصل به: ' + esc(projectLinkLabel(_lp)) + ' <button type=\"button\" class=\"btn btn-sm\" id=\"mzLinkBarOpen\">باز کردن</button></div>' : ''; /* v2.22-LINK */\n  board.innerHTML = _lbar + ['todo', 'doing', 'done'].map(st => {")
rep(T, "  bindMzCardEvents(board);\n}\n// رندر فهرست میزکار.",
       "  bindMzCardEvents(board);\n  const _lbo = document.getElementById('mzLinkBarOpen'); if (_lbo) _lbo.onclick = () => openProjectLink(_lp); /* v2.22-LINK */\n}\n// رندر فهرست میزکار.")

# ---- 1g. CSS for the link bar ----
rep(T, ".mz-card .mz-acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }",
       ".mz-card .mz-acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }\n.mz-linkbar { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 12px; margin-bottom: 10px; font-size: 14px; } /* v2.22-LINK */")

# ================= 0c. item 14 — final name (user decision, 23 آبان 1405) =================
# «پنل تنظیمات», not «پنل مدیریتی». Rename only — structure and cards
# untouched. The v2.21-MGMT-PANEL markers stay (provenance, not a
# user-visible name). Frozen v2.21 artifacts (built-v2.21.html, the dark-pass
# probe, old run logs, the restore-test fixture) keep the old name — they
# describe v2.21 as it shipped.
def rep_all(path, old, new):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    n = t.count(old)
    if n == 0:
        assert new in t, f'{path}: neither old nor new found: {old[:60]!r}'
        print(f'SKIP (already renamed): {path}: {old[:60]!r}')
        return
    with open(path, 'w', encoding='utf-8') as f:
        f.write(t.replace(old, new))
    print(f'OK(rename x{n}): {path}: {old[:40]!r} -> {new[:40]!r}')

rep_all(T, 'پنل مدیریتی', 'پنل تنظیمات')
rep_all('driver/check-v221.js', 'پنل مدیریتی', 'پنل تنظیمات')

# ================= 2. item 4 — website monitoring + traffic =================
# Traffic volume cannot be measured from outside: it is recorded manually
# from the web server's own stats (status page / access log / on-server
# agent). Monitoring = status + response time + SSL expiry, like servers.
# ---- 2a. normalizeServer: traffic fields ----
rep(T, "  s.contractEnd = s.contractEnd || ''; /* v2.21-SSL: اتمام قرارداد */",
       "  s.contractEnd = s.contractEnd || ''; /* v2.21-SSL */\n  s.trafficSource = ['manual', 'statuspage', 'agent'].indexOf(s.trafficSource) >= 0 ? s.trafficSource : ''; s.trafficNote = s.trafficNote || ''; s.trafficUpdatedAt = s.trafficUpdatedAt || ''; /* v2.22-TRAFFIC (item 4): منبع و مقدار آمار ترافیک وبسایت — فقط دستی/صفحه وضعیت/ایجنت؛ ترافیک از بیرون اندازه گرفته نمی‌شود */")

# ---- 2b. helpers ----
rep(T, "function openServerDetail(id) {",
"""// منبع آمار ترافیک وبسایت، به فارسی.
// Traffic source label (FA).
function trafficSourceFa(s) {
  return s.trafficSource === 'manual' ? 'دستی' : s.trafficSource === 'statuspage' ? 'صفحه وضعیت' : s.trafficSource === 'agent' ? 'ایجنت روی سرور' : 'ثبت نشده';
}
// متن نمایشی ترافیک وبسایت.
// Traffic display text for a webserver.
function trafficText(s) {
  if (!s.trafficNote) return '—';
  return trafficSourceFa(s) + ': ' + s.trafficNote + (s.trafficUpdatedAt ? ' (' + faNum(String(s.trafficUpdatedAt).slice(0, 10)) + ')' : '');
}
function openServerDetail(id) {""")

# ---- 2c. server form: traffic fields (webserver only) ----
rep(T, '        <label class="ssl-contract-field" style="display:none">اتمام قرارداد<input type="date" id="sContractEnd"></label> <!-- v2.21-SSL -->',
       '        <label class="ssl-contract-field" style="display:none">اتمام قرارداد<input type="date" id="sContractEnd"></label> <!-- v2.21-SSL -->\n        <label class="traffic-field" style="display:none">منبع آمار ترافیک<select id="sTrafficSource"><option value="">— ثبت نشده —</option><option value="manual">دستی (از آمار وب‌سرور)</option><option value="statuspage">صفحه وضعیت وب‌سرور</option><option value="agent">ایجنت روی سرور</option></select></label>\n        <label class="traffic-field" style="display:none">آمار ترافیک<input id="sTrafficNote" placeholder="مثلاً: ماه گذشته ۱۲ گیگابایت — از پنل هاست"></label> <!-- v2.22-TRAFFIC -->')
rep(T, '      </div>\n      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="sNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>',
       '      </div>\n      <p class="hint traffic-field">حجم ترافیک وبسایت از بیرون دیده نمی‌شود؛ مقدار را از آمار خود وب‌سرور (صفحه وضعیت، لاگ دسترسی یا ایجنت روی سرور) بگیر و اینجا ثبت کن.</p>\n      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="sNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>')

# ---- 2d. toggles + fill + save ----
rep(T, "    document.querySelectorAll('.ssl-contract-field').forEach(l => l.style.display = (ev.target.value === 'system' || ev.target.value === 'webserver') ? '' : 'none'); /* v2.21-SSL */",
       "    document.querySelectorAll('.ssl-contract-field').forEach(l => l.style.display = (ev.target.value === 'system' || ev.target.value === 'webserver') ? '' : 'none'); /* v2.21-SSL */\n    document.querySelectorAll('.traffic-field').forEach(l => l.style.display = (ev.target.value === 'webserver') ? '' : 'none'); /* v2.22-TRAFFIC */")
rep(T, "    document.querySelectorAll('.ssl-contract-field').forEach(l => l.style.display = (s.kind === 'system' || s.kind === 'webserver') ? '' : 'none'); /* v2.21-SSL */",
       "    document.querySelectorAll('.ssl-contract-field').forEach(l => l.style.display = (s.kind === 'system' || s.kind === 'webserver') ? '' : 'none'); /* v2.21-SSL */\n    document.querySelectorAll('.traffic-field').forEach(l => l.style.display = (s.kind === 'webserver') ? '' : 'none'); /* v2.22-TRAFFIC */")
rep(T, "document.getElementById('sSslExpiry').value = s.sslExpiry || ''; document.getElementById('sContractStart').value = s.contractStart || ''; document.getElementById('sContractEnd').value = s.contractEnd || '';",
       "document.getElementById('sSslExpiry').value = s.sslExpiry || ''; document.getElementById('sContractStart').value = s.contractStart || ''; document.getElementById('sContractEnd').value = s.contractEnd || '';\n    document.getElementById('sTrafficSource').value = s.trafficSource || ''; document.getElementById('sTrafficNote').value = s.trafficNote || ''; /* v2.22-TRAFFIC */")
rep(T, "  rec.sslExpiry = document.getElementById('sSslExpiry').value || ''; rec.contractStart = document.getElementById('sContractStart').value || ''; rec.contractEnd = document.getElementById('sContractEnd').value || ''; /* v2.21-SSL */",
       "  rec.sslExpiry = document.getElementById('sSslExpiry').value || ''; rec.contractStart = document.getElementById('sContractStart').value || ''; rec.contractEnd = document.getElementById('sContractEnd').value || ''; /* v2.21-SSL */\n  const _tn = document.getElementById('sTrafficNote').value || ''; if (_tn !== (rec.trafficNote || '')) rec.trafficUpdatedAt = new Date().toISOString().slice(0, 10); rec.trafficSource = document.getElementById('sTrafficSource').value || ''; rec.trafficNote = _tn; /* v2.22-TRAFFIC: trafficUpdatedAt only moves when the note changes */")

# ---- 2e. server detail card: traffic row (webserver only) ----
rep(T, " + (s.contractStart ? 'از ' + fmtJalali(s.contractStart) + ' ' : '') + 'تا ' + contractStatusText(s.contractEnd) + '</dd>' : '') /* v2.21-SSL */",
       " + (s.contractStart ? 'از ' + fmtJalali(s.contractStart) + ' ' : '') + 'تا ' + contractStatusText(s.contractEnd) + '</dd>' : '') /* v2.21-SSL */\n    + ((s.kind === 'webserver') ? '<dt>ترافیک وبسایت</dt><dd>' + esc(trafficText(s)) + '</dd>' : '') /* v2.22-TRAFFIC */")

# ---- 2f. website monitor box + render + refresh hooks ----
rep(T, '      <div class="box-body"><div class="kpi-row" id="serverKpis"><p class="meta">در حال بارگذاری…</p></div><p class="hint" id="serverMonitorHint"></p></div>\n    </div>',
       '      <div class="box-body"><div class="kpi-row" id="serverKpis"><p class="meta">در حال بارگذاری…</p></div><p class="hint" id="serverMonitorHint"></p></div>\n    </div>\n    <div class="box">\n      <div class="box-header"><h3 class="box-title">مانیتور وبسایت‌ها</h3><button class="btn ghost" id="websiteCheckAllBtn" type="button">بررسی همه وبسایت‌ها</button></div>\n      <div class="box-body"><div id="websiteMonitorBox"><p class="meta">در حال بارگذاری…</p></div><p class="hint">وضعیت، زمان پاسخ و انقضای SSL وبسایت‌ها مثل سرورها پایش می‌شود؛ حجم ترافیک از بیرون دیده نمی‌شود و از آمار خود وب‌سرور ثبت می‌شود.</p></div>\n    </div> <!-- v2.22-MONITOR -->')
rep(T, "function renderServers() {",
"""/* ---- v2.22-MONITOR (item 4): مانیتور وبسایت‌ها ---- */
// Websites are monitored like servers (status + response time + SSL expiry);
// traffic volume is NOT measured — it is recorded from the web server's
// own stats (see trafficText / the server form).
function renderWebsiteMonitor() {
  const box = document.getElementById('websiteMonitorBox'); if (!box) return;
  const webs = scopedServers().filter(s => s.kind === 'webserver');
  if (!webs.length) { box.innerHTML = '<p class="meta">هنوز وب‌سروری ثبت نشده است — از «سرور تازه» با نوع «وب‌سرور» اضافه کن.</p>'; return; }
  let html = '<table class="table snipe-mini"><thead><tr><th>وبسایت</th><th>وضعیت</th><th>زمان پاسخ</th><th>آخرین بررسی</th><th>انقضای SSL</th><th>ترافیک</th><th>اقدام</th></tr></thead><tbody>';
  webs.forEach(s => {
    html += '<tr><td>' + esc(s.name || '') + (s.host ? '<br><span class="meta" dir="ltr">' + esc(s.host) + '</span>' : '') + '</td>'
      + '<td>' + serverStatusFa(serverEffStatus(s)) + '</td>'
      + '<td>' + ((s.latencyMs !== null && s.latencyMs !== undefined) ? faNum(s.latencyMs) + ' م‌ث' : '—') + '</td>'
      + '<td>' + (s.lastCheck ? faNum(String(s.lastCheck).slice(0, 10)) + ' ' + faNum(String(s.lastCheck).slice(11, 16)) : '—') + '</td>'
      + '<td>' + sslStatusText(s.sslExpiry) + '</td>'
      + '<td>' + esc(trafficText(s)) + '</td>'
      + '<td><button type="button" class="btn btn-sm" data-webcheck="' + esc(s.id) + '">بررسی الان</button></td></tr>';
  });
  html += '</tbody></table>';
  box.innerHTML = html;
  box.querySelectorAll('[data-webcheck]').forEach(b => b.onclick = () => requireAdmin('بررسی وبسایت', () => checkServerNow(b.dataset.webcheck), 'op'));
}
function renderServers() {""")
rep(T, "  renderServerList();\n}\n/* ---- form ---- */",
       "  renderServerList();\n  renderWebsiteMonitor(); /* v2.22-MONITOR */\n}\n/* ---- form ---- */")
rep(T, "  renderServerList(); updateNotifBadges();",
       "  renderServerList(); updateNotifBadges();\n  renderWebsiteMonitor(); /* v2.22-MONITOR: refresh the website table after every probe */")
rep(T, "  document.getElementById('serverCheckAllBtn').onclick = () => requireAdmin('بررسی همه سرورها', () => { servers.forEach(s => checkServerNow(s.id)); }, 'op');",
       "  document.getElementById('serverCheckAllBtn').onclick = () => requireAdmin('بررسی همه سرورها', () => { servers.forEach(s => checkServerNow(s.id)); }, 'op');\n  document.getElementById('websiteCheckAllBtn').onclick = () => requireAdmin('بررسی همه وبسایت‌ها', () => { scopedServers().filter(s => s.kind === 'webserver').forEach(s => checkServerNow(s.id)); }, 'op'); /* v2.22-MONITOR */")

# ---- 2g. server Excel export: two traffic columns ----
rep(T, "const SERVER_EXPORT_HEADERS = ['ردیف', 'نام', 'نوع', 'هاست/IP', 'پورت', 'آدرس سامانه', 'واحد', 'محل', 'مسئول', 'درخواست‌کننده', 'پشتیبان', 'دارایی مرتبط', 'سرور میزبان', 'وضعیت', 'آخرین بررسی', 'انقضای SSL', 'شروع قرارداد', 'اتمام قرارداد', 'تأخیر (م‌ث)']; /* v2.21-SSL */",
       "const SERVER_EXPORT_HEADERS = ['ردیف', 'نام', 'نوع', 'هاست/IP', 'پورت', 'آدرس سامانه', 'واحد', 'محل', 'مسئول', 'درخواست‌کننده', 'پشتیبان', 'دارایی مرتبط', 'سرور میزبان', 'وضعیت', 'آخرین بررسی', 'انقضای SSL', 'شروع قرارداد', 'اتمام قرارداد', 'تأخیر (م‌ث)', 'منبع ترافیک', 'آمار ترافیک']; /* v2.22-TRAFFIC */")
rep(T, ", (s.latencyMs !== null && s.latencyMs !== undefined) ? String(s.latencyMs) : '']);",
       ", (s.latencyMs !== null && s.latencyMs !== undefined) ? String(s.latencyMs) : '', trafficSourceFa(s), s.trafficNote || '']); /* v2.22-TRAFFIC */")

# ================= 3. item 13 — global app log + debug toggle =================
rep(T, "function logChange(action, kind, target, summary, meta) {",
"""/* ---- v2.22-DEBUG (item 13): لاگ سراسری نرم‌افزار + کلید دیباگ ---- */
// The log lives in memory (last 500 entries); the newest 200 are also kept
// in localStorage, so a log survives a reload and can be sent to support.
// Errors are ALWAYS recorded; routine events only while debug is on.
const APP_LOG_MAX = 500, APP_LOG_KEEP = 200, APP_LOG_KEY = 'kb-applog-v1', APP_DEBUG_KEY = 'kb-debug-v1';
let APP_LOG = [];
try { APP_LOG = JSON.parse(localStorage.getItem(APP_LOG_KEY) || '[]'); if (!Array.isArray(APP_LOG)) APP_LOG = []; } catch (e) { APP_LOG = []; }
function isAppDebug() { try { return localStorage.getItem(APP_DEBUG_KEY) === '1'; } catch (e) { return false; } }
function setAppDebug(on) { try { localStorage.setItem(APP_DEBUG_KEY, on ? '1' : '0'); } catch (e) {} appLog('debug', 'حالت دیباگ ' + (on ? 'روشن شد' : 'خاموش شد')); renderDebugSection(); }
function appLog(kind, msg, detail) {
  const e = { at: new Date().toISOString(), kind: kind, msg: String(msg || ''), detail: (detail === undefined || detail === null) ? '' : String(detail) };
  APP_LOG.push(e);
  if (APP_LOG.length > APP_LOG_MAX) APP_LOG.splice(0, APP_LOG.length - APP_LOG_MAX);
  try { localStorage.setItem(APP_LOG_KEY, JSON.stringify(APP_LOG.slice(-APP_LOG_KEEP))); } catch (err) {}
  renderAppLog();
}
function appLogText(list) {
  return (list || APP_LOG).map(e => '[' + e.at + '] [' + e.kind + '] ' + e.msg + (e.detail ? ' — ' + e.detail : '')).join('\\n');
}
function renderAppLog() {
  const box = document.getElementById('appLogList'); if (!box) return;
  const items = APP_LOG.slice(-50).reverse();
  box.innerHTML = items.length ? items.map(e => '<p class="le"><span class="meta" dir="ltr">' + esc(e.at.slice(0, 19).replace('T', ' ')) + '</span> <b>[' + esc(e.kind) + ']</b> ' + esc(e.msg) + (e.detail ? ' <span class="meta">' + esc(e.detail) + '</span>' : '') + '</p>').join('') : '<p class="meta">هنوز موردی ثبت نشده است.</p>';
}
function downloadAppLog() { downloadBlob(new Blob([appLogText() + '\\n'], { type: 'text/plain;charset=utf-8' }), 'kb-app-log-' + new Date().toISOString().slice(0, 10) + '.log'); toast('لاگ دانلود شد.'); }
async function copyAppLog() { try { await navigator.clipboard.writeText(appLogText()); toast('لاگ کپی شد.'); } catch (e) { toast('کپی نشد — از «دانلود لاگ» استفاده کن.'); } }
function clearAppLog() { if (!confirm('لاگ سراسری پاک شود؟')) return; APP_LOG = []; try { localStorage.removeItem(APP_LOG_KEY); } catch (e) {} renderAppLog(); toast('لاگ پاک شد.'); }
// Binds the debug section (once) and refreshes its state + list.
function renderDebugSection() {
  const t = document.getElementById('debugToggle'); if (!t) return;
  t.checked = isAppDebug();
  const st = document.getElementById('debugStatus');
  if (st) st.textContent = isAppDebug() ? 'حالت دیباگ روشن است — اتفاق‌ها ثبت می‌شوند.' : 'حالت دیباگ خاموش است — فقط خطاها ثبت می‌شوند.';
  if (!t.dataset.wired) {
    t.dataset.wired = '1';
    t.onchange = () => setAppDebug(t.checked);
    const cb = document.getElementById('appLogCopyBtn'); if (cb) cb.onclick = copyAppLog;
    const db = document.getElementById('appLogDownloadBtn'); if (db) db.onclick = downloadAppLog;
    const xb = document.getElementById('appLogClearBtn'); if (xb) xb.onclick = clearAppLog;
  }
  renderAppLog();
}
// Always-on error capture: errors reach the log even with debug off.
window.addEventListener('error', ev => { try { appLog('error', ev.message || 'خطای ناشناخته', (ev.filename || '') + ':' + (ev.lineno || '')); } catch (e) {} });
window.addEventListener('unhandledrejection', ev => { try { appLog('error', 'Promise ردشده: ' + (ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason || ''))); } catch (e) {} });
(function () { const _ce = console.error, _cw = console.warn; console.error = function () { try { appLog('error', Array.prototype.map.call(arguments, x => { try { return typeof x === 'string' ? x : JSON.stringify(x); } catch (e) { return String(x); } }).join(' ')); } catch (e) {} return _ce.apply(console, arguments); }; console.warn = function () { try { appLog('warn', Array.prototype.map.call(arguments, x => { try { return typeof x === 'string' ? x : JSON.stringify(x); } catch (e) { return String(x); } }).join(' ')); } catch (e) {} return _cw.apply(console, arguments); }; })();
function logChange(action, kind, target, summary, meta) {""")

# ---- 3a. trace hooks (routine events — only while debug is on) ----
rep(T, "  changeLog.unshift({ id: 'H-' + Date.now().toString(36) + '-' + randHex(4), ts: new Date().toISOString(), actor: getActor(), role: getRole(), action, kind, target: target || '', summary: summary || '', meta: meta || null }); /*STAGE2-P1: meta {recId, itemId} for per-record/per-item history */",
       "  changeLog.unshift({ id: 'H-' + Date.now().toString(36) + '-' + randHex(4), ts: new Date().toISOString(), actor: getActor(), role: getRole(), action, kind, target: target || '', summary: summary || '', meta: meta || null }); /*STAGE2-P1: meta {recId, itemId} for per-record/per-item history */\n  if (isAppDebug()) appLog('change', action + ' ' + kind + ' ' + target, summary); /* v2.22-DEBUG */")
rep(T, "  s.lastCheck = new Date().toISOString();",
       "  s.lastCheck = new Date().toISOString();\n  if (isAppDebug()) appLog('probe', 'پایش سرور ' + (s.name || s.id), serverEffStatus(s) + ' • ' + ((s.latencyMs !== null && s.latencyMs !== undefined) ? s.latencyMs + 'ms' : '—')); /* v2.22-DEBUG */")
rep(T, "function showView(v, pushHash) {",
       "function showView(v, pushHash) {\n  if (isAppDebug()) appLog('view', 'نمایش ' + v); /* v2.22-DEBUG */")
rep(T, "  all[coll + ':' + id] = { collection: coll, id: id, data: data, ts: new Date().toISOString() };\n  v2LsPut('kb-conflicts-v2', JSON.stringify(all));",
       "  all[coll + ':' + id] = { collection: coll, id: id, data: data, ts: new Date().toISOString() };\n  v2LsPut('kb-conflicts-v2', JSON.stringify(all));\n  if (isAppDebug()) appLog('sync', 'تعارض همگام‌سازی (409)', coll + ':' + id); /* v2.22-DEBUG */")
rep(T, "  items.forEach(function (it) {\n    all[it.collection + ':' + it.id] = { collection: it.collection, id: it.id, data: it.data, ts: new Date().toISOString() };\n  });\n  v2LsPut('kb-conflicts-v2', JSON.stringify(all));",
       "  items.forEach(function (it) {\n    all[it.collection + ':' + it.id] = { collection: it.collection, id: it.id, data: it.data, ts: new Date().toISOString() };\n  });\n  v2LsPut('kb-conflicts-v2', JSON.stringify(all));\n  if (isAppDebug()) appLog('sync', 'تعارض همگام‌سازی (409)', items.length + ' مورد'); /* v2.22-DEBUG */")

# ---- 3b. settings: «لاگ و دیباگ» card + section (supervisor only) ----
rep(T, '<!--v2.11-DELIVERY-->',
       '<!--v2.11-DELIVERY-->\n  <button type="button" class="set-card" data-setsec="debug" onclick="showSettingsSection(\'debug\');renderDebugSection()"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17l6-6-6-6M12 19h8"/></svg><span class="set-tx"><b>لاگ و دیباگ</b><span class="set-d">لاگ سراسری و حالت دیباگ</span></span></button> <!--v2.22-DEBUG-->')
rep(T, '    <div id="deliverySettingsBox"></div>\n  </div>\n  </div>\n  <div class="set-sec ss-sec" data-setsec="server">',
       '    <div id="deliverySettingsBox"></div>\n  </div>\n  <div class="set-sec admin-sec" data-setsec="debug">\n    <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection(\'\')">← بازگشت به کارت‌ها</button>\n    <h3>لاگ و دیباگ</h3>\n    <p class="hint">وقتی «حالت دیباگ» روشن باشد، اتفاق‌های مهم سامانه (تغییرها، پایش سرورها، جابه‌جایی نما، تعارض همگام‌سازی) در لاگ سراسری ثبت می‌شوند. خطاها همیشه ثبت می‌شوند — حتی وقتی دیباگ خاموش است. برای گزارش مشکل، لاگ را کپی یا دانلود کن و بفرست.</p>\n    <label><input type="checkbox" id="debugToggle"> حالت دیباگ روشن باشد</label>\n    <p class="hint" id="debugStatus"></p>\n    <div class="row"><button class="btn ghost" id="appLogCopyBtn" type="button">کپی لاگ</button> <button class="btn ghost" id="appLogDownloadBtn" type="button">دانلود لاگ (.log)</button> <button class="btn ghost" id="appLogClearBtn" type="button">پاک‌کردن لاگ</button></div>\n    <div class="app-log" id="appLogList"><p class="meta">هنوز موردی ثبت نشده است.</p></div>\n  </div> <!--v2.22-DEBUG-->\n  </div>\n  <div class="set-sec ss-sec" data-setsec="server">')
rep(T, "  refreshBackupSettings();\n}",
       "  refreshBackupSettings();\n  renderDebugSection(); /* v2.22-DEBUG: the panel is supervisor-only, so this section is too */\n}")

# ---- 3c. CSS for the log list ----
rep(T, ".mz-linkbar { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 12px; margin-bottom: 10px; font-size: 14px; } /* v2.22-LINK */",
       ".mz-linkbar { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 12px; margin-bottom: 10px; font-size: 14px; } /* v2.22-LINK */\n.app-log { max-height: 320px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 12px; margin-top: 10px; } /* v2.22-DEBUG */\n.app-log .le { margin: 4px 0; font-size: 13px; }")

# ================= 4. item 17 — instant report builder (on the unified report) =================
# The builder rides on the existing unified report (unifiedReportData +
# unifiedXlsxSheets + downloadUnifiedReportJson + print): same role rules,
# same data — only the section/filter choice is new, and CSV is added.
# Role rules are exactly those of openUnifiedReport: role-sw never sees
# users/assets/access-reviews/recent-changes; loginLog is own-only for low
# ranks and performance is own-row-only for op/sw (both enforced inside
# unifiedReportData). NOTE: the XLSX has no accessReviews sheet (body +
# JSON only) — that is the v2.21 shape, kept as-is.
# ---- 4a. dialog: builder area + CSV button ----
rep(T, '  <p class="hint">وضعیت لحظه‌ای سرورها، سامانه‌ها، کاربران، تیکت‌ها و دارایی‌ها — در یک جا.</p>',
       '  <p class="hint">وضعیت لحظه‌ای سرورها، سامانه‌ها، کاربران، تیکت‌ها و دارایی‌ها — در یک جا.</p>\n  <div id="reportBuilder"></div><!-- v2.22-REPORT -->')
rep(T, '    <button class="btn" id="reportJsonBtn">دانلود JSON</button>',
       '    <button class="btn" id="reportJsonBtn">دانلود JSON</button>\n    <button class="btn" id="reportCsvBtn">دانلود CSV</button> <!-- v2.22-REPORT -->')

# ---- 4b. builder helpers + reportBodyHtml (before openUnifiedReport) ----
rep(T, "// بازکردن گزارش یکپارچه.\n// Opens the unified report.\nfunction openUnifiedReport() {",
"""/* ---- v2.22-REPORT (item 17): گزارش‌ساز لحظه‌ای ---- */
// Report sections (same order as the body); sw:false = hidden from role-sw,
// exactly like openUnifiedReport.
const REPORT_SECTIONS = [
  { key: 'summary', title: 'خلاصه' },
  { key: 'performance', title: 'عملکرد راهبرها' },
  { key: 'usersByUnit', title: 'کاربران بر اساس واحد', sw: false },
  { key: 'assetsByUnit', title: 'اقلام بر اساس واحد', sw: false },
  { key: 'servers', title: 'وضعیت سرورها' },
  { key: 'tickets', title: 'تیکت‌ها' },
  { key: 'accessReviews', title: 'بررسی‌های جابه‌جایی', sw: false },
  { key: 'loginLog', title: 'تاریخچه ورود' },
  { key: 'recentChanges', title: 'تغییرهای اخیر', sw: false },
];
function reportAvailableSections() {
  const isSw = admin.roleId === 'role-sw';
  return REPORT_SECTIONS.filter(s => !isSw || s.sw !== false);
}
// Loads the saved builder choice (all available sections on by default).
function reportLoadSel() {
  const avail = reportAvailableSections();
  const sel = { sections: {}, ticketFilter: 'all', serverFilter: 'all' };
  avail.forEach(s => sel.sections[s.key] = true);
  try {
    const saved = JSON.parse(localStorage.getItem('kb-report-builder-v1') || 'null');
    if (saved && saved.sections) avail.forEach(s => { if (typeof saved.sections[s.key] === 'boolean') sel.sections[s.key] = saved.sections[s.key]; });
    if (saved && ['all', 'open', 'breached'].indexOf(saved.ticketFilter) >= 0) sel.ticketFilter = saved.ticketFilter;
    if (saved && ['all', 'up', 'down', 'unknown'].indexOf(saved.serverFilter) >= 0) sel.serverFilter = saved.serverFilter;
  } catch (e) {}
  return sel;
}
function reportSaveSel(sel) { try { localStorage.setItem('kb-report-builder-v1', JSON.stringify(sel)); } catch (e) {} window.__reportSel = sel; }
// Filtered lists for the XLSX sheets (same filters as the body).
function reportFilteredTickets() {
  const sel = window.__reportSel || reportLoadSel();
  let list = scopedTickets();
  if (sel.ticketFilter === 'open') list = list.filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0);
  if (sel.ticketFilter === 'breached') list = list.filter(t => ticketSlaState(t) === 'breached');
  return list;
}
function reportFilteredServers() {
  const sel = window.__reportSel || reportLoadSel();
  let list = scopedServers();
  if (sel.serverFilter === 'up') list = list.filter(s => serverEffStatus(s) === 'up');
  if (sel.serverFilter === 'down') list = list.filter(s => serverEffStatus(s) === 'down');
  if (sel.serverFilter === 'unknown') list = list.filter(s => serverEffStatus(s) === 'unknown');
  return list;
}
// The unified report data, reduced to the chosen sections + filters (JSON).
function reportFilteredData() {
  const sel = window.__reportSel || reportLoadSel();
  const d = unifiedReportData();
  const out = { generatedAt: d.generatedAt, generatedBy: d.generatedBy };
  if (sel.sections.summary) { out.counts = d.counts; out.ticketKpis = d.ticketKpis; }
  if (sel.sections.usersByUnit) { out.usersByUnit = d.usersByUnit; out.users = d.users; }
  if (sel.sections.assetsByUnit) { out.assetsByUnit = d.assetsByUnit; out.deliveries = d.deliveries; }
  if (sel.sections.servers) out.servers = d.servers.filter(s => sel.serverFilter === 'all' || s.status === sel.serverFilter);
  if (sel.sections.tickets) out.tickets = d.tickets.filter(t => sel.ticketFilter === 'all' || (sel.ticketFilter === 'open' ? ['new', 'open', 'pending'].indexOf(t.status) >= 0 : t.sla === 'breached'));
  if (sel.sections.accessReviews) out.accessReviews = d.accessReviews;
  if (sel.sections.performance) out.performance = d.performance;
  if (sel.sections.loginLog) out.loginLog = d.loginLog;
  if (sel.sections.recentChanges) out.recentChanges = d.recentChanges;
  return out;
}
// The report body, built from the current selection (same HTML as v2.21,
// only sectioned + filtered — print/PDF follow the body, so they follow it).
function reportBodyHtml(d, sel) {
  sel = sel || window.__reportSel || reportLoadSel();
  const rows = (obj) => Object.keys(obj).sort().map(k => '<tr><td>' + esc(k) + '</td><td>' + faNum(obj[k]) + '</td></tr>').join('');
  const srv = d.servers.filter(s => sel.serverFilter === 'all' || s.status === sel.serverFilter);
  const tks = d.tickets.filter(t => sel.ticketFilter === 'all' || (sel.ticketFilter === 'open' ? ['new', 'open', 'pending'].indexOf(t.status) >= 0 : t.sla === 'breached'));
  let h = '<p class="meta">تهیه‌شده: ' + esc(fmtJalaliDT(d.generatedAt)) + ' • توسط: ' + esc(d.generatedBy) + '</p>';
  if (sel.sections.summary) {
    h += '<h4>خلاصه</h4><table class="snipe-mini"><tbody>'
      + '<tr><td>سرورها</td><td>' + faNum(d.counts.servers) + ' (' + faNum(d.counts.serversUp) + ' در دسترس، ' + faNum(d.counts.serversDown) + ' قطع)</td></tr>'
      + '<tr><td>سامانه‌ها</td><td>' + faNum(d.counts.systems) + '</td></tr>'
      + (admin.roleId === 'role-sw' ? '' : '<tr><td>کاربران</td><td>' + faNum(d.counts.users) + '</td></tr>')
      + '<tr><td>تیکت‌ها</td><td>' + faNum(d.counts.tickets) + ' (' + faNum(d.counts.ticketsOpen) + ' باز، ' + faNum(d.counts.ticketsBreached) + ' نقض SLA)</td></tr>'
      + (admin.roleId === 'role-sw' ? '' : '<tr><td>تحویل‌ها / اقلام</td><td>' + faNum(d.counts.deliveries) + ' / ' + faNum(d.counts.items) + '</td></tr>')
      + (admin.roleId === 'role-sw' ? '' : '<tr><td>تجهیزات شبکه</td><td>' + faNum(d.counts.netEquip) + '</td></tr>')
      + '<tr><td>پایبندی SLA</td><td>' + faNum(d.ticketKpis.slaPct) + '٪</td></tr>'
      + '</tbody></table>';
  }
  if (sel.sections.performance) {
    h += '<h4>عملکرد راهبرها</h4>' + (d.performance.length ? '<table class="snipe-mini"><thead><tr><th>راهبر</th><th>نقش</th><th>تیکت باز</th><th>حل‌شده</th><th>بسته‌شده</th><th>میانگین اولین پاسخ (ساعت)</th></tr></thead><tbody>' + d.performance.map(p => '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.role || '—') + '</td><td>' + faNum(p.open) + '</td><td>' + faNum(p.resolved) + '</td><td>' + faNum(p.closed) + '</td><td>' + (p.avgRespH === null ? '—' : faNum(Math.round(p.avgRespH * 10) / 10)) + '</td></tr>').join('') + '</tbody></table>' : '<p class="meta">راهبری نیست.</p>');
  }
  if (sel.sections.usersByUnit && admin.roleId !== 'role-sw') h += '<h4>کاربران بر اساس واحد</h4><table class="snipe-mini"><tbody>' + rows(d.usersByUnit) + '</tbody></table>';
  if (sel.sections.assetsByUnit && admin.roleId !== 'role-sw') h += '<h4>اقلام بر اساس واحد</h4><table class="snipe-mini"><tbody>' + rows(d.assetsByUnit) + '</tbody></table>';
  if (sel.sections.servers) h += '<h4>وضعیت سرورها</h4><table class="snipe-mini"><thead><tr><th>نام</th><th>نوع</th><th>وضعیت</th><th>آخرین بررسی</th><th>انقضای SSL</th><th>اتمام قرارداد</th></tr></thead><tbody>' + srv.map(s => '<tr><td>' + esc(s.name) + '</td><td>' + serverKindFa(s) + '</td><td>' + serverStatusFa(serverEffStatus(s)) + '</td><td>' + (s.lastCheck ? esc(fmtJalaliDT(s.lastCheck)) : '—') + '</td><td>' + (s.sslExpiry ? esc(fmtJalali(s.sslExpiry)) : '—') + '</td><td>' + (s.contractEnd ? esc(fmtJalali(s.contractEnd)) : '—') + '</td></tr>').join('') + '</tbody></table>';
  if (sel.sections.tickets) h += '<h4>تیکت‌ها</h4><table class="snipe-mini"><thead><tr><th>کد</th><th>عنوان</th><th>وضعیت</th><th>مسئول</th><th>SLA</th></tr></thead><tbody>' + tks.map(t => '<tr><td>' + esc(t.code || '') + '</td><td>' + esc(t.title) + '</td><td>' + TICKET_STATUS_FA[t.status] + '</td><td>' + esc(t.assignee) + '</td><td>' + (t.sla === 'breached' ? 'نقض‌شده' : 'در SLA') + '</td></tr>').join('') + '</tbody></table>';
  if (sel.sections.accessReviews && admin.roleId !== 'role-sw') h += '<h4>بررسی‌های جابه‌جایی</h4>' + (d.accessReviews.length ? '<table class="snipe-mini"><thead><tr><th>کاربر</th><th>از</th><th>به</th><th>وضعیت</th><th>نتیجه</th></tr></thead><tbody>' + d.accessReviews.map(r => '<tr><td>' + esc(r.user) + '</td><td>' + esc(r.from || '—') + '</td><td>' + esc(r.to || '—') + '</td><td>' + (r.status === 'decided' ? 'انجام‌شده' : 'در انتظار') + '</td><td>' + esc(r.note || '—') + '</td></tr>').join('') + '</tbody></table>' : '<p class="meta">بررسی‌ای نیست.</p>');
  if (sel.sections.loginLog) h += '<h4>تاریخچه ورود (۱۰ مورد آخر)</h4>' + (d.loginLog.length ? '<table class="snipe-mini"><thead><tr><th>زمان</th><th>کاربر</th><th>نقش</th><th>دسترسی‌ها</th></tr></thead><tbody>' + d.loginLog.map(l => '<tr><td>' + esc(fmtJalaliDT(l.ts)) + '</td><td>' + esc(l.name || '—') + '</td><td>' + esc(l.role || '—') + '</td><td>' + esc((l.caps || []).map(c => CAP_FA[c] || c).join('، ') || '—') + '</td></tr>').join('') + '</tbody></table>' : '<p class="meta">ورودی نیست.</p>');
  if (sel.sections.recentChanges && admin.roleId !== 'role-sw') h += '<h4>تغییرهای اخیر (۱۰ مورد آخر)</h4>' + (d.recentChanges.length ? '<table class="snipe-mini"><thead><tr><th>زمان</th><th>راهبر</th><th>عمل</th><th>هدف</th><th>خلاصه</th></tr></thead><tbody>' + d.recentChanges.map(h2 => '<tr><td>' + esc(fmtJalaliDT(h2.ts)) + '</td><td>' + esc(h2.actor || '—') + '</td><td>' + esc(h2.action || '') + '</td><td>' + esc(h2.target || '') + '</td><td>' + esc(h2.summary || '') + '</td></tr>').join('') + '</tbody></table>' : '<p class="meta">تغییری نیست.</p>');
  return h;
}
// Renders the builder (section checkboxes + filters + build button).
function renderReportBuilder(sel) {
  const box = document.getElementById('reportBuilder'); if (!box) return;
  sel = sel || reportLoadSel();
  const avail = reportAvailableSections();
  box.innerHTML = '<h3>ساخت گزارش لحظه‌ای</h3>'
    + '<p class="hint">بخش‌هایی را که می‌خواهی در گزارش باشد تیک بزن؛ بدنه، اکسل، JSON و CSV از همین انتخاب پیروی می‌کنند.</p>'
    + '<div class="rep-checks">' + avail.map(s => '<label><input type="checkbox" data-repsec="' + s.key + '"' + (sel.sections[s.key] ? ' checked' : '') + '> ' + esc(s.title) + '</label>').join('') + '</div>'
    + '<div class="row" style="margin-top:8px"><label>تیکت‌ها <select id="repTicketFilter"><option value="all">همه</option><option value="open">فقط باز</option><option value="breached">فقط نقض SLA</option></select></label>'
    + '<label>سرورها <select id="repServerFilter"><option value="all">همه</option><option value="up">فقط در دسترس</option><option value="down">فقط قطع</option><option value="unknown">فقط نامشخص</option></select></label>'
    + '<button class="btn accent" id="reportBuildBtn" type="button">ساخت گزارش</button></div>';
  document.getElementById('repTicketFilter').value = sel.ticketFilter;
  document.getElementById('repServerFilter').value = sel.serverFilter;
  document.getElementById('reportBuildBtn').onclick = () => {
    const ns = { sections: {}, ticketFilter: document.getElementById('repTicketFilter').value, serverFilter: document.getElementById('repServerFilter').value };
    box.querySelectorAll('[data-repsec]').forEach(c => ns.sections[c.dataset.repsec] = c.checked);
    reportSaveSel(ns);
    document.getElementById('reportBody').innerHTML = reportBodyHtml(unifiedReportData(), ns);
    toast('گزارش ساخته شد.');
  };
}
// CSV export of the unified report, following the current selection.
function downloadUnifiedReportCsv() {
  const sheets = unifiedXlsxSheets(window.__reportSel || reportLoadSel());
  if (!sheets.length) { toast('بخشی برای گزارش انتخاب نشده است.'); return; }
  const txt = sheets.map(sh => sh.name + '\\r\\n' + rowsToCSV(sh.rows).replace(/^\\ufeff/, '')).join('\\r\\n') + '\\r\\n';
  downloadBlob(new Blob(['\\ufeff' + txt], { type: 'text/csv;charset=utf-8' }), 'unified-report-' + new Date().toISOString().slice(0, 10) + '.csv');
  toast('گزارش CSV دانلود شد.');
}
// بازکردن گزارش یکپارچه.
// Opens the unified report.
function openUnifiedReport() {""")

# ---- 4c. openUnifiedReport: use the builder + reportBodyHtml ----
rep(T, "function openUnifiedReport() {\n  const d = unifiedReportData();",
       "function openUnifiedReport() {\n  const sel = reportLoadSel(); window.__reportSel = sel; renderReportBuilder(sel); /* v2.22-REPORT */\n  const d = unifiedReportData();")
rep_re(T, r"document\.getElementById\('reportBody'\)\.innerHTML =\n.*?const xb = document\.getElementById\('reportXlsxBtn'\);",
       "document.getElementById('reportBody').innerHTML = reportBodyHtml(d, sel);\n  const xb = document.getElementById('reportXlsxBtn');")
rep(T, "  const jb = document.getElementById('reportJsonBtn');\n  if (jb) jb.onclick = () => downloadUnifiedReportJson();",
       "  const jb = document.getElementById('reportJsonBtn');\n  if (jb) jb.onclick = () => downloadUnifiedReportJson();\n  const cb2 = document.getElementById('reportCsvBtn');\n  if (cb2) cb2.onclick = () => downloadUnifiedReportCsv(); /* v2.22-REPORT */")

# ---- 4d. XLSX sheets + JSON follow the selection ----
rep(T, "function unifiedXlsxSheets() {\n  const d = unifiedReportData();",
       "function unifiedXlsxSheets(sel) {\n  const d = unifiedReportData();\n  sel = sel || window.__reportSel || reportLoadSel(); /* v2.22-REPORT */")
rep(T, "  sheets.push({ name: 'خلاصه', rows: _sumRows });",
       "  if (sel.sections.summary) sheets.push({ name: 'خلاصه', rows: _sumRows });")
rep(T, "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'کاربران', rows: [['نام', 'نام خانوادگی', 'کد ملی', 'تلفن داخلی', 'پست', 'واحد', 'OU', 'دفتر', 'وضعیت', 'دسترسی‌های فعال']]",
       "  if (admin.roleId !== 'role-sw' && sel.sections.usersByUnit) sheets.push({ name: 'کاربران', rows: [['نام', 'نام خانوادگی', 'کد ملی', 'تلفن داخلی', 'پست', 'واحد', 'OU', 'دفتر', 'وضعیت', 'دسترسی‌های فعال']]")
rep(T, "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'دارایی', rows: deliveryExportRows(d.deliveries) });",
       "  if (admin.roleId !== 'role-sw' && sel.sections.assetsByUnit) sheets.push({ name: 'دارایی', rows: deliveryExportRows(d.deliveries) });")
rep(T, "  sheets.push({ name: 'تیکت‌ها', rows: [['کد', 'عنوان', 'وضعیت', 'اولویت', 'دسته', 'درخواست‌کننده', 'مسئول', 'ایجاد', 'مهلت حل', 'SLA']]",
       "  if (sel.sections.tickets) sheets.push({ name: 'تیکت‌ها', rows: [['کد', 'عنوان', 'وضعیت', 'اولویت', 'دسته', 'درخواست‌کننده', 'مسئول', 'ایجاد', 'مهلت حل', 'SLA']]")
rep(T, "    .concat(scopedTickets().map(t => [t.code, t.title,",
       "    .concat(reportFilteredTickets().map(t => [t.code, t.title,")
rep(T, "  sheets.push({ name: 'سرورها و سامانه‌ها', rows: [['نام', 'نوع', 'هاست', 'پورت', 'آدرس سامانه', 'واحد', 'مسئول', 'وضعیت', 'آخرین بررسی', 'انقضای SSL', 'اتمام قرارداد']]",
       "  if (sel.sections.servers) sheets.push({ name: 'سرورها و سامانه‌ها', rows: [['نام', 'نوع', 'هاست', 'پورت', 'آدرس سامانه', 'واحد', 'مسئول', 'وضعیت', 'آخرین بررسی', 'انقضای SSL', 'اتمام قرارداد']]")
rep(T, "    .concat(scopedServers().map(s => [s.name, serverKindFa(s), s.host, s.port,",
       "    .concat(reportFilteredServers().map(s => [s.name, serverKindFa(s), s.host, s.port,")
rep(T, "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'تجهیزات شبکه', rows: netEqExportRows() });",
       "  if (admin.roleId !== 'role-sw' && sel.sections.assetsByUnit) sheets.push({ name: 'تجهیزات شبکه', rows: netEqExportRows() });")
rep(T, "  sheets.push({ name: 'عملکرد راهبرها', rows: [['راهبر', 'نقش', 'تیکت باز', 'حل‌شده', 'بسته‌شده', 'میانگین اولین پاسخ (ساعت)', 'تعداد مبنای میانگین']]",
       "  if (sel.sections.performance) sheets.push({ name: 'عملکرد راهبرها', rows: [['راهبر', 'نقش', 'تیکت باز', 'حل‌شده', 'بسته‌شده', 'میانگین اولین پاسخ (ساعت)', 'تعداد مبنای میانگین']]")
rep(T, "  sheets.push({ name: 'ورودها', rows: [['زمان', 'کاربر', 'نقش', 'دسترسی‌ها', 'محدوده', 'حالت']]",
       "  if (sel.sections.loginLog) sheets.push({ name: 'ورودها', rows: [['زمان', 'کاربر', 'نقش', 'دسترسی‌ها', 'محدوده', 'حالت']]")
rep(T, "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'تغییرات', rows: [['زمان', 'راهبر', 'نقش', 'اقدام', 'نوع', 'هدف', 'خلاصه']]",
       "  if (admin.roleId !== 'role-sw' && sel.sections.recentChanges) sheets.push({ name: 'تغییرات', rows: [['زمان', 'راهبر', 'نقش', 'اقدام', 'نوع', 'هدف', 'خلاصه']]")
rep(T, "  downloadBlob(new Blob([buildMultiSheetXlsx(unifiedXlsxSheets())], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'unified-report.xlsx');",
       "  downloadBlob(new Blob([buildMultiSheetXlsx(unifiedXlsxSheets(window.__reportSel || reportLoadSel()))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'unified-report.xlsx'); /* v2.22-REPORT */")
rep(T, "  const blob = new Blob([JSON.stringify(unifiedReportData(), null, 2)], { type: 'application/json;charset=utf-8' });",
       "  const blob = new Blob([JSON.stringify(reportFilteredData(), null, 2)], { type: 'application/json;charset=utf-8' }); /* v2.22-REPORT */")

# ---- 4e. CSS for the builder ----
rep(T, ".app-log .le { margin: 4px 0; font-size: 13px; }",
       ".app-log .le { margin: 4px 0; font-size: 13px; }\n.rep-checks { display: flex; flex-wrap: wrap; gap: 8px 16px; margin: 8px 0; } .rep-checks label { font-size: 14px; } /* v2.22-REPORT */")
