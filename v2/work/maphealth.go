// v2.40-MAPHEALTH: periodic liveness probing for the system map.
//
// A background checker dials every registered server (host:port from the
// state) plus the app's own server on 127.0.0.1:<port> (control target —
// the one target that is always reachable from the app itself), and keeps
// the last result in memory. GET /api/map-health exposes it; the map
// polls that endpoint while open and colours nodes by LIVE status.
//
// Safety rules:
//   - Only hosts already in the user's own data are probed, plus the
//     localhost control. No external network calls, no DNS surprises:
//     a dial error is reported as "down", a missing host as "unknown".
//   - Short timeouts (2s) and a small worker pool (5): a cycle never
//     blocks startup or any request path; results are in-memory only and
//     are never written back into the persisted state.
//   - Auth follows /api/servers/check: a valid sup/op token, or open on
//     a fresh server without a supervisor password (checkAllowed).
package main

import (
	"encoding/json"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// mapHealthTarget is one probe target: a registered server, or the
// localhost control ("local:app").
type mapHealthTarget struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Host string `json:"host"`
	Port int    `json:"port"`
	Kind string `json:"kind"` // "server" | "control"
}

// mapHealthResult is the last probe result for one target.
type mapHealthResult struct {
	mapHealthTarget
	Status    string `json:"status"` // "up" | "down" | "unknown"
	LastCheck string `json:"lastCheck"`
	LatencyMs *int64 `json:"latencyMs,omitempty"`
	DownSince string `json:"downSince,omitempty"`
}

const (
	mapHealthInterval = 5 * time.Minute
	mapHealthTimeout  = 2 * time.Second
	mapHealthWorkers  = 5
)

// mapHealth holds the last probe results in memory.
type mapHealth struct {
	mu        sync.RWMutex
	results   map[string]*mapHealthResult
	checkedAt time.Time
	port      int        // the app's own listen port (control target)
	cycleMu   sync.Mutex // guards against overlapping probe cycles
}

func newMapHealth(port int) *mapHealth {
	return &mapHealth{results: map[string]*mapHealthResult{}, port: port}
}

// probeTarget dials host:port once. An empty host is "unknown" (nothing
// to dial — the record has no address); a dial error is "down"; a
// successful connect is "up" with the dial latency in ms.
func probeTarget(t mapHealthTarget, timeout time.Duration) (status string, ms *int64) {
	host := strings.TrimSpace(t.Host)
	if host == "" {
		return "unknown", nil
	}
	port := t.Port
	if port == 0 {
		port = 80
	}
	start := time.Now()
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, strconv.Itoa(port)), timeout)
	lat := time.Since(start).Milliseconds()
	if err != nil {
		return "down", nil
	}
	conn.Close()
	return "up", &lat
}

// snapshotTargets builds the probe list from the state's server records
// (id, name, host, port) plus the localhost control target first.
func (m *mapHealth) snapshotTargets(servers []json.RawMessage) []mapHealthTarget {
	out := []mapHealthTarget{{
		ID: "local:app", Name: "سرور سامانه (این دستگاه)",
		Host: "127.0.0.1", Port: m.port, Kind: "control",
	}}
	seen := map[string]bool{"local:app": true}
	for _, raw := range servers {
		var rec struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			Host string `json:"host"`
			Port int    `json:"port"`
		}
		if json.Unmarshal(raw, &rec) != nil || rec.ID == "" || seen[rec.ID] {
			continue
		}
		seen[rec.ID] = true
		out = append(out, mapHealthTarget{
			ID: rec.ID, Name: rec.Name, Host: strings.TrimSpace(rec.Host),
			Port: rec.Port, Kind: "server",
		})
	}
	return out
}

