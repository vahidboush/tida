"""bench-records3.py — time POST /api/records on a given port (argv[1], default 3323)."""
import json, urllib.request, time, sys

PORT = sys.argv[1] if len(sys.argv) > 1 else '3323'
BASE = 'http://127.0.0.1:' + PORT
sup = json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))

def post(path, obj, timeout=60):
    req = urllib.request.Request(BASE + path, data=json.dumps(obj).encode(),
                                 headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)

tok = post('/api/admin/verify', {'which': 'sup', 'hash': sup['hash']})['token']
d = json.load(urllib.request.urlopen(BASE + '/api/records?since=0&token=' + tok, timeout=60))
print('port', PORT, 'records:', len(d['records']), 'version:', d['version'])

def time_batch(label, recs, rounds=3):
    ver = d['version']
    times = []
    for i in range(rounds):
        body = {'token': tok, 'records': recs}
        t0 = time.time()
        r = post('/api/records', body)
        dt = (time.time() - t0) * 1000
        times.append(dt)
        print('%s #%d: %.0fms ok=%s version=%s' % (label, i + 1, dt, r.get('ok'), r.get('version')))
        ver = r['version']
        for rec in recs:
            rec['baseVersion'] = ver
            if isinstance(rec['data'], dict):
                rec['data']['_bench'] = 'x%d' % i
    print('%s: min %.0fms avg %.0fms max %.0fms' % (label, min(times), sum(times)/len(times), max(times)))

# 1-record batch
tix = [r for r in d['records'] if r['collection'] == 'tickets' and isinstance(r.get('data'), dict)]
rec = tix[0]
data = dict(rec['data']); data['title'] = data.get('title', '') + ' [bench]'
time_batch('POST 1-record', [{'collection': 'tickets', 'id': rec['id'], 'data': data, 'baseVersion': rec['version']}])

# 100-record batch
recs = []
for r in d['records']:
    if len(recs) >= 100:
        break
    if not isinstance(r.get('data'), dict):
        continue
    dd = dict(r['data']); dd['_bench'] = 'x'
    recs.append({'collection': r['collection'], 'id': r['id'], 'data': dd, 'baseVersion': r['version']})
time_batch('POST 100-record', recs)
