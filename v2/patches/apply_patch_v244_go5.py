#!/usr/bin/env python3
"""Patch v2.4.4 (Go) part 5 — POST /api/records apply path was
O(batch x collection): applyRecordToState rebuilt the WHOLE collection
slice (new alloc + full copy + recordIDOf per element) for EVERY record
in the batch. On a 10k-user state a 100-record batch cost ~600ms
(bench artifact in the before/after comparison, but a real cost in the
POST path item 4 covers).

Fix: a per-request id->position index (recordPosIndex) + in-place
apply:
  - lookup builds the index with ONE scan per touched collection, then
    each apply is O(1) (verified on lookup; a delete invalidates the
    collection's index because later positions shift).
  - set() replaces in place / appends / removes in place instead of
    rebuilding the slice. Exact old semantics preserved, including:
    empty data with !deleted removes the record; duplicates cannot
    exist (the records table has a UNIQUE(collection,id) constraint and
    every entry path validates), and the index keeps the FIRST position
    like the linear scan.
  - findRecordInState takes the same index (conflict path + the
    per-record write check in roles.go); nil index = old linear scan.

Usage: python3 apply_patch_v244_go5.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

# (field, collection) pairs of the applyRecordToState switch.
SWITCH = [
    ('Entries', 'entries'), ('Lessons', 'lessons'),
    ('Deliveries', 'deliveries'), ('Users', 'users'),
    ('Tickets', 'tickets'), ('Servers', 'servers'),
    ('NetEquip', 'netEquip'), ('Posts', 'posts'),
    ('Roles', 'roles'), ('TicketCategories', 'ticketCategories'),
    ('AccessTypes', 'accessTypes'), ('UserStatuses', 'userStatuses'),
    ('CannedReplies', 'cannedReplies'), ('LoginLog', 'loginLog'),
    ('AccessReviews', 'accessReviews'), ('Trash', 'trash'),
    ('Projects', 'projects'), ('Tasks', 'tasks'),
    ('TaskTemplates', 'taskTemplates'),
]

fails = 0


def rep(path, old, new, expected=1):
    global fails
    text = path.read_text(encoding='utf-8')
    if new in text and old not in text:
        print(f'SKIP (already applied): {path.name}: {old[:60]!r}')
        return
    count = text.count(old)
    if count != expected:
        print(f'FAIL: {path}: expected {expected}x {old[:70]!r}, found {count}x')
        fails += 1
        return
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {path.name}: {old[:60]!r} ({count}x)')


R = WORK / 'records.go'
RO = WORK / 'roles.go'

# ---- 1) recordPosIndex type + applyRecordToState signature ----
rep(R,
    '''func (s *server) applyRecordToState(rec recordSyncItem) {''',
    '''// recordPosIndex is a per-request id->position index over the state's
// record slices. POST /api/records used to rebuild a collection's whole
// slice for every record in the batch (O(batch x collection): ~600ms for
// a 100-record batch on a 10k-user state). The index makes each apply
// O(1) after one scan per touched collection. It is request-local (built
// under s.mu, never shared across requests) and defensive: every lookup
// verifies the record at the cached position, a delete invalidates the
// collection's index (later positions shift), and a lookup miss falls
// back to a linear scan. Duplicates cannot exist (UNIQUE(collection,id)
// in the records table), and the index keeps the FIRST position, like
// the linear scan. (v2.4.4)
type recordPosIndex struct {
	pos map[string]map[string]int
}

func newRecordPosIndex() *recordPosIndex {
	return &recordPosIndex{pos: map[string]map[string]int{}}
}

func (x *recordPosIndex) build(coll string, cur []json.RawMessage) map[string]int {
	m := map[string]int{}
	for i, raw := range cur {
		id := recordIDOf(raw)
		if _, ok := m[id]; !ok {
			m[id] = i
		}
	}
	x.pos[coll] = m
	return m
}

// lookup returns the slice position of id in coll, or -1 when absent.
// A missing id returns -1 WITHOUT a rebuild (a batch of new records
// must not re-scan the collection per record); only a stale cached
// position (the record at that position has a different id) rebuilds.
func (x *recordPosIndex) lookup(coll string, cur []json.RawMessage, id string) int {
	if x == nil {
		return -1
	}
	m := x.pos[coll]
	if m == nil {
		m = x.build(coll, cur)
	}
	if i, ok := m[id]; ok {
		if i < len(cur) && recordIDOf(cur[i]) == id {
			return i
		}
		m = x.build(coll, cur)
		if i, ok := m[id]; ok {
			return i
		}
	}
	return -1
}

func (x *recordPosIndex) noteAppend(coll, id string, pos int) {
	if x == nil {
		return
	}
	if m := x.pos[coll]; m != nil {
		if _, ok := m[id]; !ok {
			m[id] = pos
		}
	}
}

func (x *recordPosIndex) invalidate(coll string) {
	if x == nil {
		return
	}
	delete(x.pos, coll)
}

func (s *server) applyRecordToState(rec recordSyncItem, idx *recordPosIndex) {''')

# ---- 2) in-place set() ----
rep(R,
    '''	set := func(cur []json.RawMessage, data json.RawMessage, deleted bool, id string) []json.RawMessage {
		out := make([]json.RawMessage, 0, len(cur)+1)
		for _, m := range cur {
			if recordIDOf(m) != id {
				out = append(out, m)
			}
		}
		if !deleted && len(data) > 0 {
			out = append(out, data)
		}
		return out
	}''',
    '''	// v2.4.4: in-place apply. The old set() rebuilt the whole slice
	// (alloc + copy + recordIDOf per element) for every record in the
	// batch; this scans once (via the per-request index) and replaces /
	// appends / removes in place. Semantics are unchanged: a delete (or
	// an empty-data non-delete, as before) removes the record, a
	// present id is replaced in place, a missing id is appended.
	set := func(coll string, cur []json.RawMessage, data json.RawMessage, deleted bool, id string) []json.RawMessage {
		pos := -1
		if idx != nil {
			pos = idx.lookup(coll, cur, id)
		}
		if pos < 0 {
			for i, m := range cur {
				if recordIDOf(m) == id {
					pos = i
					break
				}
			}
		}
		if deleted || len(data) == 0 {
			if pos < 0 {
				return cur
			}
			if idx != nil {
				idx.invalidate(coll)
			}
			return append(cur[:pos], cur[pos+1:]...)
		}
		if pos >= 0 {
			cur[pos] = data
			return cur
		}
		if idx != nil {
			idx.noteAppend(coll, id, len(cur))
		}
		return append(cur, data)
	}''')

# ---- 3) switch call sites gain the collection name ----
for field, coll in SWITCH:
    rep(R,
        f'\t\ts.state.{field} = set(s.state.{field}, rec.Data, rec.Deleted, rec.ID)',
        f'\t\ts.state.{field} = set("{coll}", s.state.{field}, rec.Data, rec.Deleted, rec.ID)')

# ---- 4) findRecordInState: index-aware ----
rep(R,
    '''// findRecordInState returns the current data + deleted flag for a record.
func (s *server) findRecordInState(coll, id string) (json.RawMessage, bool) {
	lists := stateRecordLists(&s.state)
	if l, ok := lists[coll]; ok {
		for _, m := range l {
			if recordIDOf(m) == id {
				return m, false
			}
		}
		return nil, false
	}''',
    '''// findRecordInState returns the current data + deleted flag for a record.
// idx (nil = linear scan) is the per-request position index, so a batch
// that checks many records in a big collection scans it once. (v2.4.4)
func (s *server) findRecordInState(coll, id string, idx *recordPosIndex) (json.RawMessage, bool) {
	lists := stateRecordLists(&s.state)
	if l, ok := lists[coll]; ok {
		if idx != nil {
			if pos := idx.lookup(coll, l, id); pos >= 0 {
				return l[pos], false
			}
			return nil, false
		}
		for _, m := range l {
			if recordIDOf(m) == id {
				return m, false
			}
		}
		return nil, false
	}''')

# ---- 5) handleRecordsPost: create the index, thread it through ----
rep(R,
    '''	// SEC-v2b: per-record write check — a ticket assigned to someone
	// else, or (for role-sw) an existing server outside the caller's
	// scope, refuses the whole batch the same way, so the client falls
	// back to a whole-state POST (which merges per-record, roles.go).
	for _, rec := range req.Records {
		rec.Collection = strings.TrimSpace(rec.Collection)
		rec.ID = strings.TrimSpace(rec.ID)
		if !s.recordWriteAllowed(rec, view) {''',
    '''	// v2.4.4: one position index for the whole batch — the per-record
	// write check, the conflict lookup and the apply below all share it,
	// so a batch touching a big collection scans it once, not per record.
	idx := newRecordPosIndex()
	// SEC-v2b: per-record write check — a ticket assigned to someone
	// else, or (for role-sw) an existing server outside the caller's
	// scope, refuses the whole batch the same way, so the client falls
	// back to a whole-state POST (which merges per-record, roles.go).
	for _, rec := range req.Records {
		rec.Collection = strings.TrimSpace(rec.Collection)
		rec.ID = strings.TrimSpace(rec.ID)
		if !s.recordWriteAllowed(rec, view, idx) {''')

rep(R,
    '''			data, deleted := s.findRecordInState(rec.Collection, rec.ID)''',
    '''			data, deleted := s.findRecordInState(rec.Collection, rec.ID, idx)''')

rep(R,
    '''		s.applyRecordToState(rec)''',
    '''		s.applyRecordToState(rec, idx)''')

# ---- 6) roles.go: recordWriteAllowed threads the index through ----
rep(RO,
    '''func (s *server) recordWriteAllowed(rec recordSyncItem, v roleView) bool {''',
    '''func (s *server) recordWriteAllowed(rec recordSyncItem, v roleView, idx *recordPosIndex) bool {''')

for old in [
    '\t\tsrv, _ := s.findRecordInState("tasks", rec.ID)',
    '\t\tif srv, _ := s.findRecordInState("tickets", rec.ID); srv != nil {',
    '\t\tif srv, _ := s.findRecordInState("servers", rec.ID); srv != nil {',
    '\t\tif srv, _ := s.findRecordInState("projects", rec.ID); srv != nil {',
    '\t\tif srv, _ := s.findRecordInState("tasks", rec.ID); srv != nil {',
]:
    new = old.replace('findRecordInState(', 'findRecordInState(').replace('rec.ID)', 'rec.ID, idx)')
    # careful: the replace above appends ", idx" before the closing paren
    rep(RO, old, new)

if fails:
    print(f'{fails} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v244_go5.py: all replacements applied.')
