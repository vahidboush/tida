#!/usr/bin/env python3
# patch_v230_item7.py — item 7: supervisor-log panel empty render.
# Root cause (probed): while logged out canView allowed every view, so the
# boot route() switched to the hash view and unlock() then forced
# showView('home') and wiped the hash — renderSupLog never ran with the
# supervisor level, so the filter chips / actor select were never built.
# Three layers: (1) canView for 'none' = home only + the 1s kick-out
# interval sends 'none' to home (not mytasks, which is closed for 'none'
# too and would toast every second); (2) route() leaves the hash alone
# while logged out, and unlock() re-runs route() after login so a deep
# link (#supervisorLog) lands on the view; (3) renderSupLog builds the
# chips + actor select BEFORE the supervisor gate (the toolbar stays
# hidden for non-supervisors, but the controls exist in the DOM).
# Anchor-based, idempotent, fail-loud. Writes only at the end.
import sys

MARK = 'v2.30-SUPLOG'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


BUILD_BLOCK = """  /* v2.30-SUPLOG (item 7): the filter controls are built BEFORE the
     supervisor gate — the toolbar stays hidden for non-supervisors, but
     the chips and the actor select exist in the DOM. */
  const actors = supLogActors();
  const sel = document.getElementById('slActor');
  const prevIdx = sel.value;
  let prevActor;
  if (prevIdx === 'all') prevActor = 'all';
  else if (prevIdx !== '' && !isNaN(+prevIdx) && actors[+prevIdx]) prevActor = actors[+prevIdx][0];
  else prevActor = slActor;
  sel.innerHTML = '<option value="all">همه راهبرها</option>' + actors.map((a, i) => '<option value="' + i + '">' + esc(a[0]) + ' (' + faNum(a[1]) + ')</option>').join('');
  const idx = prevActor === 'all' ? -1 : actors.findIndex(a => a[0] === prevActor);
  sel.value = idx >= 0 ? String(idx) : 'all';
  slActor = idx >= 0 ? actors[idx][0] : 'all';
  sumEl.innerHTML = actors.length ? 'تعداد تغییرها: ' + actors.map(a => '<b>' + esc(a[0]) + '</b> ' + faNum(a[1])).join(' • ') : '';
  const mk = (id, cur, set, opts) => {
    document.getElementById(id).innerHTML = opts.map(o => '<button class="chip' + (cur === o[0] ? ' on' : '') + '" data-v="' + o[0] + '">' + o[1] + '</button>').join('');
    document.querySelectorAll('#' + id + ' .chip').forEach(b => b.onclick = () => { set(b.dataset.v); renderSupLog(); });
  };
  mk('slActChips', slAction, v => slAction = v, [['all', 'همه'], ['add', 'افزودن'], ['edit', 'ویرایش'], ['delete', 'حذف'], ['import', 'ایمپورت'], ['transfer', 'انتقال']]); /*SNIPE-REDESIGN-v1*/
  mk('slKindChips', slKind, v => slKind = v, [['all', 'همه'], ['faq', 'پرسش'], ['lesson', 'آموزش'], ['delivery', 'تحویل'], ['user', 'کاربر']]); /*USER-ACCESS-v1*/
"""


