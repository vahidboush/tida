// check-v297-declutter.js — v2.97 drivercheck (marker v2.97-DECLUTTER-SETTINGS):
// the v3 settings declutter plan (v3/declutter-settings.json) must list the
// REAL settings cards: every listed card exists in template-v2.html (same
// data-setsec key + same <b> title), the groups cover all template cards
// exactly once, and no key repeats. Reference-only file — no product code.
// Plain node script, NO Electron, no server needed.
// Env: JSON=v3/declutter-settings.json, TPL=v2/work/template-v2.html,
//   OUT=v2/driver (writes v297-declutter-results.json + v297-declutter-console.log)
// Usage: node v2/driver/check-v297-declutter.js   (exit 0 = all pass)
const fs = require('fs');
const path = require('path');
const ROOT = '/home/hatch/workspace/payegeh-danesh';
const OUT = process.env.OUT || path.join(ROOT, 'v2/driver');
const JSON_PATH = process.env.JSON || path.join(ROOT, 'v3/declutter-settings.json');
const TPL_PATH = process.env.TPL || path.join(ROOT, 'v2/work/template-v2.html');
const LOG = path.join(OUT, 'v297-declutter-console.log');
const JSON_OUT = path.join(OUT, 'v297-declutter-results.json');
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0;
const results = { passes: 0, failures: 0, tests: {}, notes: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };

// --- load plan + template
let plan = null;
try { plan = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')); } catch (e) { plan = null; }
check('V297-1', !!plan, plan ? 'declutter-settings.json parses' : 'JSON parse failed: ' + JSON_PATH);
if (!plan) { finish(); }
check('V297-2', plan.marker === 'v2.97-DECLUTTER-SETTINGS', 'marker=' + plan.marker);
check('V297-3', Array.isArray(plan.groups) && plan.groups.length > 0, 'groups=' + (plan.groups || []).length);

const tpl = fs.readFileSync(TPL_PATH, 'utf8');
// template cards: lines with class="set-card" data-setsec="KEY" ... <b>TITLE</b>
const cardRe = /class="set-card"[^>]*data-setsec="([a-z]+)"[^>]*>[\s\S]*?<b>([^<]+)<\/b>/g;
const tplCards = {}; // key -> title
let m;
while ((m = cardRe.exec(tpl)) !== null) { tplCards[m[1]] = m[2]; }
const tplKeys = Object.keys(tplCards);
check('V297-4', tplKeys.length === 21, 'template has ' + tplKeys.length + ' .set-card buttons (expected 21)');
check('V297-5', new Set(tplKeys).size === tplKeys.length, 'template keys unique');

// --- plan coverage
const listed = [];
(plan.groups || []).forEach((g, gi) => {
  check('V297-G' + (gi + 1) + '-meta', typeof g.name === 'string' && g.name.length > 0 &&
    typeof g.defaultOpen === 'boolean' && typeof g.reason === 'string' && g.reason.length > 0 &&
    Array.isArray(g.cards) && g.cards.length > 0,
    'group ' + (gi + 1) + ' (' + (g.name || '?') + '): name + defaultOpen=' + g.defaultOpen + ' + reason + ' + ((g.cards || []).length) + ' cards');
  (g.cards || []).forEach(c => listed.push({ key: c.key, title: c.title, group: g.name }));
});
check('V297-6', listed.length === 21, 'plan lists ' + listed.length + ' cards (expected 21)');
const listedKeys = listed.map(c => c.key);
check('V297-7', new Set(listedKeys).size === listedKeys.length, 'no duplicate keys in plan');
check('V297-8', listedKeys.slice().sort().join(',') === tplKeys.slice().sort().join(','),
  'plan keys == template keys (exact coverage, each once)');

// --- per-card existence in template (key + title)
listed.forEach((c, i) => {
  const n = 'V297-C' + String(i + 1).padStart(2, '0');
  check(n, tplCards[c.key] === c.title, c.key + ' in group "' + c.group + '" :: template title="' + (tplCards[c.key] || 'MISSING') + '" plan title="' + c.title + '"');
});

// --- group order sanity: orders 1..N, unique
const orders = (plan.groups || []).map(g => g.order);
check('V297-9', orders.slice().sort((a, b) => a - b).join(',') === orders.map((_, i) => i + 1).join(','),
  'group orders are 1..' + orders.length + ': ' + orders.join(','));
check('V297-10', (plan.groups || []).filter(g => g.defaultOpen).length === 1,
  'exactly one group open by default: ' + (plan.groups || []).filter(g => g.defaultOpen).map(g => g.name).join(', '));

note('source: ' + (plan.source || ''));
finish();

function finish() {
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2) + '\n');
  log('RESULT passes=' + passes + ' failures=' + failures);
  process.exit(failures ? 1 : 0);
}
