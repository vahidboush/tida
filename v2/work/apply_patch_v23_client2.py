#!/usr/bin/env python3
# apply_patch_v23_client2.py — v2.3 (Mizito) UI: CSS, view section, drawers,
# VIEW_ROLES gate, badge updates. Fail-loud anchors.
import pathlib

WORK = pathlib.Path(__file__).parent
TPL = WORK / 'template-v2.html'

def rep(old, new, n=1):
    s = TPL.read_text(encoding='utf-8')
    c = s.count(old)
    assert c == n, f'anchor count {c} (want {n}): {old[:110]!r}'
    TPL.write_text(s.replace(old, new), encoding='utf-8')
    print(f'  ok: {old[:70]!r}')

# ---- 1. CSS (after the dark .tkt-prio.urgent rule) ----
rep(
    '[data-theme="dark"] .tkt-prio.urgent { background: #4a1f1f; color: #ff9d9d; }',
    """[data-theme="dark"] .tkt-prio.urgent { background: #4a1f1f; color: #ff9d9d; }
/*v2.3: Mizito board */
.mz-board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
.mz-col { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 10px; }
.mz-col h4 { margin: 0 0 8px; font-size: 15px; display: flex; justify-content: space-between; }
.mz-card { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 12px; margin-bottom: 8px; }
.mz-card .mz-t { font-weight: 700; }
.mz-card .meta { font-size: 12px; color: var(--muted); }
.mz-card .mz-acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.mz-check { display: flex; flex-wrap: wrap; gap: 4px 14px; max-height: 180px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 10px; }
.mz-check label { display: inline-flex; gap: 5px; align-items: center; font-size: 13px; }
.mz-check-row { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
.mz-check-row input[type="text"] { flex: 1; }
@media (max-width: 900px) { .mz-board { grid-template-columns: 1fr; } }""")

# ---- 2. view section (before view-tickets) ----
rep(
    '  <section class="view" id="view-tickets">',
    """  <section class="view" id="view-mizito">
    <div class="view-head">
      <h2>میزیتو</h2>
      <div class="snipe-toolbar">
        <button class="btn accent" id="mzProjectAddBtn" type="button">＋ پروژه تازه</button>
        <button class="btn accent" id="mzTaskAddBtn" type="button">＋ وظیفه تازه</button>
      </div>
    </div>
    <p class="hint">برد مدیریت پروژه و وظیفه — مثل میزیتو، ولی کاملاً داخل خود اپ؛ پروژه‌ها و وظیفه‌ها هرگز حذف نمی‌شوند، فقط بایگانی می‌گیرند.</p>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">خلاصه</h3></div>
      <div class="box-body"><div class="kpi-row" id="mzKpis"><p class="meta">در حال بارگذاری…</p></div></div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">جست‌وجو و فیلتر</h3><span><button class="chip on" id="mzViewBoard" type="button">برد</button> <button class="chip" id="mzViewList" type="button">لیست</button></span></div>
      <div class="box-body">
        <div class="toolbar">
          <input type="search" id="mzQ" placeholder="جست‌وجو: عنوان وظیفه، پروژه…">
          <select id="mzProjectSel"></select>
          <select id="mzAssigneeSel"></select>
          <select id="mzPrioSel"></select>
          <select id="mzLabelSel"></select>
          <button type="button" class="icon-btn" id="mzLabelPencil" style="display:none" title="ویرایش برچسب‌ها (سرپرست)"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.848 2.848 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg></button>
          <select id="mzStatusSel"></select>
          <label style="display:inline-flex;gap:6px;align-items:center;margin-inline-start:10px"><input type="checkbox" id="mzShowArchived"> نمایش بایگانی‌شده‌ها</label>
        </div>
      </div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">وظیفه‌ها</h3></div>
      <div class="box-body">
        <div id="mzBoard" class="mz-board"></div>
        <div id="mzList" style="display:none"></div>
      </div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">پروژه‌ها</h3></div>
      <div class="box-body"><div id="mzProjectList"><p class="meta">در حال بارگذاری…</p></div></div>
    </div>
  </section>
  <section class="view" id="view-tickets">""")

