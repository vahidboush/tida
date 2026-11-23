#!/usr/bin/env python3
"""Load test: v2.23 server, 100 concurrent sessions (1 sup + 99 operators),
each bound to its own loopback source IP (simulates 100 LAN workstations,
so per-IP rate limits behave like production).
Polls GET /api/records?since=<ver> every 5s for 120s; 20 sessions also
create one ticket every ~30s. Read-only against the app source: talks HTTP only.
Writes results.json + prints an aggregate. No app files are modified.
"""
import json, hashlib, http.client, threading, time, sys, os, statistics

PORT = 3210
DUR = 120.0          # poll phase seconds
INTERVAL = 5.0
PW = 'LoadTest1234'
N_OP = 99
WRITERS = 20         # first 20 op sessions also POST tickets
SUP_TOKEN_FILE = 'sup_token.json'

results = {'polls': [], 'posts': [], 'logins': [], 'errors': []}
lock = threading.Lock()

def post(path, body, src, timeout=15):
    c = http.client.HTTPConnection('127.0.0.1', PORT, timeout=timeout,
                                   source_address=(src, 0))
    t0 = time.perf_counter()
    try:
        c.request('POST', path, json.dumps(body, ensure_ascii=False).encode('utf-8'),
                  {'Content-Type': 'application/json'})
        r = c.getresponse(); d = r.read()
        return r.status, (time.perf_counter()-t0)*1000, d
    finally:
        c.close()

def get(path, src, timeout=15):
    c = http.client.HTTPConnection('127.0.0.1', PORT, timeout=timeout,
                                   source_address=(src, 0))
    t0 = time.perf_counter()
    try:
        c.request('GET', path)
        r = c.getresponse(); d = r.read()
        return r.status, (time.perf_counter()-t0)*1000, d
    finally:
        c.close()

def record(kind, rec):
    with lock:
        results[kind].append(rec)

def login_op(i, src):
    u = 'load-%03d' % i
    t0 = time.perf_counter()
    try:
        st, _, d = post('/api/admin/salt', {'username': u}, src, timeout=60)
        if st != 200:
            record('errors', {'phase': 'login-salt', 'user': u, 'status': st}); return None
        salt = json.loads(d)['salt']
        h = hashlib.sha256((salt + '\n' + PW).encode()).hexdigest()
        st, ms, d = post('/api/admin/verify-operator', {'username': u, 'hash': h}, src, timeout=60)
        if st != 200:
            record('errors', {'phase': 'login-verify', 'user': u, 'status': st}); return None
        tok = json.loads(d)['token']
        record('logins', {'user': u, 'ok': True, 'ms': round((time.perf_counter()-t0)*1000, 1)})
        return tok
    except Exception as e:
        record('errors', {'phase': 'login', 'user': u, 'error': repr(e)}); return None