// runCycle probes every target once (bounded concurrency) and stores the
// results. A target that stays down keeps its first DownSince; a target
// that recovers clears it.
func (m *mapHealth) runCycle(servers []json.RawMessage) {
	targets := m.snapshotTargets(servers)
	now := time.Now().UTC()
	sem := make(chan struct{}, mapHealthWorkers)
	var wg sync.WaitGroup
	type res struct {
		t      mapHealthTarget
		status string
		ms     *int64
	}
	ch := make(chan res, len(targets))
	for _, t := range targets {
		wg.Add(1)
		go func(t mapHealthTarget) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			st, ms := probeTarget(t, mapHealthTimeout)
			ch <- res{t: t, status: st, ms: ms}
		}(t)
	}
	wg.Wait()
	close(ch)
	m.mu.Lock()
	defer m.mu.Unlock()
	m.checkedAt = now
	for r := range ch {
		prev := m.results[r.t.ID]
		nr := &mapHealthResult{
			mapHealthTarget: r.t,
			Status:          r.status,
			LastCheck:       now.Format(time.RFC3339),
			LatencyMs:       r.ms,
		}
		if r.status == "down" {
			if prev != nil && prev.Status == "down" && prev.DownSince != "" {
				nr.DownSince = prev.DownSince
			} else {
				nr.DownSince = now.Format(time.RFC3339)
			}
		}
		m.results[r.t.ID] = nr
	}
}

// snapshot returns a stable copy of the current results (control first,
// then servers by id) plus the last cycle time.
func (m *mapHealth) snapshot() (time.Time, []*mapHealthResult) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]*mapHealthResult, 0, len(m.results))
	for _, r := range m.results {
		cp := *r
		out = append(out, &cp)
	}
	sort.Slice(out, func(i, j int) bool {
		if (out[i].Kind == "control") != (out[j].Kind == "control") {
			return out[i].Kind == "control"
		}
		return out[i].ID < out[j].ID
	})
	return m.checkedAt, out
}

// start runs probe cycles forever: one shortly after boot (a few seconds
// in, so the HTTP listener is already up — the localhost control target
// would otherwise read "down" from the startup race), then every
// mapHealthInterval. Cycles never overlap (tryRunCycle skips when one is
// already running). getServers is called fresh each cycle so servers that
// arrive later via state sync join the next cycle.
func (m *mapHealth) start(getServers func() []json.RawMessage) {
	go func() {
		time.Sleep(5 * time.Second)
		m.tryRunCycle(getServers)
		t := time.NewTicker(mapHealthInterval)
		defer t.Stop()
		for range t.C {
			m.tryRunCycle(getServers)
		}
	}()
}

// tryRunCycle runs one probe cycle unless another is already running.
func (m *mapHealth) tryRunCycle(getServers func() []json.RawMessage) bool {
	if !m.cycleMu.TryLock() {
		return false
	}
	defer m.cycleMu.Unlock()
	m.runCycle(getServers())
	return true
}

// maybeRefresh launches a fresh cycle in the background when the cached
// results are older than a minute — e.g. right after a pilot sync pushes
// servers that were not there at boot. Called from the handler, so the
// map sees new servers within ~a minute without waiting for the 5-minute
// ticker. A no-op when the data is fresh or a cycle is already running.
func (m *mapHealth) maybeRefresh(getServers func() []json.RawMessage) {
	m.mu.RLock()
	stale := time.Since(m.checkedAt) > time.Minute
	m.mu.RUnlock()
	if !stale {
		return
	}
	go m.tryRunCycle(getServers)
}

// refreshIfMissing launches a fresh cycle in the background when the
// state's server list contains ids the cache has never probed — e.g.
// right after a pilot sync pushes servers that were not there at boot.
// Unlike maybeRefresh it does not wait for the 60s staleness threshold,
// so the first full cycle starts as soon as the servers are loaded
// (v2.40-FIX-D2).
func (m *mapHealth) refreshIfMissing(getServers func() []json.RawMessage) {
	servers := getServers()
	m.mu.RLock()
	missing := false
	for _, raw := range servers {
		var rec struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(raw, &rec) != nil || rec.ID == "" {
			continue
		}
		if _, ok := m.results[rec.ID]; !ok {
			missing = true
			break
		}
	}
	m.mu.RUnlock()
	if !missing {
		return
	}
	go m.tryRunCycle(getServers)
}

