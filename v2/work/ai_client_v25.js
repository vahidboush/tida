/* ================= v2.5: AI (optional, unified) =================
   هوش مصنوعی آفلاین، پشت سوییچ تنظیمات (پیش‌فرض: خاموش) + health check.
   وقتی سوییچ خاموش است یا Ollama در دسترس نیست، پنل AI، جعبه فرمان و
   هشدارهای AI پنهان می‌شوند و اپ دقیقاً مثل کلاسیک (v2.4.4) رفتار می‌کند.
   هیچ تغییری بدون تأیید صریح کاربر اجرا نمی‌شود: ابزارهای خواندنی مستقیم
   اجرا می‌شوند؛ ابزارهای نوشتنی اول پیش‌نمایش می‌گیرند و فقط بعد از
   «تأیید و اجرا» در /api/ai/command/confirm اجرا می‌شوند.
   نام مدل هیچ‌جا اینجا هاردکد نیست — از تنظیمات سرور خوانده می‌شود
   (پیش‌فرض سرور qwen3.5:4b؛ تغییرش از کارت «هوش مصنوعی» در تنظیمات). */
let aiState = { enabled: false, healthy: false, model: '', latencyMs: 0, fetchedAt: 0, ollamaUrl: '' };
let aiLastTriage = null;
let aiLastDraft = '';
let aiPanelTicketId = '';

function aiAvailable() { return !!(aiState.enabled && aiState.healthy); }

async function aiFetchJSON(path, opts, timeoutMs) {
  try {
    const r = await store._fetch(path, opts || {}, timeoutMs || 8000);
    let d = {};
    try { d = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, data: d };
  } catch (e) { return { ok: false, status: 0, data: { error: 'network' } }; }
}

function aiErrText(r) {
  if (r.status === 503) return 'هوش مصنوعی در دسترس نیست (سوییچ خاموش است یا Ollama پایین است)';
  if (r.data && r.data.error) return r.data.error;
  return 'خطای شبکه';
}

async function refreshAIState(force) {
  if (store.mode !== 'network' || !admin.token) {
    aiState = { enabled: false, healthy: false, model: '', latencyMs: 0, fetchedAt: 0, ollamaUrl: '' };
    updateAIVisibility();
    return;
  }
  if (!force && Date.now() - aiState.fetchedAt < 60000) { updateAIVisibility(); return; }
  const s = await aiFetchJSON('/api/ai/settings?token=' + encodeURIComponent(admin.token), {}, 5000);
  if (!s.ok) { aiState.fetchedAt = Date.now(); updateAIVisibility(); return; }
  const h = await aiFetchJSON('/api/ai/health?token=' + encodeURIComponent(admin.token), {}, 8000);
  aiState = {
    enabled: !!s.data.enabled,
    healthy: !!(h.ok && h.data.reachable),
    model: s.data.model || '',
    latencyMs: (h.data && h.data.latencyMs) || 0,
    fetchedAt: Date.now(),
    ollamaUrl: s.data.ollamaUrl || ''
  };
  updateAIVisibility();
}

function updateAIVisibility() {
  const on = aiAvailable();
  const btn = document.getElementById('aiMenuBtn');
  if (btn) btn.style.display = on ? '' : 'none';
  const box = document.getElementById('aiAlertsBox');
  if (box && !on) box.style.display = 'none';
  if (box && on) renderAIAlertsBox();
  updateAITicketPanel();
  const st = document.getElementById('aiHealthLine');
  if (st) {
    st.textContent = on
      ? ('متصل — مدل ' + aiState.model + (aiState.latencyMs ? ' • ' + faNum(aiState.latencyMs) + ' میلی‌ثانیه' : ''))
      : (aiState.enabled ? 'Ollama در دسترس نیست — قابلیت‌های AI خاموش‌اند' : 'هوش مصنوعی خاموش است — از تنظیمات (کارت هوش مصنوعی) فعالش کن');
  }
}

function updateAITicketPanel() {
  const p = document.getElementById('aiTicketPanel');
  if (!p) return;
  const show = aiAvailable() && !!currentTicketId;
  p.style.display = show ? '' : 'none';
  if (show && aiPanelTicketId !== currentTicketId) {
    aiPanelTicketId = currentTicketId;
    aiLastTriage = null; aiLastDraft = '';
    const box = document.getElementById('aiTicketResult');
    if (box) box.innerHTML = '';
  }
  if (!show) aiPanelTicketId = '';
}

/* ---- ticket panel: triage + draft ---- */

