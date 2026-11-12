#!/usr/bin/env python3
# apply_patch_v23_client3.py — v2.3 (Mizito) client JS block, inserted after
# saveTicket(). Fail-loud anchor.
import pathlib

WORK = pathlib.Path(__file__).parent
TPL = WORK / 'template-v2.html'

JS = """
/*v2.3: Mizito — internal project & task board (Mizito-like, inside the app) */
const MZ_TASK_STATUS_FA = { todo: 'برای انجام', doing: 'در حال انجام', done: 'انجام‌شده' };
const DEFAULT_TASK_LABELS = ['فنی', 'اداری', 'مالی', 'پیگیری'];
let mzViewMode = 'board';
let mzProjectFilter = '';
let mzShowArchived = false;
let mzEditingProjectId = null;
let mzEditingTaskId = null;
let mzDetailTaskId = null;

function loadTaskLabels() {
  const l = (stats && Array.isArray(stats.taskLabels)) ? stats.taskLabels.filter(x => typeof x === 'string' && x.trim()) : [];
  return l.length ? l : DEFAULT_TASK_LABELS.slice();
}
function saveTaskLabels(labels) { stats.taskLabels = labels; store.save(); }
function projectById(id) { return projects.find(p => p.id === id) || null; }
function taskById(id) { return tasks.find(t => t.id === id) || null; }
function userById(id) { return users.find(u => u.id === id) || null; }
function myUserId() {
  const n = (admin.username || '').trim();
  if (!n) return '';
  const u = users.find(u => userFullName(u) === n);
  return u ? u.id : '';
}
function projectMemberNames(p) {
  return (p.memberIds || []).map(id => { const u = userById(id); return u ? userFullName(u) : ''; }).filter(Boolean);
}
function inScopeProject(p) {
  if (admin.levelRank(admin.level) >= 2) return true;
  const me = myUserId();
  if (me && (p.memberIds || []).indexOf(me) >= 0) return true;
  if (me && tasks.some(t => t.projectId === p.id && t.assigneeId && t.assigneeId === me)) return true;
  if ((admin.roleId || '') === 'role-sw') return false;
  return inScopeVals(p.units || []);
}
function inScopeTask(t) {
  if (admin.levelRank(admin.level) >= 2) return true;
  const me = myUserId();
  if (me && t.assigneeId && t.assigneeId === me) return true;
  const p = projectById(t.projectId);
  return p ? inScopeProject(p) : false;
}
function scopedProjects() { return projects.filter(inScopeProject); }
function scopedTasks() { return tasks.filter(inScopeTask); }
function canCreateProject() {
  if (admin.levelRank(admin.level) >= 2) return true;
  const rid = admin.roleId || '';
  return rid === 'role-op' || rid === 'role-net';
}
function canEditProject(p) {
  if (admin.levelRank(admin.level) >= 2) return true;
  if (!canCreateProject()) return false;
  return inScopeProject(p);
}
function canEditTask(t) {
  if (admin.levelRank(admin.level) >= 2) return true;
  const rid = admin.roleId || '';
  if (rid === 'role-sw') return !!(t.assigneeId && t.assigneeId === myUserId());
  return inScopeTask(t);
}
function projectHist(p, text) { p.history = p.history || []; p.history.unshift({ ts: new Date().toISOString(), actor: getActor(), text: text }); p.history = p.history.slice(0, 100); p.updatedAt = new Date().toISOString(); }
function taskHist(t, text) { t.history = t.history || []; t.history.unshift({ ts: new Date().toISOString(), actor: getActor(), text: text }); t.history = t.history.slice(0, 100); t.updatedAt = new Date().toISOString(); }
function mzCodeNext(prefix, arr) {
  const y = _jalDigits(todayJalaliStr().slice(0, 4)); /*v2.3: todayJalaliStr is Persian-digit — the year must be Latin or the counter regex never matches the Latin seed codes and every code comes out PJT-۱۴۰۵-001 */
  let n = 1;
  arr.forEach(x => { const m = (x.code || '').match(new RegExp('^' + prefix + '-' + y + '-(\\\\d+)$')); if (m) n = Math.max(n, parseInt(m[1], 10) + 1); });
  return prefix + '-' + y + '-' + String(n).padStart(3, '0');
}
function mzDueState(t) {
  if (!t.due || t.status === 'done') return '';
  const today = todayJalaliStr();
  if (t.due < today) return 'overdue';
  if (t.due === today) return 'today';
  return '';
}
function mzFilteredTasks() {
  const q = (document.getElementById('mzQ').value || '').trim();
  const prj = mzProjectFilter || document.getElementById('mzProjectSel').value;
  const asg = document.getElementById('mzAssigneeSel').value;
  const prio = document.getElementById('mzPrioSel').value;
  const lab = document.getElementById('mzLabelSel').value;
  const st = document.getElementById('mzStatusSel').value;
  const showArch = document.getElementById('mzShowArchived').checked;
  let list = scopedTasks();
  if (!showArch) list = list.filter(t => { const p = projectById(t.projectId); return !p || p.status !== 'archived'; });
  if (prj) list = list.filter(t => t.projectId === prj);
  if (asg) list = list.filter(t => t.assigneeId === asg);
  if (prio) list = list.filter(t => t.priority === prio);
  if (lab) list = list.filter(t => (t.labels || []).indexOf(lab) >= 0);
  if (st) list = list.filter(t => t.status === st);
  if (q) list = list.filter(t => ((t.title || '') + ' ' + (t.desc || '') + ' ' + (t.code || '')).indexOf(q) >= 0);
  list.sort((a, b) => {
    const da = a.due || '9999/99/99', db = b.due || '9999/99/99';
    if (da !== db) return da < db ? -1 : 1;
    return (b.createdAt || '') < (a.createdAt || '') ? -1 : 1;
  });
  return list;
}
function renderMizito() {
  renderMzKpis(); renderMzFilters(); renderMzBoard(); renderMzList(); renderMzProjects(); updateMzBadge();
}
function renderMzKpis() {
  const el = document.getElementById('mzKpis');
  if (!el) return;
  const prjs = scopedProjects().filter(p => p.status !== 'archived');
  const tsks = scopedTasks().filter(t => { const p = projectById(t.projectId); return !p || p.status !== 'archived'; });
  const open = tsks.filter(t => t.status !== 'done');
  const done = tsks.filter(t => t.status === 'done');
  const overdue = open.filter(t => mzDueState(t) === 'overdue');
  el.innerHTML = '<div class="kpi"><div class="k-n">' + faNum(prjs.length) + '</div><div class="k-l">پروژه فعال</div></div>'
    + '<div class="kpi"><div class="k-n">' + faNum(open.length) + '</div><div class="k-l">وظیفه باز</div></div>'
    + '<div class="kpi"><div class="k-n">' + faNum(done.length) + '</div><div class="k-l">انجام‌شده</div></div>'
    + '<div class="kpi"><div class="k-n' + (overdue.length ? ' bad' : '') + '">' + faNum(overdue.length) + '</div><div class="k-l">سررسید گذشته</div></div>';
}
function renderMzFilters() {
  const prjs = scopedProjects();
  const sel = document.getElementById('mzProjectSel');
  const cur = mzProjectFilter || sel.value;
  sel.innerHTML = '<option value="">همه پروژه‌ها</option>' + prjs.map(p => '<option value="' + p.id + '"' + (cur === p.id ? ' selected' : '') + '>' + esc(p.name) + (p.status === 'archived' ? ' (بایگانی‌شده)' : '') + '</option>').join('');
  mzProjectFilter = sel.value;
  const asgSel = document.getElementById('mzAssigneeSel');
  const asgIds = [];
  scopedTasks().forEach(t => { if (t.assigneeId && asgIds.indexOf(t.assigneeId) < 0) asgIds.push(t.assigneeId); });
  const asgCur = asgSel.value;
  asgSel.innerHTML = '<option value="">همه مسئول‌ها</option>' + asgIds.map(id => { const u = userById(id); return u ? '<option value="' + id + '"' + (asgCur === id ? ' selected' : '') + '>' + esc(userFullName(u)) + '</option>' : ''; }).join('');
  const prioSel = document.getElementById('mzPrioSel');
  const prioCur = prioSel.value;
  prioSel.innerHTML = '<option value="">همه اولویت‌ها</option>' + ['low', 'medium', 'high', 'urgent'].map(k => '<option value="' + k + '"' + (prioCur === k ? ' selected' : '') + '>' + TICKET_PRIO_FA[k] + '</option>').join('');
  const labSel = document.getElementById('mzLabelSel');
  const labCur = labSel.value;
  labSel.innerHTML = '<option value="">همه برچسب‌ها</option>' + loadTaskLabels().map(l => '<option value="' + esc(l) + '"' + (labCur === l ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
  const stSel = document.getElementById('mzStatusSel');
  const stCur = stSel.value;
  stSel.innerHTML = '<option value="">همه وضعیت‌ها</option>' + ['todo', 'doing', 'done'].map(k => '<option value="' + k + '"' + (stCur === k ? ' selected' : '') + '>' + MZ_TASK_STATUS_FA[k] + '</option>').join('');
  document.getElementById('mzShowArchived').checked = mzShowArchived;
  document.getElementById('mzLabelPencil').style.display = pencilIsSup() ? '' : 'none';
  sel.onchange = () => { mzProjectFilter = sel.value; renderMizito(); };
  asgSel.onchange = () => renderMizito();
  prioSel.onchange = () => renderMizito();
  labSel.onchange = () => renderMizito();
  stSel.onchange = () => renderMizito();
  document.getElementById('mzShowArchived').onchange = (e) => { mzShowArchived = e.target.checked; renderMizito(); };
}
function mzTaskCard(t) {
  const p = projectById(t.projectId);
  const asg = userById(t.assigneeId);
  const dueSt = mzDueState(t);
  const doneChecks = (t.checklist || []).filter(c => c.done).length;
  const totalChecks = (t.checklist || []).length;
  let acts = '';
  if (canEditTask(t)) {
    if (t.status === 'todo') acts += '<button type="button" class="btn btn-sm" data-mzst="doing" data-id="' + t.id + '">شروع</button>';
    if (t.status === 'doing') acts += '<button type="button" class="btn btn-sm" data-mzst="todo" data-id="' + t.id + '">برگردان</button><button type="button" class="btn btn-sm accent" data-mzst="done" data-id="' + t.id + '">تمام شد</button>';
    if (t.status === 'done') acts += '<button type="button" class="btn btn-sm" data-mzst="todo" data-id="' + t.id + '">بازگشایی</button>';
  }
  return '<div class="mz-card"><div class="mz-t"><a href="javascript:void(0)" class="ticket-link" data-mztask="' + t.id + '">' + esc(t.title) + '</a></div>'
    + '<div class="meta">' + esc(t.code || '') + ' • ' + esc(p ? p.name : '—') + '</div>'
    + '<div class="meta">مسئول: ' + esc(asg ? userFullName(asg) : '—') + '</div>'
    + '<div class="meta">مهلت: ' + (t.due ? faNum(t.due) + (dueSt === 'overdue' ? ' <span class="tkt-prio urgent">سررسید گذشته</span>' : dueSt === 'today' ? ' <span class="tkt-prio high">امروز</span>' : '') : '—') + '</div>'
    + (totalChecks ? '<div class="meta">چک‌لیست: ' + faNum(doneChecks) + ' از ' + faNum(totalChecks) + '</div>' : '')
    + ((t.labels || []).length ? '<div class="meta">برچسب: ' + esc(t.labels.join('، ')) + '</div>' : '')
    + '<div><span class="tkt-prio ' + t.priority + '">' + TICKET_PRIO_FA[t.priority] + '</span></div>'
    + (acts ? '<div class="mz-acts">' + acts + '</div>' : '')
    + '</div>';
}
function bindMzCardEvents(root) {
  root.querySelectorAll('[data-mztask]').forEach(a => a.onclick = () => openTaskDetail(a.dataset.mztask));
  root.querySelectorAll('[data-mzst]').forEach(b => b.onclick = () => { const t = taskById(b.dataset.id); if (t) mzSetTaskStatus(t, b.dataset.mzst); });
}
function renderMzBoard() {
  const board = document.getElementById('mzBoard');
  const listEl = document.getElementById('mzList');
  board.style.display = mzViewMode === 'board' ? '' : 'none';
  listEl.style.display = mzViewMode === 'list' ? '' : 'none';
  document.getElementById('mzViewBoard').classList.toggle('on', mzViewMode === 'board');
  document.getElementById('mzViewList').classList.toggle('on', mzViewMode === 'list');
  if (mzViewMode !== 'board') return;
  const list = mzFilteredTasks();
  board.innerHTML = ['todo', 'doing', 'done'].map(st => {
    const col = list.filter(t => t.status === st);
    return '<div class="mz-col"><h4>' + MZ_TASK_STATUS_FA[st] + ' <span class="meta">(' + faNum(col.length) + ')</span></h4>'
      + (col.length ? col.map(mzTaskCard).join('') : '<p class="meta">موردی نیست.</p>') + '</div>';
  }).join('');
  bindMzCardEvents(board);
}
function renderMzList() {
  const listEl = document.getElementById('mzList');
  if (mzViewMode !== 'list') return;
  const list = mzFilteredTasks();
  listEl.innerHTML = list.length ? '<table class="snipe-mini"><thead><tr><th>کد</th><th>عنوان</th><th>پروژه</th><th>مسئول</th><th>مهلت</th><th>اولویت</th><th>وضعیت</th></tr></thead><tbody>'
    + list.map(t => {
        const p = projectById(t.projectId); const asg = userById(t.assigneeId); const dueSt = mzDueState(t);
        return '<tr><td>' + esc(t.code || '') + '</td><td><a href="javascript:void(0)" class="ticket-link" data-mztask="' + t.id + '">' + esc(t.title) + '</a></td><td>' + esc(p ? p.name : '—') + '</td><td>' + esc(asg ? userFullName(asg) : '—') + '</td><td>' + (t.due ? faNum(t.due) + (dueSt === 'overdue' ? ' <span class="tkt-prio urgent">سررسید گذشته</span>' : '') : '—') + '</td><td><span class="tkt-prio ' + t.priority + '">' + TICKET_PRIO_FA[t.priority] + '</span></td><td>' + MZ_TASK_STATUS_FA[t.status] + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="meta">وظیفه‌ای با این فیلتر نیست.</p>';
  bindMzCardEvents(listEl);
}
function renderMzProjects() {
  const el = document.getElementById('mzProjectList');
  if (!el) return;
  const prjs = scopedProjects().filter(p => mzShowArchived || p.status !== 'archived');
  if (!prjs.length) { el.innerHTML = '<p class="meta">پروژه‌ای نیست. با «پروژه تازه» بساز.</p>'; return; }
  el.innerHTML = prjs.map(p => {
    const tsks = scopedTasks().filter(t => t.projectId === p.id);
    const open = tsks.filter(t => t.status !== 'done').length;
    const done = tsks.length - open;
    let acts = '';
    if (canEditProject(p)) {
      acts += '<button type="button" class="btn btn-sm" data-mzpedit="' + p.id + '">ویرایش</button>';
      acts += p.status === 'archived'
        ? '<button type="button" class="btn btn-sm" data-mzparch="' + p.id + '" data-arch="0">خروج از بایگانی</button>'
        : '<button type="button" class="btn btn-sm" data-mzparch="' + p.id + '" data-arch="1">بایگانی</button>';
    }
    if (canCreateProject() || ((admin.roleId || '') === 'role-sw' && inScopeProject(p))) acts += '<button type="button" class="btn btn-sm" data-mzptask="' + p.id + '">＋ وظیفه تازه</button>';
    if (pencilIsSup()) acts += '<button type="button" class="btn btn-sm danger" data-mzpdel="' + p.id + '">حذف رکورد اشتباه</button>';
    return '<div class="mz-card"><div class="mz-t">' + esc(p.name) + ' <span class="meta">(' + esc(p.code || '') + ')</span>' + (p.status === 'archived' ? ' <span class="srv-badge unknown">بایگانی‌شده</span>' : '') + '</div>'
      + (p.desc ? '<div class="meta">' + esc(p.desc) + '</div>' : '')
      + '<div class="meta">محل / واحد: ' + esc((p.units || []).join('، ') || 'همه واحدها') + '</div>'
      + '<div class="meta">اعضا: ' + esc(projectMemberNames(p).join('، ') || '—') + '</div>'
      + '<div class="meta">وظیفه‌ها: ' + faNum(tsks.length) + ' (باز ' + faNum(open) + ' • انجام‌شده ' + faNum(done) + ')</div>'
      + (acts ? '<div class="mz-acts">' + acts + '</div>' : '')
      + '</div>';
  }).join('');
  el.querySelectorAll('[data-mzpedit]').forEach(b => b.onclick = () => openProjectDrawer(b.dataset.mzpedit));
  el.querySelectorAll('[data-mzptask]').forEach(b => b.onclick = () => openTaskDrawer(null, b.dataset.mzptask));
  el.querySelectorAll('[data-mzparch]').forEach(b => b.onclick = () => { const p = projectById(b.dataset.mzparch); if (p) mzArchiveProject(p, b.dataset.arch === '1'); });
  el.querySelectorAll('[data-mzpdel]').forEach(b => b.onclick = () => { const p = projectById(b.dataset.mzpdel); if (p) mzDeleteProject(p); });
}
function updateMzBadge() {
  const b = document.getElementById('mizitoBadge');
  if (!b) return;
  const me = myUserId();
  const n = me ? tasks.filter(t => t.assigneeId === me && t.status !== 'done' && inScopeTask(t)).length : 0;
  b.style.display = n ? '' : 'none';
  b.textContent = faNum(n);
}
function mzSetTaskStatus(t, st) {
  if (!canEditTask(t)) { toast('این وظیفه را نمی‌توانی تغییر بدهی.'); return; }
  requireAdmin('تغییر وضعیت وظیفه', () => {
    const prev = MZ_TASK_STATUS_FA[t.status];
    t.status = st;
    taskHist(t, 'وضعیت از «' + prev + '» به «' + MZ_TASK_STATUS_FA[st] + '» تغییر کرد');
    logChange('edit', 'task', 'وظیفه ' + (t.code || '') + ' «' + t.title + '»', 'وضعیت: ' + MZ_TASK_STATUS_FA[st], { recordId: t.id });
    store.save(); renderMizito(); if (mzDetailTaskId === t.id) renderTaskDetail(); updateMzBadge();
    toast('وضعیت وظیفه شد «' + MZ_TASK_STATUS_FA[st] + '».');
  }, 'op');
}
function mzToggleCheck(t, i) {
  if (!canEditTask(t)) { toast('این وظیفه را نمی‌توانی تغییر بدهی.'); return; }
  requireAdmin('چک‌لیست وظیفه', () => {
    const c = (t.checklist || [])[i];
    if (!c) return;
    c.done = !c.done;
    taskHist(t, 'چک‌لیست «' + c.text + '» ' + (c.done ? 'انجام شد' : 'به انجام‌نشده برگشت'));
    logChange('edit', 'task', 'وظیفه ' + (t.code || '') + ' «' + t.title + '»', 'چک‌لیست: ' + c.text + ' → ' + (c.done ? 'انجام شد' : 'انجام‌نشده'), { recordId: t.id });
    store.save(); renderMizito(); renderTaskDetail();
  }, 'op');
}
function renderMzMemberPicker(selectedIds) {
  const box = document.getElementById('pMembers');
  const q = (document.getElementById('pMemberQ').value || '').trim();
  const list = users.filter(u => !q || userFullName(u).indexOf(q) >= 0);
  box.innerHTML = list.map(u => '<label><input type="checkbox" value="' + u.id + '"' + ((selectedIds || []).indexOf(u.id) >= 0 ? ' checked' : '') + '> ' + esc(userFullName(u)) + '</label>').join('') || '<p class="meta">کاربری نیست.</p>';
}
function renderMzUnitPicker(selectedUnits) {
  const box = document.getElementById('pUnits');
  box.innerHTML = allUnits().map(n => '<label><input type="checkbox" value="' + esc(n) + '"' + ((selectedUnits || []).indexOf(n) >= 0 ? ' checked' : '') + '> ' + esc(n) + '</label>').join('');
}
function openProjectDrawer(id) {
  const p = id ? projectById(id) : null;
  if (id && !p) return;
  if (!p && !canCreateProject()) { toast('ایجاد پروژه فقط با سرپرست و راهبرهاست.'); return; }
  if (p && !canEditProject(p)) { toast('این پروژه در پوشش تو نیست.'); return; }
  mzEditingProjectId = p ? p.id : null;
  document.getElementById('projectDrawerTitle').textContent = p ? 'ویرایش پروژه' : 'پروژه تازه';
  document.getElementById('projectErr').textContent = '';
  document.getElementById('pName').value = p ? p.name : '';
  document.getElementById('pDesc').value = p ? p.desc : '';
  document.getElementById('pStatus').value = p ? p.status : 'active';
  document.getElementById('pMemberQ').value = '';
  renderMzMemberPicker(p ? p.memberIds : []);
  renderMzUnitPicker(p ? p.units : []);
  openDrawer('projectDrawer');
}
function saveProject() {
  const err = document.getElementById('projectErr');
  const name = document.getElementById('pName').value.trim();
  if (!name) { err.textContent = 'نام پروژه را بنویس.'; return; }
  const memberIds = Array.from(document.querySelectorAll('#pMembers input:checked')).map(x => x.value);
  const units = Array.from(document.querySelectorAll('#pUnits input:checked')).map(x => x.value);
  const desc = document.getElementById('pDesc').value.trim();
  const status = document.getElementById('pStatus').value;
  requireAdmin('ذخیره پروژه', () => {
    let p = mzEditingProjectId ? projectById(mzEditingProjectId) : null;
    if (p) {
      const before = p.name;
      p.name = name; p.desc = desc; p.memberIds = memberIds; p.units = units;
      if (p.status !== status) { p.status = status; if (status === 'archived') p.archivedAt = new Date().toISOString(); else delete p.archivedAt; }
      projectHist(p, 'ویرایش شد' + (before !== name ? ' • نام از «' + before + '» به «' + name + '» تغییر کرد' : ''));
      logChange('edit', 'project', 'پروژه ' + (p.code || '') + ' «' + name + '»', 'ویرایش شد', { recordId: p.id });
    } else {
      p = normalizeProject({ id: 'PJT' + Date.now().toString(36) + Math.floor(Math.random() * 1000), code: mzCodeNext('PJT', projects), name: name, desc: desc, memberIds: memberIds, units: units, status: status, createdBy: getActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] });
      projectHist(p, 'ایجاد شد');
      projects.push(p);
      logChange('add', 'project', 'پروژه ' + p.code + ' «' + name + '»', 'ایجاد شد', { recordId: p.id });
    }
    store.save(); closeDrawers(); renderMizito(); toast('پروژه ذخیره شد.');
  }, 'op');
}
function renderMzChecklistEditor(items) {
  const box = document.getElementById('mzChecklist');
  box.innerHTML = (items || []).map((c, i) => '<div class="mz-check-row"><input type="checkbox" data-mzchk="' + i + '"' + (c.done ? ' checked' : '') + '><input type="text" value="' + esc(c.text) + '" placeholder="مورد چک‌لیست"><button type="button" class="btn ghost btn-sm" data-mzchkdel="' + i + '">✕</button></div>').join('');
  box.querySelectorAll('[data-mzchkdel]').forEach(b => b.onclick = () => {
    const cur = mzReadChecklistEditor();
    cur.splice(parseInt(b.dataset.mzchkdel, 10), 1);
    renderMzChecklistEditor(cur);
  });
}
function mzReadChecklistEditor() {
  const out = [];
  document.querySelectorAll('#mzChecklist .mz-check-row').forEach(r => {
    const text = (r.querySelector('input[type="text"]').value || '').trim();
    if (!text) return;
    out.push({ text: text, done: r.querySelector('input[type="checkbox"]').checked });
  });
  return out;
}
function openTaskDrawer(id, presetProjectId) {
  const t = id ? taskById(id) : null;
  if (id && !t) return;
  if (t && !canEditTask(t)) { toast('این وظیفه را نمی‌توانی ویرایش کنی.'); return; }
  const prjs = scopedProjects().filter(p => p.status !== 'archived' || (t && t.projectId === p.id));
  if (!prjs.length) { toast('اول یک پروژه بساز.'); return; }
  mzEditingTaskId = t ? t.id : null;
  document.getElementById('taskDrawerTitle').textContent = t ? 'ویرایش وظیفه' : 'وظیفه تازه';
  document.getElementById('taskErr').textContent = '';
  document.getElementById('mzTitle').value = t ? t.title : '';
  document.getElementById('mzDesc').value = t ? t.desc : '';
  document.getElementById('mzDue').value = t && t.due ? faNum(t.due) : '';
  document.getElementById('mzPrio').value = t ? t.priority : 'medium';
  document.getElementById('mzStatus').value = t ? t.status : 'todo';
  const prjSel = document.getElementById('mzProject');
  prjSel.innerHTML = prjs.map(p => '<option value="' + p.id + '"' + ((t ? t.projectId : presetProjectId) === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
  const asgSel = document.getElementById('mzAssignee');
  asgSel.innerHTML = '<option value="">— انتخاب —</option>' + users.map(u => '<option value="' + u.id + '"' + (t && t.assigneeId === u.id ? ' selected' : '') + '>' + esc(userFullName(u)) + '</option>').join('');
  attachPersonPicker(asgSel);
  const labBox = document.getElementById('mzLabels');
  labBox.innerHTML = loadTaskLabels().map(l => '<label><input type="checkbox" value="' + esc(l) + '"' + (t && (t.labels || []).indexOf(l) >= 0 ? ' checked' : '') + '> ' + esc(l) + '</label>').join('');
  renderMzChecklistEditor(t ? t.checklist : []);
  openDrawer('taskDrawer');
}
function saveTask() {
  const err = document.getElementById('taskErr');
  const title = document.getElementById('mzTitle').value.trim();
  if (!title) { err.textContent = 'عنوان وظیفه را بنویس.'; return; }
  const projectId = document.getElementById('mzProject').value;
  if (!projectId) { err.textContent = 'پروژه را انتخاب کن.'; return; }
  const assigneeId = document.getElementById('mzAssignee').value;
  const dueRaw = document.getElementById('mzDue').value.trim();
  let due = '';
  if (dueRaw) {
    const pd = parseJalali(dueRaw);
    if (!pd) { err.textContent = 'مهلت درست نیست؛ مثل ۱۴۰۵/۰۹/۲۰ بنویس.'; return; }
    due = pd.jy + '/' + String(pd.jm).padStart(2, '0') + '/' + String(pd.jd).padStart(2, '0'); /*v2.3: parseJalali returns {jy,jm,jd}, not {y,m,d} */
  }
  const labels = Array.from(document.querySelectorAll('#mzLabels input:checked')).map(x => x.value);
  const checklist = mzReadChecklistEditor();
  const priority = document.getElementById('mzPrio').value;
  const status = document.getElementById('mzStatus').value;
  const desc = document.getElementById('mzDesc').value.trim();
  if (admin.roleId === 'role-sw' && assigneeId && assigneeId !== myUserId()) { err.textContent = 'کارشناس نرم‌افزار فقط می‌تواند وظیفه را به خودش بدهد.'; return; }
  requireAdmin('ذخیره وظیفه', () => {
    let t = mzEditingTaskId ? taskById(mzEditingTaskId) : null;
    if (t) {
      const prevStatus = t.status, prevAssignee = t.assigneeId;
      t.title = title; t.projectId = projectId; t.assigneeId = assigneeId; t.due = due; t.priority = priority; t.labels = labels; t.checklist = checklist; t.desc = desc;
      if (prevStatus !== status) taskHist(t, 'وضعیت از «' + MZ_TASK_STATUS_FA[prevStatus] + '» به «' + MZ_TASK_STATUS_FA[status] + '» تغییر کرد');
      if (prevAssignee !== assigneeId) taskHist(t, 'مسئول از «' + (userById(prevAssignee) ? userFullName(userById(prevAssignee)) : '—') + '» به «' + (userById(assigneeId) ? userFullName(userById(assigneeId)) : '—') + '» تغییر کرد');
      t.status = status;
      taskHist(t, 'ویرایش شد');
      logChange('edit', 'task', 'وظیفه ' + (t.code || '') + ' «' + title + '»', 'ویرایش شد • وضعیت: ' + MZ_TASK_STATUS_FA[status], { recordId: t.id });
    } else {
      t = normalizeTask({ id: 'TSK' + Date.now().toString(36) + Math.floor(Math.random() * 1000), code: mzCodeNext('TSK', tasks), projectId: projectId, title: title, desc: desc, assigneeId: assigneeId, due: due, priority: priority, labels: labels, checklist: checklist, status: status, createdBy: getActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] });
      taskHist(t, 'ایجاد شد');
      tasks.push(t);
      logChange('add', 'task', 'وظیفه ' + t.code + ' «' + title + '»', 'ایجاد شد', { recordId: t.id });
    }
    store.save(); closeDrawers(); renderMizito(); updateMzBadge(); toast('وظیفه ذخیره شد.');
  }, 'op');
}
function openTaskDetail(id) {
  const t = taskById(id);
  if (!t) return;
  if (!inScopeTask(t)) { toast('این وظیفه در پوشش تو نیست.'); return; }
  mzDetailTaskId = id;
  renderTaskDetail();
  openDrawer('taskDetailDrawer');
}
function renderTaskDetail() {
  const t = taskById(mzDetailTaskId);
  const body = document.getElementById('taskDetailBody');
  if (!t || !body) return;
  const p = projectById(t.projectId);
  const asg = userById(t.assigneeId);
  const dueSt = mzDueState(t);
  const doneChecks = (t.checklist || []).filter(c => c.done).length;
  const recHist = recordHistory('task', t.id, t.title);
  document.getElementById('taskDetailTitle').textContent = t.title;
  body.innerHTML = '<div class="srv-sec"><div class="rowline"><span class="meta">کد:</span><b>' + esc(t.code || '') + '</b> <span class="tkt-prio ' + t.priority + '">' + TICKET_PRIO_FA[t.priority] + '</span> <span class="srv-badge ' + (t.status === 'done' ? 'up' : t.status === 'doing' ? 'unknown' : 'down') + '">' + MZ_TASK_STATUS_FA[t.status] + '</span></div>'
    + '<div class="rowline"><span class="meta">پروژه:</span><b>' + esc(p ? p.name : '—') + '</b></div>'
    + '<div class="rowline"><span class="meta">مسئول:</span><b>' + esc(asg ? userFullName(asg) : '—') + '</b></div>'
    + '<div class="rowline"><span class="meta">مهلت:</span><b>' + (t.due ? faNum(t.due) + (dueSt === 'overdue' ? ' <span class="tkt-prio urgent">سررسید گذشته</span>' : dueSt === 'today' ? ' <span class="tkt-prio high">امروز</span>' : '') : '—') + '</b></div>'
    + ((t.labels || []).length ? '<div class="rowline"><span class="meta">برچسب:</span>' + esc(t.labels.join('، ')) + '</div>' : '')
    + (t.desc ? '<div class="rowline"><span class="meta">توضیح:</span>' + esc(t.desc) + '</div>' : '')
    + '<div class="rowline"><span class="meta">سازنده:</span>' + esc(t.createdBy || '—') + ' <span class="meta">• ' + esc(fmtJalaliDT(t.createdAt)) + '</span></div></div>'
    + '<div class="srv-sec"><h4>چک‌لیست (' + faNum(doneChecks) + ' از ' + faNum((t.checklist || []).length) + ')</h4>'
    + ((t.checklist || []).length ? (t.checklist || []).map((c, i) => '<label class="arow"><input type="checkbox" data-mzchk="' + i + '"' + (c.done ? ' checked' : '') + (canEditTask(t) ? '' : ' disabled') + '><span>' + esc(c.text) + '</span></label>').join('') : '<p class="meta">چک‌لیستی ندارد.</p>') + '</div>'
    + '<div class="srv-sec"><h4>تغییر وضعیت</h4><div class="rowline">'
    + (canEditTask(t) ? ['todo', 'doing', 'done'].map(st => '<button type="button" class="btn btn-sm' + (t.status === st ? ' accent' : '') + '" data-mzst2="' + st + '">' + MZ_TASK_STATUS_FA[st] + '</button>').join('') : '<p class="meta">تغییر وضعیت با تو نیست.</p>') + '</div></div>'
    + '<div class="srv-sec"><h4>تاریخچه تغییر</h4>'
    + ((t.history || []).length || recHist.length ? '<table class="table"><thead><tr><th>زمان</th><th>عامل</th><th>شرح</th></tr></thead><tbody>'
      + (t.history || []).map(h => '<tr><td>' + esc(fmtJalaliDT(h.ts)) + '</td><td>' + esc(h.actor || '—') + '</td><td>' + esc(h.text || '') + '</td></tr>').join('')
      + recHist.map(h => '<tr><td>' + esc(fmtJalaliDT(h.ts)) + '</td><td>' + esc(h.actor || '—') + '</td><td>' + esc(h.summary || '') + '</td></tr>').join('') + '</tbody></table>' : '<p class="meta">تاریخی نیست.</p>') + '</div>';
  body.querySelectorAll('[data-mzchk]').forEach(cb => cb.onchange = () => mzToggleCheck(t, parseInt(cb.dataset.mzchk, 10)));
  body.querySelectorAll('[data-mzst2]').forEach(b => b.onclick = () => mzSetTaskStatus(t, b.dataset.mzst2));
  const editBtn = document.getElementById('taskDetailEditBtn');
  editBtn.style.display = canEditTask(t) ? '' : 'none';
  editBtn.onclick = () => { closeDrawers(); openTaskDrawer(t.id); };
  const delBtn = document.getElementById('taskDetailDelBtn');
  delBtn.style.display = pencilIsSup() ? '' : 'none';
  delBtn.onclick = () => mzDeleteTask(t);
}
function mzArchiveProject(p, arch) {
  if (!canEditProject(p)) { toast('این پروژه در پوشش تو نیست.'); return; }
  requireAdmin(arch ? 'بایگانی پروژه' : 'خروج پروژه از بایگانی', () => {
    p.status = arch ? 'archived' : 'active';
    if (arch) p.archivedAt = new Date().toISOString(); else delete p.archivedAt;
    projectHist(p, arch ? 'بایگانی شد' : 'از بایگانی بیرون آمد');
    logChange('edit', 'project', 'پروژه ' + (p.code || '') + ' «' + p.name + '»', arch ? 'بایگانی شد' : 'از بایگانی بیرون آمد', { recordId: p.id });
    store.save(); renderMizito(); toast(arch ? 'پروژه بایگانی شد.' : 'پروژه از بایگانی بیرون آمد.');
  }, 'op');
}
function mzDeleteProject(p) {
  if (!pencilIsSup()) { toast('حذف فقط با سرپرست است.'); return; }
  deleteMistaken('project', p, p.name, () => {
    projects = projects.filter(x => x.id !== p.id);
    store.save(); renderMizito(); toast('پروژه به سطل بازیافت رفت.');
  });
}
function mzDeleteTask(t) {
  if (!pencilIsSup()) { toast('حذف فقط با سرپرست است.'); return; }
  deleteMistaken('task', t, t.title, () => {
    tasks = tasks.filter(x => x.id !== t.id);
    mzDetailTaskId = null;
    store.save(); closeDrawers(); renderMizito(); updateMzBadge(); toast('وظیفه به سطل بازیافت رفت.');
  });
}
function openLabelEditor() {
  requireAdmin('ویرایش برچسب‌ها', () => {
    const labels = loadTaskLabels();
    openAdminDlg('ویرایش برچسب‌های وظیفه',
      '<label>برچسب‌ها (هر برچسب در یک خط)</label><textarea id="mzLabelText" rows="6">' + esc(labels.join('\\n')) + '</textarea>',
      '<button class="btn" id="mzLabelSave">ذخیره</button><button class="btn ghost" id="mzLabelCancel">انصراف</button>');
    document.getElementById('mzLabelCancel').onclick = closeAdminDlg;
    document.getElementById('mzLabelSave').onclick = () => {
      const before = loadTaskLabels().join('، ');
      const next = document.getElementById('mzLabelText').value.split('\\n').map(s => s.trim()).filter(Boolean);
      const uniq = next.filter((v, i) => next.indexOf(v) === i);
      if (!uniq.length) { toast('دست‌کم یک برچسب بماند.'); return; }
      saveTaskLabels(uniq);
      logRefChange('برچسب‌های وظیفه', before, uniq.join('، '));
      store.save(); closeAdminDlg(); renderMizito(); toast('برچسب‌ها ذخیره شد.');
    };
  }, 'sup');
}
document.getElementById('mzProjectAddBtn').onclick = () => requireAdmin('پروژه تازه', () => openProjectDrawer(null), 'op');
document.getElementById('mzTaskAddBtn').onclick = () => requireAdmin('وظیفه تازه', () => openTaskDrawer(null, null), 'op');
document.getElementById('mzViewBoard').onclick = () => { mzViewMode = 'board'; renderMizito(); };
document.getElementById('mzViewList').onclick = () => { mzViewMode = 'list'; renderMizito(); };
document.getElementById('mzQ').oninput = () => renderMizito();
document.getElementById('mzLabelPencil').onclick = openLabelEditor;
document.getElementById('pMemberQ').oninput = () => renderMzMemberPicker(Array.from(document.querySelectorAll('#pMembers input:checked')).map(x => x.value));
document.getElementById('projectDrawerClose').onclick = closeDrawers;
document.getElementById('projectCancelBtn').onclick = closeDrawers;
document.getElementById('projectSaveBtn').onclick = saveProject;
document.getElementById('taskDrawerClose').onclick = closeDrawers;
document.getElementById('taskCancelBtn').onclick = closeDrawers;
document.getElementById('taskSaveBtn').onclick = saveTask;
document.getElementById('mzCheckAdd').onclick = () => { /*v2.3: append a row directly — round-tripping through mzReadChecklistEditor would drop the still-empty last row, so a second click added nothing */
  const box = document.getElementById('mzChecklist');
  const row = document.createElement('div');
  row.className = 'mz-check-row';
  row.innerHTML = '<input type="checkbox"><input type="text" value="" placeholder="مورد چک‌لیست"><button type="button" class="btn ghost btn-sm">✕</button>';
  row.querySelector('button').onclick = () => row.remove();
  box.appendChild(row);
  row.querySelector('input[type="text"]').focus();
};
document.getElementById('taskDetailClose').onclick = closeDrawers;
document.getElementById('taskDetailCloseBtn').onclick = closeDrawers;

"""

def main():
    s = TPL.read_text(encoding='utf-8')
    old = """  showTicketMsg('تیکت ' + t.code + ' ثبت شد.');
  toast('تیکت ثبت شد.');
}
function showTicketMsg(m) {"""
    c = s.count(old)
    assert c == 1, f'anchor count {c}'
    TPL.write_text(s.replace(old, "  showTicketMsg('تیکت ' + t.code + ' ثبت شد.');\n  toast('تیکت ثبت شد.');\n}\n" + JS + "function showTicketMsg(m) {"), encoding='utf-8')
    print('client patch part 3 done')

if __name__ == '__main__':
    main()
