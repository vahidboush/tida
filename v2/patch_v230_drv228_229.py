#!/usr/bin/env python3
# patch_v230_drv228_229.py — update check-v228.js and check-v229.js for the
# v2.30 employment-type model: V-2 marker dsWarnCorpAblagh -> v2.30-EMPTYPE;
# V-37 asserts the v2.28 setting is GONE; V-38/42 create users with ids
# (et-sherkati/et-rasmi); V-40 is the tick-based canAblagh warning now;
# the three other createUserViaUI callers pass 'et-rasmi'.
# Anchor-based, idempotent, fail-loud.
import sys

MARK = 'v2.30-DRV228'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def patch(path, v):
    s = open(path, encoding='utf-8').read()
    # -- V-2: marker --
    s = rep(s,
            f"""  check('V{v}-2 built HTML has the v2.28 feature markers', built.indexOf('kb-session-v1') >= 0 && built.indexOf('dsWarnCorpAblagh') >= 0 && built.indexOf('userDelivCheckoutBtn') >= 0 && built.indexOf('ensurePersonnelForRoster') >= 0);""",
            f"""  check('V{v}-2 built HTML has the v2.28 feature markers + v2.30 employment-type markers', built.indexOf('kb-session-v1') >= 0 && built.indexOf('v2.30-EMPTYPE') >= 0 && built.indexOf('userDelivCheckoutBtn') >= 0 && built.indexOf('ensurePersonnelForRoster') >= 0); /* v2.30-DRV228: dsWarnCorpAblagh is gone */""",
            f'drv{v}-2')
    # -- V-37: the setting is gone --
    s = rep(s,
            f"""  const corpSetting = await evj(`(function(){{
    var t = document.getElementById('dsWarnCorpAblagh'), tx = document.getElementById('dsWarnCorpAblaghText');
    return JSON.stringify({{ has: !!t && !!tx, on: t ? !!t.checked : false, text: tx ? tx.value : '' }});
  }})()`);
  check('V{v}-37 corporate-ابلاغ warning setting exists, ON by default, editable text', corpSetting.has === true && corpSetting.on === true && corpSetting.text === 'این نیرو شرکتی است و ابلاغ ندارد؛ ادامه بدهی؟', JSON.stringify(corpSetting));""",
            f"""  const corpSetting = await evj(`(function(){{
    var t = document.getElementById('dsWarnCorpAblagh'), tx = document.getElementById('dsWarnCorpAblaghText');
    return JSON.stringify({{ has: !!t || !!tx }});
  }})()`);
  check('V{v}-37 corporate-ابلاغ warning setting is gone (v2.30: tick-based canAblagh warning, no toggle)', corpSetting.has === false, JSON.stringify(corpSetting));""",
            f'drv{v}-37')
    # -- V-38: شرکتی user with the id --
    s = rep(s,
            f"""  const corpUser = await createUserViaUI('0099887704', 'تست', 'شرکتی', 'شرکتی');
  check('V{v}-38 شرکتی user created (prompt appears)', corpUser.promptShown === true && !!corpUser.id && corpUser.emp === 'شرکتی', JSON.stringify(corpUser));""",
            f"""  const corpUser = await createUserViaUI('0099887704', 'تست', 'شرکتی', 'et-sherkati');
  check('V{v}-38 شرکتی user created (prompt appears)', corpUser.promptShown === true && !!corpUser.id && corpUser.emp === 'et-sherkati', JSON.stringify(corpUser)); /* v2.30-DRV228 */""",
            f'drv{v}-38')
    # -- V-40: tick-based warning title --
    s = rep(s,
            f"""  check('V{v}-40 confirm=false stops the ابلاغ for a شرکتی person (warn, not a block — nothing saved)', abBlocked.n === abCount0.n && abBlocked.drawerOpen === true, JSON.stringify({{ before: abCount0.n, after: abBlocked }}));""",
            f"""  check('V{v}-40 confirm=false stops the ابلاغ for a شرکتی person (canAblagh tick warning, not a block — nothing saved)', abBlocked.n === abCount0.n && abBlocked.drawerOpen === true, JSON.stringify({{ before: abCount0.n, after: abBlocked }})); /* v2.30-DRV228 */""",
            f'drv{v}-40')
    # -- V-42: رسمی user with the id --
    s = rep(s,
            f"""  const offUser = await createUserViaUI('0099887705', 'تست', 'رسمی', 'رسمی');
  check('V{v}-42 رسمی user created (prompt appears)', offUser.promptShown === true && !!offUser.id && offUser.emp === 'رسمی', JSON.stringify(offUser));""",
            f"""  const offUser = await createUserViaUI('0099887705', 'تست', 'رسمی', 'et-rasmi');
  check('V{v}-42 رسمی user created (prompt appears)', offUser.promptShown === true && !!offUser.id && offUser.emp === 'et-rasmi', JSON.stringify(offUser)); /* v2.30-DRV228 */""",
            f'drv{v}-42')
    # -- Other createUserViaUI callers: 'رسمی' -> 'et-rasmi' --
    for nid, label in [('0099887740', 'انتقال'), ('0099887741', 'دستی'), ('0099887742', 'بی‌مسئول')]:
        s = rep(s,
                f"""createUserViaUI('{nid}', 'تست', '{label}', 'رسمی')""",
                f"""createUserViaUI('{nid}', 'تست', '{label}', 'et-rasmi')""",
                f'drv{v}-caller-{nid}')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/driver')
    patch('check-v228.js', 228)
    patch('check-v229.js', 229)
    print(f'patch_v230_drv228_229 ({MARK}) DONE')
