package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"

	"github.com/gigurra/handyman/web"
)

// licensedTracks: the MP3s in web/music. None in a build from the public source (the
// tracks are licensed for the hosted game only): then the music tests have nothing to check.
func licensedTracks(t *testing.T) []string {
	entries, _ := fs.ReadDir(web.FS, "music")
	var names []string
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".mp3") {
			names = append(names, e.Name())
		}
	}
	if len(names) == 0 {
		t.Skip("no music in this build (public source)")
	}
	return names
}

// TestMusicEmbeddedAndServed: the playlist tracks are in the binary and stream as
// audio/mpeg, with range requests (what an <audio> element seeks/streams with).
func TestMusicEmbeddedAndServed(t *testing.T) {
	names := licensedTracks(t)
	s := httptest.NewServer(New(Options{Version: "v", Client: web.FS}))
	t.Cleanup(s.Close)
	for _, name := range names {
		req, _ := http.NewRequest("GET", s.URL+"/b/any/music/"+name, nil)
		req.Header.Set("Range", "bytes=0-1023")
		r, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(r.Body)
		r.Body.Close()
		if r.StatusCode != http.StatusPartialContent || len(b) != 1024 {
			t.Errorf("%s: status %d, %d bytes", name, r.StatusCode, len(b))
		}
		if ct := r.Header.Get("Content-Type"); ct != "audio/mpeg" {
			t.Errorf("%s: Content-Type %q", name, ct)
		}
	}
}

// TestIndexCarriesMusicHashes: the page gets each track's content hash, so the app keeps
// the tracks on the device and fetches one again only when its file changes.
func TestIndexCarriesMusicHashes(t *testing.T) {
	s := httptest.NewServer(New(Options{Version: "v", Client: web.FS}))
	t.Cleanup(s.Close)
	r, err := http.Get(s.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(r.Body)
	r.Body.Close()
	m := regexp.MustCompile(`<meta name="hm-music" content='([^']*)'>`).FindSubmatch(b)
	if m == nil {
		t.Fatal("no hm-music meta")
	}
	var hashes map[string]string
	if err := json.Unmarshal(m[1], &hashes); err != nil {
		t.Fatal(err)
	}
	for _, name := range licensedTracks(t) {
		f, _ := fs.ReadFile(web.FS, "music/"+name)
		sum := sha256.Sum256(f)
		if hashes[name] != hex.EncodeToString(sum[:8]) {
			t.Errorf("%s: hash %q", name, hashes[name])
		}
	}
}

// TestIndexListsTracks: the page names the tracks this build has (the playlist), and an
// empty list when there are none.
func TestIndexListsTracks(t *testing.T) {
	for _, dev := range []bool{false, true} {
		m := hashMusic(web.FS, dev)
		var names []string
		if err := json.Unmarshal([]byte(m.names), &names); err != nil {
			t.Fatal(err)
		}
		entries, _ := fs.ReadDir(web.FS, "music")
		want := 0
		for _, e := range entries {
			if strings.HasSuffix(e.Name(), ".mp3") {
				want++
			}
		}
		if len(names) != want {
			t.Errorf("dev=%v: %d tracks listed, %d in web/music", dev, len(names), want)
		}
	}
}
