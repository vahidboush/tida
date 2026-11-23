#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""TOPOTOGGLE v2.36 — تاگل خاموش/روشن «نقشه سامانه» در تنظیمات (بخش ظاهر).
دستور کاربر ۲۲ نوامبر ۱۲:۴۵ EST. مشخصات:
  - تنظیم تازه در بخش «ظاهر» تنظیمات: چک‌باکس «نقشه سامانه»؛ پیش‌فرض روشن؛
    فقط سرپرست می‌تواند عوضش کند؛ مقدار روی سرور ذخیره می‌شود (meta key
    server.topoMapEnabled) و برای همه کاربران اعمال می‌شود.
  - خاموش = آیتم منوی «نقشه سامانه» برای همه پنهان می‌شود (canView)، فرود
    بعد از ورود (topoHomeView) می‌رود روی داشبورد، رفتن مستقیم به نمای
    topomap به داشبورد برمی‌گردد (showView).
  - روشن = همه‌چیز مثل قبل.
  - مقدار برای همه کلاینت‌ها از /api/health (بوت) + GET /api/admin/server-config
    (بازکردن بخش ظاهر توسط سرپرست) خوانده می‌شود؛ تغییر با POST همان اندپوینت
    + audit «server-config.set». sessionTimeoutMin در POST اختیاری شد (پوینتر)
    تا POST تاگل، تایم‌اوت را صفر نکند.
