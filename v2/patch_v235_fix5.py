#!/usr/bin/env python3
# patch_v235_fix5.py — سید کهنه تست‌های Go ‏(AI): تست‌های triage/command با
# دسته‌های قدیمی (tc-hw/tc-sw/tc-net، «سخت‌افزار» با نیم‌فاصله) سید می‌شدند،
# ولی موک مشترک (fix3) حالا نام/شناسه تازه v2.35 را برمی‌گرداند و ai.go
# پاسخ را با دسته‌های زنده state اعتبارسنجی می‌کند -> «bad model reply» ‏(502)
# و ticket.create با tc-hardware در state کهنه -> ‏400. در full1 سبز بودند
# چون موک هنوز قدیمی بود؛ fix3 موک را تازه کرد و این سه تست را شکست.
# محصول درست است (دسته‌ها عمداً در v2.35 عوض شدند)؛ سید تست باید دنبال کند.
# Idempotent مثل patch_v235_fix4.py. مارکر: v2.35-GOTEST
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/
ZW = "\u200c"

def rep(path, old, new):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {path}: already applied')
        return 0
    if t.count(old) != 1:
        print(f'FAIL {path}: anchor count={t.count(old)} (want 1): {old[:100]!r}')
        sys.exit(1)
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {path}: {old[:70]!r} -> ...')
    return 1

n = 0
HW_OLD = "سخت" + ZW + "افزار"
SW_OLD = "نرم" + ZW + "افزار"
CATS_OLD = ('\t\tjson.RawMessage(`{"id":"tc-hw","name":"' + HW_OLD + '","slaFirstH":4,"slaResolveH":24}`),\n'
            '\t\tjson.RawMessage(`{"id":"tc-sw","name":"' + SW_OLD + '","slaFirstH":4,"slaResolveH":24}`),\n'
            '\t\tjson.RawMessage(`{"id":"tc-net","name":"شبکه","slaFirstH":2,"slaResolveH":8}`),')
CATS_NEW = ('\t\tjson.RawMessage(`{"id":"tc-hardware","name":"سخت افزار","slaFirstH":4,"slaResolveH":24}`), /*v2.35-GOTEST*/\n'
            '\t\tjson.RawMessage(`{"id":"tc-software","name":"نرم افزار","slaFirstH":4,"slaResolveH":24}`),\n'
            '\t\tjson.RawMessage(`{"id":"tc-network","name":"شبکه","slaFirstH":2,"slaResolveH":8}`),')

# ai_test.go — سید تیکت T-1 + دسته‌ها + assert تریاژ.
n += rep('work/ai_test.go',
         '"type":"incident","categoryId":"tc-hw"',
         '"type":"incident","categoryId":"tc-hardware" /*v2.35-GOTEST*/')
n += rep('work/ai_test.go', CATS_OLD, CATS_NEW)
n += rep('work/ai_test.go',
         'if tr.Category != "' + HW_OLD + '" || tr.CategoryID != "tc-hw" || tr.Priority != "urgent" {',
         'if tr.Category != "سخت افزار" || tr.CategoryID != "tc-hardware" || tr.Priority != "urgent" { /*v2.35-GOTEST*/')
n += rep('work/ai_test.go',
         't.Errorf("triage = %+v, want ' + HW_OLD + '/tc-hw/urgent", tr)',
         't.Errorf("triage = %+v, want سخت افزار/tc-hardware/urgent", tr)')

# ai_v29_test.go — سید دسته‌ها + mkTicket.
n += rep('work/ai_v29_test.go', CATS_OLD, CATS_NEW)
n += rep('work/ai_v29_test.go',
         '"type":"incident","categoryId":"tc-hw"',
         '"type":"incident","categoryId":"tc-hardware" /*v2.35-GOTEST*/')

print(f'TOTAL fix5: {n} (marker v2.35-GOTEST)')
