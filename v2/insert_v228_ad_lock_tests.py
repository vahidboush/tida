# insert_v228_ad_lock_tests.py — V228-116..120 (AD safety lock) into check-v228.js
# Anchor: the V228-55 console check at the end of run(). Idempotent.
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
ANCHOR = "  check('V228-55 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);"
assert t.count(ANCHOR) == 1, f'anchor count {t.count(ANCHOR)}'
assert 'V228-116' not in t, 'already inserted'
BLOCK = r'''
  // ---- v2.28-AD-SAFETY-LOCK: V228-116..120 ----
  const supLock = await loginAs('supervisor', '1234', 'sup');
  const tokLock = supLock.token || '';
  const lockStatus = async () => (await api('/api/ad/status', tokLock)).body || {};
  const adUser228 = await evj(`(function(){ const u = users.find(x => x.nationalId === '0099887721'); return JSON.stringify(u || null); })()`); /* evj already parses — no JSON.parse wrapper */
  // V228-116: re-lock via API -> status locked; write buttons disabled; direct API write 403.
  let rLock = await api('/api/ad/safety-lock', tokLock, { token: tokLock, locked: true }); /* AD endpoints read the token from the body */
  let st116 = await lockStatus();
  await openSettings('ad');
  await sleep(800);
  const lockUi116 = await evj(`(function(){
    const hb = document.getElementById('adLockHeadBtn');
    const lb = document.getElementById('adLockBtn');
    const bc = document.getElementById('v2AdCreate');
    return JSON.stringify({ hb: hb ? hb.textContent.trim() : null, lb: lb ? lb.textContent.trim() : null, bcDis: bc ? bc.disabled : null });
  })()`);
  const lu116 = lockUi116; /* evj already parsed */
  // user-detail AD card buttons while locked
  const u116 = adUser228;
  await ev(`(function(){ currentUserId = ${JSON.stringify(u116 ? u116.id : null)}; userDetailList = [${JSON.stringify(u116 ? u116.id : null)}]; renderUserDetail(); })()`);
  await sleep(600);
  const det116 = await evj(`(function(){ const a = document.getElementById('adUpdateBtn'); const b = document.getElementById('adResetBtn'); return JSON.stringify({ updDis: a ? a.disabled : null, rstDis: b ? b.disabled : null }); })()`);
  const d116 = det116; /* evj already parsed */
  // new-user form: the "create in AD" wrap is hidden while locked
  await ev(`document.getElementById('userAddBtn') && document.getElementById('userAddBtn').click()`);
  await sleep(600);
  const wrap116 = await evj(`(function(){ const w = document.getElementById('uAdCreateWrap'); return w ? (w.style.display || '(visible)') : 'missing'; })()`);
  await ev(`closeDrawers()`);
  // direct API write while locked
  const wr116 = await api('/api/ad/user/create', tokLock, { token: tokLock, cn: 'تست قفل', givenName: 'تست', sn: 'قفل', samAccountName: '0099887700', ou: 'OU=People,DC=shahrdari,DC=local', office: 'منطقه ۱', mail: '', ablaghRef: '228-LOCK-1' });
  check('V228-116 re-lock: status locked, header + settings buttons show the lock, AD card + create buttons disabled, create-in-AD wrap hidden, direct API write 403',
    rLock.status === 200 && st116.safetyLock === true && lu116.hb === 'AD: قفل' && lu116.lb === 'بازکردن قفل ایمنی AD' && lu116.bcDis === true && d116.updDis === true && d116.rstDis === true && wrap116 === 'none' && wr116.status === 403 && wr116.body && wr116.body.error === 'AD در حالت فقط‌خواندنی است',
    JSON.stringify({ rLock: rLock.status, st116, lu116, d116, wrap116, wr116: wr116.status + ' ' + JSON.stringify(wr116.body) }));
  // V228-117: the AD-update drawer save button is disabled while locked.
  const u117 = adUser228;
  await ev(`(function(){ const u = ${JSON.stringify(u117)}; if (u) openAdUpdate(u); })()`);
  await sleep(600);
  const save117 = await evj(`(function(){ const b = document.getElementById('adUpdSaveBtn'); return b ? b.disabled : null; })()`);
  await ev(`closeDrawers()`);
  check('V228-117 AD-update drawer save button disabled while locked', save117 === true, 'saveBtn.disabled=' + save117);
  // V228-118: supervisor unlock (confirm) -> writes work again (API create + AD lookup).
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`); /* bare assignment returns the fn — Electron cannot clone it */
  await openSettings('ad');
  await sleep(600);
  await ev(`document.getElementById('adLockBtn') && document.getElementById('adLockBtn').click()`);
  let st118 = null;
  for (let i = 0; i < 30; i++) { await sleep(1000); st118 = await lockStatus(); if (st118.safetyLock === false) break; }
  await ev(`window.confirm = null`);
  const sam118 = '0099887' + String(Date.now() % 1000).padStart(3, '0');
  const wr118 = await api('/api/ad/user/create', tokLock, { token: tokLock, cn: 'تست آنلاک ' + sam118, givenName: 'تست', sn: 'آنلاک', samAccountName: sam118, ou: 'OU=People,DC=shahrdari,DC=local', office: 'منطقه ۱', mail: '', ablaghRef: '228-LOCK-2' });
  const lk118 = await api('/api/ad/user/lookup', tokLock, { token: tokLock, nationalId: sam118 });
  const u118 = adUser228;
  await ev(`(function(){ currentUserId = ${JSON.stringify(u118 ? u118.id : null)}; userDetailList = [${JSON.stringify(u118 ? u118.id : null)}]; renderUserDetail(); })()`);
  await sleep(600);
  const det118 = await evj(`(function(){ const a = document.getElementById('adUpdateBtn'); return a ? a.disabled : null; })()`);
  check('V228-118 unlock after confirm: status unlocked, AD create works and the user is in AD, AD card button enabled again',
    st118 && st118.safetyLock === false && wr118.status === 200 && lk118.body && lk118.body.found === true && det118 === false,
    JSON.stringify({ st118, wr118: wr118.status + ' ' + JSON.stringify(wr118.body), lk118: JSON.stringify(lk118.body), det118 }));
  // V228-119: changing a connection setting re-locks; unlock again leaves the env usable.
  await openSettings('ad');
  await sleep(600);
  await ev(`(function(){ const inp = document.querySelector('.adOuMap[data-unit="منطقه ۱"]'); if (inp) { inp.value = 'OU=Region2,DC=shahrdari,DC=local'; inp.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
  await ev(`document.getElementById('adSaveBtn') && document.getElementById('adSaveBtn').click()`);
  let st119 = null;
  for (let i = 0; i < 15; i++) { await sleep(1000); st119 = await lockStatus(); if (st119.safetyLock === true) break; }
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`); /* bare assignment returns the fn — Electron cannot clone it */
  await openSettings('ad');
  await sleep(600);
  await ev(`document.getElementById('adLockBtn') && document.getElementById('adLockBtn').click()`);
  let st119b = null;
  for (let i = 0; i < 30; i++) { await sleep(1000); st119b = await lockStatus(); if (st119b.safetyLock === false) break; }
  await ev(`window.confirm = null`);
  check('V228-119 changing a connection setting re-locks, and the supervisor can unlock again',
    st119 && st119.safetyLock === true && st119b && st119b.safetyLock === false,
    JSON.stringify({ st119, st119b }));
  // V228-120: the audit log records lock and unlock.
  const au120 = await api('/api/admin/audit', tokLock);
  const rows120 = (au120.body && au120.body.rows) || [];
  const acts120 = rows120.filter(r => r.action === 'ad-safety-lock').map(r => r.detail);
  check('V228-120 audit log contains ad-safety-lock lock and unlock entries',
    acts120.indexOf('locked') >= 0 && acts120.indexOf('unlocked') >= 0,
    'lockEntries=' + JSON.stringify(acts120.slice(0, 6)) + ' totalRows=' + rows120.length);
'''
t = t.replace(ANCHOR, BLOCK + '\n' + ANCHOR)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-AD-LOCK-TESTS OK')
