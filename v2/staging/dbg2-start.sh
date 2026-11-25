#!/usr/bin/env bash
# dbg2-start.sh — seed + start a fresh kb-server for the v2.6 E2E debug.
# Prints the server PID. The server keeps running after this script exits.
set -u
U="$HOME/workspace/kb-app/v2"
D="$U/staging/dbg2-server"
rm -rf "$D"; mkdir -p "$D"
cp "$U/staging/bin/kb-v2-linux" "$D/kb-server"
cp "$U/work/built-v2.html" "$D/app.html"
python3 - "$D" <<'PY'
import json, pathlib, sys
P = pathlib.Path('/home/hatch/workspace/kb-app/v2/pilot-data')
d = sys.argv[1]
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
 "projects": json.loads((P/'projects.json').read_text()), "tasks": json.loads((P/'tasks.json').read_text()), "taskTemplates": json.loads((P/'tasktemplates.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('seeded')
PY
cd "$D" && nohup ./kb-server -port 3323 > server.log 2>&1 &
echo "PID=$!"
