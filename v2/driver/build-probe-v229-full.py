#!/usr/bin/env python3
"""Build driver/probe-v229-full.js from driver/check-v229.js + network instrumentation.

Purpose: reproduce the v229 clean-session failures (64 AD drawer, 67b ablagh
sync, 70 op login) with a full __fetchLog + dialog-state diagnostics, so the
root cause (401? 429? timeout? request never sent?) is visible in the log.
The probe is a COPY — check-v229.js itself is never modified.
"""
import sys

SRC = 'driver/check-v229.js'
DST = 'driver/probe-v229-full.js'

s = open(SRC, encoding='utf-8').read()
orig_len = len(s)

def rep_once(old, new, what):
    global s
    n = s.count(old)
    if n != 1:
        print(f'FATAL: anchor {what}: found {n} occurrences (want 1)')
        sys.exit(1)
    s = s.replace(old, new)

# 1. Distinct identity (profile / console log / partition / result prefix).
rep_once("const PROFILE = OUT + '/profile-v229';",
         "const PROFILE = process.env.PROFILE || OUT + '/profile-probe-v229full';", 'profile')
rep_once("const LOG = OUT + '/v229-console.log';",
         "const LOG = OUT + '/v229full-console.log';", 'console log')
rep_once("partition: 'persist:v229'", "partition: 'persist:probe229full'", 'partition')
rep_once("log('RESULT v229 passes='", "log('PROBE229FULL RESULT passes='", 'result prefix')

# 2. installFetchLog helper, right before `async function shot(name) {`.
helper = """// PROBE-ONLY: wrap store._fetch + window.fetch to log every network call
// (url, ms, status / error) into window.__fetchLog for the DIAG dumps below.
async function installFetchLog() {
  await ev(`(function(){
    window.__fetchLog = [];
    var _sf = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeoutMs){ var t0 = Date.now(); try { var r = await _sf(url, opts, timeoutMs); window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; } catch(e){ window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; } };
    var _wf = window.fetch.bind(window);
    window.fetch = function(url, opts){ var t0 = Date.now(); return _wf(url, opts).then(function(r){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; }, function(e){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; }); };
    return 'ok';
  })()`);
}
async function shot(name) {"""
rep_once("async function shot(name) {", helper, 'installFetchLog helper')

# 3. Install the wrappers after the last early reload (V229-9b re-login).
rep_once("""  check('V229-9b supervisor re-login after the session tests', sup2.ok === true && sup2.level === 'sup', JSON.stringify(sup2));""",
"""  check('V229-9b supervisor re-login after the session tests', sup2.ok === true && sup2.level === 'sup', JSON.stringify(sup2));
  await installFetchLog(); /* PROBE-ONLY: log network from here (checks 10..146) */""",
          'install call after 9b')

# 4. loginAs DIAG: on a failed attempt, dump dialog state + token + net tail.
anchor_login = """    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);"""
diag_login = anchor_login + """
    if (!ok) {
      const diag = await evj(`(function(){
        var dlg = document.getElementById('adminDlg');
        var err = document.getElementById('adminErr');
        var okBtn = document.getElementById('adminOk');
        var fl = (window.__fetchLog || []).filter(function(e){ return (e.url||'').indexOf('verify') >= 0 || (e.url||'').indexOf('/api/ad/') >= 0 || (e.url||'').indexOf('/api/records') >= 0 || (e.url||'').indexOf('/api/ablagh') >= 0; }).slice(-12);
        return JSON.stringify({ dlgOpen: dlg ? !!dlg.open : null, err: err ? err.textContent : null, okDisabled: okBtn ? !!okBtn.disabled : null, level: admin.level, online: store.online, tok8: (admin.token||'').slice(0,8), fetchTail: fl });
      })()`);
      log('DIAG loginAs ' + user + ' attempt ' + attempt + ' :: ' + JSON.stringify(diag));
    }"""
rep_once(anchor_login, diag_login, 'loginAs diag')

# 5. Drawer DIAG: if the AD drawer never opened, dump the AD fetch tail + toast.
anchor_drawer = """  if (drawerOpen.open) await ev(`(function(){
    document.getElementById('adUpdOffice').value = 'منطقه ۱';"""
diag_drawer = """  if (!drawerOpen.open) {
    const ddiag = await evj(`(function(){
      var fl = (window.__fetchLog || []).filter(function(e){ return (e.url||'').indexOf('/api/ad/') >= 0; }).slice(-8);
      return JSON.stringify({ online: store.online, tok8: (admin.token||'').slice(0,8), toast: (document.getElementById('toast')||{textContent:''}).textContent, adFetch: fl });
    })()`);
    log('DIAG drawer-64 :: ' + JSON.stringify(ddiag));
  }
""" + anchor_drawer
rep_once(anchor_drawer, diag_drawer, 'drawer diag')

# 6. End-of-run fetch summary, right before the RESULT line.
anchor_result = "  log('PROBE229FULL RESULT passes=' + passes"
summary = """  const fsum = await evj(`(function(){
    var fl = window.__fetchLog || [];
    var byStatus = {};
    fl.forEach(function(e){ var k = (e.status !== undefined ? String(e.status) : ('ERR:' + (e.err||'').slice(0,40))); byStatus[k] = (byStatus[k]||0) + 1; });
    var bad = fl.filter(function(e){ return !e.ok || e.err; }).slice(-20);
    return JSON.stringify({ total: fl.length, byStatus: byStatus, badTail: bad });
  })()`);
  log('DIAG fetch-summary :: ' + JSON.stringify(fsum));
""" + anchor_result
rep_once(anchor_result, summary, 'fetch summary')

open(DST, 'w', encoding='utf-8').write(s)
print(f'OK: {DST} written ({orig_len} -> {len(s)} chars, 6 insertions)')
