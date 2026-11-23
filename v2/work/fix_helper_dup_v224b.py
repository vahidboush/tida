#!/usr/bin/env python3
"""Steps 2-3 of the helper-dup fix (step 1, deleting Block 2 from
roles.go, already ran): fold the fixed reinjectStatsUnits into the
helper rep and delete the redundant separate reinject-fix rep."""
from pathlib import Path

work = Path(__file__).resolve().parent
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
text = text.replace(old_reinject, new_reinject, 1)
print('helper rep: reinject fix folded in')

start = text.index("    # v2.24-REFGATE hole (found by the v224 driver, V224-31):")
tail = text[start:]
close = tail.index("),") + 2
text = text[:start] + text[start + close + 1:]
assert 'v2.24-REFGATE hole' not in text
s.write_text(text, encoding='utf-8')
print('separate reinject-fix rep deleted')
