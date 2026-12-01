#!/usr/bin/env python3
# patch_v230_item3.py — item 3: quick-edit pencil next to the post
# (role) select in the user form and the ablagh form (PENCILS-v1 pattern).
# Anchor-based, idempotent, fail-loud. Writes only at the end.
import sys

MARK = 'v2.30-POST-PENCIL'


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


PENCIL_SVG = ('<svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
              'stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>')


def patch(path):
    s = open(path, encoding='utf-8').read()
    # -- 1. Pencil next to #uPost (user form) --
    s = rep(s,
            """        <label>نقش سازمانی <span class="req">*</span><select id="uPost"></select></label><!--v2.28-REQUIRED-FIELDS-->""",
            """        <label>نقش سازمانی <span class="req">*</span><select id="uPost"></select> <button type="button" class="icon-btn" id="uPostPencil" style="display:none" title="ویرایش نقش‌های سازمانی">""" + PENCIL_SVG + """</button></label><!--v2.28-REQUIRED-FIELDS--><!-- v2.30-POST-PENCIL (item 3) -->""",
            'postpencil-html-user')
    # -- 2. Pencil next to #abPost (ablagh form) --
    s = rep(s,
            """        <label>نقش سازمانی جدید <span class="req">*</span><select id="abPost"></select></label>""",
            """        <label>نقش سازمانی جدید <span class="req">*</span><select id="abPost"></select> <button type="button" class="icon-btn" id="abPostPencil" style="display:none" title="ویرایش نقش‌های سازمانی">""" + PENCIL_SVG + """</button></label><!-- v2.30-POST-PENCIL (item 3) -->""",
            'postpencil-html-ablagh')
    # -- 3. Helper + wiring (next to the userStatusPencil wiring) --
    s = rep(s,
            """document.getElementById('userStatusPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => { buildUserStatusSelect(); renderUserList(); }); openUserStatusEditor(null); }; /*PENCILS-v1: filter pencil opens the same status editor as Settings (add-new); the filter is rebuilt when the dialog closes */""",
            """document.getElementById('userStatusPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => { buildUserStatusSelect(); renderUserList(); }); openUserStatusEditor(null); }; /*PENCILS-v1: filter pencil opens the same status editor as Settings (add-new); the filter is rebuilt when the dialog closes */
/* v2.30-POST-PENCIL (item 3): quick-edit pencils next to the post selects
   in the user form and the ablagh form (PENCILS-v1 pattern). The pencil
   opens the same post editor as Settings; when the dialog closes the
   select is rebuilt and the edited post stays selected. */
function refreshPostPencils() {
  const a = document.getElementById('uPostPencil'); if (a) a.style.display = pencilIsSup() ? '' : 'none';
  const b = document.getElementById('abPostPencil'); if (b) b.style.display = pencilIsSup() ? '' : 'none';
}
document.getElementById('uPostPencil').onclick = () => {
  if (!supOnly()) return;
  const cur = document.getElementById('uPost').value;
  pencilAfterDlg('adminDlg', () => fillPostSelect(document.getElementById('uPost'), cur));
  openPostEditor(cur || null);
};
document.getElementById('abPostPencil').onclick = () => {
  if (!supOnly()) return;
  const cur = document.getElementById('abPost').value;
  pencilAfterDlg('adminDlg', () => { fillPostSelect(document.getElementById('abPost'), cur); const p = postById(document.getElementById('abPost').value); if (p) ablaghApplyPostAccesses(p.accessKeys || []); });
  openPostEditor(cur || null);
};""",
            'postpencil-wire')
    # -- 4. Visibility when the user form opens (new user) --
    s = rep(s,
            """  fillUnitSelect(document.getElementById('uUnit'), myUnit);
  fillPostSelect(document.getElementById('uPost'), '');
  fillOuOfficeSelects('', '');""",
            """  fillUnitSelect(document.getElementById('uUnit'), myUnit);
  fillPostSelect(document.getElementById('uPost'), '');
  refreshPostPencils(); /* v2.30-POST-PENCIL (item 3) */
  fillOuOfficeSelects('', '');""",
            'postpencil-vis-reset')
    # -- 5. Visibility when editing a user --
    s = rep(s,
            """  fillUnitSelect(document.getElementById('uUnit'), u.unit || myUnit);
  fillPostSelect(document.getElementById('uPost'), u.post || '');""",
            """  fillUnitSelect(document.getElementById('uUnit'), u.unit || myUnit);
  fillPostSelect(document.getElementById('uPost'), u.post || '');
  refreshPostPencils(); /* v2.30-POST-PENCIL (item 3) */""",
            'postpencil-vis-edit')
    # -- 6. Visibility when the ablagh form opens --
    s = rep(s,
            """  fillPostSelect(document.getElementById('abPost'), '');
  fillEmpTypeSelect(document.getElementById('abEmploymentType'), 'et-rasmi'); /* v2.30-EMPTYPE */""",
            """  fillPostSelect(document.getElementById('abPost'), '');
  refreshPostPencils(); /* v2.30-POST-PENCIL (item 3) */
  fillEmpTypeSelect(document.getElementById('abEmploymentType'), 'et-rasmi'); /* v2.30-EMPTYPE */""",
            'postpencil-vis-ablagh')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch('template-v2.html')
    print(f'patch_v230_item3 ({MARK}) DONE')
