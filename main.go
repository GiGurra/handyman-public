// Command handyman serves the Handyman puzzle game: one binary, the browser client
// embedded (web/), installable as a PWA. The game itself runs in the browser.
package main

import (
	"fmt"
	"log/slog"
	"net/http"
	"os"

	"github.com/GiGurra/boa/pkg/boa"
	"github.com/gigurra/handyman/internal/app"
	"github.com/gigurra/handyman/web"
	"github.com/spf13/cobra"
)

// version is set at build time: go build -ldflags "-X main.version=<sha>".
var version = "dev"

// Params is the command line (boa): long flags take two dashes, no one-letter flags; a
// flag beats its env var.
type Params struct {
	Addr string `descr:"listen address" default:":8080" env:"HANDYMAN_ADDR"`
	Dev  string `descr:"serve the client from this directory instead of the embedded copy (live edits)" optional:"true" env:"HANDYMAN_DEV"`
	// Export writes the site as static files instead of serving it (for GitHub Pages).
	Export string `descr:"write the whole site as static files into this directory, then exit (no server)" optional:"true"`
}

func parseParams(args []string) (p Params, ran bool, err error) {
	err = boa.CmdT[Params]{
		Use:         "handyman",
		Short:       "handyman: slice the plank, fill the hole",
		Args:        cobra.NoArgs,
		ParamEnrich: boa.ParamEnricherCombine(boa.ParamEnricherName, boa.ParamEnricherBool),
		RunFunc:     func(params *Params, _ *cobra.Command, _ []string) { p, ran = *params, true },
	}.RunArgsE(args)
	return p, ran, err
}

func main() {
	p, ran, err := parseParams(os.Args[1:])
	if err != nil {
		fmt.Fprintf(os.Stderr, "handyman: %v (see --help)\n", err)
		os.Exit(2)
	}
	if !ran {
		return // --help
	}
	if p.Export != "" {
		if err := app.Export(app.Options{Version: version, Client: web.FS}, p.Export); err != nil {
			fmt.Fprintf(os.Stderr, "handyman: %v\n", err)
			os.Exit(1)
		}
		slog.Info("handyman exported", "dir", p.Export, "version", version)
		return
	}
	h := app.New(app.Options{Version: version, Dev: p.Dev, Client: web.FS})
	slog.Info("handyman listening", "addr", p.Addr, "version", version, "dev", p.Dev)
	if err := http.ListenAndServe(p.Addr, h); err != nil {
		slog.Error("server stopped", "err", err)
		os.Exit(1)
	}
}
