package main

// Backup-retention tests (v2.84-BACKUP-KEEP): the encrypted-backup prune
// must honor the supervisor-configured retention.backupKeep, not a
// hardcoded 30.

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// تست هرس بکاپ: backupKeep=2 یعنی بعد از یک بکاپ تازه فقط ۲ فایل بماند.
// Test: with backupKeep=2, one fresh backup leaves exactly 2 files.
func TestBackupPruneHonorsBackupKeep(t *testing.T) {
	s := newStoreServer(t)
	rec := adPost(t, s, s.handleRetention, map[string]any{
		"token": "test-sup-token", "archiveAfterDays": 180,
		"purgeTrashAfterDays": 30, "backupKeep": 2, "backupIntervalH": 6,
	})
	if rec.Code != 200 {
		t.Fatalf("retention set: %d %s", rec.Code, rec.Body.String())
	}
	// Three old fake backups (older stamps sort first).
	if err := os.MkdirAll(s.backupDir, 0755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{
		"kb-data-2020-01-01-0000.db.enc",
		"kb-data-2020-01-02-0000.db.enc",
		"kb-data-2020-01-03-0000.db.enc",
	} {
		if err := os.WriteFile(filepath.Join(s.backupDir, name), []byte("fake-old-backup"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	s.backupEncryptedLocked()
	ents, err := os.ReadDir(s.backupDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(ents) != 2 {
		var names []string
		for _, e := range ents {
			names = append(names, e.Name())
		}
		t.Fatalf("want 2 backups kept (backupKeep=2), got %d: %v", len(ents), names)
	}
	// The two oldest must be pruned; the newest old one + the fresh
	// backup (current-minute stamp) must remain.
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), "kb-data-2020-01-01") || strings.HasPrefix(e.Name(), "kb-data-2020-01-02") {
			t.Fatalf("old backup %s was not pruned", e.Name())
		}
	}
	kept := false
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), "kb-data-2020-01-03") {
			kept = true
		}
	}
	if !kept {
		t.Fatalf("newest old backup kb-data-2020-01-03 was pruned; kept: %v", ents)
	}
}

// تست پیش‌فرض هرس: بدون تنظیم backupKeep، ۳۰ بکاپ نگه داشته می‌شود.
// Test: with default retention, 30 backups are kept.
func TestBackupPruneDefaultKeeps30(t *testing.T) {
	s := newStoreServer(t)
	if got := s.getRetention().BackupKeep; got != 30 {
		t.Fatalf("default backupKeep: want 30, got %d", got)
	}
	// 31 old fake backups + 1 fresh = 32; prune must leave exactly 30.
	if err := os.MkdirAll(s.backupDir, 0755); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 31; i++ {
		name := "kb-data-2020-01-" + twoDigits(i) + "-0000.db.enc"
		if err := os.WriteFile(filepath.Join(s.backupDir, name), []byte("fake-old-backup"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	s.backupEncryptedLocked()
	ents, err := os.ReadDir(s.backupDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(ents) != 30 {
		t.Fatalf("want 30 backups kept by default, got %d", len(ents))
	}
}

func twoDigits(n int) string {
	if n < 10 {
		return "0" + string(rune('0'+n))
	}
	return string(rune('0'+n/10)) + string(rune('0'+n%10))
}
