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
