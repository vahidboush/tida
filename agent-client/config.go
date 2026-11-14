package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Config is read from agent-config.json. Nothing here is hardcoded:
// the server URL and the agent token MUST come from the config file,
// which is written next to the exe by the install script (pilot: by hand
// or via GPO). The token is a Bearer token for POST /api/agents/inventory.
type Config struct {
	// ServerURL is the full inventory endpoint, e.g.
	// "http://192.168.1.10:3000/api/agents/inventory"
	ServerURL string `json:"server_url"`
	// Token is the shared agent token (Bearer). Rotate it if it leaks.
	Token string `json:"token"`
	// JitterSecondsMax: random delay 0..N seconds before the first send,
	// so ~1000 PCs do not hit the server at the same second.
	JitterSecondsMax int `json:"jitter_seconds_max"`
	// Retries: how many extra attempts after the first failed send.
	Retries int `json:"retries"`
	// TimeoutSeconds: per-attempt HTTP timeout.
	TimeoutSeconds int `json:"timeout_seconds"`
}

// DefaultConfig returns sane pilot defaults (URL/token stay empty on purpose).
func DefaultConfig() Config {
	return Config{
		JitterSecondsMax: 300,
		Retries:          3,
		TimeoutSeconds:   30,
	}
}

// LoadConfig reads and validates a config file.
// Search order: explicit path > agent-config.json next to the exe >
// agent-config.json in the current directory.
func LoadConfig(explicitPath string) (Config, error) {
	cfg := DefaultConfig()
	path := explicitPath
	if path == "" {
		if exe, err := os.Executable(); err == nil {
			p := filepath.Join(filepath.Dir(exe), "agent-config.json")
			if _, err := os.Stat(p); err == nil {
				path = p
			}
		}
	}
	if path == "" {
		path = "agent-config.json"
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return cfg, fmt.Errorf("خواندن فایل کانفیگ (%s): %w — فایل agent-config.json را کنار exe بگذارید", path, err)
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return cfg, fmt.Errorf("کانفیگ نامعتبر (%s): %w", path, err)
	}
	if err := cfg.Validate(); err != nil {
		return cfg, err
	}
	return cfg, nil
}

// Validate checks the required fields and normalises the values.
func (c *Config) Validate() error {
	c.ServerURL = strings.TrimSpace(c.ServerURL)
	c.Token = strings.TrimSpace(c.Token)
	if c.ServerURL == "" {
		return errors.New("server_url در کانفیگ خالی است")
	}
	if !strings.HasPrefix(c.ServerURL, "http://") && !strings.HasPrefix(c.ServerURL, "https://") {
		return fmt.Errorf("server_url باید با http:// یا https:// شروع شود: %q", c.ServerURL)
	}
	if c.Token == "" {
		return errors.New("token در کانفیگ خالی است")
	}
	if c.JitterSecondsMax < 0 {
		c.JitterSecondsMax = 0
	}
	if c.Retries < 0 {
		c.Retries = 0
	}
	if c.TimeoutSeconds <= 0 {
		c.TimeoutSeconds = 30
	}
	return nil
}
