#!/usr/bin/env python3
# apply_patch_v23_tests.py — v2.3 (Mizito) driver tests:
#  - check-v2.js: MZ battery (Part A MZ1/MZ7/MZ2/MZ3/MZ4/MZ5/MZ6, Part B MZ9/MZ10)
#  - check-regression.js: R12 seed check
#  - check-matrix.js: 'mizito' in VIEWS (60 -> 66)
#  - visual-qa.js: mizito board + task drawer shots (5/5 -> 6/6)
import pathlib

D = pathlib.Path(__file__).parent.parent / 'driver'

def rep(path, old, new, n=1):
    s = path.read_text(encoding='utf-8')
    c = s.count(old)
    assert c == n, f'{path.name}: anchor count {c} (want {n}): {old[:110]!r}'
    path.write_text(s.replace(old, new), encoding='utf-8')
    print(f'  ok [{path.name}]: {old[:70]!r}')

MZ_A = """
  // ================= v2.3: Mizito board (Part A: offline) =================
  // MZ1: seed renders — menu item under users, 3 kanban columns, 8 tasks, KPIs
  const mz1 = await evj(`(function(){
    var menu = document.querySelector('.sidebar-menu [data-view="mizito"]');
    var underUsers = false;
    if (menu) { var items = Array.prototype.slice.call(document.querySelectorAll('.sidebar-menu [data-view]')); var iu = items.findIndex(function(b){ return b.dataset.view === 'users'; }); var im = items.findIndex(function(b){ return b.dataset.view === 'mizito'; }); underUsers = im === iu + 1; }
    showView('mizito');
    var cols = document.querySelectorAll('#mzBoard .mz-col');
    var kpis = (document.getElementById('mzKpis') || {}).textContent || '';
    return JSON.stringify({menu: !!menu, underUsers: underUsers, cols: cols.length, cards: document.querySelectorAll('#mzBoard .mz-card').length, projects: projects.length, tasks: tasks.length, faDigits: /[۰-۹]/.test(kpis)});
  })()`);
  check('MZ1 mizito menu under users; board renders 3 columns / 8 seed tasks; KPIs in Persian digits', mz1.menu && mz1.underUsers && mz1.cols === 3 && mz1.cards === 8 && mz1.projects === 3 && mz1.tasks === 8 && mz1.faDigits, JSON.stringify(mz1));

  // MZ7: client scoping on the pristine seed — op sees only P1 (member),
  // sw sees P1+P2 (task in P1 + member of P2); sw cannot create projects
  const op7 = await loginAs('وحید اصفهانی', '1234', 'op');
  const mz7op = await evj(`(function(){
    var menuBtn = document.querySelector('.sidebar-menu [data-view="mizito"]');
    var vis = menuBtn ? getComputedStyle(menuBtn).display !== 'none' : false;
    showView('mizito');
    return JSON.stringify({level: admin.level, roleId: admin.roleId, menuVis: vis, prjs: scopedProjects().map(function(p){ return p.code; }), tasks: scopedTasks().length, canCreate: canCreateProject()});
  })()`);
  check('MZ7a op (وحید اصفهانی): mizito visible, only P1 in scope (member), 3 tasks, can create projects', mz7op.level === 'op' && mz7op.menuVis && mz7op.prjs.length === 1 && mz7op.prjs[0] === 'PJT-1405-001' && mz7op.tasks === 3 && mz7op.canCreate === true, JSON.stringify(mz7op));
  const sw7 = await loginAs('عبدالله صادقی', '1234', 'op');
  const mz7sw = await evj(`(function(){
    return JSON.stringify({level: admin.level, roleId: admin.roleId, prjs: scopedProjects().map(function(p){ return p.code; }).sort(), tasks: scopedTasks().length, canCreate: canCreateProject()});
  })()`);
  check('MZ7b sw (عبدالله صادقی): P1+P2 in scope (task + member), 5 tasks, cannot create projects', mz7sw.roleId === 'role-sw' && mz7sw.prjs.length === 2 && mz7sw.prjs[0] === 'PJT-1405-001' && mz7sw.prjs[1] === 'PJT-1405-002' && mz7sw.tasks === 5 && mz7sw.canCreate === false, JSON.stringify(mz7sw));

  // MZ2: create a project from the drawer (supervisor)
  const supMz = await loginAs('supervisor', '1234', 'sup');
  check('MZ2a supervisor re-login for mizito writes', supMz.level === 'sup' && supMz.ran, JSON.stringify(supMz));
  const mz2 = await evj(`(function(){
    document.getElementById('mzProjectAddBtn').click();
    return new Promise(function(res){ setTimeout(function(){
      document.getElementById('pName').value = 'پروژه تست میزیتو';
      var m = document.querySelector('#pMembers input[value="U-P002"]'); if (m) m.checked = true;
      var u = document.querySelector('#pUnits input[value="فناوری اطلاعات و ارتباطات"]'); if (u) u.checked = true;
      document.getElementById('projectSaveBtn').click();
      setTimeout(function(){
        var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
        res(JSON.stringify({n: projects.length, code: p ? p.code : '', members: p ? p.memberIds : [], units: p ? p.units : []}));
      }, 900);
    }, 400); });
  })()`);
  check('MZ2 project created from the drawer (code PJT-*-004, member + unit saved)', mz2.n === 4 && /^PJT-\\d{4}-004$/.test(mz2.code) && mz2.members.indexOf('U-P002') >= 0 && mz2.units.indexOf('فناوری اطلاعات و ارتباطات') >= 0, JSON.stringify(mz2));

  // MZ3: create a task from the drawer (Jalali due, priority, label, checklist)
  const mz3 = await evj(`(function(){
    var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
    document.getElementById('mzTaskAddBtn').click();
    return new Promise(function(res){ setTimeout(function(){
      document.getElementById('mzTitle').value = 'وظیفه تست میزیتو';
      document.getElementById('mzProject').value = p.id;
      var asg = document.getElementById('mzAssignee');
      asg.value = 'U-P001'; asg.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('mzDue').value = '۱۴۰۵/۰۹/۲۵';
      document.getElementById('mzPrio').value = 'high';
      var lab = document.querySelector('#mzLabels input[value="فنی"]'); if (lab) lab.checked = true;
      document.getElementById('mzCheckAdd').click();
      var r0 = document.querySelectorAll('#mzChecklist .mz-check-row');
      r0[0].querySelector('input[type="text"]').value = 'مورد یک';
      r0[0].querySelector('input[type="checkbox"]').checked = true;
      document.getElementById('mzCheckAdd').click();
      var rows = document.querySelectorAll('#mzChecklist .mz-check-row');
      rows[1].querySelector('input[type="text"]').value = 'مورد دو';
      document.getElementById('taskSaveBtn').click();
      setTimeout(function(){
        var t = tasks.find(function(x){ return x.title === 'وظیفه تست میزیتو'; });
        res(JSON.stringify({n: tasks.length, code: t ? t.code : '', due: t ? t.due : '', prio: t ? t.priority : '', assignee: t ? t.assigneeId : '', labels: t ? t.labels : [], chk: t ? t.checklist : []}));
      }, 900);
    }, 400); });
  })()`);
  check('MZ3 task created from the drawer (code, Jalali due, priority, label, 2-item checklist with 1 done)', mz3.n === 9 && /^TSK-\\d{4}-009$/.test(mz3.code) && mz3.due === '1405/09/25' && mz3.prio === 'high' && mz3.assignee === 'U-P001' && mz3.labels.indexOf('فنی') >= 0 && mz3.chk.length === 2 && mz3.chk[0].done === true && mz3.chk[1].done === false, JSON.stringify(mz3));

  // MZ4: kanban status button moves the task; list view shows all 9 rows
  const mz4 = await evj(`(function(){
    var t = tasks.find(function(x){ return x.title === 'وظیفه تست میزیتو'; });
    var btn = document.querySelector('[data-mzst="doing"][data-id="' + t.id + '"]');
    if (!btn) return JSON.stringify({found: false});
    btn.click();
    return new Promise(function(res){ setTimeout(function(){
      var t2 = tasks.find(function(x){ return x.id === t.id; });
      var doingCol = document.querySelectorAll('#mzBoard .mz-col')[1];
      var doingCards = doingCol ? doingCol.querySelectorAll('.mz-card').length : -1;
      document.getElementById('mzViewList').click();
      setTimeout(function(){
        var rows = document.querySelectorAll('#mzList tbody > tr').length;
        document.getElementById('mzViewBoard').click();
        res(JSON.stringify({status: t2.status, doingCards: doingCards, listRows: rows}));
      }, 400);
    }, 500); });
  })()`);
  check('MZ4 kanban status button moves the task (todo->doing, 3 in doing); list view shows 9 rows', mz4.status === 'doing' && mz4.doingCards === 3 && mz4.listRows === 9, JSON.stringify(mz4));

  // MZ5: archive hides the project + its task; toggle shows them; unarchive restores
  // (polls the status: the archive write can land a beat after the click;
  // the samples also record whether the projects array object was replaced)
  const mz5 = await evj(`(function(){
    var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
    var btn = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="1"]');
    if (!btn) return JSON.stringify({found: false});
    btn.click();
    return new Promise(function(res){
      var samples = [];
      var i = 0;
      var iv = setInterval(function(){
        var p2 = projects.find(function(x){ return x.id === p.id; });
        samples.push({ms: i * 100, status: p2.status, sameObj: p2 === p, cards: document.querySelectorAll('#mzBoard .mz-card').length});
        i++;
        if (p2.status === 'archived' || i > 30) {
          clearInterval(iv);
          var boardHidden = document.querySelectorAll('#mzBoard .mz-card').length;
          var cb = document.getElementById('mzShowArchived');
          cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
          setTimeout(function(){
            var boardShown = document.querySelectorAll('#mzBoard .mz-card').length;
            var badge = (document.getElementById('mzProjectList') || {}).textContent || '';
            var btn2 = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="0"]');
            if (btn2) btn2.click();
            setTimeout(function(){
              var p3 = projects.find(function(x){ return x.id === p.id; });
              cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true }));
              res(JSON.stringify({samples: samples, boardHidden: boardHidden, boardShown: boardShown, badge: badge.indexOf('بایگانی‌شده') >= 0, unarchived: p3.status}));
            }, 500);
          }, 400);
        }
      }, 100);
    });
  })()`);
  const mz5arch = mz5.samples && mz5.samples.length ? mz5.samples[mz5.samples.length - 1].status : '';
  check('MZ5 archive hides the project + its task (8 cards); toggle shows them with the archived badge (9); unarchive restores', mz5arch === 'archived' && mz5.boardHidden === 8 && mz5.boardShown === 9 && mz5.badge && mz5.unarchived === 'active', JSON.stringify(mz5));

  // MZ6: supervisor edits task labels via the pencil; operators never see it
  const mz6 = await evj(`(function(){
    document.getElementById('mzLabelPencil').click();
    return new Promise(function(res){ setTimeout(function(){
      var ta = document.getElementById('mzLabelText');
      if (!ta) return res(JSON.stringify({dlg: false}));
      ta.value = ta.value + String.fromCharCode(10) + 'تست‌برچسب';
      document.getElementById('mzLabelSave').click();
      setTimeout(function(){
        res(JSON.stringify({has: loadTaskLabels().indexOf('تست‌برچسب') >= 0}));
      }, 400);
    }, 400); });
  })()`);
  check('MZ6 supervisor edits task labels (pencil dialog adds one)', mz6.has === true, JSON.stringify(mz6));
  const op6 = await loginAs('وحید اصفهانی', '1234', 'op');
  const mz6b = await evj(`(function(){ showView('mizito'); return JSON.stringify({pencil: (document.getElementById('mzLabelPencil') || {}).style.display || ''}); })()`);
  check('MZ6b label pencil is hidden for operators (supervisor-only)', mz6b.pencil === 'none', JSON.stringify(mz6b));
"""

