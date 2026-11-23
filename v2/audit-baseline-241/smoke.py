#!/usr/bin/env python3
"""Baseline smoke test for KB web v2.4.1 (audit-baseline-241).
Fresh server on port 3333, pilot state, sup 1234. Logs to smoke.log."""
import json, pathlib, subprocess, sys, time, urllib.request, urllib.error, os, shutil

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
D = U / 'audit-baseline-241' / 'smoke-server'
LOG = U / 'audit-baseline-241' / 'smoke.log'
PORT = 3333
BASE = f'http://127.0.0.1:{PORT}'
logf = open(LOG, 'w', encoding='utf-8')
def log(*a):
    s = ' '.join(str(x) for x in a); print(s); logf.write(s + '\n'); logf.flush()

def req(method, path, body=None, headers=None):
    r = urllib.request.Request(BASE + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read() or b'{}')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'{}')
        except Exception: return e.code, {}
    except Exception as e:
        return None, {'error': str(e)}

# --- setup fresh server dir (same state as run-v2.sh) ---
shutil.rmtree(D, ignore_errors=True); D.mkdir(parents=True)
shutil.copy(U / 'staging/bin/kb-v2-linux', D / 'kb-server')
shutil.copy(U / 'work/built-v2.html', D / 'app.html')
P = U / 'pilot-data'
st = {"version": 7, "entries": [], "lessons": [],
 "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()),
 "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()),
 "netEquip": json.loads((P/'netequip.json').read_text()),
 "projects": json.loads((P/'projects.json').read_text()),
 "tasks": json.loads((P/'tasks.json').read_text()),
 "taskTemplates": json.loads((P/'tasktemplates.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
(D / 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
proc = subprocess.Popen(['./kb-server', '-port', str(PORT)], cwd=D,
                        stdout=open(D/'server.log','w'), stderr=subprocess.STDOUT)
try:
    for _ in range(20):
        time.sleep(0.5)
        s, b = req('GET', '/api/health')
        if s == 200: break
    log('health:', s, b)
    sup = json.load(open(P/'sup.json'))
    s, b = req('POST', '/api/admin/setup', {'sup': sup}); log('admin/setup:', s, b)
    s, b = req('POST', '/api/admin/verify', {'which': 'sup', 'hash': sup['hash']})
    tok = b.get('token',''); log('sup verify:', s, 'token_len=', len(tok))
    assert tok, 'no sup token'

    def state_counts():
        s, b = req('GET', '/api/state', headers={'X-KB-Token': tok})
        assert s == 200, f'/api/state {s} {b}'
        return {k: len(v) for k, v in b.items() if isinstance(v, list)}
    before = state_counts(); log('state counts BEFORE:', before)

    # --- ticket create + view (sup token, record sync) ---
    tkt = {"id":"T-SMOKE1","code":"T-1405-9001","title":"دودتست: پرینتر طبقه دوم",
     "desc":"تیکت دودتست baseline v2.4.1","type":"incident","categoryId":"tc-hw",
     "priority":"high","status":"new","requesterId":"U-P001","assetRef":{"delivId":"","itemId":"","label":""},
     "accessKey":"","serverId":"","assigneeId":"","createdAt":"2026-11-11T15:00:00.000Z",
     "updatedAt":"2026-11-11T15:00:00.000Z","firstResponseAt":"","resolvedAt":"","closedAt":"",
     "solution":"","slaFirstDue":"","slaResolveDue":"","slaPausedMs":0,"pendingSince":"",
     "kbIds":[],"messages":[],"history":[],"followUpOf":""}
    s, b = req('POST', '/api/records', {"token": tok, "records":[{"collection":"tickets","id":"T-SMOKE1","data":tkt,"baseVersion":0}]})
    log('create ticket:', s, b)
    s, b = req('GET', '/api/state', headers={'X-KB-Token': tok})
    seen = any(t.get('id')=='T-SMOKE1' for t in b.get('tickets',[]))
    log('ticket visible in /api/state:', seen, 'tickets now:', len(b.get('tickets',[])))

    # --- mizito board: projects/tasks read + create a task ---
    s, b = req('GET', '/api/records?since=0', headers={'X-KB-Token': tok})
    recs = b.get('records', [])
    from collections import Counter
    log('records since=0:', Counter(r['collection'] for r in recs))
    task = {"id":"TSK-SMOKE1","projectId":"PJT-1405-001","title":"دودتست: وظیفه تازه میزکار",
     "status":"todo","priority":"medium","assigneeId":"U-P002","dueDate":"1405-08-25",
     "labels":[],"checklist":[],"createdAt":"2026-11-11T15:00:00.000Z","updatedAt":"2026-11-11T15:00:00.000Z"}
    s, b = req('POST', '/api/records', {"token": tok, "records":[{"collection":"tasks","id":"TSK-SMOKE1","data":task,"baseVersion":0}]})
    log('create task:', s, b)
    s, b = req('GET', '/api/records?since=0', headers={'X-KB-Token': tok})
    seen_task = any(r['collection']=='tasks' and r['id']=='TSK-SMOKE1' for r in b.get('records',[]))
    log('task visible in /api/records:', seen_task)

    # --- employee portal: Hossein Hamdani 1389296078 / 2101 ---
    s, b = req('POST', '/api/portal/login', {"nationalId":"1389296078","internalPhone":"2101"})
    log('portal login (Hamdani):', s, {k:v for k,v in b.items() if k!='token'}, 'token_len=', len(b.get('token','')))
    ptok = b.get('token','')
    if ptok:
        s, b = req('GET', '/api/portal/tickets', headers={'X-Portal-Token': ptok})
        log('portal tickets:', s, 'count=', len(b.get('tickets',[])) if isinstance(b, dict) else b)
        log('portal tickets include T-SMOKE1:', any(t.get('id')=='T-SMOKE1' for t in b.get('tickets',[])) if isinstance(b, dict) else '?')
        s, b = req('GET', '/api/portal/tasks', headers={'X-Portal-Token': ptok})
        log('portal tasks:', s, b if not isinstance(b, dict) or 'tasks' not in b else f"count={len(b['tasks'])}")
    # wrong credentials must fail
    s, b = req('POST', '/api/portal/login', {"nationalId":"1389296078","internalPhone":"9999"})
    log('portal login wrong phone (expect 401):', s, b)

    # --- backup / restore round-trip ---
    s, b = req('POST', '/api/admin/backup', {"token": tok}); log('manual backup:', s, b)
    import glob
    bk = sorted(glob.glob(str(D/'backups/*')) + glob.glob(str(D/'backup*')))
    log('backup files in server dir:', [os.path.basename(x) for x in bk])
    # list all files in server dir
    log('server dir files:', sorted(os.listdir(D)))
    after = state_counts(); log('state counts AFTER smoke writes:', after)
    # counts check: tickets +1, tasks +1, rest equal
    for k in before:
        exp = before[k] + (1 if k in ('tickets','tasks') else 0)
        if after.get(k) != exp: log('COUNT MISMATCH:', k, 'before', before[k], 'after', after.get(k), 'expected', exp)
    # restore test: stop server, delete live db, restart -> auto-restore from newest backup
    log('--- restore round-trip ---')
    proc.terminate(); proc.wait(timeout=5)
    for f in ['kb-data.db', 'kb-data.db-wal', 'kb-data.db-shm']:
        p = D / f
        if p.exists(): p.unlink(); log('deleted live db file:', f)
    log('backups present:', sorted(os.listdir(D / 'backups')) if (D/'backups').exists() else 'NONE')
    proc2 = subprocess.Popen(['./kb-server', '-port', str(PORT)], cwd=D,
                             stdout=open(D/'server2.log','w'), stderr=subprocess.STDOUT)
    try:
        for _ in range(20):
            time.sleep(0.5)
            s, b = req('GET', '/api/health')
            if s == 200: break
        log('health after restart:', s, b)
        s, b = req('POST', '/api/admin/verify', {'which': 'sup', 'hash': sup['hash']})
        tok = b.get('token',''); log('sup re-verify after restart:', s, 'token_len=', len(tok))
        restored = state_counts(); log('state counts AFTER restore:', restored)
        for k in after:
            if restored.get(k) != after[k]: log('RESTORE MISMATCH:', k, 'after-write', after[k], 'restored', restored.get(k))
        s, b = req('GET', '/api/state', headers={'X-KB-Token': tok})
        log('smoke ticket survives restore:', any(t.get('id')=='T-SMOKE1' for t in b.get('tickets',[])))
        log('smoke task survives restore:', any(t.get('id')=='TSK-SMOKE1' for t in b.get('tasks',[])))
    finally:
        proc2.terminate()
        try: proc2.wait(timeout=5)
        except Exception: proc2.kill()
    log('server stopped')
    logf.close()
finally:
    try:
        if proc is not None and proc.poll() is None:
            proc.terminate(); proc.wait(timeout=5)
    except Exception:
        pass
    logf.close()
