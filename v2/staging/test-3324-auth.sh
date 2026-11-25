#!/usr/bin/env bash
# Run AFTER the 3324 server is up: sup setup + roster sync + tokens.
set -u
SRV_DIR="$HOME/workspace/kb-app/v2/staging/v2test-server-3324"
SUP_JSON=$(python3 -c "import json; d=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json')); print(json.dumps({'sup': d}))")
echo "setup: $(curl -s -X POST http://127.0.0.1:3324/api/admin/setup -H 'Content-Type: application/json' -d "$SUP_JSON")"
# roster sync (sup token first)
TOK=$(python3 - <<'PY'
import json, urllib.request, hashlib
sup=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))
req=urllib.request.Request('http://127.0.0.1:3324/api/admin/verify', data=json.dumps({'which':'sup','hash':sup['hash']}).encode(), headers={'Content-Type':'application/json'})
print(json.load(urllib.request.urlopen(req))['token'])
PY
)
echo "sup token: ${TOK:0:8}..."
ROSTER=$(python3 -c "import json; print(json.dumps({'token':'$TOK','roster':json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/roster.json')),'rosterVersion':1}))")
echo "roster sync: $(curl -s -X POST http://127.0.0.1:3324/api/admin/roster/sync -H 'Content-Type: application/json' -d "$ROSTER" | head -c 200)"
echo
echo "$TOK" > "$SRV_DIR/sup-token.txt"
# operator tokens
python3 - <<'PY'
import json, urllib.request, hashlib
roster=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/roster.json'))
out={}
for want in ['R-P01','R-P02','R-P12','R-P22']:
    e=next(x for x in roster if x['id']==want)
    h=hashlib.sha256((e['salt']+'\n'+'1234').encode()).hexdigest()
    req=urllib.request.Request('http://127.0.0.1:3324/api/admin/verify-operator', data=json.dumps({'adminId':want,'hash':h}).encode(), headers={'Content-Type':'application/json'})
    d=json.load(urllib.request.urlopen(req))
    out[want]={'token':d['token'],'roleId':e['roleId'],'level':d.get('level')}
    print(want, e['roleId'], 'token', d['token'][:8]+'...', 'ok' if d.get('ok') else d)
json.dump(out, open('/home/hatch/workspace/kb-app/v2/staging/v2test-server-3324/tokens.json','w'))
PY
curl -s http://127.0.0.1:3324/api/health; echo
