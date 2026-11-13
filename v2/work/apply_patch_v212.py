#!/usr/bin/env python3
"""v2.12 patch: roster-sync warnings (v2.12-ROSTER-SYNC).

Fixes the silent local-only roster bug: when a supervisor adds/removes/edits
a roster operator while the server push fails (or the app is offline), the
entry stayed only in this browser's cache while the UI still showed success
-- and login then 404'd with "no such user". This patch:
  - warns (toast + inside the temp-password dialog) instead of silent success
  - marks the entry local-only and shows a «فقط محلی» badge in settings
  - gives the login dialog a precise message when the operator is local-only
  - clears the badge when a supervisor sync pushes the roster to the server
Anchor-based, idempotent, fail-loud. Run from ~/workspace/kb-app/v2/work.
"""
import pathlib
import sys

U = pathlib.Path(__file__).resolve().parent
ROOT = U.parent
fails = []


def rep(path, old, new, expect=1):
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    if n != expect:
        fails.append('%s: anchor found %d times (expected %d): %.90s' % (path.name, n, expect, old.replace('\n', ' ')))
        return
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK %s: %.70s' % (path.name, old.replace('\n', ' ')))


TPL = U / 'template-v2.html'
CLIENT = U / 'v2-client.js'

# ---------- 1. admin object: local-only set + helpers ----------
rep(TPL,
    "  roster: [], // [{id, name, salt, hash, mustChange}]\n  rosterVersion: 0,",
    "  roster: [], // [{id, name, salt, hash, mustChange}]\n  rosterVersion: 0,\n"
    "  rosterLocalOnly: [], // v2.12-ROSTER-SYNC: ids of roster entries that exist only on this machine (their server push failed or the app was offline). Shown with a «فقط محلی» badge until a supervisor sync pushes them.\n"
    "  /* v2.12-ROSTER-SYNC: local-only roster tracking. Local-only roster tracking: entries whose push to the server failed (or which were made while offline) stay visible only on this machine until a supervisor sync pushes them. The badge in the settings roster rows and the precise login error both read this set. */\n"
    "  isRosterLocalOnly(id) { return (this.rosterLocalOnly || []).indexOf(id) >= 0; },\n"
    "  markRosterLocalOnly(id) { if (!this.rosterLocalOnly) this.rosterLocalOnly = []; if (id && this.rosterLocalOnly.indexOf(id) < 0) this.rosterLocalOnly.push(id); },\n"
    "  unmarkRosterLocalOnly(id) { if (this.rosterLocalOnly) this.rosterLocalOnly = this.rosterLocalOnly.filter(function (x) { return x !== id; }); },\n"
    "  clearRosterLocalOnly() { this.rosterLocalOnly = []; },\n"
    "  pruneRosterLocalOnly() { var self = this; this.rosterLocalOnly = (this.rosterLocalOnly || []).filter(function (id) { return self.roster.some(function (r) { return r.id === id; }); }); },")

# ---------- 2. loadLocal / saveLocal / saveLocalAsync persist the set ----------
rep(TPL,
    "      this.rosterVersion = (o.rosterVersion !== undefined && o.rosterVersion !== null) ? o.rosterVersion : this.rosterVersion; /*UNIFIED-v1: keep seeded literal when nothing saved (see note above) */",
    "      this.rosterVersion = (o.rosterVersion !== undefined && o.rosterVersion !== null) ? o.rosterVersion : this.rosterVersion; /*UNIFIED-v1: keep seeded literal when nothing saved (see note above) */\n"
    "      if (Array.isArray(o.rosterLocalOnly)) this.rosterLocalOnly = o.rosterLocalOnly.filter(function (x) { return typeof x === 'string'; }); /*v2.12-ROSTER-SYNC: local-only ids survive reloads*/")
rep(TPL,
    "    kbCachePut(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername }));",
    "    kbCachePut(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername, rosterLocalOnly: this.rosterLocalOnly || [] })); /*v2.12-ROSTER-SYNC: persist the local-only set*/")