async function aiTriageCurrent() {
  const t = tickets.find(x => x.id === currentTicketId);
  if (!t) return;
  const box = document.getElementById('aiTicketResult');
  box.innerHTML = '<p class="meta">در حال بررسی…</p>';
  const r = await aiFetchJSON('/api/ai/triage', { method: 'POST', body: JSON.stringify({ token: admin.token, ticketId: t.id }) }, 120000);
  if (!r.ok) { box.innerHTML = '<p class="meta">خطا: ' + esc(aiErrText(r)) + '</p>'; return; }
  aiLastTriage = r.data;
  const prio = TICKET_PRIO_FA[r.data.priority] || r.data.priority;
  box.innerHTML = '<p>دسته پیشنهادی: <b>' + esc(r.data.category || '') + '</b> • اولویت: <b>' + esc(prio) + '</b> • اطمینان: ' + faNum(Math.round((r.data.confidence || 0) * 100)) + '٪</p>'
    + (r.data.summary ? '<p class="meta">' + esc(r.data.summary) + '</p>' : '')
    + (r.data.assigneeHint ? '<p class="meta">مسئول پیشنهادی: ' + esc(r.data.assigneeHint) + '</p>' : '')
    + '<div class="row"><button class="btn btn-sm" id="aiApplyTriageBtn" type="button">اعمال پیشنهاد</button></div>';
  document.getElementById('aiApplyTriageBtn').onclick = aiApplyTriage;
}

function aiApplyTriage() {
  const t = tickets.find(x => x.id === currentTicketId);
  if (!t || !aiLastTriage) return;
  if (aiLastTriage.categoryId) t.categoryId = aiLastTriage.categoryId;
  if (aiLastTriage.priority) t.priority = aiLastTriage.priority;
  if (aiLastTriage.assigneeHint) {
    const r = (admin.roster || []).find(x => x.name === aiLastTriage.assigneeHint);
    if (r) t.assigneeId = r.id;
  }
  ticketHist(t, 'پیشنهاد هوش مصنوعی اعمال شد (' + (aiLastTriage.category || '') + ' / ' + (TICKET_PRIO_FA[aiLastTriage.priority] || aiLastTriage.priority) + ')');
  t.updatedAt = new Date().toISOString();
  store.save(); renderTicketDetail(); renderTicketList();
  toast('پیشنهاد اعمال شد.');
}

async function aiDraftCurrent() {
  const t = tickets.find(x => x.id === currentTicketId);
  if (!t) return;
  const box = document.getElementById('aiTicketResult');
  box.innerHTML = '<p class="meta">در حال نوشتن پیش‌نویس…</p>';
  const r = await aiFetchJSON('/api/ai/draft-reply', { method: 'POST', body: JSON.stringify({ token: admin.token, ticketId: t.id }) }, 120000);
  if (!r.ok) { box.innerHTML = '<p class="meta">خطا: ' + esc(aiErrText(r)) + '</p>'; return; }
  aiLastDraft = r.data.draft || '';
  box.innerHTML = '<p><b>پیش‌نویس جواب:</b></p><p style="white-space:pre-wrap">' + esc(aiLastDraft) + '</p>'
    + '<div class="row"><button class="btn btn-sm" id="aiInsertDraftBtn" type="button">درج در پیام</button></div>';
  document.getElementById('aiInsertDraftBtn').onclick = () => {
    const ta = document.getElementById('tMsgText');
    if (ta) { ta.value = aiLastDraft; ta.focus(); }
    toast('پیش‌نویس در پیام درج شد؛ پیش از ارسال بازبینی کن.');
  };
}

/* ---- dashboard alerts ---- */

