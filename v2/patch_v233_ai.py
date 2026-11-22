#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.33 AI patch — part 5: ticket.create with topicId + server routing,
ticket.routing_preview + ticket.draft_reply tools, triage topic suggestion,
agent mode (multi-step read loop, writes still need confirm), settings switch.
Idempotent, anchor-based, fail-loud. Marker: v2.33-AI.
Run: python3 patch_v233_ai.py  (from ~/workspace/kb-app/v2)
"""
import sys

GO = 'work/ai.go'
TPL = 'work/template-v2.html'
FAILED = []


def rep(path, anchor, new, must=True, count=1):
    s = open(path, encoding='utf-8').read()
    if new and new in s:
        print('SKIP (already applied): ' + anchor[:60].replace('\n', ' '))
        return s
    if not new and anchor not in s:
        print('SKIP (already removed): ' + anchor[:60].replace('\n', ' '))
        return s
    if s.count(anchor) != count:
        FAILED.append('%s: anchor not found x%d: %r' % (path, count, anchor[:80]))
        return s
    s = s.replace(anchor, new, count)
    print('OK: ' + anchor[:60].replace('\n', ' '))
    open(path, 'w', encoding='utf-8').write(s)
    return s


# ================= Go: aiSettings + AgentMode =================
rep(GO,
    "type aiSettings struct {\n\tEnabled    bool   `json:\"enabled\"`\n",
    "type aiSettings struct {\n\tEnabled    bool   `json:\"enabled\"`\n\tAgentMode  bool   `json:\"agentMode\"`\n",
)
rep(GO,
    "\treturn aiSettings{Enabled: false, OllamaURL: \"http://localhost:11434\", Model: \"qwen3.5:4b\", TimeoutSec: 120, EmbedModel: \"bge-m3\", WhisperCmd: \"\"}\n",
    "\treturn aiSettings{Enabled: false, AgentMode: false, OllamaURL: \"http://localhost:11434\", Model: \"qwen3.5:4b\", TimeoutSec: 120, EmbedModel: \"bge-m3\", WhisperCmd: \"\"}\n",
)
rep(GO,
    "\t\twriteJSON(w, http.StatusOK, map[string]any{\"enabled\": cfg.Enabled, \"ollamaUrl\": cfg.OllamaURL, \"model\": cfg.Model, \"timeoutSec\": cfg.TimeoutSec, \"embedModel\": cfg.EmbedModel, \"whisperCmd\": cfg.WhisperCmd})\n",
    "\t\twriteJSON(w, http.StatusOK, map[string]any{\"enabled\": cfg.Enabled, \"agentMode\": cfg.AgentMode, \"ollamaUrl\": cfg.OllamaURL, \"model\": cfg.Model, \"timeoutSec\": cfg.TimeoutSec, \"embedModel\": cfg.EmbedModel, \"whisperCmd\": cfg.WhisperCmd})\n",
)
rep(GO,
    "\t\tEnabled    bool   `json:\"enabled\"`\n\t\tOllamaURL  string `json:\"ollamaUrl\"`\n",
    "\t\tEnabled    bool   `json:\"enabled\"`\n\t\tAgentMode  bool   `json:\"agentMode\"`\n\t\tOllamaURL  string `json:\"ollamaUrl\"`\n",
)
rep(GO,
    "\tcfg := aiSettings{Enabled: req.Enabled, OllamaURL: strings.TrimSpace(req.OllamaURL), Model: model, TimeoutSec: timeout, EmbedModel: embedModel, WhisperCmd: whisperCmd}\n",
    "\tcfg := aiSettings{Enabled: req.Enabled, AgentMode: req.AgentMode, OllamaURL: strings.TrimSpace(req.OllamaURL), Model: model, TimeoutSec: timeout, EmbedModel: embedModel, WhisperCmd: whisperCmd}\n",
)
rep(GO,
    "\ts.audit(\"sup\", \"ai.settings\", fmt.Sprintf(\"enabled=%v model=%s url=%s embed=%s whisper=%v\", cfg.Enabled, cfg.Model, cfg.OllamaURL, cfg.EmbedModel, cfg.WhisperCmd != \"\"))\n",
    "\ts.audit(\"sup\", \"ai.settings\", fmt.Sprintf(\"enabled=%v agent=%v model=%s url=%s embed=%s whisper=%v\", cfg.Enabled, cfg.AgentMode, cfg.Model, cfg.OllamaURL, cfg.EmbedModel, cfg.WhisperCmd != \"\"))\n",
)
rep(GO,
    "\twriteJSON(w, http.StatusOK, map[string]any{\"ok\": true, \"enabled\": cfg.Enabled, \"ollamaUrl\": cfg.OllamaURL, \"model\": cfg.Model, \"timeoutSec\": cfg.TimeoutSec, \"embedModel\": cfg.EmbedModel, \"whisperCmd\": cfg.WhisperCmd})\n",
    "\twriteJSON(w, http.StatusOK, map[string]any{\"ok\": true, \"enabled\": cfg.Enabled, \"agentMode\": cfg.AgentMode, \"ollamaUrl\": cfg.OllamaURL, \"model\": cfg.Model, \"timeoutSec\": cfg.TimeoutSec, \"embedModel\": cfg.EmbedModel, \"whisperCmd\": cfg.WhisperCmd})\n",
)

# ================= Go: loadAISettings restores agentMode =================
rep(GO,
    "\tcfg.Enabled = saved.Enabled\n\treturn cfg\n}\n",
    "\tcfg.Enabled = saved.Enabled\n\tcfg.AgentMode = saved.AgentMode\n\treturn cfg\n}\n",
)

# ================= Go: read-tool registry =================
rep(GO,
    "var aiReadTools = map[string]bool{\n\t\"ticket.search\": true, \"asset.search\": true,\n\t\"ticket.weekly_report\": true, \"server.status\": true,\n\t\"org.chart\": true, \"org.coverage\": true, /*v2.9-AI-ABLIGH*/\n}\n",
    "var aiReadTools = map[string]bool{\n\t\"ticket.search\": true, \"asset.search\": true,\n\t\"ticket.weekly_report\": true, \"server.status\": true,\n\t\"org.chart\": true, \"org.coverage\": true, /*v2.9-AI-ABLIGH*/\n\t\"ticket.routing_preview\": true, \"ticket.draft_reply\": true, /*v2.33-AI*/\n}\n",
)

# ================= Go: tool definitions =================
rep(GO,
    """\t\taiToolDef("ticket.create", "ثبت تیکت تازه", map[string]any{
\t\t\t"title":      strProp("عنوان تیکت (الزامی)"),
\t\t\t"desc":       strProp("شرح مشکل"),
\t\t\t"categoryId": strProp(catDesc),
\t\t\t"priority":   strProp("اولویت: low, medium, high, urgent"),
\t\t}, []string{"title"}),""",
    """\t\taiToolDef("ticket.create", "ثبت تیکت تازه", map[string]any{
\t\t\t"title":      strProp("عنوان تیکت (الزامی)"),
\t\t\t"desc":       strProp("شرح مشکل"),
\t\t\t"categoryId": strProp(catDesc),
\t\t\t"topicId":    strProp("شناسه موضوع (اختیاری؛ از فهرست موضوع‌های دسته)"),
\t\t\t"priority":   strProp("اولویت: low, medium, high, urgent"),
\t\t}, []string{"title"}),
\t\taiToolDef("ticket.routing_preview", "پیش‌نمایش مسیریابی تیکت: با دسته و موضوع، تیکت به چه کسی می‌رسد و چرا (خواندنی)", map[string]any{
\t\t\t"categoryId":  strProp(catDesc),
\t\t\t"topicId":     strProp("شناسه موضوع (اختیاری)"),
\t\t\t"requesterId": strProp("شناسه درخواست‌کننده (اختیاری؛ خالی = بدون واحد گزارش‌دهنده)"),
\t\t}, []string{"categoryId"}),
\t\taiToolDef("ticket.draft_reply", "پیش‌نویس پاسخ تیکت از روی داده‌های آن (خواندنی؛ چیزی ثبت نمی‌کند)", map[string]any{
\t\t\t"ticketRef": strProp("کد تیکت (مثل T-1405-0001) یا شناسه آن (الزامی)"),
\t\t\t"tone":      strProp("لحن: رسمی (پیش‌فرض)، دوستانه، کوتاه"),
\t\t}, []string{"ticketRef"}),""",
)

# ================= Go: topic helpers (after aiCategoryDesc) =================
rep(GO,
    """// aiCommandLiveHints builds the live suffix of the command system prompt:""",
    """// aiTopicRef is one topic of a ticket category (live, from state).
// یک موضوع از دسته تیکت.
type aiTopicRef struct {
\tID   string `json:"id"`
\tName string `json:"name"`
}

// aiCategoryTopics returns the live topics of a category (caller holds s.mu).
// موضوع‌های زنده یک دسته (قفل از پیش گرفته شده).
func (s *server) aiCategoryTopics(catID string) []aiTopicRef {
\tfor _, raw := range s.state.TicketCategories {
\t\tvar c struct {
\t\t\tID     string       `json:"id"`
\t\t\tTopics []aiTopicRef `json:"topics"`
\t\t}
\t\tif err := json.Unmarshal(raw, &c); err == nil && c.ID == catID {
\t\t\treturn c.Topics
\t\t}
\t}
\treturn nil
}

// aiTopicName resolves a topic id (or name) inside a category (caller holds s.mu).
// نام موضوع را از روی شناسه یا نامش در دسته پیدا می‌کند.
func (s *server) aiTopicName(catID, topicID string) (string, bool) {
\tfor _, tp := range s.aiCategoryTopics(catID) {
\t\tif tp.ID == topicID || tp.Name == topicID {
\t\t\treturn tp.Name, true
\t\t}
\t}
\treturn "", false
}

// aiResolveTopic resolves a topic name/id to (id, name); empty input -> ("","").
// شناسه و نام موضوع را حل می‌کند؛ ورودی خالی یعنی بدون موضوع.
func (s *server) aiResolveTopic(catID, ref string) (string, string) {
\tif ref == "" || catID == "" {
\t\treturn "", ""
\t}
\tfor _, tp := range s.aiCategoryTopics(catID) {
\t\tif tp.ID == ref || tp.Name == ref {
\t\t\treturn tp.ID, tp.Name
\t\t}
\t}
\treturn "", ""
}

// aiTopicListLocked builds the triage-prompt topic line (caller holds s.mu).
// فهرست «دسته: موضوع‌ها» برای پرامپت تریاژ.
func (s *server) aiTopicListLocked() string {
\tnames := s.aiCategoryNames()
\tids := make([]string, 0, len(names))
\tfor id := range names {
\t\tids = append(ids, id)
\t}
\tsort.Strings(ids)
\tparts := []string{}
\tfor _, id := range ids {
\t\ttps := s.aiCategoryTopics(id)
\t\tif len(tps) == 0 {
\t\t\tcontinue
\t\t}
\t\ttn := make([]string, 0, len(tps))
\t\tfor _, tp := range tps {
\t\t\ttn = append(tn, tp.Name)
\t\t}
\t\tparts = append(parts, names[id]+": "+strings.Join(tn, "، "))
\t}
\treturn strings.Join(parts, "؛ ")
}

// aiCommandLiveHints builds the live suffix of the command system prompt:""",
)

