# -*- coding: utf-8 -*-
"""v2.28 AD-update ticket + governing routing rule.
Anchor-based, idempotent, fail-loud. Run once from ~/workspace/kb-app/v2:
  python3 patch_v228_adupdate.py
Covers (user decisions, 16 Nov):
  - GOVERNING RULE: tickets always go to the operator covering the LATEST
    Office/OU registered for the employee. Routing derives the effective
    unit at ticket time (personRoutingUnit): ou first, then office ONLY
    when it names a known unit (legacy office values are building names
    like «ساختمان منطقه ۲» and must never route), then the stored unit.
    Applied to saveTicket, updateTicketRrHint and ticketRequesterUnit —
    so no write path (ablagh, AD drawer, manual edit, import) can leave
    routing stale.
  - v2.28-AD-UPDATE-TICKET: in saveAdUpdate, after a successful AD update
    that actually changed something (j.changed non-empty):
      * the person's unit follows the move (OU-changed -> new OU, else
        Office-changed -> new Office) — a second layer keeping the stored
        unit truthful;
      * a transfer work ticket for the DESTINATION راهبر (assignee =
        adUpdatePick(new unit), deterministic first-by-id mirroring the
        server's ablaghRRPick; no CC — the source راهبر is NOT CC'd);
      * a departure-notice ticket for the SOURCE راهبر: exactly one,
        sent once, whose whole content is «[name] از [src] داره می‌ره به
        [dst]» — deduped by person + ablagh ref (so the same transfer
        through both the ablagh form and this drawer still notifies
        only once); skipped when the unit did not change, when the same
        person covers both units, or when nobody covers either unit
        (the work ticket already reaches the supervisor queue then).
    On AD failure no ticket is created. The local-record update + DN fix
    stay as-is.
"""
import sys

TPL = 'work/template-v2.html'

src = open(TPL, encoding='utf-8').read()
orig = src
n = [0]


def rep(old, new, name):
    global src
    c = src.count(old)
    if c == 0:
        print('FAIL: anchor not found: %s' % name)
        sys.exit(1)
    if c > 1:
        print('FAIL: anchor not unique (%d): %s' % (c, name))
        sys.exit(1)
    src = src.replace(old, new, 1)
    n[0] += 1
    print('OK %s' % name)


# ---- 1. personRoutingUnit + ticketRequesterUnit. ----
rep(
    """function ticketRequesterUnit(t) { const rq = ticketRequester(t); return rq ? (rq.unit || '') : ''; } /*VISUAL-FIX-v2.1: the ticket's unit comes from its requester */""",
    """/* v2.28-AD-UPDATE-TICKET (governing rule): the effective routing unit
   of a person is their LATEST registered Office/OU — the org unit (ou)
   first, then the workplace (office) ONLY when it names a known unit
   (legacy office values are building names like «ساختمان منطقه ۲» and
   must never route), then the stored unit (fallback when neither is set).
   Ticket routing must never read u.unit directly — it goes stale when the
   Office/OU moves without the unit field. */
function personRoutingUnit(u) {
  if (!u) return '';
  const ou = (u.ou || '').trim();
  if (ou) return ou;
  const off = (u.office || '').trim();
  if (off && allUnits().indexOf(off) >= 0) return off;
  return (u.unit || '').trim();
}
function ticketRequesterUnit(t) { const rq = ticketRequester(t); return personRoutingUnit(rq); } /*VISUAL-FIX-v2.1: the ticket's unit comes from its requester */""",
    'personRoutingUnit')

