#!/usr/bin/env python3
"""Generate deterministic PILOT (fake-but-realistic) seed data for UNIFIED-v1.

Outputs (~/workspace/kb-app/unified-v1/pilot-data/):
  users.json (100), deliveries.json (30 deliveries), tickets.json (15),
  servers.json (20: 12 servers + 8 systems), roster.json (31),
  sup.json (supervisor password hash, pw '1234').
All names / national IDs / asset numbers / serials / phones are FABRICATED.
Real seed files under ~/workspace/your_files/payegeh-danesh-app/ are NOT
touched; build_unified.py injects these pilot files instead.
"""
import json, random, hashlib, secrets, os

OUT = os.path.dirname(os.path.abspath(__file__))
rng = random.Random(20261110)

FIRST_M = ['علی', 'محمد', 'رضا', 'حسین', 'مهدی', 'امیر', 'سعید', 'جواد', 'احمد', 'حسن',
           'محمود', 'عباس', 'بهنام', 'فرهاد', 'کیان', 'آرش', 'بابک', 'داریوش', 'سهراب',
           'پیمان', 'نیما', 'شهاب', 'کامران', 'فرید', 'میلاد', 'وحید', 'مصطفی', 'ابراهیم',
           'یوسف', 'کاظم', 'ناصر', 'جعفر', 'حمید', 'اصغر', 'اکبر', 'مجید', 'مسعود',
           'فرشید', 'سیاوش', 'بهروز', 'منصور', 'غلامرضا', 'عبدالله', 'طاها', 'عرفان',
           'پارسا', 'آریا', 'سام', 'رادین', 'بردیا', 'کیارش', 'امیرحسین', 'محمدرضا']
FIRST_F = ['مریم', 'زهرا', 'فاطمه', 'سارا', 'نرگس', 'الهه', 'سمیرا', 'لیلا', 'آزاده',
           'پریسا', 'نگار', 'شقایق', 'ترانه', 'مهسا', 'رویا', 'فرزانه', 'اعظم', 'طاهره',
           'معصومه', 'خدیجه', 'راضیه', 'سمیه', 'هدی', 'یاسمین', 'نیلوفر', 'بهار', 'آیدا',
           'درسا', 'هستی', 'مهرناز', 'شبنم', 'سحر', 'الهام', 'نازنین', 'آتنا', 'غزل',
           'محدثه', 'زینب', 'کوثر', 'ریحانه', 'فاطمه‌زهرا', 'ستاره', 'نگین', 'آرزو',
           'پگاه', 'مرضیه', 'سودابه', 'مینا', 'فرشته', 'نسرین']
LAST = ['رضایی', 'محمدی', 'حسینی', 'کریمی', 'احمدی', 'موسوی', 'جعفری', 'قاسمی',
        'صادقی', 'عزیزی', 'نادری', 'شریفی', 'توکلی', 'رستمی', 'اکبری', 'سلیمانی',
        'حیدری', 'مرادی', 'کاظمی', 'نجفی', 'باقری', 'صالحی', 'فرجی', 'یوسفی',
        'شعبانی', 'عسگری', 'رحیمی', 'امینی', 'نعمتی', 'خانی', 'بهرامی', 'سلطانی',
        'میرزایی', 'غلامی', 'رضوی', 'هاشمی', 'جلالی', 'کریمیان', 'احمدیان', 'محمدیان',
        'حسنی', 'علوی', 'فلاحی', 'زارعی', 'محمودی', 'عابدی', 'سعیدی', 'رحمتی',
        'قربانی', 'اسدی', 'شیرازی', 'تهرانی', 'اصفهانی', 'کرمانی', 'یزدی', 'تبریزی',
        'اردبیلی', 'گیلانی', 'مازندرانی', 'لرستانی', 'کردستانی', 'همدانی', 'قمی']
