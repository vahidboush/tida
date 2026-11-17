#!/usr/bin/env python3
# patch_v230_item16.py — item 16: login page background (supervisor-chosen,
# server-synced via stats.loginBg) + AD connection settings (domain/realm).
# Anchor-based, idempotent, fail-loud. Writes only at the end of each file.
import sys

MARK = 'v2.30-ITEM16'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def patch_template(path):
    s = open(path, encoding='utf-8').read()
    # -- 1. Login page: custom bg + AD domain from the server --
    s = rep(s,
            "  if (bg && !bg.style.backgroundImage) bg.style.backgroundImage = 'url(' + LOGIN_BG_DATA + ')';",
            """  if (bg && !bg.style.backgroundImage) bg.style.backgroundImage = 'url(' + LOGIN_BG_DATA + ')';
  /* v2.30-LOGINBG (item 16): the supervisor-chosen background
     (stats.loginBg, served by /api/login-bg) overrides the tile
     placeholder; the AD domain on the login form comes from
     /api/health. Both fetches are fire-and-forget — an offline or
     missing server keeps the defaults. */
  try {
    if (typeof store !== 'undefined' && store._fetch) {
      store._fetch('/api/login-bg', {}, 5000).then(r => r.json()).then(j => {
        const u = (j && j.loginBg) || '';
        const bgEl = document.getElementById('loginBg');
        if (u && bgEl) bgEl.style.backgroundImage = 'url(' + u + ')';
      }).catch(() => {});
      store._fetch('/api/health', {}, 5000).then(r => r.json()).then(j => {
        const d = (j && j.adDomain) || '';
        const dom = document.getElementById('loginAdDomain');
        if (d && dom) dom.value = String(d).toUpperCase();
      }).catch(() => {});
    }
  } catch (e) {}""",
            'loginbg-v2show')
    # -- 2. Settings card (config section, after the dev-tags row) --
    s = rep(s,
            """      <label class="row" style="align-items:center;gap:8px"><input type="checkbox" id="devTagSwitch"> نمایش برچسب «(در حال توسعه)»</label>
    </div>
  </div>""",
            """      <label class="row" style="align-items:center;gap:8px"><input type="checkbox" id="devTagSwitch"> نمایش برچسب «(در حال توسعه)»</label>
    </div>
    <div id="loginBgRow" style="margin-top:16px"><!--v2.30-LOGINBG (item 16): supervisor-chosen login background; persisted in stats.loginBg (synced by store.save).-->
      <h4 style="margin:0 0 2px">تصویر پس‌زمینه صفحه ورود</h4>
      <p class="hint">پیش‌فرض همان طرح کاشی‌کاری است. سرپرست می‌تواند عکس دیگری بگذارد؛ روی همه دستگاه‌ها و برای همه کاربران اعمال می‌شود. حداکثر ۱ مگابایت (JPEG/PNG).</p>
      <div class="row" style="align-items:center;gap:8px">
        <input type="file" id="loginBgFile" accept="image/*" style="display:none">
        <button class="btn" id="loginBgPickBtn" type="button">انتخاب عکس…</button>
        <button class="btn ghost" id="loginBgResetBtn" type="button">بازگشت به پیش‌فرض</button>
        <span class="meta" id="loginBgStatus"></span>
      </div>
      <div id="loginBgPreview" style="margin-top:8px"></div>
    </div>
  </div>""",
            'loginbg-config-html')
    # -- 3. Wiring (next to the dev-tags switch handler) + preview fn --
    s = rep(s,
            """  const dts = document.getElementById('devTagSwitch');
  if (dts) dts.addEventListener('change', () => {
    if (!isSupervisor()) { dts.checked = devTagsVisible(); toast('فقط سرپرست می‌تواند این تنظیم را عوض کند.'); return; }
    if (!stats) stats = {};
    stats.showDevTags = dts.checked;
    store.save();
    applyDevTags();
  });""",
            """  const dts = document.getElementById('devTagSwitch');
  if (dts) dts.addEventListener('change', () => {
    if (!isSupervisor()) { dts.checked = devTagsVisible(); toast('فقط سرپرست می‌تواند این تنظیم را عوض کند.'); return; }
    if (!stats) stats = {};
    stats.showDevTags = dts.checked;
    store.save();
    applyDevTags();
  });
  /* v2.30-LOGINBG (item 16): supervisor-chosen login background — the file
     is read as a data URL, kept in stats.loginBg and synced by store.save;
     the login page fetches it from /api/login-bg. Sup-only. */
  const lbPick = document.getElementById('loginBgPickBtn'), lbFile = document.getElementById('loginBgFile'), lbReset = document.getElementById('loginBgResetBtn');
  if (lbPick && lbFile) lbPick.onclick = () => { if (!isSupervisor()) { toast('فقط سرپرست می‌تواند تصویر ورود را عوض کند.'); return; } lbFile.click(); };
  if (lbFile) lbFile.onchange = ev => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    if (!isSupervisor()) { toast('فقط سرپرست می‌تواند تصویر ورود را عوض کند.'); return; }
    if (f.size > 1024 * 1024) { toast('عکس باید حداکثر ۱ مگابایت باشد.'); return; }
    if (f.type && f.type.indexOf('image/') !== 0) { toast('فقط فایل عکس (JPEG/PNG) قابل قبول است.'); return; }
    const rd = new FileReader();
    rd.onload = () => { if (!stats) stats = {}; stats.loginBg = rd.result; store.save(); refreshLoginBgPreview(); toast('تصویر پس‌زمینه صفحه ورود ذخیره شد.'); };
    rd.readAsDataURL(f);
  };
  if (lbReset) lbReset.onclick = () => {
    if (!isSupervisor()) { toast('فقط سرپرست می‌تواند تصویر ورود را عوض کند.'); return; }
    if (stats) delete stats.loginBg;
    store.save(); refreshLoginBgPreview(); toast('به تصویر پیش‌فرض برگشت.');
  };
  refreshLoginBgPreview();""",
            'loginbg-wire')
    # -- 4. Preview fn + row visibility (next to refreshDevTagSwitch) --
    s = rep(s,
            """function refreshDevTagSwitch() {
  /* v2.7: the switch lives in the config settings card and is supervisor-only (item 30). */
  const row = document.getElementById('devTagRow');
  if (row) row.style.display = isSupervisor() ? '' : 'none';
  const sw = document.getElementById('devTagSwitch');
  if (sw) sw.checked = devTagsVisible();
}""",
            """function refreshDevTagSwitch() {
  /* v2.7: the switch lives in the config settings card and is supervisor-only (item 30). */
  const row = document.getElementById('devTagRow');
  if (row) row.style.display = isSupervisor() ? '' : 'none';
  const sw = document.getElementById('devTagSwitch');
  if (sw) sw.checked = devTagsVisible();
  const lbRow = document.getElementById('loginBgRow');
  if (lbRow) lbRow.style.display = isSupervisor() ? '' : 'none'; /* v2.30-LOGINBG (item 16) */
  refreshLoginBgPreview();
}
/* v2.30-LOGINBG (item 16): preview of the supervisor-chosen login background (or the default tile note). */
function refreshLoginBgPreview() {
  const pv = document.getElementById('loginBgPreview');
  const st = document.getElementById('loginBgStatus');
  const has = (typeof stats !== 'undefined' && stats && stats.loginBg);
  if (pv) pv.innerHTML = has ? '<img src="' + stats.loginBg + '" style="max-width:280px;max-height:160px;border-radius:var(--radius);border:1px solid var(--line)">' : '<span class="meta">پیش‌فرض: طرح کاشی‌کاری</span>';
  if (st) st.textContent = has ? 'عکس سفارشی فعال است.' : '';
}""",
            'loginbg-refresh')
    # -- 5. AD form: domain field --
    s = rep(s,
            """    + '<label>آدرس کنترلر دامنه (DC)<input id="adHost" dir="ltr" style="text-align:left" placeholder="مثلاً dc1.shahrdari.local" value="' + esc(st.host || '') + '"></label>'""",
            """    + '<label>آدرس کنترلر دامنه (DC)<input id="adHost" dir="ltr" style="text-align:left" placeholder="مثلاً dc1.shahrdari.local" value="' + esc(st.host || '') + '"></label>'
    + '<label>دامنه (Domain / Realm)<input id="adDomain" dir="ltr" style="text-align:left" placeholder="am.local" value="' + esc(st.domain || 'am.local') + '"></label>' /* v2.30-AD-DOMAIN (item 16) */""",
            'ad-domain-form')
    # -- 6. AD form: Base DN derivation hint --
    s = rep(s,
            """    + '<p class="hint">رمز حساب سرویس در سرور رمزنگاری‌شده (AES-256-GCM با کلید مشتق از رمز سرپرست) ذخیره می‌شود و هرگز به مرورگر برنمی‌گردد.""",
            """    + '<p class="hint">Base DN خالی باشد از روی دامنه ساخته می‌شود (مثلاً am.local ← DC=am,DC=local). دامنه روی صفحه ورود هم نمایش داده می‌شود.</p>' /* v2.30-AD-DOMAIN (item 16) */
    + '<p class="hint">رمز حساب سرویس در سرور رمزنگاری‌شده (AES-256-GCM با کلید مشتق از رمز سرپرست) ذخیره می‌شود و هرگز به مرورگر برنمی‌گردد.""",
            'ad-basedn-hint')
    # -- 7. AD save: send the domain --
    s = rep(s,
            """    host: document.getElementById('adHost').value.trim(),""",
            """    host: document.getElementById('adHost').value.trim(),
    domain: document.getElementById('adDomain').value.trim(), /* v2.30-AD-DOMAIN (item 16) */""",
            'ad-save-domain')
    open(path, 'w', encoding='utf-8').write(s)


