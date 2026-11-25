#!/usr/bin/env bash
# Test server for SEC-v2 work on port 3324 (separate from the parent's 3323).
# Seeds pilot data + one trash row, one history row, bookOverrides.
set -u
U="$HOME/workspace/kb-app/v2"
SRV_DIR="$U/staging/v2test-server-3324"
export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go"
(cd "$U/work" && go build -mod=vendor -o "$U/staging/bin/kb-v2-linux" .) || exit 1
echo "binary built"
pkill -f "[k]b-server -port 3324" 2>/dev/null; sleep 1
rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
cp "$U/staging/bin/kb-v2-linux" "$SRV_DIR/kb-server"
cp "$U/work/built-v2.html" "$SRV_DIR/app.html"
python3 - "$SRV_DIR" <<'PY'
import json, pathlib, sys, os
P = pathlib.Path('/home/hatch/workspace/kb-app/v2/pilot-data')
d = sys.argv[1]
exact = os.environ.get('EXACT_SEED') == '1'
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [],
 "trash": [] if exact else [{"id": "TR-SEED1", "kind": "user", "data": {"id": "U-DEL", "firstName": "حذف‌شده"}, "deletedAt": "2026-11-09T10:00:00.000Z", "deletedBy": "sup"}],
 "history": [] if exact else [{"id": "H-SEED1", "ts": "2026-11-10T10:00:00.000Z", "actor": "sup", "role": "sup", "action": "add", "kind": "user", "target": "", "summary": "seed row"}],
 "quizResults": [], "bookOverrides": {} if exact else {"seedKey": "seedVal"}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('server state written (exact-seed' if exact else 'server state written (trash=1 history=1 bookOverrides=1)')
PY
echo "seeded"
