#!/usr/bin/env python3
"""Patch v2.4.4 (Go) part 3 — allocation-driven: kill the Builder allocs
inside recordIDFast (mem profile: strings.Builder.WriteByte = 49.7% of
all allocations in BenchmarkPersist_10kUsers_1Change; 210k allocs/op).

  1) scanJSONString: fast no-escape path returns the raw substring
     (one allocation — the result string); escaped strings go through
     the decoding path (old body, renamed scanJSONStringEscaped).
  2) scanJSONKey: zero-alloc key compare ("id"/"code") — raw slice
     compare when the key has no escapes, decode only when it does.
  3) skipJSONString: zero-alloc validated skip for string values
     (escapes are validated so malformed input still fails the scan and
     the full recordIDOf path decides).
  4) recordIDFast + skipJSONValue use scanJSONKey / skipJSONString.
  5) upsert(): the record key (coll+"\\x00"+id) is computed once per
     record in the loop and reused for `seen` and for upsert (was two
     concatenations per record).

Usage: python3 apply_patch_v244_go3.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

REPS = [
    # ---- 1) scanJSONString fast path + escaped decoder ----
    (WORK / 'store.go',
     '''// scanJSONString parses the JSON string at *i (b[*i] must be '"') and
// returns the decoded value. Handles all escapes incl. \\uXXXX (with
// surrogate pairs); any malformed input returns false.
func scanJSONString(b []byte, i *int) (string, bool) {
	if *i >= len(b) || b[*i] != '"' {
		return "", false
	}
	*i++
	var sb strings.Builder''',
     '''// scanJSONString parses the JSON string at *i (b[*i] must be '"') and
// returns the decoded value. Handles all escapes incl. \\uXXXX (with
// surrogate pairs); any malformed input returns false. The common
// no-escape case returns the raw substring with a single allocation
// (the result string); escaped strings go through the decoding path.
func scanJSONString(b []byte, i *int) (string, bool) {
	if *i >= len(b) || b[*i] != '"' {
		return "", false
	}
	start := *i + 1
	j := start
	for j < len(b) {
		c := b[j]
		if c == '"' {
			*i = j + 1
			return string(b[start:j]), true
		}
		if c == '\\\\' {
			return scanJSONStringEscaped(b, i)
		}
		if c < 0x20 {
			return "", false
		}
		j++
	}
	return "", false
}

// scanJSONStringEscaped decodes a JSON string that contains at least one
// escape (the caller already saw a backslash). *i points at the opening
// quote.
func scanJSONStringEscaped(b []byte, i *int) (string, bool) {
	if *i >= len(b) || b[*i] != '"' {
		return "", false
	}
	*i++
	var sb strings.Builder''', 1),
    # ---- 2) scanJSONKey + skipJSONString (before skipJSONValue) ----
    (WORK / 'store.go',
     '''// skipJSONValue advances *i past one JSON value (object, array, string,
// number, true/false/null). Returns false on malformed input.''',
     '''// scanJSONKey parses the JSON string at *i and reports whether it is
// the key "id" or "code" — without allocating. A key with escapes is
// decoded (rare) so "\\u0069d" still matches "id".
func scanJSONKey(b []byte, i *int) (isID, isCode, ok bool) {
	if *i >= len(b) || b[*i] != '"' {
		return false, false, false
	}
	start := *i + 1
	j := start
	for j < len(b) {
		c := b[j]
		if c == '"' {
			key := b[start:j]
			*i = j + 1
			if len(key) == 2 && key[0] == 'i' && key[1] == 'd' {
				return true, false, true
			}
			if len(key) == 4 && key[0] == 'c' && key[1] == 'o' && key[2] == 'd' && key[3] == 'e' {
				return false, true, true
			}
			return false, false, true
		}
		if c == '\\\\' {
			s, ok2 := scanJSONString(b, i)
			if !ok2 {
				return false, false, false
			}
			return s == "id", s == "code", true
		}
		if c < 0x20 {
			return false, false, false
		}
		j++
	}
	return false, false, false
}

// skipJSONString advances *i past a JSON string (b[*i] must be '"')
// without allocating. Escapes are validated (a malformed escape fails
// the scan, so the full recordIDOf path decides) — a bare backslash
// skip would be enough to find the closing quote, but it would accept
// input the real parser rejects.
func skipJSONString(b []byte, i *int) bool {
	if *i >= len(b) || b[*i] != '"' {
		return false
	}
	*i++
	for *i < len(b) {
		c := b[*i]
		if c == '"' {
			*i++
			return true
		}
		if c == '\\\\' {
			*i++
			if *i >= len(b) {
				return false
			}
			switch b[*i] {
			case '"', '\\\\', '/', 'b', 'f', 'n', 'r', 't':
				*i++
			case 'u':
				if *i+5 > len(b) {
					return false
				}
				if _, ok := hex4(b[*i+1 : *i+5]); !ok {
					return false
				}
				*i += 5
			default:
				return false
			}
			continue
		}
		if c < 0x20 {
			return false
		}
		*i++
	}
	return false
}

// skipJSONValue advances *i past one JSON value (object, array, string,
// number, true/false/null). Returns false on malformed input.''', 1),
    # ---- 3) recordIDFast: zero-alloc keys ----
    (WORK / 'store.go',
     '''		key, ok := scanJSONString(raw, &i)
		if !ok {
			return "", false
		}''',
     '''		isID, isCode, ok := scanJSONKey(raw, &i)
		if !ok {
			return "", false
		}''', 1),
    (WORK / 'store.go',
     '''		if key == "id" || key == "code" {''',
     '''		if isID || isCode {''', 1),
    (WORK / 'store.go',
     '''				if key == "id" {
					idVal, haveID = v, true
				} else {''',
     '''				if isID {
					idVal, haveID = v, true
				} else {''', 1),
    # ---- 4) skipJSONValue: zero-alloc string skips ----
    (WORK / 'store.go',
     '''	switch b[*i] {
	case '"':
		_, ok := scanJSONString(b, i)
		return ok''',
     '''	switch b[*i] {
	case '"':
		return skipJSONString(b, i)''', 1),
    (WORK / 'store.go',
     '''			if _, ok := scanJSONString(b, i); !ok {
				return false
			}''',
     '''			if _, _, ok := scanJSONKey(b, i); !ok {
				return false
			}''', 1),
    # ---- 5) upsert: compute the record key once per record ----
    (WORK / 'store.go',
     '''	upsert := func(coll, id string, raw json.RawMessage) error {
		key := coll + "\\x00" + id''',
     '''	upsert := func(key, coll, id string, raw json.RawMessage) error {''', 1),
    (WORK / 'store.go',
     '''			id := recordIDOf(raw)
			seen[coll+"\\x00"+id] = true
			if err := upsert(coll, id, raw); err != nil {''',
     '''			id := recordIDOf(raw)
			key := coll + "\\x00" + id
			seen[key] = true
			if err := upsert(key, coll, id, raw); err != nil {''', 1),
    (WORK / 'store.go',
     '''		seen["singletons\\x00"+id] = true
		if err := upsert("singletons", id, raw); err != nil {''',
     '''		key := "singletons\\x00" + id
		seen[key] = true
		if err := upsert(key, "singletons", id, raw); err != nil {''', 1),
    (WORK / 'store.go',
     '''		seen["cleared\\x00"+k] = true
		b, _ := json.Marshal(v)
		if err := upsert("cleared", k, b); err != nil {''',
     '''		key := "cleared\\x00" + k
		seen[key] = true
		b, _ := json.Marshal(v)
		if err := upsert(key, "cleared", k, b); err != nil {''', 1),
]

fails = 0
for path, old, new, expected in REPS:
    text = path.read_text(encoding='utf-8')
    if new in text and old not in text:
        print(f'SKIP (already applied): {path.name}: {old[:60]!r}')
        continue
    count = text.count(old)
    if count != expected:
        print(f'FAIL: {path}: expected {expected}x {old[:70]!r}, found {count}x')
        fails += 1
        continue
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {path.name}: {old[:60]!r} ({count}x)')

if fails:
    print(f'{fails} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v244_go3.py: all replacements applied.')
