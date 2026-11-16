#!/usr/bin/env python3
# PATCH-V228-AD-LOCK: client side of the AD safety lock.
# Server-side gate first (403); the client disables/greys every AD-write
# button with a lock note while locked, hides «در AD هم بساز», and refuses
# AD writes in adCall before fetching. Unlock is supervisor-only, only after
# the connection test passes, with a confirm dialog listing the consequences.
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:70]}'
    t = t.replace(old, new)

# R1 header lock button (sup-only, next to logout)
rep('<button class="hbtn" id="headLogoutBtn" type="button" title="خروج از نشست">خروج</button></div>',
    '<button class="hbtn" id="headLogoutBtn" type="button" title="خروج از نشست">خروج</button><button class="hbtn" id="adLockHeadBtn" type="button" title="قفل ایمنی AD" style="display:none">AD: قفل</button></div>', 1, 'R1')

# R2 wire + show the header button in updateHeadUser (sup-only, logged in)
rep("  if (!loginBtn._wired) { loginBtn._wired = true; loginBtn.onclick = () => openLoginDialog('ورود', null, 'op'); }",
    "  const logged = admin.level && admin.level !== 'none';\n  const _lk = document.getElementById('adLockHeadBtn'); if (_lk) { if (!_lk._wired) { _lk._wired = true; _lk.onclick = () => adLockFlow(); } _lk.style.display = (logged && pencilIsSup()) ? '' : 'none'; }", 1, 'R2')  # AFTER const logged — the pre-logged placement threw a TDZ ReferenceError at boot

# R3 helpers + adCall pre-check (after adCall)
rep("""async function adCall(path, body) {
  if (!store.online || !store.serverUrl) throw new Error('برای کار با AD باید به سرور وصل باشی (سرور در دسترس نیست).');""",
    """const AD_WRITE_PATHS = ['/api/ad/user/create', '/api/ad/user/update', '/api/ad/user/reset-password', '/api/ad/user/set-enabled', '/api/ad/user/unlock', '/api/ad/user/group-add', '/api/ad/user/group-remove', '/api/ad/users/batch']; /*v2.28-AD-SAFETY-LOCK: every AD write goes through adCall or the server 403 — reads stay open */
function adWritesLocked() { return !!(adStatusCache && adStatusCache.safetyLock); } /* status unknown (offline / not loaded yet) means the server is the enforcement — the buttons stay as they are */
function adApplyLockUI() {
  const locked = adWritesLocked();
  document.querySelectorAll('[data-ad-write]').forEach(b => { b.disabled = locked; if (locked) { if (!b.dataset.title0) b.dataset.title0 = b.title || ''; b.title = 'AD در حالت فقط‌خواندنی است — اول قفل را باز کن.'; } else if (b.dataset.title0 !== undefined) b.title = b.dataset.title0; });
  const hb = document.getElementById('adLockHeadBtn');
  if (hb) { hb.textContent = locked ? 'AD: قفل' : 'AD: باز'; hb.title = locked ? 'قفل ایمنی AD روشن است — برای بازکردن بزن' : 'قفل ایمنی AD باز است — برای قفل‌کردن بزن'; }
  const lb = document.getElementById('adLockBtn');
  if (lb) lb.textContent = locked ? 'بازکردن قفل ایمنی AD' : 'قفل‌کردن AD';
  const ln = document.getElementById('adLockNote');
  if (ln) ln.textContent = locked ? 'قفل ایمنی AD روشن است: هیچ نوشتن در AD انجام نمی‌شود (ساخت کاربر، تغییر OU و Office، ریست رمز، فعال/غیرفعال، آنلاک، عملیات دسته‌ای). خواندن‌ها بازند.' : 'قفل ایمنی AD باز است: نوشتن در AD فعال است. با تغییر تنظیمات اتصال AD یا نسخه تازه اپ، قفل خودکار برمی‌گردد.';
  const cw = document.getElementById('uAdCreateWrap');
  if (cw) cw.style.display = (pencilIsSup() && !locked) ? '' : 'none';
}
async function adSetLock(locked) {
  await adCall('/api/ad/safety-lock', { locked });
  await adRefreshStatus();
  adApplyLockUI();
  renderAdSettings();
  toast(locked ? 'قفل ایمنی AD روشن شد.' : 'قفل ایمنی AD باز شد.');
}
async function adLockFlow() {
  if (!pencilIsSup()) { toast('فقط سرپرست.'); return; }
  if (adWritesLocked()) {
    let ok = false;
    try { const tt = await adCall('/api/ad/test', {}); ok = !!tt.ok; } catch (e) { ok = false; }
    if (!ok) { toast('اول اتصال AD را درست کن؛ تست اتصال ناموفق است.'); return; }
    if (!confirm('تایید نهایی — بازکردن قفل ایمنی AD:\\n• نوشتن در AD فعال می‌شود: ساخت کاربر، تغییر OU و Office، ریست رمز، فعال/غیرفعال‌کردن، بازکردن قفل حساب و عملیات دسته‌ای.\\n• هر تغییر مستقیم در AD واقعی اعمال می‌شود.\\n• با تغییر تنظیمات اتصال AD یا نسخه تازه اپ، قفل خودکار برمی‌گردد.\\nباز شود؟')) return;
    await adSetLock(false);
  } else {
    if (!confirm('قفل ایمنی AD دوباره روشن شود؟ نوشتن در AD متوقف می‌شود.')) return;
    await adSetLock(true);
  }
}
async function adCall(path, body) {
  if (!store.online || !store.serverUrl) throw new Error('برای کار با AD باید به سرور وصل باشی (سرور در دسترس نیست).');
  if (AD_WRITE_PATHS.indexOf(path) >= 0 && adWritesLocked()) throw new Error('AD در حالت فقط‌خواندنی است — اول قفل را باز کن.');""", 1, 'R3')

