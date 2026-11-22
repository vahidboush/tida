package main

import (
	"encoding/json"
	"net/http"
	"testing"
)

// refgate tests (v2.34, REFGATE2): ticketPools/routingRules/absences
// (+ deliveryGroups/netEqTypes/assetTags on the /api/records path) are
// supervisor-only on write. Same two-path enforcement as v2.24:
//   - /api/records (an explicit per-record write): refused with 403.
//   - whole-state POST (an echo of the client's local state): the
//     server re-injects its own copy (server-wins merge) and the save
//     succeeds (200); a supervisor whole-state POST writes them.
// Found by the supervisor-hand audit (gap 1): the v2.33 route feature
// wired the three collections into the structs and /api/records but
// never into handleStatePost — whole-state silently dropped them, so
// even a supervisor whole-state save could not write them. v2.34 wires
// the assignments too (orEmpty + copy, next to ticketCategories).

func seedRefState234(t *testing.T, s *server) {
	t.Helper()
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"stats":          json.RawMessage(`{"units":[{"n":"واحد الف","g":"گروه ۱"}]}`),
		"bookOverrides":  json.RawMessage(`{"seq":{"duty":32}}`),
		"ticketPools":    []json.RawMessage{json.RawMessage(`{"id":"P1","name":"گروه یک","memberIds":[],"coverage":[]}`)},
		"routingRules":   []json.RawMessage{json.RawMessage(`{"id":"R1","kind":"topic","subjectId":"","destKind":"person","destId":""}`)},
		"absences":       []json.RawMessage{json.RawMessage(`{"id":"A1","personId":"","kind":"مرخصی","from":"2026-11-22","to":"2026-11-23","substituteId":""}`)},
		"deliveryGroups": []json.RawMessage{json.RawMessage(`{"id":"D1","name":"گروه تحویل یک"}`)},
		"netEqTypes":     []json.RawMessage{json.RawMessage(`{"id":"N1","name":"نوع یک"}`)},
		"assetTags":      []json.RawMessage{json.RawMessage(`{"id":"T1","name":"تگ یک"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed ref state 234: %d %s", rec.Code, rec.Body.String())
	}
}

// echoStateBody234 builds a whole-state POST body that echoes the
// server's current reference sections verbatim (what a legitimate
// operator client sends), with mutate applied first when given.
func echoStateBody234(s *server, token string, mutate func(map[string]any)) map[string]any {
	body := map[string]any{
		"baseVersion": s.state.Version, "token": token,
		"stats": s.state.Stats, "bookOverrides": s.state.BookOverrides,
		"ticketPools": s.state.TicketPools, "routingRules": s.state.RoutingRules,
		"absences": s.state.Absences, "deliveryGroups": s.state.DeliveryGroups,
		"netEqTypes": s.state.NetEqTypes, "assetTags": s.state.AssetTags,
	}
	if mutate != nil {
		mutate(body)
	}
	return body
}

func TestRefGate234RecordsRefCollections403(t *testing.T) {
	s := newStoreServer(t)
	seedRefState234(t, s)
	tok := opRefToken(t, s)
	for _, coll := range []string{"ticketPools", "routingRules", "absences", "deliveryGroups", "netEqTypes", "assetTags"} {
		rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
			"token": tok,
			"records": []map[string]any{{
				"collection": coll, "id": "X1",
				"data":        json.RawMessage(`{"id":"X1","name":"تازه"}`),
				"baseVersion": 0,
			}},
		})
		if rec.Code != http.StatusForbidden {
			t.Fatalf("records %s: want 403, got %d %s", coll, rec.Code, rec.Body.String())
		}
	}
	// None of the six changed.
	if len(s.state.TicketPools) != 1 || len(s.state.RoutingRules) != 1 || len(s.state.Absences) != 1 ||
		len(s.state.DeliveryGroups) != 1 || len(s.state.NetEqTypes) != 1 || len(s.state.AssetTags) != 1 {
		t.Fatalf("ref collections changed by op /api/records: pools=%d rules=%d abs=%d dg=%d ne=%d at=%d",
			len(s.state.TicketPools), len(s.state.RoutingRules), len(s.state.Absences),
			len(s.state.DeliveryGroups), len(s.state.NetEqTypes), len(s.state.AssetTags))
	}
}

func TestRefGate234WholeStateOpSanitized(t *testing.T) {
	s := newStoreServer(t)
	seedRefState234(t, s)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody234(s, tok, func(b map[string]any) {
		b["ticketPools"] = []json.RawMessage{
			json.RawMessage(`{"id":"P1","name":"گروه عوض‌شده","memberIds":[],"coverage":[]}`),
			json.RawMessage(`{"id":"P2","name":"گروه تازه","memberIds":[],"coverage":[]}`),
		}
		b["routingRules"] = []json.RawMessage{json.RawMessage(`{"id":"R2","kind":"topic","subjectId":"","destKind":"person","destId":""}`)}
		b["absences"] = []json.RawMessage{json.RawMessage(`{"id":"A2","personId":"","kind":"مرخصی","from":"2026-11-22","to":"2026-11-23","substituteId":""}`)}
		b["deliveryGroups"] = []json.RawMessage{json.RawMessage(`{"id":"D2","name":"گروه تازه"}`)}
		b["netEqTypes"] = []json.RawMessage{json.RawMessage(`{"id":"N2","name":"نوع تازه"}`)}
		b["assetTags"] = []json.RawMessage{json.RawMessage(`{"id":"T2","name":"تگ تازه"}`)}
	}))
	if rec.Code != 200 {
		t.Fatalf("op whole-state: want 200 (sanitized), got %d %s", rec.Code, rec.Body.String())
	}
	// None of the injections landed: the server still holds the seed.
	if !jsonValueEqual(rawListJSON(s.state.TicketPools), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"P1","name":"گروه یک","memberIds":[],"coverage":[]}`)})) {
		t.Fatalf("ticketPools changed by op POST: %s", string(rawListJSON(s.state.TicketPools)))
	}
	if !jsonValueEqual(rawListJSON(s.state.RoutingRules), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"R1","kind":"topic","subjectId":"","destKind":"person","destId":""}`)})) {
		t.Fatalf("routingRules changed by op POST: %s", string(rawListJSON(s.state.RoutingRules)))
	}
	if !jsonValueEqual(rawListJSON(s.state.Absences), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"A1","personId":"","kind":"مرخصی","from":"2026-11-22","to":"2026-11-23","substituteId":""}`)})) {
		t.Fatalf("absences changed by op POST: %s", string(rawListJSON(s.state.Absences)))
	}
	if !jsonValueEqual(rawListJSON(s.state.DeliveryGroups), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"D1","name":"گروه تحویل یک"}`)})) {
		t.Fatalf("deliveryGroups changed by op POST: %s", string(rawListJSON(s.state.DeliveryGroups)))
	}
	if !jsonValueEqual(rawListJSON(s.state.NetEqTypes), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"N1","name":"نوع یک"}`)})) {
		t.Fatalf("netEqTypes changed by op POST: %s", string(rawListJSON(s.state.NetEqTypes)))
	}
	if !jsonValueEqual(rawListJSON(s.state.AssetTags), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"T1","name":"تگ یک"}`)})) {
		t.Fatalf("assetTags changed by op POST: %s", string(rawListJSON(s.state.AssetTags)))
	}
}

func TestRefGate234WholeStateSupWrites(t *testing.T) {
	s := newStoreServer(t)
	seedRefState234(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody234(s, "test-sup-token", func(b map[string]any) {
		b["ticketPools"] = []json.RawMessage{
			json.RawMessage(`{"id":"P1","name":"گروه یک","memberIds":[],"coverage":[]}`),
			json.RawMessage(`{"id":"P2","name":"گروه دو","memberIds":[],"coverage":[]}`),
		}
	}))
	if rec.Code != 200 {
		t.Fatalf("sup whole-state: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.TicketPools) != 2 {
		t.Fatalf("sup whole-state pool add did not land: %s", string(rawListJSON(s.state.TicketPools)))
	}
}

func TestRefGate234RecordsSupWrites(t *testing.T) {
	s := newStoreServer(t)
	seedRefState234(t, s)
	rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{
			"collection": "ticketPools", "id": "P2",
			"data":        json.RawMessage(`{"id":"P2","name":"گروه دو","memberIds":[],"coverage":[]}`),
			"baseVersion": 0,
		}},
	})
	if rec.Code != 200 {
		t.Fatalf("sup records pool add: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.TicketPools) != 2 {
		t.Fatalf("sup records pool add did not land: %s", string(rawListJSON(s.state.TicketPools)))
	}
}
