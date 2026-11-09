"""Extract the <script> blocks of template-v3.html for `node --check`.

The template has exactly two script blocks: the theme one-liner (line 7)
and the main logic block (line 793). The template contains no "</script>"
inside JS strings (build.py also asserts the data files have none), so a
plain non-greedy match is exact. Fails loudly if the count is not 2.
Usage: python3 tools/extract_scripts.py <template> <out-dir>
"""
import re
import sys
from pathlib import Path

tpl = Path(sys.argv[1]).read_text(encoding="utf-8")
outdir = Path(sys.argv[2])
outdir.mkdir(parents=True, exist_ok=True)
blocks = re.findall(r"<script>(.*?)</script>", tpl, re.DOTALL)
assert len(blocks) == 2, f"expected 2 script blocks, found {len(blocks)}"
for i, b in enumerate(blocks, 1):
    (outdir / f"script-block-{i}.js").write_text(b, encoding="utf-8")
    print(f"block {i}: {len(b.encode('utf-8'))} bytes")
