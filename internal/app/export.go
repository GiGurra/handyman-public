package app

import (
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
)

// Export writes the whole site as static files under dir, for a static host (GitHub
// Pages): exactly what the handler serves, fetched from it. The page (index.html), the
// service worker, /version, the manifest and icons at the root; the client under
// b/<build>/ (music included when web/music has any).
//
// A static host can't send the handler's per-file Cache-Control: the service worker
// caches a build's files by their b/<build>/ path instead (see web/sw.js).
func Export(o Options, dir string) error {
	if o.Dev != "" {
		return fmt.Errorf("export needs the embedded client, not --dev")
	}
	h := New(o)
	_, build := hashClient(o.Client)
	icons := newIcons()
	files := map[string]string{ // URL path -> file under dir
		"/":                     "index.html",
		"/sw.js":                "sw.js",
		"/version":              "version",
		"/manifest.webmanifest": "manifest.webmanifest",
	}
	for name := range icons.files {
		files[pwaPrefix+name] = "pwa/" + name
		files[icons.url(name)] = strings.TrimPrefix(icons.url(name), "/")
	}
	err := fs.WalkDir(o.Client, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || p == "index.html" {
			return err
		}
		files["/b/"+build+"/"+p] = "b/" + build + "/" + p
		return nil
	})
	if err != nil {
		return err
	}
	for url, rel := range files {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, url, nil))
		if rec.Code != http.StatusOK {
			return fmt.Errorf("export %s: status %d", url, rec.Code)
		}
		out := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
			return err
		}
		f, err := os.Create(out)
		if err != nil {
			return err
		}
		_, err = io.Copy(f, rec.Result().Body)
		if cerr := f.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			return err
		}
	}
	return nil
}
