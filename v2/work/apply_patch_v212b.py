#!/usr/bin/env python3
"""v2.12 fix-up patch (v2.12-ROSTER-SYNC, part 2).

Probe findings (driver/probe-v212-sync2.js):
  (a) A stale push response can REWIND the local rosterVersion: syncWithServer
      runs fire-and-forget from store.init(), and its older POST response can
      arrive after a newer local bump, overwriting rosterVersion with a lower
      number (probe: local 2 -> 1). Every `rosterVersion = d.rosterVersion`
      assignment now adopts the server number only when it is HIGHER.
  (b) The equal-version merge in syncWithServer drops local-only entries:
      the local roster (33 entries, version 2) and the server roster
      (32 entries, version 2) can share a version number with different
      contents, and mergeRoster() maps over the server roster only -- the
      offline-added operator silently vanished from the local list on the
      next supervisor login. Local-only entries are now re-attached after a
      merge, the version is bumped, and the merged roster is pushed back
      right away when a supervisor session exists.
Anchor-based, idempotent, fail-loud.
"""
import pathlib
import sys

U = pathlib.Path(__file__).resolve().parent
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

# ---------- Fix (a): never let a stale push response rewind the version ----------
rep(TPL,
    "if (d.rosterVersion) admin.rosterVersion = d.rosterVersion;",
    "if (d.rosterVersion > admin.rosterVersion) admin.rosterVersion = d.rosterVersion; /*v2.12-ROSTER-SYNC: never let a stale (older) push response rewind the local version*/",
    expect=5)
rep(TPL,
    "if (d.rosterVersion) this.rosterVersion = d.rosterVersion;",
    "if (d.rosterVersion > this.rosterVersion) this.rosterVersion = d.rosterVersion; /*v2.12-ROSTER-SYNC: never let a stale (older) push response rewind the local version*/",
    expect=1)

# ---------- Fix (b): preserve local-only entries across a server merge ----------
rep(TPL,
    "    if (srvRoster) {\n      if (serverVer > this.rosterVersion) {",
    "    if (srvRoster) {\n"
    "      /*v2.12-ROSTER-SYNC: local-only entries (created offline / push failed) must survive a server merge — mergeRoster() maps over the server roster only, so without this the operator is silently lost. Their version bump below makes the merged roster newer than the server's, so it gets pushed back. */\n"
    "      var self = this;\n"
    "      var localOnlyKept = (this.rosterLocalOnly || []).map(function (id) { return self.roster.find(function (r) { return r.id === id; }); }).filter(function (e) { return !!e; });\n"
    "      if (serverVer > this.rosterVersion) {")
rep(TPL,
    "        this.roster = mergeRoster(srvRoster);\n        changed = true;\n      }\n    }\n    this.pruneRosterLocalOnly(); /*v2.12-ROSTER-SYNC: keep the local-only set consistent with the merged roster*/",
    "        this.roster = mergeRoster(srvRoster);\n        changed = true;\n      }\n"
    "      /*v2.12-ROSTER-SYNC: re-attach the local-only entries the merge dropped, and unmark the ones the server already has. */\n"
    "      var preserved = false;\n"
    "      localOnlyKept.forEach(function (e) {\n"
    "        if (srvRoster.some(function (s) { return s.id === e.id; })) { self.unmarkRosterLocalOnly(e.id); return; }\n"
    "        if (!self.roster.some(function (r) { return r.id === e.id; })) { self.roster.push(e); preserved = true; }\n"
    "      });\n"
    "      if (preserved) {\n"
    "        this.rosterVersion++;\n"
    "        changed = true;\n"
    "        if (this.token && this.level === 'sup') {\n"
    "          try {\n"
    "            const r2 = await store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: this.token, roster: this.roster, rosterVersion: this.rosterVersion }) }, 4000);\n"
    "            if (r2.ok) { const d2 = await r2.json(); if (d2.rosterVersion > this.rosterVersion) this.rosterVersion = d2.rosterVersion; if (!d2.stale) this.clearRosterLocalOnly(); }\n"
    "          } catch (e) { /* retry on the next sync */ }\n"
    "        }\n"
    "      }\n"
    "    }\n"
    "    this.pruneRosterLocalOnly(); /*v2.12-ROSTER-SYNC: keep the local-only set consistent with the merged roster*/")

# ---------- Fix (c): the badge must appear on the edited row right away ----------
# saveRosterEntry marked the entry local-only and warned, but never re-rendered
# the roster list — the «فقط محلی» badge only showed after reopening settings.
rep(TPL,
    "  toast(pushed ? '«' + entry.name + '» ذخیره شد.' : '«' + entry.name + '» ذخیره شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');\n}",
    "  toast(pushed ? '«' + entry.name + '» ذخیره شد.' : '«' + entry.name + '» ذخیره شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');\n"
    "  refreshAdminSettings(); /*v2.12-ROSTER-SYNC: re-render so the «فقط محلی» badge shows on this row right away instead of only after reopening settings*/\n}")

