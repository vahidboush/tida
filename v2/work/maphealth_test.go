package main

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// acceptLoop keeps ln accepting (and closing) connections until the test ends.
func acceptLoop(t *testing.T, ln net.Listener) {
	t.Helper()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			c.Close()
		}
	}()
}

func listenUp(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	t.Cleanup(func() { ln.Close() })
	acceptLoop(t, ln)
	return ln.Addr().(*net.TCPAddr).Port
}

// closedPort returns a localhost port with nothing listening on it.
func closedPort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	p := ln.Addr().(*net.TCPAddr).Port
	ln.Close()
	return p
}

func rawServer(id, name, host string, port int) json.RawMessage {
	raw, _ := json.Marshal(map[string]any{"id": id, "name": name, "host": host, "port": port})
	return raw
}

func TestProbeTargetUpDownUnknown(t *testing.T) {
	up := listenUp(t)
	if st, ms := probeTarget(mapHealthTarget{ID: "a", Host: "127.0.0.1", Port: up}, time.Second); st != "up" || ms == nil {
		t.Fatalf("live listener: got status=%q ms=%v, want up + latency", st, ms)
	}
	if st, ms := probeTarget(mapHealthTarget{ID: "b", Host: "127.0.0.1", Port: closedPort(t)}, time.Second); st != "down" || ms != nil {
		t.Fatalf("closed port: got status=%q ms=%v, want down + nil", st, ms)
	}
	if st, ms := probeTarget(mapHealthTarget{ID: "c", Host: "", Port: 443}, time.Second); st != "unknown" || ms != nil {
		t.Fatalf("empty host: got status=%q ms=%v, want unknown + nil", st, ms)
	}
}

func TestMapHealthCycleControlAndDownSince(t *testing.T) {
	up := listenUp(t)
	down := closedPort(t)
	mh := newMapHealth(up) // control target dials the live listener
	servers := []json.RawMessage{
		rawServer("SV-1", "up server", "127.0.0.1", up),
		rawServer("SV-2", "down server", "127.0.0.1", down),
		rawServer("SV-3", "no address", "", 443),
	}
	mh.runCycle(servers)
	_, targets := mh.snapshot()
	byID := map[string]*mapHealthResult{}
	for _, r := range targets {
		byID[r.ID] = r
	}
	if len(targets) != 4 {
		t.Fatalf("want 4 targets (control + 3 servers), got %d", len(targets))
	}
	if targets[0].Kind != "control" || targets[0].ID != "local:app" {
		t.Fatalf("first target should be the control, got %+v", targets[0])
	}
	if byID["local:app"].Status != "up" {
		t.Fatalf("control: got %q, want up", byID["local:app"].Status)
	}
	if byID["SV-1"].Status != "up" || byID["SV-1"].LatencyMs == nil {
		t.Fatalf("SV-1: got %+v, want up + latency", byID["SV-1"])
	}
	if byID["SV-2"].Status != "down" || byID["SV-2"].DownSince == "" {
		t.Fatalf("SV-2: got %+v, want down + downSince", byID["SV-2"])
	}
	if byID["SV-3"].Status != "unknown" {
		t.Fatalf("SV-3: got %q, want unknown", byID["SV-3"].Status)
	}
	downSince1 := byID["SV-2"].DownSince
	time.Sleep(1100 * time.Millisecond)
	mh.runCycle(servers)
	_, targets2 := mh.snapshot()
	byID2 := map[string]*mapHealthResult{}
	for _, r := range targets2 {
		byID2[r.ID] = r
	}
	if byID2["SV-2"].DownSince != downSince1 {
		t.Fatalf("downSince changed across cycles: %q -> %q, want preserved", downSince1, byID2["SV-2"].DownSince)
	}
	// Recovery clears DownSince.
	mh.runCycle([]json.RawMessage{rawServer("SV-2", "down server", "127.0.0.1", up)})
	_, targets3 := mh.snapshot()
	for _, r := range targets3 {
		if r.ID == "SV-2" {
			if r.Status != "up" || r.DownSince != "" {
				t.Fatalf("recovered SV-2: got %+v, want up + empty downSince", r)
			}
		}
	}
}

