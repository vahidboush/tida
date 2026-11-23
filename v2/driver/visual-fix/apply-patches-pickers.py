#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 - searchable pickers replace long dropdowns (SS15 + SS16).

Replaces the native <select> dropdown for every LONG / dynamic list with a
searchable picker (progressive enhancement: the original <select> stays in
the DOM, hidden, and remains the source of truth - every save path reads
sel.value exactly as before).

Why no server search (/api/search): every converted <select> is ALREADY
filled with the full scoped list at build/render time (userOptionsHtml /
unitOptionsHtml / assetOptionsHtml / serverOptionsHtml / DELIVERY_GROUPS /
roster), and `users` is fully in memory. Filtering the live options is
therefore complete and works in file:// offline mode too; a server round
trip would add latency and a failure mode for nothing.

Patches template-v2.html only. Every replacement asserts its occurrence
count before writing. Run:
  python3 apply-patches-pickers.py [src] [dst]   (default: template in place)
Verification copy: pass a scratch src/dst - the template itself is NOT
touched by the verification run.
"""
import sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

s = ''


def rep(old, new, n=1, label=''):
    global s
    c = s.count(old)
    assert c == n, '%s: expected %d, found %d: %r' % (label, n, c, old[:100])
    s = s.replace(old, new)


CSS = r'''
/* ---- VISUAL-FIX-v2.1: searchable pickers replace long dropdowns (SS15+SS16) ---- */
.person-picker-wrap { position: relative; display: block; width: 100%; min-width: 0; }
.person-picker-wrap select.person-picker-src { display: none; }
.person-picker-input { width: 100%; font-family: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); }
.person-picker-list { position: absolute; top: calc(100% + 4px); right: 0; left: 0; z-index: 80; max-height: 264px; overflow-y: auto; background: var(--card); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.25); display: none; }
.person-picker-list.open { display: block; }
.pp-item { display: block; width: 100%; text-align: right; background: none; border: none; padding: 7px 10px; cursor: pointer; font-family: inherit; font-size: 14px; color: var(--ink); }
.pp-item:hover, .pp-item.active { background: var(--chip); }
.pp-empty { padding: 8px 10px; font-size: 13px; color: var(--muted); }
.pp-more { padding: 6px 10px; font-size: 12px; color: var(--muted); border-top: 1px solid var(--line); }
.toolbar .person-picker-wrap { flex: 0 1 220px; width: 220px; max-width: 220px; }
.dben .person-picker-list { min-width: 300px; } /* VISUAL-FIX-v2.1: beneficiary cell in the delivery form is narrow; the result list widens leftwards so full names stay readable */
.row .person-picker-wrap { flex: 1; min-width: 0; }
.myunit .person-picker-wrap { width: 215px; max-width: 215px; }
.myunit .person-picker-input { background: rgba(255,255,255,.16); color: #fff; border-color: rgba(255,255,255,.45); font-size: 13px; padding: 4px 6px; }
.myunit .person-picker-input::placeholder { color: rgba(255,255,255,.7); }
'''

HELPER = r'''
/* ---- VISUAL-FIX-v2.1: searchable pickers (SS15+SS16) ----
   attachSearchPicker(sel, matchFn, opts): progressive enhancement of an
   existing <select>. The select is hidden (CSS class, never an inline
   display that other code toggles) and an <input type="search"> + result
   list is placed next to it inside a relative wrapper. Typing filters the
   select's LIVE options (debounce 150ms, max 8 shown); picking sets
   sel.value and dispatches a bubbling 'change', so every existing
   change-handler / save path works untouched. Focus re-syncs the input
   text from the live selection, and a MutationObserver does the same when
   a form rebuilds the select's innerHTML (resetTicketForm etc.), so the
   input never shows a stale name. No server call: options already hold
   the full scoped list and `users` is fully in memory (file:// works). */
function personPickerMatch(opt, q) {
  if (opt.value === '__new__') return q === '' || norm('کاربر تازه').indexOf(q) >= 0;
  var rec = null;
  try { rec = (typeof users !== 'undefined') ? users.find(function (u) { return u.id === opt.value; }) : null; } catch (e) { rec = null; }
  if (rec) return norm(userFullName(rec) + ' ' + (rec.nationalId || '') + ' ' + (rec.unit || '') + ' ' + (rec.internalPhone || '')).indexOf(q) >= 0;
  return norm(opt.text || '').indexOf(q) >= 0;
}
function textPickerMatch(opt, q) { return norm(opt.text || '').indexOf(q) >= 0; }
function attachSearchPicker(sel, matchFn, opts) {
  if (!sel || sel.dataset.pickerAttached) return null;
  sel.dataset.pickerAttached = '1';
  opts = opts || {};
  matchFn = matchFn || textPickerMatch;
  sel.classList.add('person-picker-src');
  var wrap = document.createElement('span');
  wrap.className = 'person-picker-wrap';
  if (sel.style.display === 'none') wrap.style.display = 'none'; /* e.g. .rev-asset-to hidden until decision=transfer; the dec toggle flips the wrapper (see bindReviewCard) */
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(sel);
  var inp = document.createElement('input');
  inp.type = 'search';
  inp.className = 'person-picker-input';
  inp.placeholder = opts.placeholder || 'جست‌وجو…';
  inp.setAttribute('aria-label', opts.placeholder || 'جست‌وجو');
  inp.autocomplete = 'off';
  wrap.appendChild(inp);
  var list = document.createElement('div');
  list.className = 'person-picker-list';
  wrap.appendChild(list);
  var timer = null, current = [];
  function selOptions() { return Array.prototype.slice.call(sel.options); }
  function syncFromSelect() {
    var o = null;
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].selected) { o = sel.options[i]; break; }
    inp.value = o ? (o.text || '') : '';
  }
  function closeList() { list.classList.remove('open'); list.innerHTML = ''; current = []; }
  function render() {
    var q = norm(inp.value || '');
    var all = selOptions();
    var extra = null;
    all = all.filter(function (o) { if (o.value === '__new__') { extra = o; return false; } return true; });
    var hits = all.filter(function (o) { return q === '' ? true : matchFn(o, q); });
    var showExtra = !!(extra && (q === '' || matchFn(extra, q)));
    current = hits.slice(0, 8);
    list.innerHTML = '';
    if (!hits.length && !showExtra) {
      var em = document.createElement('div');
      em.className = 'pp-empty';
      em.textContent = 'موردی پیدا نشد.';
      list.appendChild(em);
    }
    current.forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pp-item';
      b.textContent = o.text;
      b.addEventListener('click', function () { pick(o); });
      list.appendChild(b);
    });
    if (extra && showExtra) {
      var nb = document.createElement('button');
      nb.type = 'button';
      nb.className = 'pp-item';
      nb.textContent = extra.text;
      nb.addEventListener('click', function () { pick(extra); });
      list.appendChild(nb);
    }
    if (hits.length > current.length) {
      var m = document.createElement('div');
      m.className = 'pp-more';
      m.textContent = '＋ ' + faNum(hits.length - current.length) + ' مورد دیگر — دقیق‌تر جست‌وجو کن';
      list.appendChild(m);
    }
    list.classList.add('open');
  }
  function pick(o) {
    sel.value = o.value;
    syncFromSelect();
    closeList();
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function markActive(idx) {
    var items = list.querySelectorAll('.pp-item');
    items.forEach(function (b, i) { b.classList.toggle('active', i === idx); });
    if (items[idx]) items[idx].scrollIntoView({ block: 'nearest' });
  }
  inp.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(render, 150); });
  inp.addEventListener('focus', function () { syncFromSelect(); render(); });
  inp.addEventListener('click', function () { render(); });
  inp.addEventListener('keydown', function (ev) {
    var items = list.querySelectorAll('.pp-item');
    if (ev.key === 'Escape') { closeList(); inp.blur(); return; }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!list.classList.contains('open')) { render(); return; }
      var idx = -1;
      items.forEach(function (b, i) { if (b.classList.contains('active')) idx = i; });
      idx = ev.key === 'ArrowDown' ? Math.min(idx + 1, items.length - 1) : Math.max(idx - 1, 0);
      markActive(idx);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      var act = list.querySelector('.pp-item.active');
      if (act) { var v = act.textContent; var o = selOptions().find(function (x) { return x.text === v; }); if (o) pick(o); return; }
      if (current.length === 1) pick(current[0]);
    }
  });
  list.addEventListener('mousedown', function (ev) { ev.preventDefault(); }); /* keep focus so the click on an item lands */
  document.addEventListener('click', function (ev) { if (!wrap.contains(ev.target)) closeList(); });
  inp.addEventListener('blur', function () { setTimeout(closeList, 150); });
  sel.addEventListener('change', syncFromSelect);
  if ('MutationObserver' in window) {
    new MutationObserver(function () { syncFromSelect(); }).observe(sel, { childList: true });
  }
  syncFromSelect();
  return { input: inp, list: list, sync: syncFromSelect };
}
function attachPersonPicker(sel) { return attachSearchPicker(sel, personPickerMatch, { placeholder: 'جست‌وجوی نام، نام خانوادگی یا کد ملی…' }); }
function attachAllSearchPickers() {
  /* One-time boot attach for the static selects. Their elements persist
     (only innerHTML is rebuilt), so the live-option filter + observer
     keep them correct; dynamic ones attach at their own build sites. */
  ['tRequester', 'sOwner', 'sRequester', 'neCustodian', 'dCustodian'].forEach(function (id) {
    var s = document.getElementById(id); if (s) attachPersonPicker(s);
  });
  ['uUnit', 'uOu', 'uOffice', 'dUnit', 'sUnit', 'neUnit', 'myUnitSel', 'adUpdOu', 'adUpdOffice', 'serverUnitSel', 'netEqUnitSel'].forEach(function (id) {
    var s = document.getElementById(id); if (s) attachSearchPicker(s, null, { placeholder: 'جست‌وجوی واحد…' });
  });
  ['tServer', 'sLinkedServer', 'sAsset', 'tAsset'].forEach(function (id) {
    var s = document.getElementById(id); if (s) attachSearchPicker(s);
  });
  ['delivTypeSel', 'ticketAssigneeSel', 'slActor'].forEach(function (id) {
    var s = document.getElementById(id); if (s) attachSearchPicker(s);
  });
}
'''


def main():
    global s
    src = sys.argv[1] if len(sys.argv) > 1 else TPL
    dst = sys.argv[2] if len(sys.argv) > 2 else src
    s = open(src, encoding='utf-8').read()
    assert 'attachSearchPicker' not in s, 'pickers already applied to this copy'
    assert 'VISUAL-FIX-v2.1: searchable pickers' not in s, 'picker CSS already present'

    # 1. CSS (anchor: end of the main <style> block)
    rep("""#myTasksBody .box { margin-bottom: 12px; }

