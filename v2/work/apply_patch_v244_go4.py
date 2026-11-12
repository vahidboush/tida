#!/usr/bin/env python3
"""Patch v2.4.4 (Go) part 4 — fix a nil-map panic found by
TestStoreMigrationFromJSON.

Root cause: the stored snapshot cache maps were created inside the
loadFromStore rows loop, so on an EMPTY records table (JSON migration
path: load() -> migrateJSONLocked -> persistStateLocked) loadFromStore
set storedCacheOK=true while storedCache stayed nil, and the first
upsert assigned into a nil map -> panic.

Fix: create the maps at the top of loadFromStore (empty map, not nil,
when the table is empty) and make the persist lazy-seed condition
defensive (also seed when either map is nil).

Usage: python3 apply_patch_v244_go4.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

REPS = [
    (WORK / 'store.go',
     '''	s.recVer = map[string]int{}
	s.recDel = map[string]bool{}
	rows, err := s.db.Query(`SELECT collection, id, data, version, deleted FROM records ORDER BY collection, rowid`)''',
     '''	s.recVer = map[string]int{}
	s.recDel = map[string]bool{}
	// v2.4.4: the stored snapshot cache is built here — as an empty map,
	// not nil, when the table is empty (persistStateLocked assigns into
	// it, and a nil map would panic on the JSON-migration path).
	s.storedCache = map[string]string{}
	s.storedDelCache = map[string]bool{}
	rows, err := s.db.Query(`SELECT collection, id, data, version, deleted FROM records ORDER BY collection, rowid`)''', 1),
    (WORK / 'store.go',
     '''		// v2.4.4: build the stored snapshot cache from the same rows —
		// persistStateLocked diffs against this instead of re-reading
		// the whole records table on every write.
		if s.storedCache == nil {
			s.storedCache = map[string]string{}
		}
		if s.storedDelCache == nil {
			s.storedDelCache = map[string]bool{}
		}
		s.storedCache[key] = data''',
     '''		// v2.4.4: build the stored snapshot cache from the same rows —
		// persistStateLocked diffs against this instead of re-reading
		// the whole records table on every write.
		s.storedCache[key] = data''', 1),
    (WORK / 'store.go',
     '''	if !s.storedCacheOK {
		s.storedCache = map[string]string{}
		s.storedDelCache = map[string]bool{}''',
     '''	if !s.storedCacheOK || s.storedCache == nil || s.storedDelCache == nil {
		s.storedCache = map[string]string{}
		s.storedDelCache = map[string]bool{}''', 1),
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
print('apply_patch_v244_go4.py: all replacements applied.')
