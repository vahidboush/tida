#!/usr/bin/env python3
# Insert v2.28-DELIVERY-ITEMS-MGR driver checks (V228-103..106) into check-v228.js,
# after the V228-102 check, before the V228-55 console-errors check.
import sys
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
anchor = "  check('V228-55 zero console errors'"
assert t.count(anchor) == 1, 'anchor not unique'
block = '''  // v2.28-DELIVERY-ITEMS-MGR: supervisor-editable delivery item/group list.
  await openSettings('delivery');
  await sleep(900);
  await ev(`(function(){ document.getElementById('delivGroupAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('dgName').value='گروه تست تازه'; document.getElementById('dgSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('delivItemAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('diName').value='دستگاه تست تازه'; var s=document.getElementById('diGroup'); s.value='گروه تست تازه'; document.getElementById('diSave').click(); return 'ok'; })()`);
  await sleep(900);
  const dgAfterAdd = await evj(`(function(){ var g=DELIVERY_GROUPS.find(x => x.group==='گروه تست تازه'); return JSON.stringify({ group: !!g, item: g ? g.items.indexOf('دستگاه تست تازه') >= 0 : false, inFlat: DELIVERY_ITEMS.indexOf('دستگاه تست تازه') >= 0 }); })()`);
  const dgCard = await evj(`(function(){ showView('delivery'); renderDelivGroupCards(); buildDelivTypeSelect(); var c=document.querySelector('#delivGroupCards [data-kpi="dgroup:گروه تست تازه"]'); var s=document.getElementById('delivTypeSel'); var og=s ? Array.from(s.querySelectorAll('optgroup')).find(o => o.label==='گروه تست تازه') : null; return JSON.stringify({ card: !!c, optgroup: !!og && Array.from(og.querySelectorAll('option')).some(o => o.value==='دستگاه تست تازه') }); })()`);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const dgForm = await evj(`(function(){ var rows=Array.from(document.querySelectorAll('#delivItems .drow-dyn')); var row=rows.find(r => { var i=r.querySelector('.ditem'); return i && i.value==='دستگاه تست تازه'; }); return JSON.stringify({ row: !!row }); })()`);
  check('V228-103 brand-new device item appears in the manager, group card, filter and form', dgAfterAdd.group && dgAfterAdd.item && dgAfterAdd.inFlat && dgCard.card && dgCard.optgroup && dgForm.row, JSON.stringify({ mgr: dgAfterAdd, page: dgCard, form: dgForm }));
  const dgSaved = await evj(`(function(){
    var u=users.find(x => x.nationalId==='0099887701');
    if (!u) return JSON.stringify({ err: 'no-user' });
    var cs=document.getElementById('dCustodian'); cs.value=u.id; onDelivCustodianChange();
    var rows=Array.from(document.querySelectorAll('#delivItems .drow-dyn'));
    var row=rows.find(r => { var i=r.querySelector('.ditem'); return i && i.value==='دستگاه تست تازه'; });
    if (!row) return JSON.stringify({ err: 'no-row' });
    row.querySelector('.dcheck').checked=true;
    window.__dgConfirm = window.confirm; window.confirm=function(){ return true; };
    document.getElementById('delivSaveBtn').click();
    return JSON.stringify({ ok: true });
  })()`);
  await sleep(1500);
  await ev(`(function(){ if (window.__dgConfirm) { window.confirm = window.__dgConfirm; delete window.__dgConfirm; } return 'ok'; })()`);
  const dgRec = await evj(`(function(){ var d=deliveries.find(x => (x.items||[]).some(it => it.item==='دستگاه تست تازه' && it.checked)); return JSON.stringify({ found: !!d, n: deliveries.length }); })()`);
  check('V228-103b a delivery can be recorded with the brand-new device', dgSaved.ok === true && dgRec.found === true, JSON.stringify({ save: dgSaved, rec: dgRec }));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await openSettings('delivery');
  await sleep(900);
  await ev(`(function(){ document.querySelector('[data-diedit="دستگاه تست تازه"]').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('diName').value='دستگاه تست بازنام'; document.getElementById('diSave').click(); return 'ok'; })()`);
  await sleep(900);
  const dgRenamed = await evj(`(function(){ var d=deliveries.find(x => (x.items||[]).some(it => it.item==='دستگاه تست بازنام')); var old=deliveries.some(x => (x.items||[]).some(it => it.item==='دستگاه تست تازه')); return JSON.stringify({ followed: !!d, oldGone: !old, inFlat: DELIVERY_ITEMS.indexOf('دستگاه تست بازنام') >= 0 }); })()`);
  check('V228-104 rename follows existing delivery records', dgRenamed.followed && dgRenamed.oldGone && dgRenamed.inFlat, JSON.stringify(dgRenamed));
  await clearToast();
  await ev(`(function(){ document.querySelector('[data-didel="دستگاه تست بازنام"]').click(); return 'ok'; })()`);
  await sleep(600);
  const dgDelRefused = await evj(`(function(){ var t=document.getElementById('toast'); return JSON.stringify({ toast: t ? t.textContent : '', stillThere: DELIVERY_ITEMS.indexOf('دستگاه تست بازنام') >= 0 }); })()`);
  check('V228-105 delete of an in-use item is rejected', dgDelRefused.stillThere && dgDelRefused.toast.indexOf('نمی‌شود حذف کرد') >= 0, JSON.stringify(dgDelRefused));
  await ev(`(function(){ document.getElementById('delivItemAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('diName').value='قلم بی‌استفاده'; var s=document.getElementById('diGroup'); s.value='گروه تست تازه'; document.getElementById('diSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ window.__dgConfirm2 = window.confirm; window.confirm=function(){ return true; }; document.querySelector('[data-didel="قلم بی‌استفاده"]').click(); window.confirm = window.__dgConfirm2; delete window.__dgConfirm2; return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('delivGroupAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('dgName').value='گروه بی‌استفاده'; document.getElementById('dgSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ window.__dgConfirm3 = window.confirm; window.confirm=function(){ return true; }; document.querySelector('[data-dgdel="گروه بی‌استفاده"]').click(); window.confirm = window.__dgConfirm3; delete window.__dgConfirm3; return 'ok'; })()`);
  await sleep(900);
  const dgDelOk = await evj(`(function(){ return JSON.stringify({ itemGone: DELIVERY_ITEMS.indexOf('قلم بی‌استفاده') < 0, groupGone: !DELIVERY_GROUPS.some(g => g.group==='گروه بی‌استفاده') }); })()`);
  check('V228-106 delete of an unused item and an unused group removes them', dgDelOk.itemGone && dgDelOk.groupGone, JSON.stringify(dgDelOk));
  await closeSettings();

'''
t = t.replace(anchor, block + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-DELIV-ITEMS-TESTS OK (V228-103..106)')