rep(TPL,
    "    try { await kbCachePutAsync(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername })); } catch (e) {}",
    "    try { await kbCachePutAsync(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername, rosterLocalOnly: this.rosterLocalOnly || [] })); } catch (e) {} /*v2.12-ROSTER-SYNC: persist the local-only set*/")

# ---------- 3. CSS badge ----------
rep(TPL,
    ".admin-pw-info { flex: 1; min-width: 150px; }",
    ".admin-pw-info { flex: 1; min-width: 150px; }\n"
    ".badge-local-only { display: inline-block; background: #fff3cd; color: #7a5b00; border: 1px solid #f39c12; border-radius: 4px; padding: 0 6px; margin-inline-start: 6px; font-size: 11px; font-weight: 600; } /*v2.12-ROSTER-SYNC: «فقط محلی» badge for roster entries the server does not have yet*/\n"
    "[data-theme=\"dark\"] .badge-local-only { background: #4a3a10; color: #ffd970; border-color: #8a6d1b; }")

# ---------- 4. roster row badge ----------
rep(TPL,
    "        <div class=\"admin-pw-info\"><b>${esc(r.name)}</b><div class=\"meta\">${r.mustChange ? 'رمز پیش‌فرض — موقع اولین ویرایش باید عوض شود' : 'رمز تعیین شده است'}</div></div>",
    "        <div class=\"admin-pw-info\"><b>${esc(r.name)}</b>${admin.isRosterLocalOnly(r.id) ? ' <span class=\"badge-local-only\">فقط محلی</span>' : ''}<div class=\"meta\">${r.mustChange ? 'رمز پیش‌فرض — موقع اولین ویرایش باید عوض شود' : 'رمز تعیین شده است'}</div></div> /*v2.12-ROSTER-SYNC: local-only badge*/")

# ---------- 5. addAdmin: warn + mark local-only + return pushed ----------
rep(TPL,
    "    } catch (e) { /* offline now: keep local, sync later */ }\n  }\n  admin.roster.push(entry);\n  if (!pushed) admin.rosterVersion++;\n  admin.saveLocal();\n  logChange('add', 'roster', 'راهبر «' + name + '»', 'اضافه شد • یوزرنیم: ' + name + ' • نقش: راهبر', { recordId: entry.id });\n  refreshAdminSettings();\n  v2ShowTempOnce('رمز موقت راهبر «' + name + '»', tempPw);\n  return { ok: true, entry };",
    "    } catch (e) { /* v2.12-ROSTER-SYNC: offline now — kept local only, warned below (was: silent) */ }\n  }\n  admin.roster.push(entry);\n  if (!pushed) { admin.rosterVersion++; admin.markRosterLocalOnly(entry.id); /*v2.12-ROSTER-SYNC: local-only until a supervisor sync pushes it*/ }\n  admin.saveLocal();\n  logChange('add', 'roster', 'راهبر «' + name + '»', 'اضافه شد • یوزرنیم: ' + name + ' • نقش: راهبر' + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'), { recordId: entry.id });\n  refreshAdminSettings();\n  v2ShowTempOnce('رمز موقت راهبر «' + name + '»', tempPw, pushed ? '' : 'روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.'); /*v2.12-ROSTER-SYNC: warn inside the dialog instead of a silent success*/\n  return { ok: true, entry, pushed };")

# ---------- 6. adminAddBtn toast: fix the wrong '1234' claim, warn when local-only ----------
rep(TPL,
    "    toast('«' + name.trim() + '» اضافه شد؛ رمز پیش‌فرض او ۱۲۳۴ است.');",
    "    /*v2.12-ROSTER-SYNC: the old toast claimed the temp password was 1234 (it is random, shown once in the dialog) and stayed silent when the server push failed. */\n"
    "    toast(r.pushed ? '«' + name.trim() + '» اضافه شد و روی سرور ثبت شد.' : '«' + name.trim() + '» اضافه شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');")

