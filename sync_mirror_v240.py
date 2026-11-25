#!/usr/bin/env python3
"""Sync the repo mirror (repo-src/) from the live tree for the v2.37-v2.40 GitHub sync.

Adapted from sync_mirror_v215.py + the v2.36 push-list (sync-v236-scratch/
push-list-v236.json, 417 paths) as the tracked set. Only copies live -> mirror
and reports CHANGED/NEW/SAME/ORPHANED; never deletes from the mirror.
Writes the diff to ~/workspace/kb-app/sync-v240-scratch/diff-v240.json.

Tracked sets (mirror rel -> live rel):
- v2/work/* top-level (except binaries, template-patched.html,
  template-v3-pristine.bak, fresh-server-*, *.log, non-UTF8)
  + v2/work/crypto-scratch/*
- v2/*.py, v2/*.sh, v2/media-generation-*.json, v2/ubuntu.sources.orig
- v2/*.md: REPORT-fa.md, SECURITY-AUDIT-fa.md, lan-security-report-fa.md,
  mizito-port-PLAN-fa.md, soc2-*.md, v230-PLAN-fa.md -> v2/docs/;
  REPORT-v*.md, restart-history.md, v2.33-PLAN-fa.md -> v2/ (same name)
- kb-app root docs -> v2/docs/: PENDING-ITEMS-fa.md, v2.20/23/24/25-ITEMS,
  v2.24-CODE-AUDIT, v2.24-UI-AUDIT, v2.25-REALISTIC-ROSTER,
  v2.27-QA-FINDINGS, v2.27-QA-PLAN, v2.32/35/36/37/38/39/40-PLAN,
  v2.38/39/40-CHECKPOINT, login-page-PLAN, DEBUG-LOCKDOWN-CHECKLIST
- v2/driver/* top-level matching tracked patterns (check-/visual-/run-/
  probe-/diag-/shot-*.js, sweep*/bump*/patch_*/patch-*/build-*.py,
  audit-*.md/json, bench-*.js, *.b64, *.json, TRIAGE-*.md)
  + v2/driver/**/*-results.json + v2/loadtest-3210/results.json
  clean-audit-v228-FINDINGS-fa.md -> v2/docs/
- v2/mizito-guide/guide-fa.html -> v2/docs/mizito-guide/
- v2/server/HA-README-fa.txt, v2/ldap-test/slapd.conf,
  v2/audit-baseline-241/{REPORT-baseline-241-fa.md, smoke.py}
- v2/electron/* (only files already in the mirror)
- agent-client/* (except dist/)
Never copied: vendor/ (work), staging/, dist/, binaries, logs, seed.ldif,
screenshots/raw images (only .b64 versions), phonebook, android, APK,
data/, fonts/, tools/, docs/ (legacy top-level), real-personnel-fa.md.
"""
import hashlib, json, os, re, shutil

KB = os.path.expanduser("~/workspace/kb-app")
LIVE = os.path.join(KB, "v2")
LIVE_ROOT = KB
MIRROR = os.path.join(KB, "repo-src")
SCRATCH = os.path.join(KB, "sync-v240-scratch")
os.makedirs(SCRATCH, exist_ok=True)

def md5(p):
    h = hashlib.md5()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

def is_utf8(p):
    try:
        with open(p, "rb") as f:
            f.read().decode("utf-8")
        return True
    except UnicodeDecodeError:
        return False

# (mirror_rel, live_rel) — live_rel relative to KB
pairs = []

# --- work/ top-level ---
WORK_SKIP = {"kb-server", "kb-server.test", "kb-server-linux",
             "kb-server-windows.exe", "kb-v2-linux", "kb-v2-windows.exe",
             "template-patched.html", "template-v3-pristine.bak"}
for name in sorted(os.listdir(os.path.join(LIVE, "work"))):
    p = os.path.join(LIVE, "work", name)
    if not os.path.isfile(p):
        continue
    if name in WORK_SKIP or name.startswith("fresh-server-") or name.endswith(".log"):
        continue
    pairs.append((f"v2/work/{name}", f"v2/work/{name}"))
cs = os.path.join(LIVE, "work", "crypto-scratch")
if os.path.isdir(cs):
    for name in sorted(os.listdir(cs)):
        p = os.path.join(cs, name)
        if os.path.isfile(p):
            pairs.append((f"v2/work/crypto-scratch/{name}", f"v2/work/crypto-scratch/{name}"))

