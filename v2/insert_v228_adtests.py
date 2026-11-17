#!/usr/bin/env python3
"""Insert the v2.28 AD test block (V228-56..69) into driver/check-v228.js,
before the V228-55 console check (which moves to the end), and add the
Node crypto require at the top. Idempotent, fail-loud.
Run from ~/workspace/kb-app/v2.
"""
import sys

P = 'driver/check-v228.js'
s = open(P, encoding='utf-8').read()
orig = s

BLOCK = r'''  // ---- AD (v2.28-AD-LOOKUP / REQUIRED-FIELDS / AD-CREATE-ON-ADD /
  // AD-UPDATE-TICKET): lookup, required fields, create-on-add, AD picker,
  // AD-update ticket + the governing routing rule (one test per path) ----
  async function addRosterViaApi(id, name, roleId, scopes) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
    const r = await api('/api/admin/roster/add', supTok2, { token: supTok2, entry: { id, name, salt, hash, mustChange: false, username: id, roleId, scopes, departmentId: '' } });
    return r.status === 200 || r.status === 409;
  }
  async function lookupAd(nid) {
    const r = await api('/api/ad/user/lookup', supTok2, { token: supTok2, nationalId: nid });
    return r.body || {};
  }
  async function dismissV218Later() {
    const shown = await waitFor(async () => {
      const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghLater')) ? 'yes' : 'no'; })()`);
      return d === 'yes';
    }, 10000, 'v218 ablagh prompt');
    if (shown) { await ev(`(function(){ document.getElementById('v218AblaghLater').click(); return 'ok'; })()`); await sleep(500); }
    return shown;
  }
  async function createTicketViaUI(requesterId, title) {
    await ev(`(function(){
      var u = users.find(function(x){ return x.id === ${J(requesterId)}; });
      var unit = u ? personRoutingUnit(u) : '';
      if (stats.rrPointer) { delete stats.rrPointer[unit]; delete stats.rrPointer['—']; }
      return 'ok';
    })()`);
    await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
    await sleep(400);
    await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
    await sleep(500);
    const t = await evj(`(async function(){
      document.getElementById('tTitle').value = ${J(title)};
      document.getElementById('tDesc').value = 'تست مسیریابی v2.28';
      document.getElementById('tCategory').value = 'tc-net';
      document.getElementById('tRequester').value = ${J(requesterId)};
      document.getElementById('tAssignee').value = '';
      document.getElementById('ticketSaveBtn').click();
      await new Promise(function(r){ setTimeout(r, 900); });
      var tk = tickets.find(function(x){ return x.title === ${J(title)}; });
      return JSON.stringify(tk ? { code: tk.code, assignee: tk.assigneeId, status: tk.status } : null);
    })()`);
    return t;
  }
  // Two test role-op accounts for the routing tests (ids sort first, so a
  // reset round-robin pick lands on them deterministically).
  const rr1ok = await addRosterViaApi('0000000001', 'راهبر یک', 'role-op', ['منطقه ۱']);
  const rr2ok = await addRosterViaApi('0000000002', 'راهبر دو', 'role-op', ['منطقه ۲']);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const rrPulled = await waitFor(async () => {
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return r.id === '0000000001' || r.id === '0000000002'; }).length }); })()`);
    return n.n === 2;
  }, 20000, 'test role-op accounts pulled to the client');
  check('V228-56 routing fixtures: two test role-op accounts (منطقه ۱ / منطقه ۲) exist on server + client', rr1ok === true && rr2ok === true && rrPulled === true);

  // V228-57: the lookup button is disabled until the national ID is 10 digits.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const lkBtn = await evj(`(async function(){
    var out = {};
    var nid = document.getElementById('uNid');
    var btn = document.getElementById('uAdLookupBtn');
    nid.value = '00998'; nid.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    out.shortDisabled = btn.disabled;
    nid.value = '0099887721'; nid.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    out.fullDisabled = btn.disabled;
    return JSON.stringify(out);
  })()`);
  check('V228-57 «واکشی از AD» is disabled with a short national ID and enabled with 10 digits', lkBtn.shortDisabled === true && lkBtn.fullDisabled === false, JSON.stringify(lkBtn));

  // V228-58: lookup fills the test AD user (0099887721) — then save it.
  await ev(`(function(){ document.getElementById('uAdLookupBtn').click(); return 'ok'; })()`);
  const lkFilled = await waitFor(async () => {
    const f = await evj(`(function(){ return JSON.stringify({ first: document.getElementById('uFirstName').value, last: document.getElementById('uLastName').value }); })()`);
    return f.first === 'تست' && f.last === 'ای‌دی';
  }, 20000, 'lookup fills the test AD user');
  const lkVals = await evj(`(function(){ return JSON.stringify({ first: document.getElementById('uFirstName').value, last: document.getElementById('uLastName').value, unit: document.getElementById('uUnit').value, office: document.getElementById('uOffice').value, ou: document.getElementById('uOu').value, phone: document.getElementById('uInternalPhone').value, dn: document.getElementById('uAdDn').value, sam: document.getElementById('uAdSam').value }); })()`);
  check('V228-58 AD lookup fills the test user (name, unit, Office, OU, phone, DN, SAM)', lkFilled === true && lkVals.unit === 'منطقه ۱' && lkVals.office === 'منطقه ۲' && lkVals.ou === 'People' && lkVals.phone === '2209' && lkVals.dn.toLowerCase().indexOf('cn=تست ای‌دی') >= 0 /* slapd lowercases DN attribute types */ && lkVals.sam === '0099887721', JSON.stringify(lkVals));
  await ev(`(function(){ var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : ''; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  const lkSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'lookup-filled user saved');
  const adUserId = (await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`)).id;
  check('V228-58b the lookup-filled user saves as a personnel record', lkSaved === true && !!adUserId, 'id=' + adUserId);
  await dismissV218Later();

  // V228-59: required fields block a new user with an empty unit (the
  // message names the field); filling the core fields saves.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '0099887751';
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'نیازمند';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  await sleep(800);
  const reqErr = await evj(`(function(){ var e = document.getElementById('userErr'); var dr = document.getElementById('userDrawer'); return JSON.stringify({ err: e ? e.textContent : '', open: dr ? dr.classList.contains('open') : false, saved: !!users.find(function(x){ return (x.nationalId||'') === '0099887751'; }) }); })()`);
  check('V228-59 required fields block a new user with an empty unit (message names «واحد», nothing saved)', reqErr.err.indexOf('واحد') >= 0 && reqErr.open === true && reqErr.saved === false, JSON.stringify(reqErr));
  await ev(`(function(){
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const reqSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887751'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'required-fields user saved after filling the core');
  check('V228-59b filling the core fields saves the new user', reqSaved === true);
  await dismissV218Later();

  // V228-60: AD miss -> toast + full manual entry still saves.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; var nid = document.getElementById('uNid'); nid.value = '0099887752'; nid.dispatchEvent(new Event('input', {bubbles: true})); document.getElementById('uAdLookupBtn').click(); return 'ok'; })()`);
  const missToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('در AD پیدا نشد') >= 0;
  }, 20000, 'AD-miss toast');
  check('V228-60 AD miss shows «در AD پیدا نشد — دستی وارد کن»', missToast === true);
  await ev(`(function(){
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'دستی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const missSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887752'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'manual user saved after AD miss');
  check('V228-60b manual entry after an AD miss still saves', missSaved === true);
  await dismissV218Later();

  // V228-61: editing a record without a DN still saves (required fields
  // are new-users-only). Every seed user HAS a DN, so first create one
  // without a DN (DN is optional), then edit that record.
  const nid61 = '00998877' + String(Date.now() % 100).padStart(2, '0');
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uFirstName').value = 'تست'; document.getElementById('uLastName').value = 'بدون‌دی‌ان';
    document.getElementById('uNid').value = '` + nid61 + `';
    document.getElementById('uUnit').value = 'منطقه ۱'; document.getElementById('uUnit').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uStatus').value = 'در حال کار'; document.getElementById('uStatus').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uEmploymentType').value = 'رسمی'; document.getElementById('uEmploymentType').dispatchEvent(new Event('change', { bubbles: true }));
    var ps = document.getElementById('uPost'); if (ps) { ps.value = ps.options[1] ? ps.options[1].value : ''; ps.dispatchEvent(new Event('change', { bubbles: true })); }
    document.getElementById('userSaveBtn').click(); return 'ok';
  })()`);
  const oldRec = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '` + nid61 + `'; }); return JSON.stringify({ id: u ? u.id : '', dn: u ? (u.adDn || '') : null }); })()`);
  await ev(`(function(){ editUser(${J(oldRec.id)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('uInternalPhone').value = '9999'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const oldSaved = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '` + nid61 + `'; }); return JSON.stringify({ phone: u ? (u.internalPhone || '') : '' }); })()`);
  check('V228-61 editing an old record without a DN still saves', oldRec.dn === '' && oldSaved.phone === '9999', JSON.stringify({ dn: oldRec.dn, phone: oldSaved.phone }));

  // V228-62: «در AD هم بساز» — with an ablagh the AD user is created; the
  // personnel record is never rolled back and every outcome is reported.
  // NIDs are run-tagged so a re-run does not collide with AD users a
  // previous run created (the test slapd persists across runs).
  const runTag = String(Date.now() % 100000).padStart(5, '0');
  const nidA = '00998' + runTag, nidB = '00999' + runTag, nidC = '00997' + runTag;
  // Case A: checkbox + ablagh -> created in AD.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nidA)};
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'ای‌دی‌دو${runTag}'; /* run-tagged: the AD cn must not collide with a previous run's user */
    document.getElementById('uUnit').value = 'منطقه ۱';
    document.getElementById('uOu').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uAdCreateChk').checked = true;
    window.prompt = function(){ return '228-AD-1'; };
    var t = document.getElementById('toast'); if (t) t.textContent = '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  await dismissV218Later();
  const adCreated = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('در AD هم ساخته شد') >= 0;
  }, 25000, 'AD creation toast');
  const lkA = await lookupAd(nidA);
  check('V228-62 create-on-add with an ablagh creates the user in AD (personnel saved too)', adCreated === true && lkA.found === true && (lkA.user || {}).dn && lkA.user.dn.toLowerCase().indexOf('ou=region1') >= 0 /* slapd lowercases DN attribute types */, JSON.stringify({ toast: adCreated, found: lkA.found, dn: (lkA.user || {}).dn }));
  await ev(`(function(){ var b = document.getElementById('v2TempHide'); if (b) b.click(); return 'ok'; })()`);
  await sleep(500);
  // Case B: checkbox + NO ablagh -> personnel saved, AD not created, clear message.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nidB)};
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'بی‌ابلاغ';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uAdCreateChk').checked = true;
    window.prompt = function(){ return ''; };
    var t = document.getElementById('toast'); if (t) t.textContent = '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  /* Read the toast BEFORE dismissV218Later(): the 'later' handler toasts
     'ابلاغ فعلاً ثبت نشد.' and would overwrite the AD message. */
  await sleep(500);
  const noAbToast = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent.indexOf('ساخت در AD انجام نشد چون شماره ابلاغ داده نشد') >= 0; })()`);
  await dismissV218Later();
  const lkB = await lookupAd(nidB);
  const savedB2 = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === ${J(nidB)}; }); return JSON.stringify({ saved: !!x }); })()`);
  check('V228-62b create-on-add without an ablagh: personnel saved, AD not created, clear message', noAbToast === true && lkB.found === false && savedB2.saved === true, JSON.stringify({ toast: noAbToast, found: lkB.found, saved: savedB2.saved }));
  // Case C: unchecked -> no AD call at all.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nidC)};
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'بدون‌تیک';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    window.__promptCalled = false;
    window.prompt = function(){ window.__promptCalled = true; return 'x'; };
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  await dismissV218Later();
  await sleep(1500);
  const noCall = await evj(`(function(){ return JSON.stringify({ called: !!window.__promptCalled }); })()`);
  const lkC = await lookupAd(nidC);
  check('V228-62c create-on-add unchecked: no AD call at all', noCall.called === false && lkC.found === false, JSON.stringify({ called: noCall.called, found: lkC.found }));
  await ev(`(function(){ delete window.prompt; return 'ok'; })()`);

  // V228-63: picking the test AD user from «انتخاب از AD» creates the
  // roster entry (username = SAM) linked to the personnel record — no duplicate.
  await openSettings('admins');
  await ev(`(function(){ document.getElementById('adminAddFromAdBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('adPickQ').value = '0099887721'; document.getElementById('adPickSearch').click(); return 'ok'; })()`);
  const pickShown = await waitFor(async () => {
    const b = await ev(`(function(){ return !!document.querySelector('[data-ad-pick="0099887721"]'); })()`);
    return b === true;
  }, 20000, 'AD picker result for the test user');
  if (pickShown) {
    await ev(`(function(){ document.querySelector('[data-ad-pick="0099887721"]').click(); return 'ok'; })()`);
  }
  const pickAdded = await waitFor(async () => {
    const e = await evj(`(function(){ var r = (admin.roster || []).find(function(x){ return x.username === '0099887721'; }); return JSON.stringify({ found: !!r, role: r ? r.roleId : '' }); })()`);
    return e.found === true;
  }, 20000, 'AD picker added the roster entry');
  const pickLink = await evj(`(function(){ var list = users.filter(function(x){ return (x.nationalId||'') === '0099887721'; }); return JSON.stringify({ n: list.length }); })()`);
  check('V228-63 AD picker adds the operator (username = SAM) linked to the personnel record, no duplicate', pickShown === true && pickAdded === true && pickLink.n === 1, JSON.stringify({ shown: pickShown, added: pickAdded, personnel: pickLink.n }));
  await ev(`(function(){ var b = document.getElementById('adPickClose'); if (b) b.click(); return 'ok'; })()`);
  await sleep(500);
  await closeSettings();

  // V228-64: AD drawer transfer — work ticket to the destination راهبر,
  // exactly one departure notice to the source راهبر, no CC to the source.
  await ev(`(function(){
    var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
    if (u) { u.ou = 'منطقه ۲'; u.unit = 'منطقه ۲'; }
    store.save();
    return 'ok';
  })()`);
  await sleep(1200);
  await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
  await sleep(1200);
  const drawerOpen = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '' }); })()`);
  await ev(`(function(){
    document.getElementById('adUpdOffice').value = 'منطقه ۱';
    document.getElementById('adUpdOu').value = 'منطقه ۱';
    document.getElementById('adUpdAblagh').value = '228-DRAWER-1';
    document.getElementById('adUpdSaveBtn').click();
    return 'ok';
  })()`);
  const drawerToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('در AD ثبت شد') >= 0;
  }, 25000, 'drawer saved toast');
  const drawerTickets = await waitFor(async () => {
    const d = await evj(`(function(){
      var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
      var work = tickets.filter(function(t){ return t.origin === 'ad-update' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
      var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
      return JSON.stringify({ work: work.length, notes: notes.length });
    })()`);
    return d.work === 1 && d.notes === 1;
  }, 20000, 'drawer tickets created');
  const dt = await evj(`(function(){
    var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
    var work = tickets.filter(function(t){ return t.origin === 'ad-update' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
    var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
    return JSON.stringify({ work: work.map(function(t){ return { assignee: t.assigneeId, cc: t.ccIds || [] }; }), notes: notes.map(function(t){ return { assignee: t.assigneeId, desc: t.desc, cc: t.ccIds || [] }; }), unit: u ? u.unit : '' });
  })()`);
  const lkAfter = await lookupAd('0099887721');
  check('V228-64 AD drawer transfer: work ticket to the destination راهبر, exactly one departure notice to the source, no CC to the source', drawerOpen.open === true && drawerToast === true && drawerTickets === true && dt.work[0] && dt.work[0].assignee === '0000000001' && (dt.work[0].cc || []).length === 0 && dt.notes[0] && dt.notes[0].assignee === '0000000002' && dt.notes[0].desc === 'تست ای‌دی از منطقه ۲ داره می‌ره به منطقه ۱' && dt.unit === 'منطقه ۱' && (lkAfter.user || {}).dn && lkAfter.user.dn.toLowerCase().indexOf('ou=region1') >= 0 /* slapd lowercases DN attribute types */, JSON.stringify({ open: drawerOpen, toast: drawerToast, dt, adDn: (lkAfter.user || {}).dn }));

  // V228-65: a drawer save with nothing changed creates no ticket.
  await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(function(){
    document.getElementById('adUpdOffice').value = 'منطقه ۱';
    document.getElementById('adUpdOu').value = 'منطقه ۱';
    document.getElementById('adUpdAblagh').value = '228-DRAWER-2';
    document.getElementById('adUpdSaveBtn').click();
    return 'ok';
  })()`);
  await sleep(2500);
  const noopTickets = await evj(`(function(){ var n = tickets.filter(function(t){ return (t.ablaghRef || '') === '228-DRAWER-2'; }).length; return JSON.stringify({ n: n }); })()`);
  check('V228-65 drawer save with no change creates no ticket', noopTickets.n === 0, JSON.stringify(noopTickets));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // V228-66: governing rule — after the drawer move, a new ticket for the
  // person routes to the operator of the NEW Office/OU, never the old one.
  const t66 = await createTicketViaUI(adUserId, 'تست مسیریابی پس از کشو');
  check('V228-66 routing after the AD drawer move: new ticket goes to the منطقه ۱ operator (not منطقه ۲)', t66 && t66.assignee === '0000000001' && t66.status === 'open', JSON.stringify(t66));

  // V228-67: governing rule, ablagh path — move the person with an ablagh
  // (unit + one access change), then a new ticket must route to the new unit.
  const mvUser = await createUserViaUI('0099887740', 'تست', 'انتقال', 'رسمی');
  check('V228-67a transfer person created', mvUser.promptShown === true && !!mvUser.id, JSON.stringify(mvUser));
  await dismissV218Later();
  const mvId = mvUser.id;
  await ev(`(function(){ openAblaghForUser(${J(mvId)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){
    document.getElementById('abNumber').value = '228-ROUTE-1';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    document.getElementById('abUnit').value = 'منطقه ۲';
    var row = document.querySelector('#ablaghAccesses .arow[data-key="a05"] .acheck');
    if (row) row.checked = true;
    return 'ok';
  })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  const abMoved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887740'; }); return JSON.stringify({ unit: x ? (x.unit || '') : '' }); })()`);
    return u.unit === 'منطقه ۲';
  }, 20000, 'ablagh moved the person to منطقه ۲');
  const abTickets = await waitFor(async () => {
    const d = await evj(`(function(){
      var u = users.find(function(y){ return (y.nationalId||'') === '0099887740'; });
      var acc = tickets.filter(function(t){ return t.origin === 'ablagh' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
      var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
      return JSON.stringify({ acc: acc.length, notes: notes.length });
    })()`);
    return d.acc === 1 && d.notes === 1;
  }, 25000, 'ablagh access ticket + notice synced to the client');
  const abT = await evj(`(function(){
    var u = users.find(function(y){ return (y.nationalId||'') === '0099887740'; });
    var acc = tickets.filter(function(t){ return t.origin === 'ablagh' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
    var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
    return JSON.stringify({ acc: acc.map(function(t){ return { key: t.accessKey, assignee: t.assigneeId, cc: t.ccIds || [] }; }), notes: notes.map(function(t){ return { assignee: t.assigneeId, desc: t.desc }; }) });
  })()`);
  check('V228-67b ablagh move: access ticket CCs the destination راهبر only; the source gets exactly one departure notice', abMoved === true && abTickets === true && abT.acc[0] && abT.acc[0].key === 'a05' && (abT.acc[0].cc || []).length === 1 && abT.acc[0].cc[0] === '0000000002' && abT.notes[0] && abT.notes[0].assignee === '0000000001' && abT.notes[0].desc === 'تست انتقال از منطقه ۱ داره می‌ره به منطقه ۲', JSON.stringify(abT));
  const t67 = await createTicketViaUI(mvId, 'تست مسیریابی ابلاغ');
  check('V228-67c routing after the ablagh move: new ticket goes to the منطقه ۲ operator', t67 && t67.assignee === '0000000002' && t67.status === 'open', JSON.stringify(t67));

  // V228-68: governing rule, manual-edit path — change Office/OU by hand
  // WITHOUT touching the unit field; routing must still follow the new Office/OU.
  const manUser = await createUserViaUI('0099887741', 'تست', 'دستی', 'رسمی');
  check('V228-68a manual-edit person created', manUser.promptShown === true && !!manUser.id, JSON.stringify(manUser));
  await dismissV218Later();
  const manId = manUser.id;
  await ev(`(function(){ editUser(${J(manId)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){
    document.getElementById('uOffice').value = 'منطقه ۲';
    document.getElementById('uOu').value = 'منطقه ۲';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const manRec = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887741'; }); return JSON.stringify({ ou: x ? (x.ou || '') : '', office: x ? (x.office || '') : '' }); })()`);
    return u.ou === 'منطقه ۲' && u.office === 'منطقه ۲';
  }, 15000, 'manual edit saved (Office/OU = منطقه ۲)');
  const manVals = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887741'; }); return JSON.stringify({ unit: x ? (x.unit || '') : '', ou: x ? (x.ou || '') : '', office: x ? (x.office || '') : '' }); })()`);
  const t68 = await createTicketViaUI(manId, 'تست مسیریابی ویرایش دستی');
  check('V228-68b routing after a manual Office/OU edit: new ticket goes to the منطقه ۲ operator even though the stored unit is still منطقه ۱', manRec === true && manVals.unit === 'منطقه ۱' && t68 && t68.assignee === '0000000002' && t68.status === 'open', JSON.stringify({ vals: manVals, ticket: t68 }));

  // V228-69: fallback — when no operator covers the unit, the ticket goes
  // to the supervisor queue (assignee "").
  const fbUser = await createUserViaUI('0099887742', 'تست', 'بی‌مسئول', 'رسمی');
  check('V228-69a fallback person created', fbUser.promptShown === true && !!fbUser.id, JSON.stringify(fbUser));
  await dismissV218Later();
  const fbId = fbUser.id;
  await ev(`(function(){
    var u = users.find(function(x){ return x.id === ${J(fbId)}; });
    if (u) { u.ou = 'واحد بی‌مسئول'; }
    store.save();
    return 'ok';
  })()`);
  await sleep(1200);
  /* Narrow every empty-scope op-level roster entry (the V228-63 AD-pick
     entry is a role-op generalist — empty scopes catch every unit, so the
     supervisor-queue fallback could never fire). */
  await ev(`(function(){ (admin.roster || []).forEach(function(r){ var role = roleById(r.roleId || 'role-op'); if (role && role.level === 'op' && (r.roleId || '') !== 'role-guest' && !(r.scopes || []).length) r.scopes = ['منطقه ۱']; }); store.save(); return 'ok'; })()`);
  await sleep(1500);
  const t69 = await createTicketViaUI(fbId, 'تست مسیریابی بدون مسئول');
  check('V228-69b no operator covers the unit: new ticket goes to the supervisor queue (assignee "", status new)', t69 && t69.assignee === '' && t69.status === 'new', JSON.stringify(t69));

'''

ANCHOR_55 = """  check('V228-55 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);"""

if 'V228-56 routing fixtures' in s:
    print('SKIP: AD block already inserted')
else:
    if s.count(ANCHOR_55) != 1:
        print('FAIL: V228-55 anchor not found/unique: %d' % s.count(ANCHOR_55))
        sys.exit(1)
    s = s.replace(ANCHOR_55, BLOCK + ANCHOR_55)
    print('OK ad-block inserted')

OLD_REQ = "const http = require('http');"
NEW_REQ = "const http = require('http');\nconst crypto = require('crypto');"
if NEW_REQ in s:
    print('SKIP: crypto require already present')
else:
    if s.count(OLD_REQ) != 1:
        print('FAIL: http require anchor: %d' % s.count(OLD_REQ))
        sys.exit(1)
    s = s.replace(OLD_REQ, NEW_REQ)
    print('OK crypto require added')

if s != orig:
    open(P, 'w', encoding='utf-8').write(s)
    print('INSERT-V228-ADTESTS OK')
else:
    print('INSERT-V228-ADTESTS: no changes')
