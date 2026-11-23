#!/usr/bin/env python3
"""Sync TEST_BODY and TEST2_BODY in apply_patch_v224_go.py with the
current refgate / rosterlock test files."""
import re
from pathlib import Path

work = Path(__file__).resolve().parent
script = work / 'apply_patch_v224_go.py'
text = script.read_text(encoding='utf-8')
for var, fname in (('TEST_BODY', 'refgate_v224_test.go'), ('TEST2_BODY', 'rosterlock_v224_test.go')):
    body = (work / fname).read_text(encoding='utf-8')
    new = var + ' = ' + "'''" + body + "'''" + '\n'
    pattern = re.compile(re.escape(var) + r" = '''.*?'''\n", re.S)
    assert pattern.search(text), var + ' not found'
    text = pattern.sub(lambda m: new, text, count=1)
    print(var, 'synced:', len(body), 'chars')
script.write_text(text, encoding='utf-8')
