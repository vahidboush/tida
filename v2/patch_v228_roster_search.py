#!/usr/bin/env python3
"""v2.28 roster live search (v2.28-ROSTER-LIVE-SEARCH).

Replaces the free-text #adminNewName input in the settings admins section
with a live search over the local personnel list (users):
- type -> matching personnel shown under the box (nationalId via
  normNationalId, firstName, lastName — substring, live per keystroke);
- each row: full name + national ID + unit;
- select -> box filled with the full name, selection stored
  (window.__adminNewPerson = {id, nationalId}), add button enabled;
- no match -> hint «در لیست پرسنل نیست — اول از «کاربر تازه» اضافه‌اش کن»
  and the add button stays disabled until a person is selected.
- The add button creates the roster entry via addAdminFromPersonnel:
  username = national ID (item 29 link); the personnel record already
  exists, so ensurePersonnelForRoster never duplicates.
- «انتخاب از AD» stays as-is; v2.17-ROSTER-DROPDOWN (show the just-added
  operator) stays. The first-run intro dialog (adminIntroName + addAdmin)
  keeps free-text creation — it is the bootstrap, no personnel list
  exists yet when it runs.
Idempotent, fail-loud. Run from ~/workspace/kb-app/v2.
"""
import sys

P = 'work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s

def rep(old, new, name):
    global s
    if new in s:
        print('SKIP (already applied): ' + name)
        return
    if s.count(old) != 1:
        print('FAIL: anchor not found or not unique (%d): %s' % (s.count(old), name))
        sys.exit(1)
    s = s.replace(old, new)
    print('OK ' + name)

# 1. HTML: input -> live-search wrapper + results dropdown; add disabled.
rep(
    """      <input id="adminNewName" placeholder="نام کارشناس یا راهبر تازه" style="flex:1">
      <button class="btn" id="adminAddBtn" type="button">افزودن کارشناس و راهبر</button>""",
    """      <div style="flex:1; position:relative">
        <input id="adminNewName" placeholder="جست‌وجوی پرسنل — نام یا کد ملی" style="width:100%">
        <div id="adminNewNameResults" style="display:none; position:absolute; top:100%; right:0; left:0; z-index:30; background:var(--card); border:1px solid var(--line); border-radius:var(--radius); max-height:220px; overflow:auto; box-shadow:0 8px 24px rgba(0,0,0,.25)"></div>
      </div>
      <button class="btn" id="adminAddBtn" type="button" disabled>افزودن کارشناس و راهبر</button>""",
    'live-search-html')

# 2. addAdminFromPersonnel, right after addAdmin (before the AD section).
rep(
    """/* ---- add an operator picked from AD (v2.13-AD-ROSTER) ---- */""",
    """/* ---- add an operator picked from the personnel list (v2.28-ROSTER-LIVE-SEARCH) ---- */
// Username = national ID; the personnel record already exists (item 29),
// so ensurePersonnelForRoster finds it and never duplicates. Temp password
// flow is the same as addAdmin (random, shown once).
async function addAdminFromPersonnel(u) {
  const nid = normNationalId(u.nationalId || '');
  const name = ((u.firstName || '') + ' ' + (u.lastName || '')).trim();
  if (!nid || nid.length !== 10) return { ok: false, error: 'کد ملی این پرسنل معتبر نیست.' };
  if (!name) return { ok: false, error: 'نام پرسنل خالی است.' };
  if (admin.roster.some(r => (r.username || '') === nid)) return { ok: false, error: '«' + nid + '» قبلاً در لیست کارشناسان و راهبرها است.' };
  if (admin.roster.some(r => r.name === name)) return { ok: false, error: 'این نام قبلاً ثبت شده است.' };
  const salt = randHex(16);
  const tempPw = v2GenTempPassword();
  const hash = await sha256Hex(salt + '\\n' + tempPw);
  const entry = { id: randHex(8), name, salt, hash, mustChange: true, username: nid, roleId: 'role-op', scopes: [] }; /* v2.28-ROSTER-LIVE-SEARCH: username = national ID, linked to the personnel record */
  let pushed = false;
  if (store.online && store.serverUrl && admin.token) {
    try {
      const r = await store._fetch('/api/admin/roster/add', { method: 'POST', body: JSON.stringify({ token: admin.token, entry, pwLen: [...tempPw].length }) }, 4000);
      if (r.ok) { const d = await r.json(); if (d.rosterVersion > admin.rosterVersion) admin.rosterVersion = d.rosterVersion; /*v2.12-ROSTER-SYNC: never let a stale (older) push response rewind the local version*/ pushed = true; }
    } catch (e) { /* v2.12-ROSTER-SYNC: offline now — kept local only, warned below (was: silent) */ }
  }
  admin.roster.push(entry);
  if (!pushed) { admin.rosterVersion++; admin.markRosterLocalOnly(entry.id); /*v2.12-ROSTER-SYNC: local-only until a supervisor sync pushes it*/ }
  admin.saveLocal();
  ensurePersonnelForRoster(entry); /* v2.28-ITEM29: finds the existing record, never duplicates */
  logChange('add', 'roster', 'راهبر «' + name + '»', 'اضافه شد • نام کاربری: ' + nid + ' • نقش: راهبر' + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'), { recordId: entry.id });
  refreshAdminSettings();
  v2ShowTempOnce('رمز موقت راهبر «' + name + '»', tempPw, pushed ? '' : 'روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.'); /*v2.12-ROSTER-SYNC: warn inside the dialog instead of a silent success*/
  return { ok: true, entry, pushed };
}

/* ---- add an operator picked from AD (v2.13-AD-ROSTER) ---- */""",
    'addAdminFromPersonnel')

