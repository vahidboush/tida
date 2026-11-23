#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 — scope fix 2: «من کجام» options must follow the logged-in
role's coverage (they were built once at boot, before login, so an operator
saw all 28 units and could pick one outside their coverage — a scope leak).
- renderMyUnitSelect clamps myUnit to the covered set.
- The login-gate unlock/lock wrappers rebuild the select on every transition.
Patches template-v2.html only. Asserts before writing.
Run: python3 apply-patches-scope2.py
"""
P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()

def rep(old, new, n=1, label=''):
    global s
    c = s.count(old)
    assert c == n, f'{label}: expected {n}, found {c}: {old[:90]!r}'
    s = s.replace(old, new)

# F1: clamp myUnit to the covered set inside renderMyUnitSelect
rep("""function renderMyUnitSelect() {
  const sel = document.getElementById('myUnitSel');
  if (!sel) return;""",
"""function renderMyUnitSelect() {
  const sel = document.getElementById('myUnitSel');
  if (!sel) return;
  if (scopeActive() && myUnit && scopeUnits().indexOf(myUnit) < 0) { myUnit = ''; try { localStorage.setItem(KEY_MU, ''); } catch (e) {} } /*VISUAL-FIX-v2.1: a place outside my coverage can never stay selected — the select only ever offers covered units */""", label='F1 clamp')

# F2: rebuild the select on unlock (options follow the logged-in role)
rep("""      admin.unlock = function (level, actorName, token, opts) {
        _unlock(level, actorName, token, opts);
        document.body.classList.remove('v2-locked');
        try { renderAll(); } catch (e) {}""",
"""      admin.unlock = function (level, actorName, token, opts) {
        _unlock(level, actorName, token, opts);
        document.body.classList.remove('v2-locked');
        try { renderMyUnitSelect(); } catch (e) {} /*VISUAL-FIX-v2.1: «من کجام» options follow the logged-in role's coverage */
        try { renderAll(); } catch (e) {}""", label='F2 unlock rebuild')

# F3: rebuild the select on lock (back to the logged-out state)
rep("""      admin.lock = function () {
        _lock();
        document.body.classList.add('v2-locked');""",
"""      admin.lock = function () {
        _lock();
        document.body.classList.add('v2-locked');
        try { renderMyUnitSelect(); } catch (e) {} /*VISUAL-FIX-v2.1: «من کجام» options follow the logged-in role's coverage */""", label='F3 lock rebuild')

open(P, 'w', encoding='utf-8').write(s)
print('OK — scope fix 2 applied')
