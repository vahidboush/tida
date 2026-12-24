// check-v569.js — v5.69 driver (marker v5.69-AI-TRIAGE-NOTIF):
// applying the AI triage suggestion (aiApplyTriage) mutated the
// ticket's category, priority and assignee with ticketHist +
// logChange (v5.12) but NO pushNotif; every sibling path that
// changes those same fields notifies (category v5.53, priority
// v5.51, assignee v5.50) and an applied ticket stays visible
// (notifVisible hides only archived/merged), so the notification
// bell silently missed a triage apply and the new assignee never
// learned the ticket was theirs. Fix: after logChange in
// aiApplyTriage, pushNotif naming the ticket code and the applied
// category/priority. Category/priority/assignee/history/log/toast/
// badge behaviour is untouched; archived/merged tickets still
// refuse apply (canEditTicket, v4.85) and notify nothing.
// Driven live: open tickets A (category+priority+assignee) and B
// (priority only) through the real aiTriageBtn -> aiApplyTriageBtn
// clicks (only the /api/ai/triage reply is stubbed — no Ollama on
// the rig), one archived and one merged ticket refused.
// Pre-fix: V569-0c/5/6/8 fail (notifs empty). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.68 pre, 5.69 post).
// Writes v569-results.json + v569-console.log
// Usage: EXPECTED_VER=5.69 bash v2/driver/run-one.sh v569 check-v569.js profile-v569
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v569');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.68';
const LOG = OUT + '/v569-console.log';
const JSON_OUT = OUT + '/v569-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  note('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
}

