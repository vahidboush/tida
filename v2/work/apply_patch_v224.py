#!/usr/bin/env python3
"""Patch v2.24 (template) — bug fixes only, no new features.

- Bug 1 (units gear): supOnly() guard + supervisor-only visibility on
  both entries (header unitsMgrBtn, settings unitsMgrBtn2).
- bookAct dispatcher: bookIsOperator() guard (defense in depth).
- Bug 2 (single radius system, user decision 23 Nov 2026): every px
  border-radius becomes var(--radius) (normal 3px / round 12px /
  sharp 0); pills (999px) and circles (50%) keep their shape; print
  mm radii stay.
- Bug 3 (selects): myunit option colors -> var(--ink)/var(--input);
  pager select joins the radius system.
- Bug 4 (print font): unified-report print window Tahoma -> Samim.
- Bug 7 (dark-theme yellow chips, found in the visual pass): dark
  overrides for .tl-chip.*, #updateBanner, .live-attn, .rev-card,
  #conflictBar (same palette the file already uses for .admin-warn).
- Version bump 2.23 -> 2.24 (APP_VERSION + sidebar + footer).

Phases (order matters — idempotency lesson, v2.24):
  0. the multi-value snipe-tabs radius (exact rep, before the bulk pass —
     the bulk regex would only catch its first value);
  1. bulk radius pass (57 conversions fresh; 0 + no px left on re-run);
  2. exact reps (anchors are post-bulk where they contain a radius).

Usage: python3 apply_patch_v224.py
Exits non-zero on any anchor mismatch. Re-running is safe (SKIP).
"""
import pathlib
import re
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'
T = WORK / 'template-v2.html'

fails = 0


def do_reps(reps, phase):
    global fails
    for path, old, new, expected in reps:
        text = path.read_text(encoding='utf-8')
        if new in text:
            print(f'SKIP (already applied) [{phase}]: {old[:60]!r}')
            continue
        count = text.count(old)
        if count != expected:
            print(f'FAIL [{phase}]: {path}: expected {expected}x {old[:70]!r}, found {count}x')
            fails += 1
            continue
        path.write_text(text.replace(old, new), encoding='utf-8')
        print(f'OK [{phase}]: {path.name}: {old[:60]!r} ({count}x)')


# Phase 0: multi-value radius (must precede the bulk pass).
do_reps([
    (T,
     "border-radius: 4px 0 0 4px;",
     "border-radius: var(--radius) 0 0 var(--radius);", 1),
], 'phase0')

# Phase 1: bulk radius pass (idempotent).
if not fails:
    text = T.read_text(encoding='utf-8')
    pat = re.compile(r'border-radius(\s*):\s*(\d+)px')

    def conv(m):
        if m.group(2) == '999':
            return m.group(0)
        return 'border-radius%s: var(--radius)' % m.group(1)

    before = len(re.findall(r'border-radius\s*:\s*var\(--radius\)', text))
    new_text, _ = pat.subn(conv, text)
    after = len(re.findall(r'border-radius\s*:\s*var\(--radius\)', new_text))
    converted = after - before
    remaining = [x for x in re.findall(r'border-radius\s*:\s*(\d+)px', new_text) if x != '999']
    if converted == 57:
        T.write_text(new_text, encoding='utf-8')
        print(f'OK [phase1]: radius bulk pass: {converted} px radii -> var(--radius)')
    elif converted == 0 and not remaining:
        print('SKIP [phase1]: radius bulk pass already applied (0 px radii left)')
    else:
        print(f'FAIL [phase1]: radius bulk pass: converted={converted}, remaining px={remaining}')
        fails += 1

