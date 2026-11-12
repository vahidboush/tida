#!/usr/bin/env bash
# e2e-agents.sh — v2.6 inventory endpoint E2E with the REAL linux client binary.
# Starts a fresh test server (port 3323, pilot state), runs the real
# kb-agent-client-linux against POST /api/agents/inventory, then drives
# the happy path (pcNNNN + real pilot national ID), the transfer-alert
# flow, board-change, and the 401/400 guards — all through HTTP.
# Usage: bash e2e-agents.sh
# Exit 0 = all checks PASS. Server dir: staging/e2e-agents-server.
set -u
U="$HOME/workspace/kb-app/v2"
WORK="$U/work"
SRV_DIR="$U/staging/e2e-agents-server"
SRV_BIN="$SRV_DIR/kb-server"
CLIENT="$HOME/workspace/kb-app/agent-client/dist/kb-agent-client-linux"
PORT=3323
PASS=0; FAIL=0
ck() { # ck <name> <ok: 0|1> [extra]
  if [ "$2" = 0 ]; then PASS=$((PASS+1)); echo "PASS $1${3:+ :: $3}"; else FAIL=$((FAIL+1)); echo "FAIL $1${3:+ :: $3}"; fi
}

kill_server() {
  # Kill ALL matching servers (not just the first PID) and wait until the
  # port is actually free — a stale server answering /api/health is the
  # classic trap: the fresh server then fails to bind and the stale one
  # serves old in-memory state.
  local pid
  for pid in $(pgrep -f "[k]b-server -port $PORT"); do kill "$pid" 2>/dev/null; done
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 1 http://127.0.0.1:$PORT/api/health >/dev/null 2>&1 || return 0
  done
  echo "WARNING: port $PORT still answering after kill_server"
  return 1
}
kill_server