MZ_9 = """
    // MZ9: mizito record sync — project + task created in the UI reach the server
    const mz9 = await evj(`(function(){
      document.getElementById('mzProjectAddBtn').click();
      return new Promise(function(res){ setTimeout(function(){
        document.getElementById('pName').value = 'پروژه زنده میزیتو';
        document.getElementById('projectSaveBtn').click();
        setTimeout(function(){
          var p = projects.find(function(x){ return x.name === 'پروژه زنده میزیتو'; });
          if (!p) return res(JSON.stringify({project: false}));
          document.getElementById('mzTaskAddBtn').click();
          setTimeout(function(){
            document.getElementById('mzTitle').value = 'وظیفه زنده میزیتو';
            document.getElementById('mzProject').value = p.id;
            document.getElementById('mzAssignee').value = 'U-P001';
            document.getElementById('taskSaveBtn').click();
            setTimeout(function(){
              var t = tasks.find(function(x){ return x.title === 'وظیفه زنده میزیتو'; });
              res(JSON.stringify({project: p.code, task: t ? t.code : '', taskProject: t ? t.projectId : ''}));
            }, 900);
          }, 400);
        }, 900);
      }, 400); });
    })()`);
    await sleep(3500);
    const mz9rec = await srvCall('/api/records?since=0&token=' + encodeURIComponent(tok));
    const mz9p = (mz9rec.body.records || []).find(function (r) { var d = (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}; return r.collection === 'projects' && d.code === mz9.project; });
    const mz9t = (mz9rec.body.records || []).find(function (r) { var d = (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}; return r.collection === 'tasks' && d.code === mz9.task; });
    check('MZ9 mizito record sync: UI-created project + task reach the server', !!mz9.project && !!mz9.task && !!mz9p && !!mz9t, JSON.stringify({ project: mz9.project, task: mz9.task, p: !!mz9p, t: !!mz9t }));
"""

