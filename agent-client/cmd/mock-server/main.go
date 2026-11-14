// mock-server is a tiny stand-in for the real KB endpoint
// POST /api/agents/inventory. It is used to test the agent end-to-end
// before the real endpoint exists (it is built after v2.5).
//
// It checks the Bearer token is present, decodes the JSON, saves it to
// <out>/<hostname>_<timestamp>.json and prints a one-line summary.
// Run: go run ./cmd/mock-server --addr :18080 --out ./received
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func main() {
	addr := flag.String("addr", ":18080", "آدرس گوش دادن، مثلاً :18080")
	out := flag.String("out", "./received", "پوشه ذخیره JSONهای دریافتی")
	flag.Parse()

	if err := os.MkdirAll(*out, 0755); err != nil {
		log.Fatalf("ساخت پوشه خروجی: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/api/agents/inventory", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		auth := r.Header.Get("Authorization")
		if !strings.HasPrefix(auth, "Bearer ") || strings.TrimSpace(strings.TrimPrefix(auth, "Bearer ")) == "" {
			http.Error(w, "missing Bearer token", http.StatusUnauthorized)
			return
		}
		var payload map[string]any
		dec := json.NewDecoder(r.Body)
		if err := dec.Decode(&payload); err != nil {
			http.Error(w, "bad json: "+err.Error(), http.StatusBadRequest)
			return
		}
		hostname, _ := payload["hostname"].(string)
		if hostname == "" {
			hostname = "unknown"
		}
		// re-encode pretty for storage
		pretty, _ := json.MarshalIndent(payload, "", "  ")
		name := fmt.Sprintf("%s_%s.json", hostname, time.Now().Format("20060102-150405"))
		if err := os.WriteFile(filepath.Join(*out, name), pretty, 0644); err != nil {
			log.Printf("ذخیره ناموفق بود: %v", err)
			http.Error(w, "cannot store", http.StatusInternalServerError)
			return
		}
		user, _ := payload["loggedInUser"].(string)
		isNID, _ := payload["loggedUserIsNationalId"].(bool)
		log.Printf("دریافت شد: host=%s user=%q userLooksLikeNID=%v -> %s", hostname, user, isNID, name)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		fmt.Fprint(w, `{"ok":true}`+"\n")
	})
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "ok\n")
	})

	log.Printf("mock-server روی %s گوش می‌دهد؛ خروجی در %s", *addr, *out)
	log.Printf("مثال: agent-config.json را server_url=http://127.0.0.1%s/api/agents/inventory بگذارید", *addr)
	if err := http.ListenAndServe(*addr, mux); err != nil {
		log.Fatalf("سرور: %v", err)
	}
}
