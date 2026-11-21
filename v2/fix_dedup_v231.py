#!/usr/bin/env python3
"""One-off fix: remove the doubled inserts from patch_v231.py's 2nd run.
Each affected rep inserted INS after OLD; the 2nd run produced OLD+INS+INS.
This collapses INS+INS back to INS (fail-loud if not exactly doubled).
After this, patch_v231.py (fixed marker-based skip) is re-run to verify.
"""
import pathlib

U = pathlib.Path(__file__).resolve().parent
TPL = U / 'work' / 'template-v2.html'
BUILD = U / 'build_v2.py'

CSS_INS = """
.login-phonebook{width:100%;margin-top:12px}
/* v2.31-PHONEBOOK (item 42): public directory overlay — same card language as the login page, theme-aware via var(--*). */
#phonebookView{display:none;position:fixed;inset:0;z-index:2001;align-items:flex-start;justify-content:center;overflow:auto}
#phonebookView .pb-card{position:relative;z-index:1;width:min(620px,94vw);background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow-lg);padding:20px 22px;margin:24px 0;text-align:right}
.pb-title{font-size:18px;margin:0 0 2px}
.pb-sub{font-size:13px;color:var(--muted);margin:0 0 12px}
#pbSearch{width:100%;font-family:inherit;font-size:14px;padding:8px 10px;border:1px solid var(--line);border-radius:var(--radius);background:var(--input);color:var(--ink);line-height:1.55}
.pb-count{font-size:13px;color:var(--muted);margin:10px 0 4px}
.pb-row{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:9px 2px;border-bottom:1px solid var(--line);font-size:14px}
.pb-row:last-child{border-bottom:none}
.pb-name{font-weight:700}
.pb-meta{color:var(--muted);font-size:13px;line-height:1.7}
.pb-tel{direction:ltr;unicode-bidi:plaintext;white-space:nowrap;font-weight:700;background:var(--chip);border-radius:var(--radius);padding:2px 8px}
.pb-empty{padding:14px 4px;color:var(--muted);font-size:14px}
.pb-back{width:100%;margin-top:14px}
@media (max-width:640px){#phonebookView .pb-card{padding:16px}}"""

BTN_INS = """
    <button class="btn ghost login-phonebook" id="loginPhonebookBtn" type="button">دفترچه تلفن</button> <!-- v2.31-PHONEBOOK (item 42): public directory, no login needed -->"""

VIEW_INS = """
<!-- v2.31-PHONEBOOK (item 42): public directory view from the login page — no login needed; data is the reference directory injected at build time (PHONEBOOK_DATA). -->
<div id="phonebookView" aria-label="دفترچه تلفن" style="display:none">
  <div class="login-bg" id="pbBg"></div>
  <div class="pb-card">
    <h3 class="pb-title">دفترچه تلفن سازمانی</h3>
    <p class="pb-sub">شهرداری اراک — جست‌وجو بر اساس نام، واحد، محل کار، سمت یا شماره داخلی</p>
    <input type="search" id="pbSearch" placeholder="جست‌وجو: نام، واحد، شماره داخلی…" aria-label="جست‌وجو در دفترچه تلفن">
    <p class="pb-count" id="pbCount"></p>
    <div id="pbList"></div>
    <button class="btn ghost pb-back" id="pbBackBtn" type="button">← برگشت به ورود</button>
  </div>
</div>"""

DATA_INS = """
const PHONEBOOK_DATA = __PHONEBOOK_DATA__; /* v2.31-PHONEBOOK (item 42): reference directory (name/unit/office/post/internalPhone, 100 rows) — injected at build time in BOTH builds, like the book content; no national IDs, no sensitive data. */"""

WIRE_INS = """
  const pb = document.getElementById('loginPhonebookBtn');
  if (pb) pb.onclick = () => showPhonebook();
  const pbb = document.getElementById('pbBackBtn');
  if (pbb) pbb.onclick = () => hidePhonebook();
  const pbs = document.getElementById('pbSearch');
  if (pbs) pbs.addEventListener('input', () => renderPhonebook(pbs.value));"""

BUILD_INS = """
        '__PHONEBOOK_DATA__': read_json_compact(U / 'phonebook' / 'directory.json'),  # v2.31-PHONEBOOK (item 42): reference directory — injected in BOTH builds, like the book content (not pilot seed)."""

FIXES = [
    (TPL, CSS_INS, '42-css'),
    (TPL, BTN_INS, '42-login-button'),
    (TPL, VIEW_INS, '42-phonebook-view'),
    (TPL, DATA_INS, '42-data-const'),
    (TPL, WIRE_INS, '42-wiring'),
    (BUILD, BUILD_INS, 'build-phonebook-repl'),
]

for path, ins, tag in FIXES:
    text = pathlib.Path(path).read_text(encoding='utf-8')
    doubled = ins + ins
    assert text.count(doubled) == 1, f'{tag}: doubled count={text.count(doubled)} (want 1)'
    pathlib.Path(path).write_text(text.replace(doubled, ins, 1), encoding='utf-8')
    print(f'OK   dedup {tag}')

print('dedup done')
