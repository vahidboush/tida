#!/usr/bin/env python3
# patch_v227_fixes.py — v2.27 QA fixes (Q-TICKETS-01, Q-SEARCH-02, Q-SEARCH-03,
# Q-UI-01, Q-SETTINGS-01-defensive). Anchor-based, idempotent, fail-loud.
# Usage: python3 patch_v227_fixes.py   (from ~/workspace/kb-app/v2)
import sys

PATH = 'work/template-v2.html'
text = open(PATH, encoding='utf-8').read()
orig = text
reps = []

def rep(name, old, new, marker):
    global text
    if marker in text:
        print('SKIP (already applied): ' + name)
        return
    if old not in text:
        print('FAIL: anchor not found: ' + name)
        sys.exit(1)
    text = text.replace(old, new, 1)
    print('OK: ' + name)

# --- 1. Q-TICKETS-01: chat view must honour the ticket filters ----------
rep('Q-TICKETS-01',
"""  const q = ((document.getElementById('ticketChatQ') || {}).value || '').trim();
  let convs = ticketConversations();""",
"""  const q = ((document.getElementById('ticketChatQ') || {}).value || '').trim();
  let convs = ticketConversations();
  /* v2.27-TICKET-CHAT-FILTER: the chat view must honour the same filters as the
     table view (status/priority/category/unit/search/queue) — ticketFilteredList()
     carries that predicate; keep only conversations with at least one ticket in it.
     ticketChatQ (person name) still applies separately below. */
  const _allowed = new Set(ticketFilteredList().map(t => t.id));
  convs = convs.filter(c => c.tickets.some(t => _allowed.has(t.id)));""", 'v2.27-TICKET-CHAT-FILTER')

# --- 2. Q-SEARCH-03a: map server `collection` (plural) to singular go -----
rep('Q-SEARCH-03-map',
"""        var rows = d.hits.map(function (h) {
          return '<button type="button" class="gs-row" data-v2go="' + h.type + '" data-v2id="' + esc(h.id) + '"><b>' + esc(h.title) + '</b> <span class="meta">' + esc(h.sub || '') + '</span></button>';
        }).join('');""",
"""        /* v2.27-SEARCH-V2GO: the server sends `collection` (plural: users/tickets/...)
           — the client read `h.type` (undefined), so no result row ever navigated.
           Map to the singular go values the click handler expects. */
        var _v2goMap = { users: 'user', tickets: 'ticket', deliveries: 'delivery', servers: 'server', netEquip: 'netEquip', entries: 'entry', projects: 'project', tasks: 'task' };
        var rows = d.hits.map(function (h) {
          var _go = _v2goMap[h.collection] || h.type || '';
          return '<button type="button" class="gs-row" data-v2go="' + _go + '" data-v2id="' + esc(h.id) + '"><b>' + esc(h.title) + '</b> <span class="meta">' + esc(h.sub || '') + '</span></button>';
        }).join('');""", 'v2.27-SEARCH-V2GO')

# --- 3. Q-SEARCH-03b: project/task branches + clear input (mirror local) ---
rep('Q-SEARCH-03-handler',
"""            else if (go === 'netEquip') { showView('netequip'); setTimeout(function () { openNetEqForm(id); }, 60); }
            else if (go === 'entry') { var e = (entries || []).find(function (x) { return x.id === id; }); if (e) openSolution(e.code || id); }""",
"""            else if (go === 'netEquip') { showView('netequip'); setTimeout(function () { openNetEqForm(id); }, 60); }
            else if (go === 'entry') { var e = (entries || []).find(function (x) { return x.id === id; }); if (e) openSolution(e.code || id); }
            /* v2.27-SEARCH-V2GO: project/task branches (mirror the local handler) + clear the input after navigating, like the local handler does. */
            else if (go === 'project') { showView('mizito'); setTimeout(function () { mzProjectFilter = id; renderMizito(); }, 60); }
            else if (go === 'task') { showView('mizito'); setTimeout(function () { openTaskDetail(id); }, 60); }
            var _inp = document.getElementById('headLookup'); if (_inp) _inp.value = '';""", 'project/task branches (mirror the local handler)')

# --- 4. Q-SEARCH-02: hide the dropdown after the Enter jump ---------------
rep('Q-SEARCH-02',
"""  q.dispatchEvent(new Event('input', { bubbles: true }));
  showView('delivery');""",
"""  q.dispatchEvent(new Event('input', { bubbles: true }));
  showView('delivery');
  /* v2.27-SEARCH-ENTER-HIDE: hide the global-search dropdown after jumping —
     the row-click handler does this, the Enter path did not, so the box floated
     over the fresh view. */
  const _gsBox = document.getElementById('globalSearchResults'); if (_gsBox) _gsBox.style.display = 'none';""", 'v2.27-SEARCH-ENTER-HIDE')

# --- 5. Q-UI-01: tab label «تجهیزات» -> «تجهیزات تحویل‌شده» --------------
rep('Q-UI-01',
"""              <button type="button" data-tab="equip">تجهیزات <span id="udEquipN"></span></button>""",
"""              <button type="button" data-tab="equip">تجهیزات تحویل‌شده <span id="udEquipN"></span></button> <!--v2.27-USER-TAB-LABEL: the counter counts delivered items, not network gear-->""", 'v2.27-USER-TAB-LABEL')

# --- 6. Q-SETTINGS-01 (defensive): render from inside showSettingsSection -
rep('Q-SETTINGS-01',
"""function showSettingsSection(key) {
  document.querySelectorAll('#view-settings .set-sec').forEach(function (s) { s.classList.toggle('on', !!key && s.getAttribute('data-setsec') === key); }); /* v2.21-MGMT-PANEL */""",
"""function showSettingsSection(key) {
  /* v2.27-SETTINGS-RENDER: render the section's controls here, not only from the
     card onclick — any other caller of showSettingsSection used to open an empty
     section (ai/agents/appearance/delivery/debug boxes are filled by render fns).
     Re-rendering is idempotent: the render fns rewrite the box contents. */
  if (key === 'ai') renderAISettings();
  else if (key === 'agents') renderAgentSettings();
  else if (key === 'appearance') renderAppearanceSettings();
  else if (key === 'delivery') renderDeliverySettings();
  else if (key === 'debug') renderDebugSection();
  document.querySelectorAll('#view-settings .set-sec').forEach(function (s) { s.classList.toggle('on', !!key && s.getAttribute('data-setsec') === key); }); /* v2.21-MGMT-PANEL */""", 'v2.27-SETTINGS-RENDER')

if text == orig:
    print('NO-OP: nothing changed (all already applied)')
else:
    open(PATH, 'w', encoding='utf-8').write(text)
    print('WROTE ' + PATH)
