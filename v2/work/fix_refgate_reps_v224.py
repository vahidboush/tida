#!/usr/bin/env python3
"""Fix the refgate reps in apply_patch_v224_go.py:
- delete the old 403-gate rep (superseded by sanitize)
- re-anchor the sanitize rep on the ORIGINAL v2.23 text, so the script
  is correct from a fresh checkout and idempotent."""
import re
from pathlib import Path

work = Path(__file__).resolve().parent
script = work / 'apply_patch_v224_go.py'
text = script.read_text(encoding='utf-8')

# 1) Delete the old 403 rep: from its comment line to the closing "),\n"
#    of that tuple.
start = text.index("    # main.go handleStatePost: loud 403 gate before the merge.")
end = text.index("    # C2 test step 4: contract change (v2.24-REFGATE).")
deleted = text[start:end]
assert "ref-denied" in deleted and "forbidden-reference" in deleted, 'wrong span'
text = text[:start] + text[end:]

# 2) Re-anchor the sanitize rep: its old text must be the ORIGINAL
#    v2.23 anchor (SEC-v2 comment + merge call with inline view).
old_anchor_start = text.index("    # v2.24-REFGATE correction (false positive found by the v224 driver):")
old_anchor_end = text.index("]\n\ndo_reps(REPS, 'go')")
block = text[old_anchor_start:old_anchor_end]
# In the block, the second tuple element (old) is the 403 version; replace
# its first line-anchored part: the old text begins with the 403 comment.
# Simplest: rebuild the whole rep tuple.
new_block = """    # v2.24-REFGATE (corrected): a non-supervisor whole-state POST that
    # carries a reference section different from the server's is
    # SANITIZED, not refused — the merge re-injects the server copy.
    # Refusing (403) was tried first and broke legitimate saves: the
    # client boots with seed reference data (ROLE_SEED and friends) and
    # only overwrites it from the server when the server's list is
    # non-empty, so an operator on a fresh server always posts seed
    # roles against the server's empty roles — a false positive that
    # failed the save and showed the sticky "server unavailable" dialog
    # (v224 driver, audit state.ref-denied). The refusal stays on the
    # explicit /api/records path. Sanitizing is audited for visibility.
    (WORK / 'main.go',
     '\\t// SEC-v2: merge-on-write — a filtered client does not have the\\n'
     '\\t// forbidden collections or the national IDs, so saving its body\\n'
     '\\t// verbatim would wipe them. Forbidden sets are re-injected from\\n'
     '\\t// the server (trash/history unioned, netEquip/bookOverrides\\n'
     '\\t// server-wins) and national IDs of existing records are restored.\\n'
     '\\ts.mergeStatePostForView(&req, s.requestView(req.Token, s.clientIP(r)))',
     '\\t// v2.24-REFGATE: a non-supervisor whole-state POST that carries a\\n'
     '\\t// reference section different from the server\\'s is SANITIZED,\\n'
     '\\t// not refused — the merge below re-injects the server copy, so\\n'
     '\\t// the reference data cannot change. Refusing (403) was tried\\n'
     '\\t// first and broke legitimate saves: the client boots with seed\\n'
     '\\t// reference data (ROLE_SEED and friends) and only overwrites it\\n'
     '\\t// from the server when the server\\'s list is non-empty, so an\\n'
     '\\t// operator on a fresh server always posts seed roles against\\n'
     '\\t// the server\\'s empty roles — a false positive that failed the\\n'
     '\\t// save and showed the sticky "server unavailable" dialog (v224\\n'
     '\\t// driver, audit state.ref-denied). The refusal stays on the\\n'
     '\\t// explicit /api/records path, where a write is a deliberate\\n'
     '\\t// act, not an echo. Sanitizing is audited for visibility.\\n'
     '\\tview := s.requestView(req.Token, s.clientIP(r))\\n'
     '\\tif !view.full {\\n'
     '\\t\\tif changed := referenceChangedByNonSup(&req, &s.state); changed != "" {\\n'
     '\\t\\t\\tactor := "op"\\n'
     '\\t\\t\\tif t, ok := s.adminTokenValid(req.Token, "session", s.clientIP(r)); ok && t.OperatorID != "" {\\n'
     '\\t\\t\\t\\tactor = t.OperatorID\\n'
     '\\t\\t\\t}\\n'
     '\\t\\t\\ts.audit(actor, "state.ref-sanitized", "collection="+changed)\\n'
     '\\t\\t}\\n'
     '\\t}\\n'
     '\\t// SEC-v2: merge-on-write — a filtered client does not have the\\n'
     '\\t// forbidden collections or the national IDs, so saving its body\\n'
     '\\t// verbatim would wipe them. Forbidden sets are re-injected from\\n'
     '\\t// the server (trash/history unioned, netEquip/bookOverrides\\n'
     '\\t// server-wins) and national IDs of existing records are restored.\\n'
     '\\ts.mergeStatePostForView(&req, view)', 1),
"""
text = text[:old_anchor_start] + new_block + text[old_anchor_end:]
script.write_text(text, encoding='utf-8')
print('refgate reps fixed')