Idempotent + fail-loud؛ مارکر v2.36-TOPOTOGGLE.
"""
import sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
OPS = '/home/hatch/workspace/kb-app/v2/work/ops.go'
MAIN = '/home/hatch/workspace/kb-app/v2/work/main.go'

def rep(path, t, old, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    if old not in t: raise SystemExit('FAIL ' + name + ': anchor missing in ' + path)
    if t.count(old) != 1: raise SystemExit('FAIL ' + name + ': anchor count %d in %s' % (t.count(old), path))
    return t.replace(old, new), True

tpl = open(TPL, encoding='utf-8').read()
ops = open(OPS, encoding='utf-8').read()
main = open(MAIN, encoding='utf-8').read()
n = 0

# ---- قالب ----
# ۱) کش پرچم + گتر.
tpl, ok = rep(TPL, tpl,
  "let __v2ServerCfg = { sessionTimeoutMin: 30 }; /* v2.30-SELFSUP: server-side session timeout, loaded from /api/admin/server-config (default 30 min) */",
  "let __v2ServerCfg = { sessionTimeoutMin: 30 }; /* v2.30-SELFSUP: server-side session timeout, loaded from /api/admin/server-config (default 30 min) */\nlet __v2TopoEnabled = true; /*v2.36-TOPOTOGGLE: سوییچ سروری «نقشه سامانه» — پیش‌فرض روشن؛ خاموش = منو پنهان + فرود روی داشبورد*/\n// Is the system map enabled server-wide (supervisor toggle, default on)?\nfunction topoMapEnabled() { try { return __v2TopoEnabled !== false; } catch (e) { return true; } }",
  'topo-enabled-var')
n += ok
# ۲) canView: نقشه خاموش = برای همه بسته (قبل از برگرداندن true برای سرپرست).
tpl, ok = rep(TPL, tpl,
  "  if (admin.level === 'none') return v === 'home'; /* v2.30-SUPLOG (item 7): while logged out only home is viewable — a logged-out deep link must not switch the view (and its hash) away before login */",
  "  if (admin.level === 'none') return v === 'home'; /* v2.30-SUPLOG (item 7): while logged out only home is viewable — a logged-out deep link must not switch the view (and its hash) away before login */\n  if (v === 'topomap' && !topoMapEnabled()) return false; /*v2.36-TOPOTOGGLE: نقشه خاموش = برای همه بسته است*/",
  'canview-topo')
n += ok
# ۳) showView: رفتن مستقیم به نقشه خاموش → داشبورد.
tpl, ok = rep(TPL, tpl,
  "  if (!canView(v)) { toast('این نقش به این بخش دسترسی ندارد.'); return; } /*VISUAL-FIX-v2.1: central role gate — every entry (menu, hash, dashboard cards, header search) passes through showView */",
  "  if (v === 'topomap' && !topoMapEnabled()) v = 'home'; /*v2.36-TOPOTOGGLE: رفتن مستقیم به نقشه خاموش → داشبورد*/\n  if (!canView(v)) { toast('این نقش به این بخش دسترسی ندارد.'); return; } /*VISUAL-FIX-v2.1: central role gate — every entry (menu, hash, dashboard cards, header search) passes through showView */",
  'showview-topo-redirect')
n += ok
# ۴) خواندن پرچم از /api/health موقع بوت/ورود.
tpl, ok = rep(TPL, tpl,
  """      store._fetch('/api/health', {}, 5000).then(r => r.json()).then(j => {
        const d = (j && j.adDomain) || '';
        const dom = document.getElementById('loginAdDomain');
        if (d && dom) dom.value = String(d).toUpperCase();
      }).catch(() => {});""",
  """      store._fetch('/api/health', {}, 5000).then(r => r.json()).then(j => {
        const d = (j && j.adDomain) || '';
        const dom = document.getElementById('loginAdDomain');
        if (d && dom) dom.value = String(d).toUpperCase();
        if (j && typeof j.topoMapEnabled === 'boolean') __v2TopoEnabled = j.topoMapEnabled; /*v2.36-TOPOTOGGLE*/
      }).catch(() => {});""",
  'health-topo-read')
n += ok
# ۵) ردیف تاگل در بخش ظاهر (بعد از زیرنویس «فقط همین دستگاه»).
tpl, ok = rep(TPL, tpl,
  """    + '<p class="hint">تغییرها همان لحظه اعمال و فقط روی همین دستگاه ذخیره می‌شوند.</p>';""",
  """    + '<p class="hint">تغییرها همان لحظه اعمال و فقط روی همین دستگاه ذخیره می‌شوند.</p>'
    + '<hr><label><input type="checkbox" id="apTopoMap"' + (__v2TopoEnabled !== false ? ' checked' : '') + (isSupervisor() ? '' : ' disabled') + '> نقشه سامانه (نمای خانه)</label>'
    + '<p class="hint">سرور — برای همه کاربران: خاموش = آیتم «نقشه سامانه» از منو می‌رود و ورود روی داشبورد فرود می‌آید. فقط سرپرست می‌تواند عوضش کند.</p><p class="hint" id="apTopoMapStatus"></p>';""",
  'appearance-topo-row')
n += ok
# ۶) هندلر تغییر تاگل + همگام‌سازی مقدار از سرور موقع بازکردن بخش ظاهر.
tpl, ok = rep(TPL, tpl,
  """  box.querySelectorAll('select, input').forEach(el => el.addEventListener('change', read));""",
  """  box.querySelectorAll('select, input').forEach(el => el.addEventListener('change', read));
  const topoCb = document.getElementById('apTopoMap'); /*v2.36-TOPOTOGGLE*/
  if (topoCb) topoCb.addEventListener('change', async () => {
    if (!isSupervisor()) { topoCb.checked = __v2TopoEnabled !== false; return; }
    const st = document.getElementById('apTopoMapStatus');
    try {
      const r = await store._fetch('/api/admin/server-config', { method: 'POST', body: JSON.stringify({ token: admin.token, topoMapEnabled: topoCb.checked }) }, 5000);
      const d = await r.json().catch(() => ({}));
      if (!d.ok) throw new Error('not ok');
      __v2TopoEnabled = topoCb.checked;
      if (st) st.textContent = 'ثبت شد.';
      updateSupLogNav();
      if (!__v2TopoEnabled && view === 'topomap') showView('home');
      toast('تنظیم نقشه سامانه ثبت شد.');
    } catch (e) { topoCb.checked = __v2TopoEnabled !== false; if (st) st.textContent = 'خطا: ثبت نشد.'; }
  });
  if (isSupervisor()) { store._fetch('/api/admin/server-config?token=' + encodeURIComponent(admin.token), {}, 5000).then(r => r.json()).then(d => { if (d && typeof d.topoMapEnabled === 'boolean') { __v2TopoEnabled = d.topoMapEnabled; const c = document.getElementById('apTopoMap'); if (c) c.checked = d.topoMapEnabled; } }).catch(() => {}); } /*v2.36-TOPOTOGGLE: مقدار تازه از سرور موقع بازکردن بخش ظاهر*/""",
  'appearance-topo-handler')
n += ok

# ---- Go: ops.go ----
# ۷) گتر پرچم (بعد از getSessionTimeoutMin).
ops, ok = rep(OPS, ops,
  "\treturn adminSessionMin\n}",
  "\treturn adminSessionMin\n}\n\n// getTopoMapEnabled reads the server-side system-map toggle (meta key\n// server.topoMapEnabled); default true — the map shows unless a supervisor turns it off. /*v2.36-TOPOTOGGLE*/\nfunc (s *server) getTopoMapEnabled() bool {\n\tif s.db == nil {\n\t\treturn true\n\t}\n\tvar v string\n\tif err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, \"server.topoMapEnabled\").Scan(&v); err == nil {\n\t\treturn v != \"0\"\n\t}\n\treturn true\n}",
  'topo-getter')
n += ok
# ۸) GET در server-config پرچم را هم برمی‌گرداند.
ops, ok = rep(OPS, ops,
  """writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sessionTimeoutMin": s.getSessionTimeoutMin()})""",
  """writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sessionTimeoutMin": s.getSessionTimeoutMin(), "topoMapEnabled": s.getTopoMapEnabled()}) /*v2.36-TOPOTOGGLE*/""",
  'server-config-get')