# ================= Go: validate ticket.create (topic + routing preview) =================
rep(GO,
    """\t\t\t} else {
\t\t\t\tcatName = n
\t\t\t}
\t\t}
\t\treturn fmt.Sprintf("تیکت تازه «%s» — دسته %s، اولویت %s", title, firstNonEmpty(catName, "—"), aiPrioFA[prio]), nil""",
    """\t\t\t} else {
\t\t\t\tcatName = n
\t\t\t}
\t\t}
\t\ttopicID := aiArgStr(args, "topicId")
\t\ttopicName := ""
\t\tif topicID != "" {
\t\t\tif catID == "" {
\t\t\t\treturn "", fmt.Errorf("bad topicId")
\t\t\t}
\t\t\tnm, ok := s.aiTopicName(catID, topicID)
\t\t\tif !ok {
\t\t\t\treturn "", fmt.Errorf("bad topicId")
\t\t\t}
\t\t\ttopicName = nm
\t\t}
\t\trouteNote := ""
\t\tif catID != "" {
\t\t\tt := map[string]any{"categoryId": catID, "topicId": topicID, "requesterId": ""}
\t\t\taid, how, what := s.routeTicketGo(t, false)
\t\t\tif aid != "" {
\t\t\t\t_, aname, _ := s.aiResolveAssignee(aid)
\t\t\t\trouteNote = " — مسیریابی: " + firstNonEmpty(aname, aid) + " (" + how + " — " + what + ")"
\t\t\t} else {
\t\t\t\trouteNote = " — مسیریابی: صف سرپرست (" + how + ")"
\t\t\t}
\t\t}
\t\tif topicName != "" {
\t\t\treturn fmt.Sprintf("تیکت تازه «%s» — دسته %s، موضوع %s، اولویت %s%s", title, firstNonEmpty(catName, "—"), topicName, aiPrioFA[prio], routeNote), nil
\t\t}
\t\treturn fmt.Sprintf("تیکت تازه «%s» — دسته %s، اولویت %s%s", title, firstNonEmpty(catName, "—"), aiPrioFA[prio], routeNote), nil""",
)

