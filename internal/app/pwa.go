package app

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"
)

// The game as an installable web app (like the tclaude dashboard): index.html links
// /manifest.webmanifest, the manifest names the icons. No service worker (yet).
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

// drawIcon draws the app icon: a wooden plank sliced in two on a dark floor, the
// cut glowing. Coordinates are in a unit square (0..1, y down); maskable icons keep
// the art inside the central safe zone and fill the whole square.
func drawIcon(size int, maskable bool) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	type pt struct{ x, y float64 }
	inside := func(poly []pt, p pt) bool {
		in := false
		for i, j := 0, len(poly)-1; i < len(poly); j, i = i, i+1 {
			a, b := poly[i], poly[j]
			if (a.y > p.y) != (b.y > p.y) && p.x < (b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x {
				in = !in
			}
		}
		return in
	}
	scale, off := 0.78, 0.11
	if maskable {
		scale, off = 0.6, 0.2
	}
	tf := func(ps ...pt) []pt {
		out := make([]pt, len(ps))
		for i, p := range ps {
			out[i] = pt{off + p.x*scale, off + p.y*scale}
		}
		return out
	}
	// The plank (a square) cut along a diagonal-ish line into two pieces, slid apart.
	g := 0.035
	pieceA := tf(pt{0.05, 0.12}, pt{0.95 - g, 0.12}, pt{0.05, 0.88 - g})
	pieceB := tf(pt{0.95 + g*0.2, 0.12 + g*1.2}, pt{0.95 + g*0.2, 0.88 + g*0.2}, pt{0.05 + g*1.2, 0.88 + g*0.2})
	cutA, cutB := tf(pt{0.95, 0.12})[0], tf(pt{0.05, 0.88})[0]
	bg := [3]float64{0x1b, 0x23, 0x26}
	rounded := func(p pt) bool { // rounded-square background for "any" icons
		if maskable {
			return true
		}
		r := 0.18
		cx := math.Max(r, math.Min(1-r, p.x))
		cy := math.Max(r, math.Min(1-r, p.y))
		return (p.x-cx)*(p.x-cx)+(p.y-cy)*(p.y-cy) <= r*r
	}
	wood := func(p pt, tint float64) [3]float64 {
		// Grain: wavy stripes along x, a few knots of darker tone.
		v := math.Sin((p.y*38 + math.Sin(p.x*9)*1.4 + math.Sin(p.x*23+p.y*5)*0.35) * 1.0)
		k := 0.5 + 0.5*v
		base := [3]float64{214, 160, 96}
		dark := [3]float64{160, 104, 56}
		var c [3]float64
		for i := range c {
			c[i] = (base[i]*(1-k*0.45) + dark[i]*k*0.45) * tint
		}
		return c
	}
	const ss = 4 // supersampling per axis
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			var acc [4]float64
			for sy := 0; sy < ss; sy++ {
				for sx := 0; sx < ss; sx++ {
					p := pt{(float64(x) + (float64(sx)+0.5)/ss) / float64(size), (float64(y) + (float64(sy)+0.5)/ss) / float64(size)}
					if !rounded(p) {
						continue
					}
					c := bg
					// Faint floor boards.
					if math.Mod(p.y*6, 1) < 0.04 {
						c = [3]float64{bg[0] * 0.8, bg[1] * 0.8, bg[2] * 0.8}
					}
					// Glow along the cut.
					dx, dy := cutB.x-cutA.x, cutB.y-cutA.y
					t := math.Max(0, math.Min(1, ((p.x-cutA.x)*dx+(p.y-cutA.y)*dy)/(dx*dx+dy*dy)))
					d := math.Hypot(p.x-(cutA.x+t*dx), p.y-(cutA.y+t*dy))
					glow := math.Exp(-d * d / 0.0012)
					for i, gc := range [3]float64{255, 214, 120} {
						c[i] = c[i]*(1-glow*0.8) + gc*glow*0.8
					}
					switch {
					case inside(pieceA, p):
						c = wood(p, 1.0)
					case inside(pieceB, p):
						c = wood(pt{p.x + 0.3, p.y}, 0.93)
					}
					acc[0] += c[0]
					acc[1] += c[1]
					acc[2] += c[2]
					acc[3] += 255
				}
			}
			n := float64(ss * ss)
			a := acc[3] / n
			if a == 0 {
				continue
			}
			cov := acc[3] / 255 // colour sums cover only the samples inside the background
			img.SetNRGBA(x, y, color.NRGBA{uint8(acc[0] / cov), uint8(acc[1] / cov), uint8(acc[2] / cov), uint8(a)})
		}
	}
	return img
}
