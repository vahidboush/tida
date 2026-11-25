#!/usr/bin/env python3
"""patch_v237_fix17.py — v2.37-SYNC-429: a 429 must never latch the client
offline (root cause of the whole v229/v228 cluster 64/66/67b/70-73/74).

Root cause (proven by the drawer DIAG in probe-v229-diag229, 23 Nov 2026):
  DIAG drawer-64 :: {"online":false, "tok8":"fea5bae7",
    "toast":"خواندن از AD ناموفق: برای کار با AD باید به سرور وصل باشی
    (سرور در دسترس نیست).", "adFetch":[lookup/create/search all 200]}
The server was up and fast and the token was valid — but store.online was
false, so adCall threw BEFORE even attempting the read. Chain:
  (1) the section fires ~2000 fetches in ~280s (~430/min) against the
      server's 300/min fixed window (security.go allow() + main.go:543),
      so a save POST 429s;
  (2) _saveOnce treated ANY non-OK whole-state POST as 'server is gone'
      (!r.ok -> throw 'save failed' -> catch sets mode=offline,
      online=false, and shows the server-down modal dialog);
  (3) online=false makes adCall throw immediately (64: drawer never
      opens), makes the 5s pull skip (67b: the ablagh ticket never
      syncs), and leaves the server-down modal over the login dialog
      (70/74: logins time out);
  (4) NOTHING re-checks health automatically (health runs only in init,
      showServerStatus, checkConnBtn), so the client stays offline for
      the rest of the section.
Fix (product, 2 edits + marker):
  1. Template _saveOnce: a 429 gets its own branch (like the 401 branch)
     — persist locally, keep the change pending for a retry in 65s
     (past the 60s window), stay ONLINE, throttled toast, NO
     server-down dialog. A 429 is "slow down", not "server is gone".
  2. Go main.go: /api/health is exempt from the rate limiter (a liveness
     probe must never 429 — otherwise the health check itself can flip
     the client offline).
Idempotent: re-running reports SKIP. Fails loud on a missing/ambiguous
anchor. After this patch the Go binary must be rebuilt (see REPORT).
"""
import sys

# --- 1. Template: 429 branch in _saveOnce (before the generic !r.ok throw) ---
T = 'work/template-v2.html'
s = open(T, encoding='utf-8').read()

def rep(old, new, what, s):
    n = s.count(old)
    if n == 0:
        print(f'SKIP {what}: anchor not found (already applied?)')
        return s, False
    if n != 1:
        print(f'FATAL {what}: anchor found {n}x (want 1)')
        sys.exit(1)
    s = s.replace(old, new)
    print(f'OK {what}')
    return s, True

# Guarded: the anchor (the !r.ok throw) survives insertion, so a plain
# rep would duplicate the 429 branch on re-run (like fix15's marker).
if "if (r.status === 429) {" in s:
    print('SKIP template _saveOnce: 429 branch: already present')
else:
  s, _ = rep(
    "        if (!r.ok) throw new Error('save failed');\n",
    "        if (r.status === 429) {\n"
    "          /* v2.37-SYNC-429: a 429 is 'slow down', not 'server is gone' —\n"
    "             never latch offline on it. The old code threw 'save failed'\n"
    "             here, the catch set mode=offline + online=false + the\n"
    "             server-down dialog, and nothing ever re-checked health:\n"
    "             adCall threw (64: drawer never opens), the pull stopped\n"
    "             (67b: the ablagh ticket never syncs), and the modal sat\n"
    "             over the login dialog (70/74: logins time out) — the whole\n"
    "             v229/v228 cluster, proven by the drawer DIAG (online=false\n"
    "             with a live server and a valid token). Keep the change\n"
    "             pending (it stays in the local snapshot) and retry once\n"
    "             the 60s window clears; stay online. */\n"
    "          this._persistLocal();\n"
    "          const _now429 = Date.now();\n"
    "          if (!this._429ToastAt || _now429 - this._429ToastAt > 60000) {\n"
    "            this._429ToastAt = _now429;\n"
    "            toast('سرور شلوغ است — ذخیره چند ثانیه دیگر دوباره تلاش می‌شود.');\n"
    "          }\n"
    "          if (!this._429RetryPending) {\n"
    "            this._429RetryPending = true;\n"
    "            setTimeout(() => { this._429RetryPending = false; if (this._savePending) this.save(); }, 65000);\n"
    "          }\n"
    "          return;\n"
    "        }\n"
    "        if (!r.ok) throw new Error('save failed');\n",
    'template _saveOnce: 429 branch', s)

# --- HTML marker (durable, survives the minifier) ---
if '<!--v2.37-SYNC-429-->' in s:
    print('SKIP HTML marker SYNC-429: already present')
else:
    s, _ = rep(
        "<!--v2.37-SYNC-VER-->",
        "<!--v2.37-SYNC-VER-->\n<!--v2.37-SYNC-429-->",
        'HTML marker SYNC-429', s)

open(T, 'w', encoding='utf-8').write(s)

# --- 2. Go: exempt /api/health from the rate limiter ---
G = 'work/main.go'
g = open(G, encoding='utf-8').read()
old_lim = "\t\tif s.limiter != nil && strings.HasPrefix(r.URL.Path, \"/api/\") {"
new_lim = "\t\t/* v2.37-SYNC-429: liveness probe — /api/health must never 429, or the\n\t\t   health check itself flips the client offline (the v229 64/67b/70\n\t\t   cluster: a 429'd save latched offline with no auto-recovery). */\n\t\tif s.limiter != nil && strings.HasPrefix(r.URL.Path, \"/api/\") && r.URL.Path != \"/api/health\" {"
if g.count(old_lim) == 0:
    print('SKIP Go health exemption: anchor not found (already applied?)')
elif g.count(old_lim) != 1:
    print(f'FATAL Go health exemption: anchor found {g.count(old_lim)}x (want 1)')
    sys.exit(1)
else:
    g = g.replace(old_lim, new_lim)
    print('OK Go health exemption')
    open(G, 'w', encoding='utf-8').write(g)

print('DONE patch_v237_fix17.py')