# --- v2 root: *.py, *.sh, media-generation-*.json, ubuntu.sources.orig ---
for name in sorted(os.listdir(LIVE)):
    p = os.path.join(LIVE, name)
    if not os.path.isfile(p):
        continue
    if name.endswith(".py") or name.endswith(".sh"):
        pairs.append((f"v2/{name}", f"v2/{name}"))
    elif name.startswith("media-generation-") and name.endswith(".json"):
        pairs.append((f"v2/{name}", f"v2/{name}"))
    elif name == "ubuntu.sources.orig":
        pairs.append((f"v2/{name}", f"v2/{name}"))

# --- v2 root *.md with mapping ---
DOCS_MAP = {"REPORT-fa.md", "SECURITY-AUDIT-fa.md", "lan-security-report-fa.md",
            "mizito-port-PLAN-fa.md", "soc2-readiness-fa.md",
            "soc2-test-checklist.md", "v230-PLAN-fa.md"}
for name in sorted(os.listdir(LIVE)):
    p = os.path.join(LIVE, name)
    if os.path.isfile(p) and name.endswith(".md"):
        if name in DOCS_MAP:
            pairs.append((f"v2/docs/{name}", f"v2/{name}"))
        elif name.startswith("REPORT-v") or name in ("restart-history.md", "v2.33-PLAN-fa.md"):
            pairs.append((f"v2/{name}", f"v2/{name}"))
        else:
            print(f"MD-UNMAPPED (skipped): v2/{name}")

# --- kb-app root docs -> v2/docs/ ---
ROOT_DOCS = ["PENDING-ITEMS-fa.md", "v2.20-ITEMS-fa.md", "v2.23-ITEMS-fa.md",
             "v2.24-CODE-AUDIT-fa.md", "v2.24-ITEMS-fa.md", "v2.24-UI-AUDIT-fa.md",
             "v2.25-ITEMS-fa.md", "v2.25-REALISTIC-ROSTER-fa.md",
             "v2.27-QA-FINDINGS-fa.md", "v2.27-QA-PLAN-fa.md",
             "v2.32-PLAN-fa.md", "v2.35-PLAN-fa.md", "v2.36-PLAN-fa.md",
             "v2.37-PLAN-fa.md", "v2.38-PLAN-fa.md", "v2.39-PLAN-fa.md",
             "v2.40-PLAN-fa.md", "v2.38-CHECKPOINT-fa.md",
             "v2.39-CHECKPOINT-fa.md", "v2.40-CHECKPOINT-fa.md",
             "login-page-PLAN-fa.md", "DEBUG-LOCKDOWN-CHECKLIST-fa.md"]
for name in ROOT_DOCS:
    pairs.append((f"v2/docs/{name}", name))

# --- driver top-level ---
DRV_PAT = re.compile(
    r"^(check-|visual-|run-|probe-|diag-|shot-|sweep|bump|patch_|patch-|build-|bench-).*"
    r"|^.*\.(b64|json)$"
    r"|^TRIAGE-.*\.md$"
    r"|^audit-.*\.(md|json)$")
for name in sorted(os.listdir(os.path.join(LIVE, "driver"))):
    p = os.path.join(LIVE, "driver", name)
    if not os.path.isfile(p):
        continue
    if name.endswith(".log") or name.endswith((".png", ".jpg", ".jpeg")):
        continue
    if name == "clean-audit-v228-FINDINGS-fa.md":
        pairs.append((f"v2/docs/{name}", f"v2/driver/{name}"))
    elif DRV_PAT.match(name):
        pairs.append((f"v2/driver/{name}", f"v2/driver/{name}"))
    else:
        print(f"DRIVER-UNMATCHED (skipped): v2/driver/{name}")

# --- driver subdirs: only *-results.json ---
for root, dirs, fs in os.walk(os.path.join(LIVE, "driver")):
    dirs[:] = [d for d in dirs if d not in ("shots", "profiles", "matrix",
                                            "node_modules", "__pycache__")]
    for f in sorted(fs):
        if f.endswith("-results.json"):
            full = os.path.join(root, f)
            rel = os.path.relpath(full, LIVE)
            pairs.append((f"v2/{rel}", f"v2/{rel}"))
# --- loadtest results ---
pairs.append(("v2/loadtest-3210/results.json", "v2/loadtest-3210/results.json"))

