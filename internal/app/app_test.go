package app

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func testServer(t *testing.T) *httptest.Server {
	t.Helper()
	client := fstest.MapFS{
		"index.html":   {Data: []byte(`<html><head><link rel="apple-touch-icon" href="/pwa/apple-touch-icon.png"></head></html>`)},
		"game/main.js": {Data: []byte(`console.log(1)`)},
		"sw.js":        {Data: []byte(`self.x = 1`)},
	}
	s := httptest.NewServer(New(Options{Version: "abc123", Client: client}))
	t.Cleanup(s.Close)
	return s
}

func get(t *testing.T, url string) (*http.Response, string) {
	t.Helper()
	r, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(r.Body)
	r.Body.Close()
	return r, string(b)
}

func TestVersion(t *testing.T) {
	s := testServer(t)
	if r, body := get(t, s.URL+"/version"); r.StatusCode != 200 || body != "abc123\n" {
		t.Fatalf("version: %d %q", r.StatusCode, body)
	}
}

func TestIndexStampsBuildAndVersionsIcons(t *testing.T) {
	s := testServer(t)
	r, body := get(t, s.URL+"/")
	if r.Header.Get("Cache-Control") != "no-store" || !strings.Contains(body, `<base href="/b/`) {
		t.Fatalf("index: %s %q", r.Header.Get("Cache-Control"), body)
	}
	if !strings.Contains(body, `"/pwa/v-`) {
		t.Fatalf("icon ref not versioned: %q", body)
	}
	build := strings.SplitN(strings.SplitN(body, `/b/`, 2)[1], "/", 2)[0]
	r, js := get(t, s.URL+"/b/"+build+"/game/main.js")
	if r.StatusCode != 200 || js != "console.log(1)" || !strings.Contains(r.Header.Get("Cache-Control"), "immutable") {
		t.Fatalf("client file: %d %q %q", r.StatusCode, js, r.Header.Get("Cache-Control"))
	}
	if r, _ := get(t, s.URL+"/b/oldbuild/game/main.js"); r.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("old build cached: %q", r.Header.Get("Cache-Control"))
	}
}

func TestManifestAndIcons(t *testing.T) {
	s := testServer(t)
	r, body := get(t, s.URL+"/manifest.webmanifest")
	if r.Header.Get("Cache-Control") != "no-cache" {
		t.Fatalf("manifest caching: %q", r.Header.Get("Cache-Control"))
	}
	var m struct {
		Name  string `json:"name"`
		Icons []struct{ Src, Purpose string }
	}
	if err := json.Unmarshal([]byte(body), &m); err != nil || m.Name != "Handyman" || len(m.Icons) != 3 {
		t.Fatalf("manifest: %v %q", err, body)
	}
	for _, ic := range m.Icons {
		r, png := get(t, s.URL+ic.Src)
		if r.StatusCode != 200 || !strings.HasPrefix(png, "\x89PNG") || r.Header.Get("Cache-Control") != pwaImmutable {
			t.Fatalf("icon %s: %d %q", ic.Src, r.StatusCode, r.Header.Get("Cache-Control"))
		}
	}
	if r, _ := get(t, s.URL+"/pwa/icon-192.png"); r.StatusCode != 200 || r.Header.Get("Cache-Control") != "no-cache" {
		t.Fatalf("bare icon: %d %q", r.StatusCode, r.Header.Get("Cache-Control"))
	}
	if r, _ := get(t, s.URL+"/pwa/nope.png"); r.StatusCode != 404 {
		t.Fatalf("unknown icon: %d", r.StatusCode)
	}
}

// The service worker lives at the root (its scope is the whole site) and is never cached
// for long, so a new one is picked up on the next visit.
func TestServiceWorkerAtRootNoCache(t *testing.T) {
	s := testServer(t)
	r, body := get(t, s.URL+"/sw.js")
	if r.StatusCode != 200 || body != "self.x = 1" {
		t.Fatalf("sw.js: %d %q", r.StatusCode, body)
	}
	if cc := r.Header.Get("Cache-Control"); cc != "no-cache" {
		t.Errorf("Cache-Control = %q", cc)
	}
	if ct := r.Header.Get("Content-Type"); !strings.Contains(ct, "javascript") {
		t.Errorf("Content-Type = %q", ct)
	}
}