MZ_10 = """
    // MZ10: task conflict — server wins, conflict bar offers restore (409 path for tasks)
    const mz10task = await evj(`(function(){ var t = tasks.find(function(x){ return x.title === 'وظیفه زنده میزیتو'; }); return JSON.stringify(t || null); })()`);
    const mz10data = mz10task || {}; /*v2.3: evj already returns the parsed object — JSON.parse(mz10task) threw "[object Object]" is not valid JSON and killed the driver right after V13 */
    await srvCall('/api/records', { token: tok, force: true, records: [{ collection: 'tasks', id: mz10data.id, data: Object.assign({}, mz10data, { title: 'سرور-تازه-وظیفه' }), baseVersion: 0 }] });
    await ev(`(function(){
      var t = tasks.find(function(x){ return x.title === 'وظیفه زنده میزیتو'; });
      t.title = 'محلی-کهنه-وظیفه';
      store.save();
      return 'ok';
    })()`);
    await sleep(3500);
    const mz10 = await evj(`(function(){
      var bar = document.getElementById('v2ConflictBar');
      var t = tasks.find(function(x){ return x.id === ${J(mz10data.id)}; });
      return JSON.stringify({bar: !!bar, title: t ? t.title : ''});
    })()`);
    check('MZ10 task conflict: server wins, conflict bar offers restore', mz10.bar && mz10.title === 'سرور-تازه-وظیفه', JSON.stringify(mz10));
"""