def patch(path):
    s = open(path, encoding='utf-8').read()
    # -- Layer 1a: canView for 'none' = home only --
    s = rep(s,
            """function canView(v) {
  if (!v || admin.level === 'none') return true;""",
            """function canView(v) {
  if (!v) return true;
  if (admin.level === 'none') return v === 'home'; /* v2.30-SUPLOG (item 7): while logged out only home is viewable — a logged-out deep link must not switch the view (and its hash) away before login */""",
            'suplog-canview')
    # -- Layer 1b: the 1s kick-out interval sends 'none' to home --
    s = rep(s,
            """setInterval(() => { updateSupLogNav(); if (view && !canView(view)) showView(admin.levelRank(admin.level) >= 2 ? 'home' : 'mytasks'); }, 1000); /*VISUAL-FIX-v2.1: was supervisorLog-only kick-out; now any view the current role may not open bounces to the role landing */""",
            """setInterval(() => { updateSupLogNav(); if (view && !canView(view)) showView(admin.level === 'none' ? 'home' : admin.levelRank(admin.level) >= 2 ? 'home' : 'mytasks'); }, 1000); /* v2.30-SUPLOG (item 7): 'none' bounces to home, not mytasks — mytasks is closed for 'none' too, so the old target would toast every second */""",
            'suplog-interval')
    # -- Layer 1c: route() leaves the hash alone while logged out --
    s = rep(s,
            """function route() {
  const h = location.hash || '';""",
            """function route() {
  if (admin.level === 'none') return; /* v2.30-SUPLOG (item 7): while logged out the hash is left alone — the boot route used to showView('home') and wipe it, so the post-login route (unlock) could never see the deep link */
  const h = location.hash || '';""",
            'suplog-route')
    # -- Layer 2: unlock() re-runs route() when a hash is present --
    s = rep(s,
            """        if (admin.level === 'sup') { try { showView('home'); } catch (e) {} }""",
            """        try {
          const _h = (location.hash || '').replace(/^#/, '');
          if (_h) route(); /* v2.30-SUPLOG (item 7): a deep link (e.g. #supervisorLog) survives the login — route() re-runs with the real level; without a hash, supervisors land on home as before */
          else if (admin.level === 'sup') showView('home');
        } catch (e) { try { showView('home'); } catch (e2) {} }""",
            'suplog-unlock')
    # -- Layer 3a: build the filter controls before the supervisor gate --
    s = rep(s,
            """  const tb = document.querySelector('#view-supervisorLog .toolbar');
  if (!isSupervisor()) {""",
            """  const tb = document.querySelector('#view-supervisorLog .toolbar');
""" + BUILD_BLOCK + """  if (!isSupervisor()) {""",
            'suplog-build-first')
    # -- Layer 3b: drop the duplicated build block after the gate --
    s = rep(s,
            """  if (tb) tb.style.display = '';
  const actors = supLogActors();
  const sel = document.getElementById('slActor');
  const prevIdx = sel.value;
  let prevActor;
  if (prevIdx === 'all') prevActor = 'all';
  else if (prevIdx !== '' && !isNaN(+prevIdx) && actors[+prevIdx]) prevActor = actors[+prevIdx][0];
  else prevActor = slActor;
  sel.innerHTML = '<option value="all">همه راهبرها</option>' + actors.map((a, i) => '<option value="' + i + '">' + esc(a[0]) + ' (' + faNum(a[1]) + ')</option>').join('');
  const idx = prevActor === 'all' ? -1 : actors.findIndex(a => a[0] === prevActor);
  sel.value = idx >= 0 ? String(idx) : 'all';
  slActor = idx >= 0 ? actors[idx][0] : 'all';
  sumEl.innerHTML = actors.length ? 'تعداد تغییرها: ' + actors.map(a => '<b>' + esc(a[0]) + '</b> ' + faNum(a[1])).join(' • ') : '';
  const mk = (id, cur, set, opts) => {
    document.getElementById(id).innerHTML = opts.map(o => '<button class="chip' + (cur === o[0] ? ' on' : '') + '" data-v="' + o[0] + '">' + o[1] + '</button>').join('');
    document.querySelectorAll('#' + id + ' .chip').forEach(b => b.onclick = () => { set(b.dataset.v); renderSupLog(); });
  };
  mk('slActChips', slAction, v => slAction = v, [['all', 'همه'], ['add', 'افزودن'], ['edit', 'ویرایش'], ['delete', 'حذف'], ['import', 'ایمپورت'], ['transfer', 'انتقال']]); /*SNIPE-REDESIGN-v1*/
  mk('slKindChips', slKind, v => slKind = v, [['all', 'همه'], ['faq', 'پرسش'], ['lesson', 'آموزش'], ['delivery', 'تحویل'], ['user', 'کاربر']]); /*USER-ACCESS-v1*/""",
            """  if (tb) tb.style.display = ''; /* v2.30-SUPLOG (item 7): chips + actor select are already built above the gate */""",
            'suplog-build-dedup')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch('template-v2.html')
    print(f'patch_v230_item7 ({MARK}) DONE')
