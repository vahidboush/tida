#!/usr/bin/env python3
"""apply_patch_v25.py — v2.5 (unified, AI optional): template + build patches.

P1-P13 apply once (guarded by the v2.5-AI marker); P14-P16 run on every
invocation with their own presence checks, so a later fix lands on an
already-patched template.

Anchor-based, idempotent, fail-loud (same discipline as apply_patch_v2*.py):
every replacement asserts its anchor occurs exactly once; already-applied
patches are detected by the /*v2.5-AI*/ marker and skipped.
Usage: python3 apply_patch_v25.py [--check]   (check = dry run, no write)
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
TPL = U / 'work' / 'template-v2.html'
BUILD = U / 'build_v2.py'
JS = U / 'work' / 'ai_client_v25.js'
MARK = 'v2.5-AI'

CHECK = '--check' in sys.argv


def rep(tpl, old, new, label):
    n = tpl.count(old)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {old[:90]!r}'
    return tpl.replace(old, new, 1)


def ins_after(tpl, anchor, text, label):
    n = tpl.count(anchor)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {anchor[:90]!r}'
    i = tpl.index(anchor) + len(anchor)
    return tpl[:i] + text + tpl[i:]


def ins_before(tpl, anchor, text, label):
    n = tpl.count(anchor)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {anchor[:90]!r}'
    i = tpl.index(anchor)
    return tpl[:i] + text + tpl[i:]


def main():
    tpl = TPL.read_text()
    if MARK in tpl:
        print('P1-P13 already applied (marker present) — skipping to P14')
    else:

        # P1 — version strings (sidebar + footer only; v2.4.4 comments stay).
        tpl = rep(tpl, '<div class="side-ver">v2.4.4 • شبکه‌ای</div>',
                  '<div class="side-ver">v2.5 • شبکه‌ای</div>', 'P1a version sidebar')
        tpl = rep(tpl, '— v2.4.4 • <span id="footStats"></span>',
                  '— v2.5 • <span id="footStats"></span>', 'P1b version footer')

        # P2 — sidebar menu button (hidden until AI is enabled+healthy).
        tpl = ins_after(tpl,
            '<span class="lbl">کارهای امروز من</span> <span class="notif-badge" id="myTasksBadge" style="display:none"></span></button></li>',
            '\n    <li><button data-view="ai" id="aiMenuBtn" style="display:none"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg></span><span class="lbl">دستیار هوش مصنوعی</span></button></li> <!--v2.5-AI-->',
            'P2 menu button')

        # P3 — VIEW_TITLES.
        tpl = rep(tpl,
            "  mytasks: ['کارهای امروز من', 'خانه / کارهای امروز من']\n};",
            "  mytasks: ['کارهای امروز من', 'خانه / کارهای امروز من'],\n  ai: ['دستیار هوش مصنوعی', 'خانه / دستیار هوش مصنوعی'] /*v2.5-AI*/\n};",
            'P3 view titles')

        # P4 — VIEW_ROLES (guest excluded, same as tickets).
        tpl = rep(tpl,
            "  mytasks: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.4: explicit — as home */",
            "  mytasks: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.4: explicit — as home */\n  ai: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.5-AI: same as tickets — guest excluded */",
            'P4 view roles')

        # P5 — showView router.
        tpl = ins_after(tpl, "  if (v === 'mytasks') renderMyTasks();",
                        "\n  if (v === 'ai') renderAI(); /*v2.5-AI*/", 'P5 showView')

        # P6 — the AI command view (before view-netequip).
        ai_view = '''
      <section class="view" id="view-ai">
        <div class="view-head">
          <h2>دستیار هوش مصنوعی</h2>
        </div>
        <p class="hint" id="aiHealthLine">در حال بررسی وضعیت هوش مصنوعی…</p>
        <div class="box box-primary">
          <div class="box-header"><h3 class="box-title">فرمان با زبان طبیعی</h3></div>
          <div class="box-body">
            <p class="meta">یک جمله بگو؛ دستیار یک اقدام مشخص را پیشنهاد می‌دهد و هیچ تغییری بدون تأیید تو اجرا نمی‌شود.</p>
            <div class="search-row">
              <input type="search" id="aiCmdInput" placeholder="مثلاً: ثبت تیکت: پرینتر طبقه دوم چاپ نمی‌کند">
              <button class="btn accent" id="aiCmdSendBtn" type="button">ارسال</button>
            </div>
            <div id="aiCmdResult" style="margin-top:10px"></div>
            <p class="meta" style="margin-top:10px">اقدام‌های پرکاربرد: ثبت تیکت • ارجاع تیکت • تغییر وضعیت تیکت • حل تیکت • افزودن یادداشت • ثبت وظیفه • جست‌وجوی تیکت • جست‌وجوی دارایی • گزارش هفتگی • وضعیت سرورها</p>
          </div>
        </div>
      </section>
    '''
        tpl = ins_before(tpl, '  <section class="view" id="view-netequip">', ai_view, 'P6 ai view')

        # P7 — dashboard alerts container (after liveBox).
        tpl = ins_after(tpl, '    <div id="liveBox"></div>',
                        '\n    <div id="aiAlertsBox" style="display:none"></div> <!--v2.5-AI-->',
                        'P7 alerts box')

        # P8 — AI panel inside the ticket detail drawer.
        ai_panel = '''
        <div id="aiTicketPanel" style="display:none;margin-top:10px">
          <h3 class="sec" style="font-size:17px">پیشنهاد هوش مصنوعی</h3>
          <div class="row" style="flex-wrap:wrap">
            <button class="btn btn-sm" id="aiTriageBtn" type="button">تریاژ (دسته و اولویت)</button>
            <button class="btn btn-sm" id="aiDraftBtn" type="button">پیش‌نویس جواب</button>
          </div>
          <div id="aiTicketResult" style="margin-top:8px"></div>
          <p class="hint">پیشنهاد را بازبینی کن؛ «اعمال» یعنی تغییر با تأیید تو ثبت می‌شود. پیش‌نویس را پیش از ارسال بخوان.</p>
        </div>'''
        tpl = ins_after(tpl, '    <div id="ticketDetailBody"></div>', ai_panel, 'P8 ticket panel')

        # P9 — settings card (after the config card).
        tpl = ins_after(tpl,
            '<span class="set-tx"><b>پیکربندی یکپارچه</b><span class="set-d">همه تنظیمات مرجع در یک جا</span></span></button>',
            '\n  <button type="button" class="set-card" data-setsec="ai" onclick="showSettingsSection(\'ai\');renderAISettings()"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg><span class="set-tx"><b>هوش مصنوعی</b><span class="set-d">فعال/غیرفعال، آدرس Ollama و مدل</span></span></button> <!--v2.5-AI-->',
            'P9 settings card')

        # P10 — AI settings section (after the config section, inside #adminSettings).
        ai_section = '''
      <div class="set-sec admin-sec" data-setsec="ai">
        <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection('')">← بازگشت به کارت‌ها</button>
        <h3>هوش مصنوعی (آفلاین)</h3>
        <p class="hint">هوش مصنوعی روی لپ‌تاپ خودت با Ollama کار می‌کند؛ هیچ داده‌ای به اینترنت نمی‌رود. وقتی خاموش است، اپ دقیقاً مثل نسخه کلاسیک کار می‌کند.</p>
        <div id="aiSettingsBox"></div>
      </div>'''
        tpl = rep(tpl,
            '    <div class="row"><button class="btn ghost" id="configSaveBtn" type="button">ثبت پیکربندی</button></div>\n  </div>\n  </div>',
            '    <div class="row"><button class="btn ghost" id="configSaveBtn" type="button">ثبت پیکربندی</button></div>\n  </div>' + ai_section + '\n  </div>',
            'P10 settings section')

        # P11 — renderHome hook (AI state refresh + alerts, cached 60s).
        tpl = ins_after(tpl,
            "  document.getElementById('footStats').textContent = admin.roleId === 'role-sw' ? (faNum(scopedServers().length) + ' سرور/سامانه • ' + faNum(scopedTickets().length) + ' تیکت') : (faNum(entries.length) + ' پرسش • ' + faNum(lessons.length) + ' آموزش • ' + faNum(scopedDeliveries().length) + ' تحویل • ' + faNum(scopedUsers().length) + ' کاربر'); /*USER-ACCESS-v1*/ /*VISUAL-FIX-v2.1: «من کجام» — role-sw footer shows only his own server/ticket counts */",
            "\n  refreshAIState(false); renderAIAlertsBox(); /*v2.5-AI*/",
            'P11 renderHome hook')

        # P12 — renderTicketDetail hook (show/hide the AI panel).
        tpl = ins_after(tpl,
            "  document.getElementById('ticketReplyBox').style.display = (t.status === 'closed') ? 'none' : '';",
            "\n  updateAITicketPanel(); /*v2.5-AI*/",
            'P12 ticket detail hook')

        # P13 — the AI client code (before showView).
        js = JS.read_text()
        assert 'function showView(v, pushHash)' in tpl
        assert 'aiAvailable()' in js
        tpl = ins_before(tpl, 'function showView(v, pushHash) {',
                         js + '\n', 'P13 ai client js')

        if CHECK:
            print('check OK: all anchors found, no write')
            return 0
        TPL.write_text(tpl)
        print(f'patched {TPL} ({MARK} x13)')

    # P14 — export the IIFE-private helpers the AI client needs.
    # Root cause of V25-25: aiPullNow (ai_client_v25.js, its own script
    # block) calls v2ApplyRecordToGlobals/v2Hash, which live inside the
    # main script's IIFE and are invisible there — every call threw
    # ReferenceError, swallowed by aiPullNow's silent catch, so a confirmed
    # ticket only arrived with the next 30s periodic pull. The IIFE already
    # exports names this way (see the comment above its export block).
    if 'window.v2ApplyRecordToGlobals' not in tpl:
        tpl = ins_after(tpl, 'window.V2_PAGE_SIZE = V2_PAGE_SIZE;',
            '\nwindow.v2ApplyRecordToGlobals = v2ApplyRecordToGlobals; /*v2.5-AI: aiPullNow needs this (separate script block) */\nwindow.v2Hash = v2Hash; /*v2.5-AI: same */',
            'P14 IIFE exports for AI')
        if not CHECK:
            TPL.write_text(tpl)
        print('patched IIFE exports (v2ApplyRecordToGlobals, v2Hash)')
    else:
        print('IIFE exports already present')

    # P15 — aiPullNow must not swallow errors silently (console.warn so a
    # future failure shows in the driver console log instead of vanishing).
    # Same edit lives in ai_client_v25.js (source of truth for fresh applies);
    # this patches the copy P13 already inserted into the template.
    old_catch = ("    if (typeof d.version === 'number') store.version = d.version;\n"
                 "    store._persistLocal(); renderAll();\n"
                 "  } catch (e) {}")
    new_catch = ("    if (typeof d.version === 'number') store.version = d.version;\n"
                 "    store._persistLocal(); renderAll();\n"
                 "  } catch (e) { console.warn('aiPullNow failed', e); } /* v2.5-AI: never swallow silently — a swallowed ReferenceError hid a real bug for a full test cycle (V25-25) */")
    if old_catch in tpl:
        tpl = rep(tpl, old_catch, new_catch, 'P15 aiPullNow warn')
        if not CHECK:
            TPL.write_text(tpl)
        print('patched aiPullNow catch (console.warn)')
    else:
        print('aiPullNow catch already patched (or absent)')

    # P16 — build script version assert.
    b = BUILD.read_text()
    if MARK not in b:
        assert b.count("assert 'v2.4.4 • شبکه‌ای' in tpl") == 1, 'P16 build assert anchor'
        b = b.replace("assert 'v2.4.4 • شبکه‌ای' in tpl",
                      "assert 'v2.5 • شبکه‌ای' in tpl  # v2.5-AI", 1)
        if not CHECK:
            BUILD.write_text(b)
        print('patched build_v2.py version assert')
    else:
        print('build_v2.py already patched')
    return 0


if __name__ == '__main__':
    sys.exit(main())
