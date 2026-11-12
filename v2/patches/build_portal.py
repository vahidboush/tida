#!/usr/bin/env python3
"""Build ~/workspace/kb-app/v2/work/portal.html (employee ticket portal).

Single-file page, RTL, formal org look, zero emoji. The Samim @font-face
blocks are copied from the built app HTML so the portal matches the app.
"""
import pathlib

WORK = pathlib.Path('/home/hatch/workspace/kb-app/v2/work')
FONTS = pathlib.Path('/tmp/fontface.txt').read_text(encoding='utf-8')

HTML = """<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>پورتال تیکت کارمندان — پایگاه دانش راهبر سیستم</title>
<style>
__FONTS__
:root { --navy:#1e3a5f; --navy2:#274b7a; --bg:#f4f6f8; --card:#fff; --line:#d8dee6; --txt:#1c2733; --muted:#5b6b7c; --ok:#1e7d4f; --warn:#9a6a00; --accent:#c96a1e; }
* { box-sizing:border-box; }
body { margin:0; font-family:'Samim',Tahoma,sans-serif; background:var(--bg); color:var(--txt); }
header { background:var(--navy); color:#fff; padding:18px 20px; }
header h1 { margin:0; font-size:20px; }
header p { margin:4px 0 0; opacity:.85; font-size:13px; }
main { max-width:760px; margin:0 auto; padding:20px 14px 60px; }
.card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px 18px; margin:14px 0; }
.card h2 { margin:0 0 10px; font-size:17px; color:var(--navy); }
label { display:block; margin:10px 0 4px; font-size:14px; }
input, select, textarea { width:100%; padding:10px 12px; border:1px solid var(--line); border-radius:8px; font-family:inherit; font-size:15px; background:#fff; }
textarea { min-height:110px; resize:vertical; }
button { font-family:inherit; font-size:15px; }
.btn { background:var(--navy); color:#fff; border:0; border-radius:8px; padding:10px 18px; cursor:pointer; }
.btn:hover { background:var(--navy2); }
.btn.ghost { background:#fff; color:var(--navy); border:1px solid var(--navy); }
.btn:disabled { opacity:.55; cursor:default; }
.err { color:#b3261e; min-height:20px; font-size:14px; }
.meta { color:var(--muted); font-size:13px; }
.row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
.badge { display:inline-block; padding:2px 10px; border-radius:20px; font-size:13px; background:#e8edf2; color:var(--navy); }
.badge.open { background:#fff3d6; color:var(--warn); }
.badge.resolved, .badge.closed { background:#dff0e6; color:var(--ok); }
.badge.new { background:#e3eaf4; color:var(--navy); }
.ticket { border:1px solid var(--line); border-radius:10px; padding:12px 14px; margin:10px 0; background:#fff; }
.ticket h3 { margin:0 0 4px; font-size:16px; }
.ticket .msgs { margin:10px 0 0; padding-right:14px; border-right:3px solid var(--line); }
.ticket .msgs p { margin:6px 0; font-size:14px; }
footer { text-align:center; color:var(--muted); font-size:13px; padding:20px; }
footer a { color:var(--navy); }
.hidden { display:none; }
</style>
</head>
<body>
<header>
  <h1>پورتال تیکت کارمندان</h1>
  <p>پایگاه دانش راهبر سیستم — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک</p>
</header>
<main>
  <section class="card" id="loginCard">
    <h2>ورود</h2>
    <p class="meta">با کد ملی و تلفن داخلی خود وارد شوید. فقط تیکت‌های خودتان را می‌بینید؛ به بقیه بخش‌های سامانه دسترسی ندارید.</p>
    <label>کد ملی</label>
    <input id="nid" dir="ltr" style="text-align:left" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="۱۰ رقم">
    <label>تلفن داخلی</label>
    <input id="phone" dir="ltr" style="text-align:left" inputmode="numeric" autocomplete="off" placeholder="مثل ۲۱۰۱">
    <p class="err" id="loginErr"></p>
    <button class="btn" id="loginBtn" type="button">ورود</button>
  </section>

  <section class="card hidden" id="appCard">
    <div class="row" style="justify-content:space-between">
      <h2 style="margin:0">تیکت‌های من — <span id="whoName"></span></h2>
      <button class="btn ghost" id="logoutBtn" type="button">خروج</button>
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn" id="refreshBtn" type="button">به‌روزرسانی</button>
      <span class="meta" id="listMeta"></span>
    </div>
    <div id="ticketList"></div>
  </section>

  <section class="card hidden" id="tasksCard">
    <h2>وظیفه‌های من</h2>
    <p class="meta" id="tasksMeta"></p>
    <div id="taskList"></div>
  </section>

  <section class="card hidden" id="newCard">
    <h2>ثبت تیکت تازه</h2>
    <label>عنوان تیکت</label>
    <input id="tTitle" maxlength="120" placeholder="موضوع مشکل یا درخواست">
    <label>دسته</label>
    <select id="tCat"></select>
    <label>شرح</label>
    <textarea id="tDesc" maxlength="2000" placeholder="مشکل را کامل توضیح دهید"></textarea>
    <p class="err" id="newErr"></p>
    <button class="btn" id="sendBtn" type="button">ثبت تیکت</button>
  </section>
</main>
<footer>
  <p><a id="dlLink" class="hidden" href="#" target="_blank" rel="noopener">دانلود نسخه دسکتاپ (ویندوز)</a></p>
  <p>این پورتال فقط برای ثبت تیکت، پیگیری وضعیت تیکت‌های خودتان و دیدن وظیفه‌های محول‌شده به شماست.</p>
</footer>
<script>
(function(){
  var token = sessionStorage.getItem('kb-portal-token') || '';
  var myName = sessionStorage.getItem('kb-portal-name') || '';
  var cats = [];
  var STATUS = { new:'ثبت شده', open:'در دست بررسی', pending:'در انتظار پاسخ شما', resolved:'حل شده', closed:'بسته شده' };
  var TASK_STATUS = { todo:'برای انجام', doing:'در حال انجام', done:'انجام‌شده' };
  var TASK_PRIO = { low:'کم', medium:'معمولی', high:'زیاد', urgent:'فوری' };
  function $(id){ return document.getElementById(id); }
  function api(path, opts){
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type':'application/json', 'X-Portal-Token': token }, opts.headers || {});
    return fetch(path, opts).then(function(r){ return r.json().then(function(d){ return { status:r.status, body:d }; }); });
  }
  function showApp(){
    $('loginCard').classList.add('hidden');
    $('appCard').classList.remove('hidden');
    $('tasksCard').classList.remove('hidden');
    $('newCard').classList.remove('hidden');
    $('whoName').textContent = myName;
  }
  function showLogin(){
    token = ''; myName = ''; cats = [];
    sessionStorage.removeItem('kb-portal-token'); sessionStorage.removeItem('kb-portal-name');
    $('loginCard').classList.remove('hidden');
    $('appCard').classList.add('hidden');
    $('tasksCard').classList.add('hidden');
    $('newCard').classList.add('hidden');
  }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function fmtDate(ts){
    if (!ts) return '';
    try { return new Date(ts).toLocaleDateString('fa-IR'); } catch(e){ return ''; }
  }
  function renderList(list){
    var box = $('ticketList');
    $('listMeta').textContent = list.length ? list.length + ' تیکت' : 'هنوز تیکتی ثبت نکرده‌اید.';
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = list.map(function(t){
      var msgs = (t.messages || []).map(function(m){
        return '<p><b>' + (m.from === 'requester' ? 'شما' : 'راهبر') + ':</b> ' + esc(m.text) + '</p>';
      }).join('');
      return '<div class="ticket"><h3>' + esc(t.title) + '</h3>' +
        '<div class="row"><span class="badge ' + esc(t.status) + '">' + (STATUS[t.status] || esc(t.status)) + '</span>' +
        '<span class="meta">' + esc(t.code || '') + '</span>' +
        '<span class="meta">' + fmtDate(t.createdAt) + '</span>' +
        (t.assigneeName ? '<span class="meta">مسئول: ' + esc(t.assigneeName) + '</span>' : '') + '</div>' +
        '<div class="msgs">' + msgs + '</div></div>';
    }).join('');
  }
  function loadTickets(){
    api('/api/portal/tickets').then(function(res){
      if (!res.body.ok) { showLogin(); return; }
      renderList(res.body.tickets || []);
    }).catch(function(){ $('listMeta').textContent = 'خطا در بارگذاری؛ دوباره تلاش کنید.'; });
  }
  function renderTasks(list){
    var box = $('taskList');
    $('tasksMeta').textContent = list.length ? list.length + ' وظیفه' : 'وظیفه‌ای به شما محول نشده است.';
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = list.map(function(t){
      var labels = (t.labels || []).map(function(l){ return '<span class="meta">' + esc(l) + '</span>'; }).join(' ');
      return '<div class="ticket"><h3>' + esc(t.title) + '</h3>' +
        '<div class="row"><span class="badge ' + esc(t.status) + '">' + (TASK_STATUS[t.status] || esc(t.status)) + '</span>' +
        '<span class="meta">' + esc(t.projectName || '') + '</span>' +
        '<span class="meta">اولویت: ' + (TASK_PRIO[t.priority] || esc(t.priority || '')) + '</span>' +
        (t.due ? '<span class="meta">مهلت: ' + esc(t.due) + '</span>' : '') + ' ' + labels + '</div></div>';
    }).join('');
  }
  function loadTasks(){
    api('/api/portal/tasks').then(function(res){
      if (!res.body.ok) { return; }
      renderTasks(res.body.tasks || []);
    }).catch(function(){ $('tasksMeta').textContent = 'خطا در بارگذاری وظیفه‌ها؛ دوباره تلاش کنید.'; });
  }
  $('loginBtn').onclick = function(){
    var nid = $('nid').value.trim(), phone = $('phone').value.trim();
    $('loginErr').textContent = '';
    if (nid.length !== 10 || !phone) { $('loginErr').textContent = 'کد ملی ۱۰ رقمی و تلفن داخلی را بنویسید.'; return; }
    $('loginBtn').disabled = true;
    api('/api/portal/login', { method:'POST', body: JSON.stringify({ nationalId:nid, internalPhone:phone }) }).then(function(res){
      $('loginBtn').disabled = false;
      if (!res.body.ok || !res.body.token) { $('loginErr').textContent = res.body.messageFa || 'ورود ناموفق بود.'; return; }
      token = res.body.token; myName = res.body.name || '';
      sessionStorage.setItem('kb-portal-token', token);
      sessionStorage.setItem('kb-portal-name', myName);
      cats = res.body.categories || [];
      $('tCat').innerHTML = '<option value="">— بدون دسته —</option>' + cats.map(function(c){
        return '<option value="' + esc(c.id) + '">' + esc(c.title) + '</option>';
      }).join('');
      showApp(); loadTickets(); loadTasks();
    }).catch(function(){ $('loginBtn').disabled = false; $('loginErr').textContent = 'سرور در دسترس نیست.'; });
  };
  $('logoutBtn').onclick = showLogin;
  $('refreshBtn').onclick = function(){ loadTickets(); loadTasks(); };
  $('sendBtn').onclick = function(){
    var title = $('tTitle').value.trim(), desc = $('tDesc').value.trim(), cat = $('tCat').value;
    $('newErr').textContent = '';
    if (!title || !desc) { $('newErr').textContent = 'عنوان و شرح تیکت را بنویسید.'; return; }
    $('sendBtn').disabled = true;
    api('/api/portal/tickets', { method:'POST', body: JSON.stringify({ title:title, description:desc, categoryId:cat }) }).then(function(res){
      $('sendBtn').disabled = false;
      if (!res.body.ok) { $('newErr').textContent = res.body.messageFa || 'ثبت تیکت ناموفق بود.'; return; }
      $('tTitle').value = ''; $('tDesc').value = ''; $('tCat').value = '';
      loadTickets();
      $('newErr').textContent = '';
      alert('تیکت شما با کد ' + (res.body.ticket.code || '') + ' ثبت شد.');
    }).catch(function(){ $('sendBtn').disabled = false; $('newErr').textContent = 'سرور در دسترس نیست.'; });
  };
  // Desktop download link (served locally by the server, or the Drive link
  // configured by the supervisor; hidden when neither is set).
  fetch('/api/desktop-link').then(function(r){ return r.json(); }).then(function(d){
    var a = $('dlLink');
    if (d && d.ok && (d.local || d.url)) {
      a.href = d.local ? '/download/desktop' : d.url;
      a.classList.remove('hidden');
    }
  }).catch(function(){});
  if (token && myName) { showApp(); loadTickets(); loadTasks(); }
  setInterval(function(){ if (token) { loadTickets(); loadTasks(); } }, 60000);
})();
</script>
</body>
</html>
"""

HTML = HTML.replace('__FONTS__', FONTS)
out = WORK / 'portal.html'
out.write_text(HTML, encoding='utf-8')
print(f'wrote {out} ({len(HTML)} bytes)')
