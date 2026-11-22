#!/usr/bin/env python3
"""v2.32 fix patch 2 (driver-found, run 3): three client bugs in the AD
group-access / sync feature (§2(د) + item 44).

FIX3 — adRefreshStatus never sends the session token: store._fetch only
forwards a token that is in the URL (?token=, moved to the X-KB-Token
header) or in opts.headers, so the status fetch was always the public
one — the cache never got perms/fieldPerms/settings and every non-sup
role looked denied client-side (nav hidden, all form fields locked),
even after the supervisor granted the ticks. Send the token with the
same ?token= pattern store.init() uses (SEC-AUDIT-M7: _fetch strips it
into the header, the URL stays clean).

FIX4 — adFieldShow/adFieldSynced look up RECORD keys in an AD-keyed
map: the server's fieldShow/fieldSync are keyed by AD attribute
(telephoneNumber, title, mail, distinguishedName, sAMAccountName) but
the form helpers were given record keys (internalPhone, post, email,
adDn, adSam), so every lookup missed and show was always true / synced
always false — the email field never hid and the «change it in AD»
hint never appeared. Translate record key -> AD key first; a record
field with no AD counterpart keeps the safe default (visible, not
synced).

FIX5 — adSyncNow's poll loop breaks on the first !syncRunning: the
cycle starts async after the POST, so the first poll (2s) can see
syncRunning=false before the cycle even begins — the loop exits, the
line keeps saying «no sync yet» after a completed run. Break when the
recorded lastSyncAt CHANGES instead.

Markers: v2.32-ADACCESS-FIX. Idempotent; fail-loud on a missing anchor.
After applying, rebuild with python3 build_v2.py [--clean] and re-run
the battery.
Usage: python3 patch_v232_fix2.py
"""
import sys

TEMPLATE = 'work/template-v2.html'


def rep(text, old, new, skip=None):
    if skip is not None and skip in text:
        print('SKIP (already applied): %s' % skip[:60])
        return text, 0
    if new in text:
        print('SKIP (new already present): %s' % new[:60])
        return text, 0
    if old not in text:
        print('FAIL anchor not found: %s' % old[:90])
        sys.exit(1)
    return text.replace(old, new, 1), 1


def main():
    with open(TEMPLATE, encoding='utf-8') as f:
        text = f.read()
    n = 0
    # FIX3: send the session token with the AD status refresh.
    text, c = rep(text,
        "    const r = await store._fetch('/api/ad/status', {}, 4000);",
        "    /* v2.32-ADACCESS-FIX: send the session token (the ?token= pattern store.init() uses; _fetch moves it to the X-KB-Token header) — without it the status is the public one and the cache never gets perms/fieldPerms/settings, so every non-sup role looks denied client-side. */\n    const _tok = (typeof admin !== 'undefined' && admin.token) ? ('?token=' + encodeURIComponent(admin.token)) : '';\n    const r = await store._fetch('/api/ad/status' + _tok, {}, 4000);",
        skip="v2.32-ADACCESS-FIX: send the session token")
    n += c
    # FIX4: translate record-field keys to AD keys in the form helpers.
    text, c = rep(text,
        "function adFieldShow(key) {\n  const fs = (adStatusCache && adStatusCache.fieldShow) || null;\n  if (!fs || fs[key] === undefined) return true;\n  return !!fs[key];\n}",
        "/* v2.32-ADACCESS-FIX: the server's fieldShow/fieldSync are keyed by AD attribute (telephoneNumber, title, mail, ...) while the form uses record keys (internalPhone, post, email, ...) — translate first, or every lookup misses and show is always true / synced always false. A record field with no AD counterpart keeps the safe default (visible, not synced). */\nconst AD_FORM_TO_AD_KEY = { internalPhone: 'telephoneNumber', post: 'title', email: 'mail', adDn: 'distinguishedName', adSam: 'sAMAccountName' };\nfunction adFieldShow(key) {\n  const ak = AD_FORM_TO_AD_KEY[key]; if (!ak) return true;\n  const fs = (adStatusCache && adStatusCache.fieldShow) || null;\n  if (!fs || fs[ak] === undefined) return true;\n  return !!fs[ak];\n}",
        skip="const AD_FORM_TO_AD_KEY = { internalPhone: 'telephoneNumber'")
    n += c
    text, c = rep(text,
        "function adFieldSynced(key) {\n  const fs = (adStatusCache && adStatusCache.fieldSync) || null;\n  return !!(fs && fs[key]);\n}",
        "function adFieldSynced(key) {\n  const ak = AD_FORM_TO_AD_KEY[key]; if (!ak) return false;\n  const fs = (adStatusCache && adStatusCache.fieldSync) || null;\n  return !!(fs && fs[ak]);\n}",
        skip="const ak = AD_FORM_TO_AD_KEY[key]; if (!ak) return false;")
    n += c
    # FIX5: poll the sync until the recorded last-sync changes.
    text, c = rep(text,
        "    for (let i = 0; i < 30; i++) {\n      await new Promise(r => setTimeout(r, 2000));\n      const j = await adRefreshStatus();\n      if (j && !j.syncRunning) break;\n    }",
        "    const _before = (adStatusCache && adStatusCache.settings && adStatusCache.settings.lastSyncAt) || '';\n    for (let i = 0; i < 30; i++) {\n      await new Promise(r => setTimeout(r, 2000));\n      const j = await adRefreshStatus();\n      /* v2.32-ADACCESS-FIX: break when the recorded last-sync CHANGES, not on the first !syncRunning — the cycle starts async after the POST, so the first poll can see syncRunning=false before the cycle even begins and the line would keep saying «no sync yet» after a completed run. */\n      if (j && j.settings && j.settings.lastSyncAt && j.settings.lastSyncAt !== _before) break;\n    }",
        skip="v2.32-ADACCESS-FIX: break when the recorded last-sync CHANGES")
    n += c
    with open(TEMPLATE, 'w', encoding='utf-8') as f:
        f.write(text)
    print('applied: %d' % n)


if __name__ == '__main__':
    main()