# ================= Go: validate new read tools =================
rep(GO,
    """\tcase "org.chart":
\t\tif len(aiArgStr(args, "query")) > 200 {
\t\t\treturn "", fmt.Errorf("bad query")
\t\t}
\t\treturn "", nil""",
    """\tcase "ticket.routing_preview":
\t\tcatID := aiArgStr(args, "categoryId")
\t\tif catID == "" {
\t\t\treturn "", fmt.Errorf("bad categoryId")
\t\t}
\t\tnames := s.aiCategoryNames()
\t\tif _, ok := names[catID]; !ok {
\t\t\tfound := false
\t\t\tfor id, nm := range names {
\t\t\t\tif nm == catID {
\t\t\t\t\tcatID, found = id, true
\t\t\t\t\tbreak
\t\t\t\t}
\t\t\t}
\t\t\tif !found {
\t\t\t\treturn "", fmt.Errorf("bad categoryId")
\t\t\t}
\t\t}
\t\tif topicID := aiArgStr(args, "topicId"); topicID != "" {
\t\t\tif _, ok := s.aiTopicName(catID, topicID); !ok {
\t\t\t\treturn "", fmt.Errorf("bad topicId")
\t\t\t}
\t\t}
\t\treturn "پیش‌نمایش مسیریابی برای دسته «" + names[catID] + "»", nil
\tcase "ticket.draft_reply":
\t\tt := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
\t\tif t == nil {
\t\t\treturn "", fmt.Errorf("ticket not found")
\t\t}
\t\tif !s.aiTicketVisible(view, t) {
\t\t\treturn "", fmt.Errorf("forbidden")
\t\t}
\t\treturn fmt.Sprintf("پیش‌نویس پاسخ برای تیکت %s", aiStr(t, "code")), nil
\tcase "org.chart":
\t\tif len(aiArgStr(args, "query")) > 200 {
\t\t\treturn "", fmt.Errorf("bad query")
\t\t}
\t\treturn "", nil""",
)

