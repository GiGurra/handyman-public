.PHONY: test build run mirror difficulty

# go vet + every Go test + the client's node tests (web/js_test.go).
test:
	go vet ./... && go test ./...

build:
	CGO_ENABLED=0 go build -ldflags "-X main.version=$$(git rev-parse HEAD)" -o handyman .

# Live edits: the client is served from web/ on disk.
run:
	go run . --addr 127.0.0.1:8080 --dev web

# Snapshot this commit into ../handyman-mirror (a clone of handyman-public) (code only: no music, licences, legacy or notes).
# Commits there; PUSH=1 make mirror also pushes it.
mirror:
	tools/mirror.sh

# How hard each floor and chapter is (tools/difficulty.mjs explains the measures). ARGS=--levels lists every floor.
difficulty:
	node tools/difficulty.mjs $(ARGS)
