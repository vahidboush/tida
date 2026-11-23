# patch_v236_fix8.py — v2.36: V224-2 (سیستم شعاع گوشه) + اصلاح اصطلاح «لجند» به «راهنما».
# ریشه V224-2: استایل نقشه (ساخته سازنده اول) شعاع‌ها را با پیکسل ثابت نوشته بود
# (8/10/6/12/9/7/14px) در حالی که قانون سراسری V224 می‌گوید هر border-radius
# باید var(--radius) باشد. پیش‌فرض --radius همان 12px است (v2.25-ROUND-DEFAULT)،
# پس ظاهر موکاپ با مقدار پیش‌فرض عیناً می‌ماند و با تنظیم شعاع کاربر هماهنگ می‌شود.
# اصلاح «لجند»: دستور کاربر ۲۲ نوامبر ۱۳:۳۵ EST — عنوان آن پنل در همه‌جا «راهنما» است.
# Idempotent: اجرای دوم صفر OK می‌دهد (SKIP وقتی متن تازه از قبل هست).
import sys

PATH = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
MARKER = 'v2.36-RADIUS'

REPS = [
    # --- V224-2: ۱۲ شعاع پیکسلی نقشه -> var(--radius) ---
    (".topo-toolbar input[type=search]{flex:1 1 180px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;",
     ".topo-toolbar input[type=search]{flex:1 1 180px;padding:7px 10px;border:1px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-toolbar select{padding:7px 10px;border:1px solid var(--line);border-radius:8px;",
     ".topo-toolbar select{padding:7px 10px;border:1px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-layers-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;background:var(--card);border:1px solid var(--line);border-radius:10px;",
     ".topo-layers-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;background:var(--card);border:1px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".chip-add{width:24px;height:24px;border:1px solid var(--line);background:var(--card);border-radius:6px;",
     ".chip-add{width:24px;height:24px;border:1px solid var(--line);background:var(--card);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-side-legend,.topo-side-signs{border:1px solid var(--line);border-radius:12px;",
     ".topo-side-legend,.topo-side-signs{border:1px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-leg-row .mini{width:26px;height:26px;border:1px solid var(--line);background:var(--card);border-radius:6px;",
     ".topo-leg-row .mini{width:26px;height:26px;border:1px solid var(--line);background:var(--card);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-wrap{flex:1;position:relative;border:1px solid var(--line);border-radius:12px;",
     ".topo-wrap{flex:1;position:relative;border:1px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-nodes .topo-node{position:absolute;left:0;top:0;width:260px;background:var(--card);border:1.5px solid var(--line);border-radius:12px;",
     ".topo-nodes .topo-node{position:absolute;left:0;top:0;width:260px;background:var(--card);border:1.5px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-nodes .topo-node .n-ico{flex:0 0 auto;width:34px;height:34px;border-radius:9px;",
     ".topo-nodes .topo-node .n-ico{flex:0 0 auto;width:34px;height:34px;border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-nodes .topo-node .grp-btn{margin-top:7px;width:100%;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;border:1px dashed var(--tc-group);color:var(--tc-group);background:transparent;border-radius:7px;",
     ".topo-nodes .topo-node .grp-btn{margin-top:7px;width:100%;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;border:1px dashed var(--tc-group);color:var(--tc-group);background:transparent;border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-card{position:absolute;z-index:5;width:320px;max-width:92%;background:var(--card);border:1px solid var(--line);border-radius:14px;",
     ".topo-card{position:absolute;z-index:5;width:320px;max-width:92%;background:var(--card);border:1px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    (".topo-ticket-row{display:flex;gap:6px;align-items:center;width:100%;text-align:right;background:var(--surface);border:1px solid var(--line);border-radius:8px;",
     ".topo-ticket-row{display:flex;gap:6px;align-items:center;width:100%;text-align:right;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius); /*v2.36-RADIUS*/"),
    # --- اصلاح اصطلاح: «لجند» یعنی «راهنما» (دستور کاربر ۲۲ نوامبر ۱۳:۳۵ EST) ---
    ("از لجند خط انتخاب کن و بین دو گره بکش.",
     "از راهنما خط انتخاب کن و بین دو گره بکش. /*v2.36-RAHNAMA: «لجند» یعنی «راهنما»*/"),
]

t = open(PATH, encoding='utf-8').read()
ok = 0
for old, new in REPS:
    if new in t:
        print('SKIP (already applied): ' + old[:60])
        continue
    if old not in t:
        print('FAIL: anchor not found: ' + old[:80])
        sys.exit(1)
    t = t.replace(old, new, 1)
    ok += 1
    print('OK: ' + old[:60])
open(PATH, 'w', encoding='utf-8').write(t)
print('patch_v236_fix8: %d applied, %d total reps' % (ok, len(REPS)))
