package main

import "testing"

func TestParamsDefaultsAndFlags(t *testing.T) {
	p, ran, err := parseParams(nil)
	if err != nil || !ran || p.Addr != ":8080" || p.Dev != "" {
		t.Fatalf("defaults: %+v ran=%v err=%v", p, ran, err)
	}
	t.Setenv("HANDYMAN_ADDR", "127.0.0.1:9999")
	if p, _, _ = parseParams(nil); p.Addr != "127.0.0.1:9999" {
		t.Fatalf("env: %q", p.Addr)
	}
	if p, _, _ = parseParams([]string{"--addr", ":1234", "--dev", "web"}); p.Addr != ":1234" || p.Dev != "web" {
		t.Fatalf("flags: %+v", p)
	}
}
