#!/bin/bash
# Start a fresh v2 test server (pilot state, sup 1234) on 3323 for probing.
U="$HOME/workspace/kb-app/v2"
SRV_DIR="$U/staging/v2test-server"; SRV_BIN="$SRV_DIR/kb-server"
pgrep -f "[k]b-server -port 3323" | while read -r pid; do kill "$pid" 2>/dev/null; done; sleep 1
rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
cp "$U/staging/bin/kb-v2-linux" "$SRV_BIN"
cp "$U/work/built-v2.html" "$SRV_DIR/app.html"
python3 - "$SRV_DIR" <<'PY'
import json, pathlib, sys
P = pathlib.Path('/home/hatch/workspace/kb-app/v2/pilot-data')
d = sys.argv[1]
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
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
curl -s http://127.0.0.1:3323/api/health; echo