# R4 adRefreshStatus refreshes the lock UI too
rep("    adStatusCache = j;\n    if (chip) chip.textContent = j.configured ? 'AD: پیکربندی شده (' + j.host + ')' : 'AD: پیکربندی نشده';",
    "    adStatusCache = j;\n    adApplyLockUI();\n    if (chip) chip.textContent = j.configured ? 'AD: پیکربندی شده (' + j.host + ')' : 'AD: پیکربندی نشده';", 1, 'R4a')
rep("  } catch (e) {\n    adStatusCache = null;\n    if (chip) chip.textContent = 'AD: در دسترس نیست';\n    return null;",
    "  } catch (e) {\n    adStatusCache = null;\n    adApplyLockUI();\n    if (chip) chip.textContent = 'AD: در دسترس نیست';\n    return null;", 1, 'R4b')

# R5 lock box at the top of the AD settings + wiring
rep("  box.innerHTML = '<div class=\"form-grid\">'",
    "  box.innerHTML = '<div style=\"border:1px solid var(--line);border-radius:var(--radius);padding:10px;margin-bottom:10px\"><h4 style=\"margin:0 0 4px\">قفل ایمنی AD</h4><p class=\"hint\" id=\"adLockNote\"></p><button class=\"btn\" id=\"adLockBtn\" type=\"button\">بازکردن قفل ایمنی AD</button></div>'\n    + '<div class=\"form-grid\">'", 1, 'R5a')
rep("  document.getElementById('adTestBtn').onclick = () => requireAdmin('آزمایش AD', adTestConnection, 'sup');",
    "  document.getElementById('adTestBtn').onclick = () => requireAdmin('آزمایش AD', adTestConnection, 'sup');\n  const _lkb = document.getElementById('adLockBtn'); if (_lkb) _lkb.onclick = () => adLockFlow();\n  adApplyLockUI();", 1, 'R5b')

# R6 user-detail AD card: write buttons carry data-ad-write
rep("    + '<button class=\"btn ghost btn-sm\" id=\"adUpdateBtn\" type=\"button\">تغییر Office و OU در AD</button>'",
    "    + '<button class=\"btn ghost btn-sm\" id=\"adUpdateBtn\" type=\"button\" data-ad-write>تغییر Office و OU در AD</button>'", 1, 'R6a')
