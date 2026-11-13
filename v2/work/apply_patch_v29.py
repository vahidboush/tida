#!/usr/bin/env python3
# apply_patch_v29.py — anchor-based patches for v2.9 (item 3 automation).
# Base: v2.8 deliverable state. Idempotent-ish and fail-loud: every anchor
# must match exactly once (or the stated count); aborts on first miss.
# Markers: /*v2.9-AI-ABLIGH*/ etc. (Go) + v29- comments (mock/driver).
import pathlib, sys

WORK = pathlib.Path(__file__).parent
V2 = WORK.parent


def rep(path, old, new, n=1):
    p = pathlib.Path(path)
    s = p.read_text(encoding='utf-8')
    c = s.count(old)
    assert c == n, f'{p.name}: anchor count {c} (want {n}): {old[:110]!r}'
    p.write_text(s.replace(old, new), encoding='utf-8')
    print(f'  ok: {p.name}: {old[:70]!r}')


def rep_go(old, new, n=1):
    rep(WORK / 'ai.go', old, new, n)


# ================= ai.go =================
print('== ai.go ==')

# ---- A1. v2.9 header note ----
rep_go('''// اصول ثابت (نقض‌ناپذیر):''', '''// v2.9 — ابزار ابلاغ + چارت/پوشش سازمان + رفع شکاف تریاژ (§۲۲):
//   - ابزار نوشتنی «ablagh.create»: جمله زبان طبیعی ابلاغ را می‌گیرد
//     (نام کامل شخص، شماره و تاریخ ابلاغ، نقش تازه، واحد) و با همان
//     الگوی نوشتنی‌ها (پیش‌نمایش + confirmId) موتور ابلاغ v2.7 را
//     صدا می‌زند؛ کد ملی هرگز به مدل نمی‌رسد — سرور شخص را از روی
//     نام پیدا می‌کند. فقط سرپرست (view.full).
//   - دو ابزار خواندنی «org.chart» و «org.coverage» از دیتابیس زنده.
//   - تریاژ: assigneeHint به راهبر همان محل حل می‌شود (پوشش roster)،
//     اسنپ‌شات فشرده زنده در پرامپت می‌آید و توضیح دسته‌ها در
//     ticket.create از aiCategoryNames() زنده ساخته می‌شود.
//   - انسان در حلقه می‌ماند: شروع و پایان هر گردش‌کار با انسان —
//     پیش‌نمایش و تأیید/رد + توضیحات؛ هیچ اجرای خودکار بدون تأیید.
//
// اصول ثابت (نقض‌ناپذیر):''')

# ---- A2. allow-list count ----
rep_go('۱۰ ابزار مجاز (allow-list سختگیرانه). خواندنی‌ها مستقیم اجرا می‌شوند؛',
       '۱۳ ابزار مجاز (allow-list سختگیرانه). خواندنی‌ها مستقیم اجرا می‌شوند؛')

# ---- A3/A4. allow-lists ----
rep_go('''var aiReadTools = map[string]bool{
	"ticket.search": true, "asset.search": true,
	"ticket.weekly_report": true, "server.status": true,
}''', '''var aiReadTools = map[string]bool{
	"ticket.search": true, "asset.search": true,
	"ticket.weekly_report": true, "server.status": true,
	"org.chart": true, "org.coverage": true, /*v2.9-AI-ABLIGH*/
}''')

rep_go('''var aiWriteTools = map[string]bool{
	"ticket.create": true, "ticket.assign": true, "ticket.set_status": true,
	"task.create": true, "ticket.add_note": true, "ticket.resolve": true,
}''', '''var aiWriteTools = map[string]bool{
	"ticket.create": true, "ticket.assign": true, "ticket.set_status": true,
	"task.create": true, "ticket.add_note": true, "ticket.resolve": true,
	"ablagh.create": true, /*v2.9-AI-ABLIGH*/
}''')

# ---- A5. aiCommandTools becomes a method with live category description ----
rep_go('''// فهرست ۱۰ ابزار فرمان دستیار (ticket.create و...).
// The 10 command-assistant tools (ticket.create, ...).
func aiCommandTools() []ollamaToolDef {
	return []ollamaToolDef{
		aiToolDef("ticket.create", "ثبت تیکت تازه", map[string]any{
			"title":      strProp("عنوان تیکت (الزامی)"),
			"desc":       strProp("شرح مشکل"),
			"categoryId": strProp("شناسه دسته: tc-hw سخت‌افزار، tc-sw نرم‌افزار، tc-net شبکه، tc-sys سامانه‌های شهرداری، tc-acc دسترسی، tc-sec امنیت"),
			"priority":   strProp("اولویت: low, medium, high, urgent"),
		}, []string{"title"}),''', '''// فهرست ۱۳ ابزار فرمان دستیار (ticket.create و...).
// The 13 command-assistant tools (ticket.create, ...).
// v2.9: متد است تا توضیح دسته‌ها را زنده بسازد (نه هاردکد، §۲۲ج).
func (s *server) aiCommandTools() []ollamaToolDef {
	s.mu.RLock()
	defer s.mu.RUnlock()
	catDesc := "شناسه دسته: " + s.aiCategoryDesc()
	return []ollamaToolDef{
		aiToolDef("ticket.create", "ثبت تیکت تازه", map[string]any{
			"title":      strProp("عنوان تیکت (الزامی)"),
			"desc":       strProp("شرح مشکل"),
			"categoryId": strProp(catDesc),
			"priority":   strProp("اولویت: low, medium, high, urgent"),
		}, []string{"title"}),''')

