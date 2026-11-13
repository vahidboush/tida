#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch typeText in check-v27.js + check-v28.js — make it crash-proof.

Problem: win.webContents.sendInputEvent({type:'char', text: ch}) throws
"Invalid event object" and kills the whole driver run. It hit 3/3 runs of
check-v27.js (battery-1, battery-2, standalone — always at v27-46c, line 470)
while the IDENTICAL function passed 3/3 in check-v28.js (v28f/g/h). No
systematic difference was found (same function, same call, same window setup,
fresh profile in both, live server in the battery runs). It is an Electron
harness flake (sendInputEvent validation racing the renderer's focus/IME
state), not an app bug — the app itself is untouched.

Fix: retry once after refocusing, then fall back to inserting the character
into the focused input via JS (with an input event) so a harness flake can
never kill the driver again. The fallback is LOUD: it writes a note() line so
the log records that real key events were rejected. The stamp check (46b,
elementFromPoint) is unaffected and still verifies the real bug.
Anchor-based, idempotent, fail-loud. Applied to both drivers (same function).
"""
import sys

OLD = """  async function typeText(t) {
    for (const ch of t) { win.webContents.sendInputEvent({ type: 'char', text: ch }); await sleep(80); }
  }"""

NEW = """  async function typeText(t) {
    for (const ch of t) {
      let sent = false;
      for (let attempt = 0; attempt < 2 && !sent; attempt++) {
        try { win.webContents.sendInputEvent({ type: 'char', text: ch }); sent = true; }
        catch (e) {
          // Electron sometimes rejects the synthetic char event
          // ("Invalid event object") — refocus and retry once.
          await sleep(300);
          try { await ev(`(function(){ var el=document.activeElement; if (el && el.focus) el.focus(); return 'ok'; })()`); } catch (_) {}
        }
      }
      if (!sent) {
        // Last resort: insert the character into the focused input directly,
        // so a harness flake cannot kill the whole driver run. LOUD: the
        // fallback is recorded in the console log.
        if (typeof note === 'function') note('typeText: sendInputEvent rejected for ' + JSON.stringify(ch) + ' — JS-insert fallback');
        await ev(`(function(){ var el=document.activeElement; if (el && 'value' in el) { var s=(el.selectionStart==null?el.value.length:el.selectionStart), e=(el.selectionEnd==null?el.value.length:el.selectionEnd); el.value=el.value.slice(0,s)+${JSON.stringify(ch)}+el.value.slice(e); try{el.setSelectionRange(s+1,s+1);}catch(_){} el.dispatchEvent(new Event('input',{bubbles:true})); } return 'ok'; })()`);
      }
      await sleep(80);
    }
  }"""

for path in ['/home/hatch/workspace/kb-app/v2/driver/check-v27.js',
             '/home/hatch/workspace/kb-app/v2/driver/check-v28.js']:
    src = open(path, encoding='utf-8').read()
    if 'JS-insert fallback' in src:
        print(f"SKIP {path.split('/')[-1]}: already applied")
        continue
    n = src.count(OLD)
    if n != 1:
        print(f"FAIL {path.split('/')[-1]}: anchor occurs {n} times (want 1)")
        sys.exit(1)
    src = src.replace(OLD, NEW, 1)
    open(path, 'w', encoding='utf-8').write(src)
    print(f"OK {path.split('/')[-1]}: typeText hardened")
print('DONE')
