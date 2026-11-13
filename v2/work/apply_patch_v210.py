#!/usr/bin/env python3
"""Apply v2.10 patches (item 4 automation: phase 2 voice + phase 3 RAG).

Anchor-based, idempotent, fail-loud: every replacement asserts exactly one
occurrence; run twice and the second run fails on the already-patched
anchors (never silently double-applies). New files (rag.go, voice.go,
whisper_transcribe.py, mock_whisper.py, ai_v210_test.go, check-v210.js,
package_v210.py) are written separately, not here.
Usage: python3 apply_patch_v210.py  (from work/)
"""
import pathlib
import sys

WORK = pathlib.Path(__file__).resolve().parent
U = WORK.parent
TPL = WORK / 'template-v2.html'


def rep(path, old, new, label):
    t = pathlib.Path(path).read_text(encoding='utf-8')
    n = t.count(old)
    assert n == 1, '%s: anchor count %d (want 1): %r' % (label, n, old[:90])
    pathlib.Path(path).write_text(t.replace(old, new), encoding='utf-8')
    print('  ok: %s' % label)


def span_replace(path, start_marker, end_marker, new_text, label):
    t = pathlib.Path(path).read_text(encoding='utf-8')
    si = t.find(start_marker)
    assert si >= 0, '%s: start marker missing' % label
    ei = t.find(end_marker, si)
    assert ei > si, '%s: end marker missing' % label
    assert t.count(start_marker) == 1, '%s: start marker not unique' % label
    pathlib.Path(path).write_text(t[:si] + new_text + t[ei:], encoding='utf-8')
    print('  ok: %s' % label)


def insert_after(path, marker, new_text, label):
    """Insert new_text lines after the single line containing marker."""
    lines = pathlib.Path(path).read_text(encoding='utf-8').split('\n')
    hits = [i for i, ln in enumerate(lines) if marker in ln]
    assert len(hits) == 1, '%s: marker lines %d (want 1)' % (label, len(hits))
    add = new_text.rstrip('\n').split('\n')
    lines[hits[0] + 1:hits[0] + 1] = add
    pathlib.Path(path).write_text('\n'.join(lines), encoding='utf-8')
    print('  ok: %s' % label)


# ================= template: version bump =================
print('== template version ==')
rep(TPL, '<div class="side-ver">v2.9 • شبکه‌ای</div>',
    '<div class="side-ver">v2.10 • شبکه‌ای</div>', 'sidebar v2.10')
rep(TPL, '— v2.9 • <span id="footStats">',
    '— v2.10 • <span id="footStats">', 'footer v2.10')

# ================= template: voice button + hint =================
print('== template voice button ==')
rep(TPL, '''          <input type="search" id="aiCmdInput" placeholder="مثلاً: ثبت تیکت: پرینتر طبقه دوم چاپ نمی‌کند">
          <button class="btn accent" id="aiCmdSendBtn" type="button">ارسال</button>''',
    '''          <input type="search" id="aiCmdInput" placeholder="مثلاً: ثبت تیکت: پرینتر طبقه دوم چاپ نمی‌کند">
          <button class="btn accent" id="aiCmdSendBtn" type="button">ارسال</button>
          <button class="btn ghost" id="aiVoiceBtn" type="button">ضبط صدا</button>''',
    'voice button')
rep(TPL, '<p class="meta">یک جمله بگو؛ دستیار یک اقدام مشخص را پیشنهاد می‌دهد و هیچ تغییری بدون تأیید تو اجرا نمی‌شود.</p>',
    '<p class="meta">یک جمله بگو؛ دستیار یک اقدام مشخص را پیشنهاد می‌دهد و هیچ تغییری بدون تأیید تو اجرا نمی‌شود. با دکمه «ضبط صدا» هم می‌توانی جمله را بگویی؛ رونویسی می‌شود و همان پیش‌نمایش را می‌بینی.</p>',
    'voice hint')