async function renderAIAlertsBox() {
  const box = document.getElementById('aiAlertsBox');
  if (!box) return;
  if (!aiAvailable()) { box.style.display = 'none'; return; }
  const r = await aiFetchJSON('/api/ai/alerts?token=' + encodeURIComponent(admin.token), {}, 8000);
  if (!r.ok) { box.style.display = 'none'; return; }
  const list = (r.data.alerts || []);
  box.style.display = '';
  box.innerHTML = '<div class="box box-primary"><div class="box-header"><h3 class="box-title">هشدارهای هوش مصنوعی (' + faNum(list.length) + ')</h3></div><div class="box-body">'
    + (list.length ? list.map(a =>
      '<div class="ai-alert" style="border-top:1px solid var(--line);padding:8px 0"><p style="margin:0"><b>' + esc(a.title) + '</b></p>'
      + (a.detail ? '<p class="meta" style="margin:2px 0">' + esc(a.detail) + '</p>' : '')
      + '<div class="row"><button class="btn ghost btn-sm ai-dismiss-btn" type="button">رد کردن</button></div>'
      + '<div class="ai-dismiss-reason" style="display:none;margin-top:6px"><input placeholder="دلیل رد کردن (الزامی)"><button class="btn btn-sm ai-dismiss-ok" type="button" data-id="' + esc(a.id) + '">ثبت</button></div></div>'
    ).join('') : '<p class="meta">هشداری نیست.</p>')
    + '</div></div>';
  box.querySelectorAll('.ai-dismiss-btn').forEach(b => b.onclick = () => {
    const rs = b.closest('.ai-alert').querySelector('.ai-dismiss-reason');
    rs.style.display = rs.style.display === 'none' ? '' : 'none';
  });
  box.querySelectorAll('.ai-dismiss-ok').forEach(b => b.onclick = async () => {
    const row = b.closest('.ai-alert');
    const reason = (row.querySelector('.ai-dismiss-reason input').value || '').trim();
    if (!reason) { toast('دلیل رد کردن را بنویس.'); return; }
    const rr = await aiFetchJSON('/api/ai/alerts/dismiss', { method: 'POST', body: JSON.stringify({ token: admin.token, alertId: b.dataset.id, reason: reason }) }, 8000);
    if (rr.ok) renderAIAlertsBox(); else toast('خطا: ' + aiErrText(rr));
  });
}

/* ---- command view ---- */

function renderAI() {
  const el = document.getElementById('aiCmdResult');
  if (el && !el.dataset.touched) el.innerHTML = '<p class="meta">یک جمله بگو؛ مثلاً «ثبت تیکت: پرینتر طبقه دوم چاپ نمی‌کند» یا «گزارش هفتگی تیکت‌ها».</p>';
  updateAIVisibility();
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
  const d = r.data;
  if (d.kind === 'question') {
    box.innerHTML = '<p><b>سؤال:</b> ' + esc(d.question || '') + '</p>';
  } else if (d.kind === 'answer') {
    box.innerHTML = '<p style="white-space:pre-wrap">' + esc(d.answer || '') + '</p>';
  } else if (d.kind === 'result') {
    box.innerHTML = '<p><b>نتیجه:</b></p><pre dir="ltr" style="text-align:left;white-space:pre-wrap">' + esc(JSON.stringify(d.result, null, 2)) + '</pre>';
  } else if (d.kind === 'confirm') {
    box.innerHTML = '<p><b>پیش‌نمایش اقدام:</b></p><p>' + esc(d.preview || '') + '</p>'
      + '<p class="meta">هیچ تغییری هنوز اجرا نشده است.</p>'
      + '<div class="row"><button class="btn accent btn-sm" id="aiConfirmBtn" type="button">تأیید و اجرا</button> <button class="btn ghost btn-sm" id="aiCancelBtn" type="button">لغو</button></div>';
    document.getElementById('aiConfirmBtn').onclick = () => aiConfirmCommand(d.confirmId);
    document.getElementById('aiCancelBtn').onclick = () => { box.innerHTML = '<p class="meta">لغو شد؛ هیچ تغییری اجرا نشد.</p>'; };
  }
}

async function aiConfirmCommand(confirmId) {
  const box = document.getElementById('aiCmdResult');
  box.innerHTML = '<p class="meta">در حال اجرا…</p>';
  const r = await aiFetchJSON('/api/ai/command/confirm', { method: 'POST', body: JSON.stringify({ token: admin.token, confirmId: confirmId }) }, 30000);
  if (!r.ok) { box.innerHTML = '<p class="meta">خطا: ' + esc(aiErrText(r)) + '</p>'; return; }
  box.innerHTML = '<p>انجام شد.</p><pre dir="ltr" style="text-align:left;white-space:pre-wrap">' + esc(JSON.stringify(r.data.result || {}, null, 2)) + '</pre>';
  await aiPullNow();
  toast('انجام شد.');
}

/* One-off records pull (same shape as the 30s v2StartRecPull): after the
   server executes a confirmed command, fetch the fresh records at once
   instead of waiting for the next periodic pull. */
async function aiPullNow() {
  try {
    if (store.mode !== 'network' || !store.online || !store.serverUrl || !admin.token) return;
    const r = await store._fetch('/api/records?since=' + store.version + '&token=' + encodeURIComponent(admin.token), {}, 6000);
    if (!r.ok) return;
    const d = await r.json();
    const recs = d.records || [];
    if (!recs.length) return;
    store._recSnap = store._recSnap || {};
    recs.forEach(function (it) {
      let data = it.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
      v2ApplyRecordToGlobals(it.collection, data, !!it.deleted, it.id);
      const key = it.collection + ':' + it.id;
      if (it.deleted) delete store._recSnap[key];
      else if (data) store._recSnap[key] = { v: it.version, h: v2Hash(JSON.stringify(data)) };
    });
    if (typeof d.version === 'number') store.version = d.version;
    store._persistLocal(); renderAll();
  } catch (e) { console.warn('aiPullNow failed', e); } /* v2.5-AI: never swallow silently — a swallowed ReferenceError hid a real bug for a full test cycle (V25-25) */
}

