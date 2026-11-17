#!/usr/bin/env python3
# patch_v230_quiztitle.py — fix the quiz chapter-title lookup (visual-pass finding).
# Root cause: BOOK_BASE.full[].num is a Persian STRING ('صفر'/'۱'..'۵'), but
# quizChapter() compared it with === against the numeric ch (0..5) — always
# false, so quizChapterTitle() always returned '' and the qstep line showed
# "فصل ۱ — " with no title, and quizChapterId() returned '' so the
# «مراجعه به فصل» button called bookOpenFull('') instead of the chapter id.
# Fix: match on the Persian string form; strip the 'فصل صفر — ' prefix too.
# Marker: v2.30-QUIZ-TITLE. Idempotent + fail-loud (same rep() as other v2.30 patches).
import sys

TEMPLATE = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
DRIVER = '/home/hatch/workspace/kb-app/v2/driver/check-v230.js'

def rep(s, old, new, path):
    if new in s:
        print('SKIP (already applied):', old[:60].replace('\n', ' '))
        return s
    n = s.count(old)
    if n != 1:
        print('FAIL: anchor count %d in %s: %r' % (n, path, old[:80]))
        sys.exit(1)
    print('OK:', old[:60].replace('\n', ' '))
    return s.replace(old, new)

t = open(TEMPLATE, encoding='utf-8').read()
t = rep(t,
    "function quizChapter(ch) { return (typeof BOOK_BASE !== 'undefined' && BOOK_BASE.full || []).find(c => c.num === ch) || null; }",
    "function quizChapter(ch) { /* v2.30-QUIZ-TITLE: BOOK_BASE.full num is a Persian string ('صفر'/'۱'..'۵'), not a number */ var want = (+ch === 0) ? 'صفر' : faNum(ch); return (typeof BOOK_BASE !== 'undefined' && BOOK_BASE.full || []).find(c => c.num === want || String(c.num) === String(ch)) || null; }",
    TEMPLATE)
t = rep(t,
    "return String(c.title || '').replace(/^فصل [۰-۹0-9]+ — /, ''); }",
    "return String(c.title || '').replace(/^فصل (صفر|[۰-۹0-9]+) — /, ''); } /* v2.30-QUIZ-TITLE: strip the 'فصل صفر — ' prefix too */",
    TEMPLATE)
open(TEMPLATE, 'w', encoding='utf-8').write(t)

d = open(DRIVER, encoding='utf-8').read()
d = rep(d,
    "  await ev(`(function(){ var f = document.getElementById('quizFinish'); if (f) f.click(); return 'ok'; })()`);",
    "  const quizMap = await evj(`(function(){ return JSON.stringify({ t1: quizChapterTitle(1), id1: quizChapterId(1), t0: quizChapterTitle(0), id0: quizChapterId(0), t5: quizChapterTitle(5), id5: quizChapterId(5) }); })()`);\n"
    "  check('V230-11b quiz chapter titles resolve (fa titles + book ids)', quizMap.t1.indexOf('کاتالوگ خدمات') === 0 && quizMap.id1 === 'c2' && quizMap.t0.indexOf('شروع از صفر') === 0 && quizMap.id0 === 'c0' && quizMap.id5 === 'c14' && quizMap.t5.indexOf('آموزش') >= 0, JSON.stringify(quizMap)); /* v2.30-QUIZ-TITLE */\n"
    "  await ev(`(function(){ var f = document.getElementById('quizFinish'); if (f) f.click(); return 'ok'; })()`);",
    DRIVER)
open(DRIVER, 'w', encoding='utf-8').write(d)
print('DONE')