# ---- 2. updateTicketRrHint must show the same unit routing will use. ----
rep(
    """  const peek = ticketRRPeek(rq.unit || '');
  const name = peek ? (admin.roster.find(r => r.id === peek) || {}).name : '';
  el.textContent = name
    ? 'پیشنهاد چرخشی واحد «' + (rq.unit || '—') + '»: ' + name + ' — اگر مسئول را خالی بگذاری، تیکت به او می‌رسد.'
    : 'برای واحد «' + (rq.unit || '—') + '» راهبری نیست؛ تیکت بدون مسئول ثبت می‌شود.';""",
    """  const rUnit = personRoutingUnit(rq); /*v2.28-AD-UPDATE-TICKET: the hint must match the real routing (latest Office/OU)*/
  const peek = ticketRRPeek(rUnit);
  const name = peek ? (admin.roster.find(r => r.id === peek) || {}).name : '';
  el.textContent = name
    ? 'پیشنهاد چرخشی واحد «' + (rUnit || '—') + '»: ' + name + ' — اگر مسئول را خالی بگذاری، تیکت به او می‌رسد.'
    : 'برای واحد «' + (rUnit || '—') + '» راهبری نیست؛ تیکت بدون مسئول ثبت می‌شود.';""",
    'rr-hint-routing-unit')

# ---- 3. saveTicket routes by the latest Office/OU. ----
rep(
    """  const rq = users.find(x => x.id === requesterId);
  const unit = rq ? (rq.unit || '') : '';""",
    """  const rq = users.find(x => x.id === requesterId);
  const unit = personRoutingUnit(rq); /*v2.28-AD-UPDATE-TICKET: route by the latest Office/OU, never the stale stored unit*/""",
    'saveTicket-routing-unit')

