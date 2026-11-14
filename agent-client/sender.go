package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"time"
)

// jitter returns a random duration in [0, maxSeconds].
// Used once before the first send so a fleet of ~1000 PCs does not
// hammer the server in the same second (boot storm / 09:00 task).
func jitter(maxSeconds int, rng *rand.Rand) time.Duration {
	if maxSeconds <= 0 {
		return 0
	}
	return time.Duration(rng.Intn(maxSeconds+1)) * time.Second
}

// backoff returns the wait before attempt n (1-based): 2s, 4s, 8s, ...
// capped at 60s. The shift is clamped so huge attempt numbers cannot
// overflow the integer shift (1<<99 overflows to 0).
func backoff(attempt int) time.Duration {
	if attempt > 6 {
		attempt = 6 // 2^6 = 64s, capped to 60s below
	}
	if attempt < 1 {
		attempt = 1
	}
	d := time.Duration(1<<uint(attempt)) * time.Second // attempt 1 -> 2s
	if d > 60*time.Second {
		d = 60 * time.Second
	}
	return d
}

// sendInventory POSTs the inventory once. 2xx is success.
// 4xx is a permanent failure (bad token / bad payload: no retry).
// 5xx and network errors are transient (caller retries).
func sendInventory(client *http.Client, cfg Config, inv *Inventory) error {
	body, err := json.Marshal(inv)
	if err != nil {
		return fmt.Errorf("ساخت JSON: %w", err)
	}
	req, err := http.NewRequest(http.MethodPost, cfg.ServerURL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("ساخت درخواست: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+cfg.Token)
	req.Header.Set("User-Agent", "kb-agent-client/"+Version)

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("ارسال به سرور: %w", err)
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, resp.Body) // drain so the connection can be reused

	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		return nil
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		return &permanentError{status: resp.StatusCode}
	default:
		return fmt.Errorf("سرور خطای %d برگرداند", resp.StatusCode)
	}
}

// permanentError marks a failure that retrying will not fix.
type permanentError struct{ status int }

func (e *permanentError) Error() string {
	return fmt.Sprintf("خطای دائمی از سرور (HTTP %d) — retry بی‌فایده است؛ کانفیگ/توکن را چک کنید", e.status)
}

// sendWithRetry sends the inventory with exponential backoff.
// It returns nil on success, or the last error after all attempts.
// log is called with human-readable progress lines.
func sendWithRetry(cfg Config, inv *Inventory, log func(string, ...any)) error {
	client := &http.Client{Timeout: time.Duration(cfg.TimeoutSeconds) * time.Second}
	var err error
	for attempt := 0; attempt <= cfg.Retries; attempt++ {
		if attempt > 0 {
			wait := backoff(attempt)
			log("تلاش %d ناموفق بود (%v)؛ %s دیگر دوباره تلاش می‌کنم…", attempt, err, wait)
			time.Sleep(wait)
		}
		err = sendInventory(client, cfg, inv)
		if err == nil {
			if attempt > 0 {
				log("ارسال در تلاش %d موفق شد.", attempt+1)
			}
			return nil
		}
		if _, permanent := err.(*permanentError); permanent {
			return err
		}
	}
	return fmt.Errorf("ارسال بعد از %d تلاش ناموفق ماند: %w", cfg.Retries+1, err)
}
