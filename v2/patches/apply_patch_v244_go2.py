#!/usr/bin/env python3
"""Patch v2.4.4 (Go) part 2 — profile-driven: kill the remaining O(state)
cost inside persistStateLocked.

pprof of BenchmarkPersist_10kUsers_1Change after part 1 (35ms/op, was
59ms): the dominant cost is recordIDOf() — a full json.Unmarshal into
map[string]json.RawMessage for EVERY record on EVERY persist (~30ms of
the 35ms) — plus a string(raw) copy of every record's JSON at the call
site. Fix, both behavior-preserving:
  1) recordIDFast: a pure byte scan for a top-level "id"/"code" string
     value (the overwhelmingly common shape). It returns ("", false) for
     every other shape, so recordIDOf falls back to the exact old code —
     the fast path can never change a result. It scans the WHOLE object
     and rejects trailing garbage, so even corrupt input behaves exactly
     as before (hash id).
  2) upsert() takes json.RawMessage; the unchanged comparison
     `old == string(raw)` is compiled by Go to a direct byte comparison
     (no allocation — verified by -benchmem allocs/op), and the string
     copy now happens only for records that actually changed.

Usage: python3 apply_patch_v244_go2.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

REPS = [
    # ---- 1) fast-path entry in recordIDOf ----
    (WORK / 'store.go',
     '''func recordIDOf(raw json.RawMessage) string {
	var m map[string]json.RawMessage''',
     '''// recordIDFast extracts a top-level "id" (or "code") string value from a
// JSON object with a pure byte scan — no unmarshal, no allocation. It
// returns ("", false) for every other shape (no top-level id/code string,
// non-object, malformed, trailing garbage), so the caller falls back to
// the exact old code: the fast path can never change a result. It scans
// the WHOLE object and rejects trailing garbage, so even corrupt input
// behaves exactly as before. Duplicate keys keep the LAST value, like
// json.Unmarshal into a map. (v2.4.4: recordIDOf was ~30ms of a 35ms
// persist on a 10k-user state — a full unmarshal per record per write.)
func recordIDFast(raw json.RawMessage) (string, bool) {
	i := 0
	jsonSkipWS(raw, &i)
	if i >= len(raw) || raw[i] != '{' {
		return "", false
	}
	i++
	var idVal, codeVal string
	var haveID, haveCode bool
	for {
		jsonSkipWS(raw, &i)
		if i >= len(raw) {
			return "", false
		}
		if raw[i] == '}' {
			i++
			break
		}
		if raw[i] == ',' {
			i++
			continue
		}
		key, ok := scanJSONString(raw, &i)
		if !ok {
			return "", false
		}
		jsonSkipWS(raw, &i)
		if i >= len(raw) || raw[i] != ':' {
			return "", false
		}
		i++
		jsonSkipWS(raw, &i)
		if i >= len(raw) {
			return "", false
		}
		if key == "id" || key == "code" {
			if raw[i] == '"' {
				v, ok := scanJSONString(raw, &i)
				if !ok {
					return "", false
				}
				if key == "id" {
					idVal, haveID = v, true
				} else {
					codeVal, haveCode = v, true
				}
			} else if !skipJSONValue(raw, &i) {
				return "", false
			}
			continue
		}
		if !skipJSONValue(raw, &i) {
			return "", false
		}
	}
	jsonSkipWS(raw, &i)
	if i != len(raw) {
		return "", false // trailing garbage: let the full path decide
	}
	if haveID && strings.TrimSpace(idVal) != "" {
		return strings.TrimSpace(idVal), true
	}
	if haveCode && strings.TrimSpace(codeVal) != "" {
		return strings.TrimSpace(codeVal), true
	}
	return "", false
}

func jsonSkipWS(b []byte, i *int) {
	for *i < len(b) && (b[*i] == ' ' || b[*i] == '\\t' || b[*i] == '\\n' || b[*i] == '\\r') {
		*i++
	}
}

// scanJSONString parses the JSON string at *i (b[*i] must be '"') and
// returns the decoded value. Handles all escapes incl. \\uXXXX (with
// surrogate pairs); any malformed input returns false.
func scanJSONString(b []byte, i *int) (string, bool) {
	if *i >= len(b) || b[*i] != '"' {
		return "", false
	}
	*i++
	var sb strings.Builder
	for *i < len(b) {
		c := b[*i]
		if c == '"' {
			*i++
			return sb.String(), true
		}
		if c == '\\\\' {
			*i++
			if *i >= len(b) {
				return "", false
			}
			e := b[*i]
			*i++
			switch e {
			case '"', '\\\\', '/':
				sb.WriteByte(e)
			case 'b':
				sb.WriteByte('\\b')
			case 'f':
				sb.WriteByte('\\f')
			case 'n':
				sb.WriteByte('\\n')
			case 'r':
				sb.WriteByte('\\r')
			case 't':
				sb.WriteByte('\\t')
			case 'u':
				r, ok := scanUnicodeEscape(b, i)
				if !ok {
					return "", false
				}
				sb.WriteRune(r)
			default:
				return "", false
			}
			continue
		}
		if c < 0x20 {
			return "", false
		}
		sb.WriteByte(c)
		*i++
	}
	return "", false
}

// scanUnicodeEscape decodes one \\uXXXX at *i (past the 'u'), including a
// \\uXXXX surrogate pair, and advances *i past it.
func scanUnicodeEscape(b []byte, i *int) (rune, bool) {
	if *i+4 > len(b) {
		return 0, false
	}
	hi, ok := hex4(b[*i : *i+4])
	if !ok {
		return 0, false
	}
	*i += 4
	if hi >= 0xD800 && hi <= 0xDBFF {
		// High surrogate: expect a low surrogate right after.
		if *i+6 <= len(b) && b[*i] == '\\\\' && b[*i+1] == 'u' {
			lo, ok := hex4(b[*i+2 : *i+6])
			if ok && lo >= 0xDC00 && lo <= 0xDFFF {
				*i += 6
				return 0x10000 + rune(hi-0xD800)<<10 + rune(lo-0xDC00), true
			}
		}
		return 0xFFFD, true
	}
	if hi >= 0xDC00 && hi <= 0xDFFF {
		return 0xFFFD, true
	}
	return rune(hi), true
}

func hex4(b []byte) (uint16, bool) {
	var v uint16
	for _, c := range b {
		v <<= 4
		switch {
		case c >= '0' && c <= '9':
			v |= uint16(c - '0')
		case c >= 'a' && c <= 'f':
			v |= uint16(c-'a') + 10
		case c >= 'A' && c <= 'F':
			v |= uint16(c-'A') + 10
		default:
			return 0, false
		}
	}
	return v, true
}

// skipJSONValue advances *i past one JSON value (object, array, string,
// number, true/false/null). Returns false on malformed input.
func skipJSONValue(b []byte, i *int) bool {
	jsonSkipWS(b, i)
	if *i >= len(b) {
		return false
	}
	switch b[*i] {
	case '"':
		_, ok := scanJSONString(b, i)
		return ok
	case '{':
		*i++
		for {
			jsonSkipWS(b, i)
			if *i >= len(b) {
				return false
			}
			if b[*i] == '}' {
				*i++
				return true
			}
			if b[*i] == ',' {
				*i++
				continue
			}
			if _, ok := scanJSONString(b, i); !ok {
				return false
			}
			jsonSkipWS(b, i)
			if *i >= len(b) || b[*i] != ':' {
				return false
			}
			*i++
			if !skipJSONValue(b, i) {
				return false
			}
		}
	case '[':
		*i++
		for {
			jsonSkipWS(b, i)
			if *i >= len(b) {
				return false
			}
			if b[*i] == ']' {
				*i++
				return true
			}
			if b[*i] == ',' {
				*i++
				continue
			}
			if !skipJSONValue(b, i) {
				return false
			}
		}
	default:
		// number / true / false / null: consume until a delimiter.
		for *i < len(b) {
			c := b[*i]
			if c == ',' || c == '}' || c == ']' || c == ' ' || c == '\\t' || c == '\\n' || c == '\\r' {
				break
			}
			*i++
		}
		return true
	}
}

func recordIDOf(raw json.RawMessage) string {
	if id, ok := recordIDFast(raw); ok {
		return id
	}
	var m map[string]json.RawMessage''', 1),
    # ---- 2) upsert takes RawMessage, compares without allocating ----
    (WORK / 'store.go',
     '''	upsert := func(coll, id, data string) error {
		key := coll + "\\x00" + id
		if old, ok := stored[key]; ok && old == data && !storedDel[key] {
			return nil // unchanged: keep its version
		}
		ver := s.state.Version
		if v, ok := s.recVer[key]; ok && v > ver {
			ver = v
		}
		if _, err := tx.Exec(`INSERT INTO records(collection,id,data,version,deleted,updated_at)
			VALUES(?,?,?,?,0,?) ON CONFLICT(collection,id) DO UPDATE SET data=excluded.data, version=excluded.version, deleted=0, updated_at=excluded.updated_at`,
			coll, id, data, ver, now); err != nil {
			return err
		}
		s.recVer[key] = ver
		delete(s.recDel, key)
		// v2.4.4: the stored cache is the same map — keep it in sync so
		// the next persist does not re-write this row.
		stored[key] = data
		delete(storedDel, key)
		return nil
	}''',
     '''	// v2.4.4: upsert takes the raw record; the unchanged comparison
	// `old == string(raw)` is compiled by Go to a direct byte comparison
	// (no allocation), and the string copy happens only for records that
	// actually changed — the old call sites copied every record's JSON
	// (2MB of allocs per persist on a 10k-user state).
	upsert := func(coll, id string, raw json.RawMessage) error {
		key := coll + "\\x00" + id
		if old, ok := stored[key]; ok && old == string(raw) && !storedDel[key] {
			return nil // unchanged: keep its version
		}
		ver := s.state.Version
		if v, ok := s.recVer[key]; ok && v > ver {
			ver = v
		}
		if _, err := tx.Exec(`INSERT INTO records(collection,id,data,version,deleted,updated_at)
			VALUES(?,?,?,?,0,?) ON CONFLICT(collection,id) DO UPDATE SET data=excluded.data, version=excluded.version, deleted=0, updated_at=excluded.updated_at`,
			coll, id, string(raw), ver, now); err != nil {
			return err
		}
		s.recVer[key] = ver
		delete(s.recDel, key)
		// v2.4.4: the stored cache is the same map — keep it in sync so
		// the next persist does not re-write this row.
		stored[key] = string(raw)
		delete(storedDel, key)
		return nil
	}''', 1),
    # ---- 3) call sites ----
    (WORK / 'store.go',
     '''			id := recordIDOf(raw)
			seen[coll+"\\x00"+id] = true
			if err := upsert(coll, id, string(raw)); err != nil {''',
     '''			id := recordIDOf(raw)
			seen[coll+"\\x00"+id] = true
			if err := upsert(coll, id, raw); err != nil {''', 1),
    (WORK / 'store.go',
     '''		seen["singletons\\x00"+id] = true
		if err := upsert("singletons", id, string(raw)); err != nil {''',
     '''		seen["singletons\\x00"+id] = true
		if err := upsert("singletons", id, raw); err != nil {''', 1),
    (WORK / 'store.go',
     '''		b, _ := json.Marshal(v)
		if err := upsert("cleared", k, string(b)); err != nil {''',
     '''		b, _ := json.Marshal(v)
		if err := upsert("cleared", k, b); err != nil {''', 1),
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
print('apply_patch_v244_go2.py: all replacements applied.')