# ---- 3. drawers (after ticketDetailDrawer, before serverDetailDrawer) ----
rep(
    """  <div class="drawer-foot">
    <button class="btn accent" id="ticketDetailCloseBtn" type="button">بستن</button>
  </div>
</aside>
<aside id="serverDetailDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="serverDetailTitle">""",
    """  <div class="drawer-foot">
    <button class="btn accent" id="ticketDetailCloseBtn" type="button">بستن</button>
  </div>
</aside>
<aside id="projectDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="projectDrawerTitle">
  <div class="drawer-head">
    <h3 id="projectDrawerTitle">پروژه تازه</h3>
    <div class="drawer-head-actions">
      <button class="drawer-close" id="projectDrawerClose" type="button" title="بستن"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
  </div>
  <div class="drawer-body">
    <div id="projectErr" class="err" role="alert"></div>
    <label>نام پروژه *</label><input id="pName">
    <label>توضیح</label><textarea id="pDesc" rows="2"></textarea>
    <label>اعضا (از کاربران ثبت‌شده اپ)</label>
    <input type="search" id="pMemberQ" placeholder="جست‌وجوی نام…">
    <div id="pMembers" class="mz-check"></div>
    <label>محل / واحد تحت پوشش (خالی یعنی همه واحدها)</label>
    <div id="pUnits" class="mz-check"></div>
    <label>وضعیت</label><select id="pStatus"><option value="active">فعال</option><option value="archived">بایگانی‌شده</option></select>
  </div>
  <div class="drawer-foot">
    <button class="btn accent" id="projectSaveBtn" type="button">ذخیره</button>
    <button class="btn ghost" id="projectCancelBtn" type="button">انصراف</button>
  </div>
</aside>
<aside id="taskDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="taskDrawerTitle">
  <div class="drawer-head">
    <h3 id="taskDrawerTitle">وظیفه تازه</h3>
    <div class="drawer-head-actions">
      <button class="drawer-close" id="taskDrawerClose" type="button" title="بستن"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
  </div>
  <div class="drawer-body">
    <div id="taskErr" class="err" role="alert"></div>
    <label>عنوان وظیفه *</label><input id="mzTitle">
    <label>پروژه</label><select id="mzProject"></select>
    <label>مسئول (از کاربران اپ)</label><select id="mzAssignee"></select>
    <label>مهلت (تاریخ شمسی — مثل ۱۴۰۵/۰۹/۲۰)</label><input id="mzDue" dir="ltr" placeholder="۱۴۰۵/۰۹/۲۰">
    <label>اولویت</label><select id="mzPrio"><option value="low">کم</option><option value="medium" selected>معمولی</option><option value="high">زیاد</option><option value="urgent">فوری</option></select>
    <label>برچسب‌ها</label>
    <div id="mzLabels" class="mz-check"></div>
    <label>وضعیت</label><select id="mzStatus"><option value="todo">برای انجام</option><option value="doing">در حال انجام</option><option value="done">انجام‌شده</option></select>
    <label>توضیح</label><textarea id="mzDesc" rows="2"></textarea>
    <label>چک‌لیست</label>
    <div id="mzChecklist"></div>
    <button class="btn ghost btn-sm" id="mzCheckAdd" type="button">＋ مورد چک‌لیست</button>
  </div>
  <div class="drawer-foot">
    <button class="btn accent" id="taskSaveBtn" type="button">ذخیره</button>
    <button class="btn ghost" id="taskCancelBtn" type="button">انصراف</button>
  </div>
</aside>
<aside id="taskDetailDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="taskDetailTitle">
  <div class="drawer-head">
    <h3 id="taskDetailTitle">وظیفه</h3>
    <div class="drawer-head-actions">
      <button class="drawer-close" id="taskDetailClose" type="button" title="بستن"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
  </div>
  <div class="drawer-body">
    <div id="taskDetailBody"></div>
  </div>
  <div class="drawer-foot">
    <button class="btn accent" id="taskDetailEditBtn" type="button">ویرایش</button>
    <button class="btn danger" id="taskDetailDelBtn" type="button">حذف رکورد اشتباه</button>
    <button class="btn ghost" id="taskDetailCloseBtn" type="button">بستن</button>
  </div>
</aside>
<aside id="serverDetailDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="serverDetailTitle">""")

# ---- 4. VIEW_ROLES gate: mizito visible to sup/mgr/op/net/sw (not employees — portal only) ----
rep(
    "  users: ['role-admin', 'role-sup', 'role-op', 'role-net'],\n  delivdetail:",
    "  users: ['role-admin', 'role-sup', 'role-op', 'role-net'],\n  mizito: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.3: Mizito*/\n  delivdetail:")

# ---- 5. badge updates (showView + renderAll — same two lines) ----
rep(
    "  updateMyTasksBadge();\n  updateTrashBadge();",
    "  updateMyTasksBadge();\n  updateMzBadge(); /*v2.3: Mizito*/\n  updateTrashBadge();", n=2)

print('client patch part 2 done')
