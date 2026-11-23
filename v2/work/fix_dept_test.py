lines = open('departments_test.go', encoding='utf-8').read().split(chr(10))
# Replace TestProjectsCreateGrantViaWholeState (lines 242..266, 1-based) with the
# membership-aware version: the caller must be a project member, so the
# visibility merge keeps it and only the permission gate can drop it.
start = 241  # 0-based index of 'func TestProjectsCreateGrantViaWholeState'
end = 265    # 0-based index of the closing '}' line
assert lines[start].startswith('func TestProjectsCreateGrantViaWholeState'), lines[start]
assert lines[end] == '}', lines[end]
new_fn = '''// تست گیت ساخت پروژه در ذخیره کامل.
// Test: the projects.create gate on whole-state POST — a grant lets a
// role-sw create a project, without one the new project is dropped.
// (The project lists the caller as a member, so the visibility merge
// keeps it and only the permission gate can drop it.)
func TestProjectsCreateGrantViaWholeState(t *testing.T) {
	// sw1 has no grant: the new project must be dropped.
	s := newStoreServer(t)
	deptTestRoster(s)
	s.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-SW1","firstName":"کارشناس نرم‌افزار","lastName":"یک"}`)}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw1",
		"users":    s.state.Users,
		"projects": []json.RawMessage{json.RawMessage(`{"id":"P-NEW","name":"پروژه تازه","memberIds":["U-SW1"]}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("sw1 whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Projects) != 0 {
		t.Fatalf("sw1 smuggled a new project through whole-state POST: %v", s.state.Projects)
	}
	// sw2 has the grant: the new project stays.
	s2 := newStoreServer(t)
	deptTestRoster(s2)
	s2.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-SW2","firstName":"کارشناس نرم‌افزار","lastName":"دو"}`)}
	rec = postJSON(t, s2, s2.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw2",
		"users":    s2.state.Users,
		"projects": []json.RawMessage{json.RawMessage(`{"id":"P-NEW","name":"پروژه تازه","memberIds":["U-SW2"]}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("sw2 whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s2.state.Projects) != 1 || recordIDOf(s2.state.Projects[0]) != "P-NEW" {
		t.Fatalf("sw2 grant did not keep the new project: %v", s2.state.Projects)
	}
}'''
lines[start:end + 1] = new_fn.split(chr(10))
open('departments_test.go', 'w', encoding='utf-8').write(chr(10).join(lines))
print('replaced function; new line count:', len(lines))