# ---- A6. three new tool defs (org.chart, org.coverage, ablagh.create) ----
rep_go('''		aiToolDef("ticket.resolve", "حل تیکت با نوشتن راه‌حل", map[string]any{
			"ticketRef": strProp("کد تیکت یا شناسه آن (الزامی)"),
			"solution":  strProp("راه‌حل نهایی (الزامی)"),
		}, []string{"ticketRef", "solution"}),
	}
}''', '''		aiToolDef("ticket.resolve", "حل تیکت با نوشتن راه‌حل", map[string]any{
			"ticketRef": strProp("کد تیکت یا شناسه آن (الزامی)"),
			"solution":  strProp("راه‌حل نهایی (الزامی)"),
		}, []string{"ticketRef", "solution"}),
		aiToolDef("org.chart", "چارت سازمان: واحدها، محل‌ها و نقش‌های سازمانی با تعداد نفرات (خواندنی)", map[string]any{
			"query": strProp("عبارت فیلتر روی نام واحد/محل/نقش یا نام شخص (اختیاری؛ خالی = همه)"),
		}, []string{}),
		aiToolDef("org.coverage", "پوشش راهبر و کارشناس: راهبر هر واحد و کارشناس مسئول هر سامانه (خواندنی)", map[string]any{
			"unit":      strProp("نام واحد/محل (اختیاری؛ خالی = همه واحدها)"),
			"accessKey": strProp("کلید دسترسی مثل a05 یا a10 (اختیاری؛ خالی = همه سامانه‌ها)"),
		}, []string{}),
		aiToolDef("ablagh.create", "ثبت ابلاغ تازه و ساخت تیکت‌های خودکار برای کارشناس‌های مسئول (فقط سرپرست؛ نوشتنی — پیش‌نمایش و تأیید لازم است)", map[string]any{
			"person":   strProp("نام کامل شخص (نام + نام خانوادگی، الزامی) — کد ملی را نده؛ سرور از روی نام پیدا می‌کند"),
			"number":   strProp("شماره ابلاغ (الزامی)"),
			"date":     strProp("تاریخ ابلاغ به جلالی YYYY/MM/DD (الزامی)"),
			"newPost":  strProp("نقش سازمانی تازه — نام یا شناسه نقش (الزامی)"),
			"unit":     strProp("واحد/محل تازه (الزامی)"),
			"office":   strProp("محل/ساختمان تازه (اختیاری)"),
			"ou":       strProp("OU تازه (اختیاری)"),
			"action":   strProp("اقدام: update (به‌روزرسانی دسترسی‌ها) یا block (مسدود کردن همه دسترسی‌ها)؛ پیش‌فرض update"),
			"accesses": strProp("کلیدهای دسترسی a01 تا a17 با کاما جدا (اختیاری؛ خالی = بدون تغییر دسترسی)"),
		}, []string{"person", "number", "date", "newPost", "unit"}),
	}
}''')

# ---- A7. call site ----
rep_go('}, aiCommandTools(), false)', '}, s.aiCommandTools(), false)')

# ---- A8. live hints appended to the command system prompt ----
rep_go('''	sys := "تو دستیار فرمان فارسی سامانه پشتیبانی شهرداری اراک هستی. کاربر یک جمله فارسی می‌گوید؛ اگر یک اقدام مشخص است، دقیقاً یک ابزار را صدا بزن. اگر جمله مبهم است، ابزار صدا نزن و یک سؤال کوتاه بپرس. شناسه یا کد تیکت را حدس نزن؛ اگر کد را نمی‌دانی، بپرس. فقط ابزارهای داده‌شده مجازند."''',
       '''	sys := "تو دستیار فرمان فارسی سامانه پشتیبانی شهرداری اراک هستی. کاربر یک جمله فارسی می‌گوید؛ اگر یک اقدام مشخص است، دقیقاً یک ابزار را صدا بزن. اگر جمله مبهم است، ابزار صدا نزن و یک سؤال کوتاه بپرس. شناسه یا کد تیکت را حدس نزن؛ اگر کد را نمی‌دانی، بپرس. فقط ابزارهای داده‌شده مجازند." + s.aiCommandLiveHints()''')

print('part 1 done')

# ---- A9. resolve ablagh args at command time (stored, so confirm executes exactly what was previewed) ----
rep_go('''		s.mu.RLock()
		preview, verr := s.aiValidateToolCall(view, name, args)
		s.mu.RUnlock()''', '''		s.mu.RLock()
		preview, verr := s.aiValidateToolCall(view, name, args)
		storeArgs := args
		if verr == nil && name == "ablagh.create" {
			if ra, _, rerr := s.aiResolveAblaghArgs(view, args); rerr == nil {
				storeArgs = ra
			} else {
				verr = rerr
			}
		}
		s.mu.RUnlock()''')

# ---- A10. pending store uses resolved args ----
rep_go('id := aiPendingStore(aiPendingCmd{Tool: name, Args: args, Token: req.Token, Actor: actor, Preview: preview})',
       'id := aiPendingStore(aiPendingCmd{Tool: name, Args: storeArgs, Token: req.Token, Actor: actor, Preview: preview})')

# ---- A11. confirm-time preview-mismatch guard for ablagh.create ----
rep_go('''	s.mu.Lock()
	if _, verr := s.aiValidateToolCall(view, cmd.Tool, cmd.Args); verr != nil {
		s.mu.Unlock()
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": verr.Error()})
		return
	}
	result, err := s.aiExecWrite(view, actor, cmd.Tool, cmd.Args)''', '''	s.mu.Lock()
	if _, verr := s.aiValidateToolCall(view, cmd.Tool, cmd.Args); verr != nil {
		s.mu.Unlock()
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": verr.Error()})
		return
	}
	// v2.9: اگر بین پیش‌نمایش و تأیید چیزی عوض شده باشد (دسترسی‌ها،
	// کارشناس مسئول)، پیش‌نمایش تازه با پیش‌نمایش تأییدشده فرق می‌کند
	// و تأیید رد می‌شود — کاربر باید فرمان را دوباره بگوید.
	if cmd.Tool == "ablagh.create" {
		if _, np, nerr := s.aiResolveAblaghArgs(view, cmd.Args); nerr != nil || np != cmd.Preview {
			s.mu.Unlock()
			writeJSON(w, http.StatusConflict, map[string]any{"error": "preview changed — please re-run the command"})
			return
		}
	}
	result, err := s.aiExecWrite(view, actor, cmd.Tool, cmd.Args)''')

# ---- A12. triage: live snapshot (requester unit, units, asset count) ----
rep_go('''	title, desc := aiStr(t, "title"), aiStr(t, "desc")
	code := aiStr(t, "code")
	catNames := s.aiCategoryNames()
	s.mu.RUnlock()''', '''	title, desc := aiStr(t, "title"), aiStr(t, "desc")
	code := aiStr(t, "code")
	catNames := s.aiCategoryNames()
	triageUnit := s.aiTriageUnit(aiStr(t, "requesterId"))
	triageUnits := s.aiOrgUnitsLocked()
	triageAssets := len(s.state.Deliveries) + len(s.state.NetEquip)
	s.mu.RUnlock()''')

