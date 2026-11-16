#!/usr/bin/env python3
# patch_v227_driver.py — fix the audit driver to use the real user paths
# (Q-SETTINGS-01/02/03) + assert Q-SEARCH-02. Anchor-based, idempotent, fail-loud.
import sys

PATH = 'driver/qa-audit-v227.js'
text = open(PATH, encoding='utf-8').read()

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

# 1. Open settings via the gear button (real path -> renderSettingsManagers).
rep('driver-gear-open',
"""  await step('settings: cards', async () => {
    await view('settings'); await shot('dark', '31-settings-cards.png');""",
"""  await step('settings: cards', async () => {
    /* v2.27-DRIVER: open settings via the gear button (real user path) — it calls
       renderSettingsManagers(); showView('settings') alone leaves the reference
       managers (cats/canned/config) empty (Q-SETTINGS-02). */
    await clickById('serverBtn'); await sleep(900); await shot('dark', '31-settings-cards.png');""",
'v2.27-DRIVER: open settings')

# 2. Drop the phantom 'conn' section (no such data-setsec exists — Q-SETTINGS-03).
rep('driver-no-conn',
"""  const SECTIONS = ['admins','backup','users','tickets','ad','server','config','ai','agents','appearance','delivery','security','debug','conn'];""",
"""  const SECTIONS = ['admins','backup','users','tickets','ad','server','config','ai','agents','appearance','delivery','security','debug']; /* v2.27-DRIVER: 'conn' was a phantom section (Q-SETTINGS-03) */""",
"/* v2.27-DRIVER: 'conn' was a phantom section")

# 3. Open each section by clicking its card (real path) + assert box contents.
rep('driver-card-click',
"""  for (const s of SECTIONS) {
    await step('settings: section ' + s, async () => {
      await ev(`(function(){ showSettingsSection('${s}'); return 'ok'; })()`);
      await sleep(800);
      await shot('dark', '32-set-' + s + '.png');
      const t = await viewText();
      check('settings: section ' + s + ' renders', t > 200, 'len=' + t);
    });
  }""",
"""  for (const s of SECTIONS) {
    await step('settings: section ' + s, async () => {
      /* v2.27-DRIVER: click the card (real user path) — showSettingsSection alone
         used to leave the ai/agents/appearance/delivery boxes empty (Q-SETTINGS-01). */
      await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="${s}"]'); if(c) c.click(); return 'ok'; })()`);
      await sleep(1000);
      await shot('dark', '32-set-' + s + '.png');
      const t = await viewText();
      check('settings: section ' + s + ' renders', t > 200, 'len=' + t);
      /* v2.27-DRIVER: the boxes/managers must actually be filled, not just the card text. */
      const boxLen = await ev(`(function(){ var m={ai:'aiSettingsBox',agents:'agentSettingsBox',appearance:'appearanceSettingsBox',delivery:'deliverySettingsBox',tickets:'catsMgr',config:'configMgr'}; var b=document.getElementById(m['${s}']||'__none__'); return b? b.innerHTML.length : -1; })()`);
      if (['ai','agents','appearance','delivery','tickets','config'].includes(s)) check('settings: section ' + s + ' box filled', boxLen > 50, 'boxLen=' + boxLen);
    });
  }""",
'v2.27-DRIVER: click the card')

# 4. Sub-steps: open sections via the card too.
for sec in ['admins', 'server', 'tickets', 'security', 'config', 'users']:
    rep('driver-sub-' + sec,
        """await ev(`(function(){ showSettingsSection('%s'); return 'ok'; })()`);""" % sec,
        """await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="%s"]'); if(c) c.click(); return 'ok'; })()`); /* v2.27-DRIVER: card click, real path */""" % sec,
        'data-setsec="%s"' % sec)

# 5. Q-SEARCH-02: assert the dropdown hides after the Enter jump.
rep('driver-enter-hide',
"""    check('global search: Enter jumps to delivery with delivQ set', viewAfter === 'view-delivery' && delivQVal === 'حسین', 'view ->' + viewAfter + ' delivQ=' + delivQVal + ' boxVis=' + boxAfter.vis + ' (Q-SEARCH-02: box should hide after fix)');""",
"""    check('global search: Enter jumps to delivery with delivQ set', viewAfter === 'view-delivery' && delivQVal === 'حسین', 'view ->' + viewAfter + ' delivQ=' + delivQVal + ' boxVis=' + boxAfter.vis);
    check('global search: Enter hides the results box (Q-SEARCH-02)', boxAfter.vis === false, 'boxVis=' + boxAfter.vis);""",
'Q-SEARCH-02)')

open(PATH, 'w', encoding='utf-8').write(text)
print('WROTE ' + PATH)
