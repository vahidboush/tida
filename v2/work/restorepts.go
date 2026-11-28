package main

// v2.40-RESTOREPTS: نقاط بازیابی تنظیمات — عکس فوری از همه تنظیمات
// (جدول meta + مجموعه‌های تنظیمات)، فقط تنظیمات، نه داده عملیاتی.
// بازیابی با پیش‌نمایش تفاوت + تأیید صریح، فقط سرپرست.
// Restore points for settings: a snapshot of all settings (the meta table
// + the settings record collections), never operational data. Restore shows
// a diff preview first and needs an explicit confirm; supervisor only.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
)

// v2.40-RESTOREPTS: مجموعه‌های تنظیمات که در اسنپ‌شات می‌آیند (در جدول records).
// Settings collections captured in a snapshot (stored in the records table).
var restoreSettingsCollections = []string{
	"roles", "ticketCategories", "accessTypes", "userStatuses", "cannedReplies",
	"departments", "employmentTypes", "ticketPools", "routingRules", "absences",
	"mapPositions", "sysRefLists", "topoPrefs", "dashPrefs", "skinPrefs", "taskTemplates",
	"orgNamePrefs", /* v2.49-ORGNAME */
	"orgLogoPrefs", /* v2.50-ORGLOGO */
}

// v2.40-RESTOREPTS: مجموعه‌های مرجع که فقط در حافظه‌اند (در records نیستند).
// Ref lists that live only in memory (not in the records table).
var restoreRefCollections = []string{"netEqTypes", "deliveryGroups", "assetTags"}

// v2.40-RESTOREPTS: کلیدهای meta که تنظیم نیستند و در اسنپ‌شات نمی‌آیند.
// Meta keys that are not settings and are never snapshotted/restored.
var restoreMetaExcluded = map[string]bool{"schema": true, "audit_head": true, "version": true, "history": true}

// v2.40-RESTOREPTS: سقف نقطه بازیابی (قدیمی‌ترین‌های غیرپین حذف می‌شوند).
// Restore-point cap (oldest unpinned points are deleted beyond it).
const restorePointCap = 30

// v2.40-RESTOREPTS: یک نقطه بازیابی (بدون بلاب دیتا — فهرست).
// One restore point (list view, without the data blob).
type restorePoint struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Note      string `json:"note"`
	Auto      bool   `json:"auto"`
	Pinned    bool   `json:"pinned"`
	CreatedAt int64  `json:"createdAt"`
	MetaKeys  int    `json:"metaKeys"`
	Records   int    `json:"records"`
}

// v2.40-RESTOREPTS: اسنپ‌شات کامل تنظیمات (بلاب JSON در جدول).
// Full settings snapshot (the JSON blob in the table).
type restoreSnapshot struct {
	Meta     map[string]string            `json:"meta"`
	Records  []restoreRecord              `json:"records"`
	RefLists map[string][]json.RawMessage `json:"refLists"`
}

// v2.40-RESTOREPTS: یک ردیف records در اسنپ‌شات (با پرچم حذف).
// One records row inside a snapshot (with its deleted flag).
type restoreRecord struct {
	Collection string          `json:"collection"`
	ID         string          `json:"id"`
	Data       json.RawMessage `json:"data"`
	Deleted    bool            `json:"deleted"`
}

// v2.40-RESTOREPTS: زمان‌بندی نقطه خودکار (در meta با کلید restore_pts).
// Auto restore-point schedule (stored in meta under restore_pts).
type restoreSchedule struct {
	Enabled bool   `json:"enabled"`
	Hour    int    `json:"hour"`    // 0-23
	Freq    string `json:"freq"`    // "daily" | "weekly"
	Weekday int    `json:"weekday"` // Go weekday 0=Sunday..6=Saturday
}

