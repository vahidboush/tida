#!/usr/bin/env python3
"""apply_patch_v225_initrace.py — v2.25-INIT-RACE product + driver fix.

Root cause (proven by driver/probe-v225-initrace.js, VERDICT RACE-REPRODUCED,
and by the fetch log being EMPTY after a save):
  1. store.init() RESETS mode='offline' synchronously, then awaits health()
     + GET /api/state. A save requested while init is in flight (the BUG7
     background login chain) hits _saveOnce with mode!=='network' -> the
     change is only persisted locally, NO network POST, NO retry.
  2. When the GET lands, _applyState replaces every local collection
     wholesale with the pre-save server snapshot -> the locally saved record
     is wiped. It never reaches the server (battery 5: R1 n=30, R1b rows=4,
     R6b rejected:false saved:false, R8 backup deliveries=32 not 33).
  3. The regression driver's loginAs read `ran` once after a fixed 800ms,
     but the BUG7 chain (deriveAndSet -> unlockCache -> store.init) takes
     longer under load -> R0b ran:false (battery 5).

Fix (product, template-v2.html only):
  - v2LocalFp(): fingerprint of the collections _applyState replaces.
  - init(): capture the fingerprint + version before the GET; if the
    fingerprint changed when the GET returns, SKIP _applyState and do NOT
    advance store.version (the 5s pull re-fetches the skipped records
    per-record); flush a pending offline save at the end of init().
  - _saveOnce(): mark _savePending when a save only persists locally
    (offline entry, or server died mid-save); clear it on network success
    (record save, whole-state POST, 409 stash).
Fix (driver, check-regression.js only):
  - loginAs(): poll up to 15s for level + __loginRan instead of one 800ms read.

Anchor-based, idempotent (SKIP when the new text is already present),
fail-loud (non-zero exit when an anchor is missing or ambiguous).
Usage: python3 apply_patch_v225_initrace.py
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
TPL = U / 'work' / 'template-v2.html'
REG = U / 'driver' / 'check-regression.js'

MARK = 'v2.25-INIT-RACE'


def rep(path, old, new, name):
    text = path.read_text()
    if new in text:
        print(f'SKIP {name}: already applied')
        return
    n = text.count(old)
    if n != 1:
        print(f'FAIL {name}: anchor occurs {n} times (expected 1)')
        sys.exit(1)
    path.write_text(text.replace(old, new))
    print(f'OK {name}')


# --- 1. v2LocalFp() after v2Hash -------------------------------------------
rep(TPL,
    "function v2Hash(s) { var h = 5381, i; for (i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; } return h.toString(36); }\n",
    "function v2Hash(s) { var h = 5381, i; for (i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; } return h.toString(36); }\n"
    "/* v2.25-INIT-RACE: cheap fingerprint of the local collections that\n"
    "   _applyState replaces wholesale. init() captures it before the GET\n"
    "   /api/state; if it changed when the GET returns, the snapshot is\n"
    "   stale relative to local edits and _applyState must be skipped.\n"
    "   Merged collections (loginLog, quizResults, stats, bookOverrides)\n"
    "   are excluded: their local additions survive _applyState by design. */\n"
    "function v2LocalFp() {\n"
    "  try { return v2Hash(JSON.stringify([entries, lessons, deliveries, users, tickets, servers, netEquip, posts, roles, departments, ticketCats, cannedReplies, accessReviews, trash, projects, tasks, taskTemplates, changeLog, ACCESS_CATALOG, USER_STATUSES])); } catch (e) { return 'err'; }\n"
    "}\n",
    'v2LocalFp helper')

# --- 1b. Expose v2LocalFp on window (block 2 is an IIFE) ------------------
# Block 2 (lines 2474-3711) is an IIFE; bare globals it defines are NOT
# visible to the main script (block 3) unless exposed here — v2Hash is
# exposed the same way. Without this line init() throws ReferenceError
# (swallowed by its catch -> mode stays offline -> probe PROBE-ERROR).
rep(TPL,
    "window.v2Hash = v2Hash; /*v2.5-AI: same */\n",
    "window.v2Hash = v2Hash; /*v2.5-AI: same */\n"
    "window.v2LocalFp = v2LocalFp; /* v2.25-INIT-RACE: init() (main script) calls this */\n",
    'expose v2LocalFp on window')
rep(TPL,
    "      const _tok = (typeof admin !== 'undefined' && admin.token) ? ('?token=' + encodeURIComponent(admin.token)) : '';\n"
    "      const r = await this._fetch('/api/state' + _tok, {}, 5000);\n",
    "      const _tok = (typeof admin !== 'undefined' && admin.token) ? ('?token=' + encodeURIComponent(admin.token)) : '';\n"
    "      /* v2.25-INIT-RACE: fingerprint local state before the GET — a save\n"
    "         made while it is in flight must not be wiped by _applyState. */\n"
    "      const _fpBefore = v2LocalFp();\n"
    "      const _verBefore = this.version;\n"
    "      const r = await this._fetch('/api/state' + _tok, {}, 5000);\n",
    'init fp capture')

# --- 3. Guarded _applyState in init() --------------------------------------
rep(TPL,
    "      } else {\n"
    "        this._applyState(st);\n"
    "      }\n",
    "      } else if (v2LocalFp() !== _fpBefore) {\n"
    "        /* v2.25-INIT-RACE: local mutations happened while the GET was in\n"
    "           flight — the snapshot is stale relative to them. Skip\n"
    "           _applyState (keep the local edits) and do NOT advance\n"
    "           store.version, so the 5s pull re-fetches the skipped server\n"
    "           records per-record; the pending save is flushed below. */\n"
    "        this.version = _verBefore;\n"
    "      } else {\n"
    "        this._applyState(st);\n"
    "      }\n",
    'init guarded _applyState')

# --- 4. Flush a pending offline save at the end of init() ------------------
rep(TPL,
    "      admin.syncWithServer();\n"
    "      renderAll();\n"
    "      v2StartRecPull();\n"
    "    } catch (e) {\n",
    "      admin.syncWithServer();\n"
    "      renderAll();\n"
    "      v2StartRecPull();\n"
    "      /* v2.25-INIT-RACE: a save requested while init was in flight\n"
    "         (mode was 'offline') only persisted locally — flush it now\n"
    "         that we are back online. _saveOnce clears _savePending on\n"
    "         success; if this flush fails the flag stays set. */\n"
    "      if (this._savePending) this.save();\n"
    "    } catch (e) {\n",
    'init flush pending save')

# --- 5. _saveOnce: record-save success clears the flag ---------------------
rep(TPL,
    "        if (await v2RecordSave.call(this)) { this._postHistory(); return; }\n",
    "        if (await v2RecordSave.call(this)) { this._savePending = false; this._postHistory(); return; }\n",
    'saveOnce record-save clears flag')

# --- 6. _saveOnce: whole-state POST success clears the flag ----------------
rep(TPL,
    "        if (!r.ok) throw new Error('save failed');\n"
    "        const d = await r.json().catch(() => ({}));\n"
    "        if (typeof d.version === 'number') this.version = d.version;\n"
    "        _applyClearedToLens();\n",
    "        if (!r.ok) throw new Error('save failed');\n"
    "        const d = await r.json().catch(() => ({}));\n"
    "        if (typeof d.version === 'number') this.version = d.version;\n"
    "        this._savePending = false;\n"
    "        _applyClearedToLens();\n",
    'saveOnce whole-state clears flag')

# --- 7. _saveOnce: 409 branch clears the flag (edit is stashed) ------------
rep(TPL,
    "        if (r.status === 409) {\n"
    "          const d = await r.json().catch(() => ({}));\n"
    "          _stashPending409();\n"
    "          const st = d.state || d;\n"
    "          this._applyState(st);\n"
    "          if (typeof d.version === 'number') this.version = d.version;\n"
    "          this._persistLocal();\n",
    "        if (r.status === 409) {\n"
    "          const d = await r.json().catch(() => ({}));\n"
    "          _stashPending409();\n"
    "          const st = d.state || d;\n"
    "          this._applyState(st);\n"
    "          if (typeof d.version === 'number') this.version = d.version;\n"
    "          this._savePending = false; /* v2.25-INIT-RACE: edit stashed, nothing left to flush */\n"
    "          this._persistLocal();\n",
    'saveOnce 409 clears flag')

# --- 8. _saveOnce tail: local-only save marks the flag ----------------------
rep(TPL,
    "      }\n"
    "    }\n"
    "    this._persistLocal();\n"
    "  },\n"
    "  getTheme() { try { return localStorage.getItem(KEY_T); } catch (e) { return null; } },\n",
    "      }\n"
    "    }\n"
    "    /* v2.25-INIT-RACE: reached only when the save did NOT go to the\n"
    "       network (mode was 'offline' when the save was requested, or the\n"
    "       server died mid-save) — the change is local-only; mark it so\n"
    "       the next successful init() flushes it. */\n"
    "    this._savePending = true;\n"
    "    this._persistLocal();\n"
    "  },\n"
    "  getTheme() { try { return localStorage.getItem(KEY_T); } catch (e) { return null; } },\n",
    'saveOnce offline marks flag')

# --- 9. Driver: loginAs polls for the background chain ---------------------
rep(REG,
    "  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);\n"
    "  await sleep(800);\n"
    "  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', ran: !!window.__loginRan, err: (document.getElementById('adminErr')||{}).textContent||''}); })()`);\n",
    "  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);\n"
    "  /* v2.25-INIT-RACE (driver): the BUG7 background login chain\n"
    "     (deriveAndSet -> unlockCache -> store.init) runs after the dialog\n"
    "     closes; a fixed 800ms read saw ran:false whenever the box was\n"
    "     loaded (battery 5 R0b). Poll for the callback instead. */\n"
    "  await waitFor(async () => {\n"
    "    const s = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);\n"
    "    return s.level === (level || 'op') && s.ran === true;\n"
    "  }, 15000, 'loginAs ' + user);\n"
    "  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', ran: !!window.__loginRan, err: (document.getElementById('adminErr')||{}).textContent||''}); })()`);\n",
    'driver loginAs poll')

print('ALL OK')