# ---- A13. triage prompt gains the snapshot + assigneeHint guidance ----
rep_go('''	user := "عنوان: " + aiSanitizeText(title) + "\\nشرح: " + aiSanitizeText(desc) +
		"\\nدسته‌های موجود: " + strings.Join(names, "، ") +
		"\\nاولویت‌ها: low, medium, high, urgent" +
		"\\nخروجی JSON: {\\"category\\": \\"نام دسته\\", \\"priority\\": \\"...\\", \\"assigneeHint\\": \\"نام راهبر پیشنهادی یا خالی\\", \\"summary\\": \\"خلاصه یک‌خطی\\", \\"confidence\\": 0.0 تا 1.0}"''',
       '''	user := "عنوان: " + aiSanitizeText(title) + "\\nشرح: " + aiSanitizeText(desc) +
		"\\nدسته‌های موجود: " + strings.Join(names, "، ") +
		"\\nواحد گزارش‌دهنده: " + firstNonEmpty(triageUnit, "—") +
		"\\nواحدها: " + strings.Join(triageUnits, "، ") +
		"\\nتجهیزات ثبت‌شده: " + strconv.Itoa(triageAssets) + " رکورد" +
		"\\nاولویت‌ها: low, medium, high, urgent" +
		"\\nخروجی JSON: {\\"category\\": \\"نام دسته\\", \\"priority\\": \\"...\\", \\"assigneeHint\\": \\"نام راهبر واحد گزارش‌دهنده یا خالی\\", \\"summary\\": \\"خلاصه یک‌خطی\\", \\"confidence\\": 0.0 تا 1.0}"''')

# ---- A14. triage: resolve assigneeHint to the covering راهبر ----
rep_go('''	sug.Summary = aiSanitizeText(strings.TrimSpace(sug.Summary))
	sug.AssigneeHint = aiSanitizeText(strings.TrimSpace(sug.AssigneeHint))
	if len(sug.Summary) > 300 {
		sug.Summary = sug.Summary[:300]
	}''', '''	sug.Summary = aiSanitizeText(strings.TrimSpace(sug.Summary))
	sug.AssigneeHint = aiSanitizeText(strings.TrimSpace(sug.AssigneeHint))
	if len(sug.Summary) > 300 {
		sug.Summary = sug.Summary[:300]
	}
	// v2.9 (§۲۲الف): assigneeHint را به راهبر همان محل حل می‌کنیم
	// (پوشش roster)؛ اگر راهبر پیشنهادی مدل آن واحد را پوشش ندهد،
	// راهبر همان واحد جایگزین می‌شود. سرور تصمیم نهایی را می‌گیرد، نه مدل.
	assigneeName, assigneeID := s.aiResolveTriageAssignee(sug.AssigneeHint, triageUnit)
	sug.AssigneeHint = assigneeName''')

# ---- A15. triage response gains assigneeId ----
rep_go('''	writeJSON(w, http.StatusOK, map[string]any{
		"ticketId": req.TicketID, "category": sug.Category, "categoryId": catID,
		"priority": sug.Priority, "assigneeHint": sug.AssigneeHint,
		"summary": sug.Summary, "confidence": sug.Confidence,
	})''', '''	writeJSON(w, http.StatusOK, map[string]any{
		"ticketId": req.TicketID, "category": sug.Category, "categoryId": catID,
		"priority": sug.Priority, "assigneeHint": sug.AssigneeHint, "assigneeId": assigneeID,
		"summary": sug.Summary, "confidence": sug.Confidence,
	})''')

# ---- A16. validate cases: org.chart, org.coverage, ablagh.create ----
rep_go('''	case "ticket.search":
		if len(aiArgStr(args, "query")) < 1 || len(aiArgStr(args, "query")) > 200 {
			return "", fmt.Errorf("bad query")
		}
		return "", nil''', '''	case "org.chart":
		if len(aiArgStr(args, "query")) > 200 {
			return "", fmt.Errorf("bad query")
		}
		return "", nil
	case "org.coverage":
		if len(aiArgStr(args, "unit")) > 200 {
			return "", fmt.Errorf("bad unit")
		}
		if k := aiArgStr(args, "accessKey"); k != "" && !ablaghValidKey(k) {
			return "", fmt.Errorf("bad accessKey")
		}
		return "", nil
	case "ablagh.create":
		// فقط سرپرست ابلاغ ثبت می‌کند (فرم دستی هم همین‌طور است).
		// Only the supervisor files an ابلاغ (same as the manual form).
		if !view.full {
			return "", fmt.Errorf("forbidden")
		}
		_, preview, err := s.aiResolveAblaghArgs(view, args)
		if err != nil {
			return "", err
		}
		return preview, nil
	case "ticket.search":
		if len(aiArgStr(args, "query")) < 1 || len(aiArgStr(args, "query")) > 200 {
			return "", fmt.Errorf("bad query")
		}
		return "", nil''')

# ---- A17. exec-read cases: org.chart, org.coverage ----
rep_go('''	case "ticket.weekly_report":
		now := time.Now()''', '''	case "org.chart":
		return s.aiOrgChart(aiArgStr(args, "query")), nil
	case "org.coverage":
		return s.aiOrgCoverage(aiArgStr(args, "unit"), aiArgStr(args, "accessKey")), nil
	case "ticket.weekly_report":
		now := time.Now()''')