# Phase 2: exact reps (anchors are post-bulk where they contain a radius).
REPS = [
    (T,
     '<div class="side-ver">v2.23 • شبکه‌ای</div>',
     '<div class="side-ver">v2.24 • شبکه‌ای</div>', 1),
    (T,
     ' — v2.23 • <span id="footStats">',
     ' — v2.24 • <span id="footStats">', 1),
    (T,
     "const APP_VERSION = '2.23';",
     "const APP_VERSION = '2.24';", 1),
    # Bug 1a: header gear click guard.
    (T,
     "  document.getElementById('unitsMgrBtn').onclick = () => {\n    editingUnitIdx = -1;",
     "  document.getElementById('unitsMgrBtn').onclick = () => {\n    if (!supOnly()) return; /* v2.24-UNITS-GATE: the units dialog is supervisor-only (Bug 1) */\n    editingUnitIdx = -1;", 1),
    # Bug 1a: header gear visibility follows the login state.
    (T,
     "  const _aiH = document.getElementById('headAiBtn'); if (_aiH) { _aiH.style.display = logged ? '' : 'none'; if (!_aiH._wired) { _aiH._wired = true; _aiH.onclick = openHeadAi; } } /*v2.8-AIBTN: same audience as the AI menu entry — all logged-in roles */",
     "  const _aiH = document.getElementById('headAiBtn'); if (_aiH) { _aiH.style.display = logged ? '' : 'none'; if (!_aiH._wired) { _aiH._wired = true; _aiH.onclick = openHeadAi; } } /*v2.8-AIBTN: same audience as the AI menu entry — all logged-in roles */\n  const _um = document.getElementById('unitsMgrBtn'); if (_um) _um.style.display = (logged && admin.levelRank(admin.level) >= 2) ? '' : 'none'; /* v2.24-UNITS-GATE: the units gear is supervisor-only (Bug 1) */", 1),
    # Bug 1a: initial visibility at startup (updateHeadUser re-checks on login).
    (T,
     "function initMyUnit() {\n  renderMyUnitSelect();",
     "function initMyUnit() {\n  renderMyUnitSelect();\n  const _um0 = document.getElementById('unitsMgrBtn'); if (_um0) _um0.style.display = (admin.levelRank(admin.level) >= 2) ? '' : 'none'; /* v2.24-UNITS-GATE: hidden until a supervisor logs in */", 1),
    # Bug 1b: settings copy click guard.
    (T,
     "  add('unitsMgrBtn2', () => { editingUnitIdx = -1; renderUnitsList(); fillUnitGroupSelect(); document.getElementById('unitsDlg').showModal(); });",
     "  add('unitsMgrBtn2', () => { if (!supOnly()) return; /* v2.24-UNITS-GATE: the units dialog is supervisor-only (Bug 1) */ editingUnitIdx = -1; renderUnitsList(); fillUnitGroupSelect(); document.getElementById('unitsDlg').showModal(); });", 1),
    # Bug 1b: settings copy visibility when the managers render.
    (T,
     "function renderSettingsManagers() {\n  renderPostsMgr();",
     "function renderSettingsManagers() {\n  const _u2 = document.getElementById('unitsMgrBtn2'); if (_u2) _u2.style.display = (admin.levelRank(admin.level) >= 2) ? '' : 'none'; /* v2.24-UNITS-GATE: the settings copy of the units button is supervisor-only (Bug 1) */\n  renderPostsMgr();", 1),
    # Book dispatcher guard (defense in depth).
    (T,
     "function bookAct(a, ds) {\n  if (a === 'duty-add') return bookAddDuty();",
     "function bookAct(a, ds) {\n  if (!bookIsOperator()) return; /* v2.24-BOOK-GATE: defense in depth — the edit buttons render for supervisors only, the dispatcher enforces it too */\n  if (a === 'duty-add') return bookAddDuty();", 1),
    # Bug 3a: myunit option colors (dark-theme readable).
    (T,
     ".myunit select option, .myunit select optgroup { color: #333; }",
     ".myunit select option, .myunit select optgroup { color: var(--ink); background: var(--input); } /* v2.24-SELECT: readable in dark theme (Bug 3) */", 1),
    # Bug 3b: pager select joins the radius system.
    (T,
     ".snipe-pager select { font-size: 14px; } /*VISUAL-FIX-v2.1: the per-page select inside the pager */",
     ".snipe-pager select { font-size: 14px; border-radius: var(--radius); } /*VISUAL-FIX-v2.1: the per-page select inside the pager */ /* v2.24-SELECT: the pager select joins the single radius system (Bug 3) */", 1),
    # Bug 4: unified-report print window font.
    (T,
     "<title>گزارش یکپارچه</title><style>body{font-family:Tahoma;font-size:13px}",
     "<title>گزارش یکپارچه</title><style>body{font-family:Samim,Tahoma,sans-serif;font-size:13px}", 1),
    # Bug 2: SOFT-SKIN header note.
    (T,
     "/*SOFT-SKIN-v1: soft modern skin — rounded cards, soft diffused shadows,",
     "/*v2.24-RADIUS: single radius system — every surface radius follows\n  var(--radius) (normal 3px / round 12px / sharp 0); pills (999px) and\n  circles (50%) keep their shape. SOFT-SKIN's hardcoded px radii were\n  the bug: they overrode the setting on every main surface. */\n/*SOFT-SKIN-v1: soft modern skin — rounded cards, soft diffused shadows,", 1),
    # Bug 7: dark overrides for the timeline chips.
    (T,
     ".tl-chip.bad { background: #f8d7da; color: #721c24; }",
     ".tl-chip.bad { background: #f8d7da; color: #721c24; }\n/* v2.24-DARK-WARN: the light chips glare on a dark UI — tone them down like .admin-warn/.badge-local-only already do */\n[data-theme=\"dark\"] .tl-chip.info { background: #173a5e; color: #9cc8f5; }\n[data-theme=\"dark\"] .tl-chip.warn { background: #4a3a10; color: #ffd970; }\n[data-theme=\"dark\"] .tl-chip.ok { background: #1e3a24; color: #a8e6b8; }\n[data-theme=\"dark\"] .tl-chip.bad { background: #4a1f1f; color: #ff9d9d; }", 1),
    # Bug 7: dark override for the update banner (+ the conflict bar, same family).
    (T,
     "#updateBanner .ub-t { flex: 1; } /* v2.21-LIVE: update banner */",
     "#updateBanner .ub-t { flex: 1; } /* v2.21-LIVE: update banner */\n[data-theme=\"dark\"] #updateBanner { background: #4a3a10; border-color: #8a6d1b; color: #ffd970; } /* v2.24-DARK-WARN */\n[data-theme=\"dark\"] #conflictBar { background: #4a3a10 !important; border-color: #8a6d1b !important; color: #ffd970 !important; } /* v2.24-DARK-WARN: inline-styled yellow bar, same family as #updateBanner */", 1),
    # Bug 7: dark override for the home attention bar (anchor is post-bulk).
    (T,
     ".live-attn { background: #fff3cd; border: 2px solid #e6a817; color: #664d03; border-radius: var(--radius); padding: 12px 14px; margin: 8px 0; font-size: 15px; font-weight: 700; } /*VISUAL-FIX-v2.1: attention bar is row 1 and must stand out */",
     ".live-attn { background: #fff3cd; border: 2px solid #e6a817; color: #664d03; border-radius: var(--radius); padding: 12px 14px; margin: 8px 0; font-size: 15px; font-weight: 700; } /*VISUAL-FIX-v2.1: attention bar is row 1 and must stand out */\n[data-theme=\"dark\"] .live-attn { background: #4a3a10; border-color: #8a6d1b; color: #ffd970; } /* v2.24-DARK-WARN */", 1),
    # Bug 7: dark override for the white review card (anchor is post-bulk).
    (T,
     ".rev-card { border: 1px solid #d8d8d8; border-radius: var(--radius); padding: 10px 12px; margin: 10px 0; background: #fff; }",
     ".rev-card { border: 1px solid #d8d8d8; border-radius: var(--radius); padding: 10px 12px; margin: 10px 0; background: #fff; }\n[data-theme=\"dark\"] .rev-card { background: var(--card); border-color: var(--line); } /* v2.24-DARK-WARN: a hardcoded white card glares in dark theme */", 1),
    # v2.24-ROSTER-SYNC-SPEED: the roster/sync POST hashes every plaintext
    # password server-side (~250ms each, ~8s for 33 entries sequential);
    # the 4s client timeout fired before the server answered, so a
    # supervisor save looked like it failed. The server now hashes in
    # parallel, and the client waits up to 15s for the sync to answer.
    # (3 sites: pushRoster + the two sync-flow pushes.)
    (T,
     "store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: admin.token, roster: admin.roster, rosterVersion: admin.rosterVersion }) }, 4000)",
     "store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: admin.token, roster: admin.roster, rosterVersion: admin.rosterVersion }) }, 15000) /* v2.24-ROSTER-SYNC-SPEED: sync can take seconds under bcrypt */", 1),
    (T,
     "store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: this.token, roster: this.roster, rosterVersion: this.rosterVersion }) }, 4000)",
     "store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: this.token, roster: this.roster, rosterVersion: this.rosterVersion }) }, 15000) /* v2.24-ROSTER-SYNC-SPEED: sync can take seconds under bcrypt */", 2),
]

if not fails:
    do_reps(REPS, 'phase2')

if fails:
    print(f'{fails} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v224.py: all replacements applied.')