# ================= Go: exec ticket.create (topic + routing) =================
rep(GO,
    """\t\tid := aiNewID("T-AI-")
\t\tt := map[string]any{
\t\t\t"id": id, "code": s.aiNextTicketCode(), "title": title,
\t\t\t"desc": aiArgStr(args, "desc"), "type": "incident",
\t\t\t"categoryId": catID, "priority": prio, "status": "new",
\t\t\t"requesterId": "", "assetRef": nil, "accessKey": "", "serverId": "",
\t\t\t"assigneeId": "", "createdAt": aiNowISO(), "updatedAt": aiNowISO(),
\t\t\t"firstResponseAt": "", "resolvedAt": "", "closedAt": "", "solution": "",
\t\t\t"slaFirstDue": "", "slaResolveDue": "", "slaPausedMs": float64(0),
\t\t\t"pendingSince": "", "kbIds": []any{}, "messages": []any{}, "history": []any{},
\t\t\t"followUpOf": "",
\t\t}
\t\taiHist(t, "هوش مصنوعی", "تیکت با دستیار فرمان ثبت شد")
\t\tif err := s.aiApplyRecord(view, "tickets", id, t); err != nil {
\t\t\treturn nil, err
\t\t}
\t\treturn map[string]any{"ticketId": id, "code": t["code"], "title": title}, nil""",
    """\t\ttopicID := aiArgStr(args, "topicId")
\t\tif topicID != "" {
\t\t\tif catID == "" {
\t\t\t\treturn nil, fmt.Errorf("bad topicId")
\t\t\t}
\t\t\tif _, ok := s.aiTopicName(catID, topicID); !ok {
\t\t\t\treturn nil, fmt.Errorf("bad topicId")
\t\t\t}
\t\t}
\t\tid := aiNewID("T-AI-")
\t\tt := map[string]any{
\t\t\t"id": id, "code": s.aiNextTicketCode(), "title": title,
\t\t\t"desc": aiArgStr(args, "desc"), "type": "incident",
\t\t\t"categoryId": catID, "topicId": topicID, "priority": prio, "status": "new",
\t\t\t"requesterId": "", "assetRef": nil, "accessKey": "", "serverId": "",
\t\t\t"assigneeId": "", "createdAt": aiNowISO(), "updatedAt": aiNowISO(),
\t\t\t"firstResponseAt": "", "resolvedAt": "", "closedAt": "", "solution": "",
\t\t\t"slaFirstDue": "", "slaResolveDue": "", "slaPausedMs": float64(0),
\t\t\t"pendingSince": "", "kbIds": []any{}, "messages": []any{}, "history": []any{},
\t\t\t"followUpOf": "", "routingLog": []any{},
\t\t}
\t\taiHist(t, "هوش مصنوعی", "تیکت با دستیار فرمان ثبت شد")
\t\t// v2.33-AI: مسیریابی سمت سرور (موضوع → قانون → گروه چرخشی → صف سرپرست).
\t\t// Server-side routing (topic -> rule -> coverage pool -> supervisor queue).
\t\trouteHow, routeWhat := "", ""
\t\tif aid, how, what := s.routeTicketGo(t, true); aid != "" {
\t\t\tt["assigneeId"] = aid
\t\t\trouteHow, routeWhat = how, what
\t\t\tt["routingLog"] = []any{map[string]any{"at": aiNowISO(), "by": "ai", "reason": how + " — " + what, "assigneeId": aid}}
\t\t} else {
\t\t\trouteHow, routeWhat = how, what
\t\t}
\t\tif err := s.aiApplyRecord(view, "tickets", id, t); err != nil {
\t\t\treturn nil, err
\t\t}
\t\treturn map[string]any{"ticketId": id, "code": t["code"], "title": title, "assigneeId": aiStr(t, "assigneeId"), "routeReason": routeHow, "routeSubject": routeWhat}, nil""",
)