rep("    + '<button class=\"btn ghost btn-sm\" id=\"adResetBtn\" type=\"button\">ریست رمز</button></div>';",
    "    + '<button class=\"btn ghost btn-sm\" id=\"adResetBtn\" type=\"button\" data-ad-write>ریست رمز</button></div>';", 1, 'R6b')

# R7 bindAdCard applies the lock UI after wiring
rep("  const rst = document.getElementById('adResetBtn');\n  if (rst) rst.onclick = () => requireAdmin('ریست رمز AD', () => adResetForUser(u), 'op');\n}",
    "  const rst = document.getElementById('adResetBtn');\n  if (rst) rst.onclick = () => requireAdmin('ریست رمز AD', () => adResetForUser(u), 'op');\n  adApplyLockUI();\n}", 1, 'R7')

# R8 AD management panel: create/batch buttons + row write buttons
rep('<button class="btn btn-sm" id="v2AdCreate" type="button">ساخت کاربر در AD</button>',
    '<button class="btn btn-sm" id="v2AdCreate" type="button" data-ad-write>ساخت کاربر در AD</button>', 1, 'R8a')
rep('<button class="btn btn-sm" id="v2AdBatchGo" type="button">اجرای دسته‌ای</button>',
    '<button class="btn btn-sm" id="v2AdBatchGo" type="button" data-ad-write>اجرای دسته‌ای</button>', 1, 'R8b')
rep("data-v2ad=\"toggle\" data-dn=", "data-v2ad=\"toggle\" data-ad-write data-dn=", 1, 'R8c1')
rep("data-v2ad=\"unlock\" data-dn=", "data-v2ad=\"unlock\" data-ad-write data-dn=", 1, 'R8c2')
rep("data-v2ad=\"reset\" data-dn=", "data-v2ad=\"reset\" data-ad-write data-dn=", 1, 'R8c3')
rep("      if (d.ok) renderAdUsers(d.users || []);",
    "      if (d.ok) { renderAdUsers(d.users || []); adApplyLockUI(); }", 1, 'R8d')
rep("""      else msg('ناموفق: ' + adErr(d) + adHint(d));
    } catch (e) { msg('سرور در دسترس نیست.'); }
  };
};

/* --- desktop download link in the sidebar (web mode only) --- */""",
    """      else msg('ناموفق: ' + adErr(d) + adHint(d));
    } catch (e) { msg('سرور در دسترس نیست.'); }
  };
  adApplyLockUI();
};

/* --- desktop download link in the sidebar (web mode only) --- */""", 1, 'R8e')

# R9 drawer save button carries data-ad-write
rep('    <button class="btn accent" id="adUpdSaveBtn">ثبت در AD</button>',
    '    <button class="btn accent" id="adUpdSaveBtn" data-ad-write>ثبت در AD</button>', 1, 'R9')

# R10 saveAdUpdate refuses while locked (defense in depth; adCall also refuses)
rep("""async function saveAdUpdate() {
  const u = users.find(x => x.id === adUpdatingUserId);""",
    """async function saveAdUpdate() {
  if (adWritesLocked()) { const e0 = document.getElementById('adUpdErr'); if (e0) e0.textContent = 'AD در حالت فقط‌خواندنی است — اول قفل را باز کن.'; toast('AD در حالت فقط‌خواندنی است.'); return; }
  const u = users.find(x => x.id === adUpdatingUserId);""", 1, 'R10')

# R11 «در AD هم بساز» hides while locked
rep("const _uacw = document.getElementById('uAdCreateWrap'); if (_uacw) _uacw.style.display = pencilIsSup() ? '' : 'none';",
    "const _uacw = document.getElementById('uAdCreateWrap'); if (_uacw) _uacw.style.display = (pencilIsSup() && !adWritesLocked()) ? '' : 'none';", 1, 'R11')

open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-AD-LOCK OK')
