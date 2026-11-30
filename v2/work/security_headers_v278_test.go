package main

// v2.78-HTTP-HARDENING: security headers must ride on every response —
// the app page (/), the health probe (/api/health) and a plain API route
// (/api/admin/status). The middleware wraps the whole mux at server start,
// so these three paths stand in for all routes.

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSecurityHeaders(t *testing.T) {
	s := newStoreServer(t)
	if err := os.WriteFile(filepath.Join(s.dir, "app.html"), []byte("<html></html>"), 0644); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		path    string
		handler http.HandlerFunc
	}{
		{"/", s.handleRoot},
		{"/api/health", s.handleHealth},
		{"/api/admin/status", s.handleAdminStatus},
	}
	for _, c := range cases {
		req := httptest.NewRequest(http.MethodGet, c.path, nil)
		req.RemoteAddr = "127.0.0.1:1234"
		w := httptest.NewRecorder()
		s.withSecurityHeaders(http.HandlerFunc(c.handler)).ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("%s: want 200, got %d %s", c.path, w.Code, w.Body.String())
		}
		h := w.Header()
		if got := h.Get("X-Content-Type-Options"); got != "nosniff" {
			t.Errorf("%s: X-Content-Type-Options: want nosniff, got %q", c.path, got)
		}
		if got := h.Get("X-Frame-Options"); got != "SAMEORIGIN" {
			t.Errorf("%s: X-Frame-Options: want SAMEORIGIN, got %q", c.path, got)
		}
		if got := h.Get("Referrer-Policy"); got != "same-origin" {
			t.Errorf("%s: Referrer-Policy: want same-origin, got %q", c.path, got)
		}
		csp := h.Get("Content-Security-Policy")
		for _, want := range []string{
			"default-src 'self'",
			"script-src 'self' 'unsafe-inline'",
			"style-src 'self' 'unsafe-inline'",
			"img-src 'self' data: blob:",
			"font-src 'self' data:",
			"connect-src 'self' http: https:",
			"object-src 'none'",
			"frame-ancestors 'self'",
		} {
			if !strings.Contains(csp, want) {
				t.Errorf("%s: CSP missing %q (got %q)", c.path, want, csp)
			}
		}
		// No HSTS while the server is plain HTTP (v2.78-HTTP-HARDENING).
		if got := h.Get("Strict-Transport-Security"); got != "" {
			t.Errorf("%s: unexpected HSTS header %q on plain HTTP", c.path, got)
		}
	}
}
