# patch_v236_fix13.py — تصحیح چک‌های v229 بعد از باتری full3.
# سه مورد، همه درایور (محصول دست نمی‌خورد):
#  ۱) V229-61 — فلیک برخورد کد ملی: nid61 با پایه '00998877' + دو رقم تصادفی
#     ساخته می‌شد؛ وقتی Date.now()%100 برابر ۲۱ می‌شد، کد دقیقاً '0099887721'
#     یعنی کد ملی کاربر تستی AD می‌شد و lookup ‏AD ‏adDn آن را پر می‌کرد
#     (در full3 دقیقاً همین شد: dn='cn=تست ای‌دی,...'). پایه به '00998866'
#     عوض شد — در آن بازه هیچ کاربر AD تستی نیست.
#  ۲) V229-67c — چک کهنه در برابر POOLAUTO (همان fix10 برای v228): مسیریابی
#     از routeTicketFor مرحله ۴ روی اعضای مؤثر pool-r2 می‌چرخد (اول نیما)،
#     نه شناسه ثابت فیکسچر 0000000002. assert عضویت در pool-r2 شد.
#  ۳) V229-68b — همان مورد، به‌علاوه ≠ فیکسچر فقط-منطقه-۱ (اثبات پیروی از
#     Office/OU تازه نه واحد ذخیره‌شده).
# Idempotent: اجرای دوم صفر OK.
import sys

PATH = '/home/hatch/workspace/kb-app/v2/driver/check-v229.js'

reps = []

# 1) V229-61 NID collision (v2.36-V229FIX)
reps.append((
"""  const nid61 = '00998877' + String(Date.now() % 100).padStart(2, '0');""",
"""  /* v2.36-V229FIX: base '00998866', not '00998877' — the old base could
     collide with the AD fixture nationalId '0099887721' (Date.now()%100
     == 21) and the AD lookup would fill adDn, failing the dn==='' assert.
     No AD test user lives in the 00998866xx range. */
  const nid61 = '00998866' + String(Date.now() % 100).padStart(2, '0');""",
))

# 2) V229-67c POOLAUTO (v2.36-V229FIX)
reps.append((
"""  const t67 = await createTicketViaUI(mvId, 'تست مسیریابی ابلاغ');
  check('V229-67c routing after the ablagh move: new ticket goes to the منطقه ۲ operator', t67 && t67.assignee === '0000000002' && t67.status === 'open', JSON.stringify(t67));""",
"""  const t67 = await createTicketViaUI(mvId, 'تست مسیریابی ابلاغ');
  /* v2.36-V229FIX: same as V228-67c — since v2.33 the save path routes via
     routeTicketFor stage 4, pool first (pool-r2 covers منطقه ۲), and v2.36
     POOLAUTO rotates over poolEffectiveMembers in roster order (seed ops
     first, fixture 0000000002 last), so the first pool pick is نیما, not
     the fixture. Assert pool-r2 membership. */
  const t67Pool = await evj(`(function(){ var p = (ticketPools || []).find(function(x){ return x.id === 'pool-r2'; }); return JSON.stringify({ members: p ? poolEffectiveMembers(p) : [] }); })()`);
  check('V229-67c routing after the ablagh move: new ticket goes to a منطقه ۲ pool member', t67 && t67.status === 'open' && (t67Pool.members || []).indexOf(t67.assignee) >= 0, JSON.stringify({ ticket: t67, poolMembers: t67Pool.members }));""",
))

# 3) V229-68b POOLAUTO (v2.36-V229FIX)
reps.append((
"""  const t68 = await createTicketViaUI(manId, 'تست مسیریابی ویرایش دستی');
  check('V229-68b routing after a manual Office/OU edit: new ticket goes to the منطقه ۲ operator even though the stored unit is still منطقه ۱', manRec === true && manVals.unit === 'منطقه ۱' && t68 && t68.assignee === '0000000002' && t68.status === 'open', JSON.stringify({ vals: manVals, ticket: t68 }));""",
"""  const t68 = await createTicketViaUI(manId, 'تست مسیریابی ویرایش دستی');
  /* v2.36-V229FIX: same pool routing as 67c (see above) — the governing
     rule is proved by the assignee being a pool-r2 (منطقه ۲) member while
     the stored unit is still منطقه ۱, not by an exact fixture id. */
  const t68Pool = await evj(`(function(){ var p = (ticketPools || []).find(function(x){ return x.id === 'pool-r2'; }); return JSON.stringify({ members: p ? poolEffectiveMembers(p) : [] }); })()`);
  check('V229-68b routing after a manual Office/OU edit: new ticket goes to a منطقه ۲ pool member even though the stored unit is still منطقه ۱', manRec === true && manVals.unit === 'منطقه ۱' && t68 && t68.status === 'open' && (t68Pool.members || []).indexOf(t68.assignee) >= 0 && t68.assignee !== '0000000001', JSON.stringify({ vals: manVals, ticket: t68, poolMembers: t68Pool.members }));""",
))

t = open(PATH, encoding='utf-8').read()
ok = 0
for old, new in reps:
    if new in t:
        print('SKIP (already applied):', old[:60].replace('\n', ' '))
    elif old not in t:
        print('FAIL: anchor not found:', old[:80].replace('\n', ' '))
        sys.exit(1)
    else:
        t = t.replace(old, new, 1)
        ok += 1
        print('OK:', old[:60].replace('\n', ' '))
open(PATH, 'w', encoding='utf-8').write(t)
print(f'patch_v236_fix13 done: {ok} applied')
