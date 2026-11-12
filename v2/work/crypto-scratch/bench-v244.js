/* bench-v244.js — baseline/after benchmarks for the v2.4.4 optimization pass.
 * Measures, on the same 360KB payload:
 *   (a) v1 pure-JS write path: AES-256-CTR encrypt + HMAC-SHA256 (cache-crypto.js)
 *   (b) v2 WebCrypto path: AES-256-GCM encrypt via crypto.subtle (Node 19+)
 * Run: node bench-v244.js
 */
'use strict';
var C = require('./cache-crypto.js');
var crypto = require('crypto');
var subtle = crypto.webcrypto.subtle;

function makePayload(bytes) {
  var para = '{"id":"T-1405-0001","title":"نصب رک تازه در اتاق سرور","desc":"مستندسازی کابل‌کشی و بررسی سلامت لینک فیبر","status":"open","priority":2,"assignee":"op-rahbar-01"},';
  var s = '[';
  while (Buffer.byteLength(s, 'utf8') < bytes) s += para;
  return s.slice(0, bytes) + ']';
}
var payload = makePayload(360 * 1024);
var plain = C.utf8ToBytes(payload);
var key = new Uint8Array(crypto.randomBytes(32));
var iv = new Uint8Array(crypto.randomBytes(16));

function benchSync(name, fn, iters) {
  var best = Infinity, total = 0;
  for (var i = 0; i < iters; i++) {
    var t0 = process.hrtime.bigint();
    fn();
    var dt = Number(process.hrtime.bigint() - t0) / 1e6;
    total += dt; if (dt < best) best = dt;
  }
  console.log(name + ': avg ' + (total / iters).toFixed(1) + 'ms, best ' + best.toFixed(1) + 'ms (' + iters + ' runs)');
  return total / iters;
}

// (a) v1 pure-JS write path
benchSync('v1 pure-JS AES-256-CTR encrypt 360KB', function () {
  C.aes256CtrCrypt(key, iv, plain);
}, 5);
benchSync('v1 pure-JS AES-256-CTR + HMAC-SHA256 360KB', function () {
  var ct = C.aes256CtrCrypt(key, iv, plain);
  C.hmacSha256Bin(key, Buffer.concat([Buffer.from(iv), Buffer.from(ct)]));
}, 5);
benchSync('v1 pure-JS AES-256-CTR decrypt 360KB', function () {
  C.aes256CtrCrypt(key, iv, plain);
}, 5);

// (b) v2 WebCrypto AES-GCM — async
async function benchGcm() {
  var gcmKey = await subtle.importKey('raw', key, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  var gcmIv = crypto.randomBytes(12);
  async function enc() {
    return subtle.encrypt({ name: 'AES-GCM', iv: gcmIv }, gcmKey, plain);
  }
  // warmup
  var ctBuf = await enc();
  var ct = new Uint8Array(ctBuf);
  var total = 0, best = Infinity, iters = 5;
  for (var i = 0; i < iters; i++) {
    var t0 = process.hrtime.bigint();
    await enc();
    var dt = Number(process.hrtime.bigint() - t0) / 1e6;
    total += dt; if (dt < best) best = dt;
  }
  console.log('v2 WebCrypto AES-256-GCM encrypt 360KB: avg ' + (total / iters).toFixed(2) + 'ms, best ' + best.toFixed(2) + 'ms (' + iters + ' runs)');
  // decrypt round-trip + GCM tag check
  total = 0; best = Infinity;
  for (var j = 0; j < iters; j++) {
    var t1 = process.hrtime.bigint();
    var pt = await subtle.decrypt({ name: 'AES-GCM', iv: gcmIv }, gcmKey, ct);
    var dt2 = Number(process.hrtime.bigint() - t1) / 1e6;
    total += dt2; if (dt2 < best) best = dt2;
    if (Buffer.from(pt).toString('utf8') !== payload) throw new Error('GCM round-trip mismatch');
  }
  console.log('v2 WebCrypto AES-256-GCM decrypt 360KB: avg ' + (total / iters).toFixed(2) + 'ms, best ' + best.toFixed(2) + 'ms (round-trip OK)');
  // tamper check: flipping one ciphertext byte must fail decrypt
  var bad = new Uint8Array(ct); bad[10] ^= 1;
  try {
    await subtle.decrypt({ name: 'AES-GCM', iv: gcmIv }, gcmKey, bad);
    console.log('GCM tamper check: FAIL (tampered ciphertext decrypted!)');
    process.exitCode = 1;
  } catch (e) { console.log('GCM tamper check: PASS (tampered ciphertext rejected)'); }
}
benchGcm().catch(function (e) { console.error(e); process.exit(1); });

// (c) v2 via the shipped helpers (cache-crypto.js aes256GcmEncrypt/Decrypt)
async function benchHelpers() {
  async function encH() { return C.aes256GcmEncrypt(key, plain); }
  var out = await encH();
  var total = 0, best = Infinity, iters = 5;
  for (var i = 0; i < iters; i++) {
    var t0 = process.hrtime.bigint();
    await encH();
    var dt = Number(process.hrtime.bigint() - t0) / 1e6;
    total += dt; if (dt < best) best = dt;
  }
  console.log('v2 helper aes256GcmEncrypt 360KB: avg ' + (total / iters).toFixed(2) + 'ms, best ' + best.toFixed(2) + 'ms (' + iters + ' runs)');
  total = 0; best = Infinity;
  for (var j = 0; j < iters; j++) {
    var t1 = process.hrtime.bigint();
    var pt = await C.aes256GcmDecrypt(key, out.iv, out.ct, out.tag);
    var dt2 = Number(process.hrtime.bigint() - t1) / 1e6;
    total += dt2; if (dt2 < best) best = dt2;
    if (Buffer.from(pt).toString('utf8') !== payload) throw new Error('helper round-trip mismatch');
  }
  console.log('v2 helper aes256GcmDecrypt 360KB: avg ' + (total / iters).toFixed(2) + 'ms, best ' + best.toFixed(2) + 'ms (round-trip OK)');
  // v1 full write path for the same payload, for the before/after ratio:
  // (a) above measured encrypt+HMAC separately; here is write+read as kbCache does them.
  benchSync('v1 write (CTR+HMAC) 360KB', function () {
    var ct = C.aes256CtrCrypt(key, iv, plain);
    C.hmacSha256Bin(key, Buffer.concat([Buffer.from(iv), Buffer.from(ct)]));
  }, 5);
}
benchHelpers().catch(function (e) { console.error(e); process.exit(1); });