# ---------- 7. removeAdmin: warn when the removal did not reach the server ----------
rep(TPL,
    "    moveToTrash('roster', entry, entry.name);\n    admin.roster = admin.roster.filter(r => r.id !== id);\n    if (!pushed) admin.rosterVersion++;\n    admin.saveLocal();\n    refreshAdminSettings();\n    toast('«' + entry.name + '» حذف شد (به سطل بازیافت رفت).');",
    "    moveToTrash('roster', entry, entry.name);\n    admin.roster = admin.roster.filter(r => r.id !== id);\n    if (!pushed) admin.rosterVersion++;\n    admin.saveLocal();\n    refreshAdminSettings();\n"
    "    /*v2.12-ROSTER-SYNC: a local-only removal must not stay silent — the operator can still log in until a supervisor sync pushes the removal. */\n"
    "    toast(pushed ? '«' + entry.name + '» حذف شد (به سطل بازیافت رفت).' : '«' + entry.name + '» حذف شد (به سطل بازیافت رفت) ولی روی سرور ثبت نشد؛ او هنوز می‌تواند وارد شود — بعد از اتصال به سرور همگام می‌شود.');")

# ---------- 8. resetAdmin: warn + mark local-only ----------
rep(TPL,
    "    entry.salt = salt; entry.hash = hash; entry.mustChange = true;\n    v2ShowTempOnce('رمز موقت «' + entry.name + '»', tempPw);\n    if (!pushed) admin.rosterVersion++;\n    admin.saveLocal();\n    logChange('edit', 'roster', 'راهبر «' + entry.name + '»', 'رمز موقت تازه ساخته شد', { recordId: entry.id });\n    refreshAdminSettings();\n    toast('رمز «' + entry.name + '» به پیش‌فرض برگشت.');",
    "    entry.salt = salt; entry.hash = hash; entry.mustChange = true;\n"
    "    if (!pushed) admin.markRosterLocalOnly(entry.id); /*v2.12-ROSTER-SYNC: the new password lives only on this machine until sync*/\n"
    "    v2ShowTempOnce('رمز موقت «' + entry.name + '»', tempPw, pushed ? '' : 'روی سرور ثبت نشد؛ رمز تازه فقط روی همین دستگاه کار می‌کند — بعد از اتصال به سرور همگام می‌شود.');\n"
    "    if (!pushed) admin.rosterVersion++;\n"
    "    admin.saveLocal();\n"
    "    logChange('edit', 'roster', 'راهبر «' + entry.name + '»', 'رمز موقت تازه ساخته شد' + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'), { recordId: entry.id });\n"
    "    refreshAdminSettings();\n"
    "    /*v2.12-ROSTER-SYNC: warn when the reset did not reach the server (was: silent success). */\n"
    "    toast(pushed ? 'رمز «' + entry.name + '» به پیش‌فرض برگشت.' : 'رمز «' + entry.name + '» عوض شد ولی روی سرور ثبت نشد؛ رمز تازه فقط روی همین دستگاه کار می‌کند — بعد از اتصال به سرور همگام می‌شود.');")

