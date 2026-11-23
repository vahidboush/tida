# -*- coding: utf-8 -*-
"""v2.36 — پچ قالب: فیلدهای شناسنامه سامانه (§۱۳).

۲۰ فیلد اکسل کارشناس نرم‌افزار در ۵ گروه، نام‌ها عین اکسل؛ هر فیلد فقط
روی نوع‌هایی که معنا دارد نشان داده می‌شود (نه فقط سامانه).
لنگرمحور + idempotent + fail-loud؛ مارکر: v2.36-SYSID.
اجرا:  python3 patch_v236_tpl_sysid.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'

def rep(path, old, new):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    if t.count(old) != 1:
        raise SystemExit('FAIL %s: anchor count %d != 1: %r' % (path.name, t.count(old), old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1

SYSID_FORM = """      <div class="srv-sec" id="sysidBox"><h4>شناسنامه سامانه</h4>
        <div class="form-grid">
          <h5 style="grid-column:1/-1;margin:6px 0 0">اطلاعات شناسایی پایه</h5>
          <label class="sysid-field">کد شناسایی<input id="sysCode" dir="ltr" style="text-align:left" placeholder="مثلاً SYS-014"></label>
          <label class="sysid-field" data-kinds="system,webserver">نسخه فعلی<input id="sysVersion" dir="ltr" style="text-align:left" placeholder="مثلاً 14.7"></label>
          <label class="sysid-field" data-kinds="system,webserver">دسته‌بندی<select id="sysCategory"></select></label>
          <label class="sysid-field">وضعیت چرخه حیات<select id="sysLifecycle"></select></label>
          <h5 style="grid-column:1/-1;margin:6px 0 0">مشخصات فنی و زیرساخت</h5>
          <label class="sysid-field">معماری<input id="sysArch" placeholder="مثلاً Client-Server"></label>
          <label class="sysid-field" data-kinds="system,webserver">پشته تکنولوژی<input id="sysStack" placeholder="مثلاً .NET + SQL Server"></label>
          <label class="sysid-field" data-kinds="server,system">سیستم‌عامل مقصد<input id="sysOS" placeholder="مثلاً Windows Server 2022"></label>
          <label class="sysid-field">پروتکل‌های ارتباطی<input id="sysProtocols" placeholder="مثلاً HTTPS، LDAP"></label>
          <label class="sysid-field">وابستگی‌ها<input id="sysDeps" placeholder="مثلاً: AD، SQL Server — با کاما جدا کن"></label>
          <h5 style="grid-column:1/-1;margin:6px 0 0">امنیت و دسترسی</h5>
          <label class="sysid-field">روش احراز هویت<select id="sysAuth"></select></label>
          <label class="sysid-field">سطح حساسیت داده<select id="sysSensitivity"></select></label>
          <label class="sysid-field">وضعیت رمزنگاری<select id="sysCrypto"><option value="">— انتخاب —</option><option value="on">فعال</option><option value="off">غیرفعال</option><option value="unknown">نامشخص</option></select></label>
          <h5 style="grid-column:1/-1;margin:6px 0 0">مالکیت و پشتیبانی</h5>
          <label class="sysid-field" data-kinds="system,webserver">توسعه‌دهنده/تامین‌کننده<input id="sysVendor" placeholder="نام شرکت یا تیم"></label>
          <label class="sysid-field">سطح پشتیبانی (SLA)<select id="sysSla"></select></label>
          <h5 style="grid-column:1/-1;margin:6px 0 0">مستندات</h5>
          <label class="sysid-field" data-kinds="system,webserver">لینک مستندات فنی<input id="sysDocTech" dir="ltr" style="text-align:left" placeholder="https://…"></label>
          <label class="sysid-field" data-kinds="system,webserver">لینک راهنمای کاربر<input id="sysDocUser" dir="ltr" style="text-align:left" placeholder="https://…"></label>
        </div>
      </div>