// hasResultsFor reports whether at least one cycle has run and every id
// in ids has a probe result in the cache — the "complete" flag for the
// live bar, so it can tell "still checking" apart from "checked, these
// are the counts" (v2.40-FIX-D2).
func (m *mapHealth) hasResultsFor(ids []string) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.checkedAt.IsZero() {
		return false
	}
	for _, id := range ids {
		if _, ok := m.results[id]; !ok {
			return false
		}
	}
	return true
}

// filterMapHealthTargets applies the caller's ServerScope to a snapshot,
// the same way /api/state does (filterStateForView, roles.go). The
// localhost control target is always visible — it is the app itself, not
// a registered server. Employees see no servers at all (v2.40-FIX-D3).
func filterMapHealthTargets(targets []*mapHealthResult, v roleView) []*mapHealthResult {
	if v.full {
		return targets
	}
	out := make([]*mapHealthResult, 0, len(targets))
	for _, t := range targets {
		if t.Kind == "control" {
			out = append(out, t)
			continue
		}
		if v.employee {
			continue
		}
		if v.serversScoped && len(v.serverScope) > 0 && !scopeContains(v.serverScope, t.ID) {
			continue
		}
		out = append(out, t)
	}
	return out
}

// visibleServerIDs lists the server ids a caller may see, from the state
// records — the denominator for the "complete" flag. Same scope rule as
// filterMapHealthTargets: a full view sees all, an employee sees none, a
// scoped operator sees only their serverScope (an empty scope list means
// all servers, like /api/state).
func visibleServerIDs(servers []json.RawMessage, v roleView) []string {
	if v.employee {
		return nil
	}
	ids := make([]string, 0, len(servers))
	for _, raw := range servers {
		var rec struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(raw, &rec) != nil || rec.ID == "" {
			continue
		}
		if v.serversScoped && len(v.serverScope) > 0 && !scopeContains(v.serverScope, rec.ID) {
			continue
		}
		ids = append(ids, rec.ID)
	}
	return ids
}

// mapHealthTargets snapshots the server records under the state lock.
func (s *server) mapHealthTargets() []json.RawMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]json.RawMessage, len(s.state.Servers))
	copy(out, s.state.Servers)
	return out
}

// handleMapHealth — GET /api/map-health -> {checkedAt, targets:[...]}.
// Same read rule as /api/servers/check (checkAllowed).
func (s *server) handleMapHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	tok := r.URL.Query().Get("token")
	if tok == "" {
		tok = r.Header.Get("X-KB-Token")
	}
	if !s.checkAllowed(tok, s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	// v2.40-FIX-D2: a stale cache (e.g. servers synced after boot)
	// triggers a background refresh, and a state that lists servers the
	// cache has never seen triggers one immediately, without waiting for
	// the 60s staleness threshold. Either way this response still serves
	// the cache — plus a "complete" flag (below) so the map can tell
	// "still checking" apart from "checked, these are the counts".
	servers := s.mapHealthTargets()
	s.mapHealth.refreshIfMissing(func() []json.RawMessage { return servers })
	s.mapHealth.maybeRefresh(func() []json.RawMessage { return servers })
	checkedAt, targets := s.mapHealth.snapshot()
	// v2.40-FIX-D3: scope the targets like /api/state does — a scoped
	// operator only sees their own servers' host/port + live status.
	view := s.requestView(tok, s.clientIP(r))
	targets = filterMapHealthTargets(targets, view)
	if targets == nil {
		targets = []*mapHealthResult{}
	}
	// v2.40-FIX-D2 (follow-up): "complete" is measured against the servers
	// the requester can see in STATE — not against what the cache already
	// holds. Measuring against the cache made a snapshot with only the
	// control target report complete=true while 20 servers were still
	// unprobed, so the live bar showed "۱ در دسترس • ۰ قطع • ۰ نامشخص" as
	// if it were the final count.
	visible := visibleServerIDs(servers, view)
	checked := ""
	if !checkedAt.IsZero() {
		checked = checkedAt.Format(time.RFC3339)
	}
	writeJSON(w, http.StatusOK, map[string]any{"checkedAt": checked, "targets": targets, "complete": s.mapHealth.hasResultsFor(visible)})
}
