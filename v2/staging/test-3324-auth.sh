#!/usr/bin/env bash
# Run AFTER the 3324 server is up: sup setup + roster sync + tokens.
# The pilot roster file is gone (removed as unneeded) — the test operators
# below are built inline with fresh random passwords each run.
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
# Inline test operators (op-01/op-02/op-03) with random passwords; the
# passwords live only in test-op-creds.json for the verify step below.
ROSTER_JSON=$(python3 - <<'PY'
import json, hashlib, secrets, os
ops=[('op-01','وحید اصفهانی','role-op'),('op-02','عبدالله صادقی','role-sw'),('op-03','نسرین هاشمی','role-net')]
roster=[]; creds={}
for oid, name, role in ops:
    pw=secrets.token_hex(8)
    salt=secrets.token_hex(16)
    h=hashlib.sha256((salt+'\n'+pw).encode()).hexdigest()
    roster.append({'id':oid,'name':name,'salt':salt,'hash':h,'mustChange':True,'username':name,'roleId':role,'scopes':[]})
    creds[oid]={'salt':salt,'pw':pw,'roleId':role}
os.makedirs('/home/hatch/workspace/kb-app/v2/staging/v2test-server-3324', exist_ok=True)
json.dump(creds, open('/home/hatch/workspace/kb-app/v2/staging/v2test-server-3324/test-op-creds.json','w'))
print(json.dumps({'token':'__TOK__','roster':roster,'rosterVersion':1}))
PY
)
ROSTER_JSON="${ROSTER_JSON/__TOK__/$TOK}"
echo "roster sync: $(curl -s -X POST http://127.0.0.1:3324/api/admin/roster/sync -H 'Content-Type: application/json' -d "$ROSTER_JSON" | head -c 200)"
echo
echo "$TOK" > "$SRV_DIR/sup-token.txt"
# operator tokens
python3 - <<'PY'
import json, urllib.request, hashlib
creds=json.load(open('/home/hatch/workspace/kb-app/v2/staging/v2test-server-3324/test-op-creds.json'))
out={}
for want, c in creds.items():
    h=hashlib.sha256((c['salt']+'\n'+c['pw']).encode()).hexdigest()
    req=urllib.request.Request('http://127.0.0.1:3324/api/admin/verify-operator', data=json.dumps({'adminId':want,'hash':h}).encode(), headers={'Content-Type':'application/json'})
    d=json.load(urllib.request.urlopen(req))
    out[want]={'token':d['token'],'roleId':c['roleId'],'level':d.get('level')}
    print(want, c['roleId'], 'token', d['token'][:8]+'...', 'ok' if d.get('ok') else d)
json.dump(out, open('/home/hatch/workspace/kb-app/v2/staging/v2test-server-3324/tokens.json','w'))
PY
curl -s http://127.0.0.1:3324/api/health; echo