# ---- fresh server (same seed as run-v2.sh) ----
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
 "projects": json.loads((P/'projects.json').read_text()), "tasks": json.loads((P/'tasks.json').read_text()), "taskTemplates": json.loads((P/'tasktemplates.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('server state written')
PY
(cd "$SRV_DIR" && exec ./kb-server -port $PORT > server.log 2>&1) &
# exec: the subshell BECOMES kb-server, so $! is the real server PID and
# kill_server's pgrep match is exact. Without exec, $! is the subshell and
# killing it orphans the server on the port (stale-server trap, 12 Nov 2026).
SRV_PID=$!
for i in $(seq 1 20); do sleep 0.5; curl -s --max-time 2 http://127.0.0.1:$PORT/api/health >/dev/null 2>&1 && break; done
# Fail loud if the fresh server did not bind (stale server on the port).
if grep -q "address already in use" "$SRV_DIR/server.log"; then
  echo "FATAL: fresh server failed to bind (stale server on port $PORT)"; tail -3 "$SRV_DIR/server.log"; exit 1
fi
kill -0 "$SRV_PID" 2>/dev/null || { echo "FATAL: server process $SRV_PID died"; tail -5 "$SRV_DIR/server.log"; exit 1; }
# Freshness proof: the health endpoint reports uptimeSec — a stale server
# would show a large uptime. Fail loud if this is not a fresh server.
UPTIME=$(curl -s --max-time 2 http://127.0.0.1:$PORT/api/health | python3 -c "import json,sys; print(json.load(sys.stdin).get('uptimeSec', 9999))")
ck "fresh server (uptimeSec=$UPTIME)" "$([ "$UPTIME" -lt 60 ] && echo 0 || echo 1)"
SUP_JSON=$(python3 -c "import json; d=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json')); print(json.dumps({'sup': d}))")
curl -s -X POST http://127.0.0.1:$PORT/api/admin/setup -H 'Content-Type: application/json' -d "$SUP_JSON" >/dev/null
SUP_TOK=$(python3 - <<'PY'
import json, sqlite3, urllib.request
sup=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))
req=urllib.request.Request('http://127.0.0.1:3323/api/admin/verify', data=json.dumps({'which':'sup','hash':sup['hash']}).encode(), headers={'Content-Type':'application/json'})
print(json.load(urllib.request.urlopen(req))['token'])
PY
)
AGENT_TOK=$(python3 - <<PY
import json, urllib.request
u='http://127.0.0.1:3323/api/agents/token?token=$SUP_TOK'
print(json.load(urllib.request.urlopen(u))['token'])
PY
)
ck "server up + sup verify + agent token" "$([ -n "$AGENT_TOK" ] && echo 0 || echo 1)" "token len ${#AGENT_TOK}"

# ---- 1. real client binary: dry-run shows the payload shape ----
# (config is required even for -dry-run, so write it first)
CFG="$SRV_DIR/agent-config.json"
python3 - "$CFG" "$AGENT_TOK" <<'PY'
import json, sys
json.dump({"server_url": "http://127.0.0.1:3323/api/agents/inventory", "token": sys.argv[2],
           "jitter_seconds_max": 0, "retries": 3, "timeout_seconds": 30}, open(sys.argv[1], 'w'))
PY
DRY=$("$CLIENT" -config "$CFG" -dry-run -no-jitter 2>&1)
HOSTNAME=$(hostname)
echo "$DRY" | grep -q "\"hostname\": \"$HOSTNAME\"" && ck "dry-run hostname=$HOSTNAME" 0 || ck "dry-run hostname=$HOSTNAME" 1 "$DRY"
echo "$DRY" | grep -q '"loggedInUser"' && ck "dry-run has loggedInUser" 0 || ck "dry-run has loggedInUser" 1

# ---- 2. real client binary: live send to the endpoint ----
"$CLIENT" -config "$CFG" -no-jitter > "$SRV_DIR/client-run.log" 2>&1
ck "real client binary exit 0" "$?" "$(tail -1 "$SRV_DIR/client-run.log")"
python3 - "$SRV_DIR" "$HOSTNAME" "$SUP_TOK" <<'PY'
# API-based read (GET /api/state) — never open kb-data.db while the server
# runs (WAL-unlink trap, 12 Nov 2026; see get_state below).
import json, sys, urllib.request
st = json.load(urllib.request.urlopen('http://127.0.0.1:3323/api/state?token=' + sys.argv[3]))
host = sys.argv[2]
found = None
for d in st.get('deliveries', []):
    for it in d.get('items', []):
        if it.get('computerName') == host:
            found = (d, it)
assert found, 'no delivery with computerName=' + host
d, it = found
print('discovered delivery:', d['id'], '| agentStatus:', it.get('agentStatus'), '| owner:', (d.get('firstName') or '') + ' ' + (d.get('lastName') or ''), '| lastSeen:', it.get('lastSeen'))
assert it.get('agentStatus') == 'discovered', it
assert it.get('hwSnapshot'), 'no hwSnapshot'
print('E2E-DISCOVERED-OK')
PY
ck "real client created discovered asset ($HOSTNAME)" "$?" ""

# ---- 3..9. happy path + alert flow + guards (python, direct HTTP) ----
echo "LISTENER on 3323: $(ss -ltnp 2>/dev/null | grep 3323 || echo none)"
echo "SRV_PID=$SRV_PID alive: $(kill -0 $SRV_PID 2>/dev/null && echo yes || echo no)"
python3 - "$AGENT_TOK" "$SUP_TOK" <<'PY'
import json, sqlite3, urllib.request

BASE = 'http://127.0.0.1:3323'
ATOK, STOK = __import__('sys').argv[1], __import__('sys').argv[2]
passes, fails = [], []
def ck(name, ok, extra=''):
    (passes if ok else fails).append(name)
    print(('PASS ' if ok else 'FAIL ') + name + (' :: ' + str(extra) if extra else ''))

def post(path, body, headers=None):
    h = {'Content-Type': 'application/json'}
    if headers: h.update(headers)
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method='POST')
    try:
        r = urllib.request.urlopen(req)
        return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'{}')
        except Exception: return e.code, {}

