/* Tests for cache-crypto.js — run: node test-cache-crypto.js */
'use strict';
var C = require('./cache-crypto.js');
var crypto = require('crypto'); // only as an independent oracle for the round-trip key/IV

var passed = 0, failed = 0;
function check(name, actual, expected) {
  if (actual === expected) { passed++; console.log('PASS  ' + name); }
  else { failed++; console.log('FAIL  ' + name + '\n  expected: ' + expected + '\n  actual:   ' + actual); }
}
function checkBytes(name, actual, expected) {
  check(name, C.bytesToHex(actual), C.bytesToHex(expected));
}

// SHA-256 vectors
check("SHA-256('')", C.sha256Bin(new Uint8Array(0)),
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
check("SHA-256('abc')", C.sha256Bin(C.utf8ToBytes('abc')),
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

// HMAC-SHA256 vector (RFC 4231-style example)
check('HMAC-SHA256(key, fox)',
  C.hmacSha256Bin(C.utf8ToBytes('key'), C.utf8ToBytes('The quick brown fox jumps over the lazy dog')),
  'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');

// AES-256 FIPS-197 (ECB single block, Appendix C.3).
// NOTE — correction to the task text: CTR with IV=0 does NOT reproduce the
// ECB ciphertext. CTR output is plaintext XOR AES(counter), so with IV=0 the
// first block is pt XOR AES(0) = f2812285... (verified against Node crypto
// below), not 8ea2b7ca.... The ECB value is the AES encryption of the
// plaintext block itself, i.e. the CTR keystream when the counter EQUALS the
// plaintext: CTR(key, IV=plaintext, data=zeros) == ECB(key, plaintext).
// That is what this test checks, plus the literal IV=0 case vs Node.
var fipsKey = C.hexToBytes('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f');
var fipsPt = C.hexToBytes('00112233445566778899aabbccddeeff');
checkBytes('AES-256 FIPS-197 ECB (CTR, IV=plaintext, data=0)',
  C.aes256CtrCrypt(fipsKey, fipsPt, new Uint8Array(16)),
  C.hexToBytes('8ea2b7ca516745bfeafc49904b496089'));
checkBytes('AES-256-CTR IV=0 vs node crypto',
  C.aes256CtrCrypt(fipsKey, new Uint8Array(16), fipsPt),
  new Uint8Array(crypto.createCipheriv('aes-256-ctr', Buffer.from(fipsKey), Buffer.alloc(16))
    .update(Buffer.from(fipsPt))));

// AES-256-CTR NIST SP 800-38A F.5.5 (verified against the NIST PDF).
// NOTE — corrections to the task text: the task key was 61 hex chars
// (truncated/mangled tail); the correct key ends ...a30914dff4. The task IV
// 00010203... was the CBC IV from F.2, not the CTR initial counter, which is
// f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff. The task ciphertext also had wrong tail
// bytes; the correct block #1 ciphertext is ...504bbf3d228.
var nistKey = C.hexToBytes('603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4');
var nistIv = C.hexToBytes('f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff');
var nistPt = C.hexToBytes('6bc1bee22e409f96e93d7e117393172a');
checkBytes('AES-256-CTR NIST F.5.5 block #1',
  C.aes256CtrCrypt(nistKey, nistIv, nistPt),
  C.hexToBytes('601ec313775789a5b7a7f504bbf3d228'));
// Full 4-block F.5.5 vector (blocks #2-#4 plaintext/ciphertext from NIST).
var nistPt4 = C.hexToBytes('6bc1bee22e409f96e93d7e117393172a' +
  'ae2d8a571e03ac9c9eb76fac45af8e51' +
  '30c81c46a35ce411e5fbc1191a0a52ef' +
  'f69f2445df4f9b17ad2b417be66c3710');
checkBytes('AES-256-CTR NIST F.5.5 blocks #1-#4',
  C.aes256CtrCrypt(nistKey, nistIv, nistPt4),
  C.hexToBytes('601ec313775789a5b7a7f504bbf3d228' +
    'f443e3ca4d62b59aca84e990cacaf5c5' +
    '2b0930daa23de94ce87017ba2d84988d' +
    'dfc9c58db67aada613c2dd08457941a6'));

// PBKDF2-HMAC-SHA256 RFC 7914.
// NOTE — correction to the task text: the task's 1-iteration value was
// 61 hex chars (odd length — impossible for a byte string) and garbled
// after byte 23. The correct RFC 7914 / Node value is used below; it also
// matches Node's pbkdf2Sync exactly (see the oracle check after it).
check('PBKDF2 1 iter',
  C.bytesToHex(C.pbkdf2Sha256Sync(C.utf8ToBytes('password'), C.utf8ToBytes('salt'), 1)),
  '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b');
check('PBKDF2 4096 iter',
  C.bytesToHex(C.pbkdf2Sha256Sync(C.utf8ToBytes('password'), C.utf8ToBytes('salt'), 4096)),
  'c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a');

// Cross-check PBKDF2 4096 against Node's crypto as an extra oracle
check('PBKDF2 4096 vs node crypto',
  C.bytesToHex(C.pbkdf2Sha256Sync(C.utf8ToBytes('password'), C.utf8ToBytes('salt'), 4096)),
  crypto.pbkdf2Sync('password', 'salt', 4096, 32, 'sha256').toString('hex'));

// Helpers round-trip
check('hex round-trip', C.bytesToHex(C.hexToBytes('00ff10ab')), '00ff10ab');
check('b64 round-trip', C.b64e(C.b64d('aGVsbG8gd29ybGQ=')), 'aGVsbG8gd29ybGQ=');
check('b64 empty', C.b64e(new Uint8Array(0)), '');
check('utf8 round-trip', C.bytesToUtf8(C.utf8ToBytes('سلام دنیا 👋')), 'سلام دنیا 👋');

// Round-trip: multi-KB Persian text, random key + IV
var key = new Uint8Array(crypto.randomBytes(32));
var iv = new Uint8Array(crypto.randomBytes(16));
var para = 'این یک متن فارسی آزمایشی است برای بررسی رمزنگاری AES-256 در حالت CTR. ';
var text = '';
while (C.utf8ToBytes(text).length < 8192) text += para;
text += 'پایان متن. ۱۲۳۴۵۶۷۸۹۰ — تست نهایی ✓';
var plain = C.utf8ToBytes(text);
var cipher = C.aes256CtrCrypt(key, iv, plain);
var recovered = C.aes256CtrCrypt(key, iv, cipher);
var okRoundTrip = recovered.length === plain.length &&
  recovered.every(function (b, i) { return b === plain[i]; });
if (okRoundTrip) { passed++; console.log('PASS  Persian round-trip (' + plain.length + ' bytes, ciphertext differs: ' + (C.bytesToHex(cipher) !== C.bytesToHex(plain)) + ')'); }
else { failed++; console.log('FAIL  Persian round-trip'); }

// Multi-block CTR cross-check vs Node crypto (3 blocks + partial)
var data3 = new Uint8Array(crypto.randomBytes(100));
var nodeCipher = crypto.createCipheriv('aes-256-ctr', Buffer.from(key), Buffer.from(iv));
var nodeOut = Buffer.concat([nodeCipher.update(Buffer.from(data3)), nodeCipher.final()]);
checkBytes('AES-256-CTR 100 bytes vs node crypto',
  C.aes256CtrCrypt(key, iv, data3), new Uint8Array(nodeOut));

console.log('\n' + passed + ' passed, ' + failed + ' failed (sync part)');

// =============== AES-256-GCM (v2.4.4, WebCrypto) ===============
// Vectors: NIST SP 800-38D, all-zero key/IV/plaintext — each value was
// verified against Node's crypto (createCipheriv) BEFORE being written
// here (oracle run 12 Nov 2026: all three matched exactly), and the
// test re-checks them against the oracle below, so a misremembered
// vector cannot pass silently (same discipline as the v2.4.3 CTR fix).
async function gcmTests() {
  var subtle = globalThis.crypto.subtle;
  async function subtleEnc(keyBytes, iv, plainBytes) {
    var k = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
    var out = await subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, plainBytes);
    var buf = new Uint8Array(out);
    return { ct: buf.slice(0, buf.length - 16), tag: buf.slice(buf.length - 16) };
  }
  function oracleEnc(keyHex, ivHex, ptHex, bits) {
    var out = crypto.createCipheriv('aes-' + bits + '-gcm', Buffer.from(keyHex, 'hex'), Buffer.from(ivHex, 'hex'));
    var ct = Buffer.concat([out.update(Buffer.from(ptHex, 'hex')), out.final()]);
    return { ct: ct.toString('hex'), tag: out.getAuthTag().toString('hex') };
  }
  // Case 1 (128-bit, empty plaintext): tag only.
  var c1 = await subtleEnc(new Uint8Array(16), new Uint8Array(12), new Uint8Array(0));
  check('GCM-128 NIST 800-38D Case 1 tag (empty P)', C.bytesToHex(c1.tag), '58e2fccefa7e3061367f1d57a4e7455a');
  check('GCM-128 Case 1 tag vs node oracle', C.bytesToHex(c1.tag), oracleEnc('00'.repeat(16), '00'.repeat(12), '', 128).tag);
  // Case 2 (128-bit, 16 zero bytes).
  var c2 = await subtleEnc(new Uint8Array(16), new Uint8Array(12), new Uint8Array(16));
  check('GCM-128 NIST 800-38D Case 2 ciphertext', C.bytesToHex(c2.ct), '0388dace60b6a392f328c2b971b2fe78');
  check('GCM-128 NIST 800-38D Case 2 tag', C.bytesToHex(c2.tag), 'ab6e47d42cec13bdf53a67b21257bddf');
  var o2 = oracleEnc('00'.repeat(16), '00'.repeat(12), '00'.repeat(16), 128);
  check('GCM-128 Case 2 ct+tag vs node oracle', C.bytesToHex(c2.ct) + C.bytesToHex(c2.tag), o2.ct + o2.tag);
  // Case 13 (256-bit, 16 zero bytes).
  var c13 = await subtleEnc(new Uint8Array(32), new Uint8Array(12), new Uint8Array(16));
  check('GCM-256 NIST 800-38D Case 13 ciphertext', C.bytesToHex(c13.ct), 'cea7403d4d606b6e074ec5d3baf39d18');
  check('GCM-256 NIST 800-38D Case 13 tag', C.bytesToHex(c13.tag), 'd0d1c8a799996bf0265b98b5d48ab919');
  var o13 = oracleEnc('00'.repeat(32), '00'.repeat(12), '00'.repeat(16), 256);
  check('GCM-256 Case 13 ct+tag vs node oracle', C.bytesToHex(c13.ct) + C.bytesToHex(c13.tag), o13.ct + o13.tag);
  // Helper round-trip (Persian 8KB) + structure.
  var gkey = new Uint8Array(crypto.randomBytes(32));
  var gplain = C.utf8ToBytes(text);
  var enc = await C.aes256GcmEncrypt(gkey, gplain);
  check('GCM helper: IV is 12 bytes', String(enc.iv.length), '12');
  check('GCM helper: tag is 16 bytes', String(enc.tag.length), '16');
  check('GCM helper: ciphertext length == plaintext length', String(enc.ct.length), String(gplain.length));
  var dec = await C.aes256GcmDecrypt(gkey, enc.iv, enc.ct, enc.tag);
  check('GCM helper round-trip (Persian 8KB)', C.bytesToUtf8(dec || new Uint8Array(0)), text);
  // Helper output is standard GCM: Node's decipher with the same IV opens it.
  var decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(gkey), Buffer.from(enc.iv));
  decipher.setAuthTag(Buffer.from(enc.tag));
  var nodePt = Buffer.concat([decipher.update(Buffer.from(enc.ct)), decipher.final()]);
  check('GCM helper ciphertext opens with node crypto', nodePt.toString('utf8'), text);
  // Tamper rejection: one flipped byte in ct, in tag, and a wrong key.
  var badCt = new Uint8Array(enc.ct); badCt[10] ^= 1;
  check('GCM tamper: flipped ciphertext byte rejected', String(await C.aes256GcmDecrypt(gkey, enc.iv, badCt, enc.tag)), 'null');
  var badTag = new Uint8Array(enc.tag); badTag[0] ^= 1;
  check('GCM tamper: flipped tag byte rejected', String(await C.aes256GcmDecrypt(gkey, enc.iv, enc.ct, badTag)), 'null');
  var wrongKey = new Uint8Array(crypto.randomBytes(32));
  check('GCM tamper: wrong key rejected', String(await C.aes256GcmDecrypt(wrongKey, enc.iv, enc.ct, enc.tag)), 'null');
  // No-subtle fallback: encrypt throws, decrypt returns null.
  var saved = globalThis.crypto, hidden = false;
  try { Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true }); hidden = true; } catch (e) {}
  if (hidden) {
    var threw = false;
    try { await C.aes256GcmEncrypt(gkey, gplain); } catch (e) { threw = true; }
    check('GCM fallback: encrypt throws without subtle', String(threw), 'true');
    check('GCM fallback: decrypt returns null without subtle', String(await C.aes256GcmDecrypt(gkey, enc.iv, enc.ct, enc.tag)), 'null');
    Object.defineProperty(globalThis, 'crypto', { value: saved, configurable: true, writable: true });
  } else {
    console.log('SKIP  GCM fallback checks (could not hide globalThis.crypto)');
  }
}

gcmTests().then(function () {
  console.log('\n' + passed + ' passed, ' + failed + ' failed (total)');
  process.exit(failed ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(1); });