# ---- A18. exec-write case: ablagh.create (engine, never rewritten) ----
rep_go('''	case "ticket.assign":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return nil, fmt.Errorf("ticket not found")
		}
		aid, aname, err := s.aiResolveAssignee(aiArgStr(args, "assignee"))''', '''	case "ablagh.create":
		// موتور ابلاغ v2.7 را صدا می‌زند (همان workflow فرم دستی)؛
		// کد ملی و مشخصات شخص از رکورد سرور می‌آیند، نه از مدل.
		ra, _, err := s.aiResolveAblaghArgs(view, args)
		if err != nil {
			return nil, err
		}
		req := ablaghCreateRequest{
			Number: aiArgStr(ra, "number"), Date: aiArgStr(ra, "date"),
			NationalID: aiArgStr(ra, "nationalId"),
			FirstName: aiArgStr(ra, "firstName"), LastName: aiArgStr(ra, "lastName"),
			NewPost: aiArgStr(ra, "newPost"), NewPostName: aiArgStr(ra, "newPostName"),
			Unit: aiArgStr(ra, "unit"), Office: aiArgStr(ra, "office"), OU: aiArgStr(ra, "ou"),
			Action: aiArgStr(ra, "action"),
		}
		if acc, ok := ra["accesses"]; ok {
			if list, ok := acc.([]string); ok {
				req.Accesses = list
			}
		}
		res, err := s.ablaghCreateLocked(req, true)
		if err != nil {
			return nil, err
		}
		ids := []string{}
		codes := []string{}
		for _, tk := range res.Tickets {
			ids = append(ids, aiStr(tk, "id"))
			codes = append(codes, aiStr(tk, "code"))
		}
		return map[string]any{"ablaghId": aiStr(res.Ablagh, "id"), "number": aiStr(res.Ablagh, "number"),
			"ticketIds": ids, "ticketCodes": codes, "personId": res.PersonID,
			"createdUser": res.CreatedUser, "reassigned": res.Reassigned}, nil
	case "ticket.assign":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return nil, fmt.Errorf("ticket not found")
		}
		aid, aname, err := s.aiResolveAssignee(aiArgStr(args, "assignee"))''')

print('part 2 done')

