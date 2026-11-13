package main

// v2.10 — فاز ۲ ورودی صوتی (مورد ۴ هوشمندسازی، §۲۷):
// POST /api/ai/voice-intake: the operator speaks, the server
// transcribes with faster-whisper (via a configurable command —
// ai_settings.whisperCmd, else $KB_WHISPER_CMD; empty means voice
// intake is not configured) and runs the transcript through the same
// command-assistant path as typed text (aiCommandExecute): preview +
// confirm for writes, nothing executes without approval. Human in the
// loop is untouched. Audio is capped at 10 MB and deleted after use.
// The real transcriber is whisper_transcribe.py (ships next to the
// server binary); tests use the deterministic work/mock_whisper.py.

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// aiVoiceMaxBytes caps one voice upload (10 MB).
const aiVoiceMaxBytes = 10 << 20

// aiVoiceExts are the audio containers MediaRecorder and phones send.
var aiVoiceExts = map[string]bool{
	".webm": true, ".ogg": true, ".wav": true, ".mp3": true, ".m4a": true,
}

// aiRunWhisper runs the configured transcriber (no shell) and returns
// its stdout. {file} in the command is replaced with the audio path;
// without it, the path is appended as the last argument.
func aiRunWhisper(ctx context.Context, cmdSpec, audioPath string) (string, error) {
	args := strings.Fields(cmdSpec)
	if len(args) == 0 {
		return "", fmt.Errorf("empty whisper command")
	}
	replaced := false
	for i, a := range args {
		if strings.Contains(a, "{file}") {
			args[i] = strings.ReplaceAll(a, "{file}", audioPath)
			replaced = true
		}
	}
	if !replaced {
		args = append(args, audioPath)
	}
	// SEAM-AUTO (voice-intake): the whisper command (ai_settings.whisperCmd /
	// $KB_WHISPER_CMD, default work/whisper_transcribe.py) is the seam for
	// automatic voice intake — a future on-device STT service replaces this
	// external command; the preview+confirm flow around it stays human-gated.
	// درز خودکارسازی (ورودی صوتی): دستور خارجی whisper — جایگزین آینده سرویس
	// رونویسی داخلی است؛ پیش‌نمایش + تأیید انسانی دست نمی‌خورد.
	cmd := exec.CommandContext(ctx, args[0], args[1:]...)
	var stdout, stderr strings.Builder
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		detail := strings.TrimSpace(stderr.String())
		if len(detail) > 200 {
			detail = detail[:200]
		}
		return "", fmt.Errorf("whisper: %v: %s", err, detail)
	}
	return stdout.String(), nil
}

// هندلر ورودی صوتی: صدا -> رونویسی -> همان مسیر دستیار فرمان.
// Handler: voice intake — audio -> transcript -> command assistant.
func (s *server) handleAIVoiceIntake(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	cfg, ok := s.aiGateEnabled(w)
	if !ok {
		return
	}
	if err := r.ParseMultipartForm(aiVoiceMaxBytes); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad multipart"})
		return
	}
	tok := r.FormValue("token")
	if tok == "" {
		tok = r.Header.Get("X-KB-Token")
	}
	actor, ok := s.aiCheckToken(tok, r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	f, fh, err := r.FormFile("audio")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "no audio"})
		return
	}
	defer f.Close()
	ext := strings.ToLower(filepath.Ext(fh.Filename))
	if !aiVoiceExts[ext] {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad audio type"})
		return
	}
	tmp, err := os.CreateTemp("", "kb-voice-*"+ext)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "temp file"})
		return
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	n, err := io.CopyN(tmp, f, aiVoiceMaxBytes+1)
	_ = tmp.Close()
	if err != nil && err != io.EOF {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad audio"})
		return
	}
	if n > aiVoiceMaxBytes {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "audio too large"})
		return
	}
	cmdSpec := strings.TrimSpace(cfg.WhisperCmd)
	if cmdSpec == "" {
		cmdSpec = strings.TrimSpace(os.Getenv("KB_WHISPER_CMD"))
	}
	if cmdSpec == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "whisper not configured"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 180*time.Second)
	defer cancel()
	raw, err := aiRunWhisper(ctx, cmdSpec, tmpName)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}
	transcript := strings.TrimSpace(raw)
	if transcript == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "empty transcript"})
		return
	}
	view := s.requestView(tok, s.clientIP(r))
	body, status := s.aiCommandExecute(r.Context(), cfg, view, actor, tok, transcript)
	body["transcript"] = transcript
	s.audit(actor, "ai.voice", fmt.Sprintf("transcript runes=%d", len([]rune(transcript))))
	writeJSON(w, status, body)
}
