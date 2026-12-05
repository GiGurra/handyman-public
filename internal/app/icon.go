package app

import (
	"image"
	"image/color"
	"math"
)

// drawIcon draws the app icon, in the game's own look: a herringbone parquet floor with a
// hole in it, one pine piece already fitted into the hole and a second one about to drop
// into the rest. Coordinates are in a unit square (0..1, y down).
//
// Maskable icons (Android crops them to a circle or squircle) fill the whole square and
// keep the art inside the central safe zone (radius 0.4); "any" icons are a rounded square.
func drawIcon(size int, maskable bool) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))

	// The art: a square hole, its lower-left half filled by a piece, the upper-right half
	// open, and that half's piece hovering above it, turned a little.
	art := 1.0
	if maskable {
		art = 0.84
	}
	at := func(x, y float64) vec { return vec{0.5 + (x-0.5)*art, 0.5 + (y-0.5)*art} }
	tl, tr, br, bl := at(0.17, 0.39), at(0.61, 0.39), at(0.61, 0.83), at(0.17, 0.83)
	hole := []vec{tl, tr, br, bl}
	fitted := []vec{tl, br, bl}
	floating := transform([]vec{tl, tr, br}, vec{0.17 * art, -0.2 * art}, 0.22)
	shadowOff := vec{0.022 * art, 0.04 * art}
	wallOff := vec{0.028 * art, 0.034 * art}

	const ss = 4 // supersampling per axis
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			var acc [4]float64
			for sy := 0; sy < ss; sy++ {
				for sx := 0; sx < ss; sx++ {
					p := vec{(float64(x) + (float64(sx)+0.5)/ss) / float64(size), (float64(y) + (float64(sy)+0.5)/ss) / float64(size)}
					if !maskable && !inRoundedSquare(p, 0.2) {
						continue
					}
					c := parquet(p)
					if sdPoly(hole, p) < 0 {
						c = earth(p)
						// The hole's walls: shadow along its top and left edges.
						if d := sdPoly(hole, p.sub(wallOff)); d > -0.012 {
							c = c.scale(0.55 + 0.45*smooth(-0.012, 0.012, -d))
						}
					}
					// A thin dark rim where floor meets hole.
					if d := math.Abs(sdPoly(hole, p)); d < 0.006 {
						c = c.scale(0.6)
					}
					if d := sdPoly(fitted, p); d < 0 {
						c = pine(p, 0, d)
					}
					// The hovering piece's soft shadow, then the piece.
					if d := sdPoly(floating, p.sub(shadowOff)); d < 0.03 {
						c = c.scale(1 - 0.55*(1-smooth(-0.02, 0.03, d)))
					}
					if d := sdPoly(floating, p); d < 0 {
						c = pine(p, 1, d).scale(1.06)
					}
					acc[0] += c[0]
					acc[1] += c[1]
					acc[2] += c[2]
					acc[3]++
				}
			}
			n := float64(ss * ss)
			if acc[3] == 0 {
				continue
			}
			img.SetNRGBA(x, y, color.NRGBA{
				R: clamp8(acc[0] / acc[3]), G: clamp8(acc[1] / acc[3]), B: clamp8(acc[2] / acc[3]),
				A: clamp8(255 * acc[3] / n),
			})
		}
	}
	return img
}

type vec struct{ x, y float64 }

func (a vec) sub(b vec) vec { return vec{a.x - b.x, a.y - b.y} }

type rgb [3]float64

func (c rgb) scale(k float64) rgb { return rgb{c[0] * k, c[1] * k, c[2] * k} }

func mix(a, b rgb, t float64) rgb {
	return rgb{a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t, a[2] + (b[2]-a[2])*t}
}

func smooth(e0, e1, x float64) float64 {
	t := math.Max(0, math.Min(1, (x-e0)/(e1-e0)))
	return t * t * (3 - 2*t)
}