# ================= Go: exec read tools =================
rep(GO,
    """\tcase "org.chart":
\t\treturn s.aiOrgChart(aiArgStr(args, "query")), nil""",
    """\tcase "ticket.routing_preview":
\t\tcatID := aiArgStr(args, "categoryId")
\t\ttopicID := aiArgStr(args, "topicId")
\t\tif catID != "" {
\t\t\tnames := s.aiCategoryNames()
\t\t\tif _, ok := names[catID]; !ok {
\t\t\t\tfor id, nm := range names {
\t\t\t\t\tif nm == catID {
\t\t\t\t\t\tcatID = id
\t\t\t\t\t\tbreak
\t\t\t\t\t}
\t\t\t\t}
\t\t\t}
\t\t\tif _, ok := names[catID]; !ok {
\t\t\t\treturn nil, fmt.Errorf("bad categoryId")
\t\t\t}
\t\t}
\t\tif topicID != "" {
\t\t\tif _, ok := s.aiTopicName(catID, topicID); !ok {
\t\t\t\treturn nil, fmt.Errorf("bad topicId")
\t\t\t}
\t\t}
\t\tt := map[string]any{"categoryId": catID, "topicId": topicID, "requesterId": aiArgStr(args, "requesterId")}
\t\taid, how, what := s.routeTicketGo(t, false)
\t\taname := ""
\t\tif aid != "" {
\t\t\t_, aname, _ = s.aiResolveAssignee(aid)
\t\t}
\t\treturn map[string]any{"assigneeId": aid, "assigneeName": aname, "reason": how, "subject": what}, nil
\tcase "ticket.draft_reply":
\t\tt := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
\t\tif t == nil {
\t\t\treturn nil, fmt.Errorf("ticket not found")
\t\t}
\t\tif !s.aiTicketVisible(view, t) {
\t\t\treturn nil, fmt.Errorf("forbidden")
\t\t}
\t\ttone := aiArgStr(args, "tone")
\t\tcode := aiStr(t, "code")
\t\ttitle := aiStr(t, "title")
\t\tstatus := aiStatusFA[aiStr(t, "status")]
\t\tif status == "" {
\t\t\tstatus = aiStr(t, "status")
\t\t}
\t\tvar draft string
\t\tswitch tone {
\t\tcase "short", "کوتاه":
\t\t\tdraft = "تیکت " + code + " («" + title + "») در وضعیت «" + status + "» است؛ به‌زودی بررسی و نتیجه اعلام می‌شود."
\t\tcase "friendly", "دوستانه":
\t\t\tdraft = "سلام و وقت بخیر،\\nتیکت شما با کد " + code + " («" + title + "») هم‌اکنون در وضعیت «" + status + "» است. همکاران ما در حال بررسی آن هستند و به‌محض آماده‌شدن نتیجه، شما را مطلع می‌کنیم.\\nبا سپاس"
\t\tdefault:
\t\t\tdraft = "با سلام و احترام،\\nپیرو تیکت ثبت‌شده با کد " + code + " با موضوع «" + title + "»، به استحضار می‌رسد تیکت در وضعیت «" + status + "» قرار دارد و پس از بررسی، نتیجه از همین مسیر اعلام خواهد شد.\\nبا تشکر"
\t\t}
\t\treturn map[string]any{"draft": draft, "ticketCode": code, "ticketId": aiStr(t, "id")}, nil
\tcase "org.chart":
\t\treturn s.aiOrgChart(aiArgStr(args, "query")), nil""",
)

