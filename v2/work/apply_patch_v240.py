#!/usr/bin/env python3
"""Patch v2.40 — settings restore points + portal merge into the main login.

Anchor-based, idempotent, fail-loud. Re-running is safe.
Two mechanisms:
  REPS: pure replacements (old and new MUST be disjoint — old must NOT be
    a substring of new, otherwise a re-run duplicates the insert).
  INSERTS: (path, anchor, inserted, marker, where) — skipped when `marker`
    is already in the file; fails loudly when the anchor is not unique.
    where is 'after' (default) or 'before'.

Sections: fix1 = restore-points server (restorepts.go wiring);
fix3 = portal merge (roles/ops/kerberos/main + portal.go rewrite);
fix2/fix4 = template (restore-points UI + employee view);
fix5 = version bump 2.40 + driver sweep; fix6 = check-v240.js.

Usage: python3 apply_patch_v240.py
Exits non-zero on any anchor mismatch.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'
TEMPLATE = WORK / 'template-v2.html'

# (path, old, new, expected_count) — pure replacements only, old NOT in new.
REPS = [
    # ---- fix3: /portal redirects to /; the /api/portal/* routes are gone ----
    (WORK / 'main.go',
     """	mux.HandleFunc("/portal", s.withCORS(s.handlePortalPage))                            /*v2: employee web portal*/
	mux.HandleFunc("/api/portal/login", s.withCORS(s.handlePortalLogin))                 /*v2.38-PORTALAD: portal login (AD username + password)*/
	mux.HandleFunc("/api/portal/negotiate", s.withCORS(s.portalNegotiateHandler()))      /*v2.38-PORTALAD: portal Windows auto-login (Kerberos/SPNEGO)*/
	mux.HandleFunc("/api/portal/tickets", s.withCORS(s.handlePortalTickets))             /*v2: portal own-tickets only*/
	mux.HandleFunc("/api/portal/tasks", s.withCORS(s.handlePortalTasks))                 /*v2.3: portal own-tasks (Mizito, read-only)*/""",
     """	mux.HandleFunc("/portal", s.withCORS(func(w http.ResponseWriter, r *http.Request) { /*v2.40-PORTALMERGE: the separate employee portal is gone — one login for everyone on the main page*/
		http.Redirect(w, r, "/", http.StatusFound)
	}))""", 1),
    # ---- fix3: portalFails field is gone (main.go struct) ----
    (WORK / 'main.go',
     """	adminFails      map[string]adminFail
	portalFails     map[string]adminFail
	db              *sql.DB""",
     """	adminFails      map[string]adminFail
	db              *sql.DB""", 1),
    # ---- fix3: portalFails init is gone (main.go) ----
    (WORK / 'main.go',
     """		adminFails:  map[string]adminFail{},
		portalFails: map[string]adminFail{},
		limiter:""",
     """		adminFails:  map[string]adminFail{},
		limiter:""", 1),
    # ---- fix3: fmt is unused in kerberos.go after the portal deletion ----
    (WORK / 'kerberos.go',
     """import (
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
""",
     """import (
	"log"
	"net/http"
	"strings"
	"time"
""", 1),
    # ---- fix3: filterStateForView overwrote the employee users shape ----
    (WORK / 'roles.go',
     """	if !v.nationalID {
		out.Users = stripNationalIDsList(st.Users)""",
     """	if !v.nationalID {
		// v2.40-PORTALMERGE: the employee branch above already reduced
		// users to the 6 public fields — do not overwrite it with the
		// full record (which keeps internalPhone/unit).
		if !v.employee {
			out.Users = stripNationalIDsList(st.Users)
		}""", 1),
    # ---- fix3: portalFails is gone from the test server literals ----
    (WORK / 'messenger_test.go',
     """		adminFails:  map[string]adminFail{},
		portalFails: map[string]adminFail{},
		limiter:""",
     """		adminFails:  map[string]adminFail{},
		limiter:""", 1),
    (WORK / 'persist_bench_test.go',
     """		adminFails:  map[string]adminFail{},
		portalFails: map[string]adminFail{},
		limiter:""",
     """		adminFails:  map[string]adminFail{},
		limiter:""", 1),
    (WORK / 'store_test.go',
     """		adminFails:  map[string]adminFail{},
		portalFails: map[string]adminFail{},
		limiter:""",
     """		adminFails:  map[string]adminFail{},
		limiter:""", 1),
    # ---- fix4: employee view in the template (VIEW_ROLES) ----
    (TEMPLATE,
     """  tickets: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.4: explicit — as home */""",
     """  tickets: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw', 'role-emp'], /*v2.4: explicit — as home; v2.40-PORTALMERGE: کارمند هم تیکت می‌بیند */""", 1),
    (TEMPLATE,
     """  mytasks: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.4: explicit — as home */""",
     """  mytasks: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw', 'role-emp'], /*v2.4: explicit — as home; v2.40-PORTALMERGE: کارمند هم وظیفه‌هایش را می‌بیند */""", 1),
    # ---- fix4: password-login landing for the employee ----
    (TEMPLATE,
     """        if (runPending() === 'nofn' && admin.level === 'op') showView(admin.roleId === 'role-guest' ? 'mizito' : 'mytasks'); /* item 12.2: explicit sign-in lands on My tasks (guest: Mizito) */""",
     """        if (runPending() === 'nofn' && admin.level === 'op') showView(admin.roleId === 'role-guest' ? 'mizito' : admin.roleId === 'role-emp' ? 'tickets' : 'mytasks'); /* item 12.2: explicit sign-in lands on My tasks (guest: Mizito; v2.40-PORTALMERGE: employee lands on tickets) */""", 1),
    # ---- fix4: SSO dialog unlock passes roleId/accountId ----
    (TEMPLATE,
     """        admin.unlock('op', d.name || u, d.token);""",
     """        admin.unlock('op', d.name || u, d.token, { roleId: d.roleId || 'role-op', accountId: d.accountId || '' }); /*v2.40-PORTALMERGE: کارمند AD با role-emp وارد می‌شود*/""", 1),
    # ---- fix4: main login form AD unlock passes roleId/accountId ----
    (TEMPLATE,
     """      admin.unlock('op', d.name || u, d.token);""",
     """      admin.unlock('op', d.name || u, d.token, { roleId: d.roleId || 'role-op', accountId: d.accountId || '' }); /*v2.40-PORTALMERGE: کارمند AD با role-emp وارد می‌شود*/""", 1),
    # ---- fix4: Kerberos auto-login unlock passes roleId/accountId ----
    (TEMPLATE,
     """      admin.unlock('op', d.name || d.username, d.token);""",
     """      admin.unlock('op', d.name || d.username, d.token, { roleId: d.roleId || 'role-op', accountId: d.accountId || '' }); /*v2.40-PORTALMERGE: کارمند AD با role-emp وارد می‌شود*/""", 1),
    # ---- fix4: ticket save forces the employee's own requesterId ----
    (TEMPLATE,
     """  const requesterId = document.getElementById('tRequester').value;""",
     """  const requesterId = admin.roleId === 'role-emp' ? (admin.accountId || '') : document.getElementById('tRequester').value; /*v2.40-PORTALMERGE: کارمند فقط به نام خودش تیکت می‌زند*/""", 1),
    # ---- fix4: v2RecDiff never needs whole-state for the employee ----
    (TEMPLATE,
     """  return { items: items, needWhole: needWhole };""",
     """  return { items: items, needWhole: empOnly ? false : needWhole }; /*v2.40-PORTALMERGE: کارمند whole-state نمی‌فرستد — سرور آن را خنثی می‌کند*/""", 1),
    # ---- fix7: restore-points auth — valid non-sup token gets 403, not 401 (plan: sup-only 403; adCheckToken pattern) ----
    (WORK / 'restorepts.go',
     """\t\t\tif !s.supTokenValid(tokenFromRequest(r), s.clientIP(r)) {
\t\t\t\twriteAdminErr(w, http.StatusUnauthorized, "not authorized")
\t\t\t\treturn
\t\t\t}""",
     """\t\t\tif !restoreCheckSup(w, s, tokenFromRequest(r), s.clientIP(r)) {
\t\t\t\treturn
\t\t\t}""", 3),
    (WORK / 'restorepts.go',
     """\t\t\tif !s.supTokenValid(req.Token, s.clientIP(r)) {
\t\t\t\twriteAdminErr(w, http.StatusUnauthorized, "not authorized")
\t\t\t\treturn
\t\t\t}""",
     """\t\t\tif !restoreCheckSup(w, s, req.Token, s.clientIP(r)) {
\t\t\t\treturn
\t\t\t}""", 4),
    (WORK / 'restorepts.go',
     """\t\tif !s.supTokenValid(req.Token, s.clientIP(r)) {
\t\t\twriteAdminErr(w, http.StatusUnauthorized, "not authorized")
\t\t\treturn
\t\t}""",
     """\t\tif !restoreCheckSup(w, s, req.Token, s.clientIP(r)) {
\t\t\treturn
\t\t}""", 1),
    # ---- fix7: restorepts_test.go needs time for the op-token expiry ----
    (WORK / 'restorepts_test.go',
     """import (
\t"bytes"
\t"encoding/json"
\t"net/http"
\t"net/http/httptest"
\t"testing"
)""",
     """import (
\t"bytes"
\t"encoding/json"
\t"net/http"
\t"net/http/httptest"
\t"testing"
\t"time"
)""", 1),
    # ---- fix7: driver seeds retention BEFORE creating the point, so the snapshot carries the retention rows ----
    (U / 'driver' / 'check-v240.js',
     """  // ---- restore points: create a manual point, see it in the UI list ----
  const created = await api('/api/admin/restore-points', supTok, { token: supTok, name: 'v240-test' });
  const ptId = ((created.data || {}).point || {}).id || '';
  check('V240-5a manual restore point created via API', created.status === 201 && ptId !== '', JSON.stringify({ status: created.status, ptId: ptId }));""",
     """  // ---- restore points: create a manual point, see it in the UI list ----
  // retention is written explicitly first so the point snapshot carries the
  // retention rows (a fresh server only has Go defaults, not meta rows);
  // otherwise the preview would list the bump under Removed, not Changed.
  const ret0 = await api('/api/admin/retention?token=' + encodeURIComponent(supTok), supTok);
  const rt0 = (ret0.data || {}).retention || {};
  const seeded = await api('/api/admin/retention', supTok, { token: supTok, archiveAfterDays: rt0.archiveAfterDays || 180, purgeTrashAfterDays: rt0.purgeTrashAfterDays || 30, backupKeep: rt0.backupKeep || 30, backupIntervalH: rt0.backupIntervalH || 6 });
  const created = await api('/api/admin/restore-points', supTok, { token: supTok, name: 'v240-test' });
  const ptId = ((created.data || {}).point || {}).id || '';
  check('V240-5a manual restore point created via API', seeded.status === 200 && created.status === 201 && ptId !== '', JSON.stringify({ seeded: seeded.status, status: created.status, ptId: ptId }));""", 1),
    (U / 'driver' / 'check-v240.js',
     """  // ---- restore points: preview + restore round-trip (retention) ----
  const ret0 = await api('/api/admin/retention?token=' + encodeURIComponent(supTok), supTok);
  const rt0 = (ret0.data || {}).retention || {};
  const bumped = await api('/api/admin/retention', supTok, { token: supTok, archiveAfterDays: (rt0.archiveAfterDays || 180) + 1, purgeTrashAfterDays: rt0.purgeTrashAfterDays || 30, backupKeep: rt0.backupKeep || 30, backupIntervalH: rt0.backupIntervalH || 6 });""",
     """  // ---- restore points: preview + restore round-trip (retention) ----
  const bumped = await api('/api/admin/retention', supTok, { token: supTok, archiveAfterDays: (rt0.archiveAfterDays || 180) + 1, purgeTrashAfterDays: rt0.purgeTrashAfterDays || 30, backupKeep: rt0.backupKeep || 30, backupIntervalH: rt0.backupIntervalH || 6 });""", 1),
    # ---- fix7b: test sends the token via the X-KB-Token header, never a ?token= URL (tooling redacts URL tokens) ----
    (WORK / 'restorepts_test.go',
     """func TestRestorePointsNonSupForbidden(t *testing.T) {
\ts := newStoreServer(t)
\ts.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op"}
\tcode, _ := rpCall(t, s, "GET", "/api/admin/restore-points?token=<redacted>", nil)
\tif code != 403 {
\t\tt.Fatalf("op list: code=%d (want 403)", code)
\t}
\tcode, _ = rpCall(t, s, "POST", "/api/admin/restore-points", map[string]any{"token": "test-op-token", "name": "x"})
\tif code != 403 {
\t\tt.Fatalf("op create: code=%d (want 403)", code)
\t}
\tcode, _ = rpCall(t, s, "GET", "/api/admin/restore-points?token=<redacted>", nil)
\tif code != 401 {
\t\tt.Fatalf("bad token: code=%d (want 401)", code)
\t}
}""",
     """func TestRestorePointsNonSupForbidden(t *testing.T) {
\ts := newStoreServer(t)
\ts.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op"}
\t// توکن را از هدر می‌فرستیم نه از ?token= در URL (متن URL در ابزارها رداکت می‌شود).
\t// Send the token via header, not a ?token= URL (URL text gets redacted by tooling).
\tget := func(tok string) int {
\t\treq := httptest.NewRequest(http.MethodGet, "/api/admin/restore-points", nil)
\t\treq.Header.Set("X-KB-Token", tok)
\t\trec := httptest.NewRecorder()
\t\ts.handleRestorePoints(rec, req)
\t\treturn rec.Code
\t}
\tif code := get("test-op-token"); code != 403 {
\t\tt.Fatalf("op list: code=%d (want 403)", code)
\t}
\tcode, _ := rpCall(t, s, "POST", "/api/admin/restore-points", map[string]any{"token": "test-op-token", "name": "x"})
\tif code != 403 {
\t\tt.Fatalf("op create: code=%d (want 403)", code)
\t}
\tif code := get("bad-token"); code != 401 {
\t\tt.Fatalf("bad token: code=%d (want 401)", code)
\t}
}""", 1),
    # ---- fix8: api() generated a syntax error for every POST with a body
    # (JSON.stringify( never closed) — all restore-points POSTs got status 0.
    # The v232-v236 drivers have the correct '),' ending; v237-v240 copied a
    # broken ',' ending. Only v240 POSTs via api(), so only it is fixed here. ----
    (U / 'driver' / 'check-v240.js',
     """        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + ','}""",
     """        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + '),' }""", 1),
    # ---- fix8: V240-8 — the scheduler only fires when the hour matches, so
    # point the schedule at the current hour first (re-point once mid-wait in
    # case the hour rolls over); a fresh server at 09:31 never sees 02:00. ----
    (U / 'driver' / 'check-v240.js',
     """  // ---- restore points: the scheduler creates one automatic point a day ----
  const autoOk = await waitFor(async () => {
    const pts = await rpList(supTok);
    return pts.some(function (p) { return p.auto === true; });
  }, 150000, 'automatic restore point');""",
     """  // ---- restore points: the scheduler creates one automatic point a day ----
  // The scheduler only fires when the hour matches (it ticks every minute),
  // so point the schedule at the current hour first; re-point once mid-wait
  // in case the hour rolls over during the poll.
  async function setRpHour() {
    const h = new Date().getHours();
    await api('/api/admin/restore-points/settings', supTok, { token: supTok, enabled: true, hour: h, freq: 'daily', weekday: 0 });
    return h;
  }
  await setRpHour();
  let autoOk = await waitFor(async () => {
    const pts = await rpList(supTok);
    return pts.some(function (p) { return p.auto === true; });
  }, 75000, 'automatic restore point');
  if (!autoOk) {
    await setRpHour();
    autoOk = await waitFor(async () => {
      const pts = await rpList(supTok);
      return pts.some(function (p) { return p.auto === true; });
    }, 75000, 'automatic restore point (retry)');
  }""", 1),
    # ---- fix8: V240-12/V240-20 detail expressions dereferenced .data eagerly
    # and crashed the driver when the API call failed (line 238:302). ----
    (U / 'driver' / 'check-v240.js',
     """JSON.stringify({ ok: good.data.ok, roleId: good.data.roleId, accountId: good.data.accountId, employee: good.data.employee })""",
     """JSON.stringify(good.data || good)""", 1),
    (U / 'driver' / 'check-v240.js',
     """JSON.stringify({ lockFails: lockFails, status: lockedOut.status, code: lockedOut.data.code })""",
     """JSON.stringify({ lockFails: lockFails, status: lockedOut.status, code: (lockedOut.data || {}).code })""", 1),
    # ---- fix9: V240-15 — settings has no data-view button; it is #serverBtn
    # (hidden for the employee via display:none), so vis('settings') was null. ----
    (U / 'driver' / 'check-v240.js',
     """  const empMenu = await evj(`(function(){ function vis(v){ var b=document.querySelector('button[data-view="'+v+'"]'); var li=b?b.closest('li'):null; return li?getComputedStyle(li).display!=='none':null; } return JSON.stringify({ tickets: vis('tickets'), mytasks: vis('mytasks'), home: vis('home'), servers: vis('servers'), settings: vis('settings') }); })()`);
  check('V240-15 employee SSO login: role-emp, lands on tickets, menu shows only tickets/mytasks', empIn === true && empView === true && empMenu.tickets === true && empMenu.mytasks === true && empMenu.home === false && empMenu.servers === false && empMenu.settings === false, JSON.stringify({ empIn: empIn, empView: empView, menu: empMenu }));""",
     """  const empMenu = await evj(`(function(){ function vis(v){ var b=document.querySelector('button[data-view="'+v+'"]'); var li=b?b.closest('li'):null; return li?getComputedStyle(li).display!=='none':null; } var sb=document.getElementById('serverBtn'); return JSON.stringify({ tickets: vis('tickets'), mytasks: vis('mytasks'), home: vis('home'), servers: vis('servers'), settingsHidden: sb ? getComputedStyle(sb).display === 'none' : null }); })()`);
  check('V240-15 employee SSO login: role-emp, lands on tickets, menu shows only tickets/mytasks', empIn === true && empView === true && empMenu.tickets === true && empMenu.mytasks === true && empMenu.home === false && empMenu.servers === false && empMenu.settingsHidden === true, JSON.stringify({ empIn: empIn, empView: empView, menu: empMenu }));""", 1),
    # ---- fix10b: correct the V240-17 comment — the run2 cause was the category,
    # not timing (the form defaults to tc-hardware after the sync reorders ticketCats). ----
    (U / 'driver' / 'check-v240.js',
     """  // The ticket form fills its requester picker asynchronously; make sure the
  // typed values stuck before clicking save, and dump #ticketErr if the save
  // does not land (run2 failed here with no error surfaced; a probe of the
  // same click path on the run2 server saved fine, so this is timing).""",
     """  // The form defaults to the alphabetically-first category after the server
  // sync reorders ticketCats (tc-hardware, which requires an asset), so the
  // category is set explicitly (tc-internet) and the typed values are verified
  // before clicking save; #ticketErr is dumped if the save does not land.""", 1),
    (U / 'driver' / 'check-v240.js',
     """  check('V240-17 employee ticket is created and recorded with requester = session user', ticketInList === true && sup2.ok === true && stAfter.found === true && stAfter.requester === 'U-AD240', JSON.stringify({ inList: ticketInList, stAfter: stAfter }));""",
     """  check('V240-17 employee ticket is created and recorded with requester = session user', ticketInList === true && sup2.ok === true && stAfter.found === true && stAfter.requester === 'U-AD240', JSON.stringify({ inList: ticketInList, stAfter: stAfter, diag: saveDiag }));""", 1),
    # ---- fix10: V240-17 — the form defaults to the alphabetically-first category
    # (tc-hardware, requiresAsset) after the server sync reorders ticketCats, so
    # the save was blocked by the asset validation. Set the category explicitly
    # (unified.js pattern: value + change event for fillTicketTopics). ----
    (U / 'driver' / 'check-v240.js',
     """  await ev(`(function(){ document.getElementById('tTitle').value='تست v240 کارمند'; document.getElementById('tDesc').value='اینترنت قطع است'; return 'ok'; })()`);
  await sleep(500);""",
     """  await ev(`(function(){ document.getElementById('tTitle').value='تست v240 کارمند'; document.getElementById('tDesc').value='اینترنت قطع است'; document.getElementById('tCategory').value='tc-internet'; document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(500);""", 1),
    (U / 'driver' / 'check-v240.js',
     """    await ev(`(function(){ document.getElementById('tTitle').value='تست v240 کارمند'; document.getElementById('tDesc').value='اینترنت قطع است'; return 'ok'; })()`);
    await sleep(500);""",
     """    await ev(`(function(){ document.getElementById('tTitle').value='تست v240 کارمند'; document.getElementById('tDesc').value='اینترنت قطع است'; document.getElementById('tCategory').value='tc-internet'; document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
    await sleep(500);""", 1),
    # ---- fix11: V240-17 root cause — the employee's diff carried the 15
    # foreign pilot tickets (baked into the standard build's seed; the
    # state GET filters them but the seed survives in globals) as new
    # records with baseVersion 0, and the server rejects the WHOLE batch
    # with 403 forbidden-record on T-P01 — so the employee's own ticket
    # never landed (run4: local list OK, server missing; probe-v240-emp-
    # establish + the API batch test proved it). Mirror the server gate
    # (roles.go recordWriteAllowed, employee branch): skip tickets whose
    # requesterId is someone else's. The deletions loop needs no change:
    # foreign tickets arrive as tombstones in the records GET and never
    # enter the snapshot, so a snapshot deletion is always the own ticket.
    (TEMPLATE,
     """    if (empOnly && coll !== 'tickets') return; /*v2.40-PORTALMERGE: فقط تیکت*/
      var id = v2RecIdOf(o);""",
     """    if (empOnly && coll !== 'tickets') return; /*v2.40-PORTALMERGE: فقط تیکت — و فقط تیکت خودش (خط بعد)*/
      if (empOnly && coll === 'tickets' && o.requesterId && o.requesterId !== admin.accountId) return; /*v2.40-PORTALMERGE: تیکتِ دیگری را نفرست — آینه گیت سرور (roles.go recordWriteAllowed): سرور کل دسته را ۴۰۳ می‌کند (V240-17: سید پایلوت ۱۵ تیکت خارجی را با bv=0 در دیف می‌گذاشت و تیکت خود کارمند هم با دسته رد می‌شد)*/
      var id = v2RecIdOf(o);""", 1),
    # ---- fix11b: the fix11 REPS changed the fix4 INSERT marker comment,
    # so the fix4 INSERT re-fired in the same run and duplicated the
    # collection-filter line. Remove the duplicate (the fix4 INSERT marker
    # is updated to the new comment, so it stays skipped on re-runs).
    (TEMPLATE,
     """    if (empOnly && coll !== 'tickets') return; /*v2.40-PORTALMERGE: فقط تیکت*/
    if (empOnly && coll !== 'tickets') return; /*v2.40-PORTALMERGE: فقط تیکت — و فقط تیکت خودش (خط بعد)*/""",
     """    if (empOnly && coll !== 'tickets') return; /*v2.40-PORTALMERGE: فقط تیکت — و فقط تیکت خودش (خط بعد)*/""", 1),
    # ---- fix11: V240-17 — poll the server state until the ticket lands
    # (the record sync is async; run4 read the server once, right after
    # the sup login, before the sync arrived).
    (U / 'driver' / 'check-v240.js',
     """  const stAfter = await evj(`(function(){ return store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 5000).then(function(r){ return r.json(); }).then(function(d){ var ts=((d.state||d).tickets||[]); var t=ts.find(function(x){ return x.title==='تست v240 کارمند'; }); return JSON.stringify({found:!!t, requester:t?t.requesterId:null}); }).catch(function(e){ return JSON.stringify({err:String(e)}); }); })()`);""",
     """  // The record sync is async (store.save() posts /api/records, then the
  // server applies it) — poll the server state until the ticket lands
  // instead of a single read right after the sup login (run4: the local
  // list had it but the server read came back before the sync arrived).
  let stAfter = { found: false, requester: null };
  for (let i = 0; i < 10 && stAfter.found !== true; i++) {
    stAfter = await evj(`(function(){ return store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 5000).then(function(r){ return r.json(); }).then(function(d){ var ts=((d.state||d).tickets||[]); var t=ts.find(function(x){ return x.title==='تست v240 کارمند'; }); return JSON.stringify({found:!!t, requester:t?t.requesterId:null}); }).catch(function(e){ return JSON.stringify({err:String(e)}); }); })()`);
    if (stAfter.found !== true) await sleep(2000);
  }""", 1),
    # ---- fix11: V240-20 — the auth rate limiter allows 10 verify calls
    # per minute per IP and the driver already spent ~8 in this window
    # (sup logins, AD logins, SSO), so in run4 the 6th loop call hit 429
    # instead of 200 ad_locked. Wait out the 60s window first: the last
    # auth call (sup2, V240-17) was ~10s before this point, so a 70s
    # sleep puts the whole loop in a fresh window (6 calls < 10) while
    # the 60s account lockout from the 5 wrong passwords is still active
    # for the final right-password call (~38s after the loop starts).
    (U / 'driver' / 'check-v240.js',
     """  // V240-11 spent 1 failure, but the V240-12 success reset the counter,
  // so this is a fresh count: 5 wrong passwords, then the right one gets
  // 200 ad_locked (verify-ad answers lockout with 200, not 429).
  let lockFails = 0;""",
     """  // V240-11 spent 1 failure, but the V240-12 success reset the counter,
  // so this is a fresh count: 5 wrong passwords, then the right one gets
  // 200 ad_locked (verify-ad answers lockout with 200, not 429).
  // fix11: wait out the auth rate-limit window (10 verify calls/min/IP)
  // before the loop — see the long comment in the patch script.
  await sleep(70000);
  let lockFails = 0;""", 1),
    # ---- fix12: full battery round 1 — 5 FAILs, two root causes ----
    # (a) Role count 7 -> 8: v2.40 added role-emp to ROLE_SEED, but the old
    # drivers still assert 7 roles (U0, R8 x2, V230-95). The product is
    # right (8 roles); the baselines move. (b) V222-14: the re-save sync
    # takes ~3s (save-chain serialization behind the create's save +
    # establish + POST — the rename landed at 11:05:30 in the solo run,
    # after the single read 1200ms after the click) — poll until it lands
    # instead of one read (same pattern as V240-17).
    (U / 'driver' / 'check-unified.js',
     """+ 8 posts + 7 roles + 9 cats', // v2.4: +role-guest, +R-GUEST; v2.33: +role-topic, +3 categories""",
     """+ 8 posts + 8 roles + 9 cats', // v2.4: +role-guest, +R-GUEST; v2.33: +role-topic, +3 categories; v2.40: +role-emp""", 1),
    (U / 'driver' / 'check-unified.js',
     """b.roles === 7 && b.cats === 9""",
     """b.roles === 8 && b.cats === 9""", 1),
    (U / 'driver' / 'check-regression.js',
     """r8.colls.roles === 7 /* v2.4: +role-guest; v2.33: +role-topic */""",
     """r8.colls.roles === 8 /* v2.4: +role-guest; v2.33: +role-topic; v2.40: +role-emp */""", 1),
    (U / 'driver' / 'check-v230.js',
     """check('V230-95 fresh server seeds the 7 login roles', roleIds.length === 7 && ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw', 'role-topic', 'role-guest'].every(id => roleIds.indexOf(id) >= 0), JSON.stringify(roleIds));""",
     """check('V230-95 fresh server seeds the 8 login roles', roleIds.length === 8 && ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw', 'role-topic', 'role-guest', 'role-emp'].every(id => roleIds.indexOf(id) >= 0), JSON.stringify(roleIds));""", 1),
    (U / 'driver' / 'check-v222.js',
     """  const srvOnSrv = await serverServers(supTok);
  check('V222-14 web server + traffic reached the server', srvOnSrv.some(s => s.name === 'وب‌سرور تست (ویرایش نام)' && s.trafficSource === 'manual' && s.trafficNote === 'ماه گذشته ۱۲ گیگابایت — از پنل هاست'), 'n=' + srvOnSrv.length);""",
     """  // The re-save sync takes ~3s (save-chain serialization behind the
  // create's save + establish + POST — the rename landed at 11:05:30 in
  // the solo run, after the single read 1200ms after the click) — poll
  // until it lands instead of one read (same pattern as V240-17).
  let srvOnSrv = [];
  const srvFound = await waitFor(async () => {
    srvOnSrv = await serverServers(supTok);
    return srvOnSrv.some(s => s.name === 'وب‌سرور تست (ویرایش نام)' && s.trafficSource === 'manual' && s.trafficNote === 'ماه گذشته ۱۲ گیگابایت — از پنل هاست');
  }, 20000, 'renamed web server on the server');
  check('V222-14 web server + traffic reached the server', srvFound === true, 'n=' + srvOnSrv.length);""", 1),
]

# DELETES: (path, start_marker) — remove from start_marker to EOF.
# Skipped when the marker is already gone.
DELETES = [
    # ---- fix3: portal SPNEGO handlers are gone (kerberos.go tail) ----
    (WORK / 'kerberos.go',
     '// portalNegotiateHandler is the /api/portal/negotiate endpoint'),
]

# (path, anchor, inserted, marker, where) — where: 'after' | 'before'.
INSERTS = [
    # ---- fix1: restore_points table (store.go) ----
    (WORK / 'store.go',
     """	// v2 web: employee-portal sessions (token -> user, 8h expiry).
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS portal_sessions(
		token TEXT PRIMARY KEY, user_id TEXT NOT NULL,
		expires_at INTEGER NOT NULL, ip TEXT NOT NULL,
		created_at INTEGER NOT NULL)`); err != nil {
		return err
	}""",
     """
	// v2.40-RESTOREPTS: settings restore points (snapshot JSON blob).
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS restore_points(
		id TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
		auto INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL, data TEXT NOT NULL)`); err != nil {
		return err
	}""",
     'CREATE TABLE IF NOT EXISTS restore_points', 'after'),
    # ---- fix1: restore-points routes (main.go) ----
    (WORK / 'main.go',
     """	mux.HandleFunc("/api/admin/retention", s.withCORS(s.handleRetention))                   /*v2: retention policy*/""",
     """
	mux.HandleFunc("/api/admin/restore-points", s.withCORS(s.handleRestorePoints))          /*v2.40-RESTOREPTS: settings restore points*/
	mux.HandleFunc("/api/admin/restore-points/", s.withCORS(s.handleRestorePoints))         /*v2.40-RESTOREPTS: .../{id}/preview|restore|pin + settings*/""",
     '/api/admin/restore-points', 'after'),
    # ---- fix1: restore scheduler goroutine (main.go) ----
    (WORK / 'main.go',
     """	go func() {
		t := time.NewTicker(24 * time.Hour)""",
     """	// v2.40-RESTOREPTS: automatic restore point on the supervisor-configured
	// schedule (default daily 02:00) — see runRestoreScheduler in restorepts.go.
	go runRestoreScheduler(s)
""",
     'go runRestoreScheduler(s)', 'before'),
    # ---- fix2: restore-points block in the backup settings section ----
    (WORK / 'template-v2.html',
     """    <p class="meta" id="bkDirLine"></p>""",
     """
    <h4 style="margin:16px 0 2px">نقاط بازیابی تنظیمات</h4>
    <p class="hint">عکس فوری از همه تنظیمات (دسته‌ها، نقش‌ها، واحدها، قوانین مسیریابی و …) — فقط تنظیمات، نه داده عملیاتی. نقطه خودکار هر روز ساعت ۰۲:۰۰ ساخته می‌شود (قابل تغییر)؛ حداکثر ۳۰ نقطه نگه داشته می‌شود و نقطه‌های پین‌شده حذف نمی‌شوند.</p>
    <div class="admin-pw-row">
      <div class="admin-pw-info"><b>نقطه خودکار</b><div class="meta">زمان‌بندی ساخت خودکار</div></div>
      <label style="display:flex;align-items:center;gap:4px"><input id="rpSchedEnabled" type="checkbox"> فعال</label>
      <select id="rpSchedFreq" style="max-width:110px"><option value="daily">روزانه</option><option value="weekly">هفتگی</option></select>
      <select id="rpSchedWeekday" style="max-width:130px;display:none"><option value="6">شنبه</option><option value="0">یکشنبه</option><option value="1">دوشنبه</option><option value="2">سه‌شنبه</option><option value="3">چهارشنبه</option><option value="4">پنجشنبه</option><option value="5">جمعه</option></select>
      <label style="display:flex;align-items:center;gap:4px">ساعت <select id="rpSchedHour" style="max-width:70px"></select></label>
      <button class="btn ghost" id="rpSchedSaveBtn" type="button">ثبت زمان‌بندی</button>
    </div>
    <div class="row"><button class="btn ghost" id="rpCreateBtn" type="button">＋ ایجاد نقطه بازیابی</button></div>
    <div id="restorePtsList"></div>""",
     'id="restorePtsList"', 'after'),
    # ---- fix2: restore preview dialog (before the lightbox) ----
    (WORK / 'template-v2.html',
     """<div id="lightbox">""",
     """<dialog id="rpPreviewDlg">
  <h2>پیش‌نمایش بازیابی</h2>
  <p class="hint" id="rpPreviewHint"></p>
  <div id="rpPreviewBody"></div>
  <div class="row dlg-foot">
    <button class="btn" id="rpPreviewApplyBtn" type="button">بازیابی شود</button>
    <button class="btn ghost" id="rpPreviewCloseBtn" type="button">لغو</button>
  </div>
</dialog>

""",
     'id="rpPreviewDlg"', 'before'),
    # ---- fix2: restore-points JS (after the backup buttons) ----
    (WORK / 'template-v2.html',
     """document.getElementById('bkOpenDirBtn').onclick = async () => { try { if (window.kb && window.kb.openBackupDir) await window.kb.openBackupDir(); } catch (e) {} };""",
     """
/* v2.40-RESTOREPTS: نقاط بازیابی تنظیمات (فقط سرپرست) */
function rpIsSup() { return typeof admin !== 'undefined' && admin.level === 'sup' && !!admin.token; }
async function loadRestorePts() {
  const list = document.getElementById('restorePtsList');
  if (!list || !rpIsSup()) return;
  try {
    const r = await store._fetch('/api/admin/restore-points?token=' + encodeURIComponent(admin.token), {}, 8000);
    const d = await r.json().catch(function () { return {}; });
    if (!r.ok || !d.ok) { list.innerHTML = '<p class="meta">بارگیری نقاط بازیابی ناموفق بود.</p>'; return; }
    renderRestorePts(d.points || []);
  } catch (e) { list.innerHTML = '<p class="meta">بارگیری نقاط بازیابی ناموفق بود.</p>'; }
}
function renderRestorePts(pts) {
  const list = document.getElementById('restorePtsList');
  if (!list) return;
  if (!pts.length) { list.innerHTML = '<p class="meta">هنوز نقطه بازیابی ساخته نشده است.</p>'; return; }
  list.innerHTML = pts.map(function (p) {
    var dt = '';
    try { dt = fmtJalaliDT(new Date(p.createdAt * 1000).getTime()); } catch (e) { dt = new Date(p.createdAt * 1000).toLocaleString('fa-IR'); }
    return '<div class="admin-pw-row"><div class="admin-pw-info"><b>' + esc(p.name || '') + (p.auto ? ' <span class="meta">خودکار</span>' : '') + (p.pinned ? ' <span class="meta">پین</span>' : '') + '</b><div class="meta">' + esc(dt) + ' — ' + (p.metaKeys || 0) + ' کلید، ' + (p.records || 0) + ' رکورد' + (p.note ? ' — ' + esc(p.note) : '') + '</div></div>' +
      '<button class="btn ghost btn-sm" type="button" onclick=\\'previewRestorePt(' + JSON.stringify(p.id) + ')\\'>پیش‌نمایش</button>' +
      '<button class="btn ghost btn-sm" type="button" onclick=\\'togglePinRestorePt(' + JSON.stringify(p.id) + ',' + (!p.pinned) + ')\\'>' + (p.pinned ? 'برداشتن پین' : 'پین') + '</button>' +
      '<button class="btn ghost btn-sm" type="button" onclick=\\'deleteRestorePt(' + JSON.stringify(p.id) + ')\\'>حذف</button></div>';
  }).join('');
}
var rpPreviewId = null;
async function previewRestorePt(id) {
  if (!rpIsSup()) return;
  try {
    const r = await store._fetch('/api/admin/restore-points/' + encodeURIComponent(id) + '/preview?token=' + encodeURIComponent(admin.token), {}, 8000);
    const d = await r.json().catch(function () { return {}; });
    if (!r.ok || !d.ok) { toast('بارگیری پیش‌نمایش ناموفق بود.'); return; }
    const pv = d.preview || {};
    rpPreviewId = id;
    document.getElementById('rpPreviewHint').textContent = 'نقطه «' + (pv.name || '') + '» — این تغییرات اعمال می‌شود:';
    var h = '';
    var m = pv.meta || {};
    var ma = m.added || [], mr = m.removed || [], mc = m.changed || [];
    if (ma.length || mr.length || mc.length) {
      h += '<p><b>تنظیمات (meta):</b> ' + ma.length + ' اضافه، ' + mr.length + ' حذف، ' + mc.length + ' تغییر</p>';
      if (mc.length) h += '<p class="meta">' + mc.slice(0, 10).map(esc).join('، ') + '</p>';
    }
    (pv.records || []).concat(pv.refLists || []).forEach(function (c) {
      h += '<p><b>' + esc(c.collection) + ':</b> ' + c.added + ' اضافه، ' + c.removed + ' حذف، ' + c.changed + ' تغییر</p>';
    });
    if (!h) h = '<p>هیچ تفاوتی با وضعیت فعلی نیست.</p>';
    document.getElementById('rpPreviewBody').innerHTML = h;
    const dlg = document.getElementById('rpPreviewDlg');
    if (dlg && typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
  } catch (e) { toast('بارگیری پیش‌نمایش ناموفق بود.'); }
}
document.getElementById('rpPreviewCloseBtn').onclick = () => document.getElementById('rpPreviewDlg').close();
document.getElementById('rpPreviewApplyBtn').onclick = async () => {
  if (!rpPreviewId) return;
  const id = rpPreviewId; rpPreviewId = null;
  document.getElementById('rpPreviewDlg').close();
  try {
    const r = await store._fetch('/api/admin/restore-points/' + encodeURIComponent(id) + '/restore', { method: 'POST', body: JSON.stringify({ token: admin.token }) }, 8000);
    const d = await r.json().catch(function () { return {}; });
    if (r.ok && d.ok) { toast('تنظیمات بازیابی شد.'); if (typeof aiPullNow === 'function') aiPullNow(); loadRestorePts(); }
    else toast('بازیابی ناموفق بود.');
  } catch (e) { toast('بازیابی ناموفق بود.'); }
};
async function createRestorePt() {
  const name = prompt('نام نقطه بازیابی (اختیاری):', '') || '';
  const note = prompt('یادداشت (اختیاری):', '') || '';
  try {
    const r = await store._fetch('/api/admin/restore-points', { method: 'POST', body: JSON.stringify({ token: admin.token, name: name, note: note }) }, 8000);
    const d = await r.json().catch(function () { return {}; });
    if (r.ok && d.ok) { toast('نقطه بازیابی ساخته شد.'); loadRestorePts(); }
    else toast('ساخت نقطه بازیابی ناموفق بود.');
  } catch (e) { toast('ساخت نقطه بازیابی ناموفق بود.'); }
}
async function togglePinRestorePt(id, pinned) {
  try {
    const r = await store._fetch('/api/admin/restore-points/' + encodeURIComponent(id) + '/pin', { method: 'POST', body: JSON.stringify({ token: admin.token, pinned: pinned }) }, 8000);
    const d = await r.json().catch(function () { return {}; });
    if (r.ok && d.ok) loadRestorePts();
    else toast('تغییر پین ناموفق بود.');
  } catch (e) { toast('تغییر پین ناموفق بود.'); }
}
async function deleteRestorePt(id) {
  if (!confirm('نقطه بازیابی حذف شود؟')) return;
  try {
    const r = await store._fetch('/api/admin/restore-points/' + encodeURIComponent(id), { method: 'DELETE', body: JSON.stringify({ token: admin.token }) }, 8000);
    const d = await r.json().catch(function () { return {}; });
    if (r.ok && d.ok) { toast('نقطه بازیابی حذف شد.'); loadRestorePts(); }
    else toast('حذف ناموفق بود.');
  } catch (e) { toast('حذف ناموفق بود.'); }
}
async function loadRestorePtsSchedule() {
  if (!rpIsSup()) return;
  const hourSel = document.getElementById('rpSchedHour');
  if (hourSel && !hourSel.options.length) {
    for (let h = 0; h < 24; h++) { const o = document.createElement('option'); o.value = String(h); o.textContent = faNum(h) + ':00'; hourSel.appendChild(o); }
  }
  try {
    const r = await store._fetch('/api/admin/restore-points/settings?token=' + encodeURIComponent(admin.token), {}, 8000);
    const d = await r.json().catch(function () { return {}; });
    const st = (d && d.schedule) || {};
    document.getElementById('rpSchedEnabled').checked = st.enabled !== false;
    document.getElementById('rpSchedFreq').value = st.freq || 'daily';
    document.getElementById('rpSchedWeekday').value = String(st.weekday == null ? 6 : st.weekday);
    document.getElementById('rpSchedHour').value = String(st.hour == null ? 2 : st.hour);
    document.getElementById('rpSchedWeekday').style.display = (st.freq === 'weekly') ? '' : 'none';
  } catch (e) {}
}
async function saveRestorePtsSchedule() {
  try {
    const r = await store._fetch('/api/admin/restore-points/settings', { method: 'POST', body: JSON.stringify({ token: admin.token, enabled: document.getElementById('rpSchedEnabled').checked, hour: +document.getElementById('rpSchedHour').value || 2, freq: document.getElementById('rpSchedFreq').value, weekday: +document.getElementById('rpSchedWeekday').value || 0 }) }, 8000);
    const d = await r.json().catch(function () { return {}; });
    if (r.ok && d.ok) toast('زمان‌بندی نقطه بازیابی ثبت شد.');
    else toast('ثبت زمان‌بندی ناموفق بود.');
  } catch (e) { toast('ثبت زمان‌بندی ناموفق بود.'); }
}
document.getElementById('rpCreateBtn').onclick = () => requireAdmin('ایجاد نقطه بازیابی', createRestorePt, 'sup');
document.getElementById('rpSchedSaveBtn').onclick = () => requireAdmin('زمان‌بندی نقطه بازیابی', saveRestorePtsSchedule, 'sup');
document.getElementById('rpSchedFreq').onchange = () => { document.getElementById('rpSchedWeekday').style.display = document.getElementById('rpSchedFreq').value === 'weekly' ? '' : 'none'; };""",
     'function loadRestorePts()', 'after'),
    # ---- fix2: load restore points when the backup section opens ----
    (WORK / 'template-v2.html',
     """  else if (key === 'routing') renderRoutingMgr(); /*v2.33-ROUTE*/""",
     """
  else if (key === 'backup') { loadRestorePts(); loadRestorePtsSchedule(); } /*v2.40-RESTOREPTS*/""",
     'loadRestorePts(); loadRestorePtsSchedule();', 'after'),
    # ---- fix3: employee fields on roleView (roles.go) ----
    (WORK / 'roles.go',
     """	// ticketsMineOnly (role-net, role-sw): only tickets whose
	// assigneeId is the caller's own roster id are visible/writable.
	ticketsMineOnly bool""",
     """
	// employee (role-emp, v2.40-PORTALMERGE): the employee view — only
	// the employee's own tickets (by requesterId) and own tasks.
	employee bool
	// ticketsRequesterOnly (role-emp): only tickets whose requesterId
	// is the caller's own user id are visible/writable.
	ticketsRequesterOnly bool""",
     'ticketsRequesterOnly bool', 'after'),
    # ---- fix3: employeeView() (roles.go) ----
    (WORK / 'roles.go',
     """func guestView() roleView {
	return roleView{guest: true, trash: false, history: false, netEquip: false, bookOverrides: false, nationalID: false,
		restrictedSets: true, ticketsMineOnly: true, serversScoped: true, projectsScoped: true}
}""",
     """

// نمای کارمند (محدودترین نما بعد از مهمان: فقط تیکت‌های خودش و وظیفه‌های خودش).
// Employee view (most restricted after guest: only their own tickets —
// by requesterId — and their own tasks; no servers, no reference data).
func employeeView() roleView {
	return roleView{employee: true, trash: false, history: false, netEquip: false, bookOverrides: false, nationalID: false,
		restrictedSets: true, ticketsRequesterOnly: true, projectsScoped: true}
}""",
     'func employeeView()', 'after'),
    # ---- fix3: role-emp case in viewForRole (roles.go) ----
    (WORK / 'roles.go',
     """	case "role-guest": /*v2.4: B7 — مهمان، محدودترین نما*/
		return guestView()""",
     """
	case "role-emp": /*v2.40-PORTALMERGE: کارمند — نمای کارمند داخل سامانه*/
		return employeeView()""",
     'case "role-emp":', 'after'),
    # ---- fix3: employee branch in recordCollectionAllowed (roles.go) ----
    (WORK / 'roles.go',
     """func recordCollectionAllowed(coll, id string, v roleView) bool {
	if v.full {
		return true
	}""",
     """
	if v.employee {
		// کارمند (v2.40-PORTALMERGE): فقط تیکت‌های خودش، وظیفه‌های خودش،
		// پروژه‌های دارای وظیفه خودش، الگوهای وظیفه، کاربران (شکل تقلیل‌یافته)،
		// نقش‌ها، اداره‌ها و دسته‌بندی تیکت + singletonهای stats/quizResults؛
		// بقیه — سرور، تجهیز، تحویل، ورودی، درس، پست، نوع دسترسی، وضعیت
		// کاربر، پاسخ آماده، سابقه ورود، بازبینی دسترسی، سطل و
		// bookOverrides — بسته‌اند.
		switch coll {
		case "tickets", "tasks", "projects", "taskTemplates", "users", "roles", "departments", "ticketCategories":
			return true
		case "singletons":
			return id != "bookOverrides"
		case "cleared":
			switch id {
			case "tickets", "tasks", "projects", "taskTemplates", "users", "roles", "departments", "ticketCategories", "stats", "quizResults":
				return true
			}
			return false
		}
		return false
	}""",
     '// کارمند (v2.40-PORTALMERGE): فقط تیکت‌های خودش، وظیفه‌های خودش،', 'after'),
    # ---- fix3: employee branch in recordWriteCollectionAllowed (roles.go) ----
    (WORK / 'roles.go',
     """func recordWriteCollectionAllowed(coll, id string, v roleView) bool {""",
     """
	if v.employee {
		// کارمند فقط تیکت می‌نویسد — گیت رکوردی در recordWriteAllowed
		// آن را به تیکت‌های خودش محدود می‌کند (بدون حذف).
		return coll == "tickets"
	}""",
     '// کارمند فقط تیکت می‌نویسد', 'after'),
    # ---- fix3: employee branch in recordWriteAllowed (roles.go) ----
    (WORK / 'roles.go',
     """	if rec.Collection == "topoPrefs" && v.full {
		return !rec.Deleted && rec.ID == "topoview:supervisor"
	}
	if v.full {
		return true
	}""",
     """
	if v.employee {
		// کارمند (v2.40-PORTALMERGE): فقط تیکت‌های خودش؛ ساخت تیکت
		// تازه با requesterId خودش، ویرایش تیکت خودش، بدون حذف.
		if rec.Collection != "tickets" || rec.Deleted {
			return false
		}
		if len(rec.Data) > 0 {
			if r := recordRequesterID(rec.Data); r != "" && r != v.operatorID {
				return false
			}
		}
		if srv, _ := s.findRecordInState("tickets", rec.ID, idx); srv != nil {
			if recordRequesterID(srv) != v.operatorID {
				return false
			}
		}
		return true
	}""",
     '// کارمند (v2.40-PORTALMERGE): فقط تیکت‌های خودش؛ ساخت تیکت', 'after'),
    # ---- fix3: recordRequesterID helper (roles.go) ----
    (WORK / 'roles.go',
     """func recordAssigneeID(raw json.RawMessage) string {
	var m struct {
		AssigneeID string `json:"assigneeId"`
	}
	_ = json.Unmarshal(raw, &m)
	return m.AssigneeID
}""",
     """

// recordRequesterID reads a ticket record's requesterId ("" if absent).
// شناسه درخواست‌کننده تیکت را می‌خواند.
func recordRequesterID(raw json.RawMessage) string {
	var m struct {
		RequesterID string `json:"requesterId"`
	}
	_ = json.Unmarshal(raw, &m)
	return m.RequesterID
}""",
     'func recordRequesterID(', 'after'),
    # ---- fix3: filterTicketsRequester helper (roles.go) ----
    (WORK / 'roles.go',
     """func filterTicketsMine(rows []json.RawMessage, operatorID string) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(rows))
	for _, raw := range rows {
		if recordAssigneeID(raw) == operatorID {
			out = append(out, raw)
		}
	}
	return out
}""",
     """

// فقط تیکت‌هایی که درخواست‌کننده‌شان این کاربر است.
// Only the tickets requested by this user.
func filterTicketsRequester(rows []json.RawMessage, operatorID string) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(rows))
	for _, raw := range rows {
		if recordRequesterID(raw) == operatorID {
			out = append(out, raw)
		}
	}
	return out
}""",
     'func filterTicketsRequester(', 'after'),
    # ---- fix3: mizitoProjectHasOwnTask helper (roles.go) ----
    (WORK / 'roles.go',
     """// recordVisibleInView reports whether one live record of an allowed""",
     """// mizitoProjectHasOwnTask reports whether the project has a task assigned
// to the given user (the employee's project visibility rule, v2.40-PORTALMERGE).
func mizitoProjectHasOwnTask(p mizitoProject, tasks []json.RawMessage, userID string) bool {
	for _, raw := range tasks {
		t := parseMizitoTask(raw)
		if t.ProjectID == p.ID && t.AssigneeID == userID {
			return true
		}
	}
	return false
}

""",
     'func mizitoProjectHasOwnTask(', 'before'),
    # ---- fix3: employee cases in recordVisibleInView (roles.go) ----
    (WORK / 'roles.go',
     """		if v.ticketsMineOnly {
			return recordAssigneeID(raw) == v.operatorID
		}""",
     """		if v.ticketsRequesterOnly {
			return recordRequesterID(raw) == v.operatorID
		}
""",
     'if v.ticketsRequesterOnly {', 'before'),
    (WORK / 'roles.go',
     """		if v.serversScoped && len(v.serverScope) > 0 {
			return scopeContains(v.serverScope, recordIDOf(raw))
		}""",
     """		if v.employee {
			return false
		}
""",
     'if v.employee {\n\t\t\treturn false\n\t\t}', 'before'),
    (WORK / 'roles.go',
     """		if v.projectsScoped {
			return mizitoProjectVisible(parseMizitoProject(raw), mz.tasks, v, mz.userID)
		}""",
     """		if v.employee {
			return mizitoProjectHasOwnTask(parseMizitoProject(raw), mz.tasks, v.operatorID)
		}
""",
     'mizitoProjectHasOwnTask(parseMizitoProject(raw), mz.tasks, v.operatorID)', 'before'),
    (WORK / 'roles.go',
     """		if v.projectsScoped {
			return mizitoTaskVisible(parseMizitoTask(raw), mz.projects, mz.tasks, v, mz.userID)
		}""",
     """		if v.employee {
			return parseMizitoTask(raw).AssigneeID == v.operatorID
		}
""",
     'return parseMizitoTask(raw).AssigneeID == v.operatorID', 'before'),
    # ---- fix3: employee branch in filterStateForView (roles.go) ----
    (WORK / 'roles.go',
     """	if !v.nationalID {
		out.Users = stripNationalIDsList(st.Users)""",
     """	if v.employee { /*v2.40-PORTALMERGE: کارمند — فقط تیکت‌های خودش + وظیفه‌های خودش + پروژه‌های دارای وظیفه خودش + کاربران به شکل تقلیل‌یافته؛ بقیه خالی */
		out.Entries = []json.RawMessage{}
		out.Lessons = []json.RawMessage{}
		out.Servers = []json.RawMessage{}
		out.AccessTypes = []json.RawMessage{}
		out.UserStatuses = []json.RawMessage{}
		out.NetEqTypes = []json.RawMessage{}
		out.DeliveryGroups = []json.RawMessage{}
		out.AssetTags = []json.RawMessage{}
		out.CannedReplies = []json.RawMessage{}
		out.Tickets = filterTicketsRequester(st.Tickets, v.operatorID)
		keptT := make([]json.RawMessage, 0, len(st.Tasks))
		ownProjectIDs := map[string]bool{}
		for _, raw := range st.Tasks {
			if t := parseMizitoTask(raw); t.AssigneeID == v.operatorID {
				keptT = append(keptT, raw)
				ownProjectIDs[t.ProjectID] = true
			}
		}
		out.Tasks = keptT
		keptP := make([]json.RawMessage, 0, len(st.Projects))
		for _, raw := range st.Projects {
			if ownProjectIDs[recordIDOf(raw)] {
				keptP = append(keptP, raw)
			}
		}
		out.Projects = keptP
		out.Users = employeeUsersShape(st.Users)
	}
""",
     'filterTicketsRequester(st.Tickets, v.operatorID)', 'before'),
    # ---- fix3: employeeUsersShape helper (roles.go) ----
    (WORK / 'roles.go',
     """func stripNationalIDsList(in []json.RawMessage) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(in))
	for _, raw := range in {
		out = append(out, stripNationalIDs(raw))
	}
	return out
}""",
     """

// employeeUsersShape reduces user records to the fields an employee may
// see (no national ID, no phone, no status): id, name, office, org title
// and post — enough to render assignee/requester names in tickets/tasks.
// شکل تقلیل‌یافته کاربران برای کارمند (بدون کد ملی، تلفن و وضعیت).
func employeeUsersShape(in []json.RawMessage) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(in))
	for _, raw := range in {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		keep := map[string]any{}
		for _, k := range []string{"id", "firstName", "lastName", "office", "orgTitle", "post"} {
			if v, ok := m[k]; ok {
				keep[k] = v
			}
		}
		b, err := json.Marshal(keep)
		if err != nil {
			continue
		}
		out = append(out, json.RawMessage(b))
	}
	return out
}""",
     'func employeeUsersShape(', 'after'),
    # ---- fix3: whole-state POST is neutralized for employees (main.go) ----
    (WORK / 'main.go',
     """	if !view.full {
		if changed := referenceChangedByNonSup(&req, &s.state); changed != "" {""",
     """	if view.employee {
		// کارمند (v2.40-PORTALMERGE): whole-state POST هیچ‌چیز را عوض
		// نمی‌کند — تیکت‌های خودش فقط از راه /api/records می‌آیند.
		actor := "emp"
		if t, ok := s.adminTokenValid(req.Token, "session", s.clientIP(r)); ok && t.OperatorID != "" {
			actor = t.OperatorID
		}
		s.audit(actor, "state.emp-neutralized", "whole-state POST ignored for employee")
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version})
		return
	}
""",
     'state.emp-neutralized', 'before'),
    # ---- fix3: employee fallback in handleAdminVerifyAD (ops.go) ----
    (WORK / 'ops.go',
     """	// SEC-AUDIT-C4: SSO issues a token only for roster members. Any
	// other valid domain user is rejected with the generic code, so the
	// response does not reveal roster membership (cf. M2).
	if entryID == "" {""",
     """
		// v2.40-PORTALMERGE: کارمند — اگر کاربر در roster نبود، دنبال
		// رکورد کاربر با همین کد ملی بگرد (نام کاربری AD همان کد ملی است)؛
		// اگر پیدا شد، توکن کارمند (role-emp) صادر می‌شود.
		if user, userID := s.portalUserByNationalID(sam); user != nil && userID != "" {
			empName := ""
			if fn, _ := user["firstName"].(string); fn != "" {
				empName = fn
			}
			if ln, _ := user["lastName"].(string); ln != "" {
				empName = strings.TrimSpace(empName + " " + ln)
			}
			if empName == "" {
				empName = name
			}
			tok, err := newToken()
			if err != nil {
				s.mu.Unlock()
				writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
				return
			}
			s.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "op", IP: ip, RoleID: "role-emp", OperatorID: userID}
			s.mu.Unlock()
			s.adminFailReset(ip)
			s.audit("ad:"+sam, "auth.ad-ok", "ip="+ip+" role=role-emp entry="+userID)
			resp := map[string]any{"ok": true, "token": tok, "level": "op", "name": empName, "username": sam, "roleId": "role-emp", "accountId": userID, "employee": true, "fromAD": true}
			if !s.tlsEnabled {
				resp["insecureTransport"] = true
				log.Printf("WARNING: AD SSO login for %s over plain HTTP — enable TLS (-tls-cert/-tls-key) in production", sam)
			}
			writeJSON(w, http.StatusOK, resp)
			return
		}""",
     '"auth.ad-ok", "ip="+ip+" role=role-emp entry="+userID', 'after'),
    # ---- fix3: employee fallback in handleAdminVerifyNegotiateInner (kerberos.go) ----
    (WORK / 'kerberos.go',
     """	if entryID == "" {
		s.audit("system", "auth.kerberos-fail", "ip="+ip+" user="+sam+" reason=not-in-roster")""",
     """
		// v2.40-PORTALMERGE: کارمند — مثل verify-ad: اگر در roster نبود،
		// رکورد کاربر با همین کد ملی را بگیر و توکن کارمند صادر کن.
		if user, userID := s.portalUserByNationalID(sam); user != nil && userID != "" {
			empName := ""
			if fn, _ := user["firstName"].(string); fn != "" {
				empName = fn
			}
			if ln, _ := user["lastName"].(string); ln != "" {
				empName = strings.TrimSpace(empName + " " + ln)
			}
			if empName == "" {
				empName = sam
			}
			tok, err := newToken()
			if err != nil {
				s.mu.Unlock()
				writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
				return
			}
			s.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "op", IP: ip, RoleID: "role-emp", OperatorID: userID}
			s.mu.Unlock()
			s.adminFailReset(ip)
			s.audit("kerberos:"+sam, "auth.kerberos-ok", "ip="+ip+" role=role-emp entry="+userID)
			resp := map[string]any{"ok": true, "token": tok, "level": "op", "name": empName, "username": sam, "roleId": "role-emp", "accountId": userID, "employee": true, "fromAD": true, "via": "kerberos"}
			if !s.tlsEnabled {
				resp["insecureTransport"] = true
				log.Printf("WARNING: Kerberos SSO login for %s over plain HTTP — enable TLS (-tls-cert/-tls-key) in production", sam)
			}
			writeJSON(w, http.StatusOK, resp)
			return
		}""",
     '"auth.kerberos-ok", "ip="+ip+" role=role-emp entry="+userID', 'after'),
    # ---- fix4: role-emp in the role seed (roleById fallback) ----
    (TEMPLATE,
     """  { id: 'role-topic', name: 'مسئول موضوع', level: 'op', caps: ['tickets'] }, /*v2.33-ROUTE: مالک موضوع بیرون سازمان فناوری (امور اداری/آموزش) — فقط تیکت‌های خودش*/""",
     """
  { id: 'role-emp', name: 'کارمند', level: 'op', caps: ['tickets'] }, /*v2.40-PORTALMERGE: کارمند عادی — فقط تیکت‌های خودش*/""",
     "'role-emp', name: 'کارمند'", 'after'),
    # ---- fix4: employee lands on tickets ----
    (TEMPLATE,
     """  if (admin.roleId === 'role-guest') return 'mizito';""",
     """
  if (admin.roleId === 'role-emp') return 'tickets'; /*v2.40-PORTALMERGE: کارمند روی تیکت‌های خودش فرود می‌آید*/""",
     "role-emp') return 'tickets'", 'after'),
    # ---- fix4: myUserId returns the session accountId for the employee ----
    (TEMPLATE,
     """function myUserId() {""",
     """
  if (admin.roleId === 'role-emp') return admin.accountId || ''; /*v2.40-PORTALMERGE: شناسه کارمند از نشست می‌آید، نه از نام*/""",
     "role-emp') return admin.accountId", 'after'),
    # ---- fix4: inScopeTicket is requester-only for the employee ----
    (TEMPLATE,
     """function inScopeTicket(t) {""",
     """
  if (admin.roleId === 'role-emp') return t.requesterId === (admin.accountId || ''); /*v2.40-PORTALMERGE: کارمند فقط تیکت‌های خودش را می‌بیند*/""",
     "role-emp') return t.requesterId", 'after'),
    # ---- fix4: v2RecWritable — employee writes only tickets ----
    (TEMPLATE,
     """  if (admin.level === 'sup' || admin.roleId === 'role-admin' || admin.roleId === 'role-sup') return true;""",
     """
  if (admin.roleId === 'role-emp') return coll === 'tickets'; /*v2.40-PORTALMERGE: کارمند فقط تیکت می‌نویسد*/""",
     "role-emp') return coll === 'tickets'", 'after'),
    # ---- fix4: v2RecDiff employee flag ----
    (TEMPLATE,
     """  var snap = (snapOverride && snapOverride.snap) || store._recSnap || {}, items = [], needWhole = false, meta = v2MetaSnapshot(), oldMeta = (snapOverride && snapOverride.meta) || store._recMeta || {};""",
     """
  var empOnly = admin.roleId === 'role-emp'; /*v2.40-PORTALMERGE: دیف کارمند فقط تیکت است*/""",
     "var empOnly = admin.roleId", 'after'),
    # ---- fix4: v2RecDiff skips non-ticket collections for the employee ----
    (TEMPLATE,
     """  var snapSeen = (snapOverride && snapOverride.seen) || store._recSnapSeen || {};
  V2_REC_COLLS.forEach(function (coll) {
    v2CollArr(coll).forEach(function (o) {""",
     """
    if (empOnly && coll !== 'tickets') return; /*v2.40-PORTALMERGE: فقط تیکت*/""",
     "/*v2.40-PORTALMERGE: فقط تیکت — و فقط تیکت خودش (خط بعد)*/", 'after'),
    # ---- fix4: v2RecDiff never sends non-ticket deletions for the employee ----
    (TEMPLATE,
     """      var i = key.indexOf(':'), coll = key.slice(0, i), id = key.slice(i + 1);""",
     """
      if (empOnly && coll !== 'tickets') return; /*v2.40-PORTALMERGE: حذف فقط تیکت*/""",
     "/*v2.40-PORTALMERGE: حذف فقط تیکت*/", 'after'),
    # ---- fix4: ticket form requester is locked for the employee ----
    (TEMPLATE,
     """  bindUserSelectQuickAdd(document.getElementById('tRequester'), () => { suggestAssetForRequester(); });""",
     """
  /*v2.40-PORTALMERGE: درخواست‌کننده برای کارمند قفل است — فقط خودش؛ سرور هم جعل را رد می‌کند. */
  if (admin.roleId === 'role-emp') {
    var _tReq = document.getElementById('tRequester');
    var _me = users.find(function (u) { return u.id === (admin.accountId || ''); });
    if (_me && !_tReq.querySelector('option[value="' + _me.id + '"]')) _tReq.innerHTML += '<option value="' + esc(_me.id) + '">' + esc(userFullName(_me)) + '</option>';
    _tReq.value = admin.accountId || '';
    _tReq.disabled = true;
    var _tReqInp = _tReq.parentNode ? _tReq.parentNode.querySelector('.person-picker-input') : null;
    if (_tReqInp) { _tReqInp.value = _me ? userFullName(_me) : ''; _tReqInp.disabled = true; }
  }""",
     "v2.40-PORTALMERGE: درخواست‌کننده برای کارمند قفل است", 'after'),
    # ---- fix4: ticket-list requester filter is hidden for the employee ----
    (TEMPLATE,
     """function renderRequesterCombo() {
  const inp = document.getElementById('ticketRequesterInput'); if (!inp) return;""",
     """
  if (admin.roleId === 'role-emp') { const _rc = document.getElementById('ticketRequesterCombo'); if (_rc) _rc.style.display = 'none'; ticketRequesterFilter = ''; return; } /*v2.40-PORTALMERGE: فیلتر درخواست‌کننده برای کارمند پنهان است — فقط تیکت‌های خودش را می‌بیند*/
  const _rc0 = document.getElementById('ticketRequesterCombo'); if (_rc0) _rc0.style.display = '';""",
     "v2.40-PORTALMERGE: فیلتر درخواست‌کننده برای کارمند پنهان است", 'after'),
    # ---- fix6: run-v2.sh v240 block (fresh server, after v239) ----
    (U / 'run-v2.sh',
     """  TIMEOUT=1500 run_driver v239 check-v239.js "$DRIVER/profile-v239" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi""",
     """
if [ "$WHAT" = all ] || [ "$WHAT" = v240 ]; then
  # v2.40-RESTOREPTS/PORTALMERGE: fresh server — the v240 driver creates
  # restore points, changes retention and the schedule, and logs in AD
  # employees (the M6 lockout at the end locks the IP for 60s), so it must
  # NOT share v239's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v240 check-v240.js "$DRIVER/profile-v240" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi""",
     'run_driver v240 check-v240.js', 'after'),
    # ---- fix7: restoreCheckSup helper — 401 for invalid, 403 for valid non-sup (adCheckToken pattern) ----
    (WORK / 'restorepts.go',
     """// v2.40-RESTOREPTS: هندلر نقاط بازیابی (فقط سرپرست).""",
     """// بررسی توکن نشست برای نقاط بازیابی؛ توکن نامعتبر 401 و توکن معتبرِ غیرسرپرست 403 می‌گیرد (الگوی adCheckToken).
// Checks a session token for restore points; an invalid token gets 401 and a valid non-supervisor token gets 403 (adCheckToken pattern).
func restoreCheckSup(w http.ResponseWriter, s *server, tok, ip string) bool {
\tlvl, ok := s.tokenLevel(tok, ip)
\tif !ok {
\t\twriteAdminErr(w, http.StatusUnauthorized, "not authorized")
\t\treturn false
\t}
\tif lvl != "sup" {
\t\twriteAdminErr(w, http.StatusForbidden, "supervisor only")
\t\treturn false
\t}
\treturn true
}

""",
     'func restoreCheckSup', 'before'),
    # ---- fix7: Go test locks 403-for-op / 401-for-bad-token on restore points ----
    (WORK / 'restorepts_test.go',
     """\tsch, _ := out["schedule"].(map[string]any)
\tif sch["hour"] != float64(5) || sch["freq"] != "weekly" {
\t\tt.Fatalf("schedule get: %v", sch)
\t}
}""",
     """

// تست: توکن معتبرِ غیرسرپرست روی نقاط بازیابی 403 و توکن نامعتبر 401 می‌گیرد.
// Test: a valid non-supervisor token gets 403 on restore points, an invalid token gets 401.
func TestRestorePointsNonSupForbidden(t *testing.T) {
\ts := newStoreServer(t)
\ts.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op"}
\tcode, _ := rpCall(t, s, "GET", "/api/admin/restore-points?token=<redacted>", nil)
\tif code != 403 {
\t\tt.Fatalf("op list: code=%d (want 403)", code)
\t}
\tcode, _ = rpCall(t, s, "POST", "/api/admin/restore-points", map[string]any{"token": "test-op-token", "name": "x"})
\tif code != 403 {
\t\tt.Fatalf("op create: code=%d (want 403)", code)
\t}
\tcode, _ = rpCall(t, s, "GET", "/api/admin/restore-points?token=<redacted>", nil)
\tif code != 401 {
\t\tt.Fatalf("bad token: code=%d (want 401)", code)
\t}
}""",
     'TestRestorePointsNonSupForbidden', 'after'),
    # ---- fix8: HTML-comment build marker for the portal merge (JS /* */ comments
    # are stripped by the minifier, so the v2.40-PORTALMERGE string never reached
    # the built HTML and V240-0 failed; HTML comments survive — see v2.32-BRAND) ----
    (TEMPLATE,
     """<div id="loginView" aria-label="ورود به سامانه">""",
     """<!-- v2.40-PORTALMERGE: one login for everyone — the employee portal merged into this page (role-emp lands on tickets, no /portal route anymore). -->
""",
     'v2.40-PORTALMERGE: one login for everyone', 'before'),
]


def main():
    failed = 0
    applied = 0
    skipped = 0
    for path, old, new, count in REPS:
        text = pathlib.Path(path).read_text(encoding='utf-8')
        n_old = text.count(old)
        n_new = text.count(new)
        if n_old == 0 and n_new >= 1:
            print(f'SKIP (already applied): {path.name}: {old[:50]!r}')
            skipped += 1
            continue
        if n_old != count:
            print(f'FAIL: {path.name}: anchor count {n_old} != {count}: {old[:70]!r}')
            failed += 1
            continue
        if n_new:
            print(f'WARN: {path.name}: new string already present {n_new}x (old still present too): {new[:50]!r}')
        pathlib.Path(path).write_text(text.replace(old, new), encoding='utf-8')
        print(f'OK: {path.name}: {old[:50]!r} -> {new[:50]!r}')
        applied += 1
    for path, anchor, inserted, marker, where in INSERTS:
        text = pathlib.Path(path).read_text(encoding='utf-8')
        if marker in text:
            print(f'SKIP (already applied): {path.name}: marker {marker[:50]!r}')
            skipped += 1
            continue
        if anchor in inserted:
            print(f'FAIL: {path.name}: inserted text contains its own anchor (would duplicate on insert): {marker[:50]!r}')
            failed += 1
            continue
        n_anchor = text.count(anchor)
        if n_anchor != 1:
            print(f'FAIL: {path.name}: anchor count {n_anchor} != 1: {anchor[:70]!r}')
            failed += 1
            continue
        if where == 'before':
            text = text.replace(anchor, inserted + anchor, 1)
        else:
            text = text.replace(anchor, anchor + inserted, 1)
        pathlib.Path(path).write_text(text, encoding='utf-8')
        print(f'OK: {path.name}: inserted [{marker[:50]!r}] {where} anchor')
        applied += 1
    for path, start_marker in DELETES:
        text = pathlib.Path(path).read_text(encoding='utf-8')
        i = text.find(start_marker)
        if i < 0:
            print(f'SKIP (already applied): {path.name}: delete marker gone {start_marker[:50]!r}')
            skipped += 1
            continue
        pathlib.Path(path).write_text(text[:i].rstrip() + '\n', encoding='utf-8')
        print(f'OK: {path.name}: deleted from [{start_marker[:50]!r}] to EOF')
        applied += 1
    print(f'applied={applied} skipped={skipped} failed={failed}')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