// v2.40-RESTOREPTS: زمان‌بندی پیش‌فرض — روزانه ساعت ۰۲:۰۰.
// Default schedule: daily at 02:00.
func defaultRestoreSchedule() restoreSchedule {
	return restoreSchedule{Enabled: true, Hour: 2, Freq: "daily", Weekday: 6}
}

// v2.40-RESTOREPTS: پیش‌نمایش تفاوت نقطه با وضعیت فعلی.
// Diff preview of a restore point against the current state.
type restorePreview struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	CreatedAt int64             `json:"createdAt"`
	Meta      restoreMetaDiff   `json:"meta"`
	Records   []restoreCollDiff `json:"records"`
	RefLists  []restoreCollDiff `json:"refLists"`
}

// v2.40-RESTOREPTS: تفاوت کلیدهای meta.
// Meta-key diff.
type restoreMetaDiff struct {
	Added   []string `json:"added"`
	Removed []string `json:"removed"`
	Changed []string `json:"changed"`
}

// v2.40-RESTOREPTS: تفاوت یک مجموعه (شمار اضافه/حذف/تغییر).
// One collection's diff (added/removed/changed counts).
type restoreCollDiff struct {
	Collection string `json:"collection"`
	Added      int    `json:"added"`
	Removed    int    `json:"removed"`
	Changed    int    `json:"changed"`
}

// v2.40-RESTOREPTS: شناسه یکتای نقطه بازیابی.
// New restore-point id.
func newRestorePointID() string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return "rp-" + fmt.Sprintf("%x", time.Now().UnixNano()) + "-" + hex.EncodeToString(b[:])
}

// v2.40-RESTOREPTS: ساخت اسنپ‌شات تنظیمات از meta + records + مجموعه‌های مرجع.
// فراخواننده قفل s.mu را دارد. ردیف‌های حذف‌شده (tombstone) هم می‌آیند تا
// رکوردی که بعد از اسنپ‌شات حذف شد، با بازیابی برگردد.
// Builds a settings snapshot from the meta table + the settings record rows
// (tombstones included, so a record deleted after the snapshot comes back
// on restore) + the in-memory ref lists. Caller holds s.mu.
func (s *server) buildRestoreSnapshotLocked() (*restoreSnapshot, error) {
	snap := &restoreSnapshot{Meta: map[string]string{}, Records: []restoreRecord{}, RefLists: map[string][]json.RawMessage{}}
	if s.db != nil {
		rows, err := s.db.Query(`SELECT key, value FROM meta`)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var k, v string
			if err := rows.Scan(&k, &v); err != nil {
				rows.Close()
				return nil, err
			}
			if restoreMetaExcluded[k] {
				continue
			}
			snap.Meta[k] = v
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
		ph := strings.Repeat("?,", len(restoreSettingsCollections))
		ph = strings.TrimSuffix(ph, ",")
		args := make([]any, 0, len(restoreSettingsCollections))
		for _, c := range restoreSettingsCollections {
			args = append(args, c)
		}
		recs, err := s.db.Query(`SELECT collection, id, data, deleted FROM records WHERE collection IN (`+ph+`) ORDER BY collection, id`, args...)
		if err != nil {
			return nil, err
		}
		for recs.Next() {
			var r restoreRecord
			var deleted int
			var data string
			if err := recs.Scan(&r.Collection, &r.ID, &data, &deleted); err != nil {
				recs.Close()
				return nil, err
			}
			r.Data = json.RawMessage(data)
			r.Deleted = deleted != 0
			snap.Records = append(snap.Records, r)
		}
		recs.Close()
		if err := recs.Err(); err != nil {
			return nil, err
		}
	}
	lists := stateRecordLists(&s.state)
	for _, c := range restoreRefCollections {
		cp := make([]json.RawMessage, len(lists[c]))
		copy(cp, lists[c])
		snap.RefLists[c] = cp
	}
	return snap, nil
}

