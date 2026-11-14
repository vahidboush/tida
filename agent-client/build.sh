#!/usr/bin/env bash
# Build + test kb-agent-client (pilot v0.1.0).
# خروجی‌ها در dist/ :
#   kb-agent-client.exe    (ویندوز، تحویلی)
#   kb-agent-client-linux  (لینوکس، فقط برای تست همین‌جا)
#   mock-server.exe / mock-server-linux
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/go/bin:$PATH"

echo "== go vet =="
go vet ./...

echo "== go test =="
go test ./... -count=1

echo "== build windows exe =="
mkdir -p dist
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o dist/kb-agent-client.exe .
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o dist/mock-server.exe ./cmd/mock-server

echo "== build linux test binaries =="
go build -trimpath -ldflags "-s -w" -o dist/kb-agent-client-linux .
go build -trimpath -ldflags "-s -w" -o dist/mock-server-linux ./cmd/mock-server

echo "== file + md5 =="
file dist/*
md5sum dist/*
echo "BUILD OK"
