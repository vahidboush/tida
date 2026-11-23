#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 — two small fixes:
H1: header dedup — when the actor name equals the role (the supervisor
    account's name IS «سرپرست»), don't show «سرپرست — سرپرست».
H2: _postHistory — the «آخرین فعالیت» feed never survived a reload because
    history syncs only via whole-state POSTs and _saveOnce returns early
    when the record save succeeds. After a successful record save, post the
    history best-effort to POST /api/history {token, history:[...]} (contract
    with the Go server work); only when it changed, silent on failure, and
    the signature is NOT marked sent unless the server said OK (retry next
    save). The whole-state POST path already carries history, so its success
    marks the signature too.
"""
P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()

def rep(old, new, n=1, label=''):
    global s
    c = s.count(old)
    assert c == n, f'{label}: expected {n}, found {c}: {old[:90]!r}'
    s = s.replace(old, new)

# H1
rep("""  if (logged) {
    document.getElementById('headUserName').textContent = getActor();
    document.getElementById('headUserRole').textContent = ' — ' + getRole();
  }""",
"""  if (logged) {
    const _nm = getActor(), _rl = getRole();
    document.getElementById('headUserName').textContent = _nm;
    document.getElementById('headUserRole').textContent = (_nm === _rl) ? '' : ' — ' + _rl; /*VISUAL-FIX-v2.1: the supervisor account's name IS «سرپرست» — don't print it twice */
  }""", label='H1 header dedup')

# H2a: _postHistory method, right before _saveOnce
rep("""  async _saveOnce() {
    if (this.mode === 'network' && this.online) {
      try {
                _updateClearedMarkers();""",
"""  _histSigOf() { try { return changeLog.length + ':' + ((changeLog[0] && changeLog[0].ts) || ''); } catch (e) { return ''; } },
  async _postHistory() { /*VISUAL-FIX-v2.1 (§7): history syncs only via whole-state POSTs, so the activity feed never survived a reload when the record save succeeded — post it best-effort here */
    try {
      if (this.mode !== 'network' || !this.online || !changeLog.length) return;
      const sig = this._histSigOf();
      if (this._histSig === sig) return;
      const r = await this._fetch('/api/history', { method: 'POST', body: JSON.stringify({ token: admin.token || undefined, history: changeLog }) }, 8000);
      if (r.ok) this._histSig = sig;
    } catch (e) { /* history sync must never break a save */ }
  },
  async _saveOnce() {
    if (this.mode === 'network' && this.online) {
      try {
                _updateClearedMarkers();""", label='H2a _postHistory method')

# H2b: after a successful record save, fire-and-forget the history post
rep("""        if (await v2RecordSave.call(this)) return;""",
"""        if (await v2RecordSave.call(this)) { this._postHistory(); return; }""", label='H2b record-save hook')

# H2c: whole-state POST already carries history — mark the signature sent
rep("""        if (!(await window.v2EstablishSnapshot(true))) this._recSnap = {};
        this._recMeta = v2MetaSnapshot();
        return;""",
"""        if (!(await window.v2EstablishSnapshot(true))) this._recSnap = {};
        this._recMeta = v2MetaSnapshot();
        this._histSig = this._histSigOf();
        return;""", label='H2c whole-state marks history sent')

open(P, 'w', encoding='utf-8').write(s)
print('OK — header dedup + _postHistory applied')
