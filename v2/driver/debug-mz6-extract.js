// Extract the MZ6 evj template literal from check-v2.js exactly as node
// would evaluate it, then syntax-check the resulting runtime string.
const fs = require('fs');
const src = fs.readFileSync('/home/hatch/workspace/kb-app/v2/driver/check-v2.js', 'utf8');
const marker = 'const mz6 = await evj(`';
const i = src.indexOf(marker);
if (i < 0) { console.log('marker not found'); process.exit(1); }
// find the closing backtick-paren: the template ends with '`)`' on its own
const j = src.indexOf('`)', i);
const tplSrc = src.slice(i + marker.length, j);
// evaluate the template literal exactly as node would (no ${} inside)
const runtime = eval('`' + tplSrc.replace(/`/g, '\\`') + '`');
fs.writeFileSync('/tmp/mz6-runtime.js', runtime);
console.log('RUNTIME-JSON:', JSON.stringify(runtime));
try {
  new Function(runtime);
  console.log('new Function: OK');
} catch (e) {
  console.log('new Function ERROR:', e.message);
  // show the offending line
  const lines = runtime.split('\n');
  lines.forEach((l, n) => { if (l.includes('تست')) console.log('line', n, JSON.stringify(l)); });
}