UNITS = ['مالی و اقتصادی', 'خدمات شهری', 'امور زیربنایی و حمل‌ونقل شهری',
         'برنامه‌ریزی و توسعه سرمایه انسانی', 'شهرسازی و معماری',
         'فرهنگی، اجتماعی و ورزشی', 'آتش‌نشانی و خدمات ایمنی',
         'عمران و بازآفرینی فضاهای شهری', 'مدیریت آرامستان‌ها',
         'سرمایه‌گذاری و مشارکت‌های مردمی', 'سیما، منظر و فضای سبز شهری',
         'مدیریت پسماند', 'مدیریت حمل‌ونقل بار و مسافر',
         'فناوری اطلاعات و ارتباطات', 'بازرسی', 'حراست', 'برنامه و بودجه',
         'خزانه‌داری', 'درآمدهای عمومی', 'ارتباطات و امور بین‌الملل',
         'مدیریت تشخیص و وصول درآمد', 'منطقه ۱', 'منطقه ۲', 'منطقه ۳',
         'منطقه ۴', 'منطقه ۵', 'منطقه ۶', 'حوزه شهردار و امور شورای شهر']
OFFICES = ['ساختمان مرکزی', 'ساختمان فناوری اطلاعات', 'ساختمان منطقه ۱',
           'ساختمان منطقه ۲', 'ساختمان منطقه ۳', 'ساختمان خدمات شهری',
           'دفتر حراست', 'ساختمان مالی']
POSTS = ['کارشناس', 'مدیر واحد', 'سرپرست', 'منشی', 'مسئول دفتر',
         'کارشناس فناوری اطلاعات', 'نگهبان', 'خدمات']
POST_W = [40, 8, 5, 10, 10, 15, 7, 5]
ACCESS_KEYS = ['a%02d' % i for i in range(1, 18)]
POST_TEMPLATE = ['a01', 'a04', 'a10']
STATUSES = ['در حال کار'] * 88 + ['مرخصی بلندمدت'] * 4 + ['مأموریت'] * 3 + ['بازنشسته'] * 3 + ['تعلیق از خدمت'] * 2


