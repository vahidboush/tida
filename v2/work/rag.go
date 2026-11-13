package main

// v2.10 — فاز ۳ RAG (مورد ۴ هوشمندسازی، §۲۷):
// Retrieval-Augmented Generation for the command assistant: the book
// «راهبر سیستم» (work/book-chunks.json, built by build_v2.py from
// book-data.json and embedded in the binary) plus live tickets are
// retrieved top-k and attached as context to the assistant's system
// prompt, with sources (book section / ticket code) returned in the
// answer. Tools are unchanged — RAG only adds context, never a tool.
// Embeddings use Ollama /api/embeddings with cfg.EmbedModel (default
// bge-m3). If Ollama is unreachable or a chunk has no vector, scoring
// falls back to deterministic keyword overlap — never an error.
// Ticket chunks are scored by keywords only (always fresh, cheap);
// book chunks use cosine similarity when vectors exist.
// Human in the loop is untouched: RAG never executes anything.

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
)

//go:embed book-chunks.json
var bookChunksJSON []byte

// ragChunk is one retrievable unit (book section or ticket).
type ragChunk struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"` // "book" | "ticket"
	Ref   string `json:"ref"`
	Title string `json:"title"`
	Text  string `json:"text"`

	vec  []float64
	toks map[string]bool
}

// ragIndex holds the book chunks (embedded JSON) with lazily computed
// embedding vectors. Ticket chunks are built fresh per query.
type ragIndex struct {
	mu     sync.Mutex
	chunks []ragChunk
	hash   string
	ready  bool
}

// ragTopK is how many sources are attached to a command turn.
const ragTopK = 5

// ragMinScore drops sources that barely match (cosine and keyword
// scores are both normalized to 0..1).
const ragMinScore = 0.05

// loadBookChunks parses the embedded book chunks and returns them with
// the sha256 of the embedded JSON (cache key).
func loadBookChunks() ([]ragChunk, string, error) {
	var chunks []ragChunk
	if err := json.Unmarshal(bookChunksJSON, &chunks); err != nil {
		return nil, "", err
	}
	sum := sha256.Sum256(bookChunksJSON)
	return chunks, hex.EncodeToString(sum[:]), nil
}

// ragGetIndex returns the server's lazy RAG index, creating it (book
// chunks only, no embeddings yet) on first use.
func (s *server) ragGetIndex() *ragIndex {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ragIdx != nil {
		return s.ragIdx
	}
	chunks, hash, err := loadBookChunks()
	if err != nil {
		return nil
	}
	s.ragIdx = &ragIndex{chunks: chunks, hash: hash, ready: true}
	return s.ragIdx
}

// ensureBookVectors embeds book chunks that have no vector yet. One
// failure leaves that chunk vector-less (keyword fallback); it never
// fails the whole index.
func (idx *ragIndex) ensureBookVectors(ctx context.Context, cfg aiSettings) (embedded, failed int) {
	idx.mu.Lock()
	defer idx.mu.Unlock()
	for i := range idx.chunks {
		if idx.chunks[i].vec != nil {
			embedded++
			continue
		}
		vec, err := aiOllamaEmbed(ctx, cfg, idx.chunks[i].Text)
		if err != nil {
			failed++
			continue
		}
		idx.chunks[i].vec = vec
		embedded++
	}
	return embedded, failed
}

// ragNormalizeWord maps Arabic Yeh/Kaf to Persian ones for matching.
func ragNormalizeWord(w string) string {
	return strings.NewReplacer("ي", "ی", "ك", "ک").Replace(w)
}

// ragTokens splits text into a set of matchable words (length >= 2).
func ragTokens(text string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.FieldsFunc(text, func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	}) {
		w = ragNormalizeWord(w)
		if len([]rune(w)) >= 2 {
			out[w] = true
		}
	}
	return out
}

// ragChunkTokens returns the cached keyword set of a chunk.
func ragChunkTokens(c *ragChunk) map[string]bool {
	if c.toks == nil {
		c.toks = ragTokens(c.Text + " " + c.Title)
	}
	return c.toks
}

// ragKeywordScore is shared-words / query-words (0..1).
func ragKeywordScore(query map[string]bool, chunk map[string]bool) float64 {
	if len(query) == 0 {
		return 0
	}
	return float64(ragSharedCount(query, chunk)) / float64(len(query))
}

// ragSharedCount counts the words two token sets have in common.
// Retrieval requires at least 2 shared words: one common word (سلام،
// سیستم، کار) is not evidence the chunk answers the question, and
// without this a greeting would pull RAG context into every turn.
func ragSharedCount(a, b map[string]bool) int {
	n := 0
	for w := range a {
		if b[w] {
			n++
		}
	}
	return n
}

// ragCosine is cosine similarity, 0 when a vector is missing/empty.
func ragCosine(a, b []float64) float64 {
	if len(a) == 0 || len(b) == 0 || len(a) != len(b) {
		return 0
	}
	var dot, na, nb float64
	for i := range a {
		dot += a[i] * b[i]
		na += a[i] * a[i]
		nb += b[i] * b[i]
	}
	if na == 0 || nb == 0 {
		return 0
	}
	return dot / (math.Sqrt(na) * math.Sqrt(nb))
}

