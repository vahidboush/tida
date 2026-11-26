package main

import (
	"encoding/json"
	"net"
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

// v2.40-MAPHEALTH: maybeRefresh launches a cycle only when the cache is stale.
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