# ================= Go: triage topic suggestion =================
rep(GO,
    """\ttriageUnit := s.aiTriageUnit(aiStr(t, "requesterId"))
\ttriageUnits := s.aiOrgUnitsLocked()
\ttriageAssets := len(s.state.Deliveries) + len(s.state.NetEquip)
\ts.mu.RUnlock()""",
    """\ttriageUnit := s.aiTriageUnit(aiStr(t, "requesterId"))
\ttriageUnits := s.aiOrgUnitsLocked()
\ttriageAssets := len(s.state.Deliveries) + len(s.state.NetEquip)
\ttriageTopics := s.aiTopicListLocked()
\ts.mu.RUnlock()""",
)
rep(GO,
    """\tuser := "عنوان: " + aiSanitizeText(title) + "\\nشرح: " + aiSanitizeText(desc) +
\t\t"\\nدسته‌های موجود: " + strings.Join(names, "، ") +""",
    """\tuser := "عنوان: " + aiSanitizeText(title) + "\\nشرح: " + aiSanitizeText(desc) +
\t\t"\\nدسته‌های موجود: " + strings.Join(names, "، ") +
\t\t"\\nموضوع‌های هر دسته: " + firstNonEmpty(triageTopics, "—") +""",
)
rep(GO,
    "\t\t\"\\nخروجی JSON: {\\\"category\\\": \\\"نام دسته\\\", ",
    "\t\t\"\\nخروجی JSON: {\\\"category\\\": \\\"نام دسته\\\", \\\"topic\\\": \\\"نام موضوع (از فهرست بالا؛ اگر هیچ‌کدام نمی‌خورد خالی)\\\", ",
)
rep(GO,
    """\tvar sug struct {
\t\tCategory     string  `json:"category"`
\t\tPriority     string  `json:"priority"`
\t\tAssigneeHint string  `json:"assigneeHint"`
\t\tSummary      string  `json:"summary"`
\t\tConfidence   float64 `json:"confidence"`
\t}""",
    """\tvar sug struct {
\t\tCategory     string  `json:"category"`
\t\tTopic        string  `json:"topic"`
\t\tPriority     string  `json:"priority"`
\t\tAssigneeHint string  `json:"assigneeHint"`
\t\tSummary      string  `json:"summary"`
\t\tConfidence   float64 `json:"confidence"`
\t}""",
)
rep(GO,
    """\tcatID := ""
\tfor id, n := range catNames {
\t\tif n == sug.Category {
\t\t\tcatID = id
\t\t\tbreak
\t\t}
\t}
\ts.audit(actor, "ai.triage", fmt.Sprintf("ticket %s -> %s/%s conf %.2f", code, sug.Category, sug.Priority, sug.Confidence))
\twriteJSON(w, http.StatusOK, map[string]any{
\t\t"ticketId": req.TicketID, "category": sug.Category, "categoryId": catID,
\t\t"priority": sug.Priority, "assigneeHint": sug.AssigneeHint, "assigneeId": assigneeID,
\t\t"summary": sug.Summary, "confidence": sug.Confidence,
\t})""",
    """\tcatID := ""
\tfor id, n := range catNames {
\t\tif n == sug.Category {
\t\t\tcatID = id
\t\t\tbreak
\t\t}
\t}
\t// v2.33-AI: موضوع پیشنهادی — فقط اگر در همان دسته باشد (نام یا شناسه).
\t// Suggested topic — only if it belongs to the chosen category.
\ttopicID, topicName := "", ""
\tif catID != "" && strings.TrimSpace(sug.Topic) != "" {
\t\ts.mu.RLock()
\t\ttopicID, topicName = s.aiResolveTopic(catID, strings.TrimSpace(sug.Topic))
\t\ts.mu.RUnlock()
\t}
\ts.audit(actor, "ai.triage", fmt.Sprintf("ticket %s -> %s/%s/%s conf %.2f", code, sug.Category, topicName, sug.Priority, sug.Confidence))
\twriteJSON(w, http.StatusOK, map[string]any{
\t\t"ticketId": req.TicketID, "category": sug.Category, "categoryId": catID,
\t\t"topic": topicName, "topicId": topicID,
\t\t"priority": sug.Priority, "assigneeHint": sug.AssigneeHint, "assigneeId": assigneeID,
\t\t"summary": sug.Summary, "confidence": sug.Confidence,
\t})""",
)