R12 = """
  // R12 Mizito seed (v2.3): 3 projects / 8 tasks, kanban renders 5/2/1 + overdue KPI
  const r12 = await evj(`(function(){
    showView('mizito');
    var cols = document.querySelectorAll('#mzBoard .mz-col');
    var kpis = (document.getElementById('mzKpis') || {}).textContent || '';
    return JSON.stringify({projects: projects.length, tasks: tasks.length, cols: cols.length, cards: document.querySelectorAll('#mzBoard .mz-card').length, todo: cols[0] ? cols[0].querySelectorAll('.mz-card').length : -1, doing: cols[1] ? cols[1].querySelectorAll('.mz-card').length : -1, done: cols[2] ? cols[2].querySelectorAll('.mz-card').length : -1, overdue: kpis.indexOf('سررسید گذشته') >= 0});
  })()`);
  check('R12 mizito seed: 3 projects / 8 tasks, kanban 5/2/1 + overdue KPI', r12.projects === 3 && r12.tasks === 8 && r12.cols === 3 && r12.cards === 8 && r12.todo === 5 && r12.doing === 2 && r12.done === 1 && r12.overdue, JSON.stringify(r12));
"""

VISUAL_MZ = """
  // 10. mizito board (supervisor again) + new-task drawer
  const supMz = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(700);
  await shot('13-mizito-board.png');
  await ev(`(function(){ var b=document.getElementById('mzTaskAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const mz = await evj(`(function(){ var d=document.querySelector('.drawer.open, aside.open'); return JSON.stringify({open: !!d, id: d ? d.id : '', cols: document.querySelectorAll('#mzBoard .mz-col').length, cards: document.querySelectorAll('#mzBoard .mz-card').length}); })()`);
  check('visual: mizito board renders 3 columns / 8 cards and the new-task drawer opens', supMz.level === 'sup' && mz.open === true && mz.id === 'taskDrawer' && mz.cols === 3 && mz.cards === 8, JSON.stringify({sup: supMz, mz: mz}));
  await shot('14-mizito-task-drawer.png');
"""