func TestMapHealthSnapshotTargetsDedup(t *testing.T) {
	mh := newMapHealth(3000)
	servers := []json.RawMessage{
		rawServer("SV-1", "one", "10.0.0.1", 80),
		rawServer("SV-1", "dupe", "10.0.0.2", 80),
		rawServer("", "no id", "10.0.0.3", 80),
		rawServer("SV-2", "two", "", 443),
	}
	ts := mh.snapshotTargets(servers)
	if len(ts) != 3 {
		t.Fatalf("want control + SV-1 + SV-2 = 3 targets, got %d: %+v", len(ts), ts)
	}
	if ts[0].Kind != "control" {
		t.Fatalf("first target must be control, got %+v", ts[0])
	}
}

// v2.40-FIX-D2: refreshIfMissing launches a cycle for servers the cache
// has never probed, even when the cache is not stale.
func TestMapHealthRefreshIfMissing(t *testing.T) {
	up := listenUp(t)
	m := newMapHealth(up)
	m.runCycle(nil) // control only; cache is fresh now
	servers := []json.RawMessage{rawServer("SV-1", "one", "127.0.0.1", up)}
	m.refreshIfMissing(func() []json.RawMessage { return servers })
	found := false
	deadline := time.Now().Add(6 * time.Second)
	for !found {
		_, targets := m.snapshot()
		for _, r := range targets {
			if r.ID == "SV-1" {
				found = true
			}
		}
		if !found {
			if time.Now().After(deadline) {
				t.Fatalf("refreshIfMissing did not probe the missing server")
			}
			time.Sleep(100 * time.Millisecond)
		}
	}
	// Nothing missing anymore: no new cycle is launched.
	m.mu.RLock()
	at := m.checkedAt
	m.mu.RUnlock()
	m.refreshIfMissing(func() []json.RawMessage { return servers })
	time.Sleep(500 * time.Millisecond)
	m.mu.RLock()
	after := m.checkedAt
	m.mu.RUnlock()
	if !after.Equal(at) {
		t.Fatalf("refreshIfMissing launched a cycle with nothing missing")
	}
}

// v2.40-FIX-D2: hasResultsFor is false before any cycle and true only
// once every listed server has a probe result.
func TestMapHealthHasResultsFor(t *testing.T) {
	up := listenUp(t)
	m := newMapHealth(up)
	if m.hasResultsFor(nil) {
		t.Fatalf("no cycle yet: want false")
	}
	m.runCycle(nil)
	if !m.hasResultsFor(nil) {
		t.Fatalf("control-only cycle: want true for an empty list")
	}
	if m.hasResultsFor([]string{"SV-9"}) {
		t.Fatalf("unprobed server: want false")
	}
	m.runCycle([]json.RawMessage{rawServer("SV-9", "nine", "127.0.0.1", up)})
	if !m.hasResultsFor([]string{"SV-9"}) {
		t.Fatalf("probed server: want true")
	}
}

// v2.40-FIX-D3: the scope filter keeps the control + in-scope servers
// only, and hides every server from employees.
func TestMapHealthScopeFilter(t *testing.T) {
	targets := []*mapHealthResult{
		{mapHealthTarget: mapHealthTarget{ID: "local:app", Kind: "control"}, Status: "up"},
		{mapHealthTarget: mapHealthTarget{ID: "SV-1", Name: "one", Host: "10.0.0.1", Port: 80, Kind: "server"}, Status: "up"},
		{mapHealthTarget: mapHealthTarget{ID: "SV-2", Name: "two", Host: "10.0.0.2", Port: 80, Kind: "server"}, Status: "down"},
	}
	ids := func(rs []*mapHealthResult) []string {
		out := make([]string, 0, len(rs))
		for _, r := range rs {
			out = append(out, r.ID)
		}
		return out
	}
	scoped := filterMapHealthTargets(targets, roleView{serversScoped: true, serverScope: []string{"SV-1"}})
	if got := ids(scoped); len(got) != 2 || got[0] != "local:app" || got[1] != "SV-1" {
		t.Fatalf("scoped view: got %v, want [local:app SV-1]", got)
	}
	if scoped[1].Host != "10.0.0.1" {
		t.Fatalf("scoped view: in-scope host must stay, got %q", scoped[1].Host)
	}
	emp := filterMapHealthTargets(targets, roleView{employee: true})
	if got := ids(emp); len(got) != 1 || got[0] != "local:app" {
		t.Fatalf("employee view: got %v, want [local:app]", got)
	}
	full := filterMapHealthTargets(targets, fullView())
	if len(full) != 3 {
		t.Fatalf("supervisor view: got %d targets, want 3", len(full))
	}
}

