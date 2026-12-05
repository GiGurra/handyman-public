package app

import (
	"image/color"
	"image/png"
	"os"
	"testing"
)

func TestDumpIcons(t *testing.T) {
	dir := os.Getenv("ICON_DUMP")
	if dir == "" {
		t.Skip()
	}
	for _, c := range []struct {
		name string
		size int
		mask bool
	}{{"any", 512, false}, {"mask", 512, true}, {"small", 48, true}} {
		f, _ := os.Create(dir + "/" + c.name + ".png")
		img := drawIcon(c.size, c.mask)
		if c.mask { // as Android shows it: cropped to a circle, on a light launcher
			for y := 0; y < c.size; y++ {
				for x := 0; x < c.size; x++ {
					dx, dy := float64(x)+0.5-float64(c.size)/2, float64(y)+0.5-float64(c.size)/2
					if dx*dx+dy*dy > float64(c.size*c.size)/4 {
						img.Set(x, y, color.NRGBA{235, 235, 240, 255})
					}
				}
			}
		}
		png.Encode(f, img)
		f.Close()
	}
}
