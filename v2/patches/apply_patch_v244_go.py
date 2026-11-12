#!/usr/bin/env python3
"""Patch v2.4.4 (Go) — optimization pass, items 2 + 4.

Item 4 (POST /api/records ~586ms under load, §20):
  The write path was O(state) per save: persistStateLocked() re-read the
  whole `records` table on every persist (BenchmarkPersist_10kUsers_1Change
  = 59ms for ONE changed record on a 10k-user state, vs 1.5ms on 200 users),
  re-marshalled + rewrote the history meta blob every time, and audit()
  did two autocommit writes (two fsyncs) per audited call.
  Fix (no data loss — same diff, same rows, same versions):
  - loadFromStore() builds an in-memory stored snapshot (storedCache +
    storedDelCache) from the rows it already reads; persistStateLocked()
    diffs against it and maintains it on every upsert/tombstone.
    Servers built without load() (unit tests) seed it with one SELECT.
  - The history meta write is skipped when the blob is unchanged
    (lastHistoryJSON, kept in sync by persistHistoryLocked too).
  - audit() wraps its row INSERT + audit_head upsert in ONE transaction.
Item 2 (gzip): withGzip middleware on the mux (both plain and TLS
  listeners) — HTML/JSON/text responses are gzipped when the client
  sends Accept-Encoding: gzip; skipped for HEAD, Range, non-200,
  already-encoded, and non-compressible types (xlsx/zip/octet-stream).

Usage: python3 apply_patch_v244_go.py
Exits non-zero on any anchor mismatch. Re-running is safe (skips applied).
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

# (path, old, new, expected_count)
REPS = [
    # ---- 0) gzip import ----
    (WORK / 'main.go',
     'import (\n\t"archive/zip"',
     'import (\n\t"archive/zip"\n\t"compress/gzip" /*v2.4.4: response compression */', 1),
    # ---- 1) server struct: stored snapshot cache + last history ----
    (WORK / 'main.go',
     '\trecVer      map[string]int  /*v2: per-record versions, key collection+"\\x00"+id */\n\trecDel      map[string]bool /*v2: tombstones */',
     '\trecVer      map[string]int  /*v2: per-record versions, key collection+"\\x00"+id */\n\trecDel      map[string]bool /*v2: tombstones */\n\tstoredCache     map[string]string /*v2.4.4: last-persisted record data (key collection+"\\x00"+id) — persist diffs against memory instead of a full SELECT per write */\n\tstoredDelCache  map[string]bool   /*v2.4.4: tombstone flags for the stored cache */\n\tstoredCacheOK   bool              /*v2.4.4: stored cache populated (by loadFromStore, or lazily on first persist) */\n\tlastHistoryJSON string            /*v2.4.4: history blob as last persisted — skip the meta write when unchanged */', 1),
    # ---- 2) gzip middleware + writer (before withCORS) ----
    (WORK / 'main.go',
     '// withCORS echoes an allowlisted Origin and answers preflight OPTIONS',
     '''// ---- gzip (v2.4.4) ----
//
// withGzip compresses HTML / JSON / text responses when the client sends
// Accept-Encoding: gzip. The 4.1MB app HTML gzips to ~1.7MB and the state
// JSON shrinks by a similar ratio; on the office LAN the win is the first
// load on slow Wi-Fi (the Android app) and every /api/state pull.
// Skipped for: no gzip in Accept-Encoding, HEAD, Range requests (a partial
// response must not be re-encoded), non-200, already-encoded, and
// non-compressible types (xlsx / zip / octet-stream).
func (s *server) withGzip(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodHead || r.Header.Get("Range") != "" ||
			!strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		gw := &gzipWriter{ResponseWriter: w}
		next.ServeHTTP(gw, r)
		_ = gw.Close()
	})
}

func gzipCompressible(ct string) bool {
	ct = strings.ToLower(strings.TrimSpace(ct))
	for _, p := range []string{"text/", "application/json", "application/javascript", "application/xml", "image/svg+xml"} {
		if strings.HasPrefix(ct, p) {
			return true
		}
	}
	return false
}

type gzipWriter struct {
	http.ResponseWriter
	gz          *gzip.Writer
	wroteHeader bool
}

func (w *gzipWriter) WriteHeader(code int) {
	if w.wroteHeader {
		return
	}
	w.wroteHeader = true
	if code == http.StatusOK && w.Header().Get("Content-Encoding") == "" &&
		gzipCompressible(w.Header().Get("Content-Type")) {
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Add("Vary", "Accept-Encoding")
		w.Header().Del("Content-Length")
		w.gz = gzip.NewWriter(w.ResponseWriter)
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *gzipWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	if w.gz != nil {
		return w.gz.Write(b)
	}
	return w.ResponseWriter.Write(b)
}

func (w *gzipWriter) Close() error {
	if w.gz != nil {
		return w.gz.Close()
	}
	return nil
}

// withCORS echoes an allowlisted Origin and answers preflight OPTIONS''', 1),
    # ---- 3) wrap both listeners with gzip ----
    (WORK / 'main.go',
     'if err := http.ListenAndServeTLS(addr, *tlsCert, *tlsKey, mux); err != nil {',
     'if err := http.ListenAndServeTLS(addr, *tlsCert, *tlsKey, s.withGzip(mux)); err != nil {', 1),
    (WORK / 'main.go',
     'if err := http.ListenAndServe(addr, mux); err != nil {',
     'if err := http.ListenAndServe(addr, s.withGzip(mux)); err != nil {', 1),
    # ---- 4) loadFromStore: build the stored snapshot cache ----
    (WORK / 'store.go',
     '''		any = true
		key := coll + "\\x00" + id
		s.recVer[key] = version
		if deleted != 0 {
			s.recDel[key] = true
			continue
		}''',
     '''		any = true
		key := coll + "\\x00" + id
		s.recVer[key] = version
		// v2.4.4: build the stored snapshot cache from the same rows —
		// persistStateLocked diffs against this instead of re-reading
		// the whole records table on every write.
		if s.storedCache == nil {
			s.storedCache = map[string]string{}
		}
		if s.storedDelCache == nil {
			s.storedDelCache = map[string]bool{}
		}
		s.storedCache[key] = data
		if deleted != 0 {
			s.recDel[key] = true
			s.storedDelCache[key] = true
			continue
		}''', 1),
    (WORK / 'store.go',
     '''	var histJSON string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='history'`).Scan(&histJSON); err == nil && histJSON != "" {''',
     '''	var histJSON string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='history'`).Scan(&histJSON); err == nil && histJSON != "" {
		// v2.4.4: remember the blob as stored so persist can skip the
		// meta write when the history has not changed.
		s.lastHistoryJSON = histJSON''', 1),
    (WORK / 'store.go',
     '''	setStateRecordLists(&s.state, lists)
	s.state.normalize()''',
     '''	setStateRecordLists(&s.state, lists)
	s.state.normalize()
	s.storedCacheOK = true''', 1),
    # ---- 5) persistStateLocked: diff against the cache, not a SELECT ----
    (WORK / 'store.go',
     '''	// Current stored data, to diff against.
	stored := map[string]string{}
	storedDel := map[string]bool{}
	rows, err := tx.Query(`SELECT collection, id, data, deleted FROM records`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var coll, id, data string
		var deleted int
		if err := rows.Scan(&coll, &id, &data, &deleted); err != nil {
			rows.Close()
			return err
		}
		stored[coll+"\\x00"+id] = data
		if deleted != 0 {
			storedDel[coll+"\\x00"+id] = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}''',
     '''	// v2.4.4: diff against the in-memory stored snapshot (built by
	// loadFromStore, maintained by every persist below) instead of
	// re-reading the whole records table on every write — persist was
	// O(state) per write (59ms for ONE changed record on a 10k-user
	// state in BenchmarkPersist_10kUsers_1Change). The server is the
	// only writer of its own DB file, and the only path that replaces
	// the file (backup restore) runs before load. Servers built without
	// load() (unit tests) seed the cache with one SELECT here.
	if !s.storedCacheOK {
		s.storedCache = map[string]string{}
		s.storedDelCache = map[string]bool{}
		rows, err := tx.Query(`SELECT collection, id, data, deleted FROM records`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var coll, id, data string
			var deleted int
			if err := rows.Scan(&coll, &id, &data, &deleted); err != nil {
				rows.Close()
				return err
			}
			s.storedCache[coll+"\\x00"+id] = data
			if deleted != 0 {
				s.storedDelCache[coll+"\\x00"+id] = true
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		s.storedCacheOK = true
	}
	stored := s.storedCache
	storedDel := s.storedDelCache''', 1),
    # ---- 6) upsert: keep the cache in sync after a successful write ----
    (WORK / 'store.go',
     '''		if _, err := tx.Exec(`INSERT INTO records(collection,id,data,version,deleted,updated_at)
			VALUES(?,?,?,?,0,?) ON CONFLICT(collection,id) DO UPDATE SET data=excluded.data, version=excluded.version, deleted=0, updated_at=excluded.updated_at`,
			coll, id, data, ver, now); err != nil {
			return err
		}
		s.recVer[key] = ver
		delete(s.recDel, key)
		return nil''',
     '''		if _, err := tx.Exec(`INSERT INTO records(collection,id,data,version,deleted,updated_at)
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
		return nil''', 1),
    # ---- 7) tombstone loop: keep the cache in sync ----
    (WORK / 'store.go',
     '''		if _, err := tx.Exec(`UPDATE records SET deleted=1, version=?, updated_at=? WHERE collection=? AND id=?`,
			s.state.Version, now, parts[0], parts[1]); err != nil {
			return err
		}
		s.recVer[key] = s.state.Version
		s.recDel[key] = true''',
     '''		if _, err := tx.Exec(`UPDATE records SET deleted=1, version=?, updated_at=? WHERE collection=? AND id=?`,
			s.state.Version, now, parts[0], parts[1]); err != nil {
			return err
		}
		s.recVer[key] = s.state.Version
		s.recDel[key] = true
		storedDel[key] = true /*v2.4.4: cache stays in sync (data stays: the row still exists, deleted=1) */''', 1),
    # ---- 8) history meta write: skip when unchanged ----
    (WORK / 'store.go',
     '''	// History is not a record collection: persist it as a meta blob so
	// whole-state posts carrying history stay durable across restarts
	// (see persistHistoryLocked).
	if b, err := json.Marshal(s.state.History); err == nil {
		if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES('history',?)
			ON CONFLICT(key) DO UPDATE SET value=excluded.value`, string(b)); err != nil {
			return err
		}
	}''',
     '''	// History is not a record collection: persist it as a meta blob so
	// whole-state posts carrying history stay durable across restarts
	// (see persistHistoryLocked). v2.4.4: skip the write when the blob
	// has not changed since the last persist.
	if b, err := json.Marshal(s.state.History); err == nil {
		if string(b) != s.lastHistoryJSON {
			if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES('history',?)
				ON CONFLICT(key) DO UPDATE SET value=excluded.value`, string(b)); err != nil {
				return err
			}
			s.lastHistoryJSON = string(b)
		}
	}''', 1),
    # ---- 9) persistHistoryLocked: keep lastHistoryJSON in sync ----
    (WORK / 'store.go',
     '''	b, err := json.Marshal(s.state.History)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`INSERT INTO meta(key,value) VALUES('history',?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`, string(b))
	return err''',
     '''	b, err := json.Marshal(s.state.History)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`INSERT INTO meta(key,value) VALUES('history',?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`, string(b))
	if err == nil {
		// v2.4.4: keep the persist cache in sync so the next
		// persistStateLocked does not rewrite the same blob.
		s.lastHistoryJSON = string(b)
	}
	return err''', 1),
    # ---- 10) audit(): one transaction for row + head anchor ----
    (WORK / 'security.go',
     '''	var prev string
	_ = s.db.QueryRow(`SELECT hash FROM server_audit ORDER BY id DESC LIMIT 1`).Scan(&prev)
	h := s.auditRowHash(prev, ts, actor, action, detail)
	if _, err := s.db.Exec(`INSERT INTO server_audit(ts, actor, action, detail, prev_hash, hash) VALUES(?,?,?,?,?,?)`,
		ts, actor, action, detail, prev, h); err != nil {
		log.Printf("warning: audit insert failed: %v", err)
		return
	}
	// SEC-AUDIT-M3: head anchor — the newest row's hash is pinned in the
	// meta table so deleting the newest rows is detectable at verify time.
	_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES('audit_head',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, h)''',
     '''	var prev string
	_ = s.db.QueryRow(`SELECT hash FROM server_audit ORDER BY id DESC LIMIT 1`).Scan(&prev)
	h := s.auditRowHash(prev, ts, actor, action, detail)
	// v2.4.4: the row insert + the head-anchor upsert are one transaction
	// now (one fsync instead of two autocommit writes per audited call —
	// every POST /api/records audits, so this was two fsyncs per save).
	// audit() is never called while another tx is open (callers audit
	// after their persist returns), so Begin() cannot deadlock.
	tx, err := s.db.Begin()
	if err != nil {
		log.Printf("warning: audit begin failed: %v", err)
		return
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`INSERT INTO server_audit(ts, actor, action, detail, prev_hash, hash) VALUES(?,?,?,?,?,?)`,
		ts, actor, action, detail, prev, h); err != nil {
		log.Printf("warning: audit insert failed: %v", err)
		return
	}
	// SEC-AUDIT-M3: head anchor — the newest row's hash is pinned in the
	// meta table so deleting the newest rows is detectable at verify time.
	if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES('audit_head',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, h); err != nil {
		log.Printf("warning: audit head update failed: %v", err)
		return
	}
	if err := tx.Commit(); err != nil {
		log.Printf("warning: audit commit failed: %v", err)
		return
	}''', 1),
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
print('apply_patch_v244_go.py: all replacements applied.')