# ---------- 9. pushRoster: return pushed; clear the set on success ----------
rep(TPL,
    "async function pushRoster() {\n  /* Bump the version and push the roster to the server when a supervisor\n     is online; refreshAdminSettings re-renders the roster rows. */\n  admin.rosterVersion++;\n  admin.saveLocal();\n  if (store.online && store.serverUrl && admin.token && admin.level === 'sup') {\n    try {\n      const r = await store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: admin.token, roster: admin.roster, rosterVersion: admin.rosterVersion }) }, 4000);\n      if (r.ok) { const d = await r.json(); if (d.rosterVersion) admin.rosterVersion = d.rosterVersion; }\n    } catch (e) { /* offline now: keep local, sync later */ }\n  }\n  refreshAdminSettings();\n}",
    "async function pushRoster() {\n  /* Bump the version and push the roster to the server when a supervisor\n     is online; refreshAdminSettings re-renders the roster rows.\n     v2.12-ROSTER-SYNC: returns whether the server accepted the roster, so callers can warn instead of silently succeeding; a stale push (server already newer) does NOT clear the local-only set. */\n  admin.rosterVersion++;\n  admin.saveLocal();\n  let pushed = false;\n  if (store.online && store.serverUrl && admin.token && admin.level === 'sup') {\n    try {\n      const r = await store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: admin.token, roster: admin.roster, rosterVersion: admin.rosterVersion }) }, 4000);\n      if (r.ok) { const d = await r.json(); if (d.rosterVersion) admin.rosterVersion = d.rosterVersion; if (!d.stale) { admin.clearRosterLocalOnly(); pushed = true; } }\n    } catch (e) { /* v2.12-ROSTER-SYNC: offline now — kept local, warned by the caller */ }\n  }\n  admin.saveLocal();\n  refreshAdminSettings();\n  return pushed;\n}")

# ---------- 10. saveRosterEntry: await the push, warn when local-only ----------
rep(TPL,
    "function saveRosterEntry(id) {",
    "async function saveRosterEntry(id) { /*v2.12-ROSTER-SYNC: async so the push result can be awaited and warned about*/")
rep(TPL,
    "  pushRoster();\n  toast('«' + entry.name + '» ذخیره شد.');",
    "  /*v2.12-ROSTER-SYNC: an edit that did not reach the server must not stay silent. */\n"
    "  const pushed = await pushRoster();\n"
    "  if (!pushed) admin.markRosterLocalOnly(entry.id);\n"
    "  toast(pushed ? '«' + entry.name + '» ذخیره شد.' : '«' + entry.name + '» ذخیره شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');")

# ---------- 11. unit-scope checkbox edit: same warning ----------
rep(TPL,
    "  box.querySelectorAll('.u-scope').forEach(cb => cb.onchange = () => {",
    "  box.querySelectorAll('.u-scope').forEach(cb => cb.onchange = async () => { /*v2.12-ROSTER-SYNC: async so the push result can be awaited*/")
rep(TPL,
    "    logChange('edit', 'roster', 'راهبر «' + entry.name + '»', 'محدوده از ویرایشگر واحد: قبل: ' + before + ' ← بعد: ' + (sc.length ? sc.join('، ') : 'همه'), { recordId: entry.id });\n    pushRoster();\n    toast('محدوده «' + entry.name + '» به‌روز شد.');",
    "    logChange('edit', 'roster', 'راهبر «' + entry.name + '»', 'محدوده از ویرایشگر واحد: قبل: ' + before + ' ← بعد: ' + (sc.length ? sc.join('، ') : 'همه'), { recordId: entry.id });\n"
    "    const pushed = await pushRoster(); /*v2.12-ROSTER-SYNC: a scope change that did not reach the server must not stay silent. */\n"
    "    if (!pushed) admin.markRosterLocalOnly(entry.id);\n"
    "    toast(pushed ? 'محدوده «' + entry.name + '» به‌روز شد.' : 'محدوده «' + entry.name + '» به‌روز شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');")

# ---------- 12. syncWithServer: clear the set on a successful push; prune after merges ----------
rep(TPL,
    "            const r = await store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: this.token, roster: this.roster, rosterVersion: this.rosterVersion }) }, 4000);\n            if (r.ok) { const d = await r.json(); if (d.rosterVersion) this.rosterVersion = d.rosterVersion; }",
    "            const r = await store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: this.token, roster: this.roster, rosterVersion: this.rosterVersion }) }, 4000);\n            if (r.ok) { const d = await r.json(); if (d.rosterVersion) this.rosterVersion = d.rosterVersion; if (!d.stale) this.clearRosterLocalOnly(); /*v2.12-ROSTER-SYNC: the server now has the whole roster*/ }")
