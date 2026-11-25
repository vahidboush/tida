package main

// Desktop download link tests (v2.40-PORTALMERGE: moved from portal_test.go —
// the portal is gone, the desktop link endpoint stays).

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDesktopLinkDefault(t *testing.T) {
	s := newStoreServer(t)
	// No desktop.zip, no configured URL -> local:false, url:"".
	req := httptest.NewRequest(http.MethodGet, "/api/desktop-link", nil)
	rec := httptest.NewRecorder()
	s.handleDesktopLink(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("desktop-link: code=%d body=%s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("desktop-link: bad json: %v", err)
	}
	if out["local"] != false || out["url"] != "" {
		t.Fatalf("desktop-link default: out=%v", out)
	}
	// Download with nothing configured -> 404.
	req = httptest.NewRequest(http.MethodGet, "/download/desktop", nil)
	rec = httptest.NewRecorder()
	s.handleDesktopDownload(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("download unconfigured: code=%d", rec.Code)
	}
}
