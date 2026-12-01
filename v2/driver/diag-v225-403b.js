// diag-v225-403b.js — TEMP-DIAG (pure node): does a single NEW user record
// (Umwhp-style, as created by migrateSeedCustodians) 403 for role-sw?
// Also tests the exact first-save batch shape: all users + all servers.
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
  const supSalt = crypto.randomBytes(16).toString('hex');
  await api('/api/admin/setup', null, { sup: { salt: supSalt, hash: sha(supSalt + '\n' + SUP_PW), recoveryHash: '' }, pwLen: SUP_PW.length });
  const supV = await api('/api/admin/verify', null, { which: 'sup', hash: sha(supSalt + '\n' + SUP_PW) });
  const supTok = supV.body.token;
  const roster = (function () { // v2.74-AUDIT: v2/pilot-data/roster.json no longer exists; build the 14-entry roster from driver/test-roster-14.json like seed-test-roster.js
    const fx = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/driver/test-roster-14.json', 'utf8'));
    return fx.accounts.map(function (a) {
      const salt = crypto.randomBytes(16).toString('hex');
      return { id: a.id, name: a.name, salt: salt, hash: crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex'), mustChange: false, username: a.username, roleId: a.roleId, scopes: a.scopes === 'ALL_UNITS' ? fx.units.slice() : (a.scopes || []), serverScope: [], responsibilities: [], adLinked: false, disabled: false, test: false, allowKeyEdit: false, allowAblagh: false, departmentId: a.departmentId || '', permGrant: [], permDeny: [] };
    });
  })();
  await api('/api/admin/roster/sync', supTok, { token: supTok, roster, rosterVersion: 1 });
  const opEntry = roster.find(x => x.username === '3033414540');
  const opV = await api('/api/admin/verify-operator', null, { adminId: '3033414540', hash: opEntry.hash });
  const opTok = opV.body.token;
  console.log('tokens ok:', !!supTok, !!opTok);
  // T1: single new user, Umwhp-style (with a nationalId from a delivery).
  const u1 = { id: 'Umwhptest001', nationalId: '1234567890', firstName: 'تست', lastName: 'تستی', unit: 'مالی و اقتصادی', ou: '', office: '', post: '', status: 'در حال کار', statusDate: '2026-11-15', returnDate: '', accesses: [], note: 'از تحویل‌های سید اضافه شد' };
  const t1 = await api('/api/records', opTok, { token: opTok, records: [{ collection: 'users', id: 'Umwhptest001', data: u1, baseVersion: 0 }] });
  console.log('T1 new user alone:', t1.status, JSON.stringify(t1.body));
  // T2: single new user WITHOUT nationalId.
  const u2 = Object.assign({}, u1, { id: 'Umwhptest002', nationalId: '' });
  const t2 = await api('/api/records', opTok, { token: opTok, records: [{ collection: 'users', id: 'Umwhptest002', data: u2, baseVersion: 0 }] });
  console.log('T2 new user no-NID:', t2.status, JSON.stringify(t2.body));
  // T3: an EXISTING user (U-P001) re-sent with its data (hash differs — stripped NID case).
  const recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), null);
  const rU = ((recs.body.records) || []).find(x => x.collection === 'users' && x.id === 'U-P001');
  let dU = rU.data; if (typeof dU === 'string') dU = JSON.parse(dU);
  const t3 = await api('/api/records', opTok, { token: opTok, records: [{ collection: 'users', id: 'U-P001', data: dU, baseVersion: rU.version }] });
  console.log('T3 existing user resend:', t3.status, JSON.stringify(t3.body));
  console.log('DIAG DONE');
}
main();