# ---- A19. v2.9 helpers section (before the alerts section) ----
HELPERS = r'''
// ---------------------------------------------------------------- v2.9: ابلاغ با زبان طبیعی + چارت/پوشش سازمان
// v2.9: natural-language ابلاغ + org chart/coverage (all live, no hardcode).
// Callers hold s.mu unless noted.

var aiRoleFA = map[string]string{
	"role-op": "راهبر", "role-net": "کارشناس شبکه و سخت‌افزار",
	"role-sw": "کارشناس نرم‌افزار", "role-guest": "مهمان",
	"role-sup": "سرپرست", "role-admin": "مدیر",
}

// aiRoleName turns a roster role id into its Persian display name.
func aiRoleName(id string) string {
	if n, ok := aiRoleFA[id]; ok {
		return n
	}
	return id
}

// aiFaDigitsToEn converts Persian/Arabic-Indic digits to ASCII digits.
// ارقام فارسی/عربی را به انگلیسی برمی‌گرداند (برای تاریخ ابلاغ).
func aiFaDigitsToEn(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= '۰' && r <= '۹':
			b.WriteRune('0' + (r - '۰'))
		case r >= '٠' && r <= '٩':
			b.WriteRune('0' + (r - '٠'))
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// aiAccessTitle resolves an access key to its live title (state
// AccessTypes first, engine catalog fallback — titles come from the
// live catalog, so the v2.8 a10 rename is picked up automatically).
func (s *server) aiAccessTitle(key string) string {
	for _, raw := range s.state.AccessTypes {
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		k := aiStr(m, "key")
		if k == "" {
			k = aiStr(m, "id")
		}
		if k == key {
			if t := aiStr(m, "title"); t != "" {
				return t
			}
			if n := aiStr(m, "name"); n != "" {
				return n
			}
		}
	}
	return ablaghAccessTitle(key)
}

// aiCategoryDesc builds the live "id=name" list for the ticket.create
// tool description (v2.9 §22c — no hardcoded category ids).
func (s *server) aiCategoryDesc() string {
	names := s.aiCategoryNames()
	ids := make([]string, 0, len(names))
	for id := range names {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	parts := make([]string, 0, len(ids))
	for _, id := range ids {
		parts = append(parts, id+"="+names[id])
	}
	return strings.Join(parts, "، ")
}

// aiCommandLiveHints builds the live suffix of the command system prompt:
// category names, access keys+titles, and the ابلاغ/org usage rules.
// Takes RLock itself (called without a lock from handleAICommand).
func (s *server) aiCommandLiveHints() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var b strings.Builder
	b.WriteString("\nدسته‌های تیکت: " + s.aiCategoryDesc() + ".")
	b.WriteString("\nدسترسی‌ها (کلید=عنوان): ")
	keys := make([]string, 0, len(ablaghAccessCatalog))
	for _, c := range ablaghAccessCatalog {
		keys = append(keys, c.Key+"="+s.aiAccessTitle(c.Key))
	}
	b.WriteString(strings.Join(keys, "، ") + ".")
	b.WriteString("\nابلاغ: برای «ابلاغ فلان شخص به فلان واحد/نقش» ابزار ablagh.create را با نام کامل شخص، شماره و تاریخ ابلاغ، نقش سازمانی تازه و واحد صدا بزن؛ کد ملی را حدس نزن و نپرس — سرور شخص را از روی نام پیدا می‌کند؛ اگر نام شخص مبهم بود یا پیدا نشد، ابزار صدا نزن و بپرس؛ اگر دسترسی‌ها گفته نشد، accesses را خالی بگذار (بدون تغییر دسترسی). برای دانستن چارت سازمان org.chart و برای راهبر/کارشناس مسئول org.coverage را صدا بزن.")
	return b.String()
}

// aiOrgUnitsLocked returns distinct user units, most people first (cap 12).
// Units come from live user records, never a hardcoded list.
func (s *server) aiOrgUnitsLocked() []string {
	counts := map[string]int{}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) == nil {
			if n := strings.TrimSpace(aiStr(u, "unit")); n != "" {
				counts[n]++
			}
		}
	}
	names := make([]string, 0, len(counts))
	for n := range counts {
		names = append(names, n)
	}
	sort.Slice(names, func(i, j int) bool {
		if counts[names[i]] != counts[names[j]] {
			return counts[names[i]] > counts[names[j]]
		}
		return names[i] < names[j]
	})
	if len(names) > 12 {
		names = names[:12]
	}
	return names
}

// aiTriageUnit returns the reporting user's unit for a ticket.
func (s *server) aiTriageUnit(requesterID string) string {
	if requesterID == "" {
		return ""
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) == nil && aiStr(u, "id") == requesterID {
			return strings.TrimSpace(aiStr(u, "unit"))
		}
	}
	return ""
}

// aiRosterName resolves a roster id to a display name ("" when unknown).
func (s *server) aiRosterName(id string) string {
	for _, e := range s.admin.Roster {
		if e.ID == id {
			return e.Name
		}
	}
	return ""
}

// aiResolveTriageAssignee resolves the model's assigneeHint to the راهبر
// of the ticket's unit (v2.9 §22a). Takes RLock itself.
func (s *server) aiResolveTriageAssignee(hint, unit string) (string, string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	hint = strings.TrimSpace(hint)
	if hint != "" {
		for _, e := range s.admin.Roster {
			if e.RoleID == "role-op" && e.Name == hint {
				if len(e.Scopes) == 0 || unit == "" || scopeContains(e.Scopes, unit) {
					return e.Name, e.ID
				}
				break
			}
		}
	}
	if rr := s.ablaghRRPick(unit); rr != nil {
		return rr.Name, rr.ID
	}
	return hint, ""
}

// aiOrgChart builds the live org chart: units, offices and posts with
// headcounts, plus people matching the query (names only — never
// national IDs or phones, which must not reach the model).
func (s *server) aiOrgChart(query string) map[string]any {
	q := strings.TrimSpace(query)
	unitC, offC, postC := map[string]int{}, map[string]int{}, map[string]int{}
	people := []map[string]any{}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) != nil {
			continue
		}
		if n := strings.TrimSpace(aiStr(u, "unit")); n != "" {
			unitC[n]++
		}
		if n := strings.TrimSpace(aiStr(u, "office")); n != "" {
			offC[n]++
		}
		if n := strings.TrimSpace(aiStr(u, "post")); n != "" {
			postC[n]++
		}
		if q != "" && len(people) < 10 {
			full := strings.Join(strings.Fields(strings.TrimSpace(aiStr(u, "firstName")+" "+aiStr(u, "lastName"))), " ")
			if full == "" {
				full = strings.TrimSpace(aiStr(u, "name"))
			}
			if strings.Contains(full, q) || strings.Contains(aiStr(u, "unit"), q) || strings.Contains(aiStr(u, "post"), q) {
				people = append(people, map[string]any{"name": full, "unit": aiStr(u, "unit"), "office": aiStr(u, "office"), "post": aiStr(u, "post")})
			}
		}
	}
	// Posts defined in the posts collection (no users yet) count as 0.
	for _, raw := range s.state.Posts {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil {
			if n := strings.TrimSpace(aiStr(m, "name")); n != "" {
				if _, ok := postC[n]; !ok {
					postC[n] = 0
				}
			}
		}
	}
	mk := func(c map[string]int, capN int) []map[string]any {
		names := make([]string, 0, len(c))
		for n := range c {
			names = append(names, n)
		}
		sort.Slice(names, func(i, j int) bool {
			if c[names[i]] != c[names[j]] {
				return c[names[i]] > c[names[j]]
			}
			return names[i] < names[j]
		})
		if len(names) > capN {
			names = names[:capN]
		}
		out := []map[string]any{}
		for _, n := range names {
			out = append(out, map[string]any{"name": n, "count": c[n]})
		}
		return out
	}
	return map[string]any{"units": mk(unitC, 50), "offices": mk(offC, 50), "posts": mk(postC, 50), "people": people}
}

// aiOrgCoverage answers who covers a unit and who owns each system
// (v2.9): راهبران with their scopes, experts with their live
// responsibilities. Never returns hashes, salts or tokens.
func (s *server) aiOrgCoverage(unit, accessKey string) map[string]any {
	unit = strings.TrimSpace(unit)
	accessKey = strings.TrimSpace(accessKey)
	rahebaran := []map[string]any{}
	experts := []map[string]any{}
	for _, e := range s.admin.Roster {
		switch e.RoleID {
		case "role-op":
			if unit != "" && len(e.Scopes) > 0 && !scopeContains(e.Scopes, unit) {
				continue
			}
			scopes := e.Scopes
			if scopes == nil {
				scopes = []string{}
			}
			rahebaran = append(rahebaran, map[string]any{"id": e.ID, "name": e.Name, "role": aiRoleName(e.RoleID), "scopes": scopes})
		case "role-sw", "role-net":
			if accessKey != "" {
				found := false
				for _, k := range e.Responsibilities {
					if k == accessKey {
						found = true
						break
					}
				}
				if !found {
					continue
				}
			}
			resp := []map[string]any{}
			for _, k := range e.Responsibilities {
				resp = append(resp, map[string]any{"key": k, "title": s.aiAccessTitle(k)})
			}
			experts = append(experts, map[string]any{"id": e.ID, "name": e.Name, "role": aiRoleName(e.RoleID), "responsibilities": resp})
		}
	}
	return map[string]any{"unit": unit, "accessKey": accessKey, "rahebaran": rahebaran, "experts": experts}
}

// aiFindPersonByName resolves a full name to a user record (exact
// full-name match first, then a unique last-name match). National IDs
// never leave the server: the model only ever sends names.
func (s *server) aiFindPersonByName(name string) (map[string]any, error) {
	name = strings.Join(strings.Fields(name), " ")
	if name == "" {
		return nil, fmt.Errorf("person required")
	}
	var lastMatches []map[string]any
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) != nil {
			continue
		}
		full := strings.Join(strings.Fields(strings.TrimSpace(aiStr(u, "firstName")+" "+aiStr(u, "lastName"))), " ")
		if full == "" {
			full = strings.Join(strings.Fields(aiStr(u, "name")), " ")
		}
		if full == name {
			return u, nil
		}
		if aiStr(u, "lastName") != "" && aiStr(u, "lastName") == name {
			lastMatches = append(lastMatches, u)
		}
	}
	if len(lastMatches) == 1 {
		return lastMatches[0], nil
	}
	if len(lastMatches) > 1 {
		return nil, fmt.Errorf("ambiguous person")
	}
	return nil, fmt.Errorf("person not found")
}

// aiResolvePost resolves a post name or id to (id, display name) from
// the live posts collection, falling back to user records.
func (s *server) aiResolvePost(nameOrID string) (string, string) {
	nameOrID = strings.TrimSpace(nameOrID)
	for _, raw := range s.state.Posts {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil {
			if aiStr(m, "id") == nameOrID {
				return aiStr(m, "id"), firstNonEmpty(aiStr(m, "name"), nameOrID)
			}
			if aiStr(m, "name") == nameOrID {
				return aiStr(m, "id"), aiStr(m, "name")
			}
		}
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) == nil && aiStr(u, "post") == nameOrID {
			return nameOrID, nameOrID
		}
	}
	return nameOrID, nameOrID
}

// aiArgStringList reads a string-list argument (comma/space-separated
// string or JSON array) as a []string.
func aiArgStringList(args map[string]any, key string) []string {
	switch v := args[key].(type) {
	case string:
		parts := strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == '،' || r == ' ' })
		out := []string{}
		for _, p := range parts {
			if p = strings.TrimSpace(p); p != "" {
				out = append(out, p)
			}
		}
		return out
	case []any:
		out := []string{}
		for _, it := range v {
			if s, ok := it.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	}
	return nil
}

// aiResolveAblaghArgs validates an ablagh.create call against live state
// and returns the normalized args (person resolved server-side, defaults
// filled) plus the Persian preview the user confirms. It writes nothing.
// The resolver is idempotent: normalized args resolve to themselves.
func (s *server) aiResolveAblaghArgs(view roleView, args map[string]any) (map[string]any, string, error) {
	if !view.full {
		return nil, "", fmt.Errorf("forbidden")
	}
	person, err := s.aiFindPersonByName(aiArgStr(args, "person"))
	if err != nil {
		return nil, "", err
	}
	number := strings.TrimSpace(aiArgStr(args, "number"))
	if number == "" || len(number) > 100 {
		return nil, "", fmt.Errorf("bad number")
	}
	dateRaw := strings.TrimSpace(aiArgStr(args, "date"))
	if !aiJalaliDateRe.MatchString(aiFaDigitsToEn(dateRaw)) {
		return nil, "", fmt.Errorf("bad date (YYYY/MM/DD)")
	}
	postID, postName := s.aiResolvePost(aiArgStr(args, "newPost"))
	if postID == "" {
		return nil, "", fmt.Errorf("bad newPost")
	}
	unit := strings.TrimSpace(aiArgStr(args, "unit"))
	if unit == "" {
		unit = strings.TrimSpace(aiStr(person, "unit"))
	}
	if unit == "" {
		return nil, "", fmt.Errorf("bad unit")
	}
	office := strings.TrimSpace(aiArgStr(args, "office"))
	if office == "" {
		office = strings.TrimSpace(aiStr(person, "office"))
	}
	ou := strings.TrimSpace(aiArgStr(args, "ou"))
	if ou == "" {
		ou = strings.TrimSpace(aiStr(person, "ou"))
	}
	action := strings.TrimSpace(aiArgStr(args, "action"))
	if action == "" {
		action = "update"
	}
	if action != "update" && action != "block" {
		return nil, "", fmt.Errorf("bad action")
	}
	// Current accesses of the person (checked keys).
	current := ablaghUserAccesses(person)
	curChecked := []string{}
	for _, c := range ablaghAccessCatalog {
		if m, ok := current[c.Key]; ok {
			if b, ok := m["checked"].(bool); ok && b {
				curChecked = append(curChecked, c.Key)
			}
		}
	}
	accesses := aiArgStringList(args, "accesses")
	if len(accesses) == 0 {
		accesses = curChecked
	}
	desired := map[string]bool{}
	for _, k := range accesses {
		if !ablaghValidKey(k) {
			return nil, "", fmt.Errorf("unknown access key: %s", k)
		}
		desired[k] = true
	}
	// Changed keys, mirroring the v2.7 engine (block => all checked).
	changed := []string{}
	if action == "block" {
		changed = curChecked
	} else {
		for _, c := range ablaghAccessCatalog {
			cur := false
			if m, ok := current[c.Key]; ok {
				if b, ok := m["checked"].(bool); ok {
					cur = b
				}
			}
			if desired[c.Key] != cur {
				changed = append(changed, c.Key)
			}
		}
	}
	fullName := strings.Join(strings.Fields(strings.TrimSpace(aiStr(person, "firstName")+" "+aiStr(person, "lastName"))), " ")
	if fullName == "" {
		fullName = strings.TrimSpace(aiStr(person, "name"))
	}
	lines := []string{fmt.Sprintf("ابلاغ %s (%s) — %s → نقش «%s» در «%s»", number, dateRaw, fullName, postName, unit)}
	if len(changed) == 0 {
		lines = append(lines, "دسترسی‌ها: بدون تغییر (تیکتی ساخته نمی‌شود).")
	} else {
		lines = append(lines, fmt.Sprintf("دسترسی‌ها: %s تیکت ساخته می‌شود:", fmt.Sprint(len(changed))))
		for _, key := range changed {
			verb := "اضافه شود"
			if action == "block" {
				verb = "مسدود شود"
			} else if !desired[key] {
				verb = "کم شود"
			}
			assigneeID, ccIDs := s.ablaghRoute(key, unit)
			assignee := s.aiRosterName(assigneeID)
			if assignee == "" {
				assignee = "مسئول مشخص نشده — صف سرپرست"
			}
			cc := ""
			if len(ccIDs) > 0 {
				if n := s.aiRosterName(ccIDs[0]); n != "" {
					cc = " (کپی: " + n + ")"
				}
			}
			lines = append(lines, fmt.Sprintf("• %s %s — %s → %s%s", key, s.aiAccessTitle(key), verb, assignee, cc))
		}
	}
	lines = append(lines, "با تأیید، واحد/نقش شخص به‌روز و تیکت‌ها ساخته می‌شوند؛ تیک دسترسی فقط با تأیید کارشناس در تیکت عوض می‌شود.")
	// Normalized args: everything explicit, so confirm executes exactly
	// what was previewed. The national ID comes from the server record.
	ra := map[string]any{
		"person": fullName, "number": number, "date": dateRaw,
		"nationalId": aiStr(person, "nationalId"),
		"firstName": aiStr(person, "firstName"), "lastName": aiStr(person, "lastName"),
		"newPost": postID, "newPostName": postName,
		"unit": unit, "office": office, "ou": ou, "action": action,
		"accesses": accesses,
	}
	return ra, strings.Join(lines, "\n"), nil
}

'''
rep_go('// ---------------------------------------------------------------- alerts (§3.2)', HELPERS + '// ---------------------------------------------------------------- alerts (§3.2)')

