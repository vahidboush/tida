#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""probe-v228.py — live probe for V228-72/73 (op /api/records + /api/state).
Fresh v2.32 server on port 3412 (own dir/port). Steps:
  1. sup setup (1234) -> supTok
  2. add roster operator 2442925281 (role-op, password 1234)
  3. operator login -> opTok
  4. POST /api/records as op creating a user -> expect 403 forbidden-record
  5. POST /api/state as op smuggling a user -> expect 200 + user NOT landed
  6. same two calls with the token ONLY in the X-KB-Token header (no body token)
Kills the probe server at the end.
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
PORT = 3412
BASE = 'http://127.0.0.1:%d' % PORT
DIR = U / 'staging' / 'probe-v228'


def call(path, body=None, token=None, header_only=False):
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
    if DIR.exists():
        shutil.rmtree(DIR)
    DIR.mkdir(parents=True)
    shutil.copy(U / 'staging' / 'bin' / 'kb-v2-linux', DIR / 'kb-server')
    shutil.copy(U / 'work' / 'built-v2.html', DIR / 'app.html')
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
        sup = json.loads((P / 'sup.json').read_text())
        s, b = call('/api/admin/setup', {'sup': sup})
        print('setup:', s)
        s, b = call('/api/admin/verify', {'which': 'sup', 'hash': sup['hash']})
        supTok = b.get('token', '')
        print('sup verify:', s, 'token=' + (supTok[:8] + '...' if supTok else 'NONE'))
        salt = os.urandom(16).hex()
        h = hashlib.sha256((salt + '\n' + '1234').encode()).hexdigest()
        entry = {'id': 'R-228', 'name': 'تست راهبر', 'username': '2442925281',
                 'roleId': 'role-op', 'salt': salt, 'hash': h, 'mustChange': False,
                 'scopes': []}
        s, b = call('/api/admin/roster/add', {'token': supTok, 'entry': entry}, supTok)
        print('roster add:', s, json.dumps(b)[:120])
        s, b = call('/api/admin/verify-operator', {'username': '2442925281', 'hash': h})
        opTok = b.get('token', '')
        print('op verify:', s, 'level=' + str(b.get('level')),
              'token=' + (opTok[:8] + '...' if opTok else 'NONE'))
        if not opTok:
            return 1

        # --- V228-72: /api/records create as op (token in body + header) ---
        s, b = call('/api/records',
                    {'token': opTok, 'records': [{'collection': 'users', 'id': 'U-228-OP-NEW',
                     'data': {'id': 'U-228-OP-NEW', 'firstName': 'قاچاق', 'lastName': 'شده',
                              'nationalId': '0099887730', 'unit': 'منطقه ۲', 'status': 'فعال'}}]},
                    opTok)
        print('V228-72 /api/records as op (body+header token):', s, json.dumps(b)[:200])

        # --- V228-73: whole-state POST as op (token in body + header) ---
        s, st2 = call('/api/state', None, supTok)
        ver = st2.get('version')
        users = (st2.get('users') or []) + [{'id': 'U-228-OP-NEW2', 'firstName': 'قاچاق',
                                             'lastName': 'شده', 'nationalId': '0099887731',
                                             'unit': 'منطقه ۲', 'status': 'فعال'}]
        body = dict(st2)
        body.update({'token': opTok, 'baseVersion': ver, 'users': users})
        s, b = call('/api/state', body, opTok)
        print('V228-73 /api/state as op (body+header token):', s, json.dumps(b)[:160])
        s, st2 = call('/api/state', None, supTok)
        landed = any(x.get('id') == 'U-228-OP-NEW2' for x in (st2.get('users') or []))
        print('V228-73 landed on server:', landed)

        # --- header-only token (no body token) — the v228 driver api() also
        #     sends the body token, but isolate the header path anyway ---
        s, b = call('/api/records',
                    {'records': [{'collection': 'users', 'id': 'U-228-OP-NEW3',
                     'data': {'id': 'U-228-OP-NEW3', 'firstName': 'قاچاق',
                              'lastName': 'شده', 'nationalId': '0099887732',
                              'unit': 'منطقه ۲', 'status': 'فعال'}}]},
                    opTok)
        print('V228-72b /api/records as op (header-only token):', s, json.dumps(b)[:200])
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
