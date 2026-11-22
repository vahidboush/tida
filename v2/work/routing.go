// routing.go — v2.33-ROUTE: مسیریابی تیکت سمت سرور (آینه منطق کلاینت routeTicketFor).
//
// ترتیب مسیریابی (همان ترتیب آیتم ۴۶): (۱) قانون موضوع — topic، بعد قانون
// عمومی روی سرور/سامانه، بعد مسئول پیش‌فرض دسته؛ (۲) مکان — گروه پوششِ
// واحد درخواست‌کننده (چرخشی) وگرنه راوندرابین قدیمی؛ (۳) صف سرپرست.
// غیبت: شخص غایب رد می‌شود و جایگزینش می‌نشیند؛ اشاره‌گر چرخش در stats
// نگه داشته می‌شود تا کلاینت و سرور یک چرخه مشترک داشته باشند.
package main

import (
	"encoding/json"
	"sort"
	"strings"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

// adGeneralizedTimeToISO زمان GeneralizedTime ‏AD را به ISO برمی‌گرداند.
// Converts an AD GeneralizedTime value to ISO ("" stays "").
func adGeneralizedTimeToISO(s string) string {
	if s == "" {
		return ""
	}
	for _, layout := range []string{"20060102150405.0Z", "20060102150405.000Z", "20060102150405Z"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Format(time.RFC3339)
		}
	}
	return s
}

// adLastLogonISO آخرین ورود را برمی‌گرداند — با چند DC ‏lastLogonTimestamp
// (تکثیرشده) درست‌تر از lastLogon ‏(تک‌DC) است.
// Last logon: prefers the replicated lastLogonTimestamp over the per-DC lastLogon.
func adLastLogonISO(e *ldap.Entry) string {
	if v := e.GetAttributeValue("lastLogonTimestamp"); v != "" {
		return adGeneralizedTimeToISO(v)
	}
	return adGeneralizedTimeToISO(e.GetAttributeValue("lastLogon"))
}

// routeDest مقصد مسیریابی است: شخص، گروه پوشش، یا اداره.
// A routing destination: a person, a coverage pool, or a department.
type routeDest struct {
	Kind string // "person" | "pool" | "dept" | "none"
	ID   string
}

// routeAbsence غیبتِ مؤثر یک شخص را برمی‌گرداند (بازه تاریخ شامل امروز).
// The effective absence of a person (today inside [from, to]), if any.
func routeAbsence(absences []map[string]any, personID, today string) (map[string]any, bool) {
	for _, a := range absences {
		if a["personId"] != personID {
			continue
		}
		from, _ := a["from"].(string)
		to, _ := a["to"].(string)
		if from != "" && today < from {
			continue
		}
		if to != "" && today > to {
			continue
		}
		return a, true
	}
	return nil, false
}

// routeRosterByID یک حساب ورود را از roster سرور پیدا می‌کند.
// Finds one login account in the server roster.
func (s *server) routeRosterByID(id string) (adminRosterEntry, bool) {
	for _, r := range s.admin.Roster {
		if r.ID == id {
			return r, true
		}
	}
	return adminRosterEntry{}, false
}

// routePersonAvailable همان قانون کلاینت operatorAvailable است: حساب غیرفعال
// یا رکورد کاربری که وضعیتش «در حال کار» نیست، تیکت نمی‌گیرد.
// Mirrors client operatorAvailable: disabled accounts and non-working user records take no tickets.
func (s *server) routePersonAvailable(r adminRosterEntry) bool {
	if r.Disabled {
		return false
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if err := json.Unmarshal(raw, &u); err != nil {
			continue
		}
		name := strings.TrimSpace(strOf(u["firstName"]) + " " + strOf(u["lastName"]))
		if name != "" && name == strings.TrimSpace(r.Name) {
			st, _ := u["status"].(string)
			if st == "" {
				st = "در حال کار"
			}
			return st == "در حال کار"
		}
	}
	return true
}

// routeRequesterUnit واحد مسیریابی درخواست‌کننده است: OU، بعد محل، بعد واحد.
// Requester routing unit: OU, then office, then unit (mirrors personRoutingUnit).
func (s *server) routeRequesterUnit(requesterID string) string {
	if requesterID == "" {
		return ""
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if err := json.Unmarshal(raw, &u); err != nil || u["id"] != requesterID {
			continue
		}
		if ou := strings.TrimSpace(strOf(u["ou"])); ou != "" {
			return ou
		}
		if off := strings.TrimSpace(strOf(u["office"])); off != "" {
			return off
		}
		return strings.TrimSpace(strOf(u["unit"]))
	}
	return ""
}

