#!/usr/bin/env python3
"""v2.30-QUIZ-CH: chapter-based quiz (item 4) — anchor-based, idempotent, fail-loud.

Replaces the lesson-based quiz (QUIZ_BANK {a,l,o,q,ref}, 56 questions, 10 picked
one per lesson) with the chapter-based bank ({ch,q,o,a,ref}, 96 questions,
12 picked = 2 per chapter 0..5). Old numeric `wrong` history is ignored by the
new quizWeak (only 'chN' keys count); scores are preserved.
Run: python3 patch_v230_quiz.py  (re-runs are no-ops)
"""
import sys
from pathlib import Path

TPL = Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
MARK = 'v2.30-QUIZ-CH'


def rep(s, old, new, what):
    # Idempotent: the full replacement already present means "done".
    # (Checked FIRST: some replacements contain their own anchor as a
    # prefix, so counting the anchor alone would re-apply them.)
    if new in s:
        print(f'SKIP {what} (already applied)')
        return s
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def main():
    s = TPL.read_text(encoding='utf-8')

    # 1. QUIZ_COUNT 10 -> 12 (2 per chapter x 6 chapters).
    s = rep(s, 'const QUIZ_COUNT = 10;',
            "const QUIZ_COUNT = 12; /* v2.30-QUIZ-CH: 2 questions per chapter x 6 chapters */",
            'quiz-count')

    # 2. Chapter helpers, right after quizLesson.
    s = rep(s,
            'function quizLesson(num) { return lessons.find(l => l.num === num); }',
            '''function quizLesson(num) { return lessons.find(l => l.num === num); }
/* v2.30-QUIZ-CH: chapter-based quiz — chapters come from the book data
   (BOOK_BASE.full: {id, num, title}); num 0..5, id c0/c2/c6/c9/c16/c14. */
function quizChapter(ch) { return (typeof BOOK_BASE !== 'undefined' && BOOK_BASE.full || []).find(c => c.num === ch) || null; }
function quizChapterTitle(ch) { const c = quizChapter(ch); if (!c) return ''; return String(c.title || '').replace(/^فصل [۰-۹0-9]+ — /, ''); }
function quizChapterId(ch) { const c = quizChapter(ch); return c ? c.id : ''; }''',
            'quiz-chapter-helpers')

    # 3. quizPick: 2 per chapter, shuffled.
    s = rep(s,
            '''function quizPick() {
  const pool = quizShuffle(QUIZ_BANK.filter(q => quizLesson(q.l)));
  const seen = {};
  const picked = [];
  for (const q of pool) {
    if (picked.length >= QUIZ_COUNT) break;
    if (seen[q.l]) continue;
    seen[q.l] = true;
    const opts = quizShuffle(q.o.map((t, i) => ({ t, ok: i === q.a })));
    picked.push({ l: q.l, q: q.q, ref: q.ref, opts, a: opts.findIndex(o => o.ok) });
  }
  return picked;
}''',
            '''function quizPick() { /* v2.30-QUIZ-CH: 2 questions per chapter (ch 0..5), options shuffled per attempt as before */
  const picked = [];
  for (let ch = 0; ch <= 5; ch++) {
    const pool = quizShuffle(QUIZ_BANK.filter(q => q.ch === ch));
    pool.slice(0, 2).forEach(q => {
      const opts = quizShuffle(q.o.map((t, i) => ({ t, ok: i === q.a })));
      picked.push({ ch: q.ch, q: q.q, ref: q.ref, opts, a: opts.findIndex(o => o.ok) });
    });
  }
  return quizShuffle(picked);
}''',
            'quiz-pick')

    # 4. quizWeak: only 'chN' keys count; old numeric history is ignored.
    s = rep(s,
            '''function quizWeak(list) {
  const m = {};
  (list || []).forEach(a => (a.wrong || []).forEach(n => { m[n] = (m[n] || 0) + 1; }));
  return Object.keys(m).map(n => ({ n: +n, c: m[n] })).sort((x, y) => y.c - x.c).slice(0, 5);
}''',
            '''function quizWeak(list) { /* v2.30-QUIZ-CH: wrong entries are 'chN' strings; pre-v2.30 numeric lesson entries are ignored, scores are kept */
  const m = {};
  (list || []).forEach(a => (a.wrong || []).forEach(n => { const k = String(n); if (/^ch[0-5]$/.test(k)) m[k] = (m[k] || 0) + 1; }));
  return Object.keys(m).map(k => ({ n: k, c: m[k] })).sort((x, y) => y.c - x.c).slice(0, 5);
}''',
            'quiz-weak')

    # 5. quizWeakHtml: فصل instead of درس.
    s = rep(s,
            '''  return '<p class="meta">درس‌هایی که بیشتر غلط خورده‌اند: ' + w.map(x => {
    const l = quizLesson(x.n);
    return 'درس ' + faNum(x.n) + (l ? ' (' + esc(l.title) + ')' : '') + ' — ' + faNum(x.c) + ' غلط';
  }).join('؛ ') + '</p>';''',
            '''  return '<p class="meta">فصل‌هایی که بیشتر غلط خورده‌اند: ' + w.map(x => { /* v2.30-QUIZ-CH */
    const ch = +String(x.n).slice(2);
    return 'فصل ' + faNum(ch) + (quizChapterTitle(ch) ? ' (' + esc(quizChapterTitle(ch)) + ')' : '') + ' — ' + faNum(x.c) + ' غلط';
  }).join('؛ ') + '</p>';''',
            'quiz-weak-html')

    # 6. renderQuiz intro text: فصل‌محور.
    s = rep(s,
            '    <p class="meta">${faNum(QUIZ_COUNT)} سؤال چندگزینه‌ای از درس‌های مختلف؛ سؤال‌ها از متن واقعی درس‌ها ساخته شده‌اند. آخر آزمون نمره و جواب‌های درست و غلط را با ارجاع به درس مربوطه می‌بینی.</p>',
            '    <p class="meta">${faNum(QUIZ_COUNT)} سؤال چندگزینه‌ای از هر ۶ فصل کتاب؛ از هر فصل ۲ سؤال. سؤال‌ها از متن واقعی فصل‌ها ساخته شده‌اند. آخر آزمون نمره و جواب‌های درست و غلط را با ارجاع به فصل مربوطه می‌بینی.</p> <!-- v2.30-QUIZ-CH -->',
            'quiz-intro')

    # 7. quizStart empty-bank toast.
    s = rep(s,
            "  if (qs.length < 5) { toast('بانک سؤال خالی است؛ اول درس‌ها را بررسی کنید.'); return; }",
            "  if (qs.length < 5) { toast('بانک سؤال خالی است؛ اول فصل‌های کتاب را بررسی کنید.'); return; } /* v2.30-QUIZ-CH */",
            'quiz-start-toast')

    # 8. renderQuizQuestion header: فصل instead of درس.
    s = rep(s,
            '''  const q = quiz.qs[quiz.idx];
  const l = quizLesson(q.l);
  box.innerHTML = `<div class="card qcard">
    <div class="qstep">سؤال ${faNum(quiz.idx + 1)} از ${faNum(quiz.qs.length)} • درس ${faNum(q.l)} — ${esc(l ? l.title : '')}</div>''',
            '''  const q = quiz.qs[quiz.idx];
  box.innerHTML = `<div class="card qcard">
    <div class="qstep">سؤال ${faNum(quiz.idx + 1)} از ${faNum(quiz.qs.length)} • فصل ${faNum(q.ch)} — ${esc(quizChapterTitle(q.ch))}</div> <!-- v2.30-QUIZ-CH -->''',
            'quiz-question-header')

    # 9. quizFinish: wrong entries become 'chN'.
    s = rep(s,
            '    else wrong.push(q.l);',
            "    else wrong.push('ch' + q.ch); /* v2.30-QUIZ-CH */",
            'quiz-finish-wrong')

    # 10. renderQuizResults rows: فصل header + «مراجعه به فصل» button.
    s = rep(s,
            '''  const rows = quiz.qs.map((q, i) => {
    const l = quizLesson(q.l);
    const mine = quiz.answers[i];
    const ok = mine === q.a;
    return `<div class="card" style="margin:10px 0; padding:12px 14px">
      <div><b>سؤال ${faNum(i + 1)}</b> • درس ${faNum(q.l)} — ${esc(l ? l.title : '')} ${ok ? '<span class="label label-green">✓ درست</span>' : '<span class="label label-sec">✗ غلط</span>'}</div>''',
            '''  const rows = quiz.qs.map((q, i) => {
    const mine = quiz.answers[i];
    const ok = mine === q.a;
    return `<div class="card" style="margin:10px 0; padding:12px 14px">
      <div><b>سؤال ${faNum(i + 1)}</b> • فصل ${faNum(q.ch)} — ${esc(quizChapterTitle(q.ch))} ${ok ? '<span class="label label-green">✓ درست</span>' : '<span class="label label-sec">✗ غلط</span>'}</div> <!-- v2.30-QUIZ-CH -->''',
            'quiz-results-rows')
    s = rep(s,
            '''      <button class="btn ghost btn-sm" data-les="${q.l}">مراجعه به درس ${faNum(q.l)}</button>''',
            '''      <button class="btn ghost btn-sm" data-ch="${q.ch}">مراجعه به فصل ${faNum(q.ch)}</button> <!-- v2.30-QUIZ-CH -->''',
            'quiz-results-button')
    s = rep(s,
            '''  box.querySelectorAll('[data-les]').forEach(b => b.onclick = () => { location.hash = '#lessons/' + b.dataset.les; });''',
            '''  box.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { showView('book'); bookOpenFull(quizChapterId(+b.dataset.ch)); }); /* v2.30-QUIZ-CH: «مراجعه به فصل» opens the chapter in the book */''',
            'quiz-results-goto')

    # 11. HELP_TEXTS quiz entry: فصل‌محور.
    s = rep(s,
            """  quiz: ['آزمون', '<p>آزمون ۱۰ سؤال چندگزینه‌ای از درس‌های مختلف است؛ سؤال‌ها از متن واقعی درس‌ها ساخته شده‌اند.</p><p>نامت را بنویس و «شروع آزمون» را بزن؛ آخر آزمون نمره، جواب‌های درست و غلط و ارجاع به درس مربوطه را می‌بینی. نتیجه با نام تو ثبت می‌شود و سرپرست پیشرفت همه راهبرها را می‌بیند.</p>'],""",
            """  quiz: ['آزمون', '<p>آزمون ۱۲ سؤال چندگزینه‌ای از هر ۶ فصل کتاب است؛ از هر فصل ۲ سؤال. سؤال‌ها از متن واقعی فصل‌ها ساخته شده‌اند.</p><p>نامت را بنویس و «شروع آزمون» را بزن؛ آخر آزمون نمره، جواب‌های درست و غلط و ارجاع به فصل مربوطه را می‌بینی. نتیجه با نام تو ثبت می‌شود و سرپرست پیشرفت همه راهبرها را می‌بیند.</p>'], /* v2.30-QUIZ-CH */""",
            'quiz-help')

    # 12. Results message: فصل instead of درس.
    s = rep(s,
            "  const msg = pct >= 0.8 ? 'عالی!' : pct >= 0.6 ? 'خوب است؛ چند درس را مرور کن.' : 'بهتر است درس‌ها را دوباره بخوانی و آزمون را تکرار کنی.';",
            "  const msg = pct >= 0.8 ? 'عالی!' : pct >= 0.6 ? 'خوب است؛ چند فصل را مرور کن.' : 'بهتر است فصل‌ها را دوباره بخوانی و آزمون را تکرار کنی.'; /* v2.30-QUIZ-CH */",
            'quiz-results-msg')

    TPL.write_text(s, encoding='utf-8')
    print('patch_v230_quiz DONE')


if __name__ == '__main__':
    main()
