#!/usr/bin/env python3
# Insert v2.28-ACTOR-USER-LABEL driver checks (V228-90..95) into check-v228.js,
# before the V228-55 console-errors check at the end of run().
import sys
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
anchor = "  check('V228-55 zero console errors'"
assert t.count(anchor) == 1, 'anchor not unique'
block = '''  // v2.28-ACTOR-USER-LABEL: history actor column header «راهبر» -> «کاربر».
  const histH = await evj(`(function(){
    showView('history'); renderHistory();
    const th = document.querySelector('#histList thead th:nth-child(2)');
    return th ? th.textContent.trim() : null;
  })()`);
  check('V228-90 history view actor header reads «کاربر»', histH === 'کاربر', 'th=' + histH);
  const udH = await evj(`(function(){
    const u = users.find(x => x.nationalId === '0099887704');
    if (!u) return 'no-user';
    currentUserId = u.id; userDetailList = [u.id]; renderUserDetail();
    const th = document.querySelector('#udPane-history thead th:nth-child(2)');
    return th ? th.textContent.trim() : 'no-table';
  })()`);
  check('V228-91 user-details history actor header reads «کاربر»', udH === 'کاربر', 'th=' + udH);
  const repH = await evj(`(function(){
    openUnifiedReport();
    const h4 = [...document.querySelectorAll('#reportBody h4')].find(h => h.textContent.indexOf('تغییرهای اخیر') >= 0);
    if (!h4) return 'no-h4';
    const tbl = h4.nextElementSibling;
    if (!tbl || tbl.tagName !== 'TABLE') return 'no-table';
    const th = tbl.querySelector('thead th:nth-child(2)');
    return th ? th.textContent.trim() : 'no-th';
  })()`);
  check('V228-92 unified report «تغییرهای اخیر» actor header reads «کاربر»', repH === 'کاربر', 'th=' + repH);
  const expH = await evj(`(function(){
    const sel = window.__reportSel || reportLoadSel();
    const sheets = unifiedXlsxSheets(sel);
    const sh = sheets.find(s => s.name === 'تغییرات');
    if (!sh) return 'no-sheet:' + sheets.map(s => s.name).join(',');
    return (sh.rows && sh.rows[0]) ? sh.rows[0][1] : 'no-rows';
  })()`);
  check('V228-93 report export «تغییرات» sheet header reads «کاربر»', expH === 'کاربر', 'cell=' + expH);
  const lbl = await evj(`(function(){
    const hq = document.getElementById('hq');
    const slq = document.getElementById('slq');
    const card = document.querySelector('[data-setsec="server"] .set-d');
    const lab = [...document.querySelectorAll('label')].find(l => l.textContent.indexOf('فقط وقتی وارد نشده‌اید') >= 0); /* label text changed by the actor-identity patch */
    return { hq: hq ? hq.placeholder : null, slq: slq ? slq.placeholder : null,
      card: card ? card.textContent.trim() : null, lab: lab ? lab.textContent.trim() : null };
  })()`);
  check('V228-94 history/log search placeholders + server name label read «نام کاربر»',
    lbl && lbl.hq && lbl.hq.indexOf('نام کاربر') >= 0 && lbl.slq && lbl.slq.indexOf('نام کاربر') >= 0 &&
    lbl.card && lbl.card.indexOf('نام کاربر') >= 0 && lbl.lab && lbl.lab.indexOf('نام کاربر') >= 0,
    JSON.stringify(lbl));
  /* The label lives in the first-login intro dialog, not in settings. */
  await ev(`(function(){ openAdminRosterIntro(function(){}); return 'ok'; })()`);
  await sleep(700);
  const role = await evj(`(function(){
    const r = (typeof roles !== 'undefined' ? roles : []).find(x => x.id === 'role-op');
    const addLab = [...document.querySelectorAll('label')].find(l => l.textContent.trim() === 'نام راهبر تازه');
    return { op: r ? r.name : null, addLab: !!addLab };
  })()`);
  check('V228-95 role-op is still named «راهبر» and the add-operator label is untouched',
    role && role.op === 'راهبر' && role.addLab, JSON.stringify(role));

'''
t = t.replace(anchor, block + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-ACTOR-LABEL-TESTS OK (V228-90..95)')