def patch_ad(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s,
            '\tHost          string            `json:"host"`\n\tPort          int               `json:"port"`',
            '\tHost          string            `json:"host"`\n\tDomain        string            `json:"domain"` /* v2.30-AD-DOMAIN (item 16): AD domain/realm (default am.local); Base DN derives from it when empty */\n\tPort          int               `json:"port"`',
            'go-ad-domain-field')
    s = rep(s,
            '// adKey derives the encryption key for the service password from the\n// supervisor password hash stored in admin.json.',
            '''// effectiveDomain returns the configured AD domain, defaulting to
// am.local (the organisation's domain). v2.30-AD-DOMAIN (item 16).
func (a adSettings) effectiveDomain() string {
	if d := strings.TrimSpace(a.Domain); d != "" {
		return d
	}
	return "am.local"
}

// adBaseDNFromDomain builds a Base DN from a domain (am.local ->
// DC=am,DC=local). v2.30-AD-DOMAIN (item 16).
func adBaseDNFromDomain(domain string) (string, error) {
	domain = strings.TrimSpace(domain)
	if !adValidHost(domain) {
		return "", fmt.Errorf("bad domain")
	}
	parts := strings.Split(domain, ".")
	var b strings.Builder
	for i, p := range parts {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString("DC=")
		b.WriteString(p)
	}
	return b.String(), nil
}

// normalizeAD fills the defaults: an empty domain becomes am.local and
// an empty Base DN is derived from the domain. Call before validation.
// v2.30-AD-DOMAIN (item 16).
func (a *adSettings) normalizeAD() {
	if strings.TrimSpace(a.Domain) == "" {
		a.Domain = "am.local"
	}
	if strings.TrimSpace(a.BaseDN) == "" {
		if dn, err := adBaseDNFromDomain(a.Domain); err == nil {
			a.BaseDN = dn
		}
	}
}

// adKey derives the encryption key for the service password from the
// supervisor password hash stored in admin.json.''',
            'go-ad-helpers')
    s = rep(s,
            '''func adValidateSettings(st adSettings) error {
	if !adValidHost(st.Host) {
		return fmt.Errorf("bad host")
	}''',
            '''func adValidateSettings(st adSettings) error {
	if !adValidHost(st.Host) {
		return fmt.Errorf("bad host")
	}
	if strings.TrimSpace(st.Domain) != "" && !adValidHost(st.Domain) { /* v2.30-AD-DOMAIN (item 16) */
		return fmt.Errorf("bad domain")
	}''',
            'go-ad-validate-domain')
    s = rep(s,
            '\t\t"baseDN": ad.BaseDN, "bindDN": ad.BindDN, "ouMap": ad.OUMap,',
            '\t\t"domain": ad.effectiveDomain(), /* v2.30-AD-DOMAIN (item 16) */\n\t\t"baseDN": ad.BaseDN, "bindDN": ad.BindDN, "ouMap": ad.OUMap,',
            'go-ad-status-domain')
    s = rep(s,
            '\t\tHost          string            `json:"host"`\n\t\tPort          int               `json:"port"`',
            '\t\tHost          string            `json:"host"`\n\t\tDomain        string            `json:"domain"` /* v2.30-AD-DOMAIN (item 16) */\n\t\tPort          int               `json:"port"`',
            'go-ad-save-domain')
    s = rep(s,
            '''	st := adSettings{
		Enabled: req.Enabled, Host: strings.TrimSpace(req.Host), Port: req.Port,''',
            '''	st := adSettings{
		Enabled: req.Enabled, Host: strings.TrimSpace(req.Host), Port: req.Port, Domain: strings.TrimSpace(req.Domain),''',
            'go-ad-save-construct')
    s = rep(s,
            '''		OUMap: req.OUMap, UpdatedAt: time.Now().Format(time.RFC3339),
	}''',
            '''		OUMap: req.OUMap, UpdatedAt: time.Now().Format(time.RFC3339),
	}
	st.normalizeAD() /* v2.30-AD-DOMAIN (item 16): default domain + derive Base DN when empty */''',
            'go-ad-normalize-call')
    s = rep(s,
            '''	if old.Enabled != st.Enabled || old.Host != st.Host || old.Port != st.Port ||
		old.UseTLS != st.UseTLS || old.StartTLS != st.StartTLS || old.AllowInsecure != st.AllowInsecure ||''',
            '''	if old.Enabled != st.Enabled || old.Host != st.Host || old.Port != st.Port || old.Domain != st.Domain ||
		old.UseTLS != st.UseTLS || old.StartTLS != st.StartTLS || old.AllowInsecure != st.AllowInsecure ||''',
            'go-ad-relock')
    s = rep(s,
            'log.Printf("AD settings saved (enabled=%v host=%s baseDN=%s ouMap=%d)", st.Enabled, st.Host, st.BaseDN, len(st.OUMap))',
            'log.Printf("AD settings saved (enabled=%v host=%s domain=%s baseDN=%s ouMap=%d)", st.Enabled, st.Host, st.Domain, st.BaseDN, len(st.OUMap))',
            'go-ad-log')
    open(path, 'w', encoding='utf-8').write(s)