# ================= template: command JS (renderer + voice) =================
print('== template command JS ==')
NEW_CMD_JS = r'''function aiRenderSources(d) {
  const src = (d && d.sources) || [];
  if (!src.length) return '';
  return '<div class="ai-sources" style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px"><p class="meta" style="margin:0 0 4px">منابع:</p>'
    + src.map(s => '<p class="meta" style="margin:2px 0">• ' + esc((s.kind === 'ticket' ? 'تیکت ' : 'کتاب — ') + (s.ref || '')) + (s.title && s.title !== s.ref ? ' — ' + esc(s.title) : '') + '</p>').join('')
    + '</div>';
}

function aiRenderCommandResult(d, prefix) {
  const box = document.getElementById('aiCmdResult');
  if (!box) return;
  const pre = prefix || '';
  if (d.kind === 'question') {
    box.innerHTML = pre + '<p><b>سؤال:</b> ' + esc(d.question || '') + '</p>' + aiRenderSources(d);
  } else if (d.kind === 'answer') {
    box.innerHTML = pre + '<p style="white-space:pre-wrap">' + esc(d.answer || '') + '</p>' + aiRenderSources(d);
  } else if (d.kind === 'result') {
    box.innerHTML = pre + '<p><b>نتیجه:</b></p><pre dir="ltr" style="text-align:left;white-space:pre-wrap">' + esc(JSON.stringify(d.result, null, 2)) + '</pre>' + aiRenderSources(d);
  } else if (d.kind === 'confirm') {
    box.innerHTML = pre + '<p><b>پیش‌نمایش اقدام:</b></p><p>' + esc(d.preview || '') + '</p>'
      + '<p class="meta">هیچ تغییری هنوز اجرا نشده است.</p>'
      + '<div class="row"><button class="btn accent btn-sm" id="aiConfirmBtn" type="button">تأیید و اجرا</button> <button class="btn ghost btn-sm" id="aiCancelBtn" type="button">لغو</button></div>'
      + aiRenderSources(d);
    document.getElementById('aiConfirmBtn').onclick = () => aiConfirmCommand(d.confirmId);
    document.getElementById('aiCancelBtn').onclick = () => { box.innerHTML = '<p class="meta">لغو شد؛ هیچ تغییری اجرا نشد.</p>'; };
  }
}

async function aiSendCommand() {
  const inp = document.getElementById('aiCmdInput');
  const q = (inp.value || '').trim();
  if (!q) { toast('جمله را بنویس.'); return; }
  const box = document.getElementById('aiCmdResult');
  box.dataset.touched = '1';
  box.innerHTML = '<p class="meta">در حال بررسی…</p>';
  const r = await aiFetchJSON('/api/ai/command', { method: 'POST', body: JSON.stringify({ token: admin.token, text: q }) }, 120000);
  if (!r.ok) { box.innerHTML = '<p class="meta">خطا: ' + esc(aiErrText(r)) + '</p>'; return; }
  aiRenderCommandResult(r.data);
}

/* ---- voice input (v2.10, phase 2): MediaRecorder -> /api/ai/voice-intake
   -> transcript -> same command preview + confirm. Nothing runs without
   the user's explicit confirm, like typed commands. ---- */
let aiVoiceRec = null;
let aiVoiceChunks = [];
async function aiVoiceToggle() {
  const btn = document.getElementById('aiVoiceBtn');
  if (aiVoiceRec) { try { aiVoiceRec.stop(); } catch (e) {} return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('مرورگر این دستگاه ضبط صدا را پشتیبانی نمی‌کند.'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { toast('دسترسی به میکروفون داده نشد.'); return; }
  aiVoiceChunks = [];
  const rec = new MediaRecorder(stream);
  aiVoiceRec = rec;
  rec.ondataavailable = e => { if (e.data && e.data.size) aiVoiceChunks.push(e.data); };
  rec.onstop = () => {
    stream.getTracks().forEach(t => t.stop());
    aiVoiceRec = null;
    if (btn) btn.textContent = 'ضبط صدا';
    aiSendVoice(new Blob(aiVoiceChunks, { type: rec.mimeType || 'audio/webm' }));
  };
  rec.start();
  if (btn) btn.textContent = 'توقف ضبط';
  toast('در حال ضبط… برای پایان، «توقف ضبط» را بزن.');
}
async function aiSendVoice(blob) {
  const box = document.getElementById('aiCmdResult');
  if (!box) return;
  box.dataset.touched = '1';
  box.innerHTML = '<p class="meta">در حال رونویسی صدا…</p>';
  const fd = new FormData();
  fd.append('audio', blob, 'voice.webm');
  fd.append('token', admin.token);
  let r;
  try {
    const resp = await store._fetch('/api/ai/voice-intake', { method: 'POST', body: fd }, 120000);
    let d = {};
    try { d = await resp.json(); } catch (e) {}
    r = { ok: resp.ok, status: resp.status, data: d };
  } catch (e) { r = { ok: false, status: 0, data: { error: 'network' } }; }
  if (!r.ok) { box.innerHTML = '<p class="meta">خطا: ' + esc(aiErrText(r)) + '</p>'; return; }
  const inp = document.getElementById('aiCmdInput');
  if (inp && r.data.transcript) inp.value = r.data.transcript;
  const pre = r.data.transcript ? '<p class="meta">رونویسی: «' + esc(r.data.transcript) + '»</p>' : '';
  aiRenderCommandResult(r.data, pre);
}

'''
span_replace(TPL, 'async function aiSendCommand() {',
             '\nasync function aiConfirmCommand(', NEW_CMD_JS, 'command JS + voice')