func clamp8(v float64) uint8 { return uint8(math.Max(0, math.Min(255, math.Round(v)))) }

// hash01: a stable pseudo-random number in [0,1) for integer cell coordinates.
func hash01(a, b int) float64 {
	h := uint32(a)*374761393 + uint32(b)*668265263
	h = (h ^ (h >> 13)) * 1274126177
	return float64(h^(h>>16)) / 4294967296
}

// transform turns a polygon by angle (radians) about its centroid and moves it by d.
func transform(poly []vec, d vec, angle float64) []vec {
	var c vec
	for _, p := range poly {
		c.x += p.x / float64(len(poly))
		c.y += p.y / float64(len(poly))
	}
	s, co := math.Sin(angle), math.Cos(angle)
	out := make([]vec, len(poly))
	for i, p := range poly {
		q := p.sub(c)
		out[i] = vec{c.x + q.x*co - q.y*s + d.x, c.y + q.x*s + q.y*co + d.y}
	}
	return out
}

// sdPoly: signed distance from p to the polygon's outline, negative inside.
func sdPoly(poly []vec, p vec) float64 {
	d := math.Inf(1)
	in := false
	for i, j := 0, len(poly)-1; i < len(poly); j, i = i, i+1 {
		a, b := poly[i], poly[j]
		e, w := b.sub(a), p.sub(a)
		t := math.Max(0, math.Min(1, (w.x*e.x+w.y*e.y)/(e.x*e.x+e.y*e.y)))
		d = math.Min(d, math.Hypot(w.x-e.x*t, w.y-e.y*t))
		if (a.y > p.y) != (b.y > p.y) && p.x < (b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x {
			in = !in
		}
	}
	if in {
		return -d
	}
	return d
}

func inRoundedSquare(p vec, r float64) bool {
	cx := math.Max(r, math.Min(1-r, p.x))
	cy := math.Max(r, math.Min(1-r, p.y))
	return (p.x-cx)*(p.x-cx)+(p.y-cy)*(p.y-cy) <= r*r
}

// parquet: the floor, herringbone-like: columns of short boards, alternate columns
// slanting the other way, each board its own tone, dark seams between.
func parquet(p vec) rgb {
	const cw, bh = 0.125, 0.09 // column width, board height across its slant
	col := int(math.Floor(p.x / cw))
	lx := p.x - float64(col)*cw
	s := 1.0
	if col%2 != 0 {
		s = -1
		lx = cw - lx
	}
	v := p.y + s*0*lx + lx // slant at 45°, mirrored per column (lx mirrored above)
	v += float64(col%2) * bh * 0.5
	row := int(math.Floor(v / bh))
	fv := v/bh - float64(row)
	tone := hash01(col, row)
	c := mix(rgb{84, 52, 32}, rgb{132, 88, 54}, tone)
	// Grain along the board.
	g := math.Sin((fv*2.2 + math.Sin(lx*40+tone*9)*0.2) * math.Pi)
	c = c.scale(0.94 + 0.06*g)
	// Seams.
	if fv < 0.07 || lx < cw*0.04 {
		c = c.scale(0.55)
	}
	return c
}

// earth: the bottom of the hole, dark and speckled.
func earth(p vec) rgb {
	n := hash01(int(p.x*180), int(p.y*180))
	return mix(rgb{38, 28, 22}, rgb{58, 44, 34}, n*n)
}

// pine: a light plank with wavy grain; d is the signed distance to the piece's edge
// (negative inside), for a lighter rim on top and a darker one below.
func pine(p vec, seed float64, d float64) rgb {
	w := math.Sin((p.y*70 + math.Sin(p.x*11+seed*3)*1.6 + math.Sin(p.x*29+p.y*7)*0.3) * 1.0)
	k := 0.5 + 0.5*w
	c := mix(rgb{240, 204, 148}, rgb{196, 140, 80}, k*k*0.8)
	if d > -0.008 {
		c = c.scale(0.8)
	}
	return c
}