// routePoolPick چرخش گروه پوشش را انجام می‌دهد (اشاره‌گر در stats).
// Picks the next available pool member, advancing the shared stats pointer.
func (s *server) routePoolPick(pool map[string]any, advance bool) (string, string) {
	members := toStrSlice(pool["memberIds"])
	if len(members) == 0 {
		return "", ""
	}
	avail := []string{}
	for _, id := range members {
		r, ok := s.routeRosterByID(id)
		if !ok || !s.routePersonAvailable(r) {
			continue
		}
		avail = append(avail, id)
	}
	if len(avail) == 0 {
		return "", ""
	}
	// غیبت: غایب از چرخه حذف و جایگزین جایش می‌نشیند.
	today := time.Now().Format("2006-01-02")
	absences := s.stateAbsences()
	expanded := []string{}
	for _, id := range avail {
		if a, ok := routeAbsence(absences, id, today); ok {
			if sub, _ := a["substituteId"].(string); sub != "" {
				if r, ok := s.routeRosterByID(sub); ok && s.routePersonAvailable(r) {
					expanded = append(expanded, sub)
				}
			}
			continue
		}
		expanded = append(expanded, id)
	}
	if len(expanded) == 0 {
		return "", ""
	}
	expanded = routeDedupe(expanded)
	key := "pool:" + strOf(pool["id"])
	ptr := s.routePointer(key)
	idx := -1
	for i, id := range expanded {
		if id == ptr {
			idx = i
			break
		}
	}
	next := expanded[(idx+1)%len(expanded)]
	if advance {
		s.routeSetPointer(key, next)
	}
	return next, "گروه «" + strOf(pool["name"]) + "» (چرخشی)"
}