// Local-only scenario: 4 tickets (open A/B, archived C, merged D);
// AI triage applied to A and B through the real aiTriageBtn ->
// aiApplyTriageBtn clicks (only the /api/ai/triage network reply is
// stubbed, no Ollama on the rig); archived/merged apply refusal.
const scenario = () => evj(`(async function(){
  var sleepP = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
  store.save = function(){ return Promise.resolve(); };
  renderTicketList = function(){};
  changeLog = [];
  notifs = [];
  users = [];
  window.__toasts = [];
  toast = function(m){ window.__toasts.push(String(m)); };
  aiState.enabled = true; aiState.healthy = true;
  var cat0 = ticketCats[0], cat1 = ticketCats[1];
  var other = (admin.roster || []).find(function(r){ return r.id !== admin.accountId; });
  var sugg = {};
  sugg['T-V569-A'] = { categoryId: cat1.id, category: cat1.name, priority: 'urgent', confidence: 0.9, summary: 'خلاصه ۵۶۹', assigneeHint: other ? other.name : '' };
  sugg['T-V569-B'] = { categoryId: cat0.id, category: cat0.name, priority: 'high', confidence: 0.8, summary: '', assigneeHint: '' };
  aiFetchJSON = function(url, opts){
    var body = {};
    try { body = JSON.parse((opts && opts.body) || '{}'); } catch(e){}
    return Promise.resolve({ ok: true, data: sugg[body.ticketId] || {} });
  };
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V569') === 0; });
  var mk = function(id, code, extra){
    var t = tickets.find(function(x){ return x.id === id; });
    if (!t) { t = normalizeTicket(Object.assign({ id: id, code: code, title: 'ZZتریاژ ' + code, status: 'open', origin: 'manual', requesterId: 'REQ-V569', assigneeId: admin.accountId || '', categoryId: cat0.id, topicId: '', priority: 'low', messages: [], history: [] }, extra || {})); tickets.push(t); }
    t.history = [];
    t.status = 'open';
    t.categoryId = cat0.id;
    t.priority = 'low';
    t.assigneeId = admin.accountId || '';
    t.archived = !!(extra && extra.archived);
    t.mergedInto = (extra && extra.mergedInto) || '';
    return t;
  };
  var a = mk('T-V569-A', 'T-569-A', {});
  var b = mk('T-V569-B', 'T-569-B', {});
  var c = mk('T-V569-C', 'T-569-C', { archived: true });
  var d = mk('T-V569-D', 'T-569-D', { mergedInto: 'T-V569-A' });
  var applyViaUi = async function(t){
    currentTicketId = t.id;
    renderTicketDetail();
    var panel = document.getElementById('aiTicketPanel');
    var panelShown = !!panel && panel.style.display !== 'none';
    var tb = document.getElementById('aiTriageBtn');
    if (tb) tb.click();
    await sleepP(600);
    var ab = document.getElementById('aiApplyTriageBtn');
    var applyShown = !!ab;
    if (ab) ab.click();
    await sleepP(300);
    return { panelShown: panelShown, applyShown: applyShown };
  };
  var ra = await applyViaUi(a);
  var rb = await applyViaUi(b);
  currentTicketId = c.id;
  renderTicketDetail();
  var cPanel = document.getElementById('aiTicketPanel');
  var cPanelShown = !!cPanel && cPanel.style.display !== 'none';
  aiLastTriage = sugg['T-V569-A'];
  aiApplyTriage();
  currentTicketId = d.id;
  renderTicketDetail();
  var dPanel = document.getElementById('aiTicketPanel');
  var dPanelShown = !!dPanel && dPanel.style.display !== 'none';
  aiLastTriage = sugg['T-V569-A'];
  aiApplyTriage();
  var hist = function(t){ return (t.history || []).map(function(x){ return x.text; }).join(' | '); };
  var out = {
    aPanel: ra.panelShown, aApply: ra.applyShown, bPanel: rb.panelShown, bApply: rb.applyShown,
    aCat: a.categoryId, cat1Id: cat1.id, cat1Name: cat1.name, cat0Id: cat0.id, cat0Name: cat0.name,
    aPrio: a.priority, bPrio: b.priority, bCat: b.categoryId,
    aAssignee: a.assigneeId, otherId: other ? other.id : '', bAssignee: b.assigneeId, myId: admin.accountId || '',
    cPanelShown: cPanelShown, dPanelShown: dPanelShown,
    cCat: c.categoryId, cPrio: c.priority, dCat: d.categoryId, dPrio: d.priority,
    histA: hist(a), histB: hist(b), histC: hist(c), histD: hist(d),
    logCount: changeLog.length,
    toasts: window.__toasts.join(' | '),
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  currentTicketId = null;
  return JSON.stringify(out);
})()`);

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V569-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.69-AI-TRIAGE-NOTIF';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1 };
  check('V569-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V569-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function aiApplyTriage()');
  const j = tpl.indexOf('async function aiDraftCurrent()', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V569-0c marker v5.69-AI-TRIAGE-NOTIF once in template, inside aiApplyTriage with pushNotif «پیشنهاد هوش مصنوعی رویش اعمال شد»', cnt(marker) === 1 && slice.indexOf(marker) >= 0 && slice.indexOf("pushNotif('ticket', 'تیکت ' + (t.code || '') + ' پیشنهاد هوش مصنوعی رویش اعمال شد ('") >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V569-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V569-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V569-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.id === '${'1149495006'}'; });
    if (!e) return JSON.stringify({ tickets: tickets.length, fn: typeof aiApplyTriage, op: null });
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ tickets: tickets.length, fn: typeof aiApplyTriage, op: admin.accountId || '', level: admin.level });
  })()`);
  check('V569-4 aiApplyTriage present, OP1 unlocked as op, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.op === OP1 && fx.level === 'op', JSON.stringify(fx));
  const r = await scenario();
  check('V569-5 THE BUG: applying AI triage to A via aiTriageBtn/aiApplyTriageBtn changes category+priority+assignee, records history, and records a visible ticket notification naming the code and the applied category/priority', r.aPanel && r.aApply && r.aCat === r.cat1Id && r.aPrio === 'urgent' && r.aAssignee === r.otherId && r.histA.indexOf('پیشنهاد هوش مصنوعی اعمال شد') >= 0 && r.notifs.indexOf('ticket:T-V569-A:تیکت T-569-A پیشنهاد هوش مصنوعی رویش اعمال شد (' + r.cat1Name + ' / فوری)') >= 0, JSON.stringify(r));
  check('V569-6 THE BUG: applying AI triage to B (priority only, no assignee hint) raises priority, keeps assignee, records history and a ticket notification', r.bPanel && r.bApply && r.bCat === r.cat0Id && r.bPrio === 'high' && r.bAssignee === r.myId && r.histB.indexOf('پیشنهاد هوش مصنوعی اعمال شد') >= 0 && r.notifs.indexOf('ticket:T-V569-B:تیکت T-569-B پیشنهاد هوش مصنوعی رویش اعمال شد (' + r.cat0Name + ' / زیاد)') >= 0, JSON.stringify(r));
  check('V569-7 archived C: AI panel hidden, apply refused with toast, ticket unchanged (category/priority/history), no notification for C', r.cPanelShown === false && r.cCat === r.cat0Id && r.cPrio === 'low' && r.histC === '' && r.toasts.indexOf('تیکت بایگانی یا ادغام‌شده ویرایش نمی‌شود') >= 0 && r.notifs.indexOf('T-V569-C') < 0, JSON.stringify(r));
  check('V569-8 merged D: AI panel hidden, apply refused, ticket unchanged, no notification for D; exactly 2 notifications, both visible, 2 log entries', r.dPanelShown === false && r.dCat === r.cat0Id && r.dPrio === 'low' && r.histD === '' && r.notifs.indexOf('T-V569-D') < 0 && r.notifCount === 2 && r.notifVisibleCount === 2 && r.logCount === 2, JSON.stringify(r));
  check('V569-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ if (!window.__v2PullTimer) window.v2StartRecPull(); return 'ok'; })()`);
  await sleep(400);
}
app.on('ready', async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 2) { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DRIVER-EXCEPTION ' + (e && e.stack || e)); failures++; }
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('TOTAL passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
  process.exit(failures === 0 ? 0 : 1);
});