# ================= template: settings card fields =================
print('== template settings card ==')
insert_after(TPL, 'id="aiModel"', '''    + '<label>مدل embedding (برای RAG)</label><input id="aiEmbedModel" dir="ltr" style="text-align:left" value="' + esc(d.embedModel || 'bge-m3') + '"' + dis + '>'
    + '<label>دستور رونویسی صوت (faster-whisper)</label><input id="aiWhisperCmd" dir="ltr" style="text-align:left" value="' + esc(d.whisperCmd || '') + '"' + dis + '>'
    + '<p class="hint">دستور رونویسی مثل: python3 work/whisper_transcribe.py {file} — خالی یعنی ورودی صوتی پیکربندی نشده است.</p>'
''', 'settings fields')
rep(TPL, '''      timeoutSec: parseInt(document.getElementById('aiTimeout').value, 10) || 120''',
    '''      timeoutSec: parseInt(document.getElementById('aiTimeout').value, 10) || 120,
      embedModel: document.getElementById('aiEmbedModel').value.trim(),
      whisperCmd: document.getElementById('aiWhisperCmd').value.trim()''',
    'settings save body')
rep(TPL, '''  const send = document.getElementById('aiCmdSendBtn');
  if (send) send.onclick = aiSendCommand;''',
    '''  const send = document.getElementById('aiCmdSendBtn');
  if (send) send.onclick = aiSendCommand;
  const vb = document.getElementById('aiVoiceBtn');
  if (vb) vb.onclick = aiVoiceToggle;''',
    'voice button binding')

# ================= main.go: rag field + routes =================
print('== main.go ==')
rep(WORK / 'main.go', '\ttlsEnabled      bool              /*v2: served over TLS */',
    '\ttlsEnabled      bool              /*v2: served over TLS */\n\tragIdx           *ragIndex          /*v2.10: RAG index (book + tickets), lazy */',
    'server rag field')
rep(WORK / 'main.go',
    '\tmux.HandleFunc("/api/ai/alerts/dismiss", s.withCORS(s.handleAIAlertsDismiss))',
    '\tmux.HandleFunc("/api/ai/alerts/dismiss", s.withCORS(s.handleAIAlertsDismiss))\n\tmux.HandleFunc("/api/ai/voice-intake", s.withCORS(s.handleAIVoiceIntake))\n\tmux.HandleFunc("/api/ai/index", s.withCORS(s.handleAIRagIndex))',
    'ai routes')

# ================= build_v2.py: version + book chunks =================
print('== build_v2.py ==')
B2 = U / 'build_v2.py'
# NOTE: run 1 already applied the four build_v2.py reps (html import,
# v2.10 assert, chunk fns, chunk call) — verify only, do not re-apply
# (re-applying 'import hashlib' would duplicate the htmlmod import).
_b2 = B2.read_text(encoding='utf-8')
for _m in ('import html as htmlmod', "assert 'v2.10 • شبکه‌ای' in tpl",
           'def gen_book_chunks()', '    gen_book_chunks()'):
    assert _m in _b2, 'build_v2.py missing (run 1): %s' % _m
