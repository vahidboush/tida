#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# patch_v236_fix10.py — رفع‌های درایور v228 (بعد از بازاجرای ایزوله v228 در v2.36)
# مارکر: v2.36-V228FIX
# ۱) V228-5/6/7: دیالوگ ورود فقط بعد از syncWithServer ناهمگام requireAdmin
#    باز می‌شود — روی سرور سرد گاهی بیش از ۶۰۰ms طول می‌کشد و خواب ثابت
#    درایور 'nodlg' می‌داد (در حالی که لاگین‌های بعدی همان اجرا سبز بودند؛
#    پروب: دیالوگ در ۲۵۴/۲۷۲ms آمد؛ lockout/session رد شد). رفع: نظرسنجی
#    (waitFor) تا ۵ ثانیه به‌جای خواب ثابت + ری‌ترای به‌جای بازگشت فوری.
# ۲) V228-67c/68b: چک‌های کهنه در برابر مسیریابی v2.33 + POOLAUTO v2.36 —
#    ذخیره تیکت از مرحله ۴ routeTicketFor می‌گذرد: اول pool (pool-r2 منطقه ۲
#    را پوشش می‌دهد)، بعد legacy RR. اعضای مؤثر pool-r2 به ترتیب roster
#    هستند (سید اول، فیکسچر 0000000002 آخر) پس pick اول نیما و دومی بهروز
#    است — رفتار محصول طبق طرح §۱۴ درست است. assert تازه: مسئول باید عضو
#    مؤثر pool-r2 باشد (نه دقیقاً 0000000002)؛ برای 68b اضافه: مسئول نباید
#    فیکسچرِ فقط-منطقه-۱ باشد (اثبات اینکه مسیریابی از Office/OU تازه
#    پیروی کرد، نه از واحد ذخیره‌شده منطقه ۱).
# idempotent: اجرای دوم صفر OK می‌دهد. فقط driver/check-v228.js را می‌زند.
import io, sys

P = 'driver/check-v228.js'

def rep(old, new, tag):
    return (old, new, tag)

REPS = [
    rep(
        """    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };""",
        """    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    /* v2.36-V228FIX: the login dialog opens only after requireAdmin's async
       syncWithServer finishes — on a cold server that can take >600ms, so
       the fixed sleep flaked 'nodlg' on the first login of the run while
       later logins in the same run passed. Poll for the dialog instead. */
    const dlgShown = await waitFor(async () => {
      const has = await ev(`(function(){ return !!document.getElementById('adminUser'); })()`);
      return has === 'true';
    }, 5000, 'login dialog for ' + user + ' (attempt ' + attempt + ')');
    if (!dlgShown) { log('loginAs ' + user + ' dialog never appeared; retrying'); if (attempt < 3) { await sleep(2000); continue; } return { ok: false, reason: 'nodlg' }; }
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };""",
        'loginAs-dialog-poll',
    ),
    rep(
        """  const t67 = await createTicketViaUI(mvId, 'تست مسیریابی ابلاغ');
  check('V228-67c routing after the ablagh move: new ticket goes to the منطقه ۲ operator', t67 && t67.assignee === '0000000002' && t67.status === 'open', JSON.stringify(t67));""",
        """  const t67 = await createTicketViaUI(mvId, 'تست مسیریابی ابلاغ');
  /* v2.36-V228FIX: since v2.33 the save path routes via routeTicketFor
     stage 4 — pool first (pool-r2 covers منطقه ۲), legacy RR only as a
     fallback — and v2.36 POOLAUTO rotates over poolEffectiveMembers in
     roster order (seed ops first, fixture 0000000002 last), so the first
     pool pick is نیما, not the fixture. Assert pool-r2 membership. */
  const t67Pool = await evj(`(function(){ var p = (ticketPools || []).find(function(x){ return x.id === 'pool-r2'; }); return JSON.stringify({ members: p ? poolEffectiveMembers(p) : [] }); })()`);
  check('V228-67c routing after the ablagh move: new ticket goes to a منطقه ۲ pool member', t67 && t67.status === 'open' && (t67Pool.members || []).indexOf(t67.assignee) >= 0, JSON.stringify({ ticket: t67, poolMembers: t67Pool.members }));""",
        'v228-67c-pool',
    ),
    rep(
        """  const t68 = await createTicketViaUI(manId, 'تست مسیریابی ویرایش دستی');
  check('V228-68b routing after a manual Office/OU edit: new ticket goes to the منطقه ۲ operator even though the stored unit is still منطقه ۱', manRec === true && manVals.unit === 'منطقه ۱' && t68 && t68.assignee === '0000000002' && t68.status === 'open', JSON.stringify({ vals: manVals, ticket: t68 }));""",
        """  const t68 = await createTicketViaUI(manId, 'تست مسیریابی ویرایش دستی');
  /* v2.36-V228FIX: same pool routing as 67c (see above) — the governing
     rule is proved by the assignee being a pool-r2 (منطقه ۲) member while
     the stored unit is still منطقه ۱, not by an exact fixture id. */
  const t68Pool = await evj(`(function(){ var p = (ticketPools || []).find(function(x){ return x.id === 'pool-r2'; }); return JSON.stringify({ members: p ? poolEffectiveMembers(p) : [] }); })()`);
  check('V228-68b routing after a manual Office/OU edit: new ticket goes to a منطقه ۲ pool member even though the stored unit is still منطقه ۱', manRec === true && manVals.unit === 'منطقه ۱' && t68 && t68.status === 'open' && (t68Pool.members || []).indexOf(t68.assignee) >= 0 && t68.assignee !== '0000000001', JSON.stringify({ vals: manVals, ticket: t68, poolMembers: t68Pool.members }));""",
        'v228-68b-pool',
    ),
]

def main():
    with io.open(P, encoding='utf-8') as f:
        text = f.read()
    ok = 0
    for old, new, tag in REPS:
        if new in text:
            print('SKIP (already applied): ' + tag)
            continue
        if old not in text:
            print('FAIL: anchor not found: ' + tag)
            sys.exit(1)
        text = text.replace(old, new, 1)
        ok += 1
        print('OK: ' + tag)
    if ok:
        with io.open(P, 'w', encoding='utf-8') as f:
            f.write(text)
    print('done: %d applied, %d skipped' % (ok, len(REPS) - ok))

if __name__ == '__main__':
    main()
