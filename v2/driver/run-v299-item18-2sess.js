// run-v299-item18-2sess.js — coordinator for the two-process item-18 probe.
// Spawns two independent Electron processes (supervisor + operator peers),
// waits for both *-done.json files in the shared state dir, aggregates the
// 8 checks and writes v299-item18-2sess-results.json next to this script.
// Usage: node v2/driver/run-v299-item18-2sess.js   (DISPLAY=:99, rig on 3323)
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const DRIVER = __dirname;
const ELECTRON = process.env.ELECTRON || (process.env.HOME + '/workspace/tools/electron/node_modules/.bin/electron');
const PEER = path.join(DRIVER, 'check-v299-item18-2sess.js');
const SHARED = path.join(DRIVER, 'v299-item18-2sess-state');
const RESULTS = path.join(DRIVER, 'v299-item18-2sess-results.json');
const TIMEOUT_MS = 300000;
const started = Date.now();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function readJson(name) { try { return JSON.parse(fs.readFileSync(path.join(SHARED, name), 'utf8')); } catch (e) { return null; } }

let fails = 0, checks = 0;
function check(id, ok, detail) {
  checks++;
  if (ok) console.log('PASS ' + id);
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}

async function main() {
  console.log('=== v299-item18-2sess coordinator start ' + new Date().toISOString() + ' ===');
  fs.rmSync(SHARED, { recursive: true, force: true });
  fs.mkdirSync(SHARED, { recursive: true });
  for (const role of ['sup', 'op']) {
    fs.rmSync(path.join(DRIVER, 'profile-v299-item18-' + role), { recursive: true, force: true });
  }
  const env = Object.assign({}, process.env, { DISPLAY: ':99', SHARED: SHARED });
  const procs = {};
  for (const role of ['sup', 'op']) {
    // --no-sandbox MUST be a CLI arg: the root sandbox check fires before
    // any JS runs, so app.commandLine.appendSwitch('no-sandbox') is too
    // late (both peers died instantly with SIGTRAP on the first attempt).
    const p = spawn(ELECTRON, [PEER, role, '--no-sandbox'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    procs[role] = p;
    const log = fs.createWriteStream(path.join(SHARED, role + '.log'));
    p.stdout.pipe(log); p.stderr.pipe(log);
    p.on('error', (e) => console.log('spawn ' + role + ' error: ' + String(e)));
    console.log('spawned peer ' + role + ' pid=' + p.pid);
  }
  const t0 = Date.now();
  let supDone = null, opDone = null;
  while (Date.now() - t0 < TIMEOUT_MS) {
    supDone = readJson('sup-done.json');
    opDone = readJson('op-done.json');
    if (supDone && opDone) break;
    await sleep(1000);
  }
  for (const role of ['sup', 'op']) {
    const p = procs[role];
    if (p && p.exitCode === null) { try { p.kill('SIGKILL'); } catch (e) {} console.log('killed lingering peer ' + role); }
  }
  const supSeen = readJson('sup-seen.json');
  const sup = supDone || {};
  const op = opDone || {};
  console.log('sup-done: ' + JSON.stringify(sup));
  console.log('op-done: ' + JSON.stringify(op));

  check('V299-18-1 supervisor login works (own process)', !!(supDone && sup.loginOk), sup.reason || 'no sup-done.json');
  check('V299-18-2 operator login works (own process, paced)', !!(opDone && op.loginOk), op.reason || 'no op-done.json');
  check('V299-18-3 both processes on servers view, retired KPI readable', !!(supDone && sup.viewOk && opDone && op.viewOk), JSON.stringify({ supView: sup.viewOk, opView: op.viewOk }));
  check('V299-18-4 operator retire succeeds (server retired operator-side)', !!(opDone && op.retireOk), op.reason || '');
  check('V299-18-5 supervisor (separate process) sees retire within 10s without re-login', !!(supDone && sup.seenMs !== null && sup.seenMs !== undefined && sup.seenMs <= 10000), 'seenMs=' + (sup.seenMs === undefined ? 'n/a' : sup.seenMs) + ' (bar ~5s, one 5s pull)');
  check('V299-18-6 restore succeeds and supervisor KPI returns within 10s', !!(supDone && opDone && op.restoreOk && sup.restored && sup.seenBackMs !== null && sup.seenBackMs !== undefined && sup.seenBackMs <= 10000), 'restoreOk=' + op.restoreOk + ' seenBackMs=' + sup.seenBackMs);
  const errs = ((sup.errs || []).concat(op.errs || []));
  check('V299-18-7 zero console errors in both processes', errs.length === 0, errs.slice(0, 3).join(' | '));
  check('V299-18-8 both peer processes finished cleanly (done files, no watchdog)', !!(supDone && opDone), 'supDone=' + !!supDone + ' opDone=' + !!opDone);

  const verdict = fails === 0 ? 'PASS' : 'FAIL';
  const out = {
    section: 'v299-item18-2sess', checks, failures: fails, verdict,
    seenMs: sup.seenMs === undefined ? null : sup.seenMs,
    seenBackMs: sup.seenBackMs === undefined ? null : sup.seenBackMs,
    retiredId: op.retiredId || sup.retiredId || null,
    beforeN: sup.beforeN === undefined ? null : sup.beforeN,
    elapsedMs: Date.now() - started,
    sup: sup, op: op,
  };
  fs.writeFileSync(RESULTS, JSON.stringify(out, null, 2));
  console.log('RESULT v299-item18-2sess checks=' + checks + ' failures=' + fails + ' elapsedMs=' + out.elapsedMs);
  console.log('ITEM18-2SESS-VERDICT: ' + verdict + ' seenMs=' + out.seenMs + ' seenBackMs=' + out.seenBackMs);
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.log('COORDINATOR-ERROR ' + (e && e.stack || e)); process.exit(2); });