# ---------- Fix (d): the temp-password dialog must be VISIBLE above settings ----------
# Visual pass found it: v2ShowTempOnce built a fixed div (z-index:9999), but the
# settings panel is a native <dialog> (adminDlg, showModal) — the top layer
# beats every z-index, so the temp password + the v2.12 warning were hidden
# behind settings. Native <dialog> + showModal() puts the newest top-layer
# dialog on top; this also fixes resetAdmin and the AD create/reset callers.
rep(TPL,
    "window.v2ShowTempOnce = function (title, pw, note) { /*v2.12-ROSTER-SYNC: optional warning note (e.g. server push failed) shown inside the dialog*/\n"
    "  var old = document.getElementById('v2TempModal'); if (old) old.remove();\n"
    "  var d = document.createElement('div'); d.id = 'v2TempModal';\n"
    "  d.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center';\n"
    "  d.innerHTML = '<div style=\"background:#fff;color:#111;border-radius:10px;max-width:440px;width:92%;padding:18px;box-shadow:0 8px 30px rgba(0,0,0,.3)\"><h3 style=\"margin:0 0 8px\">' + esc(title) + '</h3><p class=\"meta\">فقط همین یک بار نشان داده می‌شود؛ جای دیگری ذخیره نمی‌شود.</p>' + (note ? '<p class=\"admin-warn\" style=\"margin:8px 0\">' + esc(note) + '</p>' : '') + '<input readonly value=\"' + esc(pw) + '\" dir=\"ltr\" style=\"width:100%;text-align:left;font-size:18px;padding:8px\" onclick=\"this.select()\"><p style=\"margin-top:12px;text-align:left\"><button class=\"btn\" id=\"v2TempHide\" type=\"button\">بستن و پاک‌کردن</button></p></div>';\n"
    "  document.body.appendChild(d);\n"
    "  document.getElementById('v2TempHide').onclick = function () { d.remove(); };\n"
    "};",
    "window.v2ShowTempOnce = function (title, pw, note) { /*v2.12-ROSTER-SYNC: native <dialog> + showModal() — a fixed div with z-index:9999 sits UNDER any open <dialog> (adminDlg settings, AD dialogs: the top layer beats every z-index), so the temp password and the warning were invisible; the newest top-layer dialog paints on top. Optional warning note (e.g. server push failed) shown inside the dialog*/\n"
    "  var old = document.getElementById('v2TempModal'); if (old) { try { old.close(); } catch (e) {} old.remove(); }\n"
    "  var d = document.createElement('dialog'); d.id = 'v2TempModal';\n"
    "  d.style.cssText = 'border:none;border-radius:10px;padding:0;max-width:440px;width:92%;box-shadow:0 8px 30px rgba(0,0,0,.3)';\n"
    "  d.innerHTML = '<div style=\"background:#fff;color:#111;border-radius:10px;padding:18px\"><h3 style=\"margin:0 0 8px\">' + esc(title) + '</h3><p class=\"meta\">فقط همین یک بار نشان داده می‌شود؛ جای دیگری ذخیره نمی‌شود.</p>' + (note ? '<p class=\"admin-warn\" style=\"margin:8px 0\">' + esc(note) + '</p>' : '') + '<input readonly value=\"' + esc(pw) + '\" dir=\"ltr\" style=\"width:100%;text-align:left;font-size:18px;padding:8px\" onclick=\"this.select()\"><p style=\"margin-top:12px;text-align:left\"><button class=\"btn\" id=\"v2TempHide\" type=\"button\">بستن و پاک‌کردن</button></p></div>';\n"
    "  document.body.appendChild(d);\n"
    "  d.addEventListener('close', function () { d.remove(); }); /*v2.12-ROSTER-SYNC: Esc closes a native dialog visually — remove it so the password does not linger in the DOM*/\n"
    "  document.getElementById('v2TempHide').onclick = function () { try { d.close(); } catch (e) {} d.remove(); };\n"
    "  d.showModal();\n"
    "};")
rep(TPL,
    "[data-theme=\"dark\"] .badge-local-only { background: #4a3a10; color: #ffd970; border-color: #8a6d1b; }",
    "[data-theme=\"dark\"] .badge-local-only { background: #4a3a10; color: #ffd970; border-color: #8a6d1b; }\n"
    "#v2TempModal::backdrop { background: rgba(0,0,0,.45); } /*v2.12-ROSTER-SYNC: the temp-password dialog is a native <dialog>; keep its dimming the same as the old fixed overlay*/")

# NOTE (fix (a) correction, found by the visual-pass trace): rep() above
# verifies the anchor COUNT but replaces only the FIRST occurrence
# (t.replace(old, new, 1)), so of the five `admin.` sites only pushRoster got
# the guard; openAdminForceChange / addAdmin / removeAdmin / resetAdmin stayed
# unguarded. They were fixed by direct edit (same guard + comment) and
# verified with grep: 5 guarded `admin.` + 2 guarded `this.` sites, 0
# unguarded `if (d.rosterVersion) admin.rosterVersion = d.rosterVersion;` left.

# ---------- Fix (e): a marker comment leaked into the visible UI ----------
# The visual pass caught it: the `/*v2.12-ROSTER-SYNC: local-only badge*/`
# marker in refreshAdminSettingsV1 sat INSIDE the roster-row template literal,
# so every roster row rendered the literal comment text above the name.
# Markers belong in real JS comments, never inside template literals.
rep(TPL,
    "</div></div> /*v2.12-ROSTER-SYNC: local-only badge*/",
    "</div></div>")

if fails:
    print('\nFAILED ANCHORS:')
    for f in fails:
        print('  ' + f)
    sys.exit(1)
print('\nAll v2.12 fix-up anchors applied.')