/* ---- settings card (supervisor edits; everyone sees the status) ---- */

async function renderAISettings() {
  const box = document.getElementById('aiSettingsBox');
  if (!box) return;
  const isSup = admin.levelRank(admin.level) >= 2;
  const r = await aiFetchJSON('/api/ai/settings?token=' + encodeURIComponent(admin.token), {}, 5000);
  if (!r.ok) { box.innerHTML = '<p class="meta">تنظیمات در دسترس نیست (اتصال شبکه لازم است).</p>'; return; }
  const d = r.data;
  const dis = isSup ? '' : ' disabled';
  box.innerHTML = '<label><input type="checkbox" id="aiEnabled"' + (d.enabled ? ' checked' : '') + dis + '> هوش مصنوعی فعال باشد</label>'
    + '<p class="hint">وقتی خاموش است، پنل AI، دستیار فرمان و هشدارهای AI پنهان می‌شوند و اپ دقیقاً مثل نسخه کلاسیک کار می‌کند.</p>'
    + '<label>آدرس Ollama</label><input id="aiOllamaUrl" dir="ltr" style="text-align:left" value="' + esc(d.ollamaUrl || '') + '"' + dis + '>'
    + '<label>مدل</label><input id="aiModel" dir="ltr" style="text-align:left" value="' + esc(d.model || '') + '"' + dis + '>'
    + '<p class="hint">مدل از همین‌جا عوض می‌شود (بدون کدنویسی)؛ انتخاب نهایی مدل با توجه به کارت گرافیک لپ‌تاپ است.</p>'
    + '<label>مهلت پاسخ (ثانیه)</label><input id="aiTimeout" dir="ltr" style="text-align:left" value="' + esc(String(d.timeoutSec || 120)) + '"' + dis + '>'
    + '<p class="hint" id="aiSettingsStatus"></p>'
    + (isSup
      ? '<div class="row"><button class="btn ghost" id="aiSaveBtn" type="button">ثبت تنظیمات AI</button> <button class="btn ghost" id="aiHealthBtn" type="button">بررسی سلامت</button></div>'
      : '<p class="meta">فقط سرپرست می‌تواند این تنظیمات را تغییر دهد.</p>');
  if (!isSup) return;
  document.getElementById('aiSaveBtn').onclick = async () => {
    const st = document.getElementById('aiSettingsStatus');
    const body = {
      token: admin.token,
      enabled: document.getElementById('aiEnabled').checked,
      ollamaUrl: document.getElementById('aiOllamaUrl').value.trim(),
      model: document.getElementById('aiModel').value.trim(),
      timeoutSec: parseInt(document.getElementById('aiTimeout').value, 10) || 120
    };
    const rr = await aiFetchJSON('/api/ai/settings', { method: 'POST', body: JSON.stringify(body) }, 8000);
    if (!rr.ok) { st.textContent = 'خطا: ' + aiErrText(rr); return; }
    st.textContent = 'ثبت شد.';
    await refreshAIState(true);
    renderAISettings();
    toast('تنظیمات هوش مصنوعی ثبت شد.');
  };
  document.getElementById('aiHealthBtn').onclick = async () => {
    const st = document.getElementById('aiSettingsStatus');
    st.textContent = 'در حال بررسی…';
    const hh = await aiFetchJSON('/api/ai/health?token=' + encodeURIComponent(admin.token), {}, 8000);
    if (!hh.ok) { st.textContent = 'خطا: ' + aiErrText(hh); return; }
    st.textContent = hh.data.reachable
      ? ('متصل — مدل ' + hh.data.model + ' • ' + faNum(hh.data.latencyMs || 0) + ' میلی‌ثانیه')
      : ('در دسترس نیست: ' + (hh.data.error || ''));
  };
}

/* Static bindings (the dialog/drawer HTML sits before this script). */
(function () {
  const send = document.getElementById('aiCmdSendBtn');
  if (send) send.onclick = aiSendCommand;
  const inp = document.getElementById('aiCmdInput');
  if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); aiSendCommand(); } });
  const tb = document.getElementById('aiTriageBtn');
  if (tb) tb.onclick = aiTriageCurrent;
  const db = document.getElementById('aiDraftBtn');
  if (db) db.onclick = aiDraftCurrent;
})();
