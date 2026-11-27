"""Build the final single-file v3 app — same logic as build_v3.py, but with
paths relative to this folder so it runs on any Windows PC.
Usage:  python build.py
Output: built/پایگاه دانش راهبر سیستم شهرداری اراک v3.html
"""
import base64
import os
import pathlib

BASE = os.path.dirname(os.path.abspath(__file__))


def ensure_decoded(path):
    """Decode <path>.b64 -> <path> when the decoded file is missing.
    Fonts are committed as .b64 only (see .gitignore) and decoded at
    build time, so a fresh clone builds with no manual step."""
    p = pathlib.Path(path)
    if p.is_file():
        return p
    b64 = pathlib.Path(str(p) + '.b64')
    if not b64.is_file():
        raise FileNotFoundError(f'{p} missing and no {b64} to decode')
    p.write_bytes(base64.b64decode(b64.read_bytes()))
    print(f'decoded {b64.name} -> {p.name}')
    return p


TPL = os.path.join(BASE, "template-v3.html")
OUT = os.path.join(BASE, "built", "پایگاه دانش راهبر سیستم شهرداری اراک v3.html")

tpl = open(TPL, encoding="utf-8").read()
kb = open(os.path.join(BASE, "data", "kb-data.json"), encoding="utf-8").read()
les = open(os.path.join(BASE, "data", "lessons-data.json"), encoding="utf-8").read()
book = open(os.path.join(BASE, "data", "book-data.json"), encoding="utf-8").read()
quiz = open(os.path.join(BASE, "data", "quiz-data.json"), encoding="utf-8").read()
dlv = open(os.path.join(BASE, "data", "deliveries-seed.json"), encoding="utf-8").read()
reg = base64.b64encode(ensure_decoded(os.path.join(BASE, "fonts", "Samim.ttf")).read_bytes()).decode()
bold = base64.b64encode(ensure_decoded(os.path.join(BASE, "fonts", "Samim-Bold.ttf")).read_bytes()).decode()
for ph in ("__KB_DATA__", "__LESSONS_DATA__", "__BOOK_DATA__", "__QUIZ_DATA__", "__DELIVERIES_DATA__", "__FONT_REG__", "__FONT_BOLD__"):
    assert ph in tpl, ph
out = tpl.replace("__KB_DATA__", kb).replace("__LESSONS_DATA__", les).replace("__BOOK_DATA__", book).replace("__QUIZ_DATA__", quiz).replace("__DELIVERIES_DATA__", dlv).replace("__FONT_REG__", reg).replace("__FONT_BOLD__", bold)
for ph in ("__KB_DATA__", "__LESSONS_DATA__", "__BOOK_DATA__", "__QUIZ_DATA__", "__DELIVERIES_DATA__", "__FONT_REG__", "__FONT_BOLD__"):
    assert ph not in out, ph
assert "</script>" not in kb and "</script>" not in les and "</script>" not in book and "</script>" not in quiz and "</script>" not in dlv
os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, "w", encoding="utf-8").write(out)
print("built v3 html, bytes:", len(out.encode("utf-8")))
