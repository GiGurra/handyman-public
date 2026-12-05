# Handyman

[![Play Handyman](https://img.shields.io/badge/%E2%96%B6%20Play%20Handyman-handyman.gigurra.se-c8852f?style=for-the-badge)](https://handyman.gigurra.se)

A puzzle game for the browser: there's a hole in the floor and a plank beside it. Saw the plank
into pieces, then move, turn and snap them into place to fix the floor, in as few cuts as you can.

- 98 procedurally generated floors in 8 chapters after a short tutorial, ordered by difficulty,
  with stars for matching par
- a daily floor (the same for everyone, worked out on your device from the date), random floors,
  "Shift" runs of 8 generated floors, and a floor maker whose floors share as links
- installable as an app (PWA) and playable offline
- no accounts and no server-side data: your progress stays in your browser
  (Settings → Move your progress copies it to another device or site)

> [!NOTE]
> **This repo is a code-only mirror.** The game is developed in a private repository; each commit
> here is a snapshot of its source code, published automatically. Licensed material (the game's
> music and its licence papers) lives only in the private repository and is not part of this
> source or its MIT licence. The hosted game gets the music at deploy time (see [Music](#music)),
> so a build from here plays without music.

Made by Johan Kjölhede and Gabriel Klappenbach, who first designed and built it together, with
Claude Opus 5.5 rebuilding it for the web.

## Installing it as an app

It plays in the browser, free and with no sign-up, and installs like an app:

- **Android:** Chrome offers *Install* (or ⋮ → *Add to Home screen*)
- **iPhone / iPad:** Safari's Share → *Add to Home Screen*
- **Desktop:** the install icon in Chrome's or Edge's address bar

Once installed it plays offline too.

## Running it

[![ci](https://github.com/GiGurra/handyman-public/actions/workflows/ci.yml/badge.svg)](https://github.com/GiGurra/handyman-public/actions/workflows/ci.yml)

Needs Go (see `go.mod`) and, for the tests, Node.

```sh
make run     # http://127.0.0.1:8080, serving web/ from disk (live edits)
make test    # go vet, Go tests and the client's node tests
make build   # one self-contained binary: ./handyman --addr :8080
./handyman --export dist   # or: the whole site as static files, for any static host
```

The game is one Go binary serving an embedded client: plain ES modules, Preact + htm, WebGL2 for
the floor, Web Audio for the sound. Graphics and sound effects are generated in code.

## Music

The hosted game's music is licensed for that game only and isn't part of this source, so a build
from here has no music (its controls are hidden). The site at handyman.gigurra.se is built from
this repo by `.github/workflows/pages.yml`, which adds the music from a private repo. Put MP3s you have the rights to in `web/music/`
to get a playlist; see `web/music/README.md`.

## Licence

The code is MIT licensed (see `LICENSE`). The hosted game's music is not part of it.

## About this repository

This is a public snapshot of the game's source, published from a private repository; each
commit here is one snapshot. Changes are made there, so pull requests here can't be merged
as they are, but issues and suggestions are welcome.
