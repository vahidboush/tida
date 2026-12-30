package main

// v2.7: ticket referral between راهبر/کارشناس.
//
// POST /api/tickets/{id}/refer {token, toId, note}
// Only the ticket's current assignee (an operator) or a supervisor may
// refer. The destination must be a roster راهبر/کارشناس (role-op /
// role-net / role-sw). When the destination is a راهبر, the ticket's
// requester unit must be inside their coverage scopes (empty scopes =
// everywhere); otherwise the referral is refused, so a ticket can never
// land where nobody can see it. The referral (from, to, time, note) is
// written to the ticket history and to the change log, so it shows in
// the ticket detail and in the person's conversation timeline; the
// destination sees the ticket in their own queue + ticket badge.
// (In-app notifications are local-only, so there is no cross-browser
// push in this app — same as ابلاغ tickets.)

import (
	"encoding/json"
	"net/http"
	"strings"
)

// هندلر ارجاع تیکت به راهبر/کارشناس دیگر (v2.7).
// Handler: refer a ticket to another rahbar/expert (v2.7).
func (s *server) handleTicketRefer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	// Path: /api/tickets/<id>/refer
	rest := strings.TrimPrefix(r.URL.Path, "/api/tickets/")
	parts := strings.Split(rest, "/")
	if len(parts) != 2 || parts[1] != "refer" {
		writeAdminErr(w, http.StatusNotFound, "unknown action")
		return
	}
	ticketID := parts[0]
	var req struct {
		Token string `json:"token"`
		ToID  string `json:"toId"`
		Note  string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	req.ToID = strings.TrimSpace(req.ToID)
	req.Note = strings.TrimSpace(req.Note)
	if len(req.Note) > 500 {
		writeAdminErr(w, http.StatusBadRequest, "note too long (max 500 chars)")
		return
	}
	if req.ToID == "" {
		writeAdminErr(w, http.StatusBadRequest, "destination required")
		return
	}
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	tokStr := tokenFromRequest(r)
	if tokStr == "" {
		tokStr = req.Token
	}
	tok, ok := s.adminTokenValid(tokStr, "session", ip)
	if !ok {
		writeAdminErr(w, http.StatusUnauthorized, "login required")
		return
	}
	var t map[string]any
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == ticketID {
			t = m
			break
		}
	}
	if t == nil {
		writeAdminErr(w, http.StatusNotFound, "ticket not found")
		return
	}
	st := aiStr(t, "status")
	if st == "resolved" || st == "closed" {
		writeAdminErr(w, http.StatusBadRequest, "ticket already "+st)
		return
	}
	allowed := tok.Level == "sup" || aiStr(t, "assigneeId") == tok.OperatorID
	if !allowed {
		writeAdminErr(w, http.StatusForbidden, "only the assignee or a supervisor may refer this ticket")
		return
	}
	// Destination must be a roster راهبر/کارشناس.
	var dest *adminRosterEntry
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == req.ToID {
			dest = &s.admin.Roster[i]
			break
		}
	}
	if dest == nil {
		writeAdminErr(w, http.StatusBadRequest, "unknown destination")
		return
	}
	if dest.RoleID != "role-op" && dest.RoleID != "role-net" && dest.RoleID != "role-sw" {
		writeAdminErr(w, http.StatusBadRequest, "destination must be a راهبر or کارشناس")
		return
	}
	if req.ToID == aiStr(t, "assigneeId") {
		writeAdminErr(w, http.StatusBadRequest, "ticket is already assigned to this person")
		return
	}
	// Coverage: a راهبر destination must cover the requester's unit.
	if dest.RoleID == "role-op" && len(dest.Scopes) > 0 {
		unit := ""
		for _, raw := range s.state.Users {
			var m map[string]any
			if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == aiStr(t, "requesterId") {
				unit = aiStr(m, "unit")
				break
			}
		}
		if unit != "" {
			covered := false
			for _, sc := range dest.Scopes {
				if sc == unit {
					covered = true
					break
				}
			}
			if !covered {
				writeAdminErr(w, http.StatusBadRequest, "destination is outside the requester's coverage")
				return
			}
		}
	}
	actor := aiActorDisplay(s.tokenActor(tokStr, ip))
	role := "op"
	if tok.Level == "sup" {
		role = "sup"
	}
	fromName := ""
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == aiStr(t, "assigneeId") {
			fromName = s.admin.Roster[i].Name
			break
		}
	}
	if fromName == "" {
		fromName = "بدون مسئول"
	}
	now := aiNowISO()
	text := "ارجاع شد: از «" + fromName + "» به «" + dest.Name + "»"
	if req.Note != "" {
		text += " • توضیح: " + req.Note
	}
	t["assigneeId"] = req.ToID
	t["updatedAt"] = now
	hist, _ := t["history"].([]any)
	t["history"] = append([]any{map[string]any{"ts": now, "actor": actor, "text": text}}, hist...)
	// v6.23-REFER-ROUTING-LOG: referring a ticket changed the assignee
	// server-side and recorded history + pushNotif (v5.72) + logChange
	// (v6.14) but never appended a routingLog entry — unlike its sisters
	// take, bulkApply reassignment (v6.22), detail-save reassignment,
	// escalation and creation, which all record {ts, actor, how,
	// assigneeId}; so the detail drawer's routing log
	// (ticketRoutingLogHtml) silently missed every referral. Now the
	// refer handler appends the same entry (how: ارجاع تیکت + note);
	// refused referrals (already-assignee, coverage, unknown
	// destination) return before this and get none (driver v623:
	// pre-fix routingLen 0 after two bulk refers).
	// v6.50-REFER-ROUTING-LOG: the refer handler recorded history as
	// from -> to + note, but its routingLog how (v6.23) read only
	// 'ارجاع تیکت' + note naming neither the previous nor the new
	// assignee — unlike bulkApply (v6.43), detail-save reassignment
	// (v6.44), escalation (v6.41), unit-change reassignment (v6.46),
	// AI triage (v6.47) and take (v6.49); so the detail drawer's
	// routing log showed a referral with no hand-off names (only the
	// assigneeId arrow). Now how reads 'ارجاع تیکت — از «from» به
	// «to»' (+ note), keeping the old prefix — refused/skipped
	// referrals still return before this and get none (driver v650:
	// pre-fix how named nobody).
	how := "ارجاع تیکت — از «" + fromName + "» به «" + dest.Name + "»"
	if req.Note != "" {
		how += " — " + req.Note
	}
	routing, _ := t["routingLog"].([]any)
	t["routingLog"] = append(routing, map[string]any{"ts": now, "actor": actor, "how": how, "assigneeId": req.ToID})
	s.state.Tickets = ablaghReplaceRaw(s.state.Tickets, aiStr(t, "id"), ablaghMarshal(t))
	summary := "ارجاع به «" + dest.Name + "»"
	if req.Note != "" {
		summary += " • " + req.Note
	}
	s.ablaghAppendHistory(actor, role, "edit", "ticket", "تیکت "+aiStr(t, "code"), summary, aiStr(t, "id"))
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot persist: "+err.Error())
		return
	}
	s.audit(actor, "ticket.refer", "تیکت "+aiStr(t, "code")+" ارجاع به "+dest.Name)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "ticket": map[string]any{"id": aiStr(t, "id"), "assigneeId": req.ToID, "status": aiStr(t, "status")}})
}
