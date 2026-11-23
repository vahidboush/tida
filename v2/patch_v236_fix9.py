# patch_v236_fix9.py — v2.36: به‌روزرسانی چک‌های کهنه در برابر رفتار تازه v2.36.
# V230-107: با TOPOHOME فرود پیش‌فرض بعد از ورود برای نقش‌های مجاز «نقشه سامانه»
# است، نه «خانه»؛ غیرسرپرست با دیپ‌لینک #supervisorLog باید روی نقشه فرود بیاید
# (نه روی لاگ سرپرست) — assert کهنه 'home' به 'topomap' برده شد.
# V233-18/19: با POOLAUTO چرخش روی اعضای مؤثر زنده است (poolEffectiveMembers)،
# نه اسنپ‌شات دو نفره memberIds؛ در فیکسچر تست همه ۸ راهبر ALL_UNITS دارند و
# فاطمه سلطانی (2585187594) هم عضو مؤثر pool-r2 است — assertها عضو مؤثر بودن
# و ردشدن از غایب را می‌سنجند، نه شناسه ثابت.
# Idempotent: اجرای دوم صفر OK می‌دهد.
import sys

REPS = [
    ('/home/hatch/workspace/kb-app/v2/driver/check-v230.js', [
        ("  check('V230-107 non-supervisor with #supervisorLog lands on home', opView.view === 'home', JSON.stringify(opView));",
         "  /* v2.36-TOPOHOME: فرود پیش‌فرض بعد از ورود برای نقش‌های مجاز نقشه است، نه خانه — غیرسرپرست فقط نباید به لاگ سرپرست برسد */\n  check('V230-107 non-supervisor with #supervisorLog lands on the map (TOPOHOME default)', opView.view === 'topomap', JSON.stringify(opView));"),
    ]),
    ('/home/hatch/workspace/kb-app/v2/driver/check-v233.js', [
        ("  const rLoc = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-suggest', requesterId: 'U-P023' }, false); return JSON.stringify(r); })()`);\n  check('V233-18 location routing: requester U-P023 (منطقه ۲) -> pool-r2 member (گروه)', (rLoc.assigneeId === '1149495006' || rLoc.assigneeId === '2442925281') && (rLoc.how || '').indexOf('گروه') >= 0, JSON.stringify(rLoc));",
         "  /* v2.36-POOLAUTO: چرخش روی اعضای مؤثر زنده است (poolEffectiveMembers) — در فیکسچر همه راهبرها ALL_UNITS دارند، پس عضو pool-r2 فقط دو نفره نیست */\n  const rLoc = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-suggest', requesterId: 'U-P023' }, false); var eff = poolEffectiveMembers(ticketPools.find(function(p){ return p.id === 'pool-r2'; })); return JSON.stringify({ assigneeId: r.assigneeId, how: r.how, eff: eff }); })()`);\n  check('V233-18 location routing: requester U-P023 (منطقه ۲) -> pool-r2 effective member (گروه)', rLoc.eff.indexOf(rLoc.assigneeId) >= 0 && (rLoc.how || '').indexOf('گروه') >= 0, JSON.stringify(rLoc));"),
        ("    var sub = routeSubstituteFor('1149495006');\n    var pick = routePoolPick(ticketPools.find(function(p){ return p.id === 'pool-r2'; }), false);\n    return JSON.stringify({sub: sub, pick: pick});",
         "    var sub = routeSubstituteFor('1149495006');\n    var pick = routePoolPick(ticketPools.find(function(p){ return p.id === 'pool-r2'; }), false);\n    var eff = poolEffectiveMembers(ticketPools.find(function(p){ return p.id === 'pool-r2'; }));\n    return JSON.stringify({sub: sub, pick: pick, eff: eff});"),
        ("  check('V233-19 absence: نیما غایب -> substitute بهروز, pool pick skips him', rAbs.sub === '2442925281' && rAbs.pick === '2442925281', JSON.stringify(rAbs));",
         "  /* v2.36-POOLAUTO: pick باید عضو مؤثر باشد و غایب (نیما) را رد کند — نه لزوماً بهروز، چون چرخش روی همه اعضای مؤثر است */\n  check('V233-19 absence: نیما غایب -> substitute بهروز, pool pick skips him', rAbs.sub === '2442925281' && rAbs.eff.indexOf(rAbs.pick) >= 0 && rAbs.pick !== '1149495006', JSON.stringify(rAbs));"),
    ]),
]

for path, reps in REPS:
    t = open(path, encoding='utf-8').read()
    ok = 0
    for old, new in reps:
        if new in t:
            print('SKIP (already applied): ' + path.split('/')[-1] + ' :: ' + old[:50])
            continue
        if old not in t:
            print('FAIL: anchor not found in ' + path + ': ' + old[:90])
            sys.exit(1)
        t = t.replace(old, new, 1)
        ok += 1
        print('OK: ' + path.split('/')[-1] + ' :: ' + old[:50])
    open(path, 'w', encoding='utf-8').write(t)
    print('patch_v236_fix9: %s: %d applied' % (path.split('/')[-1], ok))
