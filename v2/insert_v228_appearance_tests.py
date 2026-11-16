#!/usr/bin/env python3
# Insert v2.28-SELECT-THEME appearance checks (V228-96..98) into check-v228.js,
# after the V228-95 check, before the V228-55 console-errors check.
import sys
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
anchor = "  check('V228-55 zero console errors'"
assert t.count(anchor) == 1, 'anchor not unique'
block = '''  // v2.28-SELECT-THEME (appearance section): the v2.27 audit missed these controls.
  // Acceptance case is the light theme (user's screenshot).
  const apCheck = async () => await evj(`(function(){
    var ids = ['apTheme','apPalette','apFontSize','apDensity','apRadius','apBg'];
    var probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--input)'; probe.style.color = 'var(--ink)';
    probe.style.borderColor = 'var(--line)'; probe.style.accentColor = 'var(--good)';
    document.body.appendChild(probe);
    var pcs = getComputedStyle(probe);
    var bs = getComputedStyle(document.body);
    var radiusVar = getComputedStyle(document.documentElement).getPropertyValue('--radius').trim();
    var bad = [];
    ids.forEach(function(id){
      var el = document.getElementById(id);
      if (!el) { bad.push(id + ':missing'); return; }
      var cs = getComputedStyle(el);
      if (cs.fontFamily !== bs.fontFamily) bad.push(id + ':font');
      if (cs.borderRadius !== radiusVar) bad.push(id + ':radius=' + cs.borderRadius + '!=' + radiusVar);
      if (cs.backgroundColor !== pcs.backgroundColor) bad.push(id + ':bg');
      if (cs.color !== pcs.color) bad.push(id + ':color');
      if (cs.borderTopColor !== pcs.borderTopColor) bad.push(id + ':border');
    });
    var cbs = ['apAnimations','apHints'];
    cbs.forEach(function(id){
      var el = document.getElementById(id);
      if (!el) { bad.push(id + ':missing'); return; }
      var cs = getComputedStyle(el);
      if (cs.width !== '20px' || cs.height !== '20px') bad.push(id + ':size=' + cs.width + 'x' + cs.height);
      if (cs.accentColor !== pcs.accentColor) bad.push(id + ':accent');
    });
    probe.remove();
    return JSON.stringify({ bad: bad, radiusVar: radiusVar, theme: document.documentElement.getAttribute('data-theme') });
  })()`);
  /* Switch themes the way the app does (saveAppearance + applyAppearance):
     store.setTheme only writes localStorage and never applies. Also close
     any open dialog first (the unified-report dialog from V228-92/93 would
     otherwise cover the shot). */
  await ev(`(function(){ try { closeAdminDlg(); } catch(e){} try { closeDrawers(); } catch(e){} var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  const apLight = await apCheck();
  check('V228-96 appearance controls match the theme in light mode (6 selects + 2 checkboxes)', apLight.bad.length === 0 && apLight.theme === 'light', JSON.stringify(apLight));
  await shot('v228-appearance-light.png');
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'dark'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  const apDark = await apCheck();
  check('V228-97 appearance controls match the theme in dark mode too', apDark.bad.length === 0 && apDark.theme === 'dark', JSON.stringify(apDark));
  await shot('v228-appearance-dark.png');
  await closeSettings();

'''
t = t.replace(anchor, block + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-APPEARANCE-TESTS OK (V228-96..98)')
