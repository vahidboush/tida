#!/usr/bin/env python3
"""Patch v2.4.2 — stability pass. Anchor-based, idempotent, fail-loud.

Scope (only these fixes, per task — no new features, no renames):
  1) Seed: 3 pilot project descriptions «پروژه پایلوت میزیتو» ->
     «پروژه پایلوت میزکار» (source: pilot-data/projects.json; the built
     HTML + test script regenerate from it at build time).
  2) v2.1 open item — «کارهای امروز من» notifications without role
     filter: new notifVisible() helper (ticket/server/review refs checked
     against the same inScope* predicates the lists use); applied to
     renderMyTasks alerts, the dashboard ticket-notif box, and the unread
     badge count (so the badge agrees with the lists).
  3) v2.1 open item — direct detail open by id without role/scope gate:
     gates in openTicketDetail / openServerDetail / openDelivDetail /
     openUserDetail / openNetEqForm (openTaskDetail + the project/task
     drawers are already gated via inScopeTask/canEdit* — verified, not
     touched).
  4) Version strings -> v2.4.2 (side-ver, footer, build_v2.py assert).

Usage: python3 apply_patch_v242.py
Exits non-zero on any anchor mismatch. Re-running is safe (skips applied).
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

# (path, old, new, expected_count)
REPS = [
    # ---- 1) seed: pilot project descriptions ----
    (U / 'pilot-data' / 'projects.json',
     'پروژه پایلوت میزیتو:',
     'پروژه پایلوت میزکار:', 3),
    # ---- 2) notifications: scope-filtered helper + unread count ----
    (WORK / 'template-v2.html',
     "function unreadNotifCount() { return notifs.filter(n => !n.read).length; }",
     "function unreadNotifCount() { return notifs.filter(n => !n.read && notifVisible(n)).length; }\n"
     "/*STABILITY-v2.4.2: notifications are role/scope-filtered — a software\n"
     "  expert must not see alerts about tickets outside their scope. Unknown\n"
     "  kinds stay visible (fail-open for future kinds, not for tickets). */\n"
     "function notifVisible(n) {\n"
     "  if (!n) return false;\n"
     "  if (n.kind === 'ticket') { const t = tickets.find(x => x.id === n.ref); return !!t && inScopeTicket(t); }\n"
     "  if (n.kind === 'server') { const s = servers.find(x => x.id === n.ref); return !!s && inScopeServer(s) && inServerScope(s); }\n"
     "  if (n.kind === 'review') { const r = accessReviews.find(x => x.id === n.ref); return !!r && myPendingReviews().some(x => x.id === r.id); }\n"
     "  return true;\n"
     "}", 1),
    # ---- 2b) dashboard ticket-notif box ----
    (WORK / 'template-v2.html',
     '  box.innerHTML = notifs.length\n',
     '  const vis = notifs.filter(notifVisible);\n  box.innerHTML = vis.length\n', 1),
    (WORK / 'template-v2.html',
     'notifs.slice(0, 20)',
     'vis.slice(0, 20)', 1),
    # ---- 2c) «کارهای امروز من» alerts ----
    (WORK / 'template-v2.html',
     '  const alerts = notifs.filter(n => !n.read).slice(0, 10);',
     '  const alerts = notifs.filter(n => !n.read && notifVisible(n)).slice(0, 10);', 1),
    # ---- 3) direct detail-open gates ----
    (WORK / 'template-v2.html',
     "function openTicketDetail(id) {\n  const t = tickets.find(x => x.id === id);\n  if (!t) return;",
     "function openTicketDetail(id) {\n  const t = tickets.find(x => x.id === id);\n  if (!t) return;\n  if (!inScopeTicket(t)) { toast('به این تیکت دسترسی ندارید.'); return; }", 1),
    (WORK / 'template-v2.html',
     "function openServerDetail(id) {\n  const s = servers.find(x => x.id === id);\n  if (!s) return;",
     "function openServerDetail(id) {\n  const s = servers.find(x => x.id === id);\n  if (!s) return;\n  if (!inScopeServer(s) || !inServerScope(s)) { toast('به این سرور/سامانه دسترسی ندارید.'); return; }", 1),
    (WORK / 'template-v2.html',
     "function openDelivDetail(id) {\n  currentDelivId = id;",
     "function openDelivDetail(id) {\n  const d = deliveries.find(x => x.id === id);\n  if (!d) return;\n  if (!inScopeDeliv(d)) { toast('به این تحویل دسترسی ندارید.'); return; }\n  currentDelivId = id;", 1),
    (WORK / 'template-v2.html',
     "function openUserDetail(id) {\n  currentUserId = id;",
     "function openUserDetail(id) {\n  const u = users.find(x => x.id === id);\n  if (!u) return;\n  if (!inScopeUser(u)) { toast('به این کاربر دسترسی ندارید.'); return; }\n  currentUserId = id;", 1),
    (WORK / 'template-v2.html',
     "function openNetEqForm(id) {\n  netEqEditId = id || null;\n  const e = id ? netEquip.find(x => x.id === id) : null;",
     "function openNetEqForm(id) {\n  netEqEditId = id || null;\n  const e = id ? netEquip.find(x => x.id === id) : null;\n  if (e && !inScopeNetEq(e)) { toast('به این تجهیز دسترسی ندارید.'); return; }", 1),
    # ---- 4) version strings ----
    (WORK / 'template-v2.html',
     '<div class="side-ver">v2.4.1 • شبکه‌ای</div>',
     '<div class="side-ver">v2.4.2 • شبکه‌ای</div>', 1),
    (WORK / 'template-v2.html',
     '— v2.4.1 • <span id="footStats"></span>',
     '— v2.4.2 • <span id="footStats"></span>', 1),
    (U / 'build_v2.py',
     "assert 'v2.4.1 • شبکه‌ای' in tpl",
     "assert 'v2.4.2 • شبکه‌ای' in tpl", 1),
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
print('apply_patch_v242.py: all replacements applied.')
