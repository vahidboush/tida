#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v233_fix1.py — v2.33 battery-full fix round (22 Nov 2026).
Marker: v2.33-FIX1. Idempotent (skip on the marker fragment inside each
replacement) and fail-loud (a missing anchor aborts with a non-zero exit).

ROOT CAUSE (proven from run-*.log, not guessed):
  The v2.33 ticket form intentionally dropped the `tAssignee` field
  (auto-routing: the employee never picks the assignee — item 46;
  the v2.33 driver itself asserts it in V233-11: "no tAssignee field").
  The three old drivers still did
  `document.getElementById('tAssignee').value = ''` when creating a
  ticket via the UI, so `getElementById` returned null and the
  renderer threw `TypeError: Cannot set properties of null
  (setting 'value')` — killing the whole driver mid-run:
    - unified: 23 PASS (U0a..U12) then DRIVER-ERROR at U13 (line 319)
    - v228: 71 PASS (up to V228-65) then V228 ERROR at V228-66
      (createTicketViaUI, line 644)
    - v229: 71 PASS (up to V229-65) then V229 ERROR at V229-66
      (createTicketViaUI, line 641)
  This is a DRIVER incompatibility, not a product bug: the template
  has no remaining `getElementById('tAssignee')` reference and
  `saveTicket()` routes via `routeTicketFor()` instead. No v2.33
  feature behaviour is changed by this patch.

FIXES (all in the drivers):
  FIX-A (unified U13/U14): drop the `tAssignee` assignment; after
    setting `tCategory`, dispatch `change` so `fillTicketTopics`
    refills the topic select, and set `tTopic` to '' (no specific
    topic) so routing stays category + location only — exactly what
    U13/U14 assert (round-robin by the requester's unit).
  FIX-B (v228/v229 createTicketViaUI): same — drop `tAssignee`,
    dispatch `change` on `tCategory`, set `tTopic` to ''. This
    keeps V228/V229-66/67/68 routing assertions purely
    location-based (a stale topic from another category could
    otherwise mis-route via a topic ownerRule).
"""
import sys


def rep(text, old, new, skip, label):
    if skip in text:
        print('SKIP  %s (already applied)' % label)
        return text, 0
    if old not in text:
        print('FAIL  %s: anchor not found' % label)
        sys.exit(1)
    if text.count(old) != 1:
        print('FAIL  %s: anchor not unique (%d)' % (label, text.count(old)))
        sys.exit(1)
    print('APPLY %s' % label)
    return text.replace(old, new), 1


def patch_file(path, reps):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    applied = 0
    for old, new, skip, label in reps:
        text, n = rep(text, old, new, skip, label)
        applied += n
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    return applied


def main():
    total = 0

    # FIX-B — v228 createTicketViaUI (V228-66 crash site).
    total += patch_file('driver/check-v228.js', [(
        """      document.getElementById('tCategory').value = 'tc-net';
      document.getElementById('tRequester').value = ${J(requesterId)};
      document.getElementById('tAssignee').value = '';""",
        """      document.getElementById('tCategory').value = 'tc-net';
      document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles: true})); /* v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */
      document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص — مسیریابی فقط دسته + مکان */
      document.getElementById('tRequester').value = ${J(requesterId)};
      /* v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */""",
        "v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد",
        'FIX-B v228 createTicketViaUI')])

    # FIX-B — v229 createTicketViaUI (V229-66 crash site).
    total += patch_file('driver/check-v229.js', [(
        """      document.getElementById('tCategory').value = 'tc-net';
      document.getElementById('tRequester').value = ${J(requesterId)};
      document.getElementById('tAssignee').value = '';""",
        """      document.getElementById('tCategory').value = 'tc-net';
      document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles: true})); /* v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */
      document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص — مسیریابی فقط دسته + مکان */
      document.getElementById('tRequester').value = ${J(requesterId)};
      /* v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */""",
        "v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد",
        'FIX-B v229 createTicketViaUI')])

    # FIX-A — unified U13 (crash site, line 319).
    total += patch_file('driver/check-unified.js', [(
        """    document.getElementById('tCategory').value = 'tc-hw';
    document.getElementById('tRequester').value = ${J(rrInfo.rqId)};
    document.getElementById('tAsset').value = ${J(rrInfo.assetOpt)};
    document.getElementById('tAssignee').value = '';""",
        """    document.getElementById('tCategory').value = 'tc-hw';
    document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles: true})); /* v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */
    document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص */
    document.getElementById('tRequester').value = ${J(rrInfo.rqId)};
    document.getElementById('tAsset').value = ${J(rrInfo.assetOpt)};
    /* v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */""",
        "v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */",
        'FIX-A unified U13'),
    # FIX-A — unified U14 (same removed field, line 334).
    (
        """      document.getElementById('tCategory').value = 'tc-net';
      document.getElementById('tRequester').value = rq2 ? rq2.id : '';
      document.getElementById('tAssignee').value = '';""",
        """      document.getElementById('tCategory').value = 'tc-net';
      document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles: true})); /* v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */
      document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص — مسیریابی فقط دسته + مکان */
      document.getElementById('tRequester').value = rq2 ? rq2.id : '';
      /* v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */""",
        "v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */\n      document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص — مسیریابی فقط دسته + مکان */",
        'FIX-A unified U14')])

    print('done: applied=%d' % total)


if __name__ == '__main__':
    main()
