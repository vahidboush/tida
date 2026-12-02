#!/usr/bin/env node
// seed-test-roster.js — recreate the 14 test operator accounts on a fresh test server.
// Test-only fixture (v2.28): usernames are national IDs, password 1234 for all.
// NEVER shipped in the app — the template/build contain no pilot roster.
// Usage: node seed-test-roster.js <port> <supToken>
// Reads test-roster-14.json (same dir). Idempotent: existing usernames are skipped.
// Hash scheme (same as the app's addAdmin): salt = 16 random bytes hex;
// hash = sha256Hex(salt + '\n' + '1234'). v2.73-HASH-ONLY: roster/add
// rejects hash-only entries now, so the seed pushes the whole roster via
// /api/admin/roster/sync (the supervisor bulk push — same as the client
// pushRoster path). The 4-char pilot password '1234' stays: login/verify
// paths are never length-checked. The public roster entries read back
// carry no salt/hash; the server refills them from its stored entries.
// Prints: seed-test-roster: added=N skipped=M
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const port = process.argv[2] || '3323';
const token = process.argv[3] || '';
if (!token) { console.error('usage: node seed-test-roster.js <port> <supToken>'); process.exit(2); }
const base = 'http://127.0.0.1:' + port;
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'test-roster-14.json'), 'utf8'));

async function post(p, body) {
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}

(async () => {
  const rr = await fetch(base + '/api/admin/roster', { headers: { 'X-KB-Token': token } });
  if (!rr.ok) { console.error('seed-test-roster: cannot read roster: HTTP ' + rr.status); process.exit(1); }
  const cur = await rr.json();
  const roster = Array.isArray(cur.roster) ? cur.roster.slice() : [];
  const existing = new Set(roster.map(e => e.username || '').filter(Boolean));
  const existingIds = new Set(roster.map(e => e.id || '').filter(Boolean));
  let added = 0, skipped = 0;
  for (const a of fixture.accounts) {
    if (existing.has(a.username) || existingIds.has(a.id)) { skipped++; continue; }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.createHash('sha256').update(salt + '\n' + '1234', 'utf8').digest('hex');
    const scopes = a.scopes === 'ALL_UNITS' ? fixture.units.slice() : (a.scopes || []);
    roster.push({
      id: a.id, name: a.name, salt, hash, mustChange: false,
      username: a.username, roleId: a.roleId, scopes,
      serverScope: [], responsibilities: [], /* v3.04-SW-SCOPE: the seed deliberately leaves serverScope empty for every account — a non-empty seed scope broke v221/v225/v227 (the server enforces serverScope on writes, and those drivers need the sw on ANY server incl. runtime-created ones); the restricted scoped-sw fixture lives in check-v242.js as R-P12 */
      adLinked: false, disabled: false, test: false, /* v2.25: no entry carries the test flag — the fixture is 14 realistic people; the drivers assert no test-op (V218-16/V225-21/V227-21) and no «تستی» badge (V213-5) */
      allowKeyEdit: false, allowAblagh: false,
      departmentId: a.departmentId || '', permGrant: [], permDeny: [],
    });
    added++;
  }
  if (added === 0) { console.log('seed-test-roster: added=0 skipped=' + skipped); return; }
  const ver = typeof cur.rosterVersion === 'number' ? cur.rosterVersion : 0;
  const r = await post('/api/admin/roster/sync', { token, roster, rosterVersion: ver + 1 });
  if (!r.ok) { console.error('seed-test-roster: sync failed: HTTP ' + r.status + ' ' + JSON.stringify(r.j)); process.exit(1); }
  console.log('seed-test-roster: added=' + added + ' skipped=' + skipped);
})().catch(e => { console.error('seed-test-roster: ' + (e && e.message ? e.message : e)); process.exit(1); });
