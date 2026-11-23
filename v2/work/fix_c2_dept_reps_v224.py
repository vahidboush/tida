#!/usr/bin/env python3
"""Revert the C2 + departments test reps in apply_patch_v224_go.py to the
corrected v2.24 contract: whole-state POST = 200 + server-wins (sanitize),
403 only on /api/records. Also append a rep removing the now-unused
'strings' import from departments_test.go."""
import re
from pathlib import Path

work = Path(__file__).resolve().parent
script = work / 'apply_patch_v224_go.py'
text = script.read_text(encoding='utf-8')

# --- C2 rep: replace the whole tuple ---
start = text.index("    # C2 test step 4: contract change (v2.24-REFGATE).")
end = text.index("    # Departments test step 2:")
new_c2 = """    # C2 test step 4: corrected v2.24 contract (v2.24-REFGATE). The
    # v2.20 contract was silent sanitizing (op whole-state POST
    # injecting a role -> 200, role server-wins). A loud 403 was tried
    # first in v2.24 and reverted: the client boots with seed roles
    # (ROLE_SEED) against a fresh server's empty roles, so the 403
    # broke legitimate saves and showed the "server unavailable"
    # dialog. Whole-state stays 200 + server-wins; the 403 lives only
    # on /api/records (see refgate_v224_test.go).
    (WORK / 'store_test.go',
     '\\t// 4. op whole-state POST omitting the user + injecting a role ->\\n'
     '\\t// v2.24-REFGATE: 403 (loud refusal; nothing is saved). The user\\n'
     '\\t// is kept and the role is not injected — same end state as the\\n'
     '\\t// v2.20 silent-sanitize contract, but the client is told.\\n'
     '\\trec = postJSON(t, s, s.handleStatePost, map[string]any{\\n'
     '\\t\\t"baseVersion": s.state.Version, "token": "test-op-token",\\n'
     '\\t\\t"users": []json.RawMessage{},\\n'
     '\\t\\t"roles": []json.RawMessage{\\n'
     '\\t\\t\\tjson.RawMessage(`{"id":"role-op","name":"راهبر"}`),\\n'
     '\\t\\t\\tjson.RawMessage(`{"id":"role-evil","name":"Evil"}`),\\n'
     '\\t\\t},\\n'
     '\\t})\\n'
     '\\tif rec.Code != http.StatusForbidden {\\n'
     '\\t\\tt.Fatalf("op whole-state POST: status %d, want 403 (%s)", rec.Code, rec.Body.String())\\n'
     '\\t}\\n'
     '\\tif !strings.Contains(rec.Body.String(), "forbidden-reference") || !strings.Contains(rec.Body.String(), "roles") {\\n'
     '\\t\\tt.Fatalf("op whole-state POST: wrong error: %s", rec.Body.String())\\n'
     '\\t}',
     '\\t// 4. op whole-state POST omitting the user + injecting a role ->\\n'
     '\\t// 200 (v2.24-REFGATE, corrected): the injected role is\\n'
     '\\t// sanitized server-wins and the user is kept. A 403 here broke\\n'
     '\\t// legitimate saves (client seed roles vs fresh server) — see\\n'
     '\\t// refgate_v224_test.go TestRefGateWholeStateOpSeedRolesPass.\\n'
     '\\trec = postJSON(t, s, s.handleStatePost, map[string]any{\\n'
     '\\t\\t"baseVersion": s.state.Version, "token": "test-op-token",\\n'
     '\\t\\t"users": []json.RawMessage{},\\n'
     '\\t\\t"roles": []json.RawMessage{\\n'
     '\\t\\t\\tjson.RawMessage(`{"id":"role-op","name":"راهبر"}`),\\n'
     '\\t\\t\\tjson.RawMessage(`{"id":"role-evil","name":"Evil"}`),\\n'
     '\\t\\t},\\n'
     '\\t})\\n'
     '\\tif rec.Code != 200 {\\n'
     '\\t\\tt.Fatalf("op whole-state POST: status %d, want 200 (%s)", rec.Code, rec.Body.String())\\n'
     '\\t}', 1),
"""
text = text[:start] + new_c2 + text[end:]

# --- Departments rep: replace the whole tuple ---
start = text.index("    # Departments test step 2:")
end = text.index("    # departments_test.go needs the strings import for the new")
new_dept = """    # Departments test step 2: same corrected contract as the C2 test
    # (v2.24-REFGATE) — an op whole-state POST injecting a department
    # is sanitized server-wins (200), not refused. The 403 lives only
    # on /api/records.
    (WORK / 'departments_test.go',
     '\\tif rec.Code != http.StatusForbidden {\\n'
     '\\t\\tt.Fatalf("op whole-state POST: %d %s", rec.Code, rec.Body.String())\\n'
     '\\t}\\n'
     '\\tif !strings.Contains(rec.Body.String(), "forbidden-reference") || !strings.Contains(rec.Body.String(), "departments") {\\n'
     '\\t\\tt.Fatalf("op whole-state POST: wrong error: %s", rec.Body.String())\\n'
     '\\t}\\n'
     '\\tif len(s2.state.Departments) != 1 || recordIDOf(s2.state.Departments[0]) != "dept-sw" {\\n'
     '\\t\\tt.Fatalf("op whole-state POST overwrote departments: %v", s2.state.Departments)\\n'
     '\\t}',
     '\\tif rec.Code != 200 {\\n'
     '\\t\\tt.Fatalf("op whole-state POST: %d %s", rec.Code, rec.Body.String())\\n'
     '\\t}\\n'
     '\\tif len(s2.state.Departments) != 1 || recordIDOf(s2.state.Departments[0]) != "dept-sw" {\\n'
     '\\t\\tt.Fatalf("op whole-state POST overwrote departments: %v", s2.state.Departments)\\n'
     '\\t}', 1),
"""
text = text[:start] + new_dept + text[end:]

# --- Remove the now-dead strings-import rep, replace with a removal rep ---
start = text.index("    # departments_test.go needs the strings import for the new")
end = text.index("    # Server version constant (main.go)")
new_imp = """    # departments_test.go: the corrected contract no longer checks the
    # error body, so the 'strings' import added for the 403 check is
    # unused (Go refuses unused imports) — remove it again.
    (WORK / 'departments_test.go',
     'import (\\n\\t"encoding/json"\\n\\t"net/http"\\n\\t"net/http/httptest"\\n\\t"strings"\\n\\t"testing"\\n\\t"time"\\n)',
     'import (\\n\\t"encoding/json"\\n\\t"net/http"\\n\\t"net/http/httptest"\\n\\t"testing"\\n\\t"time"\\n)', 1),
"""
text = text[:start] + new_imp + text[end:]
script.write_text(text, encoding='utf-8')
print('C2 + departments reps reverted to sanitize contract')
