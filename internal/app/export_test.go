package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gigurra/handyman/web"
)

// TestExport: the static site has the page (stamped with its build), the worker, the
// manifest, every icon URL the page and manifest name, and the client under b/<build>/.
func TestExport(t *testing.T) {
	dir := t.TempDir()
	if err := Export(Options{Version: "abc", Client: web.FS}, dir); err != nil {
		t.Fatal(err)
	}
	read := func(p string) string {
		b, err := os.ReadFile(filepath.Join(dir, p))
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	index := read("index.html")
	_, build := hashClient(web.FS)
	if !strings.Contains(index, `<base href="/b/`+build+`/">`) {
		t.Fatalf("page not stamped with build %s", build)
	}
	if read("version") != "abc\n" {
		t.Error("version")
	}
	read("sw.js")
	read("b/" + build + "/game/main.js")
	read("b/" + build + "/levels/index.json")
	// Every icon the page and the manifest name exists.
	for _, doc := range []string{index, read("manifest.webmanifest")} {
		for _, part := range strings.Split(doc, `"`)[1:] {
			if strings.HasPrefix(part, pwaPrefix) {
				read(strings.TrimPrefix(part, "/"))
			}
		}
	}
}
