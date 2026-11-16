#!/usr/bin/env python3
# PATCH-V228-APPEARANCE-SELECT: explicit themed rules for the appearance-section
# controls (extends item 27-b; the v2.27 4-hour audit missed this section).
# Six selects (apTheme/apPalette/apFontSize/apDensity/apRadius/apBg) + two
# checkboxes (apAnimations/apHints) — same font/box/border/radius/colors as
# the rest of the theme, in both light and dark themes.
import sys
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
anchor = "select:focus { outline: none; border-color: var(--blue); }\n"
assert t.count(anchor) == 1, 'anchor not unique'
add = anchor + """/* v2.28-SELECT-THEME (appearance section): the appearance controls were unthemed
   in v2.27 (missed by the audit) — they now explicitly use the same themed box
   as every other select/checkbox. The OPEN dropdown list is still drawn by the
   OS/browser (system font) — no custom selects. */
#appearanceSettingsBox select { font-family: inherit; font-size: 14px; line-height: 1.5; padding: 5px 8px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); }
#appearanceSettingsBox select:focus { outline: none; border-color: var(--blue); }
#appearanceSettingsBox input[type=checkbox] { width: 20px; height: 20px; margin-top: 4px; accent-color: var(--good); flex: none; cursor: pointer; }
"""
t = t.replace(anchor, add)
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-APPEARANCE-SELECT OK')