assert _b2.count('import html as htmlmod') == 1, 'build_v2.py: duplicate htmlmod import'
print('  ok: build_v2.py already patched in run 1 (verified)')
CHUNK_FN = r'''

def _book_text(html_text):
    """متن ساده از HTML کتاب. / Plain text from book HTML."""
    t = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', html_text, flags=re.S | re.I)
    t = re.sub(r'<[^>]+>', '\n', t)
    t = htmlmod.unescape(t)
    t = re.sub(r'[ \t\u00a0]+', ' ', t)
    t = re.sub(r'\n\s*\n+', '\n', t)
    return t.strip()


def _split_chunks(text, limit=700):
    """تقسیم متن به تکه‌های حداکثر limit نویسه‌ای روی مرز جمله/پاراگراف. / Split text into <=limit-char chunks on sentence/paragraph boundaries."""
    paras = [p.strip() for p in text.split('\n') if p.strip()]
    out = []
    for p in paras:
        while len(p) > limit:
            cut = -1
            for m in re.finditer(r'[.؟!؛]\s', p[:limit]):
                cut = m.end()
            if cut <= 0:
                cut = limit
            out.append(p[:cut].strip())
            p = p[cut:].strip()
        if p:
            out.append(p)
    merged = []
    for c in out:
        if merged and len(merged[-1]) + len(c) + 1 <= limit and len(c) < 120:
            merged[-1] = merged[-1] + ' ' + c
        else:
            merged.append(c)
    return [c for c in merged if c]


def gen_book_chunks():
    """ساخت work/book-chunks.json از book-data.json (تکه‌های RAG کتاب). / Builds work/book-chunks.json (RAG book chunks) from book-data.json."""
    book = json.loads(read_text(SRC_DIR / 'book-data.json'))
    chunks = []
    for ch in book.get('full', []):
        title = ch.get('title', '')
        for i, c in enumerate(_split_chunks(_book_text(ch.get('html', '')))):
            chunks.append({'id': 'book-full-%s-%d' % (ch.get('id', '?'), i), 'kind': 'book', 'ref': title, 'title': title, 'text': c})
    for cl in book.get('checklists', []):
        title = 'چک‌لیست %s — %s (فصل %s)' % (cl.get('num', '?'), cl.get('title', ''), cl.get('chapter', '؟'))
        for si, sec in enumerate(cl.get('sections', [])):
            items = '؛ '.join('%s%s' % (it.get('t', ''), (' — ' + it['d']) if it.get('d') else '') for it in sec.get('items', []))
            text = '%s: %s' % (sec.get('title', ''), items)
            for i, c in enumerate(_split_chunks(text)):
                chunks.append({'id': 'book-cl%s-%d-%d' % (cl.get('num', '?'), si, i), 'kind': 'book', 'ref': title, 'title': title, 'text': c})
    for gi, g in enumerate(book.get('glossary', [])):
        terms = '؛ '.join('%s: %s' % (t.get('t', ''), t.get('d', '')) for t in g.get('terms', []))
        text = 'واژه‌نامه — %s: %s' % (g.get('cat', ''), terms)
        for i, c in enumerate(_split_chunks(text)):
            chunks.append({'id': 'book-gl%d-%d' % (gi, i), 'kind': 'book', 'ref': 'واژه‌نامه — %s' % g.get('cat', ''), 'title': 'واژه‌نامه — %s' % g.get('cat', ''), 'text': c})
    for fl in book.get('flows', []):
        for i, c in enumerate(_split_chunks(fl.get('text', ''))):
            chunks.append({'id': 'book-flow%s-%d' % (fl.get('n', '?'), i), 'kind': 'book', 'ref': 'فرآیند %s — %s' % (fl.get('n', '?'), fl.get('title', '')), 'title': 'فرآیند %s — %s' % (fl.get('n', '?'), fl.get('title', '')), 'text': c})
    for dg in book.get('dutyGroups', []):
        text = '%s: %s' % (dg.get('title', ''), dg.get('intro', ''))
        for i, c in enumerate(_split_chunks(text)):
            chunks.append({'id': 'book-dg%s-%d' % (dg.get('n', '?'), i), 'kind': 'book', 'ref': 'گروه وظایف %s — %s' % (dg.get('n', '?'), dg.get('title', '')), 'title': 'گروه وظایف %s — %s' % (dg.get('n', '?'), dg.get('title', '')), 'text': c})
    out = WORK / 'book-chunks.json'
    out.write_text(json.dumps(chunks, ensure_ascii=False, sort_keys=True, separators=(',', ':')), encoding='utf-8')
    print('book chunks: %d -> %s' % (len(chunks), out))

'''
# (chunk fns + chunk call already applied in run 1 — verified above.)
# rep(B2, 'def main():', CHUNK_FN + 'def main():', 'chunk fns')
# rep(B2, <placeholder assert>, <+ gen_book_chunks()>, 'chunk call')

