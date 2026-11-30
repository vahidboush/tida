package main

import (
	"encoding/json"
	"testing"
)

// v2.52-TICKET-FILER (item 20): an expert who files a resource request
// (resreq) names another expert as assignee — the old assignee-only rule
// hid the ticket from its own filer in both the chat and the table view.
// The filer must see their own ticket (and be able to reply to it).

func v252Ticket(id, assignee, requester string) json.RawMessage {
	return json.RawMessage(`{"id":"` + id + `","code":"` + id + `","title":"t","requesterId":"` + requester + `","assigneeId":"` + assignee + `","status":"open"}`)
}

func TestTicketFilerSeesOwnTicket(t *testing.T) {
	// Filed by sw 3033414540, assigned to net 1753895707; a third ticket
	// belongs to someone else entirely.
	rows := []json.RawMessage{
		v252Ticket("T-A", "1753895707", "3033414540"),
		v252Ticket("T-B", "1753895707", ""),
		v252Ticket("T-C", "9999999999", "8888888888"),
	}
	// filterTicketsMine (the /api/state path for net/sw).
	kept := filterTicketsMine(rows, "3033414540")
	if len(kept) != 1 || recordIDOf(kept[0]) != "T-A" {
		t.Fatalf("filer must keep only their own filed ticket T-A, got %d rows", len(kept))
	}
	keptNet := filterTicketsMine(rows, "1753895707")
	if len(keptNet) != 2 {
		t.Fatalf("assignee must keep A+B, got %d rows", len(keptNet))
	}
	// recordVisibleInView (the /api/records path) agrees.
	v := roleView{ticketsMineOnly: true, operatorID: "3033414540"}
	mz := mizitoCtx{}
	if !recordVisibleInView("tickets", rows[0], v, mz) {
		t.Fatalf("filer's own ticket must be visible")
	}
	if recordVisibleInView("tickets", rows[1], v, mz) {
		t.Fatalf("legacy requester-less ticket must stay hidden from a non-assignee filer")
	}
	if recordVisibleInView("tickets", rows[2], v, mz) {
		t.Fatalf("a stranger's ticket must stay hidden")
	}
	// Guests keep the old rule even as requester (their list is emptied).
	vg := roleView{ticketsMineOnly: true, guest: true, operatorID: "7950095938"}
	if recordVisibleInView("tickets", v252Ticket("T-G", "1753895707", "7950095938"), vg, mz) {
		t.Fatalf("guest must not gain ticket visibility as requester")
	}
}

func TestTicketFilerMergeKeepsReply(t *testing.T) {
	// Whole-state POST merge: the filer's edited copy of their own resreq
	// (a reply appended) must win; a foreign ticket must not be smuggled in.
	v := roleView{ticketsMineOnly: true, operatorID: "3033414540", permTicketsManage: true}
	serverRows := []json.RawMessage{
		v252Ticket("T-A", "1753895707", "3033414540"),
		v252Ticket("T-C", "9999999999", "8888888888"),
	}
	replied := json.RawMessage(`{"id":"T-A","code":"T-A","title":"t","requesterId":"3033414540","assigneeId":"1753895707","status":"open","messages":[{"id":"M1","author":"sw","kind":"public","text":"reply","ts":"2026-11-28T00:00:00Z"}]}`)
	clientRows := []json.RawMessage{
		replied,
		v252Ticket("T-C", "9999999999", "8888888888"),
	}
	out := mergeTicketsForView(serverRows, clientRows, v)
	if len(out) != 2 {
		t.Fatalf("merge must keep both server rows (filer reply + stranger's), got %d", len(out))
	}
	var gotA json.RawMessage
	for _, r := range out {
		if recordIDOf(r) == "T-A" {
			gotA = r
		}
	}
	var m struct {
		Messages []struct {
			Text string `json:"text"`
		} `json:"messages"`
	}
	if err := json.Unmarshal(gotA, &m); err != nil || len(m.Messages) != 1 || m.Messages[0].Text != "reply" {
		t.Fatalf("filer reply must survive the merge, got %s", string(gotA))
	}
}

func TestTicketFilerWriteGate(t *testing.T) {
	s := newStoreServer(t)
	v := roleView{ticketsMineOnly: true, operatorID: "3033414540", permTicketsManage: true}
	idx := newRecordPosIndex()
	idx.build("tickets", []json.RawMessage{v252Ticket("T-A", "1753895707", "3033414540")})
	// The filer may edit their own ticket (assignee is another expert).
	own := recordSyncItem{Collection: "tickets", ID: "T-A", Data: v252Ticket("T-A", "1753895707", "3033414540")}
	if !s.recordWriteAllowed(own, v, idx) {
		t.Fatalf("filer must be allowed to write their own ticket")
	}
	// A stranger's ticket stays refused.
	other := recordSyncItem{Collection: "tickets", ID: "T-C", Data: v252Ticket("T-C", "9999999999", "8888888888")}
	if s.recordWriteAllowed(other, v, idx) {
		t.Fatalf("a stranger's ticket must stay forbidden")
	}
}
