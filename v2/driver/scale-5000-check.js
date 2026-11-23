// scale-5000-check.js — v2.28-AD-BULK-IMPORT scale verification (standalone).
// Builds a generated 5000-user state (each user carries 17 access entries,
// like normalizeUser output), measures the whole-state size, POSTs it to a
// scratch server, GETs it back and verifies the round-trip, then measures
// a follow-up save at that size. Prints the numbers; exits 1 on failure.
// Usage: node driver/scale-5000-check.js [server-binary] [port]
// Defaults: staging/bin/kb-v2.28-linux, port 3396.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execSync } = require('child_process');

const BIN = process.argv[2] || path.join(__dirname, '..', 'staging', 'bin', 'kb-v2.28-linux');
const PORT = +(process.argv[3] || 3396);
const N = 5000;

function req(method, p, body, token) {
  return new Promise(resolve => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const r = http.request({ hostname: '127.0.0.1', port: PORT, path: p, method, headers }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => { let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
    });
    r.on('error', e => resolve({ status: 0, body: null, error: String(e) }));
    r.setTimeout(120000, () => { r.destroy(new Error('timeout')); });
    if (payload) r.write(payload);
    r.end();
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const users = [];
  for (let i = 0; i < N; i++) {
    const accesses = [];
    for (let k = 1; k <= 17; k++) accesses.push({ key: 'a' + String(k).padStart(2, '0'), title: '', checked: k % 3 === 0, note: '' });
    users.push({
      id: 'U-SC-' + String(i).padStart(5, '0'), firstName: 'مقیاس', lastName: 'تست ' + i,
      nationalId: '00990' + String(10000 + i), unit: i % 2 ? 'منطقه ۱' : 'منطقه ۲',
      post: '', ou: '', office: '', internalPhone: '', orgTitle: '', status: 'در حال کار',
      statusDate: '', returnDate: '', employmentType: 'رسمی', employmentTypeSet: false,
      note: '', adDn: '', adSam: '', accesses,
    });
  }
  const state = {
    token: '', baseVersion: 0, users,
    entries: [], lessons: [], deliveries: [], tickets: [], servers: [], netEquip: [],
    roles: [], departments: [], posts: [], ticketCategories: [], accessTypes: [],
    userStatuses: [], netEqTypes: [], deliveryGroups: [], assetTags: [],
    cannedReplies: [], history: [], projects: [], tasks: [], taskTemplates: [],
    quizResults: {}, bookOverrides: {}, stats: {},
  };
  const stateBytes = Buffer.byteLength(JSON.stringify(state), 'utf8');
  console.log(`generated state: ${N} users, ${stateBytes} bytes (${(stateBytes / 1024 / 1024).toFixed(2)} MiB)`);
  console.log(`one user: ${Buffer.byteLength(JSON.stringify(users[0]), 'utf8')} bytes`);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-scale-'));
  const srv = spawn(BIN, ['-port', String(PORT)], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvOut = '';
  srv.stdout.on('data', d => { srvOut += d; });
  srv.stderr.on('data', d => { srvOut += d; });
  try {
    let up = false;
    for (let i = 0; i < 30; i++) { await sleep(500); const h = await req('GET', '/api/health'); if (h.status === 200) { up = true; break; } }
    if (!up) throw new Error('server did not come up: ' + srvOut.slice(-500));
    const sup = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'pilot-data', 'sup.json'), 'utf8'));
    const setup = await req('POST', '/api/admin/setup', { sup });
    if (setup.status !== 200) throw new Error('setup failed: ' + JSON.stringify(setup));
    const ver = await req('POST', '/api/admin/verify', { which: 'sup', hash: sup.hash });
    const tok = ver.body && ver.body.token;
    if (!tok) throw new Error('verify failed: ' + JSON.stringify(ver));
    state.token = tok;
    const t0 = Date.now();
    const post = await req('POST', '/api/state', state, tok);
    const postMs = Date.now() - t0;
    console.log(`whole-state POST (5000 users): status=${post.status} in ${postMs}ms`);
    if (post.status !== 200) throw new Error('state POST failed: ' + JSON.stringify(post.body).slice(0, 300));
    const t1 = Date.now();
    const get = await req('GET', '/api/state', null, tok);
    const getMs = Date.now() - t1;
    const gotUsers = (get.body && get.body.users) || [];
    console.log(`whole-state GET: status=${get.status} users=${gotUsers.length} in ${getMs}ms`);
    if (gotUsers.length !== N) throw new Error(`round-trip count ${gotUsers.length} != ${N}`);
    const sample = gotUsers[1234];
    if (!sample || sample.nationalId !== '0099011234' || !Array.isArray(sample.accesses) || sample.accesses.length !== 17) {
      throw new Error('sample record mismatch: ' + JSON.stringify(sample).slice(0, 200));
    }
    console.log('sample record OK: id=' + sample.id + ' nationalId=' + sample.nationalId + ' accesses=' + sample.accesses.length);
    // A follow-up save at full size (one edit, whole-state POST).
    const ver2 = get.body.version;
    const users2 = gotUsers.slice();
    users2[0] = Object.assign({}, users2[0], { internalPhone: '09120000000' });
    const t2 = Date.now();
    const post2 = await req('POST', '/api/state', Object.assign({}, state, { token: tok, baseVersion: ver2, users: users2 }), tok);
    const post2Ms = Date.now() - t2;
    console.log(`follow-up whole-state POST (1 edit at 5000 users): status=${post2.status} in ${post2Ms}ms`);
    if (post2.status !== 200) throw new Error('follow-up POST failed: ' + JSON.stringify(post2.body).slice(0, 300));
    const get2 = await req('GET', '/api/state', null, tok);
    const edited = (get2.body.users || []).find(u => u.id === users2[0].id);
    if (!edited || edited.internalPhone !== '09120000000') throw new Error('follow-up edit did not persist');
    console.log('follow-up edit persisted OK');
    console.log(`SCALE-5000 PASS: state=${(stateBytes / 1024 / 1024).toFixed(2)}MiB post=${postMs}ms get=${getMs}ms post2=${post2Ms}ms`);
  } finally {
    srv.kill('SIGTERM');
    await sleep(500);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
}
main().catch(e => { console.error('SCALE-5000 FAIL:', e.message); process.exit(1); });