# ---- A-fix. aiArgStringList: accept []string (normalized args) ----
# v2.9 fix (found by TestAIAblaghCommandFlow): the resolver stores
# accesses as []string in the normalized args, but aiArgStringList only
# handled string/[]any — confirm re-resolved to curChecked and the
# preview guard 409d. The resolver must be idempotent on its own output.
rep_go('''	case []any:
		out := []string{}
		for _, it := range v {
			if s, ok := it.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	}
	return nil
}''', '''	case []any:
		out := []string{}
		for _, it := range v {
			if s, ok := it.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	case []string:
		// v2.9: normalized ablagh args carry accesses as []string — the
		// resolver must be idempotent on its own output (else confirm
		// re-resolves to curChecked and the preview guard 409s).
		out := make([]string, 0, len(v))
		for _, s := range v {
			if s = strings.TrimSpace(s); s != "" {
				out = append(out, s)
			}
		}
		return out
	}
	return nil
}''')

print('part 3 done')

# ================= ablagh.go: factor the engine =================
print('== ablagh.go ==')
AB = WORK / 'ablagh.go'
ab = AB.read_text(encoding='utf-8')

START = '\tnow := aiNowISO()\n\t// --- person: find or create from the ابلاغ itself. ---'
END = '\tw.Header().Set("Content-Type", "application/json")\n'
si = ab.index(START)
ei = ab.index(END)
assert si < ei, 'ablagh segment anchors out of order'
seg = ab[si:ei]

