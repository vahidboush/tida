// diag-v225-403.js — TEMP-DIAG (pure node, no Electron): which record in the
// minimal post-BV0 retire batch makes POST /api/records 403 for role-sw?
// Replicates the client boot: /api/admin/setup (sup/DiagSup1234) + roster sync
// with the seed roster, then tests single-record POSTs as the operator.
// Assumes a fresh test server is already running on 3323.
// Usage: node diag-v225-403.js
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
function api(path, token, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: { raw: buf } }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
async function main() {
  // 1. Setup supervisor/DiagSup1234 (fresh server has no admin.json yet).
  const supSalt = crypto.randomBytes(16).toString('hex');
  const setup = await api('/api/admin/setup', null, { sup: { salt: supSalt, hash: sha(supSalt + '\n' + SUP_PW), recoveryHash: '' }, pwLen: SUP_PW.length });
  console.log('setup sup:', setup.status, JSON.stringify(setup.body).slice(0, 120));
  const supV = await api('/api/admin/verify', null, { which: 'sup', hash: sha(supSalt + '\n' + SUP_PW) });
  const supTok = supV.body.token;
  console.log('sup verify:', supV.status, !!supTok);
  if (!supTok) { console.log('DIAG SETUP-FAIL'); return; }
  // 2. Sync the seed roster (14 realistic operators).
  const roster = (function () { // v2.74-AUDIT: v2/pilot-data/roster.json no longer exists; build the 14-entry roster from driver/test-roster-14.json like seed-test-roster.js
    const fx = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/driver/test-roster-14.json', 'utf8'));
    return fx.accounts.map(function (a) {
      const salt = crypto.randomBytes(16).toString('hex');
      return { id: a.id, name: a.name, salt: salt, hash: crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex'), mustChange: false, username: a.username, roleId: a.roleId, scopes: a.scopes === 'ALL_UNITS' ? fx.units.slice() : (a.scopes || []), serverScope: [], responsibilities: [], adLinked: false, disabled: false, test: false, allowKeyEdit: false, allowAblagh: false, departmentId: a.departmentId || '', permGrant: [], permDeny: [] };
    });
  })();
  const sync = await api('/api/admin/roster/sync', supTok, { token: supTok, roster, rosterVersion: 1 });
  console.log('roster sync:', sync.status, JSON.stringify(sync.body).slice(0, 160));
  // 3. Operator token for 3033414540 (seed salt+hash).
  const opEntry = roster.find(x => x.username === '3033414540');
  const opV = await api('/api/admin/verify-operator', null, { adminId: '3033414540', hash: opEntry.hash });
  const opTok = opV.body.token;
  console.log('op verify:', opV.status, !!opTok, JSON.stringify({ level: opV.body.level, roleId: opV.body.roleId }));
  if (!opTok) { console.log('DIAG SETUP-FAIL op'); return; }
  // 4. Server copy of SV-P03 + its recVer.
  const recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), null);
  const r03 = ((recs.body.records) || []).find(x => x.collection === 'servers' && x.id === 'SV-P03');
  let data03 = r03.data; if (typeof data03 === 'string') data03 = JSON.parse(data03);
  console.log('SV-P03 server: version=' + r03.version + ' global=' + recs.body.version + ' retired=' + data03.retired);
  // T1: SV-P03 alone (retire it), correct baseVersion.
  const retired03 = Object.assign({}, data03, { retired: true });
  const t1 = await api('/api/records', opTok, { token: opTok, records: [{ collection: 'servers', id: 'SV-P03', data: retired03, baseVersion: r03.version }] });
  console.log('T1 SV-P03 alone:', t1.status, JSON.stringify(t1.body));
  // T2: loginLog new entry alone.
  const logId = 'log:2026-11-15T10:00:00.000Z|3033414540';
  const t2 = await api('/api/records', opTok, { token: opTok, records: [{ collection: 'loginLog', id: logId, data: { id: logId, ts: '2026-11-15T10:00:00.000Z', adminId: '3033414540', action: 'login' }, baseVersion: 0 }] });
  console.log('T2 loginLog alone:', t2.status, JSON.stringify(t2.body));
  // T3: a new ticket of mine alone.
  const t3 = await api('/api/records', opTok, { token: opTok, records: [{ collection: 'tickets', id: 'T-V225-403', data: { id: 'T-V225-403', title: 'test', requesterId: '3033414540', status: 'open' }, baseVersion: 0 }] });
  console.log('T3 new ticket alone:', t3.status, JSON.stringify(t3.body));
  console.log('DIAG DONE');
}
main();
