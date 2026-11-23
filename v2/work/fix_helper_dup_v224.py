#!/usr/bin/env python3
"""Fix the refgate-helper duplication in roles.go + the patch script.

Root cause: the helper-insertion rep's `new` text contained the OLD
reinjectStatsUnits; after the separate reinject-fix rep modified it,
`new in text` went False and the helper rep re-inserted the whole
block (Block 2). Fix: (1) delete Block 2 from roles.go; (2) fold the
reinject fix INTO the helper rep's `new` text so it is stable; (3)
delete the now-redundant separate reinject-fix rep.
"""
from pathlib import Path

work = Path(__file__).resolve().parent

# --- 1) roles.go: delete the duplicate helper block (lines 1589-1708) ---
p = work / 'roles.go'
lines = p.read_text(encoding='utf-8').splitlines(keepends=True)
assert lines[1588].startswith('// v2.24-REFGATE helpers:'), lines[1588]
assert lines[1706].rstrip() == '}', lines[1706]
assert lines[1708].startswith('// mergeStatePostForView rewrites'), lines[1708]
assert lines[1587].rstrip() == '', repr(lines[1587])
del lines[1588:1708]  # 0-indexed 1588..1707 == 1-indexed 1589..1708
p.write_text(''.join(lines), encoding='utf-8')
print('roles.go: duplicate helper block deleted')

# --- 2) script: fold the fixed reinjectStatsUnits into the helper rep ---
s = work / 'apply_patch_v224_go.py'
text = s.read_text(encoding='utf-8')
old_reinject = (
    "     '// reinjectStatsUnits returns the client\\'s stats with the server\\'s\\n'\n"
    "     '// units re-injected. An empty client stats keeps the server\\'s stats\\n'\n"
    "     '// whole (a client that never received stats cannot wipe the units).\\n'\n"
    "     'func reinjectStatsUnits(client, server json.RawMessage) json.RawMessage {\\n'\n"
    "     '\\tif len(client) == 0 {\\n'\n"
    "     '\\t\\treturn server\\n'\n"
    "     '\\t}\\n'\n"
    "     '\\tvar m map[string]json.RawMessage\\n'\n"
    "     '\\tif err := json.Unmarshal(client, &m); err != nil {\\n'\n"
    "     '\\t\\treturn server\\n'\n"
    "     '\\t}\\n'\n"
    "     '\\tif su, ok := statsUnitsOf(server); ok {\\n'\n"
    "     '\\t\\tif m == nil {\\n'\n"
    "     '\\t\\t\\tm = map[string]json.RawMessage{}\\n'\n"
    "     '\\t\\t}\\n'\n"
    "     '\\t\\tm[\"units\"] = su\\n'\n"
    "     '\\t}\\n'\n"
)
new_reinject = (
    "     '// reinjectStatsUnits returns the client\\'s stats with the server\\'s\\n'\n"
    "     '// units re-injected. An empty client stats keeps the server\\'s stats\\n'\n"
    "     '// whole (a client that never received stats cannot wipe the units).\\n'\n"
    "     '// A server without a units key counts as an empty unit list — the\\n'\n"
    "     '// client\\'s units are always overwritten, never passed through.\\n'\n"
    "     'func reinjectStatsUnits(client, server json.RawMessage) json.RawMessage {\\n'\n"
    "     '\\tif len(client) == 0 {\\n'\n"
    "     '\\t\\treturn server\\n'\n"
    "     '\\t}\\n'\n"
    "     '\\tvar m map[string]json.RawMessage\\n'\n"
    "     '\\tif err := json.Unmarshal(client, &m); err != nil {\\n'\n"
    "     '\\t\\treturn server\\n'\n"
    "     '\\t}\\n'\n"
    "     '\\tsu, ok := statsUnitsOf(server)\\n'\n"
    "     '\\tif !ok {\\n'\n"
    "     '\\t\\tsu = json.RawMessage(`[]`)\\n'\n"
    "     '\\t}\\n'\n"
    "     '\\tif m == nil {\\n'\n"
    "     '\\t\\tm = map[string]json.RawMessage{}\\n'\n"
    "     '\\t}\\n'\n"
    "     '\\tm[\"units\"] = su\\n'\n"
)
assert text.count(old_reinject) == 1, text.count(old_reinject)
# Only the helper rep matches: its reinject block is followed by more
# string elements, while the hole rep's old text ends with a comma.
# (The hole rep is deleted in step 3 below.)
first = text.index(old_reinject)
text = text[:first] + new_reinject + text[first + len(old_reinject):]
print('helper rep: reinject fix folded in')

# --- 3) delete the separate reinject-fix rep (now redundant) ---
start = text.index("    # v2.24-REFGATE hole (found by the v224 driver, V224-31):")
end = text.index("    # v2.24-REFGATE (corrected):", start)
# The hole rep sits AFTER the sanitize rep in REPS order; find the
# closing of the REPS list instead: the hole rep is the last rep.
# Safer: cut from its comment to the end of its tuple (the "],\n" that
# closes REPS is right after).
tail = text[start:]
close = tail.index("),") + 2
text = text[:start] + text[start + close + 1:]
s.write_text(text, encoding='utf-8')
print('separate reinject-fix rep deleted')
