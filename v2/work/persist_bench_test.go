// persist_bench_test.go — v2.4.4: benchmark persistStateLocked (the write path
// behind POST /api/records and POST /api/state). Run:
//
//	go test -run=^$ -bench=BenchmarkPersist -benchtime=20x -count=1 .
//
// Kept as a regression guard: the persist path must stay O(changed), not
// O(state), per write.
package main

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"testing"
	"time"
)

// ساخت سرور تستی با n کاربر برای بنچمارک.
// Builds a test server with n users for benchmarks.
func benchServer(b *testing.B, nUsers int) *server {
	b.Helper()
	dir := b.TempDir()
	s := &server{
		state:       emptyState(),
		dir:         dir,
		dataPath:    filepath.Join(dir, "kb-data.json"),
		dbPath:      filepath.Join(dir, "kb-data.db"),
		backupDir:   filepath.Join(dir, "backups"),
		adminPath:   filepath.Join(dir, "admin.json"),
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
		portalFails: map[string]adminFail{},
		limiter:     newRateLimiter(),
		metrics:     &serverMetrics{startedAt: time.Now()},
	}
	if err := s.openStore(); err != nil {
		b.Fatalf("openStore: %v", err)
	}
	s.state.normalize()
	s.state.Version = 7
	for i := 0; i < nUsers; i++ {
		raw, _ := json.Marshal(map[string]any{
			"id": fmt.Sprintf("U-bench-%05d", i), "firstName": "کاربر",
			"lastName": fmt.Sprintf("بنچمارک %05d", i), "unit": "منطقه ۱",
			"internalPhone": "2000", "status": "active",
		})
		s.state.Users = append(s.state.Users, raw)
	}
	for i := 0; i < 15; i++ {
		raw, _ := json.Marshal(map[string]any{
			"id": fmt.Sprintf("T-bench-%02d", i), "code": fmt.Sprintf("T-%02d", i),
			"title": "تیکت بنچمارک", "status": "open",
		})
		s.state.Tickets = append(s.state.Tickets, raw)
	}
	s.mu.Lock()
	if err := s.persistStateLocked(); err != nil {
		s.mu.Unlock()
		b.Fatalf("initial persist: %v", err)
	}
	s.mu.Unlock()
	return s
}

// بنچمارک ذخیره وضعیت با n کاربر و changed تغییر.
// Benchmarks state persist with n users and `changed` changes.
func benchPersist(b *testing.B, nUsers, changed int) {
	s := benchServer(b, nUsers)
	// Change `changed` user records in memory, then persist each round.
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		for j := 0; j < changed; j++ {
			idx := (i*changed + j) % nUsers
			raw, _ := json.Marshal(map[string]any{
				"id": fmt.Sprintf("U-bench-%05d", idx), "firstName": "کاربر",
				"lastName": fmt.Sprintf("بنچمارک %05d", idx), "unit": "منطقه ۱",
				"internalPhone": "2000", "status": "active", "bench": i,
			})
			s.state.Users[idx] = raw
		}
		s.mu.Lock()
		if err := s.persistStateLocked(); err != nil {
			s.mu.Unlock()
			b.Fatalf("persist: %v", err)
		}
		s.mu.Unlock()
	}
}

// بنچمارک ذخیره: ۲۰۰ کاربر، ۱ تغییر.
// Benchmark persist: 200 users, 1 change.
func BenchmarkPersist_200Users_1Change(b *testing.B) { benchPersist(b, 200, 1) }

// بنچمارک ذخیره: ۲۰۰ کاربر، ۱۰۰ تغییر.
// Benchmark persist: 200 users, 100 changes.
func BenchmarkPersist_200Users_100Change(b *testing.B) { benchPersist(b, 200, 100) }

// بنچمارک ذخیره: ۱۰ هزار کاربر، ۱ تغییر.
// Benchmark persist: 10k users, 1 change.
func BenchmarkPersist_10kUsers_1Change(b *testing.B) { benchPersist(b, 10000, 1) }

// بنچمارک ذخیره: ۱۰ هزار کاربر، ۱۰۰ تغییر.
// Benchmark persist: 10k users, 100 changes.
func BenchmarkPersist_10kUsers_100Change(b *testing.B) { benchPersist(b, 10000, 100) }