# ================= Go: agent mode loop in aiCommandExecute =================
# Line surgery: replace the whole aiCommandExecute function body.
lines = open(GO, encoding='utf-8').read().split('\n')
start = next(i for i, l in enumerate(lines) if l.startswith('func (s *server) aiCommandExecute('))
end = next(i for i, l in enumerate(lines) if i > start and l.startswith('// هندلر تأیید فرمان'))
new_fn = '''func (s *server) aiCommandExecute(ctx context.Context, cfg aiSettings, view roleView, actor, token, text string) (map[string]any, int) {
\tragCtx, sources := s.ragContext(ctx, cfg, view, text)
\tsys := "تو دستیار فرمان فارسی سامانه پشتیبانی شهرداری اراک هستی. کاربر یک جمله فارسی می‌گوید؛ اگر یک اقدام مشخص است، دقیقاً یک ابزار را صدا بزن. اگر جمله مبهم است، ابزار صدا نزن و یک سؤال کوتاه بپرس. شناسه یا کد تیکت را حدس نزن؛ اگر کد را نمی‌دانی، بپرس. فقط ابزارهای داده‌شده مجازند." + s.aiCommandLiveHints() + ragCtx
\tif cfg.AgentMode {
\t\tsys += " حالت ایجنت روشن است: می‌توانی چند ابزار خواندنی را پشت سر هم صدا بزنی تا جواب کامل شود؛ ابزار نوشتنی فقط در پایان و با تأیید کاربر اجرا می‌شود."
\t}
\tcctx, cancel := context.WithTimeout(ctx, time.Duration(cfg.TimeoutSec)*time.Second)
\tdefer cancel()
\twithSources := func(out map[string]any) map[string]any {
\t\tif len(sources) > 0 {
\t\t\tout["sources"] = sources
\t\t}
\t\treturn out
\t}
\tmsgs := []ollamaMsg{{Role: "system", Content: sys}, {Role: "user", Content: aiSanitizeText(text)}}
\tmaxSteps := 1
\tif cfg.AgentMode {
\t\tmaxSteps = 5
\t}
\tfor step := 0; step < maxSteps; step++ {
\t\tresp, err := aiOllamaChat(cctx, cfg, msgs, s.aiCommandTools(), false)
\t\tif err != nil {
\t\t\treturn map[string]any{"error": "ollama unreachable"}, http.StatusServiceUnavailable
\t\t}
\t\tif len(resp.Message.ToolCalls) > 0 {
\t\t\tcall := resp.Message.ToolCalls[0]
\t\t\tname := call.Function.Name
\t\t\targs, err := aiToolArgs(call.Function.Arguments)
\t\t\tif err != nil || (!aiReadTools[name] && !aiWriteTools[name]) {
\t\t\t\treturn map[string]any{"error": "bad tool call"}, http.StatusBadGateway
\t\t\t}
\t\t\ts.mu.RLock()
\t\t\tpreview, verr := s.aiValidateToolCall(view, name, args)
\t\t\tstoreArgs := args
\t\t\tif verr == nil && name == "ablagh.create" {
\t\t\t\tif ra, _, rerr := s.aiResolveAblaghArgs(view, args); rerr == nil {
\t\t\t\t\tstoreArgs = ra
\t\t\t\t} else {
\t\t\t\t\tverr = rerr
\t\t\t\t}
\t\t\t}
\t\t\ts.mu.RUnlock()
\t\t\tif verr != nil {
\t\t\t\treturn map[string]any{"error": verr.Error()}, http.StatusBadRequest
\t\t\t}
\t\t\tsanitizedQ := aiSanitizeText(text)
\t\t\tif len(sanitizedQ) > 120 {
\t\t\t\tsanitizedQ = sanitizedQ[:120]
\t\t\t}
\t\t\ts.audit(actor, "ai.command", fmt.Sprintf("q: %s -> tool %s", sanitizedQ, name))
\t\t\tif aiReadTools[name] {
\t\t\t\ts.mu.RLock()
\t\t\t\tresult, rerr := s.aiExecRead(view, name, args)
\t\t\t\ts.mu.RUnlock()
\t\t\t\tif rerr != nil {
\t\t\t\t\treturn map[string]any{"error": rerr.Error()}, http.StatusBadRequest
\t\t\t\t}
\t\t\t\tif !cfg.AgentMode {
\t\t\t\t\treturn withSources(map[string]any{"kind": "result", "tool": name, "result": result}), http.StatusOK
\t\t\t\t}
\t\t\t\t// حالت ایجنت: نتیجه ابزار خواندنی را به مدل برگردان و ادامه بده.
\t\t\t\t// Agent mode: feed the read-tool result back and continue.
\t\t\t\trb, _ := json.Marshal(result)
\t\t\t\tmsgs = append(msgs, resp.Message, ollamaMsg{Role: "tool", Content: string(rb)})
\t\t\t\tcontinue
\t\t\t}
\t\t\tid := aiPendingStore(aiPendingCmd{Tool: name, Args: storeArgs, Token: token, Actor: actor, Preview: preview})
\t\t\treturn withSources(map[string]any{"kind": "confirm", "tool": name, "preview": preview, "confirmId": id}), http.StatusOK
\t\t}
\t\tcontent := strings.TrimSpace(resp.Message.Content)
\t\tsanitizedQ := aiSanitizeText(text)
\t\tif len(sanitizedQ) > 120 {
\t\t\tsanitizedQ = sanitizedQ[:120]
\t\t}
\t\ts.audit(actor, "ai.command", fmt.Sprintf("q: %s -> text reply", sanitizedQ))
\t\tif content == "" {
\t\t\treturn map[string]any{"error": "bad model reply"}, http.StatusBadGateway
\t\t}
\t\tif strings.HasSuffix(content, "؟") || strings.HasSuffix(content, "?") || strings.Contains(content, "کدام") {
\t\t\treturn withSources(map[string]any{"kind": "question", "question": aiSanitizeText(content)}), http.StatusOK
\t\t}
\t\treturn withSources(map[string]any{"kind": "answer", "answer": aiSanitizeText(content)}), http.StatusOK
\t}
\treturn map[string]any{"error": "agent steps exceeded"}, http.StatusBadGateway
}
'''
lines[start:end] = new_fn.split('\n')
open(GO, 'w', encoding='utf-8').write('\n'.join(lines))
print('OK: aiCommandExecute rewritten with agent-mode loop')

# ================= Template: agent-mode switch =================
rep(TPL,
    " + (d.enabled ? ' checked' : '') + dis + '> هوش مصنوعی فعال باشد</label>'\n",
    " + (d.enabled ? ' checked' : '') + dis + '> هوش مصنوعی فعال باشد</label>'\n"
    "    + '<label><input type=\"checkbox\" id=\"aiAgentMode\"' + (d.agentMode ? ' checked' : '') + dis + '> حالت ایجنت (چند مرحله‌ای)</label>'\n"
    "    + '<p class=\"hint\">در حالت ایجنت، دستیار فرمان می‌تواند چند ابزار خواندنی را پشت سر هم صدا بزند تا جواب کامل شود؛ ابزار نوشتنی همچنان فقط با تأیید شما اجرا می‌شود. پیش‌فرض خاموش است.</p>'\n",
)
rep(TPL,
    "      enabled: document.getElementById('aiEnabled').checked,\n",
    "      enabled: document.getElementById('aiEnabled').checked,\n"
    "      agentMode: document.getElementById('aiAgentMode').checked,\n",
)

if FAILED:
    print('FAILED:')
    for f in FAILED:
        print(' - ' + f)
    sys.exit(1)
print('patch_v233_ai OK (marker v2.33-AI)')
