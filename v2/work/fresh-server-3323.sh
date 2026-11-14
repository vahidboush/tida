#!/usr/bin/env bash
# Fresh 3323 test server for the v2.4.4 driver run (mirrors run-v2.sh
# setup_server, but touches ONLY port 3323 — the 3324 big server stays).
set -u
U="$HOME/workspace/kb-app/v2"
SRV_DIR="$U/staging/v2test-server"
# kill only the 3323 server, by exact PID (never pkill -f on the pattern:
# it matches our own shell too)
PID3323=$(pgrep -x kb-server | while read p; do
  if [ -r "/proc/$p/cmdline" ] && tr '\0' ' ' < "/proc/$p/cmdline" | grep -q "port 3323"; then echo "$p"; fi
done | head -1)
if [ -n "$PID3323" ]; then echo "killing old 3323 server pid=$PID3323"; kill "$PID3323" 2>/dev/null; sleep 1; fi
rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
cp "$U/staging/bin/kb-v2-linux" "$SRV_DIR/kb-server"
cp "$U/work/built-v2.html" "$SRV_DIR/app.html"
python3 - "$SRV_DIR" <<'PY'
import json, pathlib, sys
P = pathlib.Path('/home/hatch/workspace/kb-app/v2/pilot-data')
d = sys.argv[1]
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
 "projects": json.loads((P/'projects.json').read_text()), "tasks": json.loads((P/'tasks.json').read_text()),
 "taskTemplates": json.loads((P/'tasktemplates.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('server state written')
PY
(cd "$SRV_DIR" && ./kb-server -port 3323 > server.log 2>&1 &)
for i in $(seq 1 20); do
  sleep 0.5
  curl -s --max-time 2 http://127.0.0.1:3323/api/health >/dev/null 2>&1 && break
done
SUP_JSON=$(python3 -c "import json; d=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json')); print(json.dumps({'sup': d}))")
curl -s -X POST http://127.0.0.1:3323/api/admin/setup -H 'Content-Type: application/json' -d "$SUP_JSON" | head -c 100; echo
TOK=$(python3 - <<'PY'
import json, urllib.request
sup=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))
req=urllib.request.Request('http://127.0.0.1:3323/api/admin/verify', data=json.dumps({'which':'sup','hash':sup['hash']}).encode(), headers={'Content-Type':'application/json'})
print(json.load(urllib.request.urlopen(req))['token'])
PY
)
echo "sup token: ${TOK:0:8}..."
curl -s -X POST http://127.0.0.1:3323/api/ad/settings -H 'Content-Type: application/json' -d "{\"token\":\"$TOK\",\"enabled\":true,\"host\":\"127.0.0.1\",\"port\":1636,\"useTLS\":true,\"allowInsecure\":true,\"baseDN\":\"dc=shahrdari,dc=local\",\"bindDN\":\"cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local\",\"password\":\"SvcPass123!\",\"ouMap\":{\"منطقه ۱\":\"OU=Region1,DC=shahrdari,DC=local\"}}" | head -c 200; echo
curl -s http://127.0.0.1:3323/api/health; echo
echo "fresh 3323 server ready"