// v2.40-RESTOREPTS: ساخت نقطه تازه (دستی یا خودکار) + اعمال سقف ۳۰.
// فراخواننده قفل s.mu را دارد.
// Creates a new restore point (manual or automatic) and enforces the cap.
// Caller holds s.mu.
func (s *server) createRestorePointLocked(name, note string, auto bool) (*restorePoint, error) {
	if s.db == nil {
		return nil, fmt.Errorf("no database")
	}
	snap, err := s.buildRestoreSnapshotLocked()
	if err != nil {
		return nil, err
	}
	data, err := json.Marshal(snap)
	if err != nil {
		return nil, err
	}
	if name == "" {
		if auto {
			name = "خودکار — " + time.Now().Format("2006-01-02 15:04")
		} else {
			name = "دستی — " + time.Now().Format("2006-01-02 15:04")
		}
	}
	id := newRestorePointID()
	created := time.Now().Unix()
	autoInt := 0
	if auto {
		autoInt = 1
	}
	if _, err := s.db.Exec(`INSERT INTO restore_points(id,name,note,auto,pinned,created_at,data) VALUES(?,?,?,?,0,?,?)`,
		id, name, note, autoInt, created, string(data)); err != nil {
		return nil, err
	}
	s.enforceRestoreCapLocked()
	return &restorePoint{ID: id, Name: name, Note: note, Auto: auto, CreatedAt: created, MetaKeys: len(snap.Meta), Records: len(snap.Records)}, nil
}

// v2.40-RESTOREPTS: سقف ۳۰ نقطه — قدیمی‌ترین‌های غیرپین حذف می‌شوند.
// فراخواننده قفل s.mu را دارد.
// Enforces the 30-point cap: deletes the oldest unpinned points beyond 30.
// Caller holds s.mu.
func (s *server) enforceRestoreCapLocked() {
	if s.db == nil {
		return
	}
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM restore_points`).Scan(&total); err != nil {
		return
	}
	excess := total - restorePointCap
	if excess <= 0 {
		return
	}
	rows, err := s.db.Query(`SELECT id FROM restore_points WHERE pinned=0 ORDER BY created_at ASC LIMIT ?`, excess)
	if err != nil {
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, id := range ids {
		_, _ = s.db.Exec(`DELETE FROM restore_points WHERE id=?`, id)
	}
}

// v2.40-RESTOREPTS: خواندن زمان‌بندی نقطه خودکار از meta (یا پیش‌فرض).
// Reads the auto restore-point schedule from meta (or defaults).
func (s *server) getRestoreSchedule() restoreSchedule {
	st := defaultRestoreSchedule()
	if s.db == nil {
		return st
	}
	var raw string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='restore_pts'`).Scan(&raw); err == nil {
		_ = json.Unmarshal([]byte(raw), &st)
	}
	if st.Hour < 0 || st.Hour > 23 {
		st.Hour = 2
	}
	if st.Freq != "daily" && st.Freq != "weekly" {
		st.Freq = "daily"
	}
	if st.Weekday < 0 || st.Weekday > 6 {
		st.Weekday = 6
	}
	return st
}

// v2.40-RESTOREPTS: ذخیره زمان‌بندی نقطه خودکار در meta.
// فراخواننده قفل s.mu را دارد.
// Saves the auto restore-point schedule in meta. Caller holds s.mu.
func (s *server) setRestoreScheduleLocked(st restoreSchedule) error {
	if s.db == nil {
		return nil
	}
	b, _ := json.Marshal(st)
	_, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES('restore_pts',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, string(b))
	return err
}