rep(TPL,
    "    if (changed) { this.saveLocal(); refreshAdminSettings(); }",
    "    this.pruneRosterLocalOnly(); /*v2.12-ROSTER-SYNC: keep the local-only set consistent with the merged roster*/\n"
    "    if (changed) { this.saveLocal(); refreshAdminSettings(); }")

# ---------- 13. login dialog: precise message when the operator is local-only ----------
rep(TPL,
    "    } else if (r.reason === 'noadmin') {\n      err.textContent = 'چنین نام کاربری‌ای در لیست راهبرها نیست؛ از سرپرست بپرسید.';\n      await admin.syncWithServer();",
    "    } else if (r.reason === 'noadmin') {\n"
    "      /*v2.12-ROSTER-SYNC: if the operator exists only on this machine, say so precisely — the supervisor must sync with the server connected. */\n"
    "      err.textContent = (entry && admin.isRosterLocalOnly(entry.id)) ? 'این راهبر روی سرور ثبت نشده است (فقط روی این دستگاه ذخیره شده)؛ از سرپرست بخواهید با اتصال به سرور همگام‌سازی کند.' : 'چنین نام کاربری‌ای در لیست راهبرها نیست؛ از سرپرست بپرسید.';\n"
    "      await admin.syncWithServer();")

# ---------- 14. version bump v2.11 -> v2.12 (sidebar + footer) ----------
rep(TPL,
    "    <div class=\"side-ver\">v2.11 • شبکه‌ای</div> <!--v2.7-ABLIGH-->",
    "    <div class=\"side-ver\">v2.12 • شبکه‌ای</div> <!--v2.7-ABLIGH-->")
rep(TPL,
    "— v2.11 • <span id=\"footStats\"></span>",
    "— v2.12 • <span id=\"footStats\"></span>")

# ---------- 15. v2-client.js: temp-password dialog accepts an optional warning note ----------
rep(CLIENT,
    "window.v2ShowTempOnce = function (title, pw) {",
    "window.v2ShowTempOnce = function (title, pw, note) { /*v2.12-ROSTER-SYNC: optional warning note (e.g. server push failed) shown inside the dialog*/")
rep(CLIENT,
    "d.innerHTML = '<div style=\"background:#fff;color:#111;border-radius:10px;max-width:440px;width:92%;padding:18px;box-shadow:0 8px 30px rgba(0,0,0,.3)\"><h3 style=\"margin:0 0 8px\">' + esc(title) + '</h3><p class=\"meta\">فقط همین یک بار نشان داده می‌شود؛ جای دیگری ذخیره نمی‌شود.</p><input readonly value=\"' + esc(pw) + '\" dir=\"ltr\" style=\"width:100%;text-align:left;font-size:18px;padding:8px\" onclick=\"this.select()\">",
    "d.innerHTML = '<div style=\"background:#fff;color:#111;border-radius:10px;max-width:440px;width:92%;padding:18px;box-shadow:0 8px 30px rgba(0,0,0,.3)\"><h3 style=\"margin:0 0 8px\">' + esc(title) + '</h3><p class=\"meta\">فقط همین یک بار نشان داده می‌شود؛ جای دیگری ذخیره نمی‌شود.</p>' + (note ? '<p class=\"admin-warn\" style=\"margin:8px 0\">' + esc(note) + '</p>' : '') + '<input readonly value=\"' + esc(pw) + '\" dir=\"ltr\" style=\"width:100%;text-align:left;font-size:18px;padding:8px\" onclick=\"this.select()\">")

# ---------- 16. build_v2.py version assert ----------
rep(ROOT / 'build_v2.py',
    "    assert 'v2.11 • شبکه‌ای' in tpl  # v2.11",
    "    assert 'v2.12 • شبکه‌ای' in tpl  # v2.12")

