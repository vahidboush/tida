#!/usr/bin/env python3
"""apply_patch_v26.py — v2.6 (inventory agent): template patches.

P1-P10 apply once (guarded by the v2.6-AGENTS marker).
Anchor-based, idempotent, fail-loud (same discipline as
apply_patch_v25.py): every replacement asserts its anchor occurs
exactly once; already-applied patches are detected by the marker
and skipped.
Usage: python3 apply_patch_v26.py [--check]   (check = dry run, no write)
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
TPL = U / 'work' / 'template-v2.html'
BUILD = U / 'build_v2.py'
MARK = 'v2.6-AGENTS'

CHECK = '--check' in sys.argv


def rep(tpl, old, new, label):
    n = tpl.count(old)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {old[:90]!r}'
    return tpl.replace(old, new, 1)


def ins_after(tpl, anchor, text, label):
    n = tpl.count(anchor)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {anchor[:90]!r}'
    i = tpl.index(anchor) + len(anchor)
    return tpl[:i] + text + tpl[i:]


def ins_before(tpl, anchor, text, label):
    n = tpl.count(anchor)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {anchor[:90]!r}'
    i = tpl.index(anchor)
    return tpl[:i] + text + tpl[i:]


AGENTS_JS = '''
/* ================= v2.6: inventory agents =================
   Rows are derived from scopedDeliveries(): every کیس item with a
   computerName (reported by kb-agent-client). Ownership comes from
   the delivery record (nationalId + ابلاغ); a pending transferAlert
   means a NEW national ID logged in and the راهبر must decide:
   temporary use or transfer. No ownership change happens here —
   the two buttons call POST /api/agents/alerts/resolve. */
function agentPCRows() {
  const rows = [];
  scopedDeliveries().forEach(d => {
    (d.items || []).forEach(it => {
      if (!it || it.item !== 'کیس' || !it.computerName) return;
      rows.push({ deliv: d, item: it });
    });
  });
  return rows;
}
function agentPendingCount() {
  return agentPCRows().filter(r => r.item.transferAlert && r.item.transferAlert.status === 'pending').length;
}
function updateAgentsBadge() {
  const b = document.getElementById('agentsBadge');
  if (!b) return;
  const n = agentPendingCount();
  b.style.display = n ? '' : 'none';
  b.textContent = faNum(n);
}
function agentRowPerson(d, it) {
  const full = ((d.firstName || '') + ' ' + (d.lastName || '')).trim();
  if (full) return full;
  const nid = normNationalId(it.benNid || d.nationalId || '');
  const u = users.find(x => x.nationalId && normNationalId(x.nationalId) === nid);
  if (u) return ((u.firstName || '') + ' ' + (u.lastName || '')).trim() || u.name || '';
  return '';
}
function agentFmtSeen(s) {
  if (!s) return '—';
  return faNum(String(s).slice(0, 10)) + ' ' + faNum(String(s).slice(11, 16));
}
function renderAgents() {
  const wrap = document.getElementById('agentsTableWrap');
  if (!wrap) return;
  const q = ((document.getElementById('agentsSearch') || {}).value || '').trim();
  let rows = agentPCRows();
  if (q) {
    const nq = norm(q);
    rows = rows.filter(r => {
      const hay = [r.item.computerName, agentRowPerson(r.deliv, r.item), r.item.benNid || r.deliv.nationalId || '', r.deliv.unit || '', r.deliv.location || ''].join(' ');
      return norm(hay).indexOf(nq) >= 0;
    });
  }
  rows.sort((a, b) => {
    const pa = a.item.transferAlert && a.item.transferAlert.status === 'pending' ? 0 : 1;
    const pb = b.item.transferAlert && b.item.transferAlert.status === 'pending' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return String(a.item.computerName).localeCompare(String(b.item.computerName));
  });
  if (!rows.length) {
    wrap.innerHTML = '<p class="meta">هنوز گزارشی از کلاینت اینونتری نرسیده است — پس از نصب کلاینت روی PCها و اولین گزارش، اینجا دیده می‌شوند.</p>';
    updateAgentsBadge();
    return;
  }
  let html = '<table class="table"><thead><tr><th>کام‌ نیم</th><th>کد ملی لاگین‌کرده</th><th>نام و نام خانوادگی</th><th>واحد / محل</th><th>آخرین گزارش</th><th>وضعیت</th><th>اقدام</th></tr></thead><tbody>';
  rows.forEach(r => {
    const it = r.item, d = r.deliv;
    const al = it.transferAlert || null;
    const pending = al && al.status === 'pending';
    const nid = it.lastLoggedUser || it.benNid || d.nationalId || '';
    const person = agentRowPerson(d, it);
    const place = [d.unit, d.location].filter(Boolean).join(' — ') || '—';
    let status = 'متصل';
    if (it.agentStatus === 'discovered') status = 'کشف‌شده';
    if (pending) status = 'هشدار انتقال';
    let action = '—';
    if (pending) {
      const newName = ((al.newFirstName || '') + ' ' + (al.newLastName || '')).trim();
      const who = al.personFound && newName ? newName : 'شخص پیدا نشد';
      const where = [al.newUnit, al.newOffice].filter(Boolean).join(' — ');
      action = '<div style="max-width:280px"><b>' + esc(who) + '</b>' + (where ? ' — ' + esc(where) : '') + '<br><span class="meta">کد ملی تازه: ' + esc(faNum(al.newNationalId || '')) + ' — موقت است یا دارایی منتقل شود؟</span><div class="row" style="margin-top:6px"><button class="btn btn-sm" type="button" onclick="agentResolveAlert(\\'' + esc(d.id) + '\\', \\'' + esc(it.computerName) + '\\', \\'temporary\\')">موقت است</button> <button class="btn btn-sm accent" type="button" onclick="agentResolveAlert(\\'' + esc(d.id) + '\\', \\'' + esc(it.computerName) + '\\', \\'transfer\\')">منتقل شود</button></div></div>';
    }
    html += '<tr><td dir="ltr" style="text-align:left">' + esc(it.computerName) + '</td><td dir="ltr" style="text-align:left">' + esc(faNum(nid)) + '</td><td>' + esc(person || '—') + '</td><td>' + esc(place) + '</td><td>' + esc(agentFmtSeen(it.lastSeen)) + '</td><td>' + esc(status) + '</td><td>' + action + '</td></tr>';
  });
  html += '</tbody></table>';
  wrap.innerHTML = html;
  updateAgentsBadge();
}
async function agentResolveAlert(deliveryId, computerName, action) {
  const r = await aiFetchJSON('/api/agents/alerts/resolve', { method: 'POST', body: JSON.stringify({ token: admin.token, computerName: computerName, action: action, reason: '' }) }, 8000);
  if (!r.ok) { toast('خطا: ' + aiErrText(r)); return; }
  await aiPullNow();
  renderAgents();
  toast(action === 'transfer' ? 'دارایی منتقل شد.' : 'به‌عنوان استفاده موقت ثبت شد.');
}

/* ---- settings card: shared agent token (supervisor only) ---- */
async function renderAgentSettings() {
  const box = document.getElementById('agentSettingsBox');
  if (!box) return;
  const isSup = admin.levelRank(admin.level) >= 2;
  if (!isSup) { box.innerHTML = '<p class="meta">فقط سرپرست می‌تواند توکن ایجنت را ببیند.</p>'; return; }
  const r = await aiFetchJSON('/api/agents/token?token=' + encodeURIComponent(admin.token), {}, 5000);
  if (!r.ok) { box.innerHTML = '<p class="meta">توکن در دسترس نیست (اتصال شبکه لازم است).</p>'; return; }
  box.innerHTML = '<label>توکن ایجنت اینونتری</label><input id="agentTokenInput" dir="ltr" style="text-align:left" readonly value="' + esc(r.data.token || '') + '">'
    + '<p class="hint">این توکن در فایل agent-config.json کنار exe کلاینت روی PCها گذاشته می‌شود. اگر لو رفت، تازه‌اش کن و کانفیگ را دوباره روی PCها پخش کن (توکن قدیمی همان لحظه از کار می‌افتد).</p>'
    + '<p class="hint" id="agentTokenStatus"></p>'
    + '<div class="row"><button class="btn ghost" id="agentTokenCopyBtn" type="button">کپی توکن</button> <button class="btn ghost" id="agentTokenRegenBtn" type="button">تازه‌کردن توکن</button></div>';
  document.getElementById('agentTokenCopyBtn').onclick = async () => {
    const st = document.getElementById('agentTokenStatus');
    const inp = document.getElementById('agentTokenInput');
    try {
      await navigator.clipboard.writeText(inp.value);
      st.textContent = 'کپی شد.';
    } catch (e) {
      inp.select();
      try { document.execCommand('copy'); st.textContent = 'کپی شد.'; }
      catch (e2) { st.textContent = 'کپی نشد — توکن را دستی انتخاب و کپی کن.'; }
    }
  };
  document.getElementById('agentTokenRegenBtn').onclick = async () => {
    const st = document.getElementById('agentTokenStatus');
    if (!confirm('توکن تازه شود؟ توکن قدیمی همان لحظه از کار می‌افتد و کانفیگ همه PCها باید دوباره پخش شود.')) return;
    st.textContent = 'در حال تازه‌کردن…';
    const rr = await aiFetchJSON('/api/agents/token/regenerate', { method: 'POST', body: JSON.stringify({ token: admin.token }) }, 8000);
    if (!rr.ok) { st.textContent = 'خطا: ' + aiErrText(rr); return; }
    st.textContent = 'توکن تازه شد — کانفیگ PCها را دوباره پخش کن.';
    renderAgentSettings();
  };
}
(function () {
  const s = document.getElementById('agentsSearch');
  if (s) s.addEventListener('input', renderAgents);
  const b = document.getElementById('agentsRefreshBtn');
  if (b) b.onclick = async () => { await aiPullNow(); renderAgents(); };
})();
'''

AGENTS_VIEW = '''
      <section class="view" id="view-agents">
        <div class="view-head">
          <h2>اینونتری کلاینت‌ها</h2>
        </div>
        <p class="hint">PCهایی که کلاینت اینونتری گزارش داده‌اند — تطابق با کام‌ نیم (یکتا، از خرید تا اسقاط)، مالک از کد ملی + ابلاغ، و هشدارهای انتقال در انتظار تصمیم راهبر.</p>
        <div class="box box-primary">
          <div class="box-header"><h3 class="box-title">جست‌وجو</h3></div>
          <div class="box-body">
            <div class="toolbar"><input type="search" id="agentsSearch" placeholder="جست‌وجو: کام‌ نیم، نام، کد ملی، واحد…"> <button class="btn ghost" id="agentsRefreshBtn" type="button">به‌روزرسانی</button></div>
          </div>
        </div>
        <div class="box box-primary">
          <div class="box-header"><h3 class="box-title">PCهای گزارش‌دهنده</h3></div>
          <div class="box-body"><div id="agentsTableWrap"><p class="meta">در حال بارگذاری…</p></div></div>
        </div>
      </section>
'''


def main():
    tpl = TPL.read_text(encoding='utf-8')
    if MARK in tpl:
        print('template already applied (marker present) — skipping P1-P10')
    else:
        # (P1-P10 body unchanged — see below)
        tpl = _patch_template(tpl)
        if CHECK:
            print('check OK — all anchors found once, no write')
            return
        TPL.write_text(tpl, encoding='utf-8')
        print('v2.6 template patch applied')
    # P11 — build script version pin (own presence check, runs every time).
    b = BUILD.read_text(encoding='utf-8')
    if "assert 'v2.6 • شبکه‌ای' in tpl" in b:
        print('P11 already applied')
    else:
        assert b.count("assert 'v2.5 • شبکه‌ای' in tpl") == 1, 'P11 anchor not found once'
        b = b.replace("assert 'v2.5 • شبکه‌ای' in tpl  # v2.5-AI",
                      "assert 'v2.6 • شبکه‌ای' in tpl  # v2.6-AGENTS", 1)
        if not CHECK:
            BUILD.write_text(b, encoding='utf-8')
        print('P11 applied (build_v2.py version pin -> v2.6)')


def _patch_template(tpl):
    # P1 — version strings (sidebar + footer only).
    tpl = rep(tpl, '<div class="side-ver">v2.5 • شبکه‌ای</div>',
              '<div class="side-ver">v2.6 • شبکه‌ای</div>', 'P1a version sidebar')
    tpl = rep(tpl, '— v2.5 • <span id="footStats"></span>',
              '— v2.6 • <span id="footStats"></span>', 'P1b version footer')

    # P2 — sidebar menu button (right after «دارایی»).
    tpl = ins_after(tpl,
        '<span class="lbl">دارایی</span></button></li>',
        '\n    <li><button data-view="agents"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg></span><span class="lbl">اینونتری کلاینت‌ها</span> <span class="notif-badge" id="agentsBadge" style="display:none"></span></button></li> <!--v2.6-AGENTS-->',
        'P2 menu button')

    # P3 — VIEW_TITLES.
    tpl = rep(tpl,
        "  ai: ['دستیار هوش مصنوعی', 'خانه / دستیار هوش مصنوعی'] /*v2.5-AI*/\n};",
        "  ai: ['دستیار هوش مصنوعی', 'خانه / دستیار هوش مصنوعی'], /*v2.5-AI*/\n  agents: ['اینونتری کلاینت‌ها', 'خانه / اینونتری کلاینت‌ها'] /*v2.6-AGENTS*/\n};",
        'P3 view titles')

    # P4 — VIEW_ROLES (same as delivery — role-sw excluded).
    tpl = rep(tpl,
        "  ai: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.5-AI: same as tickets — guest excluded */",
        "  ai: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.5-AI: same as tickets — guest excluded */\n  agents: ['role-admin', 'role-sup', 'role-op', 'role-net'], /*v2.6-AGENTS: same as delivery */",
        'P4 view roles')

    # P5 — showView router.
    tpl = ins_after(tpl, "  if (v === 'ai') renderAI(); /*v2.5-AI*/",
                    "\n  if (v === 'agents') renderAgents(); /*v2.6-AGENTS*/", 'P5 showView')

    # P6 — the agents view (before view-netequip).
    tpl = ins_before(tpl, '  <section class="view" id="view-netequip">', AGENTS_VIEW, 'P6 agents view')

    # P7 — settings card (after the AI card).
    tpl = ins_after(tpl,
        '<span class="set-tx"><b>هوش مصنوعی</b><span class="set-d">فعال/غیرفعال، آدرس Ollama و مدل</span></span></button> <!--v2.5-AI-->',
        '\n  <button type="button" class="set-card" data-setsec="agents" onclick="showSettingsSection(\'agents\');renderAgentSettings()"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg><span class="set-tx"><b>توکن ایجنت اینونتری</b><span class="set-d">توکن Bearer کلاینت‌های PC — نمایش، کپی و تازه‌کردن</span></span></button> <!--v2.6-AGENTS-->',
        'P7 settings card')

    # P8 — settings section (after the AI section).
    tpl = ins_after(tpl,
        '''  <div class="set-sec admin-sec" data-setsec="ai">
    <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection('')">← بازگشت به کارت‌ها</button>
    <h3>هوش مصنوعی (آفلاین)</h3>
    <p class="hint">هوش مصنوعی روی لپ‌تاپ خودت با Ollama کار می‌کند؛ هیچ داده‌ای به اینترنت نمی‌رود. وقتی خاموش است، اپ دقیقاً مثل نسخه کلاسیک کار می‌کند.</p>
    <div id="aiSettingsBox"></div>
  </div>''',
        '''
  <div class="set-sec admin-sec" data-setsec="agents">
    <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection('')">← بازگشت به کارت‌ها</button>
    <h3>توکن ایجنت اینونتری</h3>
    <p class="hint">توکن مشترک کلاینت‌های اینونتری (Bearer) — در فایل agent-config.json کنار exe کلاینت روی PCها گذاشته می‌شود.</p>
    <div id="agentSettingsBox"></div>
  </div>''',
        'P8 settings section')

    # P9 — badge refresh in renderAll (the renderAll copy, not showView's).
    tpl = rep(tpl,
        "  else if (view === 'mytasks') renderMyTasks();\n  updateMyTasksBadge();\n  updateMzBadge(); /*v2.3: Mizito*/\n  updateTrashBadge();\n}",
        "  else if (view === 'mytasks') renderMyTasks();\n  updateMyTasksBadge();\n  updateMzBadge(); /*v2.3: Mizito*/\n  updateTrashBadge();\n  updateAgentsBadge(); /*v2.6-AGENTS*/\n}",
        'P9 renderAll badge')

    # P10 — the agents JS block (before showView, same script block as AI).
    tpl = ins_before(tpl, 'function showView(v, pushHash) {', AGENTS_JS, 'P10 agents JS')

    return tpl


if __name__ == '__main__':
    main()