# Inner replacements inside the segment (handler -> engine function).
inner = [
    ('''\t\tif user == nil {
\t\t\twriteAdminErr(w, http.StatusInternalServerError, "user record missing")
\t\t\treturn
\t\t}''', '''\t\tif user == nil {
\t\t\treturn nil, fmt.Errorf("user record missing")
\t\t}'''),
    ('''\tif err := s.persistStateLocked(); err != nil {
\t\twriteAdminErr(w, http.StatusInternalServerError, "cannot persist: "+err.Error())
\t\treturn
\t}''', '''\tif err := s.persistStateLocked(); err != nil {
\t\treturn nil, fmt.Errorf("cannot persist: %w", err)
\t}'''),
    ('''\ts.audit("sup", "ablagh.create", "ابلاغ "+req.Number+" برای "+fullName+" — "+fmt.Sprint(len(ticketIDs))+" تیکت")''',
     '''\tdetail := "ابلاغ " + req.Number + " برای " + fullName + " — " + fmt.Sprint(len(ticketIDs)) + " تیکت"
\tif viaAI {
\t\tdetail += " (دستیار فرمان)"
\t}
\ts.audit("sup", "ablagh.create", detail)'''),
    ('''s.ablaghAppendHistory("سرپرست", "sup", "add", "ablagh", "ابلاغ "+req.Number+" — "+fullName,''',
     '''s.ablaghAppendHistory(actorLabel, "sup", "add", "ablagh", "ابلاغ "+req.Number+" — "+fullName,'''),
    ('''\t\ts.ablaghAppendHistory("سرپرست", "sup", "edit", "ablagh", fullName,''',
     '''\t\ts.ablaghAppendHistory(actorLabel, "sup", "edit", "ablagh", fullName,'''),
    ('''"history": []any{map[string]any{"ts": now, "actor": "سرپرست", "text": "از ابلاغ " + req.Number + " ساخته شد • اقدام: " + verb}}''',
     '''"history": []any{map[string]any{"ts": now, "actor": actorLabel, "text": "از ابلاغ " + req.Number + " ساخته شد • اقدام: " + verb}}'''),
]
for old, new in inner:
    c = seg.count(old)
    assert c == 1, f'ablagh inner anchor count {c}: {old[:80]!r}'
    seg = seg.replace(old, new)
print('  ok: ablagh inner replacements')

# actorLabel + desired set at the top of the segment; the segment ends
# with the audit call (not '}').
assert seg.startswith('\tnow := aiNowISO()\n')
seg = seg.replace('\tnow := aiNowISO()\n',
                  '\tdesired := ablaghDesiredSet(req)\n\tactorLabel := "سرپرست"\n\tif viaAI {\n\t\tactorLabel = "سرپرست (دستیار فرمان)"\n\t}\n\tnow := aiNowISO()\n', 1)
assert seg.rstrip().endswith('s.audit("sup", "ablagh.create", detail)'), 'ablagh segment end'
seg = seg.rstrip() + '\n\treturn &ablaghCreateResult{Ablagh: ablagh, Tickets: ticketsOut, PersonID: userID, CreatedUser: createdUser, Reassigned: reassigned}, nil\n'

# New handler body: call the engine, then write the response from res.
head = ab[:si]
# The handler head keeps only the 400 validation for unknown keys; the
# desired set itself is built inside the engine via ablaghDesiredSet
# (ablagh_test.go asserts 400 for an unknown key, so this stays here).
old_desired = '''\tdesired := map[string]bool{}
\tif req.Action == "update" {
\t\tfor _, k := range req.Accesses {
\t\t\tif !ablaghValidKey(k) {
\t\t\t\twriteAdminErr(w, http.StatusBadRequest, "unknown access key: "+k)
\t\t\t\treturn
\t\t\t}
\t\t\tdesired[k] = true
\t\t}
\t}
'''
new_desired = '''\t// Unknown keys are rejected here (400); the desired end-state set is
\t// built inside ablaghCreateLocked via ablaghDesiredSet.
\tif req.Action == "update" {
\t\tfor _, k := range req.Accesses {
\t\t\tif !ablaghValidKey(k) {
\t\t\t\twriteAdminErr(w, http.StatusBadRequest, "unknown access key: "+k)
\t\t\t\treturn
\t\t\t}
\t\t}
\t}
'''
assert head.count(old_desired) == 1, 'ablagh head desired anchor'
head = head.replace(old_desired, new_desired)
tail = ab[ei:]
assert tail.startswith('\tw.Header().Set("Content-Type", "application/json")\n')
# Response encoder must read from res now.
old_enc = '''\tjson.NewEncoder(w).Encode(map[string]any{
\t\t"ok": true, "ablagh": ablagh, "tickets": ticketsOut,
\t\t"personId": userID, "createdUser": createdUser, "reassigned": reassigned,
\t})'''
new_enc = '''\tjson.NewEncoder(w).Encode(map[string]any{
\t\t"ok": true, "ablagh": res.Ablagh, "tickets": res.Tickets,
\t\t"personId": res.PersonID, "createdUser": res.CreatedUser, "reassigned": res.Reassigned,
\t})'''
assert tail.count(old_enc) == 1, 'ablagh response encoder anchor'
tail = tail.replace(old_enc, new_enc)
call = '''\tres, err := s.ablaghCreateLocked(req, false)
\tif err != nil {
\t\twriteAdminErr(w, http.StatusInternalServerError, err.Error())
\t\treturn
\t}
'''
ab2 = head + call + tail

