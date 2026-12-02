// run-v307.js — coordinator for the two-process v3.07 singleton-stats probe.
// Spawns two independent Electron processes (supervisor B + operator A),
// waits for both *-done.json files in the shared state dir, aggregates the
// 8 checks and writes v307-results.json next to this script.
// Usage: node v2/driver/run-v307.js   (DISPLAY=:99, rig on 3323)
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const DRIVER = __dirname;
const ELECTRON = process.env.ELECTRON || (process.env.HOME + '/workspace/tools/electron/node_modules/.bin/electron');
const PEER = path.join(DRIVER, 'check-v307.js');
const SHARED = path.join(DRIVER, 'v307-state');
const RESULTS = path.join(DRIVER, 'v307-results.json');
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
  console.log('=== v307 coordinator start ' + new Date().toISOString() + ' ===');
  fs.rmSync(SHARED, { recursive: true, force: true });
  fs.mkdirSync(SHARED, { recursive: true });
  for (const role of ['sup', 'op']) {
    fs.rmSync(path.join(DRIVER, 'profile-v307-' + role), { recursive: true, force: true });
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

  check('V307-1 supervisor login works (own process)', !!(supDone && sup.loginOk), sup.reason || 'no sup-done.json');
  check('V307-2 operator login works (own process, paced)', !!(opDone && op.loginOk), op.reason || 'no op-done.json');
  check('V307-3 operator sees fresh stats via the 5s pull, no reload (v3.07-STATS-POLL)', !!(opDone && op.phase1Ok), 'pulledMs=' + op.pulledMs + ' localPs=' + op.localPsAfterPull + ' expected=' + op.newPs + ' metaCleanAtStart=' + op.metaCleanAtStart);
  check('V307-4 version advanced and persisted copy fresh (store.loadStats)', !!(opDone && op.phase1Ok && op.versionAfterPull >= op.supVersion && op.persistedPsAfterPull === op.newPs), 'versionAfterPull=' + op.versionAfterPull + ' supVersion=' + op.supVersion + ' persistedPs=' + op.persistedPsAfterPull + ' metaCleanAfterPull=' + op.metaCleanAfterPull);
  check('V307-5 operator history-only whole-state save succeeds, no 409, no bar', !!(opDone && op.phase2Ok), 'versionAfterSave=' + op.versionAfterSave + ' localPsAfterSave=' + op.localPsAfterSave + ' barHidden=' + op.barHiddenAfterSave);
  check('V307-6 server stats NOT reverted by the operator whole-state save', !!(supDone && sup.phase2Ok && sup.serverPs2 === sup.newPs), 'serverPs2=' + sup.serverPs2 + ' expected=' + sup.newPs);
  const errs = ((sup.errs || []).concat(op.errs || []));
  check('V307-7 zero console errors in both processes', errs.length === 0, errs.slice(0, 3).join(' | '));
  const psRestored = (sup.initPs === null || sup.initPs === undefined)
    ? (sup.serverPsFinal === null && sup.serverPsFinalHasKey === false)
    : (sup.serverPsFinal === sup.initPs);
  check('V307-8 both peers finished cleanly, pollSec restored to initial', !!(supDone && opDone && sup.ok && op.ok && sup.restoredInit && psRestored), 'supOk=' + sup.ok + ' opOk=' + op.ok + ' finalPs=' + sup.serverPsFinal + ' hasKey=' + sup.serverPsFinalHasKey + ' initPs=' + sup.initPs);

  const verdict = fails === 0 ? 'PASS' : 'FAIL';
  const out = {
    section: 'v307', checks, failures: fails, verdict,
    pulledMs: op.pulledMs === undefined ? null : op.pulledMs,
    pollSecValues: { initPs: sup.initPs, newPs: sup.newPs, opLocalPs: op.localPsAfterPull, persistedPs: op.persistedPsAfterPull, serverPsAfterOpSave: sup.serverPs2, finalPs: sup.serverPsFinal },
    versions: { v0: op.versionAfterPull, v1: sup.version1, v2: op.version2, final: sup.finalVersion },
    elapsedMs: Date.now() - started,
    sup: sup, op: op,
  };
  fs.writeFileSync(RESULTS, JSON.stringify(out, null, 2));
  console.log('RESULT v307 checks=' + checks + ' failures=' + fails + ' elapsedMs=' + out.elapsedMs);
  console.log('V307-VERDICT: ' + verdict + ' pulledMs=' + out.pulledMs);
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.log('COORDINATOR-ERROR ' + (e && e.stack || e)); process.exit(2); });