# ================= run-v2.sh: v210 driver =================
print('== run-v2.sh ==')
rep(U / 'run-v2.sh',
    '''  TIMEOUT=1500 run_driver v29 check-v29.js "$DRIVER/profile-v29" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
  rm -f "$MOCK_PID"
fi''',
    '''  TIMEOUT=1500 run_driver v29 check-v29.js "$DRIVER/profile-v29" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.10: ورودی صوتی + RAG کتاب و تیکت‌ها. Fresh server: the v29 driver
  # leaves ablagh tickets behind; mock Ollama stays up (killed after v210).
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v210 check-v210.js "$DRIVER/profile-v210" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
  rm -f "$MOCK_PID"
fi''',
    'v210 driver wiring')

print('part 1 done')

# ================= ai.go: header comment =================
print('== ai.go header ==')
AI = WORK / 'ai.go'
rep(AI, '// اصول ثابت (نقض‌ناپذیر):', r'''// v2.10 — فاز ۲ ورودی صوتی + فاز ۳ RAG (مورد ۴ هوشمندسازی، §۲۷):
//   - ورودی صوتی: POST /api/ai/voice-intake (multipart audio) -> رونویسی
//     با faster-whisper از راه دستور قابل‌تنظیم (ai_settings.whisperCmd،
//     پیش‌فرض خالی = پیکربندی‌نشده) -> همان مسیر دستیار فرمان با
//     پیش‌نمایش و تأیید؛ هیچ اجرای خودکار بدون تأیید. اسکریپت واقعی
//     work/whisper_transcribe.py و موک قطعی work/mock_whisper.py.
//   - RAG: تکه‌های کتاب (work/book-chunks.json — ساخته build_v2.py از
//     book-data.json، embed در باینری) + تیکت‌های زنده؛ embedding با
//     مدل bge-m3 از راه /api/embeddings؛ اگر Ollama در دسترس نباشد،
//     بازیابی قطعی کلیدواژه‌ای جایگزین می‌شود (بدون خطا). دستیار
//     فرمان پیش از هر فراخوانی چت، top-k را به پرامپت اضافه می‌کند و
//     منابع (فصل/چک‌لیست/شماره تیکت) را در جواب برمی‌گرداند؛ ابزارها
//     بدون تغییر می‌مانند. اندپوینت POST /api/ai/index ایندکس را
//     از نو می‌سازد (فقط سرپرست).
//   - پذیرش با مدل واقعی (تریاژ ≥۸۰٪ روی ۲۰ تیکت قدیمی، پیش‌نویس
//     ≥۸۰٪) به بعد از رسیدن لپ‌تاپ (اولاما + مدل واقعی) موکول شد؛
//     ساخت و تست این نسخه فقط با موک انجام شده است.
//
// اصول ثابت (نقض‌ناپذیر):''', 'header v2.10')

# ================= ai.go: settings fields =================
print('== ai.go settings ==')
rep(AI, '\tTimeoutSec int    `json:"timeoutSec"`\n}',
    '\tTimeoutSec int    `json:"timeoutSec"`\n\tEmbedModel string `json:"embedModel"`\n\tWhisperCmd string `json:"whisperCmd"`\n}',
    'settings struct')
rep(AI, 'return aiSettings{Enabled: false, OllamaURL: "http://localhost:11434", Model: "qwen3.5:4b", TimeoutSec: 120}',
    'return aiSettings{Enabled: false, OllamaURL: "http://localhost:11434", Model: "qwen3.5:4b", TimeoutSec: 120, EmbedModel: "bge-m3", WhisperCmd: ""}',
    'settings defaults')
rep(AI, '''	if saved.TimeoutSec >= 5 && saved.TimeoutSec <= 300 {
		cfg.TimeoutSec = saved.TimeoutSec
	}''',
    '''	if saved.TimeoutSec >= 5 && saved.TimeoutSec <= 300 {
		cfg.TimeoutSec = saved.TimeoutSec
	}
	if strings.TrimSpace(saved.EmbedModel) != "" {
		cfg.EmbedModel = strings.TrimSpace(saved.EmbedModel)
	}
	if saved.WhisperCmd != "" {
		cfg.WhisperCmd = strings.TrimSpace(saved.WhisperCmd)
	}''',
    'settings load')
