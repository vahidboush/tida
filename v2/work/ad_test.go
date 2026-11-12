// ad_test.go — unit tests for the AD integration (no LDAP server needed).
package main

import (
	"strings"
	"testing"
)

const testSupHash = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

// تست رفت‌وبرگشت رمزنگاری رمز سرویس AD.
// Test: AD service password encrypt round-trip.
func TestADEncryptRoundTrip(t *testing.T) {
	enc, salt, err := adEncryptServicePassword(testSupHash, "SvcPass123!")
	if err != nil {
		t.Fatalf("encrypt: %v", err)
	}
	if enc == "" || salt == "" {
		t.Fatalf("empty enc/salt")
	}
	pt, err := adDecryptServicePassword(testSupHash, enc, salt)
	if err != nil {
		t.Fatalf("decrypt: %v", err)
	}
	if pt != "SvcPass123!" {
		t.Fatalf("round-trip mismatch: %q", pt)
	}
	// Wrong supervisor hash must not decrypt.
	if _, err := adDecryptServicePassword("fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210", enc, salt); err == nil {
		t.Fatalf("decrypt with wrong sup hash succeeded")
	}
	// Wrong salt must not decrypt.
	if _, err := adDecryptServicePassword(testSupHash, enc, "00112233445566778899aabbccddeeff"); err == nil {
		t.Fatalf("decrypt with wrong salt succeeded")
	}
	// No supervisor hash -> refuse to store a service password.
	if _, _, err := adEncryptServicePassword("", "x"); err == nil {
		t.Fatalf("encrypt without sup hash succeeded")
	}
}

// تست تغییر رمز سرپرست: اعتبار AD یتیم نمی‌شود.
// Test: changing the supervisor password must not orphan AD credentials.
func TestADReencryptOnSupChange(t *testing.T) {
	// v2: the AD service password is keyed by the stable ADKeySeed, not
	// by the supervisor hash — changing the supervisor password must
	// NOT orphan the AD credentials (and re-encrypt is a no-op).
	s := &server{admin: adminCreds{Sup: adminPwCreds{Hash: testSupHash}}}
	key, err := s.adSeedKey()
	if err != nil {
		t.Fatal(err)
	}
	enc, salt, err := adEncryptWithKey(key, "SvcPass123!")
	if err != nil {
		t.Fatal(err)
	}
	s.admin.AD = adSettings{EncPassword: enc, EncSalt: salt}
	newHash := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	s.adReencryptForNewSupHash(testSupHash, newHash)
	// Supervisor hash changed: the service password must still decrypt.
	s.admin.Sup.Hash = newHash
	pt, err := s.adDecryptServicePasswordForServer(s.admin.AD)
	if err != nil || pt != "SvcPass123!" {
		t.Fatalf("seed-keyed decrypt after sup change failed: pt=%q err=%v", pt, err)
	}
}

// تست ساخت رمز موقت (یکا و طول).
// Test: temporary password generation (uniqueness and length).
func TestGenTempPassword(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 100; i++ {
		pw, err := genTempPassword()
		if err != nil {
			t.Fatal(err)
		}
		if len(pw) != 12 {
			t.Fatalf("length %d", len(pw))
		}
		if !strings.ContainsAny(pw, tempPwUpper) || !strings.ContainsAny(pw, tempPwLower) ||
			!strings.ContainsAny(pw, tempPwDigit) || !strings.ContainsAny(pw, tempPwSymbol) {
			t.Fatalf("missing character class: %q", pw)
		}
		if seen[pw] {
			t.Fatalf("duplicate temp password")
		}
		seen[pw] = true
	}
	if !validTempPassword("Abcdef12!@#") || validTempPassword("short") {
		t.Fatalf("validTempPassword wrong")
	}
}

// تست کدگذاری رمز یونیکد به UTF-16LE برای AD.
// Test: Unicode password encoding to UTF-16LE for AD.
func TestEncodeUnicodePwd(t *testing.T) {
	got := encodeUnicodePwd("Ab1!")
	// " A b 1 ! " quoted, UTF-16LE: 22 00 41 00 62 00 31 00 21 00 22 00
	want := []byte{0x22, 0x00, 0x41, 0x00, 0x62, 0x00, 0x31, 0x00, 0x21, 0x00, 0x22, 0x00}
	if len(got) != len(want) {
		t.Fatalf("len %d want %d", len(got), len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("byte %d: got %02x want %02x", i, got[i], want[i])
		}
	}
}

// تست کمکی‌های CN/DN.
// Test: CN/DN helpers.
func TestCNDNHelpers(t *testing.T) {
	dn := "CN=مسعود محمدیان,OU=People,DC=shahrdari,DC=local"
	if got := cnOfDN(dn); got != "CN=مسعود محمدیان" {
		t.Fatalf("cnOfDN: %q", got)
	}
	if got := ouOfDN(dn); got != "OU=People,DC=shahrdari,DC=local" {
		t.Fatalf("ouOfDN: %q", got)
	}
	if got := ouOfDN("CN=x,DC=shahrdari,DC=local"); got != "DC=shahrdari,DC=local" {
		t.Fatalf("ouOfDN single: %q", got)
	}
	if cnOfDN("not a dn") != "" || ouOfDN("CN=only") != "" {
		t.Fatalf("bad DN should give empty")
	}
}

// تست اعتبارسنجی تنظیمات AD.
// Test: AD settings validation.
func TestADValidateSettings(t *testing.T) {
	good := adSettings{Enabled: true, Host: "dc1.shahrdari.local", Port: 636, UseTLS: true,
		BaseDN: "DC=shahrdari,DC=local", BindDN: "CN=svc-kb,OU=ServiceAccounts,DC=shahrdari,DC=local",
		OUMap: map[string]string{"منطقه ۱": "OU=Region1,DC=shahrdari,DC=local"}}
	if err := adValidateSettings(good); err != nil {
		t.Fatalf("good settings rejected: %v", err)
	}
	bad := []adSettings{
		{Host: "bad host!", BaseDN: "DC=x,DC=y", BindDN: "CN=a,DC=x,DC=y"},
		{Host: "dc1", Port: 70000, BaseDN: "DC=x,DC=y", BindDN: "CN=a,DC=x,DC=y"},
		{Host: "dc1", BaseDN: "not a dn", BindDN: "CN=a,DC=x,DC=y"},
		{Host: "dc1", BaseDN: "DC=x,DC=y", BindDN: "not a dn"},
		{Host: "dc1", BaseDN: "DC=x,DC=y", BindDN: "CN=a,DC=x,DC=y", OUMap: map[string]string{"u": "bad ou"}},
	}
	for i, st := range bad {
		if err := adValidateSettings(st); err == nil {
			t.Fatalf("bad settings #%d accepted", i)
		}
	}
}

// تست پورت مؤثر AD (۶۳۶ برای TLS و ۳۸۹ برای ساده).
// Test: AD effective port (636 for TLS, 389 for plain).
func TestADEffectivePort(t *testing.T) {
	if (adSettings{UseTLS: true}).effectivePort() != 636 {
		t.Fatalf("LDAPS default port")
	}
	if (adSettings{}).effectivePort() != 389 {
		t.Fatalf("LDAP default port")
	}
	if (adSettings{Port: 1636, UseTLS: true}).effectivePort() != 1636 {
		t.Fatalf("explicit port")
	}
}