# --- misc single files ---
pairs.append(("v2/docs/mizito-guide/guide-fa.html", "v2/mizito-guide/guide-fa.html"))
pairs.append(("v2/server/HA-README-fa.txt", "v2/server/HA-README-fa.txt"))
pairs.append(("v2/ldap-test/slapd.conf", "v2/ldap-test/slapd.conf"))
pairs.append(("v2/audit-baseline-241/REPORT-baseline-241-fa.md",
              "v2/audit-baseline-241/REPORT-baseline-241-fa.md"))
pairs.append(("v2/audit-baseline-241/smoke.py", "v2/audit-baseline-241/smoke.py"))

# --- electron: only files already in the mirror ---
em = os.path.join(MIRROR, "v2", "electron")
if os.path.isdir(em):
    for name in sorted(os.listdir(em)):
        p = os.path.join(LIVE, "electron", name)
        if os.path.isfile(p):
            pairs.append((f"v2/electron/{name}", f"v2/electron/{name}"))

# --- agent-client: everything except dist/ ---
for root, dirs, fs in os.walk(os.path.join(LIVE_ROOT, "agent-client")):
    dirs[:] = [d for d in dirs if d != "dist"]
    for f in sorted(fs):
        full = os.path.join(root, f)
        rel = os.path.relpath(full, LIVE_ROOT)
        pairs.append((rel, rel))

# dedupe (keep first)
seen, uniq = set(), []
for mrel, lrel in pairs:
    if mrel in seen:
        print(f"DUP-PAIR (skipped): {mrel}")
        continue
    seen.add(mrel)
    uniq.append((mrel, lrel))
pairs = uniq

changed, new, same, problems, orphaned = [], [], [], [], []
for mrel, lrel in pairs:
    src = os.path.join(KB, lrel)
    dst = os.path.join(MIRROR, mrel)
    if not os.path.isfile(src):
        print(f"MISSING LIVE SOURCE: {lrel}")
        problems.append(f"missing-live:{lrel}")
        continue
    if os.path.islink(src) or (os.path.lexists(dst) and os.path.islink(dst)):
        print(f"SYMLINK (skipped): {lrel}")
        problems.append(f"symlink:{lrel}")
        continue
    if not is_utf8(src):
        print(f"NON-UTF8 (skipped): {lrel}")
        problems.append(f"non-utf8:{lrel}")
        continue
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if os.path.isfile(dst):
        if md5(dst) == md5(src):
            same.append(mrel)
            continue
        shutil.copy2(src, dst)
        changed.append(mrel)
    else:
        shutil.copy2(src, dst)
        new.append(mrel)

# orphans: mirror files in tracked dirs whose live source is gone
live_set = {l for _, l in pairs}
for mrel, lrel in list(pairs):
    pass
tracked_mirror_dirs = ["v2/work", "v2/driver", "v2/docs", "v2", "v2/mizito-guide",
                       "v2/server", "v2/ldap-test", "v2/audit-baseline-241",
                       "v2/electron", "agent-client"]
mirror_tracked = set()
for d in tracked_mirror_dirs:
    base = os.path.join(MIRROR, d)
    if not os.path.isdir(base):
        continue
    for root, dirs, fs in os.walk(base):
        dirs[:] = [d for d in dirs if d not in ("__pycache__", "_verify", "vendor")]
        for f in fs:
            mirror_tracked.add(os.path.relpath(os.path.join(root, f), MIRROR))
pair_mirror = {m for m, _ in pairs}
for m in sorted(mirror_tracked - pair_mirror):
    # .b64 derived files and legacy files are expected mirror-only
    if m.endswith(".b64"):
        continue
    orphaned.append(m)

print(f"CHANGED={len(changed)} NEW={len(new)} SAME={len(same)} "
      f"PROBLEMS={len(problems)} ORPHANED={len(orphaned)}")
print("--- CHANGED ---")
for x in changed:
    print(" C", x)
print("--- NEW ---")
for x in new:
    print(" N", x)
print("--- ORPHANED (mirror-only, live gone) ---")
for x in orphaned:
    print(" O", x)
out = {"changed": changed, "new": new, "same": same,
       "problems": problems, "orphaned": orphaned}
with open(os.path.join(SCRATCH, "diff-v240.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print("wrote", os.path.join(SCRATCH, "diff-v240.json"))