def get_state():
    # API-based read (GET /api/state with the supervisor token).
    # NEVER open kb-data.db from another process while the server runs:
    # a second SQLite connection (C sqlite3 vs the server's modernc
    # driver) unlinks the live WAL on close, and every later write
    # becomes invisible to new processes and is lost on abrupt kill
    # (WAL-unlink trap, 12 Nov 2026). The file is probed only once,
    # after kill_server at the end of this script.
    req = urllib.request.Request(BASE + '/api/state?token=' + STOK)
    st = json.load(urllib.request.urlopen(req))
    return {'deliveries': st.get('deliveries', []), 'history': st.get('history', [])}

def find_pc(pc):
    st = get_state()
    for d in st['deliveries']:
        for it in d.get('items', []):
            if it.get('computerName') == pc:
                return d, it
    return None, None

def inv(pc, nid, serial='SN-PC1001-001'):
    return post('/api/agents/inventory', {
        'hostname': pc, 'serial': serial, 'agent_version': 'e2e-0.1.0',
        'collected_at': '2026-11-12T10:00:00Z',
        'os': {'caption': 'Microsoft Windows 11 Pro', 'version': '10.0.22631'},
        'computer': {'manufacturer': 'HP', 'model': 'OmniBook X 16'},
        'cpus': [{'name': 'Snapdragon X Elite', 'cores': 12}],
        'memory': [{'capacityBytes': 34359738368}],
        'disks': [{'model': 'NVMe 2TB', 'sizeBytes': 2000000000000}],
        'baseboard': {'manufacturer': 'HP', 'product': '8C5A'},
        'bios': {'serialNumber': serial, 'version': 'F.01'},
        'gpus': [{'name': 'Adreno X1-85'}],
        'network': [{'mac': 'AA:BB:CC:DD:EE:01'}],
        'loggedInUser': nid, 'loggedUserIsNationalId': True, 'ou': ''},
        headers={'Authorization': 'Bearer ' + ATOK})

# 3. happy path: pc1001 + حسین همدانی (1389296078)
print('health before POST:', json.load(urllib.request.urlopen('http://127.0.0.1:3323/api/health')))
s, b = inv('pc1001', '1389296078')
ck('happy-path POST 200', s == 200, b)
print('health after POST:', json.load(urllib.request.urlopen('http://127.0.0.1:3323/api/health')))
d, it = find_pc('pc1001')
ck('happy-path linked owner', d and d.get('firstName') == 'حسین' and d.get('lastName') == 'همدانی',
   (d.get('firstName'), d.get('lastName')) if d else None)
ck('happy-path unit/office from ablagh', d and d.get('unit') == 'مالی و اقتصادی' and d.get('location') == 'ساختمان منطقه ۲',
   (d.get('unit'), d.get('location')) if d else None)
ck('happy-path agentStatus linked', it and it.get('agentStatus') == 'linked', it.get('agentStatus') if it else None)
ck('happy-path no pending alert', it and not (it.get('transferAlert') or {}).get('status') == 'pending')

# 4. new national ID -> pending alert, owner unchanged
s, b = inv('pc1001', '1186335116')
d, it = find_pc('pc1001')
al = (it or {}).get('transferAlert') or {}
ck('new-nid alert pending', al.get('status') == 'pending', al)
ck('new-nid alert has name+unit+office', al.get('newFirstName') == 'وحید' and al.get('newLastName') == 'اصفهانی'
   and al.get('newUnit') == 'خدمات شهری' and al.get('newOffice') == 'ساختمان منطقه ۲', al)
ck('new-nid owner unchanged', d and d.get('firstName') == 'حسین', d.get('firstName') if d else None)

# 5. resolve temporary -> owner stays, alert resolved, re-login same nid -> no new alert
s, b = post('/api/agents/alerts/resolve', {'token': STOK, 'deliveryId': d['id'], 'computerName': 'pc1001', 'action': 'temporary', 'reason': ''})
ck('resolve temporary 200', s == 200, b)
d, it = find_pc('pc1001')
ck('temporary: owner still حسین', d.get('firstName') == 'حسین')
ck('temporary: alert terminal (temporary)', (it.get('transferAlert') or {}).get('status') == 'temporary')
s, b = inv('pc1001', '1186335116')
d, it = find_pc('pc1001')
ck('temporary remembered: no new alert', (it.get('transferAlert') or {}).get('status') == 'temporary')

