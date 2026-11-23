#!/usr/bin/env python3
"""v2.4.3b — driver fixes for check-v243.js / visual-v243.js.

  D1. loginAs waited for the LEVEL only. The level flips at unlock(), but
      the submit (unlockCache + init + runPending) still runs after it, so
      the state read right after login was transient (ran:false, seed
      collections) -> V243-6/22/23/24. Now it waits for the pending action
      (__loginRan) as well.
  D2. idbAudit called v2IdbReadAll(), which is scoped to the app IIFE and
      not a global (V243-13 ReferenceError). Read IndexedDB directly
      (db 'kb-v2', store 'kv', keys 'coll:<name>').
  D3. The bulk re-encryption now runs in the background after login
      (unlockCache defers it), so the Phase-2 audit polls for the steady
      state (admin envelope + zero plaintext leaks + no pilot name; IDB
      7/7 envelopes) instead of asserting immediately.
  D4. Marker creation flushes the IDB immediately (no 800ms debounce wait).
"""
import sys

def patch(fname, old, new):
    with open(fname, encoding='utf-8') as f:
        src = f.read()
    n = src.count(old)
    if n != 1:
        print(f'FAIL {fname}: anchor {n}x: {old[:70]!r}')
        return False
    with open(fname, 'w', encoding='utf-8') as f:
        f.write(src.replace(old, new))
    print(f'OK: {fname}: {old[:60]!r} (1x)')
    return True

ok = True

# ---- check-v243.js: waitForVal helper ----
ok &= patch('check-v243.js',
"""  note('waitFor timed out: ' + label);
  return false;
}""",
"""  note('waitFor timed out: ' + label);
  return false;
}

// v2.4.3b: poll until fn() returns a truthy VALUE (or timeout -> null).
async function waitForVal(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    await sleep(400);
  }
  note('waitForVal timed out: ' + label);
  return null;
}""")

# ---- check-v243.js: loginAs waits for the pending action ----
ok &= patch('check-v243.js',
"""  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
    return st.level === (level || 'op') || (level === 'sup' && st.level === 'sup');
  }, 20000, 'loginAs ' + user);""",
"""  // v2.4.3b: wait for the PENDING ACTION too, not just the level — the
  // level flips at unlock(), but the submit (unlockCache + init) still runs
  // after it; reading state before runPending gives stale/transient data.
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);""")

# ---- check-v243.js: idbAudit reads IndexedDB directly ----
ok &= patch('check-v243.js',
"""async function idbAudit() {
  return await evj(`(async function(){
    try {
      var d = await v2IdbReadAll();
      var out = {};
      Object.keys(d).forEach(function(k){ out[k] = (d[k] || '').slice(0, 10); });
      return JSON.stringify(out);
    } catch (e) { return JSON.stringify({ error: String(e) }); }
  })()`);
}""",
"""// v2.4.3b: v2IdbReadAll is scoped to the app IIFE, not a global — read the
// IndexedDB store directly (db 'kb-v2', store 'kv', keys 'coll:<name>').
async function idbAudit() {
  return await evj(`(async function(){
    try {
      var db = await new Promise(function(res, rej){ var rq = indexedDB.open('kb-v2', 1); rq.onsuccess = function(){ res(rq.result); }; rq.onerror = function(){ rej(rq.error); }; });
      var out = {};
      var tx = db.transaction('kv', 'readonly');
      var st = tx.objectStore('kv');
      var keys = ['entries','lessons','deliveries','users','tickets','servers','netEquip'];
      for (var i = 0; i < keys.length; i++) {
        var v = await new Promise(function(res){ var r = st.get('coll:' + keys[i]); r.onsuccess = function(){ res(r.result || ''); }; r.onerror = function(){ res(''); }; });
        out[keys[i]] = (v || '').slice(0, 10);
      }
      db.close();
      return JSON.stringify(out);
    } catch (e) { return JSON.stringify({ error: String(e) }); }
  })()`);
}""")

# ---- check-v243.js: Phase-2 audit polls for the steady state ----
ok &= patch('check-v243.js',
"""  // ================= 2. L4: cache is ciphertext after login =================
  const a1 = await lsAudit();
  check('V243-10 after login: admin blob is an encrypted envelope', a1.adminIsEnv === true, a1.adminStart);
  check('V243-11 after login: no plaintext data value in localStorage', a1.plainLeaks.length === 0, 'leaks=' + JSON.stringify(a1.plainLeaks) + ' env=' + a1.envCount + '/' + a1.total);
  check('V243-12 after login: no pilot name in raw localStorage dump', a1.hasPilotName === false, 'dump hasPilotName=' + a1.hasPilotName);
  const idb1 = await idbAudit();
  const idbEnvs = Object.keys(idb1).filter(k => (idb1[k] || '').indexOf('{"v":1') === 0);
  check('V243-13 after login: IndexedDB big collections are envelopes', Object.keys(idb1).length > 0 && idbEnvs.length === Object.keys(idb1).length, JSON.stringify(idb1));""",
"""  // ================= 2. L4: cache is ciphertext after login =================
  // v2.4.3b: the bulk re-encryption runs in the background after login
  // (unlockCache defers it so the login stays fast) — poll for the steady
  // state instead of asserting immediately.
  const a1 = await waitForVal(async () => { const a = await lsAudit(); return (a.adminIsEnv && a.plainLeaks.length === 0 && !a.hasPilotName) ? a : null; }, 12000, 'LS fully encrypted after login');
  check('V243-10 after login: admin blob is an encrypted envelope', a1 && a1.adminIsEnv === true, a1 ? a1.adminStart : 'timeout waiting for LS envelopes');
  check('V243-11 after login: no plaintext data value in localStorage', a1 && a1.plainLeaks.length === 0, a1 ? 'leaks=' + JSON.stringify(a1.plainLeaks) + ' env=' + a1.envCount + '/' + a1.total : 'timeout waiting for LS envelopes');
  check('V243-12 after login: no pilot name in raw localStorage dump', a1 && a1.hasPilotName === false, a1 ? 'dump hasPilotName=' + a1.hasPilotName : 'timeout waiting for LS envelopes');
  const idb1 = await waitForVal(async () => { const d = await idbAudit(); const ks = Object.keys(d); const envs = ks.filter(k => (d[k] || '').indexOf('{"v":1') === 0); return (ks.length === 7 && envs.length === 7) ? d : null; }, 12000, 'IDB envelopes after login');
  check('V243-13 after login: IndexedDB big collections are envelopes', !!idb1, JSON.stringify(idb1 || {}));""")

# ---- check-v243.js: marker creation flushes IDB immediately ----
ok &= patch('check-v243.js',
"""    tickets.push(t);
    store._persistLocal();
    await store.save();""",
"""    tickets.push(t);
    store._persistLocal();
    await store.save();
    try { await v2IdbFlush(); } catch (e) {}""")

# ---- visual-v243.js: loginAs waits for the pending action ----
ok &= patch('visual-v243.js',
"""  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
    return st.level === (level || 'sup');
  }, 20000, 'loginAs ' + user);""",
"""  // v2.4.3b: wait for the pending action too (see check-v243 loginAs).
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'sup') && st.ran === true;
  }, 20000, 'loginAs ' + user);""")

if not ok:
    print('patch_driver_v243b.py: FAILED')
    sys.exit(1)
print('patch_driver_v243b.py: all replacements applied.')