# Insert the engine function + result type before ablaghPostName.
FUNC = '''
// ablaghDesiredSet builds the desired end-state access set for an ابلاغ:
// update => exactly the requested keys; block => none (all revoked).
// Keys are validated by the caller (the handler head rejects unknown
// keys with 400; the AI tool validates via aiValidateAblaghArgs).
func ablaghDesiredSet(req ablaghCreateRequest) map[string]bool {
\tdesired := map[string]bool{}
\tif req.Action == "update" {
\t\tfor _, k := range req.Accesses {
\t\t\tdesired[k] = true
\t\t}
\t}
\treturn desired
}

// ablaghCreateResult is the outcome of one ابلاغ workflow run.
type ablaghCreateResult struct {
\tAblagh      map[string]any
\tTickets     []map[string]any
\tPersonID    string
\tCreatedUser bool
\tReassigned  int
}

// ablaghCreateLocked runs the whole ابلاغ workflow (person lookup/
// creation, OU/Office auto-update, one ticket per changed system,
// ticket reassignment to the new راهبر) under the caller's lock.
// It is shared by the supervisor form (handleAblaghCreate) and the
// command assistant's ablagh.create tool (aiExecWrite) — the engine
// is never rewritten per caller. viaAI marks assistant-driven runs
// in the audit log and timeline.
func (s *server) ablaghCreateLocked(req ablaghCreateRequest, viaAI bool) (*ablaghCreateResult, error) {
''' + seg + '''}

'''
anchor = '// ablaghPostName resolves a post id to its display name from the'
assert ab2.count(anchor) == 1, 'ablaghPostName anchor'
ab2 = ab2.replace(anchor, FUNC + anchor, 1)
AB.write_text(ab2, encoding='utf-8')
print('  ok: ablagh.go factored (handleAblaghCreate -> ablaghCreateLocked)')

# ================= template version bump =================
print('== template ==')
rep(WORK / 'template-v2.html', '<div class="side-ver">v2.8 • شبکه‌ای</div>',
    '<div class="side-ver">v2.9 • شبکه‌ای</div>')
rep(WORK / 'template-v2.html', '— v2.8 • <span id="footStats">',
    '— v2.9 • <span id="footStats">')
# build_v2.py guards the template version — bump its assertion too.
rep(V2 / 'build_v2.py', "assert 'v2.8 • شبکه‌ای' in tpl  # v2.8",
    "assert 'v2.9 • شبکه‌ای' in tpl  # v2.9")

# ================= mock_ollama.py =================
print('== mock_ollama.py ==')
MOCK = WORK / 'mock_ollama.py'
mk = MOCK.read_text(encoding='utf-8')
old_cmd = '''    if any(k in t for k in ("ثبت تیکت", "تیکت تازه", "تیکت جدید", "تیکت بساز")):'''
new_cmd = '''    if "ابلاغ" in t:
        # v2.9: «ابلاغ <نام> به <واحد> با نقش <نقش>» -> ablagh.create.
        person = ""
        m = re.search(r"ابلاغ\\s+(.+?)\\s+به\\s+", t)
        if m:
            person = m.group(1).strip(" :،-")
        unit = ""
        m = re.search(r"\\sبه\\s+(.+?)(?:\\s+با\\s+نقش\\s+|$)", t)
        if m:
            unit = m.group(1).strip(" :،-")
        post = ""
        m = re.search(r"نقش\\s+(.+)$", t)
        if m:
            post = m.group(1).strip(" :،-")
        if not person:
            return None
        return ("ablagh.create", {
            "person": person, "number": "۱۴۰۵-۹۹۹", "date": "۱۴۰۵/۰۸/۲۱",
            "newPost": post or "کارشناس فناوری اطلاعات",
            "unit": unit or "منطقه ۱",
            "accesses": "a01,a03,a04,a05,a10"})
    if "چارت" in t:
        q = t.replace("چارت", "").replace("سازمان", "").strip(" :،-")
        return ("org.chart", {"query": q})
    if "پوشش" in t:
        unit = ""
        m = re.search(r"پوشش\\s+(.+)$", t)
        if m:
            unit = m.group(1).strip(" :،-")
        return ("org.coverage", {"unit": unit})
    if any(k in t for k in ("ثبت تیکت", "تیکت تازه", "تیکت جدید", "تیکت بساز")):'''
assert mk.count(old_cmd) == 1, 'mock match_command anchor'
mk = mk.replace(old_cmd, new_cmd)
old_tri = '''            return {"message": {"role": "assistant", "content": json.dumps({
                "category": triage_category(text),
                "priority": triage_priority(text),
                "assigneeHint": "",
                "summary": text[:80],
                "confidence": 0.9}, ensure_ascii=False)},'''
new_tri = '''            hint = ""
            for nm in ("وحید اصفهانی", "سارا محمدی", "علی رضایی"):
                if nm.split()[0] in text:
                    hint = nm
                    break
            return {"message": {"role": "assistant", "content": json.dumps({
                "category": triage_category(text),
                "priority": triage_priority(text),
                "assigneeHint": hint,
                "summary": text[:80],
                "confidence": 0.9}, ensure_ascii=False)},'''
assert mk.count(old_tri) == 1, 'mock triage anchor'
mk = mk.replace(old_tri, new_tri)
MOCK.write_text(mk, encoding='utf-8')
print('  ok: mock_ollama.py v2.9 rules')

# ================= run-v2.sh: wire the v29 driver =================
print('== run-v2.sh ==')
rep(V2 / 'run-v2.sh',
    '''  TIMEOUT=1500 run_driver v27 check-v27.js "$DRIVER/profile-v27" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"''',
    '''  TIMEOUT=1500 run_driver v27 check-v27.js "$DRIVER/profile-v27" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.9: ابلاغ با زبان طبیعی + org.chart/org.coverage + مسیریابی تریاژ.
  # Fresh server + mock Ollama (the v25 mock lifecycle already ended).
  MOCK_PID="$U/staging/mock-ollama.pid"
  (python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
  for i in $(seq 1 20); do sleep 0.5; curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break; done
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v29 check-v29.js "$DRIVER/profile-v29" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
  rm -f "$MOCK_PID"''')

print('ALL PATCHES DONE')