# 6. another new nid -> alert; resolve transfer -> owner changes
s, b = inv('pc1001', '2879326026')
d, it = find_pc('pc1001')
ck('second new-nid alert pending', (it.get('transferAlert') or {}).get('status') == 'pending')
s, b = post('/api/agents/alerts/resolve', {'token': STOK, 'deliveryId': d['id'], 'computerName': 'pc1001', 'action': 'transfer', 'reason': ''})
ck('resolve transfer 200', s == 200, b)
d, it = find_pc('pc1001')
ck('transfer: owner now مهسا شیرازی', d.get('firstName') == 'مهسا' and d.get('lastName') == 'شیرازی', (d.get('firstName'), d.get('lastName')))
ck('transfer: unit/office updated', d.get('unit') == 'امور زیربنایی و حمل\u200cونقل شهری' and d.get('location') == 'ساختمان مرکزی', (d.get('unit'), d.get('location')))
ck('transfer: alert terminal (transferred)', (it.get('transferAlert') or {}).get('status') == 'transferred')

# 7. old owner logs back in -> alert auto-resolves (none pending here); board change
s, b = inv('pc1001', '2879326026', serial='SN-PC1001-002')
d, it = find_pc('pc1001')
ck('board change: serial updated', it.get('serial') == 'SN-PC1001-002', it.get('serial'))
ck('board change: old serial in history', 'SN-PC1001-001' in (it.get('serialHistory') or []), it.get('serialHistory'))
# Board-change is audit-logged in server_audit (checked again by the
# post-kill file probe) and mirrored on the item's own history array.
hist = it.get('history') or []
ck('board change: item history event', any(h.get('action') == 'board-change' for h in hist), hist)

# 8. guards
s, b = post('/api/agents/inventory', {'hostname': 'pc1002', 'serial': 'X', 'loggedInUser': '1389296078'},
            headers={'Authorization': 'Bearer wrong-token'})
ck('wrong token -> 401', s == 401, s)
req = urllib.request.Request(BASE + '/api/agents/inventory', data=b'{not json', headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ATOK}, method='POST')
try:
    urllib.request.urlopen(req); ck('bad json -> 400', False, 'no error')
except urllib.error.HTTPError as e:
    ck('bad json -> 400', e.code == 400, e.code)

print(f'E2E-PYTHON: {len(passes)} pass, {len(fails)} fail')
if fails:
    print('FAILED:', fails)
    raise SystemExit(1)
PY
ck "python happy-path + alert + guards" "$?" ""

kill_server
# Final durability proof: the ONLY file probe in this script, after the
# server is dead (WAL replays on open; see the WAL-unlink note above).
python3 - <<'PY'
import json, sqlite3
db = sqlite3.connect('/home/hatch/workspace/kb-app/v2/staging/e2e-agents-server/kb-data.db')
rows = db.execute("SELECT id, data FROM records WHERE collection='deliveries' AND id LIKE 'D-AG%' AND deleted=0").fetchall()
found = None
for _id, data in rows:
    d = json.loads(data)
    for it in d.get('items', []):
        if it.get('computerName') == 'pc1001':
            found = (d, it)
audit = db.execute("SELECT action FROM server_audit WHERE action LIKE 'agents.%'").fetchall()
print('FILE-PROBE rows:', db.execute('SELECT count(*) FROM records').fetchone(),
      'pc1001:', bool(found),
      'owner:', (found[0].get('firstName'), found[0].get('lastName')) if found else None,
      'agentStatus:', (found[1].get('agentStatus') if found else None),
      'audit:', [a[0] for a in audit])
assert found and found[0].get('firstName') == 'مهسا', 'pc1001 not durable in file'
assert any(a[0] == 'agents.board-change' for a in audit), 'board-change audit missing'
assert any(a[0] == 'agents.transfer' for a in audit), 'transfer audit missing'
assert any(a[0] == 'agents.alert-temporary' for a in audit), 'alert-temporary audit missing'
print('FILE-PROBE OK: pc1001 + audit durable in kb-data.db')
PY
ck "file probe after kill: pc1001 + audit durable" "$?" ""
echo "===== E2E agents: $PASS pass, $FAIL fail ====="
[ "$FAIL" = 0 ]
