#!/bin/bash
# (Re)start the PENCILS-v1 scratch server on 3391 with fresh pilot state.
D="$HOME/workspace/kb-app/v2/driver/visual-fix/scratch-pencils/server"
rm -f "$D/kb-data.db" "$D/kb-data.db-shm" "$D/kb-data.db-wal"
cp "$HOME/workspace/kb-app/v2/driver/visual-fix/scratch-pencils/built-pencils.html" "$D/app.html"
python3 - "$D" <<'PY'
import json, pathlib, sys
P = pathlib.Path('/home/hatch/workspace/kb-app/v2/pilot-data')
d = sys.argv[1]
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('state reset')
PY
cd "$D" && nohup ./kb-server -port 3391 > server.log 2>&1 &
sleep 2
curl -s --max-time 3 http://127.0.0.1:3391/api/health; echo
SUP_JSON=$(python3 -c "import json; d=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json')); print(json.dumps({'sup': d}))")
curl -s -X POST http://127.0.0.1:3391/api/admin/setup -H 'Content-Type: application/json' -d "$SUP_JSON"; echo
curl -s --max-time 3 http://127.0.0.1:3391/ -o /dev/null -w "app http %{http_code} %{size_download}B\n"
