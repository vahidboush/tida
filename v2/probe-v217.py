#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""probe-v217.py — live probe for V217-51 (granted key-field change reverted).
Starts a FRESH v2.32 test server on port 3411 (own dir, own port — never
touches the battery ports 3323/3324), then:
  1. sup setup (1234) -> supTok
  2. add roster R-P07 (role-op, allowKeyEdit=true, password 1234)
  3. verify the roster has allowKeyEdit=true (sup)
  4. operator login (محمود رضوی / 1234) -> opTok
  5. POST /api/records as the op changing U-P001.firstName to 'نام‌با‌مجوز'
  6. GET /api/state as sup -> report U-P001.firstName
  7. same via whole-state POST /api/state as the op
Kills the probe server at the end. Usage: python3 probe-v217.py
"""
import hashlib
import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import time
import urllib.request

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
PORT = 3411
BASE = 'http://127.0.0.1:%d' % PORT
DIR = U / 'staging' / 'probe-v217'


def call(path, body=None, token=None):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method='POST' if data else 'GET')
    req.add_header('Content-Type', 'application/json')
    if token:
        req.add_header('X-KB-Token', token)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b'{}')
        except Exception:
            return e.code, {}
    except Exception as e:
        return 0, {'error': str(e)}


def main():
    # ---- fresh server dir (own port, own dir) ----
    if DIR.exists():
        shutil.rmtree(DIR)
    DIR.mkdir(parents=True)
    shutil.copy(U / 'staging' / 'bin' / 'kb-v2-linux', DIR / 'kb-server')
    shutil.copy(U / 'work' / 'built-v2.html', DIR / 'app.html')
    # pilot seed state (same recipe as run-v2.sh setup_server)
    P = U / 'pilot-data'
    st = {"version": 7, "entries": [], "lessons": [],
          "deliveries": json.loads((P / 'deliveries.json').read_text()),
          "users": json.loads((P / 'users.json').read_text()),
          "tickets": json.loads((P / 'tickets.json').read_text()),
          "servers": json.loads((P / 'servers.json').read_text()),
          "netEquip": json.loads((P / 'netequip.json').read_text()),
          "projects": json.loads((P / 'projects.json').read_text()),
          "tasks": json.loads((P / 'tasks.json').read_text()),
          "taskTemplates": json.loads((P / 'tasktemplates.json').read_text()),
          "posts": [], "roles": [], "departments": [], "ticketCategories": [],
          "accessTypes": [], "userStatuses": [], "cannedReplies": [],
          "loginLog": [], "accessReviews": [], "trash": [], "history": [],
          "quizResults": [], "bookOverrides": {}, "stats": {}}
    (DIR / 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
    logf = open(DIR / 'server.log', 'w')
    proc = subprocess.Popen(['./kb-server', '-port', str(PORT)],
                            cwd=DIR, stdout=logf, stderr=subprocess.STDOUT)
    try:
        for _ in range(40):
            time.sleep(0.5)
            s, _ = call('/api/health')
            if s == 200:
                break
        else:
            print('FATAL: probe server did not start')
            return 1
        print('probe server up on %d (pid %d)' % (PORT, proc.pid))

        # ---- sup setup + verify ----
        sup = json.loads((P / 'sup.json').read_text())
        s, b = call('/api/admin/setup', {'sup': sup})
        print('setup:', s, json.dumps(b)[:120])
        s, b = call('/api/admin/verify', {'which': 'sup', 'hash': sup['hash']})
        supTok = b.get('token', '')
        print('sup verify:', s, 'token=' + supTok[:8] + '...' if supTok else 'NO TOKEN')
        if not supTok:
            return 1

        # ---- roster R-P07 with the grant ----
        salt = os.urandom(16).hex()
        h = hashlib.sha256((salt + '\n' + '1234').encode()).hexdigest()
        entry = {'id': 'R-P07', 'name': 'محمود رضوی', 'username': 'محمود رضوی',
                 'roleId': 'role-op', 'salt': salt, 'hash': h, 'mustChange': False,
                 'scopes': [], 'allowKeyEdit': True}
        s, b = call('/api/admin/roster/add', {'token': supTok, 'entry': entry}, supTok)
        print('roster add R-P07:', s, json.dumps(b)[:160])
        s, b = call('/api/admin/roster', None, supTok)
        granted = [r for r in (b.get('roster') or []) if r.get('id') == 'R-P07']
        print('roster read: R-P07 allowKeyEdit =',
              granted[0].get('allowKeyEdit') if granted else 'MISSING')

        # ---- operator login ----
        s, b = call('/api/admin/verify-operator', {'username': 'محمود رضوی', 'hash': h})
        opTok = b.get('token', '')
        print('op verify:', s, 'level=' + str(b.get('level')),
              'roleId=' + str(b.get('roleId')),
              'token=' + (opTok[:8] + '...' if opTok else 'NO TOKEN'))
        if not opTok:
            print('login body:', json.dumps(b)[:300])
            return 1

        # ---- baseline: U-P001 firstName via sup state ----
        s, st2 = call('/api/state', None, supTok)
        u = [x for x in (st2.get('users') or []) if x.get('id') == 'U-P001']
        print('baseline U-P001 firstName:', u[0].get('firstName') if u else 'MISSING',
              '| state version:', st2.get('version'))

        # ---- CASE A: diff POST /api/records as the op ----
        # baseVersion must equal the server's per-record version (recVer);
        # the seeded records carry recVer == the state version (7 here).
        # (First probe sent baseVersion 0 -> a version conflict, not a
        #  permission/reinject outcome.)
        rec = dict(u[0]) if u else {}
        rec['firstName'] = 'نام‌با‌مجوز'
        s, b = call('/api/records', {'token': opTok,
                   'records': [{'collection': 'users', 'id': 'U-P001',
                                'data': rec, 'baseVersion': st2.get('version')}]}, opTok)
        print('CASE A /api/records as op (baseVersion=state version):', s,
              json.dumps(b)[:220])
        s, st2 = call('/api/state', None, supTok)
        u = [x for x in (st2.get('users') or []) if x.get('id') == 'U-P001']
        print('CASE A after: U-P001 firstName =',
              u[0].get('firstName') if u else 'MISSING')

        # ---- CASE B: whole-state POST /api/state as the op ----
        s, st2 = call('/api/state', None, supTok)
        ver = st2.get('version')
        users = st2.get('users') or []
        users = [dict(x, firstName='نام‌با‌مجوز') if x.get('id') == 'U-P001' else x
                 for x in users]
        body = dict(st2)
        body.update({'token': opTok, 'baseVersion': ver, 'users': users})
        s, b = call('/api/state', body, opTok)
        print('CASE B /api/state as op:', s, json.dumps(b)[:220])
        s, st2 = call('/api/state', None, supTok)
        u = [x for x in (st2.get('users') or []) if x.get('id') == 'U-P001']
        print('CASE B after: U-P001 firstName =',
              u[0].get('firstName') if u else 'MISSING')
        return 0
    finally:
        proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        logf.close()
        print('probe server stopped')


if __name__ == '__main__':
    sys.exit(main())