def main():
    v2 = D / 'check-v2.js'
    rep(v2, "  // V3: pagination — 60 tickets -> 25 rows/page", MZ_A + "\n  // V3: pagination — 60 tickets -> 25 rows/page\n  // (re-login as sup first: MZ6b left an op session, and inScopeTicket hides\n  // most tickets from an operator — V3 measures pagination, not scope)\n  await loginAs('supervisor', '1234', 'sup');")
    rep(v2, "    check('V12 record sync: edited user reaches the server', !!uData && uData.lastName === 'همدانی-تست-v2', 'server lastName=' + (uData && uData.lastName));",
        "    check('V12 record sync: edited user reaches the server', !!uData && uData.lastName === 'همدانی-تست-v2', 'server lastName=' + (uData && uData.lastName));" + MZ_9)
    rep(v2, "    check('V13 conflict: server wins, conflict bar offers restore', conf.bar && conf.lastName === 'سرور-تازه', JSON.stringify(conf));",
        "    check('V13 conflict: server wins, conflict bar offers restore', conf.bar && conf.lastName === 'سرور-تازه', JSON.stringify(conf));" + MZ_10)
    rg = D / 'check-regression.js'
    rep(rg, "  check('R11 user-drawer OU/Office/Unit pickers open the full unit list (OU-PICKER-v2.3)', r11ok, JSON.stringify(r11));\n}",
        "  check('R11 user-drawer OU/Office/Unit pickers open the full unit list (OU-PICKER-v2.3)', r11ok, JSON.stringify(r11));" + R12 + "\n}")
    mx = D / 'check-matrix.js'
    rep(mx, "const VIEWS = ['home', 'delivery', 'users', 'tickets', 'servers', 'netequip', 'mytasks', 'trash'];",
        "const VIEWS = ['home', 'delivery', 'users', 'mizito', 'tickets', 'servers', 'netequip', 'mytasks', 'trash']; /*v2.3: Mizito — 60 -> 66 checks*/")
    vs = D / 'visual-qa.js'
    rep(vs, "  check('no console errors during visual run', consoleErrors === 0, 'errors=' + consoleErrors);",
        VISUAL_MZ + "\n  check('no console errors during visual run', consoleErrors === 0, 'errors=' + consoleErrors);")
    print('test patches done')

if __name__ == '__main__':
    main()
