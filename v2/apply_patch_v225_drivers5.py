#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.25 drivers patch 5 — v2 + visual-v244 login-gate fixes.

Root causes (battery 3, 15 Nov 2026):
(A) check-v2.js srvCall sent the session token ONLY in the X-Portal-Token
    header. Admin endpoints read X-KB-Token only (security.go; portal.go
    reads X-Portal-Token only for /api/portal/*) — proven by curl:
    GET /api/admin/roster with X-KB-Token -> 200, with X-Portal-Token
    -> 401. So every admin GET that relies on the header token 401'd:
    the v2 seed-roster waitFor (GET /api/admin/roster, 30s timeout) and
    V7a (server roster learned) both failed, although pushRoster itself
    worked (its POST carries the token in the body). Fix: send BOTH
    headers — srvCall is used for admin AND portal calls (5 portal calls
    in check-v2.js), and each endpoint reads the one it needs.
(B) V26 (check-v2.js) and the visual-v244 boot gate require #adminUser
    to exist at boot. The v2.25 login page (item 16) replaced the login
    dialog at boot, and #adminUser is only rendered into the dialog body
    when requireAdmin opens it — so at boot hasUser is false and the
    dialog never opens (the login page shows instead). Fix: accept the
    login page's username input (#loginAdUser, in the DOM even when its
    form is hidden) for hasUser, and accept the login page being visible
    (loginPage) as the gate being shown — the same shape V26 already
    used for dlgOpen/loginPage.

Driver-only changes (no product change). Idempotent, fail-loud.
"""
import sys

def patch(path, old, new, label):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    n = text.count(old)
    if n != 1:
        print(f"FAIL {label}: anchor found {n} times (expected 1) in {path}")
        return None
    with open(path, "w", encoding="utf-8") as f:
        f.write(text.replace(old, new))
    print(f"OK {label}")
    return True

def main():
    if "v2.25-HDR" in open("driver/check-v2.js", encoding="utf-8").read():
        print("SKIP: v2.25-HDR already present (idempotent re-run)")
        return 0
    ok = patch(
        "driver/check-v2.js",
        "    if (token) headers['X-Portal-Token'] = token;",
        "    if (token) { headers['X-KB-Token'] = token; headers['X-Portal-Token'] = token; } /* v2.25-HDR: admin endpoints read X-KB-Token only (portal reads X-Portal-Token); sending only the portal header made every admin GET 401 (v2 seed push + V7a). Send both — each endpoint reads the one it needs. */",
        "v2 srvCall both headers",
    )
    if ok is None:
        return 1
    ok = patch(
        "driver/check-v2.js",
        "dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser')",
        "dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser') || !!document.getElementById('loginAdUser') /* v2.25-LOGIN-PAGE: #adminUser only exists once requireAdmin renders the dialog; the login page's #loginAdUser is in the DOM at boot */",
        "v2 V26 hasUser login page",
    )
    if ok is None:
        return 1
    ok = patch(
        "driver/visual-v244.js",
        """    await waitFor(async () => {
      const s = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({open: !!(d && d.open)}); })()`);
      return s.open === true;
    }, 15000, 'boot gate login dialog opens');""",
        """    await waitFor(async () => {
      const s = await evj(`(function(){ var d = document.getElementById('adminDlg'); var v = document.getElementById('loginView'); return JSON.stringify({open: !!(d && d.open), loginPage: !!(v && getComputedStyle(v).display !== 'none')}); })()`);
      return s.open === true || s.loginPage === true;
    }, 15000, 'boot gate login dialog opens'); /* v2.25-LOGIN-PAGE: the boot gate is the login page now, not the dialog */""",
        "visual-v244 boot gate waitFor",
    )
    if ok is None:
        return 1
    ok = patch(
        "driver/visual-v244.js",
        """    var dlg = document.getElementById('adminDlg');
    return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: !!(dlg && dlg.open), hasUser: !!document.getElementById('adminUser'), level: admin.level});""",
        """    var dlg = document.getElementById('adminDlg');
    var v = document.getElementById('loginView');
    return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: !!(dlg && dlg.open), loginPage: !!(v && getComputedStyle(v).display !== 'none'), hasUser: !!document.getElementById('adminUser') || !!document.getElementById('loginAdUser'), level: admin.level}); /* v2.25-LOGIN-PAGE: #adminUser only exists once requireAdmin renders the dialog; the login page's #loginAdUser is in the DOM at boot */""",
        "visual-v244 gate object",
    )
    if ok is None:
        return 1
    ok = patch(
        "driver/visual-v244.js",
        "check('visual-v244: boot gate shows the login dialog on a fresh machine', gate.locked === true && gate.dlgOpen === true && gate.hasUser === true, JSON.stringify(gate));",
        "check('visual-v244: boot gate shows the login dialog on a fresh machine', gate.locked === true && (gate.dlgOpen === true || gate.loginPage === true) && gate.hasUser === true, JSON.stringify(gate));",
        "visual-v244 boot gate check",
    )
    if ok is None:
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
