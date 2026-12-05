package web

import (
	"io/fs"
	"path"
	"regexp"
	"strings"
	"testing"
)

// TestEmbedResolvesImports: every relative import in the embedded client is embedded
// too, so the built binary serves a working game (not only `--dev web`).
func TestEmbedResolvesImports(t *testing.T) {
	imp := regexp.MustCompile(`(?:from|import)\s*\(?\s*['"](\.{1,2}/[^'"]+)['"]`)
	fs.WalkDir(FS, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".js") || strings.HasSuffix(p, ".test.mjs") {
			return err
		}
		b, _ := fs.ReadFile(FS, p)
		for _, m := range imp.FindAllStringSubmatch(string(b), -1) {
			target := path.Join(path.Dir(p), m[1])
			if _, err := fs.Stat(FS, target); err != nil {
				t.Errorf("%s imports %s: not embedded (%v)", p, m[1], err)
			}
		}
		return nil
	})
}

// TestNoRootAbsoluteClientURLs: the page loads the client from /b/<build>/ (a <base>), so
// every client URL must be relative to stay under that versioned, immutable prefix. A
// root-absolute one ('/game/x.js') would fetch an unversioned file a CDN may serve stale
// after a deploy. Only these stay at the root on purpose: the manifest and the service
// worker (stable URLs, no-cache), icons (the server versions them), /version (no-store)
// and the music cache key (a name in CacheStorage, never fetched).
func TestNoRootAbsoluteClientURLs(t *testing.T) {
	allowed := map[string]bool{"/manifest.webmanifest": true, "/pwa/favicon-32.png": true,
		"/pwa/apple-touch-icon.png": true, "/version": true, "/sw.js": true, "/music/": true}
	abs := regexp.MustCompile("(?:['\"`]|url\\()(/[a-zA-Z][^'\"`) ]*)")
	fs.WalkDir(FS, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || strings.HasPrefix(p, "third_party/") || strings.HasSuffix(p, ".test.mjs") ||
			!(strings.HasSuffix(p, ".js") || strings.HasSuffix(p, ".css") || strings.HasSuffix(p, ".html")) {
			return err
		}
		b, _ := fs.ReadFile(FS, p)
		for _, m := range abs.FindAllStringSubmatch(string(b), -1) {
			if !allowed[m[1]] && !(p == "sw.js") {
				t.Errorf("%s: root-absolute URL %q escapes /b/<build>/ (make it relative)", p, m[1])
			}
		}
		return nil
	})
}
