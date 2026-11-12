#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.7 round 2 — Go patches (fail-loud, idempotent).
G1 two-tick model: reqAction/reqRef/reqDate/reqTicketId (tick 1 =
supervisor's request) set at ابلاغ creation; confirmed/confirmedBy/
confirmedAt (tick 2 = expert's done-confirmation) set by
ablaghSetUserAccess on confirm/cut.
G2 cut requires a reason note (server backstop; the client validates
first) — the reason returns to the supervisor via the access note +
ticket solution + history row.
G3 secondary ابلاغ history rows (OU change, access change) move from
kind 'user' to kind 'ablagh' so the whole ابلاغ story filters as one
type in the log; the person timeline is extended client-side to read
kind 'ablagh' rows for the person.
G4 terminology: user-visible 'پست:' -> 'نقش سازمانی:' in ابلاغ
ticket text + history summary.
G5 referral endpoint lives in the new file refer.go (added separately);
main.go only gains its route registration here.
"""
import sys

FAIL = []


def rep(path, old, new, count=1):
    with open(path, encoding='utf-8') as f:
        s = f.read()
    n = s.count(old)
    if n == 0:
        FAIL.append('NOT-FOUND in %s: %r...' % (path, old[:70]))
        return
    if n != count:
        FAIL.append('NOT-UNIQUE (%d) in %s: %r...' % (n, path, old[:70]))
        return
    with open(path, 'w', encoding='utf-8') as f:
        f.write(s.replace(old, new))


A = 'ablagh.go'

# --- G1a: ablaghSetUserAccess gains the confirmation (tick 2) fields.
rep(A,
    'func ablaghSetUserAccess(u map[string]any, key string, checked bool, note, ablaghDate, ablaghRef string) {',
    'func ablaghSetUserAccess(u map[string]any, key string, checked bool, note, ablaghDate, ablaghRef, confirmedBy string) {')
rep(A,
    '\t\tm["checked"] = checked\n\t\tif note != "" {\n\t\t\tm["note"] = note\n\t\t}\n\t\tm["ablaghDate"] = ablaghDate\n\t\tm["ablaghRef"] = ablaghRef\n\t\tarr[i] = m',
    '\t\tm["checked"] = checked\n\t\tif note != "" {\n\t\t\tm["note"] = note\n\t\t}\n\t\tm["ablaghDate"] = ablaghDate\n\t\tm["ablaghRef"] = ablaghRef\n\t\tm["confirmed"] = true\n\t\tm["confirmedBy"] = confirmedBy\n\t\tm["confirmedAt"] = aiNowISO()\n\t\tarr[i] = m')
rep(A,
    '\tm := map[string]any{\n\t\t"key": key, "title": ablaghAccessTitle(key), "checked": checked,\n\t\t"note": note, "ablaghDate": ablaghDate, "ablaghRef": ablaghRef,\n\t}\n\tu["accesses"] = append(arr, m)\n}',
    '\tm := map[string]any{\n\t\t"key": key, "title": ablaghAccessTitle(key), "checked": checked,\n\t\t"note": note, "ablaghDate": ablaghDate, "ablaghRef": ablaghRef,\n\t\t"reqAction": "", "reqRef": "", "reqDate": "", "reqTicketId": "",\n\t\t"confirmed": true, "confirmedBy": confirmedBy, "confirmedAt": aiNowISO(),\n\t}\n\tu["accesses"] = append(arr, m)\n}\n\n'
    '// ablaghMarkAccessRequest records the supervisor\'s request (tick 1)\n'
    '// on one access row: which end-state was asked for, by which ابلاغ,\n'
    '// and which ticket carries it. The expert\'s confirmation (tick 2)\n'
    '// is a separate flag set by ablaghSetUserAccess; a fresh request\n'
    '// resets it so the two ticks always describe the latest ابلاغ.\n'
    'func ablaghMarkAccessRequest(u map[string]any, key, action, ref, date, ticketID string) {\n'
    '\tarr, _ := u["accesses"].([]any)\n'
    '\tfor i, it := range arr {\n'
    '\t\tm, ok := it.(map[string]any)\n'
    '\t\tif !ok || aiStr(m, "key") != key {\n'
    '\t\t\tcontinue\n'
    '\t\t}\n'
    '\t\tm["reqAction"] = action\n'
    '\t\tm["reqRef"] = ref\n'
    '\t\tm["reqDate"] = date\n'
    '\t\tm["reqTicketId"] = ticketID\n'
    '\t\tm["confirmed"] = false\n'
    '\t\tm["confirmedBy"] = ""\n'
    '\t\tm["confirmedAt"] = ""\n'
    '\t\tarr[i] = m\n'
    '\t\tu["accesses"] = arr\n'
    '\t\treturn\n'
    '\t}\n'
    '\tm := map[string]any{\n'
    '\t\t"key": key, "title": ablaghAccessTitle(key), "checked": false,\n'
    '\t\t"note": "", "ablaghDate": "", "ablaghRef": "",\n'
    '\t\t"reqAction": action, "reqRef": ref, "reqDate": date, "reqTicketId": ticketID,\n'
    '\t\t"confirmed": false, "confirmedBy": "", "confirmedAt": "",\n'
    '\t}\n'
    '\tu["accesses"] = append(arr, m)\n'
    '}')

# --- G1b: auto-created user rows carry the new fields (defaults).
rep(A,
    'acc = append(acc, map[string]any{"key": c.Key, "title": c.Title, "checked": false, "note": "", "ablaghDate": "", "ablaghRef": ""})',
    'acc = append(acc, map[string]any{"key": c.Key, "title": c.Title, "checked": false, "note": "", "ablaghDate": "", "ablaghRef": "", "reqAction": "", "reqRef": "", "reqDate": "", "reqTicketId": "", "confirmed": false, "confirmedBy": "", "confirmedAt": ""})')

# --- G1c: remember the requested action per key, then mark tick 1.
rep(A,
    '\tablaghID := agentNewID("A")\n\tticketIDs := []string{}\n\tticketsOut := []map[string]any{}\n\tfor _, key := range changed {',
    '\tablaghID := agentNewID("A")\n\tticketIDs := []string{}\n\tticketsOut := []map[string]any{}\n\tactions := map[string]string{}\n\tfor _, key := range changed {')
rep(A,
    '\t\tassigneeID, ccIDs := s.ablaghRoute(key, req.Unit)',
    '\t\tactions[key] = action\n\t\tassigneeID, ccIDs := s.ablaghRoute(key, req.Unit)')
rep(A,
    '\t// --- auto-update OU/Office/unit/post on the person record. ---',
    '\t// --- mark the supervisor\'s request (tick 1) on each changed\n'
    '\t// access row, and persist the person record (this also covers\n'
    '\t// the auto-created user, whose map was marshalled before the\n'
    '\t// ticket loop, so the in-memory map must be written back).\n'
    '\tfor i, key := range changed {\n'
    '\t\tablaghMarkAccessRequest(user, key, actions[key], req.Number, req.Date, ticketIDs[i])\n'
    '\t}\n'
    '\ts.state.Users = ablaghReplaceRaw(s.state.Users, userID, ablaghMarshal(user))\n'
    '\n'
    '\t// --- auto-update OU/Office/unit/post on the person record. ---')

# --- G1d: confirm/cut passes the actor as the confirmer (tick 2).
rep(A,
    '\tablaghSetUserAccess(user, key, checked, note, aiStr(t, "ablaghDate"), aiStr(t, "ablaghRef"))',
    '\tablaghSetUserAccess(user, key, checked, note, aiStr(t, "ablaghDate"), aiStr(t, "ablaghRef"), actor)')

# --- G2: cut without a reason note is rejected (400).
rep(A,
    '\tif len(req.Note) > 500 {\n\t\twriteAdminErr(w, http.StatusBadRequest, "note too long (max 500 chars)")\n\t\treturn\n\t}',
    '\tif len(req.Note) > 500 {\n\t\twriteAdminErr(w, http.StatusBadRequest, "note too long (max 500 chars)")\n\t\treturn\n\t}\n'
    '\tif mode == "cut" && req.Note == "" {\n'
    '\t\twriteAdminErr(w, http.StatusBadRequest, "cut needs a reason note")\n'
    '\t\treturn\n'
    '\t}')

# --- G3: secondary ابلاغ history rows get kind 'ablagh'.
rep(A,
    '\t\ts.ablaghAppendHistory("سرپرست", "sup", "edit", "user", fullName,\n\t\t\t"واحد/محل با ابلاغ "+req.Number+" عوض شد: "+req.Unit+" / "+req.Office, userID)',
    '\t\ts.ablaghAppendHistory("سرپرست", "sup", "edit", "ablagh", fullName,\n\t\t\t"واحد/محل با ابلاغ "+req.Number+" عوض شد: "+req.Unit+" / "+req.Office, userID)')
rep(A,
    '\ts.ablaghAppendHistory(actor, role, "edit", "user", name,\n\t\t"دسترسی «"+ablaghAccessTitle(key)+"» با ابلاغ "+aiStr(t, "ablaghRef")+" "+verb, userID)',
    '\ts.ablaghAppendHistory(actor, role, "edit", "ablagh", name,\n\t\t"دسترسی «"+ablaghAccessTitle(key)+"» با ابلاغ "+aiStr(t, "ablaghRef")+" "+verb, userID)')

# --- G4: terminology in ابلاغ ticket text + history summary.
rep(A,
    '"پست: " + s.ablaghPostName(prevPost) + " ← " + req.NewPostName',
    '"نقش سازمانی: " + s.ablaghPostName(prevPost) + " ← " + req.NewPostName')
rep(A,
    '"ابلاغ ثبت شد • پست: "+s.ablaghPostName(prevPost)+" ← "+req.NewPostName',
    '"ابلاغ ثبت شد • نقش سازمانی: "+s.ablaghPostName(prevPost)+" ← "+req.NewPostName')

# --- G5: referral route (handler in refer.go).
M = 'main.go'
rep(M,
    '\tmux.HandleFunc("/api/ablagh/tickets/", s.withCORS(s.handleAblaghTicketAction)) /*v2.7: ابلاغ ticket confirm/cut*/',
    '\tmux.HandleFunc("/api/ablagh/tickets/", s.withCORS(s.handleAblaghTicketAction)) /*v2.7: ابلاغ ticket confirm/cut*/\n'
    '\tmux.HandleFunc("/api/tickets/", s.withCORS(s.handleTicketRefer)) /*v2.7: ticket referral between راهبر/کارشناس*/')
rep(M,
    '//\tPOST /api/ablagh/tickets/{id}/confirm|cut -> {token, note} — assignee or supervisor applies the ابلاغ ticket: confirm applies the requested action, cut forces the access off; the access tick + ابلاغ date/ref are stamped on the person record (v2.7)',
    '//\tPOST /api/ablagh/tickets/{id}/confirm|cut -> {token, note} — assignee or supervisor applies the ابلاغ ticket: confirm applies the requested action, cut forces the access off; the access tick + ابلاغ date/ref are stamped on the person record (v2.7)\n'
    '//\tPOST /api/tickets/{id}/refer -> {token, toId, note} — assignee or supervisor refers an open ticket to another راهبر/کارشناس; assignee changes, the referral is written to ticket history + change log (v2.7)')

if FAIL:
    print('FAIL:')
    for f in FAIL:
        print(' -', f)
    sys.exit(1)
print('v27b-go patches OK')
