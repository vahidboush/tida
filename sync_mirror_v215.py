#!/usr/bin/env python3
"""Sync the repo mirror (repo-src/) from the live tree (v2/) for the v2.15 GitHub sync.

Extends sync_mirror_v27.py for v2.8-v2.15. Mapping live -> mirror (repo paths):
- v2/work/* -> v2/work/*  (Go server, template, client, portal, built-v2.html,
  patches, crypto-scratch, book-chunks.json for RAG go:embed)
  NEVER copied from work/: kb-server, kb-server.test (binaries), vendor/,
  __pycache__/, _verify/, built-test-script.js, fresh-server-*.sh,
  template-patched.html, template-v3-pristine.bak
- v2/*.py, *.sh (root level, incl. package_v*.py + apply_patch_v214.py) -> v2/*
- v2/driver/* (repo-tracked drivers only + new v2.8-v2.15 version drivers) -> v2/driver/*
- v2/electron/{main,preload,package,smoke2} -> v2/electron/*
- v2/ldap-test/slapd.conf, v2/phonebook/* -> same
- v2/server/HA-README-fa.txt -> v2/server/HA-README-fa.txt (new in v2.15 zip)
- v2/*.md -> v2/docs/*.md ; v2/mizito-guide/guide-fa.html -> v2/docs/mizito-guide/
- README.md: edited directly in the mirror (NOT copied here)
- v2/kb-data.json: left untouched in the mirror (per sync decision)
Never copied: vendor/, staging/, dist/, binaries, logs, seed.ldif, screenshots,
agent-client/, android/, APK, driver results/shots/profiles, electron/index.html,
pilot-data/, build_test.py, built-v2.3.html, repro/probe/dbg scratch drivers.
Writes CHANGED/NEW/SAME lists to /tmp/v215-sync-diff.json for the push phase.
"""
import hashlib, json, os, shutil, sys

KB = os.path.expanduser("~/workspace/kb-app")
LIVE = os.path.join(KB, "v2")
MIRROR = os.path.join(KB, "repo-src")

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

WORK_SKIP_FILES = {"kb-server", "kb-server.test", "built-test-script.js",
                   "template-patched.html", "template-v3-pristine.bak"}
WORK_SKIP_DIRS = {"vendor", "__pycache__", "_verify"}

pairs = []
# work/ : all files except skip list (top level + crypto-scratch)
for name in sorted(os.listdir(os.path.join(LIVE, "work"))):
    p = os.path.join(LIVE, "work", name)
    if os.path.isfile(p) and name not in WORK_SKIP_FILES and not name.startswith("fresh-server-"):
        pairs.append((f"v2/work/{name}", f"work/{name}"))
for name in sorted(os.listdir(os.path.join(LIVE, "work", "crypto-scratch"))):
    p = os.path.join(LIVE, "work", "crypto-scratch", name)
    if os.path.isfile(p):
        pairs.append((f"v2/work/crypto-scratch/{name}", f"work/crypto-scratch/{name}"))
# v2 root scripts
for name in ("apply_patch.py", "build_v2.py", "run-v2.sh", "start-test-server.sh",
             "package_v244.py", "package_v27.py", "apply_patch_v214.py",
             "package_v2.py", "package_v21.py", "package_v22.py", "package_v23.py",
             "package_v24.py", "package_v25.py", "package_v26.py", "package_v28.py",
             "package_v29.py", "package_v210.py", "package_v211.py", "package_v213.py",
             "package_v214.py", "package_v215.py"):
    pairs.append((f"v2/{name}", name))
# docs (live root .md -> mirror v2/docs/)
for name in ("REPORT-fa.md", "SECURITY-AUDIT-fa.md", "lan-security-report-fa.md",
             "mizito-port-PLAN-fa.md", "soc2-readiness-fa.md", "soc2-test-checklist.md"):
    pairs.append((f"v2/docs/{name}", name))
pairs.append(("v2/docs/mizito-guide/guide-fa.html", "mizito-guide/guide-fa.html"))
# electron (tracked files only)
for name in ("main.js", "package.json", "preload.js", "smoke2.js"):
    pairs.append((f"v2/electron/{name}", f"electron/{name}"))
# ldap-test
pairs.append(("v2/ldap-test/slapd.conf", "ldap-test/slapd.conf"))
# phonebook
for name in ("directory.json", "main.js", "package.json", "phonebook.html"):
    pairs.append((f"v2/phonebook/{name}", f"phonebook/{name}"))
# server doc (new in v2.15 delivery zip)
pairs.append(("v2/server/HA-README-fa.txt", "server/HA-README-fa.txt"))
# driver: tracked ones (mirror list) + new v2.8-v2.15 version drivers
NEW_DRIVERS = ["check-v28.js", "check-v29.js", "check-v210.js", "check-v211.js",
               "check-v212.js", "check-v213.js", "check-v214.js", "check-v215.js",
               "visual-v212.js", "run-v28-only.sh", "run-v213-only.sh",
               "patch-v28-battery-fixes.py", "patch-v28-check-fixes.py",
               "patch-v28-dot.py", "patch-v28-kpi.py", "patch-v28-typetext.py"]
mirror_drivers = os.listdir(os.path.join(MIRROR, "v2", "driver"))
for name in sorted(set(mirror_drivers) | set(NEW_DRIVERS)):
    src = os.path.join(LIVE, "driver", name)
    if os.path.isfile(src):
        pairs.append((f"v2/driver/{name}", f"driver/{name}"))

changed, new, same, problems = [], [], [], []
for mrel, lrel in pairs:
    src = os.path.join(LIVE, lrel)
    dst = os.path.join(MIRROR, mrel)
    if not os.path.isfile(src):
        print(f"MISSING LIVE SOURCE: {lrel}")
        problems.append(f"missing-live:{lrel}")
        continue
    if os.path.islink(src) or os.path.islink(dst):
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

print(f"CHANGED={len(changed)} NEW={len(new)} SAME={len(same)} PROBLEMS={len(problems)}")
print("--- CHANGED ---")
for x in changed: print(" C", x)
print("--- NEW ---")
for x in new: print(" N", x)
with open("/tmp/v215-sync-diff.json", "w", encoding="utf-8") as f:
    json.dump({"changed": changed, "new": new, "same": same, "problems": problems},
              f, ensure_ascii=False, indent=1)
print("wrote /tmp/v215-sync-diff.json")
