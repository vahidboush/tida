// run-v302-item12.js — coordinator for the two-process item-12 probe.
// Spawns two independent Electron processes (supervisor + operator peers),
// waits for both *-done.json files in the shared state dir, aggregates the
// 8 checks and writes v302-item12-results.json next to this script.
// Usage: node v2/driver/run-v302-item12.js   (DISPLAY=:99, rig on 3323)
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const DRIVER = __dirname;
const ELECTRON = process.env.ELECTRON || (process.env.HOME + '/workspace/tools/electron/node_modules/.bin/electron');
const PEER = path.join(DRIVER, 'check-v302-item12.js');
const SHARED = path.join(DRIVER, 'v302-item12-state');
const RESULTS = path.join(DRIVER, 'v302-item12-results.json');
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
  console.log('=== v302-item12 coordinator start ' + new Date().toISOString() + ' ===');
  fs.rmSync(SHARED, { recursive: true, force: true });
  fs.mkdirSync(SHARED, { recursive: true });
  for (const role of ['sup', 'op']) {
    fs.rmSync(path.join(DRIVER, 'profile-v302-item12-' + role), { recursive: true, force: true });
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
  const sup = supDone || {};
  const op = opDone || {};
  console.log('sup-done: ' + JSON.stringify(sup));
  console.log('op-done: ' + JSON.stringify(op));

  check('V302-12-1 supervisor login works (own process)', !!(supDone && sup.loginOk), sup.reason || 'no sup-done.json');
  check('V302-12-2 operator login works (own process, paced)', !!(opDone && op.loginOk), op.reason || 'no op-done.json');
  check('V302-12-3 empty pull advances version after meta-only bump (v2.25-BUG6 live)', !!(opDone && op.phase1Ok), 'advancedMs=' + op.advancedMs + ' recsSinceV0=' + op.recsSinceV0 + ' versionAfterPull=' + op.versionAfterPull + ' (bar hidden: ' + op.barHiddenAfterPull + ')');
  check('V302-12-4 fresh whole-state save succeeds, no 409, no bar', !!(opDone && op.phase2Ok && supDone && sup.serverPs2 === op.bump2), 'serverPs2=' + sup.serverPs2 + ' expected=' + op.bump2 + ' serverVersion2=' + op.serverVersion2);
  check('V302-12-5 stale whole-state save 409s, conflict bar appears, edit stashed', !!(opDone && op.phase3Ok), 'barShown=' + op.barShownAfter409 + ' versionAfter409=' + op.versionAfter409 + ' localPsAfter409=' + op.localPsAfter409 + ' (server value ' + op.bump2 + ')');
  check('V302-12-6 restore from the bar re-applies the stashed edit', !!(opDone && op.phase4Ok && supDone && sup.serverPsAfterRestore === op.bump3), 'serverPsAfterRestore=' + sup.serverPsAfterRestore + ' expected=' + op.bump3 + ' barHidden=' + op.barHiddenAfterRestore);
  const errs = ((sup.errs || []).concat(op.errs || []));
  check('V302-12-7 zero console errors in both processes', errs.length === 0, errs.slice(0, 3).join(' | '));
  const psRestored = (sup.initPs === null || sup.initPs === undefined)
    ? (sup.serverPsFinal === null && sup.serverPsFinalHasKey === false)
    : (sup.serverPsFinal === sup.initPs);
  check('V302-12-8 both peers finished cleanly, pollSec restored to initial', !!(supDone && opDone && sup.ok && op.ok && sup.restoredInit && psRestored), 'supOk=' + sup.ok + ' opOk=' + op.ok + ' finalPs=' + sup.serverPsFinal + ' hasKey=' + sup.serverPsFinalHasKey + ' initPs=' + sup.initPs);

  const verdict = fails === 0 ? 'PASS' : 'FAIL';
  const out = {
    section: 'v302-item12', checks, failures: fails, verdict,
    phase1AdvancedMs: op.advancedMs === undefined ? null : op.advancedMs,
    recsSinceV0: op.recsSinceV0 === undefined ? null : op.recsSinceV0,
    bumpValues: { initPs: sup.initPs, bump2: op.bump2, bump3: op.bump3 },
    historyBumpIds: { bump1: sup.bump1Id, bump2: sup.bump2Id },
    versions: { v0: op.version0, v1: sup.version1, v2: op.version2, v3: sup.version3, v4: op.versionAfterRestore, final: sup.finalVersion },
    elapsedMs: Date.now() - started,
    sup: sup, op: op,
  };
  fs.writeFileSync(RESULTS, JSON.stringify(out, null, 2));
  console.log('RESULT v302-item12 checks=' + checks + ' failures=' + fails + ' elapsedMs=' + out.elapsedMs);
  console.log('ITEM12-VERDICT: ' + verdict + ' phase1AdvancedMs=' + out.phase1AdvancedMs);
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.log('COORDINATOR-ERROR ' + (e && e.stack || e)); process.exit(2); });
