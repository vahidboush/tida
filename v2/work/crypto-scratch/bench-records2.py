"""bench-records2.py — POST /api/records with a large batch + whole-state POST timing."""
import json, urllib.request, time

BASE = 'http://127.0.0.1:3323'
sup = json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))

def post(path, obj, timeout=60):
    req = urllib.request.Request(BASE + path, data=json.dumps(obj).encode(),
                                 headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)

tok = post('/api/admin/verify', {'which': 'sup', 'hash': sup['hash']})['token']
d = json.load(urllib.request.urlopen(BASE + '/api/records?since=0&token=' + tok, timeout=30))
print('records:', len(d['records']), 'version:', d['version'])

# Large batch: touch 100 records (tickets + users + servers)
recs = []
for r in d['records']:
    if len(recs) >= 100:
        break
    data = r['data'] if isinstance(r.get('data'), dict) else None
    if data is None:
        continue
    data['_bench'] = 'x'
    recs.append({'collection': r['collection'], 'id': r['id'], 'data': data,
                 'baseVersion': r['version']})
times = []
ver = d['version']
for i in range(3):
    body = {'token': tok, 'records': recs}
    t0 = time.time()
    r = post('/api/records', body)
    dt = (time.time() - t0) * 1000
    times.append(dt)
    print('POST 100-record batch #%d: %.0fms ok=%s version=%s' % (i + 1, dt, r.get('ok'), r.get('version')))
    ver = r['version']
    # rebase for the next round
    for rec in recs:
        rec['baseVersion'] = ver
        rec['data']['_bench'] = 'x%d' % i
print('100-record batch: min %.0fms avg %.0fms max %.0fms' % (min(times), sum(times)/len(times), max(times)))

# Whole-state POST /api/state: fetch state, post it back
st = json.load(urllib.request.urlopen(BASE + '/api/state?token=' + tok, timeout=30))
print('state keys:', sorted(st.keys())[:8], 'state bytes ~', len(json.dumps(st)))
t0 = time.time()
r = post('/api/state', {'token': tok, 'state': st, 'version': st.get('version', 0)})
print('POST /api/state whole-state: %.0fms ok=%s' % ((time.time()-t0)*1000, r.get('ok')))
