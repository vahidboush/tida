// Smoke test 2 (independent) — UNIFIED-v1 delivered HTML.
// Usage (from ~/workspace/kb-app/electron):
//   DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./node_modules/.bin/electron smoke2.js --no-sandbox
// Read-only against the delivered file: fresh profile, no delivered file is modified.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const SIZE = W + 'x' + H;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/unified-v1/smoke2';
const SHOTS = OUT + '/shots';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/your_files/payegeh-danesh-app/پایگاه دانش راهبر سیستم شهرداری اراک UNIFIED-v1.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile');
const LOG = OUT + '/smoke2-console.log';
const JSON_OUT = OUT + '/smoke2-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0;
const consoleErrs = [];
const downloads = [];
const results = { size: SIZE, passes: 0, failures: 0, consoleErrors: [], downloads: [], flows: {}, measures: [] };
const check = (name, ok, extra) => {
  results.flows[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(300);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function measure(view) {
  const m = await evj(`(function(){ return JSON.stringify({ view: '${view}', theme: document.documentElement.getAttribute('data-theme') || 'light', hOverflow: document.documentElement.scrollWidth - window.innerWidth, vOverflow: document.documentElement.scrollHeight - window.innerHeight, textLen: (document.body.innerText || '').length, consoleErrs: window.__ce || 0 }); })()`);
  results.measures.push(m);
  log('MEASURE ' + JSON.stringify(m));
  return m;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  const dlg = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
}

async function run() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    if (level >= 2) { const m = String(msg).slice(0, 300); consoleErrs.push(m); log('CONSOLE-ERR: ' + m); }
  });
  win.webContents.on('render-process-gone', (e, d) => { consoleErrs.push('render-process-gone: ' + JSON.stringify(d)); log('RENDER-GONE ' + JSON.stringify(d)); });
  win.webContents.session.on('will-download', (e, item) => {
    downloads.push(item.getFilename());
    log('DOWNLOAD (cancelled, recorded): ' + item.getFilename());
    e.preventDefault();
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){
    window.confirm = () => true;
    window.alert = () => {};
    window.print = function(){ window.__printed = (window.__printed||0) + 1; };
    window.__ce = 0;
    return 'ok'; })()`);
  await sleep(500);

  // ============ FLOW 1: boot + supervisor setup (adaptive) ============
  const boot = await evj(`(function(){ return JSON.stringify({title: document.title, hasSup: (typeof admin!=='undefined') ? admin.hasSup() : false, supUser: (typeof admin!=='undefined') ? admin.supUsername : '', bodyLen: (document.body.innerText||'').length, hasImportBtn: !!document.getElementById('delivImportBtn')}); })()`);
  let PW = '1234';
  let setupDone = false;
  if (boot.hasImportBtn) {
    await ev(`(function(){ document.getElementById('delivImportBtn').click(); return 'ok'; })()`);
    await sleep(700);
  }
  const setupState = await evj(`(function(){
    var pw2 = document.getElementById('adminPw2');
    var dlg = document.getElementById('adminDlg');
    var visible = !!pw2 && dlg && (dlg.open === true || (dlg.style && dlg.style.display !== 'none'));
    return JSON.stringify({setupVisible: visible, level: admin.level});
  })()`);
  if (setupState.setupVisible) {
    await ev(`(function(){ document.getElementById('adminPw').value='SupPass123'; document.getElementById('adminPw2').value='SupPass123'; document.getElementById('adminOk').click(); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var b=document.getElementById('adminCodeDone'); if(b) b.click(); return 'ok'; })()`);
    await sleep(400);
    await ev(`(function(){ var b=document.getElementById('adminIntroDone'); if(b) b.click(); return 'ok'; })()`);
    await sleep(400);
    const after = await evj(`(function(){ return JSON.stringify({level: admin.level, hasSup: admin.hasSup()}); })()`);
    setupDone = after.level === 'sup' && after.hasSup === true;
    PW = 'SupPass123';
  } else {
    setupDone = boot.hasSup === true && boot.supUser === 'supervisor';
  }
  check('F1 boot + supervisor setup/seed', boot.bodyLen > 1000 && setupDone, JSON.stringify({ boot, setupVisible: setupState.setupVisible, setupDone }));
  await shot('01-boot.png');

  // ============ FLOW 2: supervisor login ============
  const sup = await loginAs('supervisor', PW, 'sup');
  check('F2 supervisor login', sup.level === 'sup' && sup.ran === true, JSON.stringify(sup));

  // dark theme
  const theme = await evj(`(function(){ if ((document.documentElement.getAttribute('data-theme')||'') !== 'dark') { var b=document.getElementById('themeBtn'); if (b) b.click(); } return new Promise(res => setTimeout(() => res(JSON.stringify({theme: document.documentElement.getAttribute('data-theme')})) , 400)); })()`);
  log('THEME ' + JSON.stringify(theme));

  // ============ FLOW 3: home dashboard ============
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(700);
  const home = await evj(`(function(){ var t=document.body.innerText||''; return JSON.stringify({hasTicket: t.indexOf('تیکت')>=0, hasServer: t.indexOf('سرور')>=0, hasUser: t.indexOf('کاربر')>=0, hasAsset: t.indexOf('دارایی')>=0, hasAttention: t.indexOf('نیازمند توجه')>=0}); })()`);
  const mHome = await measure('home');
  await shot('02-home.png');
  check('F3 home dashboard live', home.hasTicket && home.hasServer && home.hasUser && home.hasAsset && mHome.hOverflow === 0, JSON.stringify(home) + ' hOverflow=' + mHome.hOverflow);

  // ============ FLOW 4: users list + detail ============
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(700);
  const uCount = await evj(`(function(){ return JSON.stringify({users: users.length, rows: (document.querySelectorAll('#userList tr').length || document.querySelectorAll('#userList [data-uid]').length)}); })()`);
  const mUsers = await measure('users');
  await shot('03-users.png');
  const u0 = await evj(`(function(){ var u = users[0]; openUserDetail(u.id); return JSON.stringify({id: u.id, name: u.firstName + ' ' + u.lastName}); })()`);
  await sleep(700);
  const uDetail = await evj(`(function(){ var t=document.body.innerText||''; return JSON.stringify({showsName: t.indexOf(${J(u0.name)})>=0}); })()`);
  const mUDetail = await measure('userdetail');
  await shot('04-userdetail.png');
  check('F4 users list (100) + open user detail', uCount.users === 100 && uDetail.showsName && mUsers.hOverflow === 0 && mUDetail.hOverflow === 0, JSON.stringify({ uCount, uDetail, hOv: [mUsers.hOverflow, mUDetail.hOverflow] }));

  // ============ FLOW 5: deliveries + detail ============
  await ev(`(function(){ try{closeDrawers();}catch(e){} showView('delivery'); return 'ok'; })()`);
  await sleep(700);
  const dCount = await evj(`(function(){ return JSON.stringify({deliveries: deliveries.length, items: deliveries.reduce((a,d)=>a+(d.items||[]).length,0)}); })()`);
  const mDel = await measure('delivery');
  await shot('05-delivery.png');
  const d0 = await evj(`(function(){ var d = deliveries[0]; openDelivDetail(d.id); return JSON.stringify({id: d.id, to: (d.recipientName||'') + ' ' + (d.recipientFamily||'')}); })()`);
  await sleep(700);
  const dDetail = await evj(`(function(){ var t=document.body.innerText||''; return JSON.stringify({showsTo: t.indexOf(${J(d0.to.trim())})>=0}); })()`);
  const mDDetail = await measure('delivdetail');
  await shot('06-delivdetail.png');
  check('F5 deliveries (30/133) + open delivery detail', dCount.deliveries === 30 && dCount.items === 133 && dDetail.showsTo && mDel.hOverflow === 0 && mDDetail.hOverflow === 0, JSON.stringify({ dCount, dDetail, hOv: [mDel.hOverflow, mDDetail.hOverflow] }));

  // ============ FLOW 6: new ticket (RR) + conversation ============
  await ev(`(function(){ try{closeDrawers();}catch(e){} showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  const mTick = await measure('tickets');
  await shot('07-tickets.png');
  const rrInfo = await evj(`(function(){
    const rq = scopedUsers().find(u => u.unit === 'منطقه ۱');
    const d = deliveries.find(x => inScopeDeliv(x) && (x.items||[]).some(i => i.itemId));
    const assetOpt = d ? d.id + '|' + d.items.find(i => i.itemId).itemId : '';
    return JSON.stringify({rqId: rq ? rq.id : '', assetOpt});
  })()`);
  const t1 = await evj(`(function(){
    document.getElementById('ticketAddBtn').click();
    return new Promise(res => setTimeout(() => {
      document.getElementById('tTitle').value = 'تست دود دوم — پرینتر واحد منطقه ۱';
      document.getElementById('tDesc').value = 'تست مستقل دود دوم؛ پرینتر چاپ نمی‌کند.';
      document.getElementById('tCategory').value = 'tc-hw';
      document.getElementById('tRequester').value = ${J(rrInfo.rqId)};
      document.getElementById('tAsset').value = ${J(rrInfo.assetOpt)};
      document.getElementById('tAssignee').value = '';
      document.getElementById('ticketSaveBtn').click();
      setTimeout(() => { const t = tickets.find(x => x.title.indexOf('تست دود دوم') === 0); res(JSON.stringify(t ? {id: t.id, code: t.code, status: t.status, assignee: t.assigneeId} : null)); }, 700);
    }, 400));
  })()`);
  const tCreated = !!(t1 && t1.code && t1.status === 'open' && t1.assignee);
  let tMsgOk = false;
  if (tCreated) {
    await ev(`(function(){ openTicketDetail(${J(t1.id)}); return 'ok'; })()`);
    await sleep(600);
    const m1 = await evj(`(function(){
      document.getElementById('tMsgText').value = 'تست دود دوم: در حال بررسی پرینتر هستم.';
      document.getElementById('tMsgSendBtn').click();
      return new Promise(res => setTimeout(() => { const t = tickets.find(x => x.id === ${J(t1.id)}); res(JSON.stringify({msgs: (t.messages||[]).length, first: !!t.firstResponseAt})); }, 600));
    })()`);
    tMsgOk = m1.msgs >= 1 && m1.first === true;
    await shot('08-ticketdetail.png');
    await ev(`(function(){ var b=document.getElementById('ticketDetailCloseBtn')||document.getElementById('ticketDetailClose'); if(b) b.click(); return 'ok'; })()`);
    await sleep(400);
  }
  check('F6 new ticket via RR + public reply', tCreated && tMsgOk, JSON.stringify({ t1, tMsgOk }));

  // ============ FLOW 7: servers + card ============
  await ev(`(function(){ try{closeDrawers();}catch(e){} showView('servers'); return 'ok'; })()`);
  await sleep(700);
  const sCount = await evj(`(function(){ return JSON.stringify({servers: servers.length}); })()`);
  const mSrv = await measure('servers');
  await shot('09-servers.png');
  const s0 = await evj(`(function(){ var s = servers[0]; openServerDetail(s.id); return JSON.stringify({id: s.id, name: s.name||''}); })()`);
  await sleep(700);
  const sDetail = await evj(`(function(){ var t=document.body.innerText||''; return JSON.stringify({showsName: t.indexOf(${J(s0.name)})>=0, hasPam: t.indexOf('PAM')>=0, hasRemote: t.indexOf('ریموت')>=0, hasMonitor: (t.indexOf('پایش')>=0 || t.indexOf('وضعیت')>=0)}); })()`);
  const mSDetail = await measure('serverdetail');
  await shot('10-serverdetail.png');
  check('F7 servers (20) + open server card (PAM/remote/monitor)', sCount.servers === 20 && sDetail.showsName && (sDetail.hasPam || sDetail.hasRemote) && mSrv.hOverflow === 0 && mSDetail.hOverflow === 0, JSON.stringify({ sCount, sDetail, hOv: [mSrv.hOverflow, mSDetail.hOverflow] }));

  // ============ FLOW 8: network equipment ============
  await ev(`(function(){ try{closeDrawers();}catch(e){} showView('netequip'); return 'ok'; })()`);
  await sleep(700);
  const nCount = await evj(`(function(){ return JSON.stringify({neteq: netEquip.length}); })()`);
  const mNet = await measure('netequip');
  await shot('11-netequip.png');
  check('F8 network equipment (24)', nCount.neteq === 24 && mNet.hOverflow === 0, JSON.stringify(nCount) + ' hOverflow=' + mNet.hOverflow);

  // ============ FLOW 9: global search ============
  const srch = await evj(`(function(){
    var inp = document.getElementById('navSearch');
    if (!inp) return JSON.stringify({noInput: true});
    inp.value = 'پرینتر';
    inp.dispatchEvent(new Event('input', {bubbles: true}));
    return new Promise(res => setTimeout(() => {
      var box = document.getElementById('globalSearchResults');
      res(JSON.stringify({boxText: (box ? (box.innerText||'').length : -1), boxKids: box ? box.childElementCount : -1, visible: box ? (box.style.display !== 'none') : false}));
    }, 700));
  })()`);
  const mSrch = await measure('search');
  await shot('12-search.png');
  check('F9 global search "پرینتر" returns results', srch.boxText > 20, JSON.stringify(srch));

  // ============ FLOW 10: unified report dialog + xlsx ============
  await ev(`(function(){ var b=document.getElementById('liveReportBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const rep = await evj(`(function(){ var d=document.getElementById('reportDlg'); var open = d ? (d.open === true || (d.style && d.style.display !== 'none')) : false; var body=(document.getElementById('reportBody')||{}).innerText||''; return JSON.stringify({open, bodyLen: body.length}); })()`);
  const mRep = await measure('report');
  await shot('13-report.png');
  let xlsxDl = false;
  if (rep.open) {
    await ev(`(function(){ document.getElementById('reportXlsxBtn').click(); return 'ok'; })()`);
    await sleep(1500);
    xlsxDl = downloads.some(f => /\.xlsx$/i.test(f));
    await ev(`(function(){ var b=document.getElementById('reportCloseBtn'); if(b) b.click(); return 'ok'; })()`);
    await sleep(400);
  }
  check('F10 unified report dialog + xlsx download', rep.open && rep.bodyLen > 100 && xlsxDl, JSON.stringify({ rep, xlsxDl, downloads }));

  // ============ FLOW 11: my tasks as operator وحید اصفهانی ============
  const op = await loginAs('وحید اصفهانی', '1234', 'op');
  await ev(`(function(){ showView('mytasks'); return 'ok'; })()`);
  await sleep(700);
  const mt = await evj(`(function(){ var t=document.body.innerText||''; var c = (typeof myTasksCount==='function') ? myTasksCount() : -1; return JSON.stringify({count: c, hasT1405: t.indexOf('T-1405-0002')>=0, hasTicketWord: t.indexOf('تیکت')>=0, textLen: t.length}); })()`);
  const mMt = await measure('mytasks');
  await shot('14-mytasks.png');
  check('F11 my tasks as وحید اصفهانی (has T-1405-0002)', op.level === 'op' && (mt.hasT1405 || mt.count > 0) && mMt.hOverflow === 0, JSON.stringify({ opLevel: op.level, mt, hOverflow: mMt.hOverflow }));

  // ============ summary ============
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrs;
  results.downloads = downloads;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrs.length);
  app.quit();
}
app.whenReady().then(run);
setTimeout(() => { try { app.quit(); } catch (e) {} }, 150000);
