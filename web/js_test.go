package web

import (
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestJS runs the client's node unit tests (web/**/*.test.mjs).
func TestJS(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node not on PATH")
	}
	// Go's test cache only sees files the test opens itself, not node's reads: open
	// every client source (and the levels) here so a change reruns this test.
	filepath.WalkDir(".", func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && (strings.HasSuffix(path, ".js") || strings.HasSuffix(path, ".mjs") || strings.HasSuffix(path, ".json")) {
			os.ReadFile(path)
		}
		return nil
	})
	os.ReadFile("../tools/difficulty.mjs") // the level-order test uses it
	cmd := exec.Command(node, "--test", "game/**/*.test.mjs")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}