# 3. Live-search renderer + wiring, right before the adminAddBtn onclick.
rep(
    """document.getElementById('adminAddBtn').onclick = async () => {
  const input = document.getElementById('adminNewName');
  const name = input ? input.value : '';
  requireAdmin('افزودن کارشناس و راهبر', async () => {
    const r = await addAdmin(name);
    if (!r.ok) { toast(r.error); return; }
    if (input) input.value = '';
    /*v2.12-ROSTER-SYNC: the old toast claimed the temp password was 1234 (it is random, shown once in the dialog) and stayed silent when the server push failed. */
    toast(r.pushed ? '«' + name.trim() + '» اضافه شد و روی سرور ثبت شد.' : '«' + name.trim() + '» اضافه شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');
    if (r.entry) { window.__rosterPickId = r.entry.id; refreshAdminSettings(); } /* v2.17-ROSTER-DROPDOWN: show the operator just added */
  }, 'sup');
};""",
    """/* ---- live search over personnel for the new-operator name (v2.28-ROSTER-LIVE-SEARCH) ---- */
// The supervisor picks an EXISTING personnel record (name or national ID);
// the roster entry is then created with username = national ID, linked to
// that record (item 29). Free-text roster creation is gone from settings.
// window.__adminNewPerson = {id, nationalId} | null.
function renderAdminNewNameResults() {
  const input = document.getElementById('adminNewName');
  const box = document.getElementById('adminNewNameResults');
  const btn = document.getElementById('adminAddBtn');
  if (!input || !box) return;
  const q = (input.value || '').trim();
  window.__adminNewPerson = null;
  if (btn) btn.disabled = true;
  if (!q) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const nq = normNationalId(q);
  const list = (typeof users !== 'undefined' ? users : []);
  const matches = list.filter(u => {
    const nid = normNationalId(u.nationalId || '');
    if (nq && nid.indexOf(nq) >= 0) return true;
    const full = ((u.firstName || '') + ' ' + (u.lastName || '')).trim();
    return (u.firstName || '').indexOf(q) >= 0 || (u.lastName || '').indexOf(q) >= 0 || full.indexOf(q) >= 0;
  }).slice(0, 8);
  if (!matches.length) {
    box.innerHTML = '<div class="meta" style="padding:8px 10px">در لیست پرسنل نیست — اول از «کاربر تازه» اضافه‌اش کن</div>';
    box.style.display = '';
    return;
  }
  box.innerHTML = matches.map(u => {
    const full = esc(((u.firstName || '') + ' ' + (u.lastName || '')).trim());
    return '<div class="row" data-person-pick="' + esc(u.id) + '" style="align-items:center; padding:6px 10px; cursor:pointer"><div style="flex:1"><b>' + full + '</b> <span class="meta" dir="ltr">' + esc(normNationalId(u.nationalId || '')) + '</span> <span class="meta">' + esc(u.unit || '') + '</span></div></div>';
  }).join('');
  box.style.display = '';
  box.querySelectorAll('[data-person-pick]').forEach(row => {
    row.addEventListener('mousedown', ev2 => {
      ev2.preventDefault();
      const u = list.find(x => x.id === row.dataset.personPick);
      if (!u) return;
      input.value = ((u.firstName || '') + ' ' + (u.lastName || '')).trim();
      window.__adminNewPerson = { id: u.id, nationalId: normNationalId(u.nationalId || '') };
      box.style.display = 'none'; box.innerHTML = '';
      if (btn) btn.disabled = false;
    });
  });
}
document.getElementById('adminNewName').addEventListener('input', renderAdminNewNameResults);
document.getElementById('adminNewName').addEventListener('blur', () => { setTimeout(() => { const box = document.getElementById('adminNewNameResults'); if (box) box.style.display = 'none'; }, 200); });
document.getElementById('adminAddBtn').onclick = async () => {
  const input = document.getElementById('adminNewName');
  const sel = window.__adminNewPerson || null;
  if (!sel) { toast('اول از لیست پرسنل یک نفر را انتخاب کن.'); return; }
  const person = (typeof users !== 'undefined' ? users : []).find(x => x.id === sel.id);
  if (!person) { toast('پرسنل انتخاب‌شده پیدا نشد.'); return; }
  const pname = ((person.firstName || '') + ' ' + (person.lastName || '')).trim();
  requireAdmin('افزودن کارشناس و راهبر', async () => {
    const r = await addAdminFromPersonnel(person);
    if (!r.ok) { toast(r.error); return; }
    if (input) input.value = '';
    window.__adminNewPerson = null;
    const btn = document.getElementById('adminAddBtn'); if (btn) btn.disabled = true;
    const box = document.getElementById('adminNewNameResults'); if (box) { box.style.display = 'none'; box.innerHTML = ''; }
    /*v2.12-ROSTER-SYNC: the old toast claimed the temp password was 1234 (it is random, shown once in the dialog) and stayed silent when the server push failed. */
    toast(r.pushed ? '«' + pname + '» اضافه شد و روی سرور ثبت شد.' : '«' + pname + '» اضافه شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');
    if (r.entry) { window.__rosterPickId = r.entry.id; refreshAdminSettings(); } /* v2.17-ROSTER-DROPDOWN: show the operator just added */
  }, 'sup');
};""",
    'live-search-wiring')

if s != orig:
    open(P, 'w', encoding='utf-8').write(s)
    print('PATCH-V228-ROSTER-SEARCH OK')
else:
    print('PATCH-V228-ROSTER-SEARCH: no changes (already applied)')
