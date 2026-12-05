// Package web embeds the browser client served by the Go binary.
package web

import "embed"

//go:embed index.html style.css sw.js game third_party levels music
var FS embed.FS
