# -*- coding: utf-8 -*-
"""Generate a random-but-realistic roster for the KB app (v2.25, item 21).
Usernames ARE national IDs (per user order 24 Aban 1405). National IDs are
RANDOM placeholders with a valid check digit - they must be replaced with the
real staff codes before production use. Output: JSON + Markdown table.
"""
import json, random, os

random.seed(20261115)

FIRST_M = ["علی", "محمد", "رضا", "حسین", "امیر", "سعید", "مهدی", "جواد", "حمید", "بهروز",
           "فرهاد", "نیما", "کیان", "آرش", "پیمان", "ساسان", "میلاد", "عرفان", "سینا", "یاسر"]
FIRST_F = ["سارا", "مریم", "زهرا", "فاطمه", "نرگس", "الهه", "سمیرا", "لیلا", "آزاده", "پریسا",
           "مهسا", "نگار", "شیما", "رویا", "مینا", "هانیه", "ترانه", "ستاره", "غزاله", "نیلوفر"]
LAST = ["احمدی", "محمدی", "کریمی", "حسینی", "رضایی", "موسوی", "جعفری", "صادقی", "عزیزی",
        "قاسمی", "نظری", "اکبری", "رحیمی", "سلیمانی", "یوسفی", "توکلی", "شریفی", "مرادی",
        "غلامی", "کاظمی", "حیدری", "نادری", "فرجی", "بهادری", "رستمی", "امیری", "زارعی",
        "سلطانی", "ابراهیمی", "پارسا", "ملکی", "خانی", "داوودی", "شعبانی", "عسگری"]

def valid_national_id():
    while True:
        d = [random.randint(0, 9) for _ in range(9)]
        if len(set(d)) == 1:
            continue
        s = sum(di * (10 - i) for i, di in enumerate(d))
        r = s % 11
        check = r if r < 2 else 11 - r
        code = "".join(map(str, d)) + str(check)
        if len(set(code)) > 1:
            return code

firsts = random.sample(FIRST_M, 9) + random.sample(FIRST_F, 5)
random.shuffle(firsts)
lasts = random.sample(LAST, 14)
UNITS = ["شهرداری مرکزی", "منطقه ۱", "منطقه ۲", "منطقه ۳", "منطقه ۴", "منطقه ۵", "منطقه ۶"]
units = random.sample(UNITS * 2, 14)

# (roleId, post, departmentId, count)
PLAN = ([("role-op", "راهبر", "")] * 8
        + [("role-net", "کارشناس سخت‌افزار و شبکه", "dept-hw-net")] * 2
        + [("role-sw", "کارشناس نرم‌افزار", "dept-sw")] * 2
        + [("role-admin", "مدیر فناوری اطلاعات", "")]
        + [("role-guest", "مهمان", "")])

used_ids = set()
used_internal = set()
people = []
for i, (role_id, post, dept) in enumerate(PLAN):
    nid = valid_national_id()
    while nid in used_ids:
        nid = valid_national_id()
    used_ids.add(nid)
    internal = "21" + str(random.randint(10, 99))
    while internal in used_internal:
        internal = "21" + str(random.randint(10, 99))
    used_internal.add(internal)
    first, last = firsts[i], lasts[i]
    people.append({
        "id": nid,
        "username": nid,
        "nationalId": nid,
        "firstName": first,
        "lastName": last,
        "name": first + " " + last,
        "roleId": role_id,
        "post": post,
        "unit": units[i],
        "departmentId": dept,
        "internal": internal,
        "passwordTemp": "1234",
        "mustChange": True,
        "scopes": "all",
    })

out_dir = os.path.expanduser("~/workspace/kb-app")
with open(os.path.join(out_dir, "v2.25-REALISTIC-ROSTER.json"), "w", encoding="utf-8") as f:
    json.dump({"note": "RANDOM realistic placeholder roster - national IDs are random with valid check digits; replace with real staff codes before production use.",
               "passwordTemp": "1234 (mustChange=true for all)",
               "count": len(people), "people": people}, f, ensure_ascii=False, indent=2)

lines = ["# فهرست واقع‌نما (رندوم) — جایگزین حساب‌های تستی پایلوت (v2.25، آیتم ۲۱)",
         "",
         "نام کاربری همه = کد ملی. رمز موقت همه 1234 با mustChange=true (موقع اولین ورود عوض می‌شود).",
         "**کدهای ملی رندوم‌اند و فقط جای‌نگهدار واقع‌نما هستند؛ پیش از استقرار واقعی با کدهای واقعی پرسنل جایگزین شوند.**",
         "",
         "| # | نام | کد ملی (نام کاربری) | نقش | واحد | داخلی |",
         "|---|---|---|---|---|---|"]
ROLE_FA = {"role-op": "راهبر", "role-net": "کارشناس شبکه", "role-sw": "کارشناس نرم‌افزار",
           "role-admin": "مدیر", "role-guest": "مهمان"}
for i, p in enumerate(people, 1):
    lines.append("| %d | %s | %s | %s | %s | %s |" % (i, p["name"], p["nationalId"], ROLE_FA[p["roleId"]], p["unit"], p["internal"]))
lines += ["",
          "ترکیب: ۸ راهبر، ۲ کارشناس سخت‌افزار و شبکه، ۲ کارشناس نرم‌افزار، ۱ مدیر، ۱ مهمان.",
          "منبع ساخت: `gen_realistic_roster.py` (seed ثابت 20261115)."]
with open(os.path.join(out_dir, "v2.25-REALISTIC-ROSTER-fa.md"), "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")

print("wrote", len(people), "people")
for p in people:
    print(p["name"], p["nationalId"], p["roleId"], p["unit"])
