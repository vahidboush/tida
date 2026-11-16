#!/usr/bin/env python3
# Insert v2.28-ACTOR-IDENTITY driver checks (V228-113..115) into check-v228.js,
# after the V228-112b check, before the V228-55 console-errors check.
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
anchor = "  check('V228-55 zero console errors'"
assert t.count(anchor) == 1, 'anchor not unique'
block = '''  // v2.28-ACTOR-IDENTITY: the history actor comes from the logged-in session
  // («نام نام‌خانوادگی • کد ملی»), not the free-text «نام کاربر» field.
  // V228-113: log in as a راهبر (username = national ID) -> history shows
  // «بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱».
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '2442925281';
    document.getElementById('uFirstName').value = 'بهروز';
    document.getElementById('uLastName').value = 'کریمی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const aiPersonA = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '2442925281'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'personnel record for 2442925281');
  check('V228-113a personnel record for the راهبر exists before the login', aiPersonA === true);
  // The personnel save is async; a loginAs pull before the POST lands would
  // wipe the local record (then editUser(u.id) throws on undefined u).
  const aiSrvA = await waitFor(async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    return (st.users || []).some(u => (u.nationalId || '') === '2442925281');
  }, 20000, 'personnel 2442925281 on server');
  const aiIdA = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '2442925281'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
  const aiLoginA = await loginAs('2442925281', '1234', 'op');
  check('V228-113b login as راهبر 2442925281 works (record on server before login: ' + aiSrvA + ')', aiLoginA.ok === true && aiSrvA === true, JSON.stringify({ login: aiLoginA, srv: aiSrvA }));
  const aiBeforeA = await evj(`(function(){ return JSON.stringify({ n: changeLog.length }); })()`);
  const aiEditA = await evj(`(function(){ var u = users.find(function(x){ return x.id === '` + aiIdA.id + `'; }); if (!u) return JSON.stringify({ err: 'no-record-after-login', usersN: users.length, level: admin.level }); editUser(u.id); return JSON.stringify({ ok: true }); })()`); /* find by id: an op view strips nationalIds */
  await sleep(800);
  await ev(`(function(){ document.getElementById('uInternalPhone').value = '8888'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const aiActA = await evj(`(function(){ var added = changeLog.slice(0, changeLog.length - ` + aiBeforeA.n + `); return JSON.stringify({ n: added.length, actors: added.map(function(h){ return h.actor; }) }); })()`);
  /* Decisive diagnostic (before the sup login): did the راهبر save reach
     the server at all? Check BOTH the phone edit and the history entry on
     the server. If both are missing, the save never ran (chain backed up +
     lock interrupted it); if only history is missing, _postHistory is the
     gap. Wait for the save chain to drain first. */
  await waitFor(async () => {
    const p = await ev(`(function(){ return (store._savePending === false) ? 'drained' : 'pending'; })()`);
    return p === 'drained';
  }, 15000, 'save chain drained after راهبر edit');
  await sleep(1500);
  const aiSrvPre = await (async () => {
    const st = (await api('/api/state', supTok)).body || {};
    const u = (st.users || []).find(function(x){ return (x.nationalId || '') === '2442925281'; });
    const h = (st.history || []).filter(function(x){ return (x.actor || '') === 'بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱'; });
    return { phone: u ? (u.internalPhone || '') : null, histN: h.length, histTotal: (st.history || []).length };
  })();
  check('V228-113c the راهبر change is logged as «بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱»', aiEditA.ok === true && aiActA.actors.indexOf('بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱') >= 0, JSON.stringify({ edit: aiEditA, act: aiActA, srvPre: aiSrvPre }));
  await loginAs('supervisor', '1234', 'sup');
  /* The sup login pulls the server history; wait until the راهبر entry is
     back in the local changeLog (the pull can land before the راهبر save
     POST, and the next poll re-fetches it). Reset the history filters and
     the search box first so nothing hides the row. */
  const aiBackA = await waitFor(async () => {
    const n = await evj(`(function(){ return JSON.stringify({ n: changeLog.filter(function(h){ return h.actor === 'بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱'; }).length, total: changeLog.length }); })()`);
    return n.n >= 1;
  }, 20000, 'راهبر entry back in changeLog after sup login');
  /* Diagnostic: is the entry on the SERVER (did the راهبر save / _postHistory
     reach it), or only missing locally? */
  const aiSrvHist = await (async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    const h = (st.history || []).filter(function(x){ return (x.actor || '') === 'بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱'; });
    return { srvN: h.length, srvTotal: (st.history || []).length };
  })();
  const aiRowA = await evj(`(function(){
    var hq = document.getElementById('hq'); if (hq) hq.value = '';
    histAction = 'all'; histKind = 'all';
    showView('history'); renderHistory();
    var rows = document.querySelectorAll('#histList tbody tr');
    var cells = Array.from(document.querySelectorAll('#histList tbody tr td:nth-child(2)'));
    var sample = cells.slice(0, 3).map(function(td){ return td.textContent.trim(); });
    return JSON.stringify({ found: cells.some(function(td){ return td.textContent.trim().indexOf('بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱') === 0; }), rows: rows.length, total: changeLog.length, sample: sample });
  })()`); /* startsWith: the cell appends the role badge after the actor text */
  check('V228-113d the history row shows «بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱»', aiBackA === true && aiRowA.found === true, JSON.stringify({ row: aiRowA, srv: aiSrvHist, back: aiBackA }));
  // V228-114: log in as the roster admin account (sup level) with a linked
  // personnel record -> same «نام • کد ملی» format.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '8767928293';
    document.getElementById('uFirstName').value = 'علی';
    document.getElementById('uLastName').value = 'ملکی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const aiPersonB = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '8767928293'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'personnel record for 8767928293');
  check('V228-114a personnel record for the admin account exists before the login', aiPersonB === true);
  const aiSrvB = await waitFor(async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    return (st.users || []).some(u => (u.nationalId || '') === '8767928293');
  }, 20000, 'personnel 8767928293 on server');
  const aiLoginB = await loginAs('8767928293', '1234', 'sup');
  check('V228-114b login as roster admin 8767928293 works', aiLoginB.ok === true, JSON.stringify(aiLoginB));
  const aiBeforeB = await evj(`(function(){ return JSON.stringify({ n: changeLog.length }); })()`);
  await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '8767928293'; }); editUser(u.id); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('uInternalPhone').value = '7777'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const aiActB = await evj(`(function(){ var added = changeLog.slice(0, changeLog.length - ` + aiBeforeB.n + `); return JSON.stringify({ n: added.length, actors: added.map(function(h){ return h.actor; }) }); })()`);
  check('V228-114c the admin change is logged as «علی ملکی • ۸۷۶۷۹۲۸۲۹۳»', aiActB.actors.indexOf('علی ملکی • ۸۷۶۷۹۲۸۲۹۳') >= 0, JSON.stringify(aiActB));
  await loginAs('supervisor', '1234', 'sup');
  // V228-115: an entry made before this change keeps its stored text.
  const aiOld = await evj(`(function(){
    changeLog.unshift({ id: 'H-old-test', ts: new Date().toISOString(), actor: 'سرپرست قدیمی', role: 'sup', action: 'edit', kind: 'users', target: 'تست', summary: 'ورودی قدیمی', meta: null });
    showView('history'); renderHistory();
    var cell = document.querySelector('#histList tbody tr td:nth-child(2)');
    var out = cell ? cell.textContent.trim() : 'no-row';
    changeLog.shift();
    return JSON.stringify({ cell: out });
  })()`);
  check('V228-115 an old history entry still shows its stored text', aiOld.cell.indexOf('سرپرست قدیمی') === 0, JSON.stringify(aiOld)); /* startsWith: the cell appends the role badge after the actor text */

'''
t = t.replace(anchor, block + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-ACTOR-IDENTITY-TESTS OK (V228-113..115)')