n += ok
# ۹) POST: هر دو فیلد اختیاری (پوینتر) تا POST تاگل تایم‌اوت را صفر نکند.
ops, ok = rep(OPS, ops,
  """		var req struct {
			Token             string `json:"token"`
			SessionTimeoutMin int    `json:"sessionTimeoutMin"`
		}""",
  """		var req struct {
			Token             string `json:"token"`
			SessionTimeoutMin *int   `json:"sessionTimeoutMin"`
			TopoMapEnabled    *bool  `json:"topoMapEnabled"`
		}""",
  'server-config-post-struct')
n += ok
# ۱۰) POST: اعمال فقط فیلدهای رسیده + audit.
ops, ok = rep(OPS, ops,
  """		if req.SessionTimeoutMin < 5 || req.SessionTimeoutMin > 480 {
			writeAdminErr(w, http.StatusBadRequest, "sessionTimeoutMin out of range (5-480)")
			return
		}
		if s.db != nil {
			_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, "server.sessionTimeoutMin", strconv.Itoa(req.SessionTimeoutMin))
		}
		s.audit("sup", "server-config.set", fmt.Sprintf("sessionTimeoutMin=%d", req.SessionTimeoutMin))""",
  """		if req.SessionTimeoutMin != nil && (*req.SessionTimeoutMin < 5 || *req.SessionTimeoutMin > 480) {
			writeAdminErr(w, http.StatusBadRequest, "sessionTimeoutMin out of range (5-480)")
			return
		}
		if s.db != nil {
			if req.SessionTimeoutMin != nil {
				_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, "server.sessionTimeoutMin", strconv.Itoa(*req.SessionTimeoutMin))
			}
			if req.TopoMapEnabled != nil { /*v2.36-TOPOTOGGLE*/
				v := "0"
				if *req.TopoMapEnabled {
					v = "1"
				}
				_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, "server.topoMapEnabled", v)
			}
		}
		s.audit("sup", "server-config.set", fmt.Sprintf("sessionTimeoutMin=%v topoMapEnabled=%v", req.SessionTimeoutMin, req.TopoMapEnabled))""",
  'server-config-post-apply')
n += ok

# ---- Go: main.go ----
# ۱۱) /api/health پرچم را برای همه کلاینت‌ها برمی‌گرداند.
main, ok = rep(MAIN, main,
  """"uptimeSec": uptime, "tls": s.tlsEnabled,""",
  """"uptimeSec": uptime, "topoMapEnabled": s.getTopoMapEnabled(), "tls": s.tlsEnabled,""",
  'health-topo')
n += ok

open(TPL, 'w', encoding='utf-8').write(tpl)
open(OPS, 'w', encoding='utf-8').write(ops)
open(MAIN, 'w', encoding='utf-8').write(main)
print('OK %d' % n)