# ---------- 17. driver version asserts v2.11 -> v2.12 ----------
D = ROOT / 'driver'
rep(D / 'check-v210.js',
    "check('V210-4 footer shows v2.11', foot.indexOf('v2.11') >= 0, foot.slice(0, 80));",
    "check('V210-4 footer shows v2.12', foot.indexOf('v2.12') >= 0, foot.slice(0, 80));")
rep(D / 'check-v211.js',
    "check('V211-4 footer shows v2.11', foot.indexOf('v2.11') >= 0, foot.slice(0, 80));",
    "check('V211-4 footer shows v2.12', foot.indexOf('v2.12') >= 0, foot.slice(0, 80));")
rep(D / 'check-v25.js',
    "check('V25-9 AI off: menu hidden, alerts box hidden, footer shows v2.11', offUI.menu === 'none' && offUI.alerts === 'none' && offUI.footer.indexOf('v2.11') >= 0, JSON.stringify(offUI));",
    "check('V25-9 AI off: menu hidden, alerts box hidden, footer shows v2.12', offUI.menu === 'none' && offUI.alerts === 'none' && offUI.footer.indexOf('v2.12') >= 0, JSON.stringify(offUI));")
rep(D / 'check-v26.js',
    "check('v26-8 footer version v2.11', menu.ver.indexOf('v2.11') >= 0, menu.ver);",
    "check('v26-8 footer version v2.12', menu.ver.indexOf('v2.12') >= 0, menu.ver);")
rep(D / 'check-v27.js',
    "check('v27-35 footer version v2.11', ver.ver.indexOf('v2.11') >= 0, ver.ver);",
    "check('v27-35 footer version v2.12', ver.ver.indexOf('v2.12') >= 0, ver.ver);")
rep(D / 'check-v29.js',
    "check('V29-4 footer shows v2.11', foot.indexOf('v2.11') >= 0, foot.slice(0, 80));",
    "check('V29-4 footer shows v2.12', foot.indexOf('v2.12') >= 0, foot.slice(0, 80));")
rep(D / 'visual-v244.js',
    "check('visual-v244: side version is v2.11', hd.ver.indexOf('v2.11') >= 0, hd.ver);",
    "check('visual-v244: side version is v2.12', hd.ver.indexOf('v2.12') >= 0, hd.ver);")
rep(D / 'visual-v244.js',
    "check('visual-v244: footer has new name + v2.11', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.11') >= 0, hd.foot.slice(0, 120));",
    "check('visual-v244: footer has new name + v2.12', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.12') >= 0, hd.foot.slice(0, 120));")
rep(D / 'visual-v25.js',
    "check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.11', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.11') >= 0, JSON.stringify(off));",
    "check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.12', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.12') >= 0, JSON.stringify(off));")

# ---------- 18. battery: add the v212 driver after v211 ----------
rep(ROOT / 'run-v2.sh',
    "  TIMEOUT=1500 run_driver v211 check-v211.js \"$DRIVER/profile-v211\" SRV=http://127.0.0.1:3323 SRV_DIR=\"$SRV_DIR\" MOCK=http://127.0.0.1:11434",
    "  TIMEOUT=1500 run_driver v211 check-v211.js \"$DRIVER/profile-v211\" SRV=http://127.0.0.1:3323 SRV_DIR=\"$SRV_DIR\" MOCK=http://127.0.0.1:11434\n"
    "  # v2.12: roster-sync warnings (local-only add/remove/edit) + «فقط محلی» badge + precise login message.\n"
    "  kill_server\n"
    "  setup_server\n"
    "  TIMEOUT=1500 run_driver v212 check-v212.js \"$DRIVER/profile-v212\" SRV=http://127.0.0.1:3323 SRV_DIR=\"$SRV_DIR\" MOCK=http://127.0.0.1:11434")

if fails:
    print('\nFAILED ANCHORS:')
    for f in fails:
        print('  ' + f)
    sys.exit(1)
print('\nAll v2.12 anchors applied.')
