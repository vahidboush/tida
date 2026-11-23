// seed-test-roster.js — v2.28 test-only fixture.
// Seeds the 14 operator accounts (test-roster-14.json) onto a fresh test
// server via /api/admin/roster/add, so the battery drivers can log in with
// them (username = national ID, password 1234). The app itself ships NO
// pilot roster — these accounts exist only on test servers, created here.
// Idempotent: accounts whose username already exists are skipped; a final
// GET verifies all 14 are present. Fail-loud: any unexpected failure exits 1.
// Usage: node seed-test-roster.js <port> <supToken>
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');

const PORT = process.argv[2] || '3323';
const TOK = process.argv[3] || '';
if (!TOK) { console.error('FATAL: seed-test-roster.js needs <port> <supToken>'); process.exit(1); }
const FX = JSON.parse(fs.readFileSync(__dirname + '/test-roster-14.json', 'utf8'));
const UNITS = FX.units;
const ACCOUNTS = FX.accounts;

function call(path, token, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: '127.0.0.1', port: Number(PORT), path: path, method: body ? 'POST' : 'GET', headers: headers, timeout: 10000 }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); }
        catch (e) { resolve({ status: res.statusCode, body: {} }); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: { error: 'timeout' } }); });
    req.on('error', (e) => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}

async function main() {
  const cur = await call('/api/admin/roster', TOK, null);
  if (cur.status !== 200 || !Array.isArray(cur.body.roster)) {
    console.error('FATAL: cannot read server roster: status=' + cur.status + ' ' + JSON.stringify(cur.body));
    process.exit(1);
  }
  const have = new Set(cur.body.roster.map((r) => r.username || ''));
  let added = 0, skipped = 0;
  for (const a of ACCOUNTS) {
    if (have.has(a.username)) { skipped++; continue; }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
    const entry = {
      id: a.id, name: a.name, salt: salt, hash: hash, mustChange: false,
      username: a.username, roleId: a.roleId,
      scopes: a.scopes === 'ALL_UNITS' ? UNITS.slice() : (a.scopes || []),
      departmentId: a.departmentId || '',
    };
    const r = await call('/api/admin/roster/add', null, { token: TOK, entry: entry });
    if (r.status === 200) { added++; continue; }
    if (r.status === 409) { skipped++; continue; } // raced with another seeder — already there
    console.error('FATAL: roster/add failed for ' + a.username + ': status=' + r.status + ' ' + JSON.stringify(r.body));
    process.exit(1);
  }
  const fin = await call('/api/admin/roster', TOK, null);
  const finNames = new Set((fin.body.roster || []).map((r) => r.username || ''));
  const missing = ACCOUNTS.filter((a) => !finNames.has(a.username)).map((a) => a.username);
  if (fin.status !== 200 || missing.length) {
    console.error('FATAL: roster seed incomplete, missing=' + missing.join(',') + ' status=' + fin.status);
    process.exit(1);
  }
  console.log('seed-test-roster: added=' + added + ' skipped=' + skipped + ' total=' + fin.body.roster.length + ' (14 fixture accounts present)');
}

main().catch((e) => { console.error('FATAL: seed-test-roster.js ' + (e && e.stack || e)); process.exit(1); });