def patch_main(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s,
            '''	s.mu.RLock()
	v := s.state.Version
	records := len(s.recVer)
	s.mu.RUnlock()''',
            '''	s.mu.RLock()
	v := s.state.Version
	records := len(s.recVer)
	adDomain := s.admin.AD.effectiveDomain() /* v2.30-AD-DOMAIN (item 16): the login page shows it */
	s.mu.RUnlock()''',
            'go-health-domain-read')
    s = rep(s,
            '''	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": v, "appVersion": appVersion, "db": "sqlite", "records": records, "uptimeSec": uptime, "tls": s.tlsEnabled}) /* v2.21-LIVE: appVersion for the client update banner */''',
            '''	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": v, "appVersion": appVersion, "db": "sqlite", "records": records, "uptimeSec": uptime, "tls": s.tlsEnabled, "adDomain": adDomain}) /* v2.21-LIVE: appVersion for the client update banner */''',
            'go-health-domain-field')
    s = rep(s,
            '''func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {''',
            '''// handleLoginBg serves GET /api/login-bg (public — the login page is
// public): the supervisor-chosen login background (stats.loginBg), or
// "" for the built-in tile placeholder. v2.30-LOGINBG (item 16).
func (s *server) handleLoginBg(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	s.mu.RLock()
	bg := ""
	if len(s.state.Stats) > 0 {
		var m map[string]any
		if json.Unmarshal(s.state.Stats, &m) == nil {
			bg, _ = m["loginBg"].(string)
		}
	}
	s.mu.RUnlock()
	writeJSON(w, http.StatusOK, map[string]any{"loginBg": bg})
}

func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {''',
            'go-loginbg-handler')
    s = rep(s,
            '\tmux.HandleFunc("/api/health", s.withCORS(s.handleHealth))',
            '\tmux.HandleFunc("/api/health", s.withCORS(s.handleHealth))\n\tmux.HandleFunc("/api/login-bg", s.withCORS(s.handleLoginBg)) /* v2.30-LOGINBG (item 16): public — the login page decoration */',
            'go-loginbg-route')
    open(path, 'w', encoding='utf-8').write(s)


