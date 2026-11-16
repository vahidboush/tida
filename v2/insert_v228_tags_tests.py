#!/usr/bin/env python3
# Insert v2.28-ASSET-TAGS driver checks (V228-107..112) into check-v228.js,
# after the V228-106 check, before the V228-55 console-errors check.
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
anchor = "  check('V228-55 zero console errors'"
assert t.count(anchor) == 1, 'anchor not unique'
block = '''  // v2.28-ASSET-TAGS: one shared managed tag list for delivered assets + netEq.
  await openSettings('tags');
  await sleep(900);
  await ev(`(function(){ document.getElementById('assetTagAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('atName').value='برچسب تست'; document.getElementById('atSave').click(); return 'ok'; })()`);
  await sleep(900);
  const atTag = await evj(`(function(){ var x=ASSET_TAGS.find(t => t.name==='برچسب تست'); return JSON.stringify({ found: !!x, id: x ? x.id : '' }); })()`);
  await ev(`(function(){ showView('delivery'); document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const atInDelivForm = await evj(`(function(){ var cbs=Array.from(document.querySelectorAll('#delivItems .dtagcb')); return JSON.stringify({ n: cbs.length, has: cbs.some(c => c.parentElement.textContent.indexOf('برچسب تست') >= 0) }); })()`);
  await ev(`(function(){ closeDrawers(); showView('netequip'); document.getElementById('netEqAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const atInNeForm = await evj(`(function(){ var cbs=Array.from(document.querySelectorAll('#neTagsBox .dtagcb')); return JSON.stringify({ n: cbs.length, has: cbs.some(c => c.parentElement.textContent.indexOf('برچسب تست') >= 0) }); })()`);
  check('V228-107 a tag created in settings appears in the delivery and netEq forms', atTag.found && atInDelivForm.has && atInNeForm.has, JSON.stringify({ tag: atTag, delivForm: atInDelivForm, neForm: atInNeForm }));
  const atTagged = await evj(`(function(){
    document.getElementById('neName').value='تجهیز برچسب‌دار';
    var cb=document.querySelector('#neTagsBox .dtagcb');
    if (cb) cb.checked=true;
    document.getElementById('netEqSaveBtn').click();
    return JSON.stringify({ ok: true });
  })()`);
  await sleep(1200);
  const atNeChip = await evj(`(function(){ var e=netEquip.find(x => x.name==='تجهیز برچسب‌دار'); showView('netequip'); renderNetEquip(); var row=Array.from(document.querySelectorAll('#netEqList .snipe-mini tbody tr')).find(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0); var chip=row ? row.querySelector('.tag-chip') : null; return JSON.stringify({ rec: !!e && (e.tagIds||[]).length === 1, chip: chip ? chip.textContent : '' }); })()`);
  check('V228-108a tagging a netEq record shows a chip on its row', atTagged.ok === true && atNeChip.rec && atNeChip.chip === 'برچسب تست', JSON.stringify(atNeChip));
  await ev(`(function(){ showView('delivery'); document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const atDelivTagged = await evj(`(function(){
    var u=users.find(x => x.nationalId==='0099887701');
    if (!u) return JSON.stringify({ err: 'no-user' });
    var cs=document.getElementById('dCustodian'); cs.value=u.id; onDelivCustodianChange();
    var row=document.querySelector('#delivItems .drow-dyn');
    if (!row) return JSON.stringify({ err: 'no-row' });
    row.querySelector('.dcheck').checked=true;
    var cb=row.querySelector('.dtagcb'); if (cb) cb.checked=true;
    document.getElementById('delivSaveBtn').click();
    return JSON.stringify({ ok: true });
  })()`);
  await sleep(1500);
  // The delivery save is async (store.save POSTs the whole state); the 5s
  // pull can overwrite the local record before the POST lands. Wait for the
  // tagged delivery to be on the SERVER before reading the list/detail.
  const atSrvTag = await waitFor(async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    return (st.deliveries || []).some(d => (d.items || []).some(it => (it.tagIds || []).length));
  }, 20000, 'tagged delivery on server');
  // V228-17 left a stale delivQ (the person's name); clear it or the tagged
  // delivery's row is hidden by the search and the detail never opens.
  await ev(`(function(){ var q=document.getElementById('delivQ'); if (q) { q.value=''; q.dispatchEvent(new Event('input')); } return 'ok'; })()`);
  await sleep(400);
  const atDelivChip = await evj(`(function(){
    var d=deliveries.find(x => (x.items||[]).some(it => (it.tagIds||[]).length));
    if (!d) return JSON.stringify({ found: false });
    showView('delivery'); renderDelivList();
    var row=document.querySelector('.deliv-row[data-deliv="' + d.id + '"]');
    if (row) row.click();
    return JSON.stringify({ found: true, id: d.id });
  })()`);
  await sleep(600);
  const atDelivChip2 = await evj(`(function(){ var det=document.querySelector('.deliv-detail.open .tag-chip'); var openDet=document.querySelector('.deliv-detail.open'); var d=deliveries.find(x => (x.items||[]).some(it => (it.tagIds||[]).length)); return JSON.stringify({ chip: det ? det.textContent : '', detailOpen: !!openDet, detailHtmlLen: openDet ? openDet.innerHTML.length : 0, tagIds: d ? (d.items||[]).map(it => it.tagIds||[]) : [], delivTagFilter, delivTypeFilter, tags: ASSET_TAGS.map(x => x.id) }); })()`);
  check('V228-108b tagging a delivery item shows a chip on the item', atSrvTag === true && atDelivTagged.ok === true && atDelivChip.found === true && atDelivChip2.chip === 'برچسب تست', JSON.stringify({ srv: atSrvTag, save: atDelivTagged, rec: atDelivChip, chip: atDelivChip2 }));
  const atTagId = atTag.id;
  await ev(`(function(){ var s=document.getElementById('delivTagSel'); s.value='` + atTagId + `'; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  const atDelivFilter = await evj(`(function(){ var rows=document.querySelectorAll('#delivList .deliv-row'); var d=deliveries.find(x => (x.items||[]).some(it => (it.tagIds||[]).length)); return JSON.stringify({ n: rows.length, total: deliveries.length, tagged: Array.from(rows).some(r => r.dataset.deliv === '` + atDelivChip.id + `'), delivTagFilter, tagIds: d ? (d.items||[]).map(it => it.tagIds||[]) : [], selVal: (document.getElementById('delivTagSel')||{}).value }); })()`);
  await ev(`(function(){ var s=document.getElementById('delivTagSel'); s.value=''; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showView('netequip'); var s=document.getElementById('netEqTagSel'); s.value='` + atTagId + `'; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  const atNeFilter = await evj(`(function(){ var rows=document.querySelectorAll('#netEqList .snipe-mini tbody tr'); return JSON.stringify({ n: rows.length, tagged: Array.from(rows).some(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0) }); })()`);
  await ev(`(function(){ var s=document.getElementById('netEqTagSel'); s.value=''; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  check('V228-109 tag filtering shows only tagged items on both pages', atDelivFilter.n === 1 && atDelivFilter.tagged && atNeFilter.n === 1 && atNeFilter.tagged, JSON.stringify({ deliv: atDelivFilter, ne: atNeFilter }));
  await ev(`(function(){ showView('delivery'); var q=document.getElementById('delivQ'); q.value='برچسب تست'; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  const atDelivSearch = await evj(`(function(){ var rows=document.querySelectorAll('#delivList .deliv-row'); return JSON.stringify({ n: rows.length, tagged: Array.from(rows).some(r => r.dataset.deliv === '` + atDelivChip.id + `') }); })()`);
  await ev(`(function(){ var q=document.getElementById('delivQ'); q.value=''; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showView('netequip'); var q=document.getElementById('netEqQ'); q.value='برچسب تست'; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  const atNeSearch = await evj(`(function(){ var rows=document.querySelectorAll('#netEqList .snipe-mini tbody tr'); return JSON.stringify({ n: rows.length, tagged: Array.from(rows).some(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0) }); })()`);
  await ev(`(function(){ var q=document.getElementById('netEqQ'); q.value=''; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  check('V228-110 searching by tag name finds the tagged item on both pages', atDelivSearch.n === 1 && atDelivSearch.tagged && atNeSearch.n === 1 && atNeSearch.tagged, JSON.stringify({ deliv: atDelivSearch, ne: atNeSearch }));
  await openSettings('tags');
  await sleep(900);
  await ev(`(function(){ var t=ASSET_TAGS.find(x => x.name==='برچسب تست'); document.querySelector('[data-atedit="' + t.id + '"]').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('atName').value='برچسب بازنام'; document.getElementById('atSave').click(); return 'ok'; })()`);
  await sleep(900);
  const atRenamed = await evj(`(function(){
    var t=ASSET_TAGS.find(x => x.name==='برچسب بازنام');
    var e=netEquip.find(x => x.name==='تجهیز برچسب‌دار');
    var sameId = !!(t && e && (e.tagIds||[]).indexOf(t.id) >= 0);
    showView('netequip'); renderNetEquip();
    var row=Array.from(document.querySelectorAll('#netEqList .snipe-mini tbody tr')).find(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0);
    var chip=row ? row.querySelector('.tag-chip') : null;
    return JSON.stringify({ renamed: !!t, sameId: sameId, chip: chip ? chip.textContent : '' });
  })()`);
  check('V228-111 renaming a tag updates the chips (same id, new name)', atRenamed.renamed && atRenamed.sameId && atRenamed.chip === 'برچسب بازنام', JSON.stringify(atRenamed));
  await openSettings('tags');
  await sleep(900);
  await clearToast();
  await ev(`(function(){ var t=ASSET_TAGS.find(x => x.name==='برچسب بازنام'); document.querySelector('[data-atdel="' + t.id + '"]').click(); return 'ok'; })()`);
  await sleep(600);
  const atDelRefused = await evj(`(function(){ var t=document.getElementById('toast'); return JSON.stringify({ toast: t ? t.textContent : '', stillThere: ASSET_TAGS.some(x => x.name==='برچسب بازنام') }); })()`);
  check('V228-112a delete of an in-use tag is rejected', atDelRefused.stillThere && atDelRefused.toast.indexOf('نمی‌شود حذف کرد') >= 0, JSON.stringify(atDelRefused));
  await ev(`(function(){ document.getElementById('assetTagAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('atName').value='برچسب بی‌استفاده'; document.getElementById('atSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ window.__atConfirm = window.confirm; window.confirm=function(){ return true; }; var t=ASSET_TAGS.find(x => x.name==='برچسب بی‌استفاده'); document.querySelector('[data-atdel="' + t.id + '"]').click(); window.confirm = window.__atConfirm; delete window.__atConfirm; return 'ok'; })()`);
  await sleep(900);
  const atDelOk = await evj(`(function(){ return JSON.stringify({ gone: !ASSET_TAGS.some(x => x.name==='برچسب بی‌استفاده') }); })()`);
  check('V228-112b delete of an unused tag removes it', atDelOk.gone, JSON.stringify(atDelOk));
  await closeSettings();

'''
t = t.replace(anchor, block + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-TAGS-TESTS OK (V228-107..112)')