// ragTicketChunks builds fresh keyword-scored chunks from the tickets
// visible to this view (same visibility as the assistant's tools).
func (s *server) ragTicketChunks(view roleView) []ragChunk {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []ragChunk{}
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		if !s.aiTicketVisible(view, m) {
			continue
		}
		var sb strings.Builder
		sb.WriteString(aiStr(m, "title"))
		sb.WriteString(" ")
		sb.WriteString(aiStr(m, "desc"))
		if msgs, ok := m["messages"].([]any); ok {
			for _, mm := range msgs {
				if msg, ok := mm.(map[string]any); ok {
					sb.WriteString(" ")
					sb.WriteString(aiStr(msg, "text"))
				}
			}
		}
		ref := aiStr(m, "code")
		if ref == "" {
			ref = aiStr(m, "id")
		}
		out = append(out, ragChunk{
			ID: "ticket-" + aiStr(m, "id"), Kind: "ticket",
			Ref: ref, Title: aiStr(m, "title"), Text: sb.String(),
		})
	}
	return out
}

// ragTrunc shortens a chunk's text for the prompt (rune-safe).
func ragTrunc(text string, n int) string {
	r := []rune(text)
	if len(r) <= n {
		return text
	}
	return string(r[:n]) + "…"
}

// ragContext retrieves top-k sources for a command text and renders
// them as extra system-prompt context plus a sources list for the
// response. Empty context + nil sources when nothing matches.
func (s *server) ragContext(ctx context.Context, cfg aiSettings, view roleView, text string) (string, []map[string]any) {
	idx := s.ragGetIndex()
	if idx == nil || !idx.ready {
		return "", nil
	}
	qtoks := ragTokens(text)
	if len(qtoks) == 0 {
		return "", nil
	}
	// Query embedding when Ollama answers; otherwise keyword-only.
	var qvec []float64
	if vec, err := aiOllamaEmbed(ctx, cfg, text); err == nil {
		qvec = vec
		idx.ensureBookVectors(ctx, cfg)
	}
	type scored struct {
		c     ragChunk
		score float64
	}
	hits := []scored{}
	idx.mu.Lock()
	for i := range idx.chunks {
		c := &idx.chunks[i]
		ctoks := ragChunkTokens(c)
		if ragSharedCount(qtoks, ctoks) < 2 {
			continue
		}
		score := ragCosine(qvec, c.vec)
		if score == 0 {
			score = ragKeywordScore(qtoks, ctoks)
		}
		if score > ragMinScore {
			hits = append(hits, scored{c: *c, score: score})
		}
	}
	idx.mu.Unlock()
	for _, c := range s.ragTicketChunks(view) {
		ctoks := ragChunkTokens(&c)
		if ragSharedCount(qtoks, ctoks) < 2 {
			continue
		}
		if score := ragKeywordScore(qtoks, ctoks); score > ragMinScore {
			hits = append(hits, scored{c: c, score: score})
		}
	}
	if len(hits) == 0 {
		return "", nil
	}
	sort.SliceStable(hits, func(i, j int) bool { return hits[i].score > hits[j].score })
	if len(hits) > ragTopK {
		hits = hits[:ragTopK]
	}
	var sb strings.Builder
	sb.WriteString("\n\n[زمینه بازیابی‌شده از کتاب و تیکت‌ها — فقط برای پاسخ به سؤال‌های کتاب و تیکت از همین زمینه استفاده کن؛ اگر پاسخ در زمینه نیست، بگو نمی‌دانم و حدس نزن:]\n")
	sources := []map[string]any{}
	for _, h := range hits {
		kind := "کتاب"
		if h.c.Kind == "ticket" {
			kind = "تیکت"
		}
		sb.WriteString("- [" + kind + ": " + h.c.Ref + "] " + ragTrunc(h.c.Text, 500) + "\n")
		sources = append(sources, map[string]any{
			"kind": h.c.Kind, "ref": h.c.Ref, "title": h.c.Title,
			"score": math.Round(h.score*1000) / 1000,
		})
	}
	return sb.String(), sources
}

// handleAIRagIndex rebuilds the RAG index (supervisor only) and embeds
// the book chunks eagerly; Ollama unreachable -> 0 embedded, keyword
// fallback still works. POST /api/ai/index.
func (s *server) handleAIRagIndex(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	s.mu.Lock()
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		s.mu.Unlock()
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	s.mu.Unlock()
	cfg := s.loadAISettings()
	chunks, hash, err := loadBookChunks()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "bad book chunks"})
		return
	}
	idx := &ragIndex{chunks: chunks, hash: hash, ready: true}
	s.mu.Lock()
	s.ragIdx = idx
	s.mu.Unlock()
	ctx, cancel := context.WithTimeout(r.Context(), 120*time.Second)
	defer cancel()
	embedded, failed := idx.ensureBookVectors(ctx, cfg)
	s.audit("sup", "ai.rag.index", fmt.Sprintf("chunks=%d embedded=%d failed=%d", len(chunks), embedded, failed))
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "chunks": len(chunks), "embedded": embedded, "failed": failed, "hash": hash,
	})
}