def session_worker(idx, tok, src, is_writer, barrier, end_time):
    """idx 0 = supervisor; 1..99 = operators load-001..099."""
    ver = 0
    barrier.wait()  # thundering herd: all start polling together
    n = 0
    ticket_no = 0
    while True:
        now = time.time()
        if now >= end_time:
            break
        # poll
        try:
            st, ms, d = get('/api/records?since=%d&token=%s' % (ver, tok), src)
            if st == 200:
                j = json.loads(d)
                ver = j.get('version', ver)
                record('polls', {'s': idx, 'ms': round(ms, 1), 'status': st,
                                 'n': len(j.get('records', [])), 'bytes': len(d),
                                 'first': n == 0})
            else:
                record('polls', {'s': idx, 'ms': round(ms, 1), 'status': st, 'n': 0, 'bytes': len(d), 'first': n == 0})
                record('errors', {'phase': 'poll', 's': idx, 'status': st})
        except Exception as e:
            record('polls', {'s': idx, 'ms': -1, 'status': 0, 'n': 0, 'bytes': 0, 'first': n == 0})
            record('errors', {'phase': 'poll', 's': idx, 'error': repr(e)})
        n += 1
        # ticket op for writers, at ~30/60/90s into the run
        if is_writer:
            elapsed = now - (end_time - DUR)
            slot = int(elapsed // 30)
            if 1 <= slot <= 3 and ticket_no < slot:
                ticket_no = slot
                tid = 'T-LOAD-%02d-%d' % (idx, slot)
                data = {'id': tid, 'code': 'T-LOAD-%02d-%d' % (idx, slot),
                        'title': 'تیکت تست بار %d/%d' % (idx, slot), 'desc': 'load test ticket',
                        'type': 'incident', 'categoryId': 'tc-hw', 'priority': 'low',
                        'status': 'new', 'requesterId': '', 'assetRef': {}, 'accessKey': '',
                        'serverId': '', 'assigneeId': '', 'createdAt': time.strftime('%Y-%m-%dT%H:%M:%S')}
                try:
                    st, ms, d = post('/api/records', {'token': tok, 'records': [
                        {'collection': 'tickets', 'id': tid, 'data': data, 'baseVersion': 0}]}, src)
                    record('posts', {'s': idx, 'ms': round(ms, 1), 'status': st})
                    if st != 200:
                        record('errors', {'phase': 'ticket-post', 's': idx, 'status': st, 'body': d[:200].decode('utf-8', 'replace')})
                except Exception as e:
                    record('posts', {'s': idx, 'ms': -1, 'status': 0})
                    record('errors', {'phase': 'ticket-post', 's': idx, 'error': repr(e)})
        # sleep until next 5s slot
        nxt = (end_time - DUR) + n * INTERVAL
        dt = nxt - time.time()
        if dt > 0:
            time.sleep(dt)

def sample_server(pid, samples, stop_evt):
    clk = os.sysconf('SC_CLK_TCK')
    prev = None; prev_t = None
    while not stop_evt.is_set():
        try:
            with open('/proc/%d/stat' % pid) as f:
                parts = f.read().split()
            utime, stime = int(parts[13]), int(parts[14])
            with open('/proc/%d/status' % pid) as f:
                rss = [l for l in f if l.startswith('VmRSS')][0].split()[1]
            now = time.time()
            cpu = None
            if prev is not None:
                cpu = ((utime + stime - prev) / clk) / max(now - prev_t, 1e-9) * 100.0
            prev, prev_t = utime + stime, now
            samples.append({'t': round(now, 1), 'cpu_pct_1core': None if cpu is None else round(cpu, 1),
                            'rss_kb': int(rss)})
        except Exception as e:
            samples.append({'error': repr(e)})
        stop_evt.wait(2.0)

def main():
    pid = int(open('server.pid').read().strip().split()[0]) if os.path.exists('server.pid') else None
    if not pid:
        # find kb-server on 3210
        import subprocess
        out = subprocess.check_output(['pgrep', '-f', 'kb-server -port 3210']).decode().split()
        pid = int(out[0])
    print('server pid:', pid, flush=True)
    sup_tok = json.load(open(SUP_TOKEN_FILE))['sup_token']

    # login phase: 99 operators in parallel, each from its own source IP
    print('logging in 99 operators...', flush=True)
    t_login0 = time.time()
    toks = {}
    ths = []
    def do_login(i):
        time.sleep(i * 0.3)  # stagger logins over ~30s (morning-login spread, not a 1s herd)
        src = '127.0.0.%d' % (i + 1)   # load-001 -> .2 ... load-099 -> .100
        toks[i] = login_op(i, src)
    for i in range(1, N_OP + 1):
        t = threading.Thread(target=do_login, args=(i,)); t.start(); ths.append(t)
    for t in ths:
        t.join()
    ok = sum(1 for v in toks.values() if v)
    print('logins ok: %d/%d in %.1fs; errors: %d' % (ok, N_OP, time.time()-t_login0,
          len([e for e in results['errors'] if e['phase'].startswith('login')])), flush=True)
    if ok < N_OP:
        print('LOGIN FAILURES — aborting poll phase', flush=True)
        json.dump(results, open('results.json', 'w'), ensure_ascii=False)
        sys.exit(2)

    # sampler
    samples = []
    stop_evt = threading.Event()
    sm = threading.Thread(target=sample_server, args=(pid, samples, stop_evt)); sm.start()

    # poll phase: 100 sessions (0=sup on 127.0.0.1, 1..99 operators)
    barrier = threading.Barrier(100)
    end_time = None
    threads = []
    start = time.time() + 2.0
    end_time = start + DUR
    t = threading.Thread(target=session_worker, args=(0, sup_tok, '127.0.0.1', False, barrier, end_time)); t.start(); threads.append(t)
    for i in range(1, N_OP + 1):
        src = '127.0.0.%d' % (i + 1)
        t = threading.Thread(target=session_worker, args=(i, toks[i], src, i <= WRITERS, barrier, end_time))
        t.start(); threads.append(t)
    for t in threads:
        t.join()
    stop_evt.set(); sm.join()
    print('poll phase done in %.1fs' % (time.time() - start), flush=True)
    json.dump({'results': results, 'samples': samples, 'pid': pid},
              open('results.json', 'w'), ensure_ascii=False)
    print('wrote results.json: polls=%d posts=%d errors=%d samples=%d' %
          (len(results['polls']), len(results['posts']), len(results['errors']), len(samples)), flush=True)

if __name__ == '__main__':
    main()