</style>""",
        """#myTasksBody .box { margin-bottom: 12px; }
""" + CSS + """
</style>""", label='CSS')

    # 2. Helper + boot list (anchor: end of bindUserSelectQuickAdd)
    rep("""    openUserQuickAdd(newId => { sel.innerHTML = userOptionsHtml(newId, { quickAdd: true }); sel.value = newId; if (onPicked) onPicked(newId); });
  });
}""",
        """    openUserQuickAdd(newId => { sel.innerHTML = userOptionsHtml(newId, { quickAdd: true }); sel.value = newId; if (onPicked) onPicked(newId); });
  });
}
""" + HELPER, label='helper')

    # 3. resetTicketForm: #tRequester (person) + #tAsset / #tServer
    rep("""  document.getElementById('tRequester').innerHTML = userOptionsHtml('', { quickAdd: true });""",
        """  document.getElementById('tRequester').innerHTML = userOptionsHtml('', { quickAdd: true });
  attachPersonPicker(document.getElementById('tRequester')); /*VISUAL-FIX-v2.1*/
  attachSearchPicker(document.getElementById('tAsset')); /*VISUAL-FIX-v2.1*/
  attachSearchPicker(document.getElementById('tServer')); /*VISUAL-FIX-v2.1*/""",
        label='resetTicketForm')

    # 4. resetServerForm: #sOwner / #sRequester (person) + #sUnit / #sAsset / #sLinkedServer
    rep("""  document.getElementById('sOwner').innerHTML = userOptionsHtml('', { quickAdd: true });
  document.getElementById('sRequester').innerHTML = userOptionsHtml('', { quickAdd: true });""",
        """  document.getElementById('sOwner').innerHTML = userOptionsHtml('', { quickAdd: true });
  document.getElementById('sRequester').innerHTML = userOptionsHtml('', { quickAdd: true });
  attachPersonPicker(document.getElementById('sOwner')); /*VISUAL-FIX-v2.1*/
  attachPersonPicker(document.getElementById('sRequester')); /*VISUAL-FIX-v2.1*/
  attachSearchPicker(document.getElementById('sUnit'), null, { placeholder: 'جست‌وجوی واحد…' }); /*VISUAL-FIX-v2.1*/
  attachSearchPicker(document.getElementById('sAsset')); /*VISUAL-FIX-v2.1*/
  attachSearchPicker(document.getElementById('sLinkedServer')); /*VISUAL-FIX-v2.1*/""",
        label='resetServerForm')

    # 5. openNetEqForm: #neCustodian (person) + #neUnit
    rep("""  const cs = document.getElementById('neCustodian');
  cs.innerHTML = userOptionsHtml(e ? e.custodianId : '');""",
        """  const cs = document.getElementById('neCustodian');
  cs.innerHTML = userOptionsHtml(e ? e.custodianId : '');
  attachPersonPicker(cs); /*VISUAL-FIX-v2.1*/
  attachSearchPicker(document.getElementById('neUnit'), null, { placeholder: 'جست‌وجوی واحد…' }); /*VISUAL-FIX-v2.1*/""",
        label='openNetEqForm')

    # 6. initDelivForm: #dCustodian (person) + #dUnit
    rep("""    _dc.addEventListener('change', onDelivCustodianChange);""",
        """    _dc.addEventListener('change', onDelivCustodianChange);
    attachPersonPicker(_dc); /*VISUAL-FIX-v2.1*/
    attachSearchPicker(document.getElementById('dUnit'), null, { placeholder: 'جست‌وجوی واحد…' }); /*VISUAL-FIX-v2.1*/""",
        label='initDelivForm')

    # 7. resetDelivForm: #dCustodian rebuilt on every new delivery
    rep("""  if (_dc0) { _dc0.innerHTML = userOptionsHtml('', { quickAdd: true }); _dc0.value = ''; }""",
        """  if (_dc0) { _dc0.innerHTML = userOptionsHtml('', { quickAdd: true }); _dc0.value = ''; attachPersonPicker(_dc0); /*VISUAL-FIX-v2.1*/ }""",
        label='resetDelivForm')

    # 8. editDelivery: #dCustodian rebuilt with the record's custodian
    rep("""_dcE.innerHTML = userOptionsHtml(_cid, { quickAdd: true }); _dcE.value = _cid; }""",
        """_dcE.innerHTML = userOptionsHtml(_cid, { quickAdd: true }); _dcE.value = _cid; attachPersonPicker(_dcE); /*VISUAL-FIX-v2.1*/ }""",
        label='editDelivery')

    # 9. delivBindItemRows: every .dbenuser row (form rebuilds rows on
    #    fill/dup/add, so this - not renderDelivList, which has no
    #    .dbenuser - is the dynamic attach point)
    rep("""    const _bu = row.querySelector('.dbenuser');""",
        """    const _bu = row.querySelector('.dbenuser');
    if (_bu) attachPersonPicker(_bu); /*VISUAL-FIX-v2.1*/""",
        label='delivBindItemRows')

    # 10. openTransferDlg: #transferTarget is rebuilt on every dialog open
    rep("""  document.getElementById('transferCancel').onclick = () => closeAdminDlg();""",
        """  attachSearchPicker(document.getElementById('transferTarget'), null, { placeholder: 'جست‌وجوی نام یا کد ملی تحویل‌گیرنده…' }); /*VISUAL-FIX-v2.1: options are delivery records (name + nationalId + item count), matched on their text with norm() */
  document.getElementById('transferCancel').onclick = () => closeAdminDlg();""",
        label='openTransferDlg')

    # 11. bindReviewCard: the decision toggle must flip the picker wrapper,
    #     not the (CSS-hidden) select itself
    rep("""    if (to) to.style.display = sel.value === 'transfer' ? '' : 'none';""",
        """    if (to) { const w = to.closest('.person-picker-wrap'); if (w) w.style.display = sel.value === 'transfer' ? '' : 'none'; else to.style.display = sel.value === 'transfer' ? '' : 'none'; } /*VISUAL-FIX-v2.1*/""",
        label='bindReviewCard toggle')

    # 12. bindReviewCard: attach every .rev-asset-to (rebuilt per render)
    rep("""  if (disBtn) disBtn.onclick = () => requireAdmin('بستن بررسی', () => dismissReview(r.id), 'sup');""",
        """  if (disBtn) disBtn.onclick = () => requireAdmin('بستن بررسی', () => dismissReview(r.id), 'sup');
  root.querySelectorAll('.rev-asset-to').forEach(function (x) { attachPersonPicker(x); }); /*VISUAL-FIX-v2.1*/""",
        label='bindReviewCard attach')

    # 13. Boot: one-time attach for the static selects
    rep("""applyTheme();
route();""",
        """try { attachAllSearchPickers(); } catch (e) {} /*VISUAL-FIX-v2.1: searchable pickers for the long static selects */
applyTheme();
route();""",
        label='boot attach')

    open(dst, 'w', encoding='utf-8').write(s)
    print('OK - pickers patch applied: %s -> %s' % (src, dst))


if __name__ == '__main__':
    main()
