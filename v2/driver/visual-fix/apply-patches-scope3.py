#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 — scope fix 3: «من کجام» is per person.
Bug found by the scope-verify driver: myUnit persisted in one shared
localStorage key, so a supervisor logging in after an operator inherited the
operator's place filter (dashboard attention bar went 0). Fix: store per
actor (KEY_MU + ':' + actor), reload on unlock, clear in-memory on lock.
"""
P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()

def rep(old, new, n=1, label=''):
    global s
    c = s.count(old)
    assert c == n, f'{label}: expected {n}, found {c}: {old[:90]!r}'
    s = s.replace(old, new)

# G1: per-actor key + reload helper (getActor reads localStorage only, safe at boot)
rep("""function loadMyUnit() { try { return localStorage.getItem(KEY_MU) || ''; } catch (e) { return ''; } }""",
"""function loadMyUnit() { try { return localStorage.getItem(KEY_MU) || ''; } catch (e) { return ''; } }
function myUnitKey() { return KEY_MU + ':' + getActor(); } /*VISUAL-FIX-v2.1: «من کجام» is per person — one user's place never leaks into the next login on a shared machine */
function saveMyUnit() { try { localStorage.setItem(myUnitKey(), myUnit); } catch (e) {} }
function reloadMyUnit() { try { myUnit = localStorage.getItem(myUnitKey()) || ''; } catch (e) { myUnit = ''; } }""", label='G1 helpers')

# G2: clamp + change handler save through saveMyUnit (per-actor key)
rep("""if (scopeActive() && myUnit && scopeUnits().indexOf(myUnit) < 0) { myUnit = ''; try { localStorage.setItem(KEY_MU, ''); } catch (e) {} }""",
    """if (scopeActive() && myUnit && scopeUnits().indexOf(myUnit) < 0) { myUnit = ''; saveMyUnit(); }""", label='G2 clamp save')
rep("""    try { localStorage.setItem(KEY_MU, myUnit); } catch (e) {}""",
    """    saveMyUnit();""", label='G3 change-handler save')

# G4: unlock wrapper — reload myUnit for the new actor, then rebuild the select
rep("""        try { renderMyUnitSelect(); } catch (e) {} /*VISUAL-FIX-v2.1: «من کجام» options follow the logged-in role's coverage */
        try { renderAll(); } catch (e) {}""",
"""        try { reloadMyUnit(); renderMyUnitSelect(); } catch (e) {} /*VISUAL-FIX-v2.1: «من کجام» options follow the logged-in role's coverage; the place itself is per person */
        try { renderAll(); } catch (e) {}""", label='G4 unlock reload')

# G5: lock wrapper — clear the in-memory place so nothing leaks to the next session
rep("""      admin.lock = function () {
        _lock();
        document.body.classList.add('v2-locked');
        try { renderMyUnitSelect(); } catch (e) {} /*VISUAL-FIX-v2.1: «من کجام» options follow the logged-in role's coverage */""",
"""      admin.lock = function () {
        _lock();
        document.body.classList.add('v2-locked');
        myUnit = ''; /*VISUAL-FIX-v2.1: the place is per person and per session — the next login reloads its own */
        try { renderMyUnitSelect(); } catch (e) {} /*VISUAL-FIX-v2.1: «من کجام» options follow the logged-in role's coverage */""", label='G5 lock clear')

open(P, 'w', encoding='utf-8').write(s)
print('OK — scope fix 3 (per-actor myUnit) applied')