rep(AI, 'writeJSON(w, http.StatusOK, map[string]any{"enabled": cfg.Enabled, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec})',
    'writeJSON(w, http.StatusOK, map[string]any{"enabled": cfg.Enabled, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec, "embedModel": cfg.EmbedModel, "whisperCmd": cfg.WhisperCmd})',
    'settings GET')
rep(AI, '''	var req struct {
		Token      string `json:"token"`
		Enabled    bool   `json:"enabled"`
		OllamaURL  string `json:"ollamaUrl"`
		Model      string `json:"model"`
		TimeoutSec int    `json:"timeoutSec"`
	}''',
    '''	var req struct {
		Token      string `json:"token"`
		Enabled    bool   `json:"enabled"`
		OllamaURL  string `json:"ollamaUrl"`
		Model      string `json:"model"`
		TimeoutSec int    `json:"timeoutSec"`
		EmbedModel string `json:"embedModel"`
		WhisperCmd string `json:"whisperCmd"`
	}''',
    'settings POST struct')
rep(AI, '''	timeout := req.TimeoutSec
	if timeout == 0 {
		timeout = 120
	}
	if timeout < 5 || timeout > 300 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad timeoutSec"})
		return
	}''',
    '''	timeout := req.TimeoutSec
	if timeout == 0 {
		timeout = 120
	}
	if timeout < 5 || timeout > 300 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad timeoutSec"})
		return
	}
	embedModel := strings.TrimSpace(req.EmbedModel)
	if embedModel == "" {
		embedModel = "bge-m3"
	}
	if len(embedModel) > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad embedModel"})
		return
	}
	whisperCmd := strings.TrimSpace(req.WhisperCmd)
	if len(whisperCmd) > 500 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad whisperCmd"})
		return
	}''',
    'settings POST validation')
rep(AI, 'cfg := aiSettings{Enabled: req.Enabled, OllamaURL: strings.TrimSpace(req.OllamaURL), Model: model, TimeoutSec: timeout}',
    'cfg := aiSettings{Enabled: req.Enabled, OllamaURL: strings.TrimSpace(req.OllamaURL), Model: model, TimeoutSec: timeout, EmbedModel: embedModel, WhisperCmd: whisperCmd}',
    'settings POST cfg')
rep(AI, 's.audit("sup", "ai.settings", fmt.Sprintf("enabled=%v model=%s url=%s", cfg.Enabled, cfg.Model, cfg.OllamaURL))',
    's.audit("sup", "ai.settings", fmt.Sprintf("enabled=%v model=%s url=%s embed=%s whisper=%v", cfg.Enabled, cfg.Model, cfg.OllamaURL, cfg.EmbedModel, cfg.WhisperCmd != ""))',
    'settings audit')
rep(AI, 'writeJSON(w, http.StatusOK, map[string]any{"ok": true, "enabled": cfg.Enabled, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec})',
    'writeJSON(w, http.StatusOK, map[string]any{"ok": true, "enabled": cfg.Enabled, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec, "embedModel": cfg.EmbedModel, "whisperCmd": cfg.WhisperCmd})',
    'settings POST response')

# ================= ai.go: aiOllamaEmbed =================
print('== ai.go embed client ==')
EMBED_FN = r'''
// aiOllamaEmbed calls POST {url}/api/embeddings for one text and returns
// the vector. The model is cfg.EmbedModel (default bge-m3). Any error
// (unreachable, bad status, bad body) is returned so the caller can fall
// back to deterministic keyword retrieval.
func aiOllamaEmbed(ctx context.Context, cfg aiSettings, text string) ([]float64, error) {
	model := strings.TrimSpace(cfg.EmbedModel)
	if model == "" {
		model = "bge-m3"
	}
	raw, err := json.Marshal(map[string]any{"model": model, "prompt": text})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(cfg.OllamaURL, "/")+"/api/embeddings", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("ollama unreachable: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("ollama status %d", resp.StatusCode)
	}
	var out struct {
		Embedding []float64 `json:"embedding"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, fmt.Errorf("ollama bad response: %w", err)
	}
	if len(out.Embedding) == 0 {
		return nil, fmt.Errorf("ollama empty embedding")
	}
	return out.Embedding, nil
}

'''
rep(AI, '// aiToolArgs decodes tool arguments, accepting both an object and a',
    EMBED_FN + '// aiToolArgs decodes tool arguments, accepting both an object and a',
    'aiOllamaEmbed')