def patch_roles(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s,
            '''// referenceChangedByNonSup reports the first reference section a
// non-supervisor whole-state POST body changes against the server''',
            '''// reinjectStatsLoginBg copies the server's login background into a
// non-supervisor whole-state POST body (server-wins): only the
// supervisor may change the login page picture. v2.30-LOGINBG.
func reinjectStatsLoginBg(client, server json.RawMessage) json.RawMessage {
	if len(client) == 0 {
		return server
	}
	var m map[string]json.RawMessage
	if err := json.Unmarshal(client, &m); err != nil {
		return server
	}
	var sm map[string]json.RawMessage
	if err := json.Unmarshal(server, &sm); err == nil {
		if bg, ok := sm["loginBg"]; ok {
			m["loginBg"] = bg
		} else {
			delete(m, "loginBg")
		}
	}
	if m == nil {
		m = map[string]json.RawMessage{}
	}
	out, err := json.Marshal(m)
	if err != nil {
		return server
	}
	return out
}

// referenceChangedByNonSup reports the first reference section a
// non-supervisor whole-state POST body changes against the server''',
            'go-reinject-loginbg')
    s = rep(s,
            '''	// v2.24-REFGATE: units live inside stats — reinject the server's
	// units so a non-supervisor whole-state POST cannot rewrite the
	// shared unit list (Bug 1's root cause). Any other stats keys pass
	// through unchanged; an empty client stats keeps the server's.
	if !v.full {
		req.Stats = reinjectStatsUnits(req.Stats, s.state.Stats)
	}''',
            '''	// v2.24-REFGATE: units live inside stats — reinject the server's
	// units so a non-supervisor whole-state POST cannot rewrite the
	// shared unit list (Bug 1's root cause). The login background is
	// supervisor-only too (v2.30-LOGINBG). Any other stats keys pass
	// through unchanged; an empty client stats keeps the server's.
	if !v.full {
		req.Stats = reinjectStatsUnits(req.Stats, s.state.Stats)
		req.Stats = reinjectStatsLoginBg(req.Stats, s.state.Stats) /* v2.30-LOGINBG */
	}''',
            'go-merge-loginbg')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch_template('template-v2.html')
    patch_ad('ad.go')
    patch_main('main.go')
    patch_roles('roles.go')
    print(f'patch_v230_item16 ({MARK}) DONE')
