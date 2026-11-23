#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 — §14 header login/logout: replace the ambiguous
«سرپرست — قفل» badge + sidebar «ورود» button with a state-aware header
user box (name + real role + «خروج» with confirm; «ورود» only when logged out).
Patches template-v2.html only. Asserts before writing.
Run: python3 apply-patches-header.py
"""
import re

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()

def rep(old, new, n=1, label=''):
    global s
    c = s.count(old)
    assert c == n, f'{label}: expected {n}, found {c}: {old[:90]!r}'
    s = s.replace(old, new)

# --- H1: CSS for the header user box ---
rep(""".admin-badge:hover { filter: brightness(.92); }""",
""".admin-badge:hover { filter: brightness(.92); }
/*VISUAL-FIX-v2.1 (§14): header user box — name + real role + state-aware خروج/ورود */
.head-user { display: flex; align-items: center; gap: 8px; font-size: 13px; white-space: nowrap; }
.head-user .hu-name { font-weight: 700; }
.head-user .hu-role { opacity: .75; }""", label='H1 css')

# --- H2: replace the #adminBadge button with head user box + login button ---
m = re.search(r'  <button class="admin-badge" id="adminBadge"[^>]*>.*?</button>\n', s, re.S)
assert m, 'H2: adminBadge button not found'
s = s[:m.start()] + ('  <div class="head-user" id="headUserBox" style="display:none"><span class="hu-name" id="headUserName"></span><span class="hu-role" id="headUserRole"></span><button class="hbtn" id="headLogoutBtn" type="button" title="خروج از نشست">خروج</button></div>\n'
                  '  <button class="hbtn" id="headLoginBtn" type="button" style="display:none">ورود</button>\n') + s[m.end():]

# --- H3: remove the sidebar #navLoginBtn <li> entirely ---
lines = s.split('\n')
kept = [ln for ln in lines if 'id="navLoginBtn"' not in ln]
assert len(lines) - len(kept) == 1, f'H3: expected 1 navLoginBtn line, removed {len(lines) - len(kept)}'
s = '\n'.join(kept)

# --- H4: remove the old sidebar login/logout handler in initMyTasks ---
rep("""  const lb = document.getElementById('navLoginBtn');
  if (lb) lb.onclick = () => {
    if (admin.level !== 'none') { admin.lock(); toast('خارج شدید.'); return; }
    openLoginDialog('ورود', null, 'op');
  };
""", "", label='H4 initMyTasks handler')

# --- H5: remove the old #adminBadge onclick (element is gone) ---
rep("""document.getElementById('adminBadge').onclick = () => { admin.lock(); toast('قفل شد.'); };
""", "", label='H5 adminBadge onclick')

# --- H6: showBadge becomes a thin wrapper over updateHeadUser ---
rep("""  showBadge() {
    const b = document.getElementById('adminBadge');
    if (!b) return;
    if (this.level === 'sup') { b.style.display = ''; b.textContent = 'سرپرست — قفل'; }
    else if (this.level === 'op') { b.style.display = ''; b.textContent = 'راهبر — قفل'; }
    else b.style.display = 'none';
  },""",
"""  showBadge() {
    updateHeadUser(); /*VISUAL-FIX-v2.1 (§14): the ambiguous «سرپرست — قفل» badge is gone — the header now shows name + real role + خروج/ورود */
  },""", label='H6 showBadge')

# --- H7: define updateHeadUser right after getRole ---
rep("""function getRole() { if (admin.level !== 'none' && admin.roleName) return admin.roleName; try { return sessionStorage.getItem('kb-supervisor-v3') ? 'سرپرست' : 'راهبر'; } catch (e) { return 'راهبر'; } } /*UNIFIED-v1: prefer the logged-in role */""",
"""function getRole() { if (admin.level !== 'none' && admin.roleName) return admin.roleName; try { return sessionStorage.getItem('kb-supervisor-v3') ? 'سرپرست' : 'راهبر'; } catch (e) { return 'راهبر'; } } /*UNIFIED-v1: prefer the logged-in role */
function updateHeadUser() { /*VISUAL-FIX-v2.1 (§14): state-aware header — name + real role + «خروج» when logged in, «ورود» only when logged out */
  const box = document.getElementById('headUserBox');
  const loginBtn = document.getElementById('headLoginBtn');
  if (!box || !loginBtn) return;
  const out = document.getElementById('headLogoutBtn');
  if (out && !out._wired) { out._wired = true; out.onclick = () => { if (confirm('از نشست خارج شوی؟')) { admin.lock(); toast('خارج شدید.'); } }; }
  if (!loginBtn._wired) { loginBtn._wired = true; loginBtn.onclick = () => openLoginDialog('ورود', null, 'op'); }
  const logged = admin.level && admin.level !== 'none';
  box.style.display = logged ? '' : 'none';
  loginBtn.style.display = logged ? 'none' : '';
  if (logged) {
    document.getElementById('headUserName').textContent = getActor();
    document.getElementById('headUserRole').textContent = ' — ' + getRole();
  }
}""", label='H7 updateHeadUser def')

# --- H8: self-heal the header box from updateSupLogNav (runs every second + on showView/renderAll) ---
m = re.search(r'function updateSupLogNav\(\) \{\n', s)
assert m, 'H8: updateSupLogNav not found'
s = s[:m.end()] + "  updateHeadUser(); /*VISUAL-FIX-v2.1 (§14): keep the header login/logout state in sync */\n" + s[m.end():]

open(P, 'w', encoding='utf-8').write(s)
print('OK — all header patches applied')
