"""make-big-server.py — build a test server dir with 10,000 users on port 3324."""
import json, pathlib, subprocess, sys, time, urllib.request, os

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
D = U / 'staging' / 'v2test-big'
P = U / 'pilot-data'
subprocess.run(['rm', '-rf', str(D)], check=True)
(D / 'backups').mkdir(parents=True)
subprocess.run(['cp', str(U / 'staging' / 'bin' / 'kb-v2-linux'), str(D / 'kb-server')], check=True)
subprocess.run(['cp', str(U / 'work' / 'built-v2.html'), str(D / 'app.html')], check=True)

users = json.loads((P / 'users.json').read_text())
base = len(users)
for i in range(10000):
    users.append({
        'id': 'u-bench-%05d' % i, 'firstName': 'کاربر', 'lastName': 'بنچمارک %05d' % i,
        'name': 'کاربر بنچمارک %05d' % i, 'unit': 'منطقه ۱', 'internalPhone': '2000',
        'office': 'ساختمان مرکزی', 'post': 'کارشناس', 'status': 'active',
        'nationalId': '', 'mobile': '', 'email': '',
    })
st = {"version": 7, "entries": [], "lessons": [],
      "deliveries": json.loads((P / 'deliveries.json').read_text()),
      "users": users,
      "tickets": json.loads((P / 'tickets.json').read_text()),
      "servers": json.loads((P / 'servers.json').read_text()),
      "netEquip": json.loads((P / 'netequip.json').read_text()),
      "projects": json.loads((P / 'projects.json').read_text()),
      "tasks": json.loads((P / 'tasks.json').read_text()),
      "taskTemplates": json.loads((P / 'tasktemplates.json').read_text()),
      "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [],
      "userStatuses": [], "cannedReplies": [], "loginLog": [], "accessReviews": [],
      "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
(D / 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('users:', len(users), 'state bytes:', (D / 'kb-data.json').stat().st_size)

log = open(D / 'server.log', 'wb')
proc = subprocess.Popen([str(D / 'kb-server'), '-port', '3324'], cwd=str(D),
                        stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                        start_new_session=True)
print('server pid:', proc.pid)
for i in range(40):
    time.sleep(0.5)
    try:
        with urllib.request.urlopen('http://127.0.0.1:3324/api/health', timeout=2) as r:
            print('health:', r.read().decode()[:120])
            break
    except Exception:
        pass
else:
    print('server did not come up'); sys.exit(1)

sup = json.loads((P / 'sup.json').read_text())
req = urllib.request.Request('http://127.0.0.1:3324/api/admin/setup',
                             data=json.dumps({'sup': sup}).encode(),
                             headers={'Content-Type': 'application/json'})
print('setup:', urllib.request.urlopen(req, timeout=10).read().decode()[:100])