# ================= ai.go: command refactor (RAG hook + shared path) =================
print('== ai.go command refactor ==')
NEW_CMD = r'''// هندلر فرمان با زبان طبیعی (دستیار فرمان).
// Handler: natural-language command (command assistant).
func (s *server) handleAICommand(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token string `json:"token"`
		Text  string `json:"text"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	cfg, ok := s.aiGateEnabled(w)
	if !ok {
		return
	}
	actor, ok := s.aiCheckToken(req.Token, r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	text := strings.TrimSpace(req.Text)
	if len(text) < 3 || len(text) > 1000 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad text"})
		return
	}
	view := s.requestView(req.Token, s.clientIP(r))
	body, status := s.aiCommandExecute(r.Context(), cfg, view, actor, req.Token, text)
	writeJSON(w, status, body)
}

// aiCommandExecute runs one command-assistant turn: RAG retrieval first
// (book + visible tickets as context, with sources), then one Ollama chat
// call with the 13 tools. Read tools execute at once; write tools return
// a preview + one-shot confirmId; plain text becomes an answer (with the
// RAG sources attached). Shared by /api/ai/command (typed text) and
// /api/ai/voice-intake (transcribed speech) — one path, one behaviour.
// v2.10.
func (s *server) aiCommandExecute(ctx context.Context, cfg aiSettings, view roleView, actor, token, text string) (map[string]any, int) {
	ragCtx, sources := s.ragContext(ctx, cfg, view, text)
	sys := "تو دستیار فرمان فارسی سامانه پشتیبانی شهرداری اراک هستی. کاربر یک جمله فارسی می‌گوید؛ اگر یک اقدام مشخص است، دقیقاً یک ابزار را صدا بزن. اگر جمله مبهم است، ابزار صدا نزن و یک سؤال کوتاه بپرس. شناسه یا کد تیکت را حدس نزن؛ اگر کد را نمی‌دانی، بپرس. فقط ابزارهای داده‌شده مجازند." + s.aiCommandLiveHints() + ragCtx
	cctx, cancel := context.WithTimeout(ctx, time.Duration(cfg.TimeoutSec)*time.Second)
	defer cancel()
	resp, err := aiOllamaChat(cctx, cfg, []ollamaMsg{{Role: "system", Content: sys}, {Role: "user", Content: aiSanitizeText(text)}}, s.aiCommandTools(), false)
	if err != nil {
		return map[string]any{"error": "ollama unreachable"}, http.StatusServiceUnavailable
	}
	withSources := func(out map[string]any) map[string]any {
		if len(sources) > 0 {
			out["sources"] = sources
		}
		return out
	}
	if len(resp.Message.ToolCalls) > 0 {
		call := resp.Message.ToolCalls[0]
		name := call.Function.Name
		args, err := aiToolArgs(call.Function.Arguments)
		if err != nil || (!aiReadTools[name] && !aiWriteTools[name]) {
			return map[string]any{"error": "bad tool call"}, http.StatusBadGateway
		}
		s.mu.RLock()
		preview, verr := s.aiValidateToolCall(view, name, args)
		storeArgs := args
		if verr == nil && name == "ablagh.create" {
			if ra, _, rerr := s.aiResolveAblaghArgs(view, args); rerr == nil {
				storeArgs = ra
			} else {
				verr = rerr
			}
		}
		s.mu.RUnlock()
		if verr != nil {
			return map[string]any{"error": verr.Error()}, http.StatusBadRequest
		}
		sanitizedQ := aiSanitizeText(text)
		if len(sanitizedQ) > 120 {
			sanitizedQ = sanitizedQ[:120]
		}
		s.audit(actor, "ai.command", fmt.Sprintf("q: %s -> tool %s", sanitizedQ, name))
		if aiReadTools[name] {
			s.mu.RLock()
			result, rerr := s.aiExecRead(view, name, args)
			s.mu.RUnlock()
			if rerr != nil {
				return map[string]any{"error": rerr.Error()}, http.StatusBadRequest
			}
			return withSources(map[string]any{"kind": "result", "tool": name, "result": result}), http.StatusOK
		}
		id := aiPendingStore(aiPendingCmd{Tool: name, Args: storeArgs, Token: token, Actor: actor, Preview: preview})
		return withSources(map[string]any{"kind": "confirm", "tool": name, "preview": preview, "confirmId": id}), http.StatusOK
	}
	content := strings.TrimSpace(resp.Message.Content)
	sanitizedQ := aiSanitizeText(text)
	if len(sanitizedQ) > 120 {
		sanitizedQ = sanitizedQ[:120]
	}
	s.audit(actor, "ai.command", fmt.Sprintf("q: %s -> text reply", sanitizedQ))
	if content == "" {
		return map[string]any{"error": "bad model reply"}, http.StatusBadGateway
	}
	if strings.HasSuffix(content, "؟") || strings.HasSuffix(content, "?") || strings.Contains(content, "کدام") {
		return withSources(map[string]any{"kind": "question", "question": aiSanitizeText(content)}), http.StatusOK
	}
	return withSources(map[string]any{"kind": "answer", "answer": aiSanitizeText(content)}), http.StatusOK
}

'''
span_replace(AI, 'func (s *server) handleAICommand(w http.ResponseWriter, r *http.Request) {',
             '// هندلر تأیید فرمان در انتظار (یک‌بارمصرف، ۱۰ دقیقه).',
             NEW_CMD, 'command refactor')