// routeDedupe تکراری‌ها را از چرخه حذف می‌کند (جایگزین غایب ممکن است خودش هم عضو گروه باشد).
// Dedupes a rotation list (an absence substitute may already be a pool member).
func routeDedupe(in []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, id := range in {
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}

// routeDedupeEntries همان routeDedupe برای ورودی‌های roster است.
// Same dedupe for roster entries.
func routeDedupeEntries(in []adminRosterEntry) []adminRosterEntry {
	seen := map[string]bool{}
	out := []adminRosterEntry{}
	for _, r := range in {
		if seen[r.ID] {
			continue
		}
		seen[r.ID] = true
		out = append(out, r)
	}
	return out
}

func toStrSlice(v any) []string {
	arr, _ := v.([]any)
	out := []string{}
	for _, x := range arr {
		if s, ok := x.(string); ok && s != "" {
			out = append(out, s)
		}
	}
	return out
}

func (s *server) stateAbsences() []map[string]any {
	out := []map[string]any{}
	for _, raw := range s.state.Absences {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err == nil {
			out = append(out, m)
		}
	}
	return out
}

func (s *server) statePools() []map[string]any {
	out := []map[string]any{}
	for _, raw := range s.state.TicketPools {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err == nil {
			out = append(out, m)
		}
	}
	return out
}

func (s *server) stateRules() []map[string]any {
	out := []map[string]any{}
	for _, raw := range s.state.RoutingRules {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err == nil {
			out = append(out, m)
		}
	}
	return out
}

// routePointer اشاره‌گر چرخش را از stats می‌خواند.
// Reads a rotation pointer from the shared stats object.
func (s *server) routePointer(key string) string {
	var st map[string]any
	if err := json.Unmarshal(s.state.Stats, &st); err != nil {
		return ""
	}
	rr, _ := st["rrPointer"].(map[string]any)
	if rr == nil {
		return ""
	}
	v, _ := rr[key].(string)
	return v
}

// routeSetPointer اشاره‌گر چرخش را در stats می‌نویسد (و نسخه وضعیت را بالا می‌برد).
// Writes a rotation pointer into the shared stats object.
func (s *server) routeSetPointer(key, val string) {
	var st map[string]any
	if err := json.Unmarshal(s.state.Stats, &st); err != nil || st == nil {
		st = map[string]any{}
	}
	rr, _ := st["rrPointer"].(map[string]any)
	if rr == nil {
		rr = map[string]any{}
	}
	rr[key] = val
	st["rrPointer"] = rr
	nb, err := json.Marshal(st)
	if err == nil {
		s.state.Stats = nb
	}
}

// routeResolveDest یک مقصد (شخص/گروه/اداره) را به شناسه حساب ورود حل می‌کند.
// Resolves a routing destination (person/pool/department) to a login account id.
func (s *server) routeResolveDest(dest routeDest, unit string, advance bool) (string, string) {
	today := time.Now().Format("2006-01-02")
	absences := s.stateAbsences()
	switch dest.Kind {
	case "person":
		r, ok := s.routeRosterByID(dest.ID)
		if !ok || !s.routePersonAvailable(r) {
			return "", ""
		}
		if a, ok := routeAbsence(absences, dest.ID, today); ok {
			if sub, _ := a["substituteId"].(string); sub != "" {
				if sr, ok := s.routeRosterByID(sub); ok && s.routePersonAvailable(sr) {
					return sub, "جایگزین غیبت"
				}
			}
			return "", ""
		}
		return dest.ID, "مالک موضوع"
	case "pool":
		for _, p := range s.statePools() {
			if p["id"] == dest.ID {
				return s.routePoolPick(p, advance)
			}
		}
		return "", ""
	case "dept":
		members := []string{}
		for _, r := range s.admin.Roster {
			if r.DepartmentID != dest.ID || r.Disabled {
				continue
			}
			if lvl := s.roleLevel(r.RoleID); lvl != "op" {
				continue
			}
			if !s.routePersonAvailable(r) {
				continue
			}
			members = append(members, r.ID)
		}
		if len(members) == 0 {
			return "", ""
		}
		sort.Strings(members)
		key := "dept:" + dest.ID
		ptr := s.routePointer(key)
		idx := -1
		for i, id := range members {
			if id == ptr {
				idx = i
				break
			}
		}
		next := members[(idx+1)%len(members)]
		if advance {
			s.routeSetPointer(key, next)
		}
		return next, "اداره (چرخشی)"
	}
	return "", ""
}

// roleLevel سطح نقش را از فهرست نقش‌ها می‌خواند.
// Reads a role's level from the roles list.
func (s *server) roleLevel(roleID string) string {
	for _, raw := range s.state.Roles {
		var r struct {
			ID    string `json:"id"`
			Level string `json:"level"`
		}
		if err := json.Unmarshal(raw, &r); err == nil && r.ID == roleID {
			return r.Level
		}
	}
	return ""
}

// routeTicketGo مسیریابی سرور برای یک تیکت است (آینه routeTicketFor کلاینت).
// برمی‌گرداند: شناسه مسئول، روش (فارسی)، دلیل (فارسی). advance=false یعنی
// فقط پیش‌نمایش — اشاره‌گر چرخش جلو نمی‌رود.
// Server-side ticket routing (mirrors client routeTicketFor). advance=false is a preview.
func (s *server) routeTicketGo(t map[string]any, advance bool) (string, string, string) {
	catID := strOf(t["categoryId"])
	topicID := strOf(t["topicId"])
	unit := s.routeRequesterUnit(strOf(t["requesterId"]))
	// (۱) قانون موضوع: ownerRule خود موضوع.
	if topicID != "" {
		if dest := s.routeTopicOwner(catID, topicID); dest.Kind != "" {
			if id, how := s.routeResolveDest(dest, unit, advance); id != "" {
				return id, how, "موضوع «" + s.routeTopicName(catID, topicID) + "»"
			}
		}
	}
	// (۱ب) قوانین عمومی: موضوع، بعد دسته، بعد سرور/سامانه — مثل کلاینت.
	for _, subj := range []struct{ kind, id string }{
		{"topic", topicID},
		{"category", catID},
		{"server", strOf(t["serverId"])},
		{"system", strOf(t["accessKey"])},
	} {
		if subj.id == "" {
			continue
		}
		for _, r := range s.stateRules() {
			if r["subjectKind"] != subj.kind || r["subjectId"] != subj.id {
				continue
			}
			dest := routeDest{Kind: strOf(r["destKind"]), ID: strOf(r["destId"])}
			if id, _ := s.routeResolveDest(dest, unit, advance); id != "" {
				return id, "قانون ارجاع", "قانون ارجاع «" + subj.kind + "»"
			}
		}
	}
	// (۱ج) مسئول پیش‌فرض دسته.
	if catID != "" {
		for _, raw := range s.state.TicketCategories {
			var c map[string]any
			if err := json.Unmarshal(raw, &c); err != nil || c["id"] != catID {
				continue
			}
			if def, _ := c["defaultAssigneeId"].(string); def != "" {
				if id, how := s.routeResolveDest(routeDest{Kind: "person", ID: def}, unit, advance); id != "" {
					return id, how, "قانون دسته"
				}
			}
		}
	}
	// (۲) مکان: گروه پوششِ واحد، وگرنه راوندرابین قدیمی.
	if unit != "" {
		for _, p := range s.statePools() {
			cov := toStrSlice(p["coverage"])
			found := false
			for _, u := range cov {
				if u == unit {
					found = true
					break
				}
			}
			if !found {
				continue
			}
			if id, how := s.routePoolPick(p, advance); id != "" {
				return id, how, "گروه پوشش واحد «" + unit + "»"
			}
		}
		if id, how := s.routeRRPick(unit, advance); id != "" {
			return id, how, "چرخشی واحد «" + unit + "»"
		}
	}
	// (۳) صف سرپرست.
	return "", "صف سرپرست", "هیچ پوششی پیدا نشد"
}

// routeTopicOwner مالک ویژه یک موضوع را برمی‌گرداند (خالی = ندارد).
// Returns a topic's special owner rule, if any.
func (s *server) routeTopicOwner(catID, topicID string) routeDest {
	for _, raw := range s.state.TicketCategories {
		var c map[string]any
		if err := json.Unmarshal(raw, &c); err != nil || c["id"] != catID {
			continue
		}
		topics, _ := c["topics"].([]any)
		for _, tv := range topics {
			tm, _ := tv.(map[string]any)
			if tm == nil || tm["id"] != topicID {
				continue
			}
			or, _ := tm["ownerRule"].(map[string]any)
			if or == nil {
				return routeDest{}
			}
			return routeDest{Kind: strOf(or["kind"]), ID: strOf(or["id"])}
		}
	}
	return routeDest{}
}

// routeTopicName نام نمایشی یک موضوع را برمی‌گرداند.
// Returns a topic's display name.
func (s *server) routeTopicName(catID, topicID string) string {
	for _, raw := range s.state.TicketCategories {
		var c map[string]any
		if err := json.Unmarshal(raw, &c); err != nil || c["id"] != catID {
			continue
		}
		topics, _ := c["topics"].([]any)
		for _, tv := range topics {
			tm, _ := tv.(map[string]any)
			if tm != nil && tm["id"] == topicID {
				return strOf(tm["name"])
			}
		}
	}
	return topicID
}

// routeRRPick راوندرابین قدیمی بین راهبرهای دارای پوشش واحد است.
// Legacy round-robin among operators scoped to the unit.
func (s *server) routeRRPick(unit string, advance bool) (string, string) {
	elig := []adminRosterEntry{}
	for _, r := range s.admin.Roster {
		if r.RoleID == "role-guest" || r.Disabled {
			continue
		}
		if s.roleLevel(r.RoleID) != "op" {
			continue
		}
		if !s.routePersonAvailable(r) {
			continue
		}
		if len(r.Scopes) > 0 {
			found := false
			for _, u := range r.Scopes {
				if u == unit {
					found = true
					break
				}
			}
			if !found {
				continue
			}
		}
		elig = append(elig, r)
	}
	if len(elig) == 0 {
		return "", ""
	}
	sort.Slice(elig, func(i, j int) bool { return elig[i].ID < elig[j].ID })
	today := time.Now().Format("2006-01-02")
	absences := s.stateAbsences()
	expanded := []adminRosterEntry{}
	for _, r := range elig {
		if a, ok := routeAbsence(absences, r.ID, today); ok {
			if sub, _ := a["substituteId"].(string); sub != "" {
				if sr, ok := s.routeRosterByID(sub); ok && s.routePersonAvailable(sr) {
					expanded = append(expanded, sr)
				}
			}
			continue
		}
		expanded = append(expanded, r)
	}
	if len(expanded) == 0 {
		return "", ""
	}
	expanded = routeDedupeEntries(expanded)
	key := unit
	if key == "" {
		key = "—"
	}
	ptr := s.routePointer(key)
	idx := -1
	for i, r := range expanded {
		if r.ID == ptr {
			idx = i
			break
		}
	}
	next := expanded[(idx+1)%len(expanded)]
	if advance {
		s.routeSetPointer(key, next.ID)
	}
	return next.ID, "چرخشی"
}