// v2.40-RESTOREPTS: فهرست نقاط بازیابی (تازه‌ترین اول).
// فراخواننده قفل s.mu را دارد.
// Lists the restore points (newest first). Caller holds s.mu.
func (s *server) listRestorePointsLocked() ([]restorePoint, error) {
	out := []restorePoint{}
	if s.db == nil {
		return out, nil
	}
	rows, err := s.db.Query(`SELECT id, name, note, auto, pinned, created_at, data FROM restore_points ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var p restorePoint
		var data string
		var autoInt, pinnedInt int
		if err := rows.Scan(&p.ID, &p.Name, &p.Note, &autoInt, &pinnedInt, &p.CreatedAt, &data); err != nil {
			return nil, err
		}
		p.Auto = autoInt != 0
		p.Pinned = pinnedInt != 0
		var snap restoreSnapshot
		if err := json.Unmarshal([]byte(data), &snap); err == nil {
			p.MetaKeys = len(snap.Meta)
			p.Records = len(snap.Records)
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// v2.40-RESTOREPTS: مقایسه دو فهرست رکورد بر اساس id → تعداد اضافه/حذف/تغییر.
// (a = فعلی، b = هدف؛ added یعنی با بازیابی اضافه می‌شود.)
// Compares two record lists by id: counts of added/removed/changed items
// (a = current, b = target; added means restore would add it).
func diffRecordLists(a, b []json.RawMessage) (added, removed, changed int) {
	am := map[string]string{}
	for _, raw := range a {
		am[recordIDOf(raw)] = string(raw)
	}
	bm := map[string]string{}
	for _, raw := range b {
		bm[recordIDOf(raw)] = string(raw)
	}
	for id, av := range am {
		if bv, ok := bm[id]; !ok {
			removed++
		} else if av != bv {
			changed++
		}
	}
	for id := range bm {
		if _, ok := am[id]; !ok {
			added++
		}
	}
	return
}

// v2.40-RESTOREPTS: پیش‌نمایش تفاوت نقطه با وضعیت فعلی (چه چیزی عوض می‌شود).
// فراخواننده قفل s.mu را دارد.
// Builds the diff preview of a restore point against the current state:
// what would be added/removed/changed if the point were applied.
// Caller holds s.mu.
func (s *server) buildRestorePreviewLocked(id string) (*restorePreview, error) {
	if s.db == nil {
		return nil, fmt.Errorf("no database")
	}
	var name, data string
	var created int64
	if err := s.db.QueryRow(`SELECT name, data, created_at FROM restore_points WHERE id=?`, id).Scan(&name, &data, &created); err != nil {
		return nil, fmt.Errorf("restore point not found")
	}
	var snap restoreSnapshot
	if err := json.Unmarshal([]byte(data), &snap); err != nil {
		return nil, err
	}
	pv := &restorePreview{ID: id, Name: name, CreatedAt: created}
	curMeta := map[string]string{}
	rows, err := s.db.Query(`SELECT key, value FROM meta`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			rows.Close()
			return nil, err
		}
		if restoreMetaExcluded[k] {
			continue
		}
		curMeta[k] = v
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	md := restoreMetaDiff{Added: []string{}, Removed: []string{}, Changed: []string{}}
	for k, v := range snap.Meta {
		if cv, ok := curMeta[k]; !ok {
			md.Added = append(md.Added, k)
		} else if cv != v {
			md.Changed = append(md.Changed, k)
		}
	}
	for k := range curMeta {
		if _, ok := snap.Meta[k]; !ok {
			md.Removed = append(md.Removed, k)
		}
	}
	sort.Strings(md.Added)
	sort.Strings(md.Removed)
	sort.Strings(md.Changed)
	pv.Meta = md
	lists := stateRecordLists(&s.state)
	pv.Records = []restoreCollDiff{}
	for _, c := range restoreSettingsCollections {
		var snapList []json.RawMessage
		for _, r := range snap.Records {
			if r.Collection == c && !r.Deleted {
				snapList = append(snapList, r.Data)
			}
		}
		a, rem, ch := diffRecordLists(lists[c], snapList)
		if a+rem+ch > 0 {
			pv.Records = append(pv.Records, restoreCollDiff{Collection: c, Added: a, Removed: rem, Changed: ch})
		}
	}
	pv.RefLists = []restoreCollDiff{}
	for _, c := range restoreRefCollections {
		a, rem, ch := diffRecordLists(lists[c], snap.RefLists[c])
		if a+rem+ch > 0 {
			pv.RefLists = append(pv.RefLists, restoreCollDiff{Collection: c, Added: a, Removed: rem, Changed: ch})
		}
	}
	return pv, nil
}

// v2.40-RESTOREPTS: اعمال نقطه بازیابی — جایگزینی تنظیمات + بامپ نسخه + audit.
// فراخواننده قفل s.mu را دارد. داده عملیاتی دست نمی‌خورد؛ فقط فهرست‌های
// تنظیمات و ردیف‌های meta جایگزین می‌شوند و persistStateLocked تفاوت
// رکوردها و tombstoneها را می‌نویسد تا کلاینت‌ها با پول بعدی بگیرند.
// Applies a restore point: replaces the settings lists and meta rows, bumps
// the global version so clients pull the change, then persists (which writes
// the record deltas + tombstones). Operational data is untouched.
// Caller holds s.mu.
func (s *server) applyRestorePointLocked(id string) (*restorePoint, error) {
	if s.db == nil {
		return nil, fmt.Errorf("no database")
	}
	var name, data string
	var created int64
	var autoInt, pinnedInt int
	if err := s.db.QueryRow(`SELECT name, data, created_at, auto, pinned FROM restore_points WHERE id=?`, id).Scan(&name, &data, &created, &autoInt, &pinnedInt); err != nil {
		return nil, fmt.Errorf("restore point not found")
	}
	var snap restoreSnapshot
	if err := json.Unmarshal([]byte(data), &snap); err != nil {
		return nil, err
	}
	// ۱. فهرست‌های تنظیمات از اسنپ‌شات (فقط ردیف‌های حذف‌نشده، به ترتیب اسنپ‌شات).
	lists := stateRecordLists(&s.state)
	byColl := map[string][]json.RawMessage{}
	for _, r := range snap.Records {
		if r.Deleted {
			continue
		}
		byColl[r.Collection] = append(byColl[r.Collection], r.Data)
	}
	for _, c := range restoreSettingsCollections {
		lists[c] = byColl[c] // nil وقتی اسنپ‌شات چیزی نداشت — persist بقیه را tombstone می‌کند
	}
	for _, c := range restoreRefCollections {
		if v, ok := snap.RefLists[c]; ok {
			lists[c] = v
		} else {
			lists[c] = nil
		}
	}
	setStateRecordLists(&s.state, lists)
	// ۲. ردیف‌های meta (به‌جز کلیدهای مستثنا).
	if _, err := s.db.Exec(`DELETE FROM meta WHERE key NOT IN ('schema','audit_head','version','history')`); err != nil {
		return nil, err
	}
	for k, v := range snap.Meta {
		if restoreMetaExcluded[k] {
			continue
		}
		if _, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?)`, k, v); err != nil {
			return nil, err
		}
	}
	// ۳. بامپ نسخه + persist (تفاوت رکوردها، tombstoneها، meta نسخه).
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		return nil, err
	}
	s.audit("sup", "restore.apply", fmt.Sprintf("point=%s name=%s", id, name))
	return &restorePoint{ID: id, Name: name, Auto: autoInt != 0, Pinned: pinnedInt != 0, CreatedAt: created, MetaKeys: len(snap.Meta), Records: len(snap.Records)}, nil
}

