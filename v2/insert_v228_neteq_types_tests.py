#!/usr/bin/env python3
# Insert v2.28-NETEQ-TYPES-MGR driver checks (V228-99..102) into check-v228.js,
# after the V228-97 appearance check, before the V228-55 console-errors check.
import sys
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
anchor = "  check('V228-55 zero console errors'"
assert t.count(anchor) == 1, 'anchor not unique'
block = '''  // v2.28-NETEQ-TYPES-MGR: supervisor-editable network-equipment type list.
  await openSettings('neteq');
  await sleep(500);
  const clearToast = async () => await ev(`(function(){ var t=document.getElementById('toast'); if(t) t.textContent=''; return 'ok'; })()`);
  const mgrTypes = async () => await evj(`(function(){ return JSON.stringify(Array.from(document.querySelectorAll('#netEqTypesMgr [data-ntedit]')).map(b => b.dataset.ntedit)); })()`);
  await clearToast();
  await ev(`(function(){ document.getElementById('netEqTypeAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('ntName').value='تست نوع تازه'; document.getElementById('ntSave').click(); return 'ok'; })()`);
  await sleep(900);
  const typesAfterAdd = await mgrTypes();
  const inFilter = await evj(`(function(){ showView('netequip'); renderNetEquip(); var s=document.getElementById('netEqTypeSel'); return JSON.stringify(s ? Array.from(s.options).map(o => o.value) : []); })()`);
  const inForm = await evj(`(function(){ openNetEqForm(); var s=document.getElementById('neType'); var v=s ? Array.from(s.options).map(o => o.value) : []; closeDrawers(); return JSON.stringify(v); })()`);
  check('V228-99 new type appears in the manager, the filter and the form dropdown', typesAfterAdd.indexOf('تست نوع تازه') >= 0 && inFilter.indexOf('تست نوع تازه') >= 0 && inForm.indexOf('تست نوع تازه') >= 0, JSON.stringify({ mgr: typesAfterAdd, filter: inFilter, form: inForm }));
  await ev(`(function(){ netEquip.push({ id: 'NE228T1', name: 'تجهیز تست نوع', type: 'تست نوع تازه', status: 'active', unit: '' }); store.save(); renderNetEquip(); return 'ok'; })()`);
  await sleep(900);
  const card = await evj(`(function(){ var c=document.querySelector('#netEqTypeCards [data-ntype="تست نوع تازه"]'); return JSON.stringify(c ? c.textContent.trim() : null); })()`);
  check('V228-99b new type with equipment gets a type card', card !== null && card !== 'null', 'card=' + card);
  await openSettings('neteq');
  await sleep(400);
  await ev(`(function(){ document.querySelector('[data-ntedit="تست نوع تازه"]').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('ntName').value='تست نوع بازنام'; document.getElementById('ntSave').click(); return 'ok'; })()`);
  await sleep(900);
  const renamed = await evj(`(function(){ var e=netEquip.find(x => x.id==='NE228T1'); return JSON.stringify({ type: e ? e.type : null, inList: NETEQ_TYPES.indexOf('تست نوع بازنام') >= 0, oldGone: NETEQ_TYPES.indexOf('تست نوع تازه') < 0 }); })()`);
  check('V228-100 rename follows existing equipment records', renamed.type === 'تست نوع بازنام' && renamed.inList && renamed.oldGone, JSON.stringify(renamed));
  await clearToast();
  await ev(`(function(){ document.querySelector('[data-ntdel="تست نوع بازنام"]').click(); return 'ok'; })()`);
  await sleep(600);
  const delRefused = await evj(`(function(){ var t=document.getElementById('toast'); return JSON.stringify({ toast: t ? t.textContent : '', stillThere: NETEQ_TYPES.indexOf('تست نوع بازنام') >= 0 }); })()`);
  check('V228-101 delete of an in-use type is rejected', delRefused.stillThere && delRefused.toast.indexOf('نمی‌شود حذف کرد') >= 0, JSON.stringify(delRefused));
  await ev(`(function(){ document.getElementById('netEqTypeAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('ntName').value='نوع بی‌استفاده'; document.getElementById('ntSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ if (window.confirm) { var _c = window.confirm; window.confirm = function(){ return true; }; document.querySelector('[data-ntdel="نوع بی‌استفاده"]').click(); window.confirm = _c; } return 'ok'; })()`);
  await sleep(900);
  const delOk = await evj(`(function(){ showView('netequip'); renderNetEquip(); var s=document.getElementById('netEqTypeSel'); return JSON.stringify({ inList: NETEQ_TYPES.indexOf('نوع بی‌استفاده') < 0, inFilter: s ? Array.from(s.options).map(o => o.value).indexOf('نوع بی‌استفاده') < 0 : false }); })()`);
  check('V228-102 delete of an unused type removes it everywhere', delOk.inList && delOk.inFilter, JSON.stringify(delOk));
  await closeSettings();

'''
t = t.replace(anchor, block + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-NETEQ-TYPES-TESTS OK (V228-99..102)')
