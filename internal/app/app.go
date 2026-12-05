// Package app is the HTTP side of handyman: the embedded client, the levels, the PWA
// manifest and its code-drawn icons, and /version. The game runs in the browser.
package app

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"strings"
)

// Options configures the handler.
type Options struct {
	Version string // build sha, at /version
	Dev     string // serve the client from this directory (live edits) instead of Client
	Client  fs.FS  // the embedded client (web.FS)
}

// New returns the HTTP handler.
//
// Caching: the page (/ and /index.html) is never cached and loads its client from
// /b/<build>/..., where build is a hash over every client file. Those URLs change with
// every deploy that changes the client, so browsers and a CDN may keep them forever and
// a deploy never mixes old modules into a new page. The manifest is revalidated; icon
// URLs carry their content hash (see pwa.go).
func New(o Options) http.Handler {
	// Go's built-in table lacks .mp3; don't depend on the host's /etc/mime.types.
	mime.AddExtensionType(".mp3", "audio/mpeg")
	client := o.Client
	if o.Dev != "" {
		client = os.DirFS(o.Dev)
	}
	etags, build := hashClient(client)
	if o.Dev != "" {
		build = "dev" // files change under the same URLs: revalidate every time
		etags = nil   // and the startup hashes would go stale (304s for edited files)
	}
	static := withETags(http.FileServerFS(client), etags)
	icons := newIcons()
	music := hashMusic(client, o.Dev != "")
	index := func(w http.ResponseWriter, _ *http.Request) { serveIndex(w, client, build, icons, music) }
	mux := http.NewServeMux()
	mux.HandleFunc("/{$}", index)
	mux.HandleFunc("/index.html", index)
	mux.HandleFunc("/b/{build}/{path...}", func(w http.ResponseWriter, r *http.Request) {
		path := r.PathValue("path")
		if path == "" || path == "index.html" {
			index(w, r)
			return
		}
		switch {
		case build == "dev":
			w.Header().Set("Cache-Control", "no-cache")
		case r.PathValue("build") == build:
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		default:
			// An older page asking for its build's files (a deploy landed mid-load):
			// serve the current ones, but let nobody cache them.
			w.Header().Set("Cache-Control", "no-store")
		}
		r2 := r.Clone(r.Context())
		r2.URL.Path, r2.URL.RawPath = "/"+path, ""
		static.ServeHTTP(w, r2)
	})
	mux.Handle("/", noCache(static)) // anything linked directly
	mux.HandleFunc("/version", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Write([]byte(o.Version + "\n"))
	})
	icons.register(mux)
	return mux
}

func hashClient(fsys fs.FS) (map[string]string, string) {
	etags := map[string]string{}
	all := sha256.New()
	fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := fs.ReadFile(fsys, p)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(b)
		etags["/"+p] = `"` + hex.EncodeToString(sum[:8]) + `"`
		all.Write([]byte(p))
		all.Write(sum[:])
		return nil
	})
	return etags, hex.EncodeToString(all.Sum(nil)[:6])
}

// withETags sets each file's ETag, so the file server answers If-None-Match with a 304
// (embedded files have no modification times to go by).
func withETags(h http.Handler, etags map[string]string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if tag, ok := etags[r.URL.Path]; ok {
			w.Header().Set("ETag", tag)
		}
		h.ServeHTTP(w, r)
	})
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		h.ServeHTTP(w, r)
	})
}

// serveIndex serves the page with its build stamped in: a <base> under /b/<build>/
// (every URL in the client is relative, so the whole client follows), an hm-build meta,
// and the icons' versioned URLs.
// musicFiles: each track's content hash, for the page ({name: hash} JSON). The app keeps
// the tracks on the device and fetches one again only when its hash changes (see
// web/game/music.js). Hashes are empty in dev, where the files change in place.
// names: the tracks there are (the playlist), dev too. web/music holds no MP3s in the
// public source (the tracks are licensed for this game only): then the game has no music.
type musicFiles struct {
	hashes map[string]string
	json   string
	names  string // JSON list
}

func hashMusic(fsys fs.FS, dev bool) musicFiles {
	m := musicFiles{hashes: map[string]string{}, json: "{}", names: "[]"}
	entries, _ := fs.ReadDir(fsys, "music")
	names := []string{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".mp3") {
			continue
		}
		names = append(names, e.Name())
		if dev {
			continue
		}
		b, err := fs.ReadFile(fsys, "music/"+e.Name())
		if err != nil {
			continue
		}
		sum := sha256.Sum256(b)
		h := hex.EncodeToString(sum[:8])
		m.hashes[e.Name()] = h
	}
	if j, err := json.Marshal(m.hashes); err == nil {
		m.json = string(j)
	}
	if j, err := json.Marshal(names); err == nil {
		m.names = string(j)
	}
	return m
}

func serveIndex(w http.ResponseWriter, fsys fs.FS, build string, icons *icons, music musicFiles) {
	b, err := fs.ReadFile(fsys, "index.html")
	if err != nil {
		http.Error(w, "missing index.html", http.StatusInternalServerError)
		return
	}
	head := `<head>
  <base href="/b/` + build + `/">
  <meta name="hm-build" content="` + build + `">
  <meta name="hm-music" content='` + music.json + `'>
  <meta name="hm-tracks" content='` + music.names + `'>`
	b = bytes.Replace(b, []byte("<head>"), []byte(head), 1)
	b = icons.versionRefs(b)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(b)
}