"""

SYSID_HELPERS = """/* نام نمایشی یک مورد از فهرست مرجع شناسنامه — اگر پیدا نشد خود مقدار برمی‌گردد. */
function sysRefName(list, id) {
  const v = String(id || '').trim();
  if (!v) return '';
  const coll = (typeof sysRefLists !== 'undefined' ? sysRefLists : SYSREF_SEED);
  const r = coll.find(x => x.list === list && x.id === v);
  if (r) return r.name;
  const byName = coll.find(x => x.list === list && x.name === v);
  return byName ? byName.name : v;
}
/* گزینه‌های یک سلکت فهرست مرجع شناسنامه. */
function sysRefOptions(list, cur) {
  const items = (typeof sysRefLists !== 'undefined' ? sysRefLists : SYSREF_SEED).filter(x => x.list === list);
  return '<option value="">— انتخاب —</option>' + items.map(x => '<option value="' + esc(x.id) + '"' + (x.id === cur || x.name === cur ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('');
}
/* پرکردن سلکت‌های فهرست مرجع در فرم سرور از sysRefLists. */
function sysidFillSelects() {
  const cur = {};
  ['sysCategory', 'sysLifecycle', 'sysAuth', 'sysSensitivity', 'sysSla'].forEach(id => { const el = document.getElementById(id); if (el) cur[id] = el.value; });
  document.getElementById('sysCategory').innerHTML = sysRefOptions('category', cur.sysCategory);
  document.getElementById('sysLifecycle').innerHTML = sysRefOptions('lifecycle', cur.sysLifecycle);
  document.getElementById('sysAuth').innerHTML = sysRefOptions('auth', cur.sysAuth);
  document.getElementById('sysSensitivity').innerHTML = sysRefOptions('sensitivity', cur.sysSensitivity);
  document.getElementById('sysSla').innerHTML = sysRefOptions('sla', cur.sysSla);
}
/* پرکردن فیلدهای شناسنامه در فرم سرور از رکورد (null = خالی). */
function sysidFill(s) {
  s = s || {};
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
  set('sysCode', s.sysCode); set('sysVersion', s.sysVersion);
  set('sysCategory', s.sysCategory); set('sysLifecycle', s.sysLifecycle);
  set('sysArch', s.sysArch); set('sysStack', s.sysStack); set('sysOS', s.sysOS);
  set('sysProtocols', s.sysProtocols); set('sysDeps', s.sysDeps);
  set('sysAuth', s.sysAuth); set('sysSensitivity', s.sysSensitivity);
  set('sysCrypto', s.sysCrypto); set('sysVendor', s.sysVendor); set('sysSla', s.sysSla);
  set('sysDocTech', s.sysDocTech); set('sysDocUser', s.sysDocUser);
}
/* خواندن فیلدهای شناسنامه از فرم سرور. */
function sysidRead() {
  const v = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
  return { sysCode: v('sysCode'), sysVersion: v('sysVersion'), sysCategory: v('sysCategory'), sysLifecycle: v('sysLifecycle'), sysArch: v('sysArch'), sysStack: v('sysStack'), sysOS: v('sysOS'), sysProtocols: v('sysProtocols'), sysDeps: v('sysDeps'), sysAuth: v('sysAuth'), sysSensitivity: v('sysSensitivity'), sysCrypto: v('sysCrypto'), sysVendor: v('sysVendor'), sysSla: v('sysSla'), sysDocTech: v('sysDocTech'), sysDocUser: v('sysDocUser') };
}
/* نمایش فیلدهای شناسنامه بر حسب نوع رکورد — هر فیلد فقط جایی که معنا دارد. */
function sysidApplyKind(kind) {
  document.querySelectorAll('.sysid-field').forEach(l => {
    const kinds = (l.dataset.kinds || 'server,system,webserver').split(',');
    l.style.display = kinds.indexOf(kind) >= 0 ? '' : 'none';
  });
}
/* آیا شناسنامه نسبت به رکورد قبلی عوض شده؟ (برای «آخرین تاریخ به‌روزرسانی») */
function sysidChanged(a, b) {
  const F = ['sysCode', 'sysVersion', 'sysCategory', 'sysLifecycle', 'sysArch', 'sysStack', 'sysOS', 'sysProtocols', 'sysDeps', 'sysAuth', 'sysSensitivity', 'sysCrypto', 'sysVendor', 'sysSla', 'sysDocTech', 'sysDocUser'];
  return F.some(k => (a[k] || '') !== ((b && b[k]) || ''));
}
/* ردیف‌های شناسنامه در کارت جزئیات سرور/سامانه — فقط فیلدهای پرشده. */
function sysidDetailHtml(s) {
  const rows = [];
  const add = (label, val) => { if (val) rows.push('<dt>' + label + '</dt><dd>' + esc(String(val)) + '</dd>'); };
  add('کد شناسایی', s.sysCode);
  add('نسخه فعلی', s.sysVersion);
  add('دسته‌بندی', sysRefName('category', s.sysCategory));
  add('وضعیت چرخه حیات', sysRefName('lifecycle', s.sysLifecycle));
  add('معماری', s.sysArch);
  add('پشته تکنولوژی', s.sysStack);
  add('سیستم‌عامل مقصد', s.sysOS);
  add('پروتکل‌های ارتباطی', s.sysProtocols);
  add('وابستگی‌ها', s.sysDeps);
  add('روش احراز هویت', sysRefName('auth', s.sysAuth));
  add('سطح حساسیت داده', sysRefName('sensitivity', s.sysSensitivity));
  add('وضعیت رمزنگاری', { on: 'فعال', off: 'غیرفعال', unknown: 'نامشخص' }[s.sysCrypto] || '');
  add('توسعه‌دهنده/تامین‌کننده', s.sysVendor);
  add('سطح پشتیبانی (SLA)', sysRefName('sla', s.sysSla));
  add('لینک مستندات فنی', s.sysDocTech);
  add('لینک راهنمای کاربر', s.sysDocUser);
  if (s.sysUpdatedAt) rows.push('<dt>آخرین به‌روزرسانی</dt><dd>' + esc(fmtJalali(s.sysUpdatedAt)) + '</dd>');
  if (!rows.length) return '';
  return '<div class="srv-sec"><h4>شناسنامه سامانه</h4><dl class="snipe-kv">' + rows.join('') + '</dl></div>';
}
const SYSREF_LIST_FA = { category: 'دسته‌بندی', lifecycle: 'وضعیت چرخه حیات', auth: 'روش احراز هویت', sensitivity: 'سطح حساسیت داده', sla: 'سطح پشتیبانی (SLA)' };
/* رندر مدیر فهرست‌های مرجع شناسنامه در تنظیمات (فقط سرپرست). */
function renderSysRefMgr() {
  const el = document.getElementById('sysRefMgr');
  if (!el) return;
  const fieldOf = { category: 'sysCategory', lifecycle: 'sysLifecycle', auth: 'sysAuth', sensitivity: 'sysSensitivity', sla: 'sysSla' };
  el.innerHTML = Object.keys(SYSREF_LIST_FA).map(list => {
    const items = sysRefLists.filter(x => x.list === list);
    const rows = items.map(r => {
      const inUse = servers.filter(s => (s[fieldOf[list]] || '') === r.id || (s[fieldOf[list]] || '') === r.name).length;
      return '<div class="mgr-row"><div class="mgr-main"><b>' + esc(r.name) + '</b>' + (inUse ? ' <span class="meta">• ' + faNum(inUse) + ' سامانه/سرور</span>' : '') + '</div>'
        + '<div class="mgr-act"><button class="btn ghost btn-sm" data-sredit="' + esc(r.id) + '">ویرایش</button>'
        + '<button class="btn danger btn-sm" data-srdel="' + esc(r.id) + '">حذف</button></div></div>';
    }).join('');
    return '<h5 style="margin:14px 0 4px">' + SYSREF_LIST_FA[list] + ' <button class="btn ghost btn-sm" data-sradd="' + list + '" type="button">＋ مورد تازه</button></h5>' + rows;
  }).join('');
  el.querySelectorAll('[data-sradd]').forEach(b => b.onclick = () => openSysRefEditor('', b.dataset.sradd));
  el.querySelectorAll('[data-sredit]').forEach(b => b.onclick = () => openSysRefEditor(b.dataset.sredit, ''));
  el.querySelectorAll('[data-srdel]').forEach(b => b.onclick = () => {
    if (!supOnly()) return;
    const r = sysRefLists.find(x => x.id === b.dataset.srdel);
    if (!r) return;
    const fieldOf = { category: 'sysCategory', lifecycle: 'sysLifecycle', auth: 'sysAuth', sensitivity: 'sysSensitivity', sla: 'sysSla' };
    const inUse = servers.filter(s => (s[fieldOf[r.list]] || '') === r.id || (s[fieldOf[r.list]] || '') === r.name);
    if (inUse.length) { mgrRefuse('مورد «' + r.name + '» را نمی‌شود حذف کرد؛ ' + faNum(inUse.length) + ' سامانه/سرور دارند: ' + inUse.map(s => s.name || s.id).join('، ')); return; }
    if (!confirm('مورد «' + r.name + '» از فهرست «' + SYSREF_LIST_FA[r.list] + '» حذف شود؟')) return;
    sysRefLists = sysRefLists.filter(x => x.id !== r.id);
    saveColl(KEY_SYSREF, sysRefLists);
    store.save(); renderSysRefMgr(); toast('حذف شد.');
  });
}
/* بازکردن ویرایشگر یک مورد فهرست مرجع شناسنامه (فقط سرپرست). */
function openSysRefEditor(id, list) {
  if (!supOnly()) return;
  const r = id ? sysRefLists.find(x => x.id === id) : null;
  const listName = r ? SYSREF_LIST_FA[r.list] : SYSREF_LIST_FA[list];
  openAdminDlg(id ? 'ویرایش مورد «' + listName + '»' : 'مورد تازه در «' + listName + '»',
    '<label>نام مورد</label><input id="srName" value="' + esc(r ? r.name : '') + '">',
    '<button class="btn" id="srSave">ذخیره</button><button class="btn ghost" id="srCancel">انصراف</button>');
  document.getElementById('srCancel').onclick = closeAdminDlg;
  document.getElementById('srSave').onclick = () => {
    const n = document.getElementById('srName').value.trim();
    if (!n) { toast('نام مورد را بنویس.'); return; }
    if (r) {
      if (sysRefLists.some(x => x.list === r.list && x.name === n && x.id !== r.id)) { toast('این نام در این فهرست تکراری است.'); return; }
      const old = r.name; r.name = n;
      logRefChange('فهرست مرجع «' + listName + '»', old, n);
    } else {
      if (sysRefLists.some(x => x.list === list && x.name === n)) { toast('این نام در این فهرست تکراری است.'); return; }
      sysRefLists.push(normalizeSysRefList({ id: 'sr-' + list + '-' + Date.now().toString(36), list: list, name: n }));
      logRefChange('فهرست مرجع «' + listName + '»', null, n);
    }
    saveColl(KEY_SYSREF, sysRefLists);
    store.save(); closeAdminDlg(); renderSysRefMgr(); toast('ذخیره شد.');
  };
}
"""

def main():
    n = 0
    # ---- فرم سرور: بخش شناسنامه (بعد از راهنمای ترافیک، پیش از یادداشت) ----
    n += rep(T,
        "      <p class=\"hint traffic-field\">حجم ترافیک وبسایت از بیرون دیده نمی‌شود؛ مقدار را از آمار خود وب‌سرور (صفحه وضعیت، لاگ دسترسی یا ایجنت روی سرور) بگیر و اینجا ثبت کن.</p>",
        "      <p class=\"hint traffic-field\">حجم ترافیک وبسایت از بیرون دیده نمی‌شود؛ مقدار را از آمار خود وب‌سرور (صفحه وضعیت، لاگ دسترسی یا ایجنت روی سرور) بگیر و اینجا ثبت کن.</p>\n" + SYSID_FORM.rstrip('\n'))
    # ---- normalizeServer: ۱۷ فیلد تازه ----
    n += rep(T,
        "  s.contractEnd = s.contractEnd || ''; /* v2.21-SSL */",
        "  s.contractEnd = s.contractEnd || ''; /* v2.21-SSL */\n"
        "  s.sysCode = s.sysCode || ''; s.sysVersion = s.sysVersion || ''; s.sysCategory = s.sysCategory || ''; s.sysLifecycle = s.sysLifecycle || ''; /* v2.36-SYSID: شناسنامه سامانه — نام فیلدها عین اکسل کارشناس نرم‌افزار */\n"
        "  s.sysArch = s.sysArch || ''; s.sysStack = s.sysStack || ''; s.sysOS = s.sysOS || ''; s.sysProtocols = s.sysProtocols || ''; s.sysDeps = s.sysDeps || ''; /* v2.36-SYSID */\n"
        "  s.sysAuth = s.sysAuth || ''; s.sysSensitivity = s.sysSensitivity || ''; s.sysCrypto = ['on', 'off', 'unknown'].indexOf(s.sysCrypto) >= 0 ? s.sysCrypto : ''; s.sysVendor = s.sysVendor || ''; s.sysSla = s.sysSla || ''; /* v2.36-SYSID */\n"
        "  s.sysDocTech = s.sysDocTech || ''; s.sysDocUser = s.sysDocUser || ''; s.sysUpdatedAt = s.sysUpdatedAt || ''; /* v2.36-SYSID: آخرین تاریخ به‌روزرسانی — خودکار */")
    # ---- هلپرها (پیش از openServerForm) ----
    n += rep(T,
        "// بازکردن فرم سرور.\n// Opens the server form.\nfunction openServerForm(id) {",
        SYSID_HELPERS + "// بازکردن فرم سرور.\n// Opens the server form.\nfunction openServerForm(id) {")
    # ---- resetServerForm: پرکردن سلکت‌ها + خالی‌کردن + نوع پیش‌فرض ----
    n += rep(T,
        "  document.getElementById('sLinkedServerRow').style.display = 'none';\n}",
        "  sysidFillSelects(); sysidFill(null); sysidApplyKind('server'); /* v2.36-SYSID */\n"
        "  document.getElementById('sLinkedServerRow').style.display = 'none';\n}")
    n += rep(T,
        "    document.querySelectorAll('.traffic-field').forEach(l => l.style.display = (ev.target.value === 'webserver') ? '' : 'none'); /* v2.22-TRAFFIC */\n  };",
        "    document.querySelectorAll('.traffic-field').forEach(l => l.style.display = (ev.target.value === 'webserver') ? '' : 'none'); /* v2.22-TRAFFIC */\n"
        "    sysidApplyKind(ev.target.value); /* v2.36-SYSID */\n  };")
    # ---- openServerForm: پرکردن شناسنامه از رکورد ----
    n += rep(T,
        "    document.getElementById('sTrafficSource').value = s.trafficSource || ''; document.getElementById('sTrafficNote').value = s.trafficNote || ''; /* v2.22-TRAFFIC */",
        "    document.getElementById('sTrafficSource').value = s.trafficSource || ''; document.getElementById('sTrafficNote').value = s.trafficNote || ''; /* v2.22-TRAFFIC */\n"
        "    sysidFillSelects(); sysidFill(s); sysidApplyKind(s.kind); /* v2.36-SYSID */")
    # ---- saveServerDraft: خواندن شناسنامه + مهر به‌روزرسانی ----
    n += rep(T,
        "  rec.accesses = srvCollectRows('accesses');",
        "  const _sysid = sysidRead();\n"
        "  const _sysidChanged = sysidChanged(_sysid, s); /* v2.36-SYSID: پیش از Object.assign — normalizeServer رکورد اصلی را درجا عوض می‌کند، پس مقایسه باید پیش از رونویسی باشد */\n"
        "  Object.assign(rec, _sysid); /* v2.36-SYSID */\n"
        "  if (_sysidChanged) rec.sysUpdatedAt = new Date().toISOString().slice(0, 10); /* v2.36-SYSID: آخرین تاریخ به‌روزرسانی فقط وقتی شناسنامه عوض شده */\n"
        "  rec.accesses = srvCollectRows('accesses');")
    n += rep(T,
        "  rec.retired = document.getElementById('sRetired').checked; /*VISUAL-FIX-v2.1: un-retire from the form */",
        "  rec.retired = document.getElementById('sRetired').checked; /*VISUAL-FIX-v2.1: un-retire from the form */\n"
        "  if (sysRefName('lifecycle', rec.sysLifecycle) === 'خارج از سرویس') rec.retired = true; /* v2.36-SYSID: چرخه حیات «خارج از سرویس» = همان تیک خارج از سرویس */")
    # ---- کارت جزئیات: بخش شناسنامه بعد از </dl> ----
    n += rep(T,
        "    + '</dl>'\n    + '<div class=\"srv-sec\"><h4>دسترسی‌های این سرور</h4>'",
        "    + '</dl>'\n    + sysidDetailHtml(s) /* v2.36-SYSID */\n    + '<div class=\"srv-sec\"><h4>دسترسی‌های این سرور</h4>'")
    # ---- تنظیمات: کارت + بخش + رجیستر در renderSettingsManagers ----
    n += rep(T,
        "<!--v2.28-NETEQ-TYPES-MGR-->",
        "<!--v2.28-NETEQ-TYPES-MGR-->\n"
        "  <button type=\"button\" class=\"set-card\" data-setsec=\"sysref\" onclick=\"showSettingsSection('sysref')\"><svg class=\"icn\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"/><polyline points=\"14 2 14 8 20 8\"/><line x1=\"16\" y1=\"13\" x2=\"8\" y2=\"13\"/><line x1=\"16\" y1=\"17\" x2=\"8\" y2=\"17\"/></svg><span class=\"set-tx\"><b>شناسنامه سامانه</b><span class=\"set-d\">فهرست‌های مرجع شناسنامه: دسته‌بندی، چرخه حیات، احراز هویت، حساسیت و SLA</span></span></button> <!--v2.36-SYSID-->")
    n += rep(T,
        "  <div class=\"set-sec admin-sec\" data-setsec=\"tags\">",
        "  <div class=\"set-sec admin-sec\" data-setsec=\"sysref\">\n"
        "    <button class=\"btn ghost btn-sm set-back\" type=\"button\" onclick=\"showSettingsSection('')\">← بازگشت به کارت‌ها</button>\n"
        "    <h4 style=\"margin:12px 0 2px\">فهرست‌های مرجع شناسنامه سامانه</h4>\n"
        "    <p class=\"hint\">دسته‌بندی، چرخه حیات، روش احراز هویت، سطح حساسیت داده و سطح پشتیبانی سامانه‌ها؛ مورد تازه اضافه کن یا نام را عوض کن. رکوردها شناسه مورد را ذخیره می‌کنند، پس تغییر نام روی همه سامانه‌ها اعمال می‌شود. حذف موردی که سامانه‌ای دارد، رد می‌شود.</p>\n"
        "    <div id=\"sysRefMgr\"></div>\n"
        "  </div>\n"
        "  <div class=\"set-sec admin-sec\" data-setsec=\"tags\">")
    n += rep(T,
        "  renderNetEqTypesMgr();",
        "  renderNetEqTypesMgr();\n  renderSysRefMgr(); /* v2.36-SYSID */")
    print('patch_v236_tpl_sysid: %d OK' % n)
    return 0

if __name__ == '__main__':
    sys.exit(main())
