"""bench-records.py — time POST /api/records against the test server on 3323."""
import json, urllib.request, time, sys

BASE = 'http://127.0.0.1:3323'
sup = json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))

def post(path, obj, timeout=30):
    req = urllib.request.Request(BASE + path, data=json.dumps(obj).encode(),
                                 headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)

tok = post('/api/admin/verify', {'which': 'sup', 'hash': sup['hash']})['token']
print('token ok:', tok[:8] + '...')

req = urllib.request.Request(BASE + '/api/records?since=0&token=' + tok)
d = json.load(urllib.request.urlopen(req, timeout=30))
tix = [r for r in d['records'] if r['collection'] == 'tickets']
print('records:', len(d['records']), 'tickets:', len(tix), 'version:', d['version'])
rec = tix[0]
data = rec['data'] if isinstance(rec['data'], dict) else json.loads(rec['data'])
ver = rec['version']
times = []
for i in range(5):
    data['title'] = (data.get('title', '') + ' [bench%d]' % i)[:120]
    body = {'token': tok, 'records': [{'collection': 'tickets', 'id': rec['id'],
                                       'data': data, 'baseVersion': ver}]}
    t0 = time.time()
    r = post('/api/records', body)
    dt = (time.time() - t0) * 1000
    times.append(dt)
    print('POST #%d: %.0fms ok=%s version=%s' % (i + 1, dt, r.get('ok'), r.get('version')))
    ver = r['version']
print('POST /api/records 1-record batch: min %.0fms avg %.0fms max %.0fms' % (min(times), sum(times)/len(times), max(times)))
