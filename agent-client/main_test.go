package main

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// ---------- hostname validation (pcNNNN) ----------

func TestValidateHostname(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"pc0001", "pc0001", true},
		{"pc9999", "pc9999", true},
		{"PC0123", "pc0123", true},  // normalised to lower-case
		{" pc0456 ", "pc0456", true}, // trimmed
		{"pc123", "", false},        // only 3 digits
		{"pc12345", "", false},      // 5 digits
		{"pc12a4", "", false},       // letter inside
		{"desktop-1", "", false},
		{"", "", false},
	}
	for _, c := range cases {
		got, ok := ValidateHostname(c.in)
		if ok != c.ok {
			t.Errorf("ValidateHostname(%q): ok=%v, want %v", c.in, ok, c.ok)
		}
		if c.ok && got != c.want {
			t.Errorf("ValidateHostname(%q): got %q, want %q", c.in, got, c.want)
		}
	}
}

// ---------- username / national-ID format hint ----------

func TestBareUsername(t *testing.T) {
	cases := []struct{ in, want string }{
		{`SHAHRDARI\1389296078`, "1389296078"},
		{`testuser`, "testuser"},
		{``, ""},
		{`DOM\SUB\user`, "user"},
	}
	for _, c := range cases {
		if got := BareUsername(c.in); got != c.want {
			t.Errorf("BareUsername(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestLooksLikeNationalID(t *testing.T) {
	cases := []struct {
		in   string
		want bool
	}{
		{"1389296078", true},            // exactly 10 digits
		{`SHAHRDARI\1389296078`, true},  // domain prefix stripped first
		{"testuser", false},
		{"123456789", false},   // 9 digits
		{"12345678901", false}, // 11 digits
		{"138929607a", false},  // letter inside
		{"", false},
	}
	for _, c := range cases {
		if got := LooksLikeNationalID(c.in); got != c.want {
			t.Errorf("LooksLikeNationalID(%q) = %v, want %v", c.in, got, c.want)
		}
	}
}

// ---------- config ----------

func writeTempConfig(t *testing.T, content string) string {
	t.Helper()
	dir := t.TempDir()
	p := filepath.Join(dir, "agent-config.json")
	if err := os.WriteFile(p, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoadConfigValid(t *testing.T) {
	p := writeTempConfig(t, `{
		"server_url": "http://192.168.1.10:3000/api/agents/inventory",
		"token": "secret-token",
		"jitter_seconds_max": 60,
		"retries": 2,
		"timeout_seconds": 10
	}`)
	cfg, err := LoadConfig(p)
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if cfg.ServerURL != "http://192.168.1.10:3000/api/agents/inventory" || cfg.Token != "secret-token" {
		t.Errorf("unexpected config: %+v", cfg)
	}
	if cfg.JitterSecondsMax != 60 || cfg.Retries != 2 || cfg.TimeoutSeconds != 10 {
		t.Errorf("defaults/values wrong: %+v", cfg)
	}
}

func TestLoadConfigErrors(t *testing.T) {
	// missing token
	p := writeTempConfig(t, `{"server_url": "http://x:3000/api/agents/inventory"}`)
	if _, err := LoadConfig(p); err == nil || !strings.Contains(err.Error(), "token") {
		t.Errorf("missing token should error, got %v", err)
	}
	// bad URL scheme
	p = writeTempConfig(t, `{"server_url": "192.168.1.10:3000/x", "token": "t"}`)
	if _, err := LoadConfig(p); err == nil || !strings.Contains(err.Error(), "http") {
		t.Errorf("bad URL should error, got %v", err)
	}
	// invalid JSON
	p = writeTempConfig(t, `{not json`)
	if _, err := LoadConfig(p); err == nil {
		t.Errorf("invalid JSON should error")
	}
	// missing file
	if _, err := LoadConfig("/nonexistent-dir/agent-config.json"); err == nil {
		t.Errorf("missing file should error")
	}
}

func TestLoadConfigDefaults(t *testing.T) {
	p := writeTempConfig(t, `{"server_url": "https://srv/api/agents/inventory", "token": "t"}`)
	cfg, err := LoadConfig(p)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.JitterSecondsMax != 300 || cfg.Retries != 3 || cfg.TimeoutSeconds != 30 {
		t.Errorf("defaults not applied: %+v", cfg)
	}
}

// ---------- jitter / backoff ----------

func TestJitterBounds(t *testing.T) {
	rng := rand.New(rand.NewSource(42))
	for i := 0; i < 1000; i++ {
		d := jitter(300, rng)
		if d < 0 || d > 300*time.Second {
			t.Fatalf("jitter out of bounds: %v", d)
		}
	}
	if jitter(0, rng) != 0 || jitter(-5, rng) != 0 {
		t.Errorf("jitter(<=0) must be 0")
	}
}

func TestBackoff(t *testing.T) {
	if backoff(1) != 2*time.Second || backoff(2) != 4*time.Second || backoff(3) != 8*time.Second {
		t.Errorf("backoff sequence wrong: %v %v %v", backoff(1), backoff(2), backoff(3))
	}
	if backoff(99) != 60*time.Second {
		t.Errorf("backoff must cap at 60s, got %v", backoff(99))
	}
}

// ---------- sender ----------

func fakeInventory() *Inventory {
	inv, _ := NewCollector().Collect()
	inv.Hostname = "pc0123"
	inv.LoggedUser = `SHAHRDARI\1389296078`
	inv.LoggedUserIsNationalID = LooksLikeNationalID(inv.LoggedUser)
	return inv
}

func TestSendInventorySuccess(t *testing.T) {
	var gotAuth, gotAgent string
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotAgent = r.Header.Get("User-Agent")
		if r.URL.Path != "/api/agents/inventory" {
			t.Errorf("wrong path: %s", r.URL.Path)
		}
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Errorf("decode: %v", err)
		}
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()

	cfg := Config{ServerURL: srv.URL + "/api/agents/inventory", Token: "tok-123", TimeoutSeconds: 5}
	inv := fakeInventory()
	if err := sendWithRetry(cfg, inv, func(string, ...any) {}); err != nil {
		t.Fatalf("sendWithRetry: %v", err)
	}
	if gotAuth != "Bearer tok-123" {
		t.Errorf("Authorization = %q, want Bearer tok-123", gotAuth)
	}
	if !strings.HasPrefix(gotAgent, "kb-agent-client/") {
		t.Errorf("User-Agent = %q", gotAgent)
	}
	if got["hostname"] != "pc0123" {
		t.Errorf("hostname = %v", got["hostname"])
	}
	if got["loggedInUser"] != `SHAHRDARI\1389296078` {
		t.Errorf("loggedInUser = %v", got["loggedInUser"])
	}
	if got["loggedUserIsNationalId"] != true {
		t.Errorf("loggedUserIsNationalId = %v, want true", got["loggedUserIsNationalId"])
	}
}

func TestSendInventoryRetryThenSuccess(t *testing.T) {
	var attempts int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if atomic.AddInt32(&attempts, 1) <= 2 {
			w.WriteHeader(http.StatusBadGateway) // transient
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	cfg := Config{ServerURL: srv.URL + "/api/agents/inventory", Token: "t", Retries: 3, TimeoutSeconds: 5}
	if err := sendWithRetry(cfg, fakeInventory(), func(string, ...any) {}); err != nil {
		t.Fatalf("expected success after retries, got %v", err)
	}
	if attempts != 3 {
		t.Errorf("attempts = %d, want 3", attempts)
	}
}

func TestSendInventoryPermanentErrorNoRetry(t *testing.T) {
	var attempts int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&attempts, 1)
		w.WriteHeader(http.StatusUnauthorized) // bad token: permanent
	}))
	defer srv.Close()

	cfg := Config{ServerURL: srv.URL + "/api/agents/inventory", Token: "bad", Retries: 3, TimeoutSeconds: 5}
	err := sendWithRetry(cfg, fakeInventory(), func(string, ...any) {})
	if err == nil {
		t.Fatal("expected error on 401")
	}
	if attempts != 1 {
		t.Errorf("401 must not be retried: attempts = %d, want 1", attempts)
	}
}

func TestSendInventoryAlwaysFailing(t *testing.T) {
	var attempts int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&attempts, 1)
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer srv.Close()

	cfg := Config{ServerURL: srv.URL + "/api/agents/inventory", Token: "t", Retries: 2, TimeoutSeconds: 5}
	err := sendWithRetry(cfg, fakeInventory(), func(string, ...any) {})
	if err == nil {
		t.Fatal("expected error after exhausting retries")
	}
	if attempts != 3 { // 1 initial + 2 retries
		t.Errorf("attempts = %d, want 3", attempts)
	}
}

// ---------- fake collector / payload ----------

func TestFakeCollector(t *testing.T) {
	inv, err := NewCollector().Collect()
	if err != nil {
		t.Fatalf("Collect: %v", err)
	}
	if inv.Hostname == "" || inv.Serial == "" {
		t.Errorf("hostname/serial must be set: %+v", inv)
	}
	if len(inv.CPUs) == 0 || len(inv.Memory) == 0 || len(inv.Disks) == 0 {
		t.Errorf("fake inventory is missing sections: %+v", inv)
	}
	if inv.Computer.TotalRAMGB == 0 {
		t.Errorf("total RAM must be > 0")
	}
}

func TestPayloadJSONRoundTrip(t *testing.T) {
	inv := fakeInventory()
	data, err := json.Marshal(inv)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var back Inventory
	if err := json.Unmarshal(data, &back); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if back.Hostname != "pc0123" || back.LoggedUser != inv.LoggedUser || back.LoggedUserIsNationalID != true {
		t.Errorf("round-trip lost fields: %+v", back)
	}
	if back.Serial != inv.Serial {
		t.Errorf("serial lost in round-trip")
	}
	fmt.Println("sample payload bytes:", len(data))
}
