package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"math/rand"
	"os"
	"path/filepath"
	"time"
)

func main() {
	configPath := flag.String("config", "", "مسیر فایل agent-config.json (پیش‌فرض: کنار exe)")
	noJitter := flag.Bool("no-jitter", false, "بدون تأخیر تصادفی قبل از ارسال (برای تست)")
	dryRun := flag.Bool("dry-run", false, "فقط جمع‌آوری و چاپ JSON؛ ارسال نمی‌کند")
	flag.Parse()

	// --- logging: stdout + agent.log next to the exe (best effort) ---
	logFile := setupLogFile()
	if logFile != nil {
		defer logFile.Close()
	}

	fmt.Printf("kb-agent-client %s — شروع\n", Version)

	// --- config ---
	cfg, err := LoadConfig(*configPath)
	if err != nil {
		fatalf("خطا در کانفیگ: %v", err)
	}

	// --- collect ---
	inv, err := NewCollector().Collect()
	if err != nil {
		fatalf("جمع‌آوری اینونتری ناموفق بود: %v", err)
	}

	// --- hostname convention check (pcNNNN) ---
	if _, ok := ValidateHostname(inv.Hostname); !ok {
		log.Printf("هشدار: hostname این سیستم (%q) با قالب سازمان (pc + چهار رقم، مثلاً pc0123) نمی‌خواند — گزارش فرستاده می‌شود ولی سرور نمی‌تواند آن را به‌درستی به دارایی وصل کند.", inv.Hostname)
	} else {
		log.Printf("hostname: %s (قالب pcNNNN درست است)", inv.Hostname)
	}

	// --- logged-in user link (logon name = national ID) ---
	// The client reports only the Windows logon name (which in this
	// organisation IS the 10-digit national ID) and validates its format.
	// A mismatch only warns — the report is still sent.
	switch {
	case inv.LoggedUser == "":
		log.Printf("کاربر لاگین‌کرده پیدا نشد (فیلد خالی می‌ماند).")
	case inv.LoggedUserIsNationalID:
		log.Printf("کاربر لاگین‌کرده %q همان کد ملی ۱۰ رقمی است — سرور مستقیم به رکورد کاربر وصلش می‌کند و بهره‌بردار دارایی پر می‌شود.", inv.LoggedUser)
	default:
		log.Printf("هشدار: کاربر لاگین‌کرده %q قالب کد ملی ۱۰ رقمی ندارد — سرور نمی‌تواند بهره‌بردار این PC را مستقیم وصل کند؛ گزارش فرستاده می‌شود.", inv.LoggedUser)
	}

	if *dryRun {
		data, err := json.MarshalIndent(inv, "", "  ")
		if err != nil {
			fatalf("ساخت JSON: %v", err)
		}
		fmt.Println(string(data))
		fmt.Println("dry-run: ارسال انجام نشد.")
		return
	}

	// --- jitter (boot storm protection for ~1000 PCs) ---
	if !*noJitter && cfg.JitterSecondsMax > 0 {
		rng := rand.New(rand.NewSource(time.Now().UnixNano()))
		wait := jitter(cfg.JitterSecondsMax, rng)
		log.Printf("تأخیر تصادفی %s قبل از ارسال…", wait)
		time.Sleep(wait)
	}

	// --- send with retry ---
	if err := sendWithRetry(cfg, inv, log.Printf); err != nil {
		fatalf("ارسال اینونتری ناموفق بود: %v", err)
	}
	log.Printf("اینونتری %s با موفقیت به سرور فرستاده شد.", inv.Hostname)
}

// setupLogFile opens agent.log next to the exe and tees the standard
// logger into it. Returns the file (or nil if it cannot be created —
// logging to stdout continues in that case).
func setupLogFile() *os.File {
	exe, err := os.Executable()
	if err != nil {
		return nil
	}
	path := filepath.Join(filepath.Dir(exe), "agent.log")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
	if err != nil {
		return nil
	}
	log.SetOutput(io.MultiWriter(os.Stdout, f))
	log.SetFlags(log.LstdFlags)
	return f
}

func fatalf(format string, args ...any) {
	log.Printf("خطای جدی: "+format, args...)
	os.Exit(1)
}
