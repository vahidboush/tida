#!/usr/bin/env python3
# patch_v230_drv211.py — update check-v211.js for the v2.30 employment-type
# model: select values are ids now (et-rasmi/et-sherkati), the removed
# delivery-settings keys (allowCorpCustodian, warnCorpCustodianText,
# warnCorpAblagh) must be absent, and the delivery-save flow needs an
# ELIGIBLE custodian (U-P001 is شرکتی now, so #dCustodian no longer
# lists him) — custodian = a رسمی user, beneficiary = another رسمی user
# (official-beneficiary warning still fires, confirm stubbed).
# Anchor-based, idempotent, fail-loud.
import sys

MARK = 'v2.30-DRV211'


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


def rep_all(s, old, new, what):
    n = s.count(old)
    if n == 0:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    print(f'OK {what} (x{n})')
    return s.replace(old, new)


def patch(path):
    s = open(path, encoding='utf-8').read()
    # -- V211-14: select value is the id now --
    s = rep(s,
            """  check('V211-14 employment type defaults to رسمی with the "پیش‌فرض" badge (seed record)', emp0.val === 'رسمی' && emp0.badge === true && emp0.note === true, JSON.stringify(emp0));""",
            """  check('V211-14 employment type defaults to et-rasmi (رسمی) with the "پیش‌فرض" badge (seed record)', emp0.val === 'et-rasmi' && emp0.badge === true && emp0.note === true, JSON.stringify(emp0)); /* v2.30-DRV211: select values are ids now */""",
            'drv211-14')
    # -- V211-15: choose et-sherkati --
    s = rep(s,
            """  await ev(`(function(){ var s = document.getElementById('uEmploymentType'); s.value = 'شرکتی'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);""",
            """  await ev(`(function(){ var s = document.getElementById('uEmploymentType'); s.value = 'et-sherkati'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`); /* v2.30-DRV211 */""",
            'drv211-15')
    # -- V211-16: saved value is the id --
    s = rep(s,
            """  check('V211-16 saved: U-P001 is شرکتی + explicit', emp2.t === 'شرکتی' && emp2.set === true, JSON.stringify(emp2));""",
            """  check('V211-16 saved: U-P001 is et-sherkati (شرکتی) + explicit', emp2.t === 'et-sherkati' && emp2.set === true, JSON.stringify(emp2)); /* v2.30-DRV211 */""",
            'drv211-16')
    # -- V211-17: removed keys must be absent --
    s = rep(s,
            """  check('V211-17 GET /api/delivery-settings: 200 + safe defaults', dsGet.status === 200 && dsGet.body.allowCorpCustodian === false && dsGet.body.warnOfficialBeneficiary === true && dsGet.body.beneficiaryRequired === false, JSON.stringify(dsGet.body));""",
            """  check('V211-17 GET /api/delivery-settings: 200 + safe defaults, removed keys absent (v2.30)', dsGet.status === 200 && dsGet.body.allowCorpCustodian === undefined && dsGet.body.warnCorpCustodianText === undefined && dsGet.body.warnCorpAblagh === undefined && dsGet.body.warnOfficialBeneficiary === true && dsGet.body.beneficiaryRequired === false, JSON.stringify(dsGet.body));""",
            'drv211-17')
    # -- V211-18/19: POST + round-trip without the removed keys --
    s = rep(s,
            """  const dsPost = await srvCall('/api/delivery-settings', { token: tok, allowCorpCustodian: true, warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnCorpCustodianText: 'متن تستی شرکتی', warnOfficialBeneficiaryText: 'متن تستی رسمی', warnRetiredCustodianText: 'متن تستی بازنشسته' });""",
            """  const dsPost = await srvCall('/api/delivery-settings', { token: tok, warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnOfficialBeneficiaryText: 'متن تستی رسمی', warnRetiredCustodianText: 'متن تستی بازنشسته' }); /* v2.30-DRV211: removed keys dropped */""",
            'drv211-18')
    s = rep(s,
            """  check('V211-19 settings round-trip (custom texts persisted)', dsGet2.status === 200 && dsGet2.body.warnCorpCustodianText === 'متن تستی شرکتی', JSON.stringify(dsGet2.body));""",
            """  check('V211-19 settings round-trip (custom texts persisted)', dsGet2.status === 200 && dsGet2.body.warnOfficialBeneficiaryText === 'متن تستی رسمی' && dsGet2.body.warnRetiredCustodianText === 'متن تستی بازنشسته', JSON.stringify(dsGet2.body)); /* v2.30-DRV211 */""",
            'drv211-19')
    # -- Restore POSTs: drop the removed keys (3 identical bodies, 1 with beneficiaryRequired:true) --
    s = rep_all(s,
                """allowCorpCustodian: false, """,
                """""",
                'drv211-drop-allowcorp')
    s = rep_all(s,
                """warnCorpCustodianText: 'تحویل‌گیرنده نیروی شرکتی است؛ ادامه بدهی؟', """,
                """""",
                'drv211-drop-corptext')
    # -- benId finder: id comparison; add a second رسمی user --
    s = rep(s,
            """  const benId = await evj(`(function(){ var u = users.find(function(x){ return x.id !== 'U-P001' && employmentTypeEffective(x) === 'رسمی' && x.nationalId; }); return JSON.stringify({ id: u ? u.id : '' }); })()`);""",
            """  const benId = await evj(`(function(){ var u = users.find(function(x){ return x.id !== 'U-P001' && employmentTypeEffective(x) === 'et-rasmi' && x.nationalId; }); return JSON.stringify({ id: u ? u.id : '' }); })()`);
  const benId2 = await evj(`(function(){ var u = users.find(function(x){ return x.id !== 'U-P001' && x.id !== ${J(benId.id)} && employmentTypeEffective(x) === 'et-rasmi' && x.nationalId; }); return JSON.stringify({ id: u ? u.id : '' }); })()`); /* v2.30-DRV211: a second رسمی user — U-P001 is شرکتی now, so the custodian must be an eligible (رسمی) user and the beneficiary another رسمی user */""",
            'drv211-benids')
    # -- Delivery form: eligible custodian + رسمی beneficiary --
    s = rep(s,
            """    var c = document.getElementById('dCustodian'); c.value = 'U-P001'; c.dispatchEvent(new Event('change', {bubbles:true}));
    var b = document.getElementById('dBeneficiary'); b.value = ${J(benId.id)}; b.dispatchEvent(new Event('change', {bubbles:true}));""",
            """    var c = document.getElementById('dCustodian'); c.value = ${J(benId.id)}; c.dispatchEvent(new Event('change', {bubbles:true}));
    var b = document.getElementById('dBeneficiary'); b.value = ${J(benId2.id)}; b.dispatchEvent(new Event('change', {bubbles:true}));""",
            'drv211-deliv-fill')
    # -- V211-20: beneficiary select holds benId2 --
    s = rep(s,
            """  check('V211-20 beneficiary is a personnel select (not free text)', benSel.tag === 'SELECT' && benSel.opts > 10 && benSel.val === benId.id, JSON.stringify(benSel));""",
            """  check('V211-20 beneficiary is a personnel select (not free text)', benSel.tag === 'SELECT' && benSel.opts > 10 && benSel.val === benId2.id, JSON.stringify(benSel)); /* v2.30-DRV211 */""",
            'drv211-20')
    # -- V211-21: eligible custodian + رسمی beneficiary, warning confirmed --
    s = rep(s,
            """  check('V211-21 delivery saved with corp-custodian + official-beneficiary warnings confirmed (human confirm stubbed)', delivAfter.n === delivBefore + 1 && delivAfter.cust === 'U-P001' && delivAfter.benId === benId.id, JSON.stringify(delivAfter));""",
            """  check('V211-21 delivery saved with eligible custodian + official-beneficiary warning confirmed (human confirm stubbed)', delivAfter.n === delivBefore + 1 && delivAfter.cust === benId.id && delivAfter.benId === benId2.id, JSON.stringify(delivAfter)); /* v2.30-DRV211: U-P001 is شرکتی (ineligible) now — the corp-custodian warning is gone, replaced by the hard gate */""",
            'drv211-21')
    # -- V211-22: beneficiary-required with an eligible custodian --
    s = rep(s,
            """  await ev(`(function(){ var c = document.getElementById('dCustodian'); c.value = 'U-P001'; c.dispatchEvent(new Event('change', {bubbles:true})); document.getElementById('delivSaveBtn').click(); return 'ok'; })()`);""",
            """  await ev(`(function(){ var c = document.getElementById('dCustodian'); c.value = ${J(benId.id)}; c.dispatchEvent(new Event('change', {bubbles:true})); document.getElementById('delivSaveBtn').click(); return 'ok'; })()`); /* v2.30-DRV211: eligible custodian, so only the beneficiary-required error fires */""",
            'drv211-22')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/driver')
    patch('check-v211.js')
    print(f'patch_v230_drv211 ({MARK}) DONE')
