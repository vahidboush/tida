// Node regression test for the v27-29 record-sync fix (v2.9).
// Extracts v2GlobalsKeys / v2RecDiff / helpers from work/v2-client.js and
// evals them in a sandbox with stubbed collections — no browser needed.
// Scenarios:
//   1. snapshot has T1, globals lack T1, _recSnapSeen lacks T1
//      -> NO deleted item (the v27-29 bug: a role-filtered / not-yet-pulled
//         record must never be tombstoned).
//   2. same, but _recSnapSeen HAS T1 -> deleted:true, baseVersion 9
//      (a legitimate user deletion still propagates).
//   3. globals have T1 unchanged -> no item.
//   4. globals have T1 modified -> update item, baseVersion 9.
//   5. globals have new T2 -> new item, baseVersion 0.
//   6. v2GlobalsKeys() reflects the current globals.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'work', 'v2-client.js'), 'utf-8');

function extractFn(src, name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('function not found: ' + name);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  throw new Error('unbalanced braces: ' + name);
}
function extractVar(src, name) {
  const i = src.indexOf('var ' + name + ' = ');
  if (i < 0) throw new Error('var not found: ' + name);
  const b = src.indexOf('[', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '[') depth++;
    else if (src[j] === ']') { depth--; if (depth === 0) return src.slice(i, j + 2); }
  }
  throw new Error('unbalanced brackets: ' + name);
}

let helperSrc;
try { helperSrc = extractFn(SRC, 'v2GlobalsKeys'); }
catch (e) { helperSrc = 'function v2GlobalsKeys() { return {}; }'; /* pre-fix file: no helper */ }
const fns = [helperSrc].concat(['v2RecDiff', 'v2Hash', 'v2RecIdOf', 'v2CollArr', 'v2MetaSnapshot']
  .map(n => extractFn(SRC, n))).join('\n');
const recColls = extractVar(SRC, 'V2_REC_COLLS');

const sandbox = {
  console,
  // stub globals for v2MetaSnapshot
  stats: {}, bookOverrides: {}, clearedAt: null,
  ACCESS_CATALOG: [], USER_STATUSES: [], quizResults: null,
  // data backing the stubbed V2_COLLS
  __data: {},
};
sandbox.V2_COLLS = {};
// V2_COLLS entries are built after V2_REC_COLLS is evaluated.
const boot = recColls + '\n' +
  'V2_COLLS = {};\n' +
  'V2_REC_COLLS.forEach(function (coll) { V2_COLLS[coll] = { get: function () { return __data[coll] || []; }, set: function (v) { __data[coll] = v; } }; });\n' +
  fns + '\n' +
  'this.__test = { v2RecDiff: v2RecDiff, v2GlobalsKeys: v2GlobalsKeys, v2Hash: v2Hash };';
vm.createContext(sandbox);
vm.runInContext(boot, sandbox);
const T = sandbox.__test;

const T1 = { id: 'T1', origin: 'ablagh', accessKey: 'a08', status: 'open', assigneeId: 'R-P09' };
const T1mod = Object.assign({}, T1, { status: 'resolved' });
const T2 = { id: 'T2', origin: 'ablagh', accessKey: 'a05', status: 'open', assigneeId: 'R-P12' };

function freshStore(snap, seen) {
  return { _recSnap: snap || {}, _recSnapSeen: seen || {}, _recMeta: null, version: 11 };
}
function setGlobals(tickets) {
  sandbox.__data = { tickets: tickets };
}
function snapOf(t) { return { v: 9, h: T.v2Hash(JSON.stringify(t)) }; }

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' :: ' + (extra || '')); }
}

// 1. v27-29: snapshot has T1, globals lack it, never seen -> NO deletion.
{
  const st = freshStore({ 'tickets:T1': snapOf(T1) }, {});
  st._recMeta = vm.runInContext('v2MetaSnapshot()', sandbox);
  setGlobals([]);
  const d = T.v2RecDiff(st);
  const del = d.items.filter(i => i.deleted);
  check('1 no tombstone for a record the client never loaded', del.length === 0, JSON.stringify(d.items));
}
// 2. Legitimate deletion: seen has T1 -> deleted:true baseVersion 9.
{
  const st = freshStore({ 'tickets:T1': snapOf(T1) }, { 'tickets:T1': 1 });
  st._recMeta = vm.runInContext('v2MetaSnapshot()', sandbox);
  setGlobals([]);
  const d = T.v2RecDiff(st);
  const del = d.items.filter(i => i.deleted && i.id === 'T1');
  check('2 legitimate deletion still emits deleted:true v9',
    del.length === 1 && del[0].collection === 'tickets' && del[0].baseVersion === 9, JSON.stringify(d.items));
}
// 3. Unchanged record -> no item.
{
  const st = freshStore({ 'tickets:T1': snapOf(T1) }, { 'tickets:T1': 1 });
  st._recMeta = vm.runInContext('v2MetaSnapshot()', sandbox);
  setGlobals([Object.assign({}, T1)]);
  const d = T.v2RecDiff(st);
  check('3 unchanged record sends nothing', d.items.length === 0, JSON.stringify(d.items));
}
// 4. Modified record -> update with baseVersion 9.
{
  const st = freshStore({ 'tickets:T1': snapOf(T1) }, { 'tickets:T1': 1 });
  st._recMeta = vm.runInContext('v2MetaSnapshot()', sandbox);
  setGlobals([Object.assign({}, T1mod)]);
  const d = T.v2RecDiff(st);
  check('4 modified record sends update baseVersion 9',
    d.items.length === 1 && !d.items[0].deleted && d.items[0].baseVersion === 9, JSON.stringify(d.items));
}
// 5. New record -> baseVersion 0.
{
  const st = freshStore({ 'tickets:T1': snapOf(T1) }, { 'tickets:T1': 1 });
  st._recMeta = vm.runInContext('v2MetaSnapshot()', sandbox);
  setGlobals([Object.assign({}, T1), Object.assign({}, T2)]);
  const d = T.v2RecDiff(st);
  const nw = d.items.filter(i => i.id === 'T2');
  check('5 new record sends baseVersion 0',
    nw.length === 1 && !nw[0].deleted && nw[0].baseVersion === 0, JSON.stringify(d.items));
}
// 6. v2GlobalsKeys reflects globals.
{
  setGlobals([Object.assign({}, T1), Object.assign({}, T2)]);
  const keys = T.v2GlobalsKeys();
  check('6 v2GlobalsKeys lists current globals',
    keys['tickets:T1'] === 1 && keys['tickets:T2'] === 1 && Object.keys(keys).length === 2, JSON.stringify(keys));
}

console.log('v2recdiff: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
