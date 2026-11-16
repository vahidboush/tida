#!/usr/bin/env python3
"""v2.25-BUG8-REAUTH-BODY: _fetch healed a 401 only for URL-token requests;
body-token POSTs never re-authed and never retried, so a password change
elsewhere stranded every body-token save.

Root cause (proven by diag-v225-varetire.js on the v2.25 build,
15 Nov 2026 — probe-v225-bug8b V-A):
- The supervisor changed their password in window B. The server revokes
  EVERY session token on a password change (SEC-AUDIT-H5), so window A's
  operator token died too.
- A retired SV-P03 400ms later. The record POST (/api/records) carries
  its token in the JSON BODY, not the URL — so `tok` (parsed from the
  URL) was null and the 401 branch in store._fetch (`r.status === 401
  && tok && ...`) never ran. v2RecordSave saw the bare 401, toasted
  "برای همگام‌سازی شبکه باید وارد شوی", returned true — and the edit
  stayed local (retired:true, version 7) forever. The server never moved
  (global stayed 7 for the whole 60s probe window).
- The re-auth itself works fine for operators (the pull's URL-token 401
  triggered v2ReauthOnce -> verify-operator 200 -> fresh token, and all
  later pulls were 200). Only the body-token POST missed the healing,
  because its retry path never existed.
- Affected callers: every POST that sends {token} in the body —
  /api/records (record saves), /api/state (whole-state saves),
  /api/history, roster sync, admin change, etc.

Fix (client, template only): in store._fetch, also read the token from
the JSON body when the URL has none (effective token = URL token or
body token). On a 401 with an effective token, re-auth once via
v2ReauthOnce and retry ONCE with the fresh token — replacing it in the
URL (URL-token case, as before) or in the body (body-token case,
re-serialised JSON). Login verify calls carry no token at all, so they
still never enter the branch (existing behaviour preserved). The 60s
cooldown on re-auth failure and the single-flight inside v2ReauthOnce
are unchanged.

Idempotent: re-running prints SKIP and changes nothing.
Fail-loud: any anchor missing or ambiguous exits non-zero.
"""
import pathlib
import sys

T = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
MARK = 'v2.25-BUG8-REAUTH-BODY'

OLD = """      const doReq = (token) => {
        const h = Object.assign({}, headers);
        if (token) h['X-KB-Token'] = token; else delete h['X-KB-Token'];
        return fetch(this._base() + p, Object.assign({ signal: ctrl.signal }, opts || {}, { headers: h }));
      };
      let r = await doReq(tok);
      /* v2.25-BUG8-REAUTH: a revoked token (password changed elsewhere) must
         heal itself: one transparent re-auth with the stored hash, then a
         single retry with the fresh token. Calls without a token (the login
         verify calls themselves) never enter this branch. */
      if (r.status === 401 && tok && typeof admin !== 'undefined' && admin.level && admin.level !== 'none'
          && (!admin._reauthNotBefore || Date.now() >= admin._reauthNotBefore)
          && typeof window.v2ReauthOnce === 'function') {
        let ok = false;
        try { ok = await window.v2ReauthOnce(); } catch (e) { ok = false; }
        if (ok && admin.token && admin.token !== tok) { try { r = await doReq(admin.token); } catch (e) {} }
        else if (!ok) { try { admin._reauthNotBefore = Date.now() + 60000; } catch (e) {} }
      }
      return r;
"""

NEW = """      const doReq = (token, bodyOverride) => {
        const h = Object.assign({}, headers);
        if (token) h['X-KB-Token'] = token; else delete h['X-KB-Token'];
        const o = Object.assign({ signal: ctrl.signal }, opts || {}, { headers: h });
        if (typeof bodyOverride !== 'undefined') o.body = bodyOverride;
        return fetch(this._base() + p, o);
      };
      let r = await doReq(tok);
      /* v2.25-BUG8-REAUTH-BODY: the token also travels in the JSON body
         for POSTs (/api/records, /api/state, /api/history, ...). A 401 on
         those must heal the same way as a URL-token 401 — otherwise a
         password change elsewhere strands every body-token save
         (probe-v225-bug8b V-A: the operator's retire 401'd, never
         retried, and stayed local forever while the server never moved).
         Login verify calls carry no token at all, so they still never
         enter this branch. */
      let bodyTok = null, bodyObj = null;
      if (!tok && opts && typeof opts.body === 'string') {
        try { bodyObj = JSON.parse(opts.body); if (bodyObj && typeof bodyObj.token === 'string') bodyTok = bodyObj.token; } catch (e) {}
      }
      const effTok = tok || bodyTok;
      /* v2.25-BUG8-REAUTH: a revoked token (password changed elsewhere) must
         heal itself: one transparent re-auth with the stored hash, then a
         single retry with the fresh token. Calls without a token (the login
         verify calls themselves) never enter this branch. */
      if (r.status === 401 && effTok && typeof admin !== 'undefined' && admin.level && admin.level !== 'none'
          && (!admin._reauthNotBefore || Date.now() >= admin._reauthNotBefore)
          && typeof window.v2ReauthOnce === 'function') {
        let ok = false;
        try { ok = await window.v2ReauthOnce(); } catch (e) { ok = false; }
        if (ok && admin.token && admin.token !== effTok) {
          try {
            if (tok) r = await doReq(admin.token);
            else if (bodyObj) { bodyObj.token = admin.token; r = await doReq(null, JSON.stringify(bodyObj)); }
          } catch (e) {}
        }
        else if (!ok) { try { admin._reauthNotBefore = Date.now() + 60000; } catch (e) {} }
      }
      return r;
"""


def rep(text, old, new, name):
    n = text.count(old)
    if n == 0:
        print(f'FAIL {name}: anchor not found')
        sys.exit(1)
    if n != 1:
        print(f'FAIL {name}: anchor found {n} times (want 1)')
        sys.exit(1)
    return text.replace(old, new)


def main():
    text = T.read_text()
    if MARK in text:
        print('SKIP: v2.25-BUG8-REAUTH-BODY already applied')
        return 0
    text = rep(text, OLD, NEW, 'store._fetch 401 branch')
    T.write_text(text)
    print('OK: v2.25-BUG8-REAUTH-BODY applied (store._fetch)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