# ================= mock_ollama.py: embeddings + RAG answer =================
print('== mock_ollama.py ==')
MOCK = WORK / 'mock_ollama.py'
rep(MOCK, 'import argparse\nimport json\nimport re\nimport sys\nimport time',
    'import argparse\nimport hashlib\nimport json\nimport math\nimport re\nimport sys\nimport time',
    'mock imports')
rep(MOCK, '#   tests). Header X-Mock-Fail: "1" -> HTTP 500 (down-simulation).',
    '#   Header X-Mock-Fail: "1" -> HTTP 500 (down-simulation).\n#   POST /api/embeddings -> deterministic word-hash vector (v2.10 RAG).\n#   RAG context (system mentions «زمینه بازیابی‌شده») -> plain text answer.',
    'mock docstring')
EMBED_PY = r'''

def embed_vector(text):
    """Deterministic 64-dim word-hash histogram (L2-normalized).

    Keyword-sensitive (chunks sharing words score higher), so retrieval
    ranking is deterministic and meaningful in tests. sha1, not hash():
    Python's hash() is salted per process and would change every restart.
    """
    vec = [0.0] * 64
    for w in re.findall(r"\w+", text or ""):
        d = int.from_bytes(hashlib.sha1(w.encode("utf-8")).digest()[:4], "little") % 64
        vec[d] += 1.0
    n = math.sqrt(sum(v * v for v in vec))
    if n == 0:
        return vec
    return [v / n for v in vec]

'''
rep(MOCK, 'def match_command(text):', EMBED_PY + 'def match_command(text):', 'mock embed_vector')
rep(MOCK, '''    if body.get("tools"):
        m = match_command(user)
        if m:
            return tool_call(m[0], m[1], model)
        return {"message": {"role": "assistant",
                            "content": "کدام تیکت را می‌گویی؟ کد تیکت (مثل T-1405-0001) را هم بگو."},
                "done": True, "model": model}''',
    '''    if body.get("tools"):
        m = match_command(user)
        if m:
            return tool_call(m[0], m[1], model)
        if "زمینه بازیابی‌شده" in syst:
            # v2.10 RAG: a knowledge question with retrieved context —
            # answer from the context (the Go server attaches the sources).
            return {"message": {"role": "assistant",
                                "content": "بر اساس کتاب «راهبر سیستم» و تیکت‌های ثبت‌شده، پاسخ در منابع پیوست آمده است."},
                    "done": True, "model": model}
        return {"message": {"role": "assistant",
                            "content": "کدام تیکت را می‌گویی؟ کد تیکت (مثل T-1405-0001) را هم بگو."},
                "done": True, "model": model}''',
    'mock RAG answer')
rep(MOCK, '''        if self.path == "/api/chat":
            return self._send(200, chat_response(body))''',
    '''        if self.path == "/api/embeddings":
            # v2.10 RAG: deterministic word-hash vector.
            return self._send(200, {"embedding": embed_vector(
                body.get("prompt") or ""), "model": body.get("model") or MODEL})
        if self.path == "/api/chat":
            return self._send(200, chat_response(body))''',
    'mock embeddings route')

print('part 2 done')