TR = {'ا':'a','ب':'b','پ':'p','ت':'t','ث':'s','ج':'j','چ':'ch','ح':'h','خ':'kh','د':'d','ذ':'z','ر':'r','ز':'z','ژ':'zh','س':'s','ش':'sh','ص':'s','ض':'z','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'gh','ک':'k','گ':'g','ل':'l','م':'m','ن':'n','و':'o','ه':'h','ی':'i','‌':'',' ':' ','‌':''}
def translit(s):
    return ''.join(TR.get(c, '') for c in s).replace(' ', '')
def fake_nid(seen):
    while True:
        n = str(rng.randint(1, 9)) + ''.join(rng.choice('0123456789') for _ in range(9))
        if n not in seen:
            seen.add(n)
            return n


def full(u):
    return (u['firstName'] + ' ' + u['lastName']).strip()


# ---------- 100 users ----------
users = []
used_names, used_nid = set(), set()
rng.shuffle(STATUSES)
for i in range(100):
    while True:
        fn = rng.choice(FIRST_M if rng.random() < 0.55 else FIRST_F)
        ln = rng.choice(LAST)
        if (fn, ln) not in used_names:
            used_names.add((fn, ln))
            break
    unit = UNITS[i % 28] if i < 56 else rng.choice(UNITS)
    post = rng.choices(POSTS, weights=POST_W)[0]
    extra = rng.sample([k for k in ACCESS_KEYS if k not in POST_TEMPLATE],
                       rng.choice([0, 0, 1, 1, 2, 3]))
    users.append({
        'id': 'U-P%03d' % (i + 1),
        'adDn': 'CN=%s %s,OU=People,DC=shahrdari,DC=local' % (fn, ln),
        'adSam': '',
        'nationalId': fake_nid(used_nid),
        'firstName': fn, 'lastName': ln,
        'unit': unit, 'ou': unit, 'office': rng.choice(OFFICES),
        'post': post, 'internalPhone': str(2101 + i),
        'status': STATUSES[i],
        'statusDate': '2026-%02d-%02d' % (rng.randint(8, 11), rng.randint(1, 28)),
        'returnDate': '',
        'accesses': [{'key': k, 'title': '', 'checked': k in POST_TEMPLATE + extra, 'note': ''}
                     for k in ACCESS_KEYS],
        'note': '',
    })
# sAMAccountName: first-initial '.' last-name transliterated (demo Latin)
_seen_sam = set()
for u in users:
    base = (translit(u['firstName'])[:1] + '.' + translit(u['lastName'])) or 'user'
    sam = base
    n = 2
    while sam in _seen_sam:
        sam = '%s%d' % (base, n); n += 1
    _seen_sam.add(sam)
    u['adSam'] = sam
# roster people get fitting posts
users[0]['post'] = 'مدیر واحد'
for j in range(1, 31):
    users[j]['post'] = 'کارشناس فناوری اطلاعات'

# ---------- roster: 1 manager + 10 operators + 10 SW + 10 HW experts ----------
def pw_hash(pw):
    salt = secrets.token_hex(16)
    h = hashlib.sha256((salt + '\n' + pw).encode('utf-8')).hexdigest()
    return salt, h


roster = []
mgr_salt, mgr_hash = pw_hash('1234')
roster.append({'id': 'R-P01', 'name': full(users[0]), 'salt': mgr_salt, 'hash': mgr_hash,
               'mustChange': False, 'username': full(users[0]), 'roleId': 'role-admin', 'scopes': []})
role_plan = [('role-op', 1, 11), ('role-sw', 11, 21), ('role-net', 21, 31)]
rid = 2
for role_id, a, b in role_plan:
    for j in range(a, b):
        s, h = pw_hash('1234')
        scopes = rng.sample(UNITS, rng.choice([3, 3, 4, 4, 5]))
        roster.append({'id': 'R-P%02d' % rid, 'name': full(users[j]), 'salt': s, 'hash': h,
                       'mustChange': False, 'username': full(users[j]),
                       'roleId': role_id, 'scopes': scopes})
        rid += 1
# v2.4: guest (role-guest) — first pilot user not on the roster (users[45])
g_salt, g_hash = pw_hash('1234')
roster.append({'id': 'R-GUEST', 'name': full(users[45]), 'salt': g_salt, 'hash': g_hash,
               'mustChange': False, 'username': full(users[45]),
               'roleId': 'role-guest', 'scopes': []})
sup_salt, sup_hash = pw_hash('1234')
sup = {'salt': sup_salt, 'hash': sup_hash, 'recoveryHash': None}

# ---------- 30 deliveries / ~140 items ----------
ITEM_TYPES = ['لپ‌تاپ و شارژر', 'تبلت', 'مانیتور', 'کیس', 'موس', 'کیبورد', 'پرینتر',
              'اسکنر', 'گوشی', 'مودم اینترنت', 'هارد اکسترنال', 'فلش', 'تلفن تحت شبکه',
              'هدست', 'وبکم', 'اسپیکر', 'سیم‌کارت', 'پاوربانک', 'روتر/سوئیچ',
              'رادیو وایرلس', 'توکن سامانه مزایدات']
ITEM_W = [22, 20, 10, 8, 6, 6, 5, 3, 4, 3, 3, 3, 4, 2, 2, 2, 2, 2, 2, 1, 1]


def fake_serial(item):
    if 'لپ' in item:
        return 'PF-' + ''.join(rng.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(7))
    if 'تبلت' in item:
        return 'SN' + ''.join(rng.choice('0123456789') for _ in range(8))
    if 'موبایل' in item or item == 'گوشی':
        return 'IMEI' + ''.join(rng.choice('0123456789') for _ in range(9))
    return ''.join(rng.choice('ABCDEFGHJKLMNPQRSTUVWXYZ0123456789') for _ in range(10))


used_asset = set()


def fake_asset():
    while True:
        a = '66' + ''.join(rng.choice('0123456789') for _ in range(7))
        if a not in used_asset:
            used_asset.add(a)
            return a


deliveries = []
all_items = []  # (delivIdx, itemIdx, item) for ticket linking
for di in range(30):
    u = users[31 + di]
    n_items = rng.choice([3, 4, 4, 5, 5, 6])
    items = []
    for _ in range(n_items):
        it = rng.choices(ITEM_TYPES, weights=ITEM_W)[0]
        st = rng.choices(['delivered', 'stock', 'repair', 'retired'],
                         weights=[90, 5, 3, 2])[0]
        items.append({'item': it, 'checked': st == 'delivered',
                      'serial': fake_serial(it), 'asset': fake_asset(),
                      'status': st, 'benFirst': '', 'benLast': '', 'benNid': ''})
        all_items.append((di, len(items) - 1, items[-1]))
    region = u['unit'] if u['unit'].startswith('منطقه') else ''
    deliveries.append({
        'id': 'D-P%02d' % (di + 1),
        'nationalId': u['nationalId'], 'firstName': u['firstName'], 'lastName': u['lastName'],
        'region': region, 'organization': 'شهرداری اراک',
        'unit': u['unit'],
        'location': '%s - طبقه %d - اتاق %d' % (u['office'], rng.randint(1, 3), rng.randint(101, 320)),
        'date': '2026-%02d-%02d' % (rng.randint(8, 11), rng.randint(1, 28)),
        'items': items, 'note': '', 'beneficiary': '',
    })
# ~12 items get an explicit DIFFERENT beneficiary (manual override demo)
for (di, ii, it) in rng.sample(all_items, 12):
    bu = rng.choice(users)
    it['benFirst'] = bu['firstName']
    it['benLast'] = bu['lastName']
    it['benNid'] = bu['nationalId']
    it['benAuto'] = False

# ---------- 10 contractors ----------
CONTRACTORS = [
    {'name': 'مهندس آرش صادقی', 'company': 'شرکت فناوری اطلاعات آریا', 'phone': '09123456701'},
    {'name': 'مهندس سارا موسوی', 'company': 'شرکت رایانش نوین پارس', 'phone': '09123456702'},
    {'name': 'علی کریمی', 'company': 'پیمانکار شبکه پارس', 'phone': '09123456703'},
    {'name': 'مهندس بهنام رستمی', 'company': 'شرکت داده‌پردازان اراک', 'phone': '09123456704'},
    {'name': 'رضا احمدی', 'company': 'تعمیرات تخصصی رایانه پیشرو', 'phone': '09123456705'},
    {'name': 'مهندس نگار شریفی', 'company': 'شرکت امنیت سایبری حصین', 'phone': '09123456706'},
    {'name': 'حسین توکلی', 'company': 'خدمات کابل‌کشی و زیرساخت آوا', 'phone': '09123456707'},
    {'name': 'مهندس مریم قاسمی', 'company': 'شرکت نرم‌افزاری سپهر', 'phone': '09123456708'},
    {'name': 'جواد عزیزی', 'company': 'پشتیبانی سرور و دیتاسنتر مهر', 'phone': '09123456709'},
    {'name': 'مهندس الهه نادری', 'company': 'شرکت مشاوره فناوری اطلاعات تدبیر', 'phone': '09123456710'},
]

# ---------- 20 servers/systems: 12 servers + 8 systems ----------
SRV_DEFS = [
    ('سرور اتوماسیون اداری', '192.168.10.11', 443, 'فناوری اطلاعات و ارتباطات'),
    ('سرور مالی و ذی‌حسابی', '192.168.10.12', 1433, 'مالی و اقتصادی'),
    ('سرور فایل و اشتراک', '192.168.10.13', 445, 'فناوری اطلاعات و ارتباطات'),
    ('سرور دامین (AD)', '192.168.10.14', 389, 'فناوری اطلاعات و ارتباطات'),
    ('سرور ایمیل سازمانی', '192.168.10.15', 25, 'فناوری اطلاعات و ارتباطات'),
    ('سرور وب شهرداری', '192.168.10.16', 443, 'فناوری اطلاعات و ارتباطات'),
    ('سرور GIS و نقشه', '192.168.10.17', 80, 'شهرسازی و معماری'),
    ('سرور دوربین مداربسته', '192.168.10.18', 8080, 'حراست'),
    ('سرور آنتی‌ویروس', '192.168.10.19', 8080, 'فناوری اطلاعات و ارتباطات'),
    ('سرور دیتابیس', '192.168.10.20', 5432, 'فناوری اطلاعات و ارتباطات'),
    ('سرور بکاپ', '192.168.10.21', 22, 'فناوری اطلاعات و ارتباطات'),
    ('سرور مانیتورینگ', '192.168.10.22', 3000, 'فناوری اطلاعات و ارتباطات'),
]
SYS_DEFS = [
    ('سامانه اتوماسیون اداری', 'http://automation.arak.ir', 0),
    ('سامانه مالی و ذی‌حسابی', 'http://finance.arak.ir', 1),
    ('سامانه شهرسازی', 'http://shahrsazi.arak.ir', 6),
    ('سامانه درآمد و عوارض', 'http://income.arak.ir', 1),
    ('سامانه مدیریت پسماند', 'http://pasmand.arak.ir', 0),
    ('سامانه حمل‌ونقل بار و مسافر', 'http://transport.arak.ir', 0),
    ('سامانه منابع انسانی', 'http://hr.arak.ir', 0),
    ('سامانه آرشیو اسناد', 'http://archive.arak.ir', 2),
]
servers = []
for si, (name, host, port, unit) in enumerate(SRV_DEFS):
    owner = users[rng.randint(0, 30)]
    req = users[rng.randint(31, 99)]
    cons = []
    if si < 10:
        c = CONTRACTORS[si]
        cons.append({'name': c['name'], 'contact': c['phone'] + ' (' + c['company'] + ')',
                     'note': 'پشتیبانی و نگهداری'})
    if si in (0, 6):
        c = CONTRACTORS[9 - si]
        cons.append({'name': c['name'], 'contact': c['phone'] + ' (' + c['company'] + ')',
                     'note': 'مشاوره'})
    la = None
    if si in (0, 1, 6, 9):
        di, ii, it = rng.choice(all_items)
        la = {'delivId': deliveries[di]['id'], 'itemId': it.get('id') or '', 'label': it['item']}
    servers.append({
        'id': 'SV-P%02d' % (si + 1), 'name': name, 'kind': 'server', 'host': host, 'port': port,
        'address': '', 'unit': unit, 'location': 'اتاق سرور - ساختمان فناوری اطلاعات',
        'ownerId': owner['id'], 'ownerName': full(owner),
        'requesterId': req['id'], 'requesterName': full(req),
        'backup': rng.choice(['روزانه ساعت ۲۳:۰۰', 'روزانه ساعت ۰۲:۰۰', 'هفتگی جمعه‌ها', 'روزانه + ماهانه']),
        'linkedAssetRef': la, 'linkedServerId': '',
        'accesses': [{'title': 'دسترسی ادمین سرور', 'note': 'فقط راهبرها'},
                    {'title': 'دسترسی مانیتورینگ', 'note': 'خواندن وضعیت'}],
        'resources': [{'title': 'پردازنده: ۸ هسته', 'note': ''},
                       {'title': 'حافظه: ۳۲ گیگابایت', 'note': ''},
                       {'title': 'دیسک: ۲ ترابایت', 'note': ''}],
        'contractors': cons,
        'pam': [{'account': 'admin', 'scope': 'دسترسی کامل مدیریتی', 'note': 'در PAM ثبت شده'},
                {'account': 'svc-backup', 'scope': 'فقط بکاپ', 'note': ''}],
        'remote': [{'method': 'RDP', 'detail': host + ':3389', 'note': 'فقط از VPN'},
                   {'method': 'SSH', 'detail': host + ':22', 'note': 'کلید عمومی'}],
        'status': 'unknown', 'lastCheck': '', 'latencyMs': None, 'checks': [],
        'note': '', 'createdAt': '2026-11-09T08:00:00.000Z',
    })
for yi, (name, addr, srv_idx) in enumerate(SYS_DEFS):
    owner = users[rng.randint(0, 30)]
    req = users[rng.randint(31, 99)]
    cons = []
    if yi in (1, 4):
        c = CONTRACTORS[yi + 2]
        cons.append({'name': c['name'], 'contact': c['phone'] + ' (' + c['company'] + ')',
                     'note': 'پشتیبانی سامانه'})
    servers.append({
        'id': 'SV-P%02d' % (13 + yi), 'name': name, 'kind': 'system', 'host': '',
        'port': 80, 'address': addr, 'unit': servers[srv_idx]['unit'],
        'location': 'روی ' + servers[srv_idx]['name'],
        'ownerId': owner['id'], 'ownerName': full(owner),
        'requesterId': req['id'], 'requesterName': full(req),
        'backup': rng.choice(['روزانه ساعت ۲۳:۰۰', 'هفتگی جمعه‌ها']),
        'linkedAssetRef': None, 'linkedServerId': servers[srv_idx]['id'],
        'accesses': [{'title': 'دسترسی کاربری سامانه', 'note': 'با یوزر AD'},
                    {'title': 'دسترسی مدیر سامانه', 'note': 'فقط سرپرست'}],
        'resources': [{'title': 'پایگاه داده اختصاصی', 'note': ''}],
        'contractors': cons,
        'pam': [{'account': 'sysadmin', 'scope': 'مدیریت سامانه', 'note': 'در PAM ثبت شده'}],
        'remote': [{'method': 'پنل وب', 'detail': addr, 'note': ''}],
        # Last-known state at packaging time: reachable when last checked
        # (10 Nov 06:30 UTC). The live monitor refreshes it on its cycle;
        # physical servers stay 'unknown' (IPs are not browser-probable).
        'status': 'up', 'lastCheck': '2026-11-10T06:30:00.000Z', 'latencyMs': 42,
        'checks': [{'ts': '2026-11-10T06:30:00.000Z', 'ok': True, 'ms': 42}],
        'note': '', 'createdAt': '2026-11-09T08:00:00.000Z',
    })

# ---------- 15 tickets ----------
TICKET_DEFS = [
    ('پرینتر طبقه دوم چاپ نمی‌کند', 'tc-hw', 'incident', 'high', 'new', True, ''),
    ('اینترنت واحد مالی قطع است', 'tc-net', 'incident', 'urgent', 'open', False, ''),
    ('نصب نرم‌افزار اتوماسیون روی لپ‌تاپ تازه', 'tc-sw', 'request', 'medium', 'open', False, ''),
    ('فراموشی رمز ورود به سامانه', 'tc-acc', 'access', 'medium', 'open', False, ''),
    ('کند شدن سیستم حسابداری', 'tc-sys', 'incident', 'high', 'open', False, ''),
    ('خرابی هارد لپ‌تاپ', 'tc-hw', 'incident', 'urgent', 'open', False, ''),
    ('عدم دسترسی به پوشه اشتراکی', 'tc-net', 'incident', 'medium', 'pending', False, ''),
    ('به‌روزرسانی آنتی‌ویروس', 'tc-sec', 'request', 'low', 'pending', False, ''),
    ('قطع تلفن داخلی دفتر', 'tc-net', 'incident', 'high', 'resolved', False, ''),
    ('درخواست دسترسی به سامانه GIS', 'tc-acc', 'access', 'medium', 'resolved', False, ''),
    ('خطای ورود به اتوماسیون', 'tc-sys', 'incident', 'medium', 'resolved', False, ''),
    ('تعویض باتری لپ‌تاپ', 'tc-hw', 'request', 'low', 'closed', True, ''),
    ('مشکل وای‌فای سالن جلسات', 'tc-net', 'incident', 'medium', 'closed', False, ''),
    ('نصب پرینتر تازه در دفتر', 'tc-hw', 'request', 'low', 'closed', True, ''),
    ('بازیابی فایل حذف‌شده', 'tc-sw', 'incident', 'high', 'closed', False, ''),
]
CAT_SLA = {'tc-hw': (4, 24), 'tc-sw': (4, 24), 'tc-net': (2, 8),
           'tc-sys': (4, 24), 'tc-acc': (2, 8), 'tc-sec': (2, 8)}
MSG_TEXTS = [
    'سلام، مشکل از صبح امروز شروع شده و هنوز حل نشده است.',
    'بررسی شد؛ لطفاً سیستم را یک بار ری‌استارت کنید و نتیجه را بگویید.',
    'ری‌استارت انجام شد ولی مشکل باقی است.',
    'قطعه معیوب تعویض شد؛ لطفاً تست کنید.',
    'تست شد، مشکل حل شده است. ممنون.',
]
tickets = []
op_ids = [r['id'] for r in roster[1:]]
for ti, (title, cat, typ, prio, status, need_asset, _) in enumerate(TICKET_DEFS):
    req = users[rng.randint(31, 99)]
    # Open/pending/new tickets are recent (10 Nov) so the live SLA picture
    # at presentation time is realistic; resolved/closed keep the 1-9 Nov spread.
    day = 10 if status in ('new', 'open', 'pending') else 1 + ti % 9
    created = '2026-11-%02dT%02d:%02d:00.000Z' % (day, rng.randint(8, 16), rng.randint(0, 59))
    asset = None
    server_id = ''
    if need_asset:
        di, ii, it = rng.choice(all_items)
        asset = {'delivId': deliveries[di]['id'], 'itemId': it.get('id') or '',
                 'label': it['item'] + ' (' + (it.get('asset') or '') + ')'}
    if cat in ('tc-net', 'tc-sys'):
        server_id = rng.choice(servers)['id']
    msgs = []
    n_msg = 1 if status == 'new' else rng.randint(2, 4)
    for mi in range(n_msg):
        if mi % 2 == 0:
            author = {'id': req['id'], 'name': full(req)}
        else:
            author = {'id': op_ids[ti % len(op_ids)], 'name': roster[1 + ti % 30]['name']}
        msgs.append({'id': 'M-P%02d-%d' % (ti + 1, mi + 1),
                     'authorId': author['id'],
                     'authorName': author['name'],
                     'kind': 'public' if mi % 2 == 0 else 'internal',
                     'text': MSG_TEXTS[mi % len(MSG_TEXTS)],
                     'ts': created, 'attachments': []})
    first_h, res_h = CAT_SLA[cat]
    from datetime import datetime, timedelta
    # All ticket times are relative to `created` (never a fixed 09:00 base,
    # which put first responses BEFORE creation for afternoon tickets):
    # first response 0.5-1.5h after creation, resolved 4-7h after — inside
    # every category SLA (first 2-4h, resolve 8-24h). Offsets derive from ti
    # so the RNG stream (and every later file) stays byte-identical.
    cdt = datetime.strptime(created, '%Y-%m-%dT%H:%M:%S.000Z')
    fmt = lambda d: d.strftime('%Y-%m-%dT%H:%M:%S.000Z')
    t = {'id': 'T-P%02d' % (ti + 1), 'code': 'T-1405-%04d' % (ti + 1), 'title': title,
         'desc': 'شرح تیکت پایلوت: ' + title, 'type': typ, 'categoryId': cat,
         'priority': prio, 'status': status, 'requesterId': req['id'],
         'assetRef': asset, 'accessKey': '', 'serverId': server_id,
         'assigneeId': op_ids[(ti - 1) % len(op_ids)] if status != 'new' else '',  # ti=1 -> R-P02
         'createdAt': created, 'updatedAt': created,
         'firstResponseAt': fmt(cdt + timedelta(hours=0.5 + (ti % 3) * 0.5)) if status != 'new' else '',
         'resolvedAt': fmt(cdt + timedelta(hours=4 + (ti % 4))) if status in ('resolved', 'closed') else '',
         'closedAt': fmt(cdt + timedelta(days=1)) if status == 'closed' else '',
         'solution': 'مشکل بررسی و رفع شد.' if status in ('resolved', 'closed') else '',
         'slaFirstDue': fmt(cdt + timedelta(hours=first_h)),
         'slaResolveDue': fmt(cdt + timedelta(hours=res_h)),
         'slaPausedMs': 0, 'pendingSince': '',
         'kbIds': [], 'messages': msgs,
         'history': [{'ts': created, 'actor': full(req), 'text': 'تیکت ثبت شد.'}],
         'followUpOf': ''}
    tickets.append(t)

# ---------- 24 network equipment items (item 11) ----------
NETEQ_TYPES = [('سوییچ', 8), ('رادیو', 4), ('رک', 3), ('سرور', 2), ('هاب', 2),
               ('روتر', 2), ('اکسس‌پوینت', 2), ('فایروال', 1)]
NETEQ_NAMES = {
    'سوییچ': ['سوییچ سیسکو ۲۴ پورت', 'سوییچ اچ‌پی ۴۸ پورت', 'سوییچ میکروتیک', 'سوییچ سیسکو ۸ پورت'],
    'رادیو': ['رادیو وایرلس نقطه‌به‌نقطه', 'رادیو میکروتیک', 'رادیو لینک بین‌ساختمانی'],
    'رک': ['رک ۴۲ یونیت', 'رک ۲۷ یونیت', 'رک دیواری ۹ یونیت'],
    'سرور': ['سرور فیزیکی اچ‌پی', 'سرور فیزیکی دل'],
    'هاب': ['هاب ۸ پورت', 'هاب ۱۶ پورت'],
    'روتر': ['روتر میکروتیک', 'روتر سیسکو'],
    'اکسس‌پوینت': ['اکسس‌پوینت یوبیکیوتی', 'اکسس‌پوینت تی‌پی‌لینک'],
    'فایروال': ['فایروال فورتی‌گیت'],
}
NETEQ_LOC = ['اتاق سرور - ساختمان فناوری اطلاعات', 'ساختمان مرکزی - طبقه ۱',
             'ساختمان مرکزی - طبقه ۲', 'ساختمان منطقه ۱', 'ساختمان منطقه ۲',
             'سالن جلسات - ساختمان مرکزی', 'دفتر حراست']
neteq = []
ne_idx = 0
for typ, count in NETEQ_TYPES:
    for _ in range(count):
        ne_idx += 1
        cust = users[rng.choice(list(range(0, 31)) + list(range(31, 61)))]
        st = rng.choices(['active', 'stock', 'repair', 'retired'], weights=[85, 7, 5, 3])[0]
        neteq.append({
            'id': 'NE-P%02d' % ne_idx,
            'name': rng.choice(NETEQ_NAMES[typ]) + ' ' + str(ne_idx),
            'type': typ,
            'serial': fake_serial(typ),
            'assetNo': fake_asset(),
            'location': rng.choice(NETEQ_LOC),
            'unit': cust['unit'],
            'custodianId': cust['id'],
            'status': st,
            'note': '',
            'createdAt': '2026-11-09T08:00:00.000Z',
        })

# ---------- write ----------
def w(name, data):
    p = os.path.join(OUT, name)
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(name, len(data) if isinstance(data, list) else 'obj')


w('users.json', users)
w('deliveries.json', deliveries)
w('tickets.json', tickets)
w('servers.json', servers)
w('netequip.json', neteq)
# v2.7: responsibilities — which systems each expert owns (ابلاغ tickets
# route by this, never by personal name). R-P12..P21 are role-sw,
# R-P22..P31 are role-net.
RESP = {'R-P12': ['a04', 'a05'], 'R-P13': ['a12', 'a13'],
        'R-P14': ['a11', 'a16'], 'R-P15': ['a03', 'a06', 'a07'],
        'R-P16': ['a14', 'a15', 'a17'],
        'R-P22': ['a08', 'a09', 'a10'], 'R-P23': ['a09', 'a10'],
        'R-P24': ['a08', 'a01', 'a02']}
for _r in roster:
    _r['responsibilities'] = RESP.get(_r['id'], [])
w('roster.json', roster)
w('sup.json', sup)
print('items total:', sum(len(d['items']) for d in deliveries))
print('contractor rows total:', sum(len(s['contractors']) for s in servers),
      'distinct:', len({c['name'] for s in servers for c in s['contractors']}))
print('users with internalPhone:', sum(1 for u in users if u.get('internalPhone')))
print('roster by role:', {r: sum(1 for x in roster if x['roleId'] == r) for r in
                          ['role-admin', 'role-op', 'role-sw', 'role-net']})
print('ticket statuses:', {s: sum(1 for t in tickets if t['status'] == s) for s in
                          ['new', 'open', 'pending', 'resolved', 'closed']})
