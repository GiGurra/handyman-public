package app

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"image/png"
	"net/http"
	"strings"
	"sync"
	"time"
)

// The game as an installable web app: index.html links /manifest.webmanifest, the
// manifest names the icons, and the service worker (web/sw.js) keeps it playable offline.
//
// The icons are drawn here in code at startup (no image files). Their URLs carry
// each icon's content hash (/pwa/v-<hash>/<file>) and are cached for good; the
// manifest naming the current URLs is no-cache, so a changed icon reaches an
// installed app at the browser's next manifest check. A bare /pwa/<file> keeps
// working, revalidated each time.

const (
	pwaPrefix     = "/pwa/"
	pwaImmutable  = "public, max-age=31536000, immutable"
	pwaBackground = "#1b2326"
	pwaTheme      = "#1b2326"
)

type icons struct {
	files    map[string][]byte // file name -> PNG
	hash     map[string]string
	manifest []byte
}

// newIcons draws the icons once per process.
var newIcons = sync.OnceValue(drawIcons)

func drawIcons() *icons {
	ic := &icons{files: map[string][]byte{}, hash: map[string]string{}}
	add := func(name string, size int, maskable bool) {
		var buf bytes.Buffer
		if err := png.Encode(&buf, drawIcon(size, maskable)); err != nil {
			panic(err)
		}
		ic.files[name] = buf.Bytes()
		sum := sha256.Sum256(buf.Bytes())
		ic.hash[name] = hex.EncodeToString(sum[:])[:16]
	}
	add("icon-192.png", 192, false)
	add("icon-512.png", 512, false)
	add("icon-maskable-512.png", 512, true)
	add("apple-touch-icon.png", 180, true)
	add("favicon-32.png", 32, false)
	type mIcon struct {
		Src     string `json:"src"`
		Sizes   string `json:"sizes"`
		Type    string `json:"type"`
		Purpose string `json:"purpose,omitempty"`
	}
	icon := func(file, sizes, purpose string) mIcon {
		return mIcon{Src: ic.url(file), Sizes: sizes, Type: "image/png", Purpose: purpose}
	}
	body, err := json.MarshalIndent(map[string]any{
		"id":               "/",
		"name":             "Handyman",
		"short_name":       "Handyman",
		"description":      "Slice the plank, fit the pieces, fix the hole in the floor.",
		"start_url":        "/",
		"scope":            "/",
		"display":          "standalone",
		"orientation":      "any",
		"background_color": pwaBackground,
		"theme_color":      pwaTheme,
		"icons": []mIcon{
			icon("icon-192.png", "192x192", "any"),
			icon("icon-512.png", "512x512", "any"),
			icon("icon-maskable-512.png", "512x512", "maskable"),
		},
	}, "", "  ")
	if err != nil {
		panic(err)
	}
	ic.manifest = body
	return ic
}

func (ic *icons) url(file string) string { return pwaPrefix + "v-" + ic.hash[file] + "/" + file }

// versionRefs rewrites a page's quoted "/pwa/<file>" references to versioned URLs.
func (ic *icons) versionRefs(html []byte) []byte {
	for name := range ic.files {
		html = bytes.ReplaceAll(html, []byte(`"`+pwaPrefix+name+`"`), []byte(`"`+ic.url(name)+`"`))
	}
	return html
}

func (ic *icons) register(mux *http.ServeMux) {
	mux.HandleFunc("GET /manifest.webmanifest", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/manifest+json")
		w.Header().Set("Cache-Control", "no-cache")
		w.Write(ic.manifest)
	})
	serve := func(w http.ResponseWriter, r *http.Request) {
		file, version := r.PathValue("file"), r.PathValue("version")
		data, ok := ic.files[file]
		if !ok || strings.ContainsAny(file, `/\`) || (version != "" && !strings.HasPrefix(version, "v-")) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("ETag", `"`+ic.hash[file]+`"`)
		if version == "v-"+ic.hash[file] {
			w.Header().Set("Cache-Control", pwaImmutable)
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
	}
	mux.HandleFunc("GET /pwa/{file}", serve)
	mux.HandleFunc("GET /pwa/{version}/{file}", serve)
}
