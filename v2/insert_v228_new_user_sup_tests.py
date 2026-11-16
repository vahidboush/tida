# insert_v228_new_user_sup_tests.py — V228-70..75 (new user = supervisor only)
# Anchor: the v2.28-ACTOR-USER-LABEL comment before V228-90. Idempotent.
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
ANCHOR = "  // v2.28-ACTOR-USER-LABEL: history actor column header «راهبر» -> «کاربر»."
assert t.count(ANCHOR) == 1, f'anchor count {t.count(ANCHOR)}'
assert 'V228-70' not in t, 'already inserted'
BLOCK = r'''
  // ---- v2.28-NEW-USER-SUP-ONLY: V228-70..75 ----
  const op70 = await loginAs('2442925281', '1234', 'op');
  const opTok70 = op70.token || '';
  // V228-70: as a راهبر the «کاربر تازه» button is hidden in the users view.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const addBtn70 = await evj(`(function(){ const b = document.getElementById('userAddBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  check('V228-70 as a راهبر the «کاربر تازه» button is hidden', addBtn70 === 'none', 'display=' + addBtn70);
  // V228-71: as a راهبر no «＋ کاربر تازه…» quick-add option exists in user pickers.
  const qa71 = await evj(`(function(){ const h = userOptionsHtml('', { quickAdd: true }); const hasNew = h.indexOf('__new__') >= 0; return JSON.stringify({ hasNew }); })()`);
  const q71 = qa71; /* evj already parsed */
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const pick71 = await evj(`(function(){ const s = document.getElementById('tRequester'); if (!s) return 'missing'; const opts = Array.prototype.map.call(s.options, o => o.value); return JSON.stringify({ hasNew: opts.indexOf('__new__') >= 0 }); })()`);
  const p71 = pick71; /* evj already parsed */
  await ev(`closeDrawers()`);
  check('V228-71 as a راهبر the quick-add «کاربر تازه…» option is absent from user pickers', q71.hasNew === false && p71.hasNew === false, JSON.stringify({ q71, p71 }));
  // V228-72: a راهبر's direct /api/records create attempt is refused (403 forbidden-record).
  const cr72 = await api('/api/records', opTok70, { token: opTok70, records: [{ collection: 'users', id: 'U-228-OP-NEW', data: { id: 'U-228-OP-NEW', firstName: 'قاچاق', lastName: 'شده', nationalId: '0099887730', unit: 'منطقه ۱', status: 'در حال کار', employmentType: 'رسمی' }, baseVersion: 0 }] });
  check('V228-72 a راهبر cannot create a user via /api/records (403 forbidden-record)', cr72.status === 403 && JSON.stringify(cr72.body).indexOf('forbidden-record') >= 0, cr72.status + ' ' + JSON.stringify(cr72.body));
  // V228-73: a راهبر's whole-state POST smuggling a new user is sanitized — the user never lands.
  const stOp73 = (await api('/api/state', opTok70)).body || {};
  const ver73 = stOp73.version;
  const post73 = await api('/api/state', opTok70, Object.assign({ token: opTok70, baseVersion: ver73 }, stOp73, { users: (stOp73.users || []).concat([{ id: 'U-228-OP-NEW2', firstName: 'قاچاق', lastName: 'شده', nationalId: '0099887731', unit: 'منطقه ۱', status: 'در حال کار', employmentType: 'رسمی' }]) }));
  const stSup73 = (await api('/api/state', supTok)).body || {};
  const landed73 = (stSup73.users || []).some(u => u.id === 'U-228-OP-NEW2' || u.nationalId === '0099887731');
  check('V228-73 a راهبر whole-state POST with a new user is sanitized (200, user never lands on the server)',
    typeof ver73 === 'number' && post73.status === 200 && landed73 === false,
    JSON.stringify({ ver73, post73: post73.status + ' ' + JSON.stringify(post73.body || {}).slice(0, 200), landed73 }));
  // V228-74: as supervisor the button is visible and the quick-add option exists.
  const sup74 = await loginAs('supervisor', '1234', 'sup');
  const supTok74 = sup74.token || '';
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const addBtn74 = await evj(`(function(){ const b = document.getElementById('userAddBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  const qa74 = await evj(`(function(){ const h = userOptionsHtml('', { quickAdd: true }); return h.indexOf('__new__') >= 0 ? 'yes' : 'no'; })()`);
  check('V228-74 as supervisor the «کاربر تازه» button is visible and the quick-add option exists', addBtn74 !== 'none' && addBtn74 !== 'missing' && qa74 === 'yes', 'display=' + addBtn74 + ' quickAdd=' + qa74);
  // V228-75: as supervisor creating a user via the UI works.
  const nid75 = '00998877' + String(Date.now() % 100).padStart(2, '0');
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(600);
  await evj(`(async function(){
    const set = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('uFirstName', 'تست سرپرست'); set('uLastName', 'سازنده'); set('uNid', ${JSON.stringify(nid75)});
    document.getElementById('uUnit').value = 'منطقه ۱'; document.getElementById('uUnit').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uStatus').value = 'در حال کار'; document.getElementById('uStatus').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uEmploymentType').value = 'رسمی'; document.getElementById('uEmploymentType').dispatchEvent(new Event('change', { bubbles: true }));
    const ps = document.getElementById('uPost'); if (ps) { ps.value = ps.options[1] ? ps.options[1].value : ''; ps.dispatchEvent(new Event('change', { bubbles: true })); }
    return 'ok';
  })()`);
  await sleep(300);
  await ev(`(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const created75 = await evj(`(function(){ const u = users.find(x => x.nationalId === ${JSON.stringify(nid75)}); return JSON.stringify(u ? { id: u.id, name: userFullName(u) } : null); })()`);
  const stSup75 = (await api('/api/state', supTok74)).body || {};
  const landed75 = (stSup75.users || []).some(u => u.nationalId === nid75);
  check('V228-75 as supervisor creating a user via the UI works (page + server)', created75 !== 'null' && landed75 === true, JSON.stringify({ created75, landed75 }));
'''
t = t.replace(ANCHOR, BLOCK + '\n' + ANCHOR)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-NEW-USER-SUP-TESTS OK')