// v2.40-RESTOREPTS: زمان‌بند نقطه بازیابی خودکار — هر دقیقه چک می‌کند؛
// اگر ساعت/روز با زمان‌بندی بخواند و امروز نقطه خودکار نساخته باشد، می‌سازد.
// زمان‌بندی هر چرخه از نو خوانده می‌شود.
// Auto restore-point scheduler: checks every minute; creates an automatic
// point when the hour (and weekday, for weekly) matches and no auto point
// was created today yet. The schedule is re-read every cycle.
func runRestoreScheduler(s *server) {
	lastAuto := ""
	for {
		time.Sleep(time.Minute)
		if s.db == nil {
			continue
		}
		st := s.getRestoreSchedule()
		if !st.Enabled {
			continue
		}
		now := time.Now()
		if now.Hour() != st.Hour {
			continue
		}
		if st.Freq == "weekly" && int(now.Weekday()) != st.Weekday {
			continue
		}
		day := now.Format("2006-01-02")
		if lastAuto == day {
			continue
		}
		s.mu.Lock()
		var n int
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM restore_points WHERE auto=1 AND created_at>=?`, dayStartUnix(now)).Scan(&n)
		if n == 0 {
			name := "خودکار — " + now.Format("2006-01-02 15:04")
			if _, err := s.createRestorePointLocked(name, "", true); err == nil {
				lastAuto = day
				s.audit("system", "restore.auto", name)
			}
		} else {
			lastAuto = day
		}
		s.mu.Unlock()
	}
}

// v2.40-RESTOREPTS: یونیکس آغاز روز (برای «امروز نقطه خودکار هست؟»).
// Unix time of the start of the given day.
func dayStartUnix(t time.Time) int64 {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, t.Location()).Unix()
}

// بررسی توکن نشست برای نقاط بازیابی؛ توکن نامعتبر 401 و توکن معتبرِ غیرسرپرست 403 می‌گیرد (الگوی adCheckToken).
// Checks a session token for restore points; an invalid token gets 401 and a valid non-supervisor token gets 403 (adCheckToken pattern).
func restoreCheckSup(w http.ResponseWriter, s *server, tok, ip string) bool {
	lvl, ok := s.tokenLevel(tok, ip)
	if !ok {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return false
	}
	if lvl != "sup" {
		writeAdminErr(w, http.StatusForbidden, "supervisor only")
		return false
	}
	return true
}

// v2.40-RESTOREPTS: هندلر نقاط بازیابی (فقط سرپرست).
// Restore-points handler (supervisor only). Routes:
//
//	GET    /api/admin/restore-points               list
//	POST   /api/admin/restore-points               create manual point
//	GET    /api/admin/restore-points/settings      schedule settings
//	POST   /api/admin/restore-points/settings      save schedule
//	GET    /api/admin/restore-points/{id}/preview  diff vs current
//	POST   /api/admin/restore-points/{id}/restore  apply
//	POST   /api/admin/restore-points/{id}/pin      {pinned: bool}
//	DELETE /api/admin/restore-points/{id}          delete
func (s *server) handleRestorePoints(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/api/admin/restore-points")
	path = strings.Trim(path, "/")
	parts := []string{}
	if path != "" {
		parts = strings.Split(path, "/")
	}
	// زمان‌بندی
	if len(parts) == 1 && parts[0] == "settings" {
		switch r.Method {
		case http.MethodGet:
			if !restoreCheckSup(w, s, tokenFromRequest(r), s.clientIP(r)) {
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "schedule": s.getRestoreSchedule()})
			return
		case http.MethodPost:
			var req struct {
				Token   string `json:"token"`
				Enabled bool   `json:"enabled"`
				Hour    int    `json:"hour"`
				Freq    string `json:"freq"`
				Weekday int    `json:"weekday"`
			}
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeAdminErr(w, http.StatusBadRequest, "bad json")
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			if !restoreCheckSup(w, s, req.Token, s.clientIP(r)) {
				return
			}
			if req.Hour < 0 || req.Hour > 23 || (req.Freq != "daily" && req.Freq != "weekly") || req.Weekday < 0 || req.Weekday > 6 {
				writeAdminErr(w, http.StatusBadRequest, "schedule values out of range")
				return
			}
			st := restoreSchedule{Enabled: req.Enabled, Hour: req.Hour, Freq: req.Freq, Weekday: req.Weekday}
			if err := s.setRestoreScheduleLocked(st); err != nil {
				writeAdminErr(w, http.StatusInternalServerError, "save failed")
				return
			}
			s.audit("sup", "restore.schedule", fmt.Sprintf("enabled=%v hour=%d freq=%s weekday=%d", st.Enabled, st.Hour, st.Freq, st.Weekday))
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "schedule": st})
			return
		}
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	// فهرست / ساخت
	if len(parts) == 0 {
		switch r.Method {
		case http.MethodGet:
			if !restoreCheckSup(w, s, tokenFromRequest(r), s.clientIP(r)) {
				return
			}
			s.mu.RLock()
			pts, err := s.listRestorePointsLocked()
			s.mu.RUnlock()
			if err != nil {
				writeAdminErr(w, http.StatusInternalServerError, "list failed")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "points": pts})
			return
		case http.MethodPost:
			var req struct {
				Token string `json:"token"`
				Name  string `json:"name"`
				Note  string `json:"note"`
			}
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeAdminErr(w, http.StatusBadRequest, "bad json")
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			if !restoreCheckSup(w, s, req.Token, s.clientIP(r)) {
				return
			}
			pt, err := s.createRestorePointLocked(req.Name, req.Note, false)
			if err != nil {
				writeAdminErr(w, http.StatusInternalServerError, "create failed")
				return
			}
			s.audit("sup", "restore.create", fmt.Sprintf("point=%s name=%s", pt.ID, pt.Name))
			writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "point": pt})
			return
		}
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	// پیش‌نمایش / بازیابی / پین
	if len(parts) == 2 {
		id, action := parts[0], parts[1]
		switch {
		case action == "preview" && r.Method == http.MethodGet:
			if !restoreCheckSup(w, s, tokenFromRequest(r), s.clientIP(r)) {
				return
			}
			s.mu.RLock()
			pv, err := s.buildRestorePreviewLocked(id)
			s.mu.RUnlock()
			if err != nil {
				writeAdminErr(w, http.StatusNotFound, "restore point not found")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "preview": pv})
			return
		case action == "restore" && r.Method == http.MethodPost:
			var req struct {
				Token string `json:"token"`
			}
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeAdminErr(w, http.StatusBadRequest, "bad json")
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			if !restoreCheckSup(w, s, req.Token, s.clientIP(r)) {
				return
			}
			pt, err := s.applyRestorePointLocked(id)
			if err != nil {
				writeAdminErr(w, http.StatusNotFound, "restore point not found")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version, "point": pt})
			return
		case action == "pin" && r.Method == http.MethodPost:
			var req struct {
				Token  string `json:"token"`
				Pinned bool   `json:"pinned"`
			}
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeAdminErr(w, http.StatusBadRequest, "bad json")
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			if !restoreCheckSup(w, s, req.Token, s.clientIP(r)) {
				return
			}
			pin := 0
			if req.Pinned {
				pin = 1
			}
			if _, err := s.db.Exec(`UPDATE restore_points SET pinned=? WHERE id=?`, pin, id); err != nil {
				writeAdminErr(w, http.StatusInternalServerError, "pin failed")
				return
			}
			s.audit("sup", "restore.pin", fmt.Sprintf("point=%s pinned=%v", id, req.Pinned))
			writeJSON(w, http.StatusOK, map[string]any{"ok": true})
			return
		}
		writeAdminErr(w, http.StatusNotFound, "not found")
		return
	}
	// حذف
	if len(parts) == 1 && r.Method == http.MethodDelete {
		var req struct {
			Token string `json:"token"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeAdminErr(w, http.StatusBadRequest, "bad json")
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if !restoreCheckSup(w, s, req.Token, s.clientIP(r)) {
			return
		}
		if _, err := s.db.Exec(`DELETE FROM restore_points WHERE id=?`, parts[0]); err != nil {
			writeAdminErr(w, http.StatusInternalServerError, "delete failed")
			return
		}
		s.audit("sup", "restore.delete", "point="+parts[0])
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}
	writeAdminErr(w, http.StatusNotFound, "not found")
}
