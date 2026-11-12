#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""apply_patch_driver_v27.py — extend driver/check-v27.js with v27-36..v27-54
(header icons, messenger, KPI single-select, tickets order, timeline
expand, refer, .anote typing, dev-tag switch, second tick, suggestion
diff, book refs, terminology) and create the separate mobile driver
check-v27-mobile.js (390px: real .anote typing + theme button).
Anchor-based, idempotent, fail-loud. Run from ~/workspace/kb-app/v2/driver.
"""
import sys

F = 'check-v27.js'
src = open(F, encoding='utf-8').read()

ANCHOR = """  const ver = await evj(`(function(){ return JSON.stringify({ ver: (document.querySelector('.side-ver')||{textContent:''}).textContent }); })()`);
  check('v27-35 footer version v2.7', ver.ver.indexOf('v2.7') >= 0, ver.ver);"""

BLOCK = r"""  // ---- v2.7b: header icons, messenger, KPI single-select, tickets order,
  // timeline expand, refer, .anote typing, dev-tag switch, second tick,
  // suggestion diff, book refs, terminology (sup session: sup2) ----
  async function typeText(t) {
    for (const ch of t) { win.webContents.sendInputEvent({ type: 'char', text: ch }); await sleep(80); }
  }
  const headIcons = await evj(`(function(){
    var nb = document.getElementById('headNotifBtn'), ub = document.getElementById('headUrgentBtn'), th = document.getElementById('themeBtn');
    var hr = th ? th.getBoundingClientRect() : null;
    var hdr = document.querySelector('.main-header');
    return JSON.stringify({ bell: !!nb, urgent: !!ub, theme: !!th, themeInView: !!hr && hr.width > 0 && hr.left >= 0 && hr.right <= window.innerWidth, headerOverflow: hdr ? hdr.scrollWidth - hdr.clientWidth : -1 });
  })()`);
  check('v27-36 header bell + urgent icons exist, theme toggle visible at 1914, header fits', headIcons.bell && headIcons.urgent && headIcons.theme && headIcons.themeInView && headIcons.headerOverflow <= 1, JSON.stringify(headIcons));
  const noCreate = await evj(`(function(){ return JSON.stringify({ btn: !!document.getElementById('headCreateBtn'), menu: !!document.getElementById('headCreateMenu') }); })()`);
  check('v27-37 «ثبت تازه» header button + menu removed', !noCreate.btn && !noCreate.menu, JSON.stringify(noCreate));

  // ---- Messenger (sup) ----
  await ev(`(function(){ showView('messenger'); return 'ok'; })()`);
  await sleep(900);
  const msgView = await evj(`(function(){ return JSON.stringify({ on: document.getElementById('view-messenger').classList.contains('on'), list: !!document.getElementById('msgSpaceList'), add: !!document.getElementById('msgSpaceAddBtn') }); })()`);
  check('v27-38 messenger view opens (menu + view + create button)', msgView.on && msgView.list && msgView.add, JSON.stringify(msgView));
  const mg = await srvCall('/api/messenger/spaces', { name: 'اعلان‌های تست', kind: 'group', memberIds: ['R-P12', 'R-P22'], writerIds: [], adminId: '' }, tok);
  check('v27-39a API create group space → 200', mg.status === 200 && mg.body.space && !!mg.body.space.id, 'status=' + mg.status);
  const mgId = mg.body.space && mg.body.space.id;
  await ev(`(function(){ msgLoadSpaces(); return 'ok'; })()`);
  await sleep(900);
  const mgList = await evj(`(function(){ return JSON.stringify({ has: (document.getElementById('msgSpaceList') || { textContent: '' }).textContent.indexOf('اعلان‌های تست') >= 0 }); })()`);
  check('v27-39b group appears in the spaces list', mgList.has, JSON.stringify(mgList));
  await ev(`(function(){ var it = document.querySelector('#msgSpaceList .msg-space-item'); if (it) it.click(); return 'ok'; })()`);
  await sleep(1000);
  const sendRow = await evj(`(function(){ var r = document.getElementById('msgSendRow'); return JSON.stringify({ shown: !!r && r.style.display !== 'none' }); })()`);
  check('v27-39c send row visible for supervisor', sendRow.shown, JSON.stringify(sendRow));
  await ev(`(function(){ var i = document.getElementById('msgInput'); i.value = 'سلام تست پیام‌رسان'; document.getElementById('msgSendBtn').click(); return 'ok'; })()`);
  const sent = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ has: (document.getElementById('msgChatBody') || { textContent: '' }).textContent.indexOf('سلام تست پیام‌رسان') >= 0 }); })()`);
    return st.has;
  }, 15000, 'message appears in chat');
  check('v27-39d message sent via UI appears in chat', sent, 'see v27-console.log');
  const ch = await srvCall('/api/messenger/spaces', { name: 'کانال تست', kind: 'channel', memberIds: ['R-P12', 'R-P22'], writerIds: ['R-P22'], adminId: '' }, tok);
  check('v27-40a API create channel (writers R-P22) → 200', ch.status === 200 && ch.body.space && !!ch.body.space.id, 'status=' + ch.status);
  const chId = ch.body.space && ch.body.space.id;

  // ---- Server KPI single-select ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const kpi1 = await evj(`(function(){
    var c = document.querySelector('#serverKpis [data-kpi="status:down"]'); if (c) c.click();
    return JSON.stringify({ status: serverStatusFilter, kind: serverKindFilter, sel: document.getElementById('serverStatusSel').value });
  })()`);
  check('v27-42a status card sets only the status filter', kpi1.status === 'down' && kpi1.kind === 'all' && kpi1.sel === 'down', JSON.stringify(kpi1));
  const kpi2 = await evj(`(function(){
    var c = document.querySelector('#serverKindCards [data-skind="server"]'); if (c) c.click();
    return JSON.stringify({ status: serverStatusFilter, kind: serverKindFilter, ksel: document.getElementById('serverKindSel').value, ssel: document.getElementById('serverStatusSel').value });
  })()`);
  check('v27-42b kind card clears the status filter', kpi2.kind === 'server' && kpi2.status === '' && kpi2.ksel === 'server' && kpi2.ssel === '', JSON.stringify(kpi2));
  const kpi3 = await evj(`(function(){
    var c = document.querySelector('#serverKindCards [data-skind="server"]'); if (c) c.click();
    return JSON.stringify({ status: serverStatusFilter, kind: serverKindFilter });
  })()`);
  check('v27-42c re-clicking the active kind card clears it', kpi3.kind === 'all' && kpi3.status === '', JSON.stringify(kpi3));

  // ---- Tickets view order ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const order = await evj(`(function(){
    var titles = Array.from(document.querySelectorAll('#view-tickets .box-title')).map(function(e){ return e.textContent.trim(); });
    var idx = function(s){ return titles.findIndex(function(t){ return t.indexOf(s) >= 0; }); };
    return JSON.stringify({ titles: titles, search: idx('جست‌وجو و فیلتر'), region: idx('منطقه'), list: idx('تیکت‌ها'), kpis: idx('شاخص‌های تیکت'), out: idx('خروجی') });
  })()`);
  check('v27-43 tickets order: search, area, list, KPIs, output', order.search >= 0 && order.search < order.region && order.region < order.list && order.list < order.kpis && order.kpis < order.out, JSON.stringify(order));

  // ---- Timeline expand/collapse ----
  await ev(`(function(){ var w = document.getElementById('ticketChatWrap'); if (w && w.style.display === 'none') { var c = document.getElementById('ticketViewChatBtn'); if (c) c.click(); } return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var it=document.querySelector('#ticketChatList .msg[data-person="U-P001"]'); if (it) it.click(); return 'ok'; })()`);
  const tlOpen2 = await waitFor(async () => {
    const st = await evj(`(function(){ var d=document.getElementById('personTimelineDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open') }); })()`);
    return st.open === true;
  }, 15000, 'timeline drawer opens (2nd time)');
  check('v27-44a timeline opens from chat', tlOpen2, 'see v27-console.log');
  const tlExp = await evj(`(function(){
    var first = document.querySelector('#personTimelineBody .tl-first');
    var det = document.querySelector('#personTimelineBody .tl-detail');
    if (!first || !det) return JSON.stringify({ found: false });
    var before = det.style.display;
    first.click();
    var after = det.style.display;
    first.click();
    var after2 = det.style.display;
    return JSON.stringify({ found: true, before: before, after: after, after2: after2 });
  })()`);
  check('v27-44b timeline items collapse/expand on click', tlExp.found && tlExp.before === 'none' && tlExp.after === '' && tlExp.after2 === 'none', JSON.stringify(tlExp));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Refer (fixture ticket) ----
  await ev(`(function(){
    var t = { id: 'T-V27-REF', code: 'T-V27-REF', title: 'تیکت تستی ارجاع', desc: 'تست ارجاع', status: 'open', priority: 'medium', type: 'request', categoryId: '', requesterId: 'U-P001', assigneeId: 'R-P12', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [], messages: [] };
    if (!(tickets || []).some(function(x){ return x.id === t.id; })) tickets.push(t);
    store.save(); return 'ok';
  })()`);
  await pullNow();
  await ev(`(function(){ openTicketDetail('T-V27-REF'); return 'ok'; })()`);
  await sleep(900);
  const refBox = await evj(`(function(){ var b=document.getElementById('referTicketBtn'); var s=document.getElementById('referToSel'); return JSON.stringify({ box: !!b, dests: s ? Array.from(s.options).map(function(o){ return o.value; }) : [] }); })()`);
  check('v27-45a refer box with destinations in ticket detail', refBox.box && refBox.dests.indexOf('R-P22') >= 0, JSON.stringify(refBox));
  await ev(`(function(){ var s=document.getElementById('referToSel'); s.value='R-P22'; document.getElementById('referTicketBtn').click(); return 'ok'; })()`);
  const referred = await waitFor(async () => {
    const st = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.id==='T-V27-REF'; }); var h = t ? (t.history||[]).some(function(e){ return (e.text||'').indexOf('ارجاع شد:') === 0; }) : false; return JSON.stringify({ assignee: t ? t.assigneeId : '', hist: h }); })()`);
    return st.assignee === 'R-P22' && st.hist === true;
  }, 15000, 'refer applies');
  check('v27-45b refer → assignee R-P22 + history «ارجاع شد»', referred, 'see v27-console.log');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- User form: collapsed accesses + real .anote typing ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const collapsed = await evj(`(function(){ var w=document.getElementById('userAccessesWrap'); var t=document.getElementById('uAccessToggle'); return JSON.stringify({ hidden: !!w && w.style.display === 'none', toggle: t ? t.textContent.trim() : '' }); })()`);
  check('v27-46a accesses start collapsed in the new-user form', collapsed.hidden && collapsed.toggle.indexOf('نمایش دسترسی‌ها') >= 0, JSON.stringify(collapsed));
  await ev(`(function(){ document.getElementById('uAccessToggle').click(); return 'ok'; })()`);
  await sleep(500);
  const anote = await evj(`(function(){
    var inp = document.querySelector('#userAccesses .anote');
    if (!inp) return JSON.stringify({ found: false });
    inp.scrollIntoView({ block: 'center' });
    inp.focus();
    var r = inp.getBoundingClientRect();
    var el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return JSON.stringify({ found: true, hit: el === inp, tag: el ? el.tagName + '.' + String(el.className) : '' });
  })()`);
  check('v27-46b .anote input is hit at its center (not covered by the stamp)', anote.found && anote.hit, JSON.stringify(anote));
  await typeText('تست');
  await sleep(500);
  const typed = await evj(`(function(){ var inp = document.querySelector('#userAccesses .anote'); return JSON.stringify({ val: inp ? inp.value : '' }); })()`);
  check('v27-46c real key events type into .anote', typed.val.indexOf('تست') >= 0, JSON.stringify(typed));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Second tick (item 7) ----
  const tick2 = await evj(`(function(){ var u=(users||[]).find(function(x){ return x.id==='U-P001'; }); var h=userAccessRowsHtml(u.accesses || []); return JSON.stringify({ has: h.indexOf('تأیید کارشناس') >= 0 }); })()`);
  check('v27-52a second tick shown in access rows', tick2.has, JSON.stringify(tick2));
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  await pullNow();
  const srvState = await srvCall('/api/state', null, tok);
  const u52 = ((srvState.body || {}).users || []).find(function(x){ return x.nationalId === '1389296078'; });
  const a52 = u52 ? (u52.accesses || []).find(function(x){ return x.key === 'a05'; }) : null;
  check('v27-52b edit+save keeps the confirmed second tick', !!a52 && a52.confirmed === true, JSON.stringify(a52));

  // ---- Suggestion diff (item 7) ----
  await ev(`(function(){ showView('users'); document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var nid=document.getElementById('abNid'); nid.value='1389296078'; nid.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const diffPick = await evj(`(function(){
    var cands = (posts || []).filter(function(p){ return p.id && (p.accessKeys || []).indexOf('a05') < 0; });
    return JSON.stringify({ cands: cands.map(function(p){ return p.id; }) });
  })()`);
  let diffOk = false, diffInfo = JSON.stringify(diffPick);
  if (diffPick.cands.length) {
    await ev(`(function(){ var s=document.getElementById('abPost'); s.value=${J(diffPick.cands[0])}; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
    await sleep(600);
    const diff = await evj(`(function(){ var rows=document.querySelectorAll('#ablaghAccesses .arow.sugg-diff'); var badges=document.querySelectorAll('#ablaghAccesses .sugg-badge'); var a05=document.querySelector('#ablaghAccesses .arow[data-key="a05"]'); return JSON.stringify({ n: rows.length, badges: badges.length, a05diff: !!a05 && a05.classList.contains('sugg-diff'), badgeText: badges.length ? badges[0].textContent : '' }); })()`);
    diffOk = diff.n >= 1 && diff.badges === diff.n && diff.a05diff && diff.badgeText.indexOf('تغییر می‌کند') >= 0;
    diffInfo = JSON.stringify(diff);
  }
  check('v27-53 suggestion diff marks changed rows (a05)', diffOk, diffInfo);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Book refs + terminology ----
  const noBook = await evj(`(function(){ var h = document.documentElement.innerHTML; return JSON.stringify({ m17: h.indexOf('۱۷ مورد کتاب') >= 0, acc: h.indexOf('۱۷ دسترسی کتاب') >= 0 }); })()`);
  check('v27-50 no «کتاب» refs in access help texts', !noBook.m17 && !noBook.acc, JSON.stringify(noBook));
  await ev(`(function(){ showView('users'); document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const term1 = await evj(`(function(){ var d=document.getElementById('ablaghDrawer'); return JSON.stringify({ has: d.textContent.indexOf('نقش سازمانی جدید') >= 0, noOld: d.textContent.indexOf('پست جدید') < 0 }); })()`);
  check('v27-51a ablagh form says «نقش سازمانی جدید»', term1.has && term1.noOld, JSON.stringify(term1));
  await ev(`(function(){ closeDrawers(); document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const term2 = await evj(`(function(){ var d=document.getElementById('userDrawer'); return JSON.stringify({ has: d.textContent.indexOf('نقش سازمانی') >= 0 }); })()`);
  check('v27-51b user form says «نقش سازمانی»', term2.has, JSON.stringify(term2));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Dev-tag switch (sup) ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('config'); return 'ok'; })()`);
  await sleep(600);
  const devRow = await evj(`(function(){ var r=document.getElementById('devTagRow'); var s=document.getElementById('devTagSwitch'); return JSON.stringify({ row: !!r, shown: !!r && r.style.display !== 'none', checked: !!s && !!s.checked }); })()`);
  check('v27-47a dev-tag switch visible + checked (default on) for sup', devRow.row && devRow.shown && devRow.checked, JSON.stringify(devRow));
  await ev(`(function(){ var s=document.getElementById('devTagSwitch'); s.checked=false; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const tagsOff = await evj(`(function(){ var a=document.getElementById('mizitoDevTag'); var b=document.getElementById('kbDevTag'); return JSON.stringify({ a: !!a && a.style.display === 'none', b: !!b && b.style.display === 'none' }); })()`);
  check('v27-47b sup turns the switch off → tags hidden', tagsOff.a && tagsOff.b, JSON.stringify(tagsOff));
  await ev(`(function(){ var s=document.getElementById('devTagSwitch'); s.checked=true; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const tagsOn = await evj(`(function(){ var a=document.getElementById('mizitoDevTag'); return JSON.stringify({ a: !!a && a.style.display !== 'none' }); })()`);
  check('v27-47c sup turns it back on → tags shown', tagsOn.a, JSON.stringify(tagsOn));
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

  // ---- Header panels (sup) ----
  await ev(`(function(){ document.getElementById('headNotifBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const bellOpen = await evj(`(function(){ var p=document.getElementById('headNotifPanel'); return JSON.stringify({ shown: !!p && !p.hidden }); })()`);
  check('v27-48a bell opens the notif panel', bellOpen.shown, JSON.stringify(bellOpen));
  await ev(`(function(){ var b=document.getElementById('headNotifReadAll'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  const bellRead = await evj(`(function(){ var b=document.getElementById('headNotifBadge'); return JSON.stringify({ hidden: !b || b.style.display === 'none' }); })()`);
  check('v27-48b «خوانده‌شدن همه» clears the bell badge', bellRead.hidden, JSON.stringify(bellRead));
  await ev(`(function(){ document.getElementById('headUrgentBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const urgOpen = await evj(`(function(){ var p=document.getElementById('headUrgentPanel'); var l=document.getElementById('headUrgentList'); return JSON.stringify({ shown: !!p && !p.hidden, hasList: !!l }); })()`);
  check('v27-48c urgent button opens the urgent panel', urgOpen.shown && urgOpen.hasList, JSON.stringify(urgOpen));
  const s7 = await shot('47-v27-header-panels.png');
  check('v27-48d shot 47 header panels captured', s7 > 30000, s7 + ' bytes');
  await ev(`(function(){ document.getElementById('headUrgentBtn').click(); return 'ok'; })()`);
  await ev(`(function(){ showView('messenger'); return 'ok'; })()`);
  await sleep(900);
  const s8 = await shot('46-v27-messenger.png');
  check('v27-54 shot 46 messenger captured', s8 > 30000, s8 + ' bytes');

  // ---- Operator session: channel rule, badge, dev-tag gate ----
  const op2 = await loginAs('عبدالله صادقی', '1234', 'op');
  check('v27-40b operator login (عبدالله صادقی)', op2.level === 'op' && op2.accountId === 'R-P12', JSON.stringify(op2));
  const opTok = await ev(`(function(){ return admin.token || ''; })()`);
  const chDeny = await srvCall('/api/messenger/spaces/' + encodeURIComponent(chId) + '/messages', { text: 'نباید برود' }, opTok);
  check('v27-40c channel: non-writer member POST → 403', chDeny.status === 403, 'status=' + chDeny.status);
  const grpOk = await srvCall('/api/messenger/spaces/' + encodeURIComponent(mgId) + '/messages', { text: 'سلام از راهبر' }, opTok);
  check('v27-40d group: member POST → 200', grpOk.status === 200, 'status=' + grpOk.status);
  await ev(`(function(){ msgBadgeLast = 0; refreshMsgBadge(); return 'ok'; })()`);
  await sleep(1200);
  const opBadge = await evj(`(function(){ var b=document.getElementById('msgBadge'); return JSON.stringify({ shown: !!b && b.style.display !== 'none', n: b ? b.textContent : '' }); })()`);
  check('v27-41 messenger badge shows unread for operator', opBadge.shown, JSON.stringify(opBadge));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const devRowOp = await evj(`(function(){ var r=document.getElementById('devTagRow'); return JSON.stringify({ hidden: !!r && r.style.display === 'none' }); })()`);
  check('v27-47d dev-tag row hidden for operator', devRowOp.hidden, JSON.stringify(devRowOp));
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

"""

if 'v27-36 header bell' in src:
    print('SKIP: v27b driver checks already present')
    sys.exit(0)
n = src.count(ANCHOR)
if n != 1:
    raise SystemExit('FAIL: version-check anchor found %dx (want 1)' % n)
src = src.replace(ANCHOR, BLOCK + ANCHOR, 1)
src = src.replace(
    "// Writes v27-results.json + v27-console.log + shots 39..45-v27-*.png",
    "// Writes v27-results.json + v27-console.log + shots 39..47-v27-*.png (v27b adds 36..54)",
    1)
open(F, 'w', encoding='utf-8').write(src)
print('OK: driver extended with v27-36..v27-54')
