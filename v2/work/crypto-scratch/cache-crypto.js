/* cache-crypto.js — pure JavaScript crypto, no dependencies.
 * No browser APIs (no crypto.subtle, no TextEncoder, no btoa/atob)
 * for the SHA-256 / HMAC / AES-256-CTR / PBKDF2 functions below:
 * they work in Node and in a classic <script> in the browser.
 * The AES-256-GCM helpers (v2.4.4) DO use WebCrypto subtle when it
 * is available (window.crypto.subtle in browsers, globalThis.crypto
 * in Node 19+) and throw / return null when it is not (plain-HTTP
 * LAN origin: no secure context). All inputs/outputs are Uint8Array
 * / hex strings / base64 strings.
 * Functions: sha256Bin, hmacSha256Bin, aes256CtrCrypt,
 *   pbkdf2Sha256Sync, b64e, b64d, hexToBytes, bytesToHex,
 *   utf8ToBytes, bytesToUtf8, aes256GcmEncrypt, aes256GcmDecrypt.
 */
(function (root) {
  'use strict';

  /* ---------------- helpers: hex / base64 / utf-8 ---------------- */

  var HEX = '0123456789abcdef';

  function bytesToHex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) {
      s += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
    }
    return s;
  }

  function hexToBytes(hex) {
    if (hex.length % 2 !== 0) throw new Error('odd hex length');
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) {
      var hi = parseInt(hex[2 * i], 16);
      var lo = parseInt(hex[2 * i + 1], 16);
      if (isNaN(hi) || isNaN(lo)) throw new Error('invalid hex');
      out[i] = (hi << 4) | lo;
    }
    return out;
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function b64e(bytes) {
    var s = '';
    var i;
    for (i = 0; i + 2 < bytes.length; i += 3) {
      var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    var rem = bytes.length - i;
    if (rem === 1) {
      var n1 = bytes[i] << 16;
      s += B64[(n1 >> 18) & 63] + B64[(n1 >> 12) & 63] + '==';
    } else if (rem === 2) {
      var n2 = (bytes[i] << 16) | (bytes[i + 1] << 8);
      s += B64[(n2 >> 18) & 63] + B64[(n2 >> 12) & 63] + B64[(n2 >> 6) & 63] + '=';
    }
    return s;
  }

  function b64d(str) {
    var clean = str.replace(/[^A-Za-z0-9+/=]/g, '');
    if (clean.length % 4 !== 0) throw new Error('invalid base64 length');
    var pad = 0;
    if (clean.charAt(clean.length - 1) === '=') pad++;
    if (clean.charAt(clean.length - 2) === '=') pad++;
    var out = new Uint8Array((clean.length / 4) * 3 - pad);
    var j = 0;
    for (var i = 0; i < clean.length; i += 4) {
      var v0 = B64.indexOf(clean.charAt(i));
      var v1 = B64.indexOf(clean.charAt(i + 1));
      var v2 = clean.charAt(i + 2) === '=' ? 0 : B64.indexOf(clean.charAt(i + 2));
      var v3 = clean.charAt(i + 3) === '=' ? 0 : B64.indexOf(clean.charAt(i + 3));
      if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) throw new Error('invalid base64');
      var n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
      if (j < out.length) out[j++] = (n >> 16) & 255;
      if (j < out.length) out[j++] = (n >> 8) & 255;
      if (j < out.length) out[j++] = n & 255;
    }
    return out;
  }

  function utf8ToBytes(str) {
    // encodeURIComponent turns non-ASCII into %XX UTF-8 bytes; unescape
    // turns each %XX back into a single Latin-1 char holding that byte.
    var s = unescape(encodeURIComponent(str));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function bytesToUtf8(bytes) {
    var s = '';
    // Build in chunks to avoid stack limits on large inputs.
    for (var i = 0; i < bytes.length; i += 8192) {
      var chunk = bytes.subarray(i, i + 8192);
      var part = '';
      for (var k = 0; k < chunk.length; k++) part += String.fromCharCode(chunk[k]);
      s += part;
    }
    return decodeURIComponent(escape(s));
  }

  /* ---------------- SHA-256 ---------------- */

  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var H0 = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];

  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  function sha256Bytes(bytes) {
    var bitLenLow = (bytes.length << 3) >>> 0;
    var bitLenHigh = Math.floor(bytes.length / 0x20000000) >>> 0; // len/2^29
    var paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
    var msg = new Uint8Array(paddedLen);
    msg.set(bytes);
    msg[bytes.length] = 0x80;
    msg[paddedLen - 8] = (bitLenHigh >>> 24) & 255;
    msg[paddedLen - 7] = (bitLenHigh >>> 16) & 255;
    msg[paddedLen - 6] = (bitLenHigh >>> 8) & 255;
    msg[paddedLen - 5] = bitLenHigh & 255;
    msg[paddedLen - 4] = (bitLenLow >>> 24) & 255;
    msg[paddedLen - 3] = (bitLenLow >>> 16) & 255;
    msg[paddedLen - 2] = (bitLenLow >>> 8) & 255;
    msg[paddedLen - 1] = bitLenLow & 255;

    var h = H0.slice();
    var w = new Array(64);
    for (var off = 0; off < paddedLen; off += 64) {
      for (var i = 0; i < 16; i++) {
        w[i] = ((msg[off + 4 * i] << 24) | (msg[off + 4 * i + 1] << 16) |
                (msg[off + 4 * i + 2] << 8) | msg[off + 4 * i + 3]) | 0;
      }
      for (var t = 16; t < 64; t++) {
        var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3];
      var e = h[4], f = h[5], g = h[6], hh = h[7];
      for (var j = 0; j < 64; j++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (hh + S1 + ch + K256[j] + w[j]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0;
      h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0;
      h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    var out = new Uint8Array(32);
    for (var k = 0; k < 8; k++) {
      out[4 * k] = (h[k] >>> 24) & 255;
      out[4 * k + 1] = (h[k] >>> 16) & 255;
      out[4 * k + 2] = (h[k] >>> 8) & 255;
      out[4 * k + 3] = h[k] & 255;
    }
    return out;
  }

  function sha256Bin(bytes) {
    return bytesToHex(sha256Bytes(bytes));
  }

  /* ---------------- HMAC-SHA-256 ---------------- */

  function hmacSha256Bytes(keyBytes, msgBytes) {
    var key = keyBytes;
    if (key.length > 64) key = sha256Bytes(key);
    var block = new Uint8Array(64);
    block.set(key);
    var ipad = new Uint8Array(64);
    var opad = new Uint8Array(64);
    for (var i = 0; i < 64; i++) {
      ipad[i] = block[i] ^ 0x36;
      opad[i] = block[i] ^ 0x5c;
    }
    var inner = new Uint8Array(64 + msgBytes.length);
    inner.set(ipad);
    inner.set(msgBytes, 64);
    var innerHash = sha256Bytes(inner);
    var outer = new Uint8Array(64 + 32);
    outer.set(opad);
    outer.set(innerHash, 64);
    return sha256Bytes(outer);
  }

  function hmacSha256Bin(keyBytes, msgBytes) {
    return bytesToHex(hmacSha256Bytes(keyBytes, msgBytes));
  }

  /* ---------------- AES-256 ----------------
   * S-box generated programmatically: multiplicative inverse in
   * GF(2^8) (mod x^8+x^4+x^3+x+1 = 0x11b) followed by the affine
   * transform s = inv ^ rotl(inv,1) ^ rotl(inv,2) ^ rotl(inv,3)
   *                ^ rotl(inv,4) ^ 0x63.
   */

  function gfMul(a, b) {
    var p = 0;
    for (var i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      var hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>= 1;
    }
    return p;
  }

  function gfInv(a) {
    if (a === 0) return 0;
    for (var b = 1; b < 256; b++) {
      if (gfMul(a, b) === 1) return b;
    }
    return 0; // unreachable
  }

  function rotl8(x, n) { return ((x << n) | (x >> (8 - n))) & 0xff; }

  var SBOX = new Uint8Array(256);
  (function buildSbox() {
    for (var i = 0; i < 256; i++) {
      var inv = gfInv(i);
      SBOX[i] = inv ^ rotl8(inv, 1) ^ rotl8(inv, 2) ^ rotl8(inv, 3) ^ rotl8(inv, 4) ^ 0x63;
    }
  })();

  var RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36, 0x6c, 0xd8, 0xab, 0x4d];

  // Expand a 32-byte key into 240 round-key bytes (15 rounds x 16).
  function aes256ExpandKey(keyBytes) {
    if (keyBytes.length !== 32) throw new Error('AES-256 key must be 32 bytes');
    var Nk = 8, Nr = 14;
    var w = new Uint32Array(4 * (Nr + 1)); // 60 words
    for (var i = 0; i < Nk; i++) {
      w[i] = ((keyBytes[4 * i] << 24) | (keyBytes[4 * i + 1] << 16) |
              (keyBytes[4 * i + 2] << 8) | keyBytes[4 * i + 3]) >>> 0;
    }
    for (var j = Nk; j < 4 * (Nr + 1); j++) {
      var temp = w[j - 1];
      if (j % Nk === 0) {
        // RotWord + SubWord + Rcon
        temp = ((SBOX[(temp >>> 16) & 255] << 24) |
                (SBOX[(temp >>> 8) & 255] << 16) |
                (SBOX[temp & 255] << 8) |
                SBOX[(temp >>> 24) & 255]) >>> 0;
        temp ^= (RCON[j / Nk - 1] << 24) >>> 0;
      } else if (j % Nk === 4) {
        temp = ((SBOX[(temp >>> 24) & 255] << 24) |
                (SBOX[(temp >>> 16) & 255] << 16) |
                (SBOX[(temp >>> 8) & 255] << 8) |
                SBOX[temp & 255]) >>> 0;
      }
      w[j] = (w[j - Nk] ^ temp) >>> 0;
    }
    var rk = new Uint8Array(16 * (Nr + 1));
    for (var k = 0; k < w.length; k++) {
      rk[4 * k] = (w[k] >>> 24) & 255;
      rk[4 * k + 1] = (w[k] >>> 16) & 255;
      rk[4 * k + 2] = (w[k] >>> 8) & 255;
      rk[4 * k + 3] = w[k] & 255;
    }
    return rk;
  }

  // Encrypt one 16-byte block. State is column-major: s[4*c + r].
  function aesEncryptBlock(block, roundKeys) {
    var Nr = 14;
    var s = new Uint8Array(16);
    s.set(block);
    function addRoundKey(round) {
      for (var i = 0; i < 16; i++) s[i] ^= roundKeys[round * 16 + i];
    }
    function subBytes() {
      for (var i = 0; i < 16; i++) s[i] = SBOX[s[i]];
    }
    function shiftRows() {
      var t = new Uint8Array(16);
      for (var r = 0; r < 4; r++) {
        for (var c = 0; c < 4; c++) {
          t[4 * c + r] = s[4 * ((c + r) % 4) + r];
        }
      }
      s.set(t);
    }
    function mixColumns() {
      for (var c = 0; c < 4; c++) {
        var a0 = s[4 * c], a1 = s[4 * c + 1], a2 = s[4 * c + 2], a3 = s[4 * c + 3];
        s[4 * c] = gfMul(a0, 2) ^ gfMul(a1, 3) ^ a2 ^ a3;
        s[4 * c + 1] = a0 ^ gfMul(a1, 2) ^ gfMul(a2, 3) ^ a3;
        s[4 * c + 2] = a0 ^ a1 ^ gfMul(a2, 2) ^ gfMul(a3, 3);
        s[4 * c + 3] = gfMul(a0, 3) ^ a1 ^ a2 ^ gfMul(a3, 2);
      }
    }
    addRoundKey(0);
    for (var round = 1; round < Nr; round++) {
      subBytes(); shiftRows(); mixColumns(); addRoundKey(round);
    }
    subBytes(); shiftRows(); addRoundKey(Nr);
    return s;
  }

  /* ---------------- AES-256-CTR ---------------- */

  function aes256CtrCrypt(keyBytes, ivBytes, dataBytes) {
    if (keyBytes.length !== 32) throw new Error('AES-256 key must be 32 bytes');
    if (ivBytes.length !== 16) throw new Error('IV must be 16 bytes');
    var roundKeys = aes256ExpandKey(keyBytes);
    var out = new Uint8Array(dataBytes.length);
    var counter = new Uint8Array(16);
    counter.set(ivBytes);
    for (var off = 0; off < dataBytes.length; off += 16) {
      var keystream = aesEncryptBlock(counter, roundKeys);
      var n = Math.min(16, dataBytes.length - off);
      for (var i = 0; i < n; i++) out[off + i] = dataBytes[off + i] ^ keystream[i];
      // Increment the 128-bit counter as a big-endian integer.
      for (var k = 15; k >= 0; k--) {
        counter[k] = (counter[k] + 1) & 255;
        if (counter[k] !== 0) break;
      }
    }
    return out;
  }

  /* ---------------- PBKDF2-HMAC-SHA-256 (32-byte output) ---------------- */

  function pbkdf2Sha256Sync(passwordBytes, saltBytes, iterations) {
    if (!(iterations >= 1)) throw new Error('iterations must be >= 1');
    // Only one block is needed for a 32-byte output (hash length = 32).
    var blockIdx = new Uint8Array(4);
    blockIdx[3] = 1;
    var saltBlock = new Uint8Array(saltBytes.length + 4);
    saltBlock.set(saltBytes);
    saltBlock.set(blockIdx, saltBytes.length);
    var u = hmacSha256Bytes(passwordBytes, saltBlock);
    var t = new Uint8Array(32);
    t.set(u);
    for (var i = 1; i < iterations; i++) {
      u = hmacSha256Bytes(passwordBytes, u);
      for (var j = 0; j < 32; j++) t[j] ^= u[j];
    }
    return t;
  }

  /* ---------------- WebCrypto AES-256-GCM (v2.4.4) ----------------
   * Uses subtle when available; encrypt throws and decrypt returns
   * null when it is not. The 16-byte auth tag is returned separately
   * from the ciphertext; the caller stores {iv, ct, tag}. IV is 12
   * random bytes (the GCM standard). */

  function subtleCrypto() {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto;
    } catch (e) {}
    return null;
  }

  function randomBytes(n) {
    var c = subtleCrypto();
    var out = new Uint8Array(n);
    if (c && c.getRandomValues) { c.getRandomValues(out); return out; }
    for (var i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    return out;
  }

  async function aes256GcmEncrypt(keyBytes, plainBytes) {
    var c = subtleCrypto();
    if (!c || !c.subtle) throw new Error('WebCrypto subtle is unavailable');
    var iv = randomBytes(12);
    var cryptoKey = await c.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
    var out = await c.subtle.encrypt({ name: 'AES-GCM', iv: iv }, cryptoKey, plainBytes);
    var buf = new Uint8Array(out);
    return { iv: iv, ct: buf.slice(0, buf.length - 16), tag: buf.slice(buf.length - 16) };
  }

  async function aes256GcmDecrypt(keyBytes, iv, ct, tag) {
    var c = subtleCrypto();
    if (!c || !c.subtle) return null;
    try {
      var cryptoKey = await c.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
      var joined = new Uint8Array(ct.length + tag.length);
      joined.set(ct, 0); joined.set(tag, ct.length);
      var out = await c.subtle.decrypt({ name: 'AES-GCM', iv: iv }, cryptoKey, joined);
      return new Uint8Array(out);
    } catch (e) { return null; } /* tag mismatch / wrong key / bad input */
  }

  /* ---------------- exports ---------------- */

  var api = {
    sha256Bin: sha256Bin,
    hmacSha256Bin: hmacSha256Bin,
    aes256CtrCrypt: aes256CtrCrypt,
    pbkdf2Sha256Sync: pbkdf2Sha256Sync,
    aes256GcmEncrypt: aes256GcmEncrypt,
    aes256GcmDecrypt: aes256GcmDecrypt,
    b64e: b64e,
    b64d: b64d,
    hexToBytes: hexToBytes,
    bytesToHex: bytesToHex,
    utf8ToBytes: utf8ToBytes,
    bytesToUtf8: bytesToUtf8
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.CacheCrypto = api;
})(typeof self !== 'undefined' ? self : (typeof global !== 'undefined' ? global : this));