# ---- 4. adUpdatePick + saveAdUpdate rewrite (unit sync + tickets). ----
rep(
    """async function saveAdUpdate() {
  const u = users.find(x => x.id === adUpdatingUserId);
  const err = document.getElementById('adUpdErr');
  if (!u) { closeDrawers(); return; }
  const officeUnit = document.getElementById('adUpdOffice').value;
  const ouUnit = document.getElementById('adUpdOu').value;
  const ablagh = document.getElementById('adUpdAblagh').value.trim();
  if (!ablagh) { err.textContent = 'مرجع ابلاغ را وارد کن (شماره/تاریخ ابلاغ).'; return; }
  const ouDn = ouUnit ? ((adStatusCache || {}).ouMap || {})[ouUnit] : '';
  if (ouUnit && !ouDn) { err.textContent = 'برای واحد «' + ouUnit + '» OU در AD تنظیم نشده؛ اول در تنظیمات AD نگاشت واحد به OU را ست کن.'; return; }
  err.textContent = '';
  try {
    const j = await adCall('/api/ad/user/update', { dn: u.adDn, office: officeUnit, ou: ouDn || '', ablaghRef: ablagh });
    u.office = officeUnit;
    if (ouDn) {
      u.ou = ouUnit;
      // The AD object moved: the stored DN must follow it, or later AD
      // calls (read/reset) would use the stale DN and fail.
      const comma = u.adDn.indexOf(',');
      u.adDn = (comma >= 0 ? u.adDn.substring(0, comma) : u.adDn) + ',' + ouDn;
    }
    adInfoCache[u.id] = { dn: u.adDn, office: officeUnit, ou: ouDn || (adInfoCache[u.id] || {}).ou, cn: u.firstName + ' ' + u.lastName, sam: u.adSam || '' };
    logChange('edit', 'user', 'کاربر «' + userFullName(u) + '»', 'Office و OU در AD به‌روز شد (ابلاغ ' + ablagh + '؛ تغییر: ' + (j.changed || []).join('، ') + ')', { recordId: u.id });
    store.save(); closeDrawers(); renderUserDetail();
    toast('در AD ثبت شد (' + (j.changed || []).join('، ') + ').');
  } catch (e) {
    err.textContent = e.message;
  }
}""",
    """/* v2.28-AD-UPDATE-TICKET: deterministic first-by-id راهبر pick for a
   unit — mirrors the server's ablaghRRPick (role-op, not guest, available,
   scopes empty or containing the unit). No round-robin rotation: the
   AD-update ticket must go to a predictable recipient. */
function adUpdatePick(unit) {
  const elig = admin.roster.filter(r => {
    const role = roleById(r.roleId || 'role-op');
    if (!role || role.level !== 'op') return false;
    if ((r.roleId || '') === 'role-guest') return false;
    if (!operatorAvailable(r)) return false;
    const sc = r.scopes || [];
    return !sc.length || !unit || sc.indexOf(unit) >= 0;
  }).sort((a, b) => a.id.localeCompare(b.id));
  return elig.length ? elig[0].id : '';
}
async function saveAdUpdate() {
  const u = users.find(x => x.id === adUpdatingUserId);
  const err = document.getElementById('adUpdErr');
  if (!u) { closeDrawers(); return; }
  const officeUnit = document.getElementById('adUpdOffice').value;
  const ouUnit = document.getElementById('adUpdOu').value;
  const ablagh = document.getElementById('adUpdAblagh').value.trim();
  if (!ablagh) { err.textContent = 'مرجع ابلاغ را وارد کن (شماره/تاریخ ابلاغ).'; return; }
  const ouDn = ouUnit ? ((adStatusCache || {}).ouMap || {})[ouUnit] : '';
  if (ouUnit && !ouDn) { err.textContent = 'برای واحد «' + ouUnit + '» OU در AD تنظیم نشده؛ اول در تنظیمات AD نگاشت واحد به OU را ست کن.'; return; }
  err.textContent = '';
  // v2.28-AD-UPDATE-TICKET: the source side is the person's unit BEFORE
  // this move (from the latest Office/OU, not the stored unit field).
  const oldUnit = personRoutingUnit(u);
  const oldOffice = ((adInfoCache[u.id] || {}).office || u.office || '');
  const oldOu = u.ou || '';
  try {
    const j = await adCall('/api/ad/user/update', { dn: u.adDn, office: officeUnit, ou: ouDn || '', ablaghRef: ablagh });
    const changed = j.changed || [];
    const officeChanged = changed.indexOf('office') >= 0;
    const ouChanged = changed.indexOf('ou') >= 0;
    u.office = officeUnit;
    if (ouDn) {
      u.ou = ouUnit;
      // The AD object moved: the stored DN must follow it, or later AD
      // calls (read/reset) would use the stale DN and fail.
      const comma = u.adDn.indexOf(',');
      u.adDn = (comma >= 0 ? u.adDn.substring(0, comma) : u.adDn) + ',' + ouDn;
    }
    // v2.28-AD-UPDATE-TICKET: the person's unit follows the move — the OU
    // is the org unit; when only the Office moved, the unit follows the
    // Office (where the person now sits). Without this, future tickets
    // would keep routing to the OLD operator. Routing itself also derives
    // from the latest Office/OU (personRoutingUnit), so it stays right
    // even for older records whose stored unit is stale.
    let newUnit = oldUnit;
    if (ouChanged && ouUnit) newUnit = ouUnit;
    else if (officeChanged && officeUnit) newUnit = officeUnit;
    if (changed.length && newUnit && newUnit !== u.unit) u.unit = newUnit;
    adInfoCache[u.id] = { dn: u.adDn, office: officeUnit, ou: ouDn || (adInfoCache[u.id] || {}).ou, cn: u.firstName + ' ' + u.lastName, sam: u.adSam || '' };
    logChange('edit', 'user', 'کاربر «' + userFullName(u) + '»', 'Office و OU در AD به‌روز شد (ابلاغ ' + ablagh + '؛ تغییر: ' + changed.join('، ') + ')' + (newUnit !== oldUnit ? ' • واحد: ' + (oldUnit || '—') + ' ← ' + newUnit : ''), { recordId: u.id });
    let workTicket = null;
    if (changed.length) {
      // Transfer work ticket for the DESTINATION راهبر (the operator
      // covering the latest Office/OU). The source راهبر is NOT CC'd
      // here — he gets a single departure-notice ticket below instead.
      const destId = adUpdatePick(newUnit);
      workTicket = normalizeTicket({ code: ticketCodeNext(), title: 'انتقال در AD: ' + userFullName(u) + ' — ' + (oldUnit || '—') + ' ← ' + (newUnit || '—'), desc: 'ابلاغ ' + ablagh + '\\nشخص: ' + userFullName(u) + ' — کد ملی ' + (u.nationalId || '—') + '\\nOffice: ' + (oldOffice || '—') + ' ← ' + (officeUnit || '—') + '\\nOU: ' + (oldOu || '—') + ' ← ' + (ouUnit || '—') + '\\nتغییر Office/OU در AD ثبت شد؛ دسترسی‌ها و دارایی‌های شخص را به واحد تازه منتقل کن.', type: 'access', categoryId: 'tc-acc', priority: 'high', requesterId: u.id, assigneeId: destId, ccIds: [], status: destId ? 'open' : 'new', origin: 'ad-update', ablaghRef: ablagh });
      ticketHist(workTicket, 'از تغییر Office/OU در AD ساخته شد (ابلاغ ' + ablagh + ')');
      tickets.unshift(workTicket);
      // Departure notice for the SOURCE راهبر: exactly one ticket, sent
      // once, whose whole content is the departure sentence. Deduped by
      // person + ablagh ref, so the same transfer processed through both
      // the ablagh form and this drawer still notifies only once.
      // Skipped when the unit did not actually change, when the same
      // person covers both units (he already has the work ticket), or
      // when nobody covers either unit (the work ticket already reaches
      // the supervisor queue).
      const srcId = adUpdatePick(oldUnit);
      const noticeText = userFullName(u) + ' از ' + oldUnit + ' داره می‌ره به ' + newUnit;
      const noticeExists = tickets.some(x => x && x.origin === 'transfer-notice' && x.requesterId === u.id && (x.ablaghRef || '') === ablagh);
      const samePerson = !!srcId && srcId === destId;
      const nobody = !srcId && !destId;
      if (oldUnit && newUnit && oldUnit !== newUnit && !noticeExists && !samePerson && !nobody) {
        const nt = normalizeTicket({ code: ticketCodeNext(), title: 'انتقال ' + userFullName(u) + ' از ' + oldUnit + ' به ' + newUnit, desc: noticeText, type: 'request', categoryId: 'tc-acc', priority: 'high', requesterId: u.id, assigneeId: srcId, ccIds: [], status: srcId ? 'open' : 'new', origin: 'transfer-notice', ablaghRef: ablagh });
        ticketHist(nt, 'اطلاع‌رسانی انتقال (ابلاغ ' + ablagh + ')');
        tickets.unshift(nt);
      }
    }
    store.save(); closeDrawers(); renderUserDetail();
    toast('در AD ثبت شد (' + changed.join('، ') + ').' + (workTicket ? ' تیکت انتقال ' + workTicket.code + ' ساخته شد.' : ''));
  } catch (e) {
    err.textContent = e.message;
  }
}""",
    'saveAdUpdate-tickets')

# ---- 5. Drawer hint mentions the tickets + unit sync. ----
rep(
    """    <p class="hint">Office در AD نوشته می‌شود و رکورد کاربر به OU واحد تازه منتقل می‌شود. تغییر با مرجع ابلاغ در لاگ ثبت می‌شود؛ دسترسی‌ها خودکار عوض نمی‌شوند.</p>""",
    """    <p class="hint">Office در AD نوشته می‌شود و رکورد کاربر به OU واحد تازه منتقل می‌شود. تغییر با مرجع ابلاغ در لاگ ثبت می‌شود؛ دسترسی‌ها خودکار عوض نمی‌شوند.<!--v2.28-AD-UPDATE-TICKET:--> با ثبت تغییر، تیکت انتقال برای راهبر مقصد و یک اطلاع‌رسانی خروج برای راهبر مبدا ساخته می‌شود و واحد شخص هم به‌روز می‌شود تا تیکت‌های بعدی به راهبر تازه برسند.</p>""",
    'drawer-hint')

if src == orig:
    print('FAIL: no changes')
    sys.exit(1)
open(TPL, 'w', encoding='utf-8').write(src)
print('PATCH-V228-ADUPDATE OK (%d reps)' % n[0])