// v2.40-FIX-D2/D3: the handler reports complete=false before any cycle
// covers the servers, complete=true after, and scopes targets per token.
func TestHandleMapHealthScopeAndComplete(t *testing.T) {
	up := listenUp(t)
	down := closedPort(t)
	dir := t.TempDir()
	s := &server{
		state:       emptyState(),
		dir:         dir,
		dataPath:    dir + "/kb-data.json",
		backupDir:   dir + "/backups",
		adminPath:   dir + "/admin.json",
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
		mapHealth:   newMapHealth(up),
	}
	s.admin.Sup = adminPwCreds{Salt: "00112233445566778899aabbccddeeff", Hash: testSupHash}
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	s.adminTokens["test-op-scoped"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-SW1", RoleID: "role-sw", ServerScope: []string{"SV-1"}}
	s.adminTokens["test-op-emp"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "U-1", RoleID: "role-emp"}
	s.state.Servers = []json.RawMessage{
		rawServer("SV-1", "one", "127.0.0.1", up),
		rawServer("SV-2", "two", "127.0.0.1", down),
	}
	call := func(tok string) (int, map[string]any) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/map-health?token="+tok, nil)
		rec := httptest.NewRecorder()
		s.handleMapHealth(rec, req)
		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("bad json for token %s: %v", tok, err)
		}
		return rec.Code, body
	}
	idsOf := func(body map[string]any) []string {
		ts, _ := body["targets"].([]any)
		out := []string{}
		for _, x := range ts {
			if m, ok := x.(map[string]any); ok {
				out = append(out, m["id"].(string))
			}
		}
		return out
	}
	// Before any cycle: incomplete, and no server targets at all.
	// Hold the cycle lock so the background refresh the handler kicks
	// off cannot complete (or even start) before the snapshot — the
	// pre-cycle response must be deterministic, not a scheduling race.
	s.mapHealth.cycleMu.Lock()
	code, body := call("test-sup-token")
	s.mapHealth.cycleMu.Unlock()
	if code != 200 || body["complete"] != false {
		t.Fatalf("pre-cycle sup: code=%d complete=%v, want 200/false", code, body["complete"])
	}
	if got := idsOf(body); len(got) != 0 {
		t.Fatalf("pre-cycle sup: targets=%v, want none", got)
	}
	// One synchronous cycle, then every caller sees complete=true.
	s.mapHealth.runCycle(s.mapHealthTargets())
	code, body = call("test-sup-token")
	if code != 200 || body["complete"] != true {
		t.Fatalf("sup: code=%d complete=%v, want 200/true", code, body["complete"])
	}
	if got := idsOf(body); len(got) != 3 {
		t.Fatalf("sup: targets=%v, want control + SV-1 + SV-2", got)
	}
	code, body = call("test-op-scoped")
	if code != 200 || body["complete"] != true {
		t.Fatalf("scoped op: code=%d complete=%v, want 200/true", code, body["complete"])
	}
	if got := idsOf(body); len(got) != 2 || got[0] != "local:app" || got[1] != "SV-1" {
		t.Fatalf("scoped op: targets=%v, want [local:app SV-1]", got)
	}
	if strings.Contains(string(mustJSON(t, body)), "SV-2") {
		t.Fatalf("scoped op: response leaks the out-of-scope server")
	}
	code, body = call("test-op-emp")
	if code != 200 {
		t.Fatalf("employee: code=%d, want 200", code)
	}
	if got := idsOf(body); len(got) != 1 || got[0] != "local:app" {
		t.Fatalf("employee: targets=%v, want [local:app]", got)
	}
	// No token at all: supervisor is set, so 401.
	req := httptest.NewRequest(http.MethodGet, "/api/map-health", nil)
	rec := httptest.NewRecorder()
	s.handleMapHealth(rec, req)
	if rec.Code != 401 {
		t.Fatalf("no token: code=%d, want 401", rec.Code)
	}
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return b
}
func TestMapHealthMaybeRefresh(t *testing.T) {
	m := newMapHealth(3999)
	// Fresh data -> no refresh is launched.
	m.mu.Lock()
	m.checkedAt = time.Now()
	m.mu.Unlock()
	m.maybeRefresh(func() []json.RawMessage { return nil })
	// Stale data (zero checkedAt) -> a background cycle runs.
	m.mu.Lock()
	m.checkedAt = time.Time{}
	m.mu.Unlock()
	m.maybeRefresh(func() []json.RawMessage { return nil })
	deadline := time.Now().Add(6 * time.Second)
	for {
		m.mu.RLock()
		got := m.checkedAt
		m.mu.RUnlock()
		if !got.IsZero() {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("maybeRefresh did not run a cycle")
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func TestHandleMapHealthCompleteAfterLateServers(t *testing.T) {
	// v2.40-FIX-D2 (follow-up regression): a cycle that ran while the state
	// had no servers must NOT make a later response "complete" — servers
	// that arrived after the cycle (e.g. via a pilot sync) are unprobed
	// until the next cycle finishes, and the live bar must show
	// "در حال بررسی…" meanwhile, not "۱ در دسترس • ۰ قطع • ۰ نامشخص".
	up := listenUp(t)
	down := closedPort(t)
	dir := t.TempDir()
	s := &server{
		state:       emptyState(),
		dir:         dir,
		dataPath:    dir + "/kb-data.json",
		backupDir:   dir + "/backups",
		adminPath:   dir + "/admin.json",
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
		mapHealth:   newMapHealth(up),
	}
	s.admin.Sup = adminPwCreds{Salt: "00112233445566778899aabbccddeeff", Hash: testSupHash}
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	call := func(tok string) (int, map[string]any) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/map-health?token="+tok, nil)
		rec := httptest.NewRecorder()
		s.handleMapHealth(rec, req)
		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("bad json: %v", err)
		}
		return rec.Code, body
	}
	// Cycle 1: state has no servers — only the control is probed.
	s.mapHealth.runCycle(s.mapHealthTargets())
	code, body := call("test-sup-token")
	if code != 200 || body["complete"] != true {
		t.Fatalf("no servers yet: code=%d complete=%v, want 200/true", code, body["complete"])
	}
	// Servers arrive after the cycle (pilot sync). The handler's background
	// refresh is held off with the cycle lock so this response is
	// deterministic: the cache still holds only the control.
	s.state.Servers = []json.RawMessage{
		rawServer("SV-1", "one", "127.0.0.1", up),
		rawServer("SV-2", "two", "127.0.0.1", down),
	}
	s.mapHealth.cycleMu.Lock()
	code, body = call("test-sup-token")
	s.mapHealth.cycleMu.Unlock()
	if code != 200 || body["complete"] != false {
		t.Fatalf("servers arrived after cycle: code=%d complete=%v, want 200/false", code, body["complete"])
	}
	if ts, _ := body["targets"].([]any); len(ts) != 1 {
		t.Fatalf("servers arrived after cycle: targets=%d, want 1 (control only)", len(ts))
	}
	// One synchronous cycle with the servers present: complete again.
	s.mapHealth.runCycle(s.mapHealthTargets())
	code, body = call("test-sup-token")
	if code != 200 || body["complete"] != true {
		t.Fatalf("after cycle with servers: code=%d complete=%v, want 200/true", code, body["complete"])
	}
	if ts, _ := body["targets"].([]any); len(ts) != 3 {
		t.Fatalf("after cycle with servers: targets=%d, want 3", len(ts))
	}
}
