package main

import (
	"encoding/json"
	"os"
	"strconv"
	"strings"
	"testing"
)

func TestCoverGeneratorBrowserParityAndStorage(t *testing.T) {
	data, err := os.ReadFile("testdata/cover-generator.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Options LegacyCoverOptions `json:"options"`
		SHA     string             `json:"sha"`
	}
	if err = json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	s, err := newStudio(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	for _, c := range cases {
		svg, err := generateLegacyCover(c.Options)
		if err != nil {
			t.Fatal(err)
		}
		key := c.SHA + ".svg"
		if imageAssetKey([]byte(svg), "svg") != key {
			t.Fatalf("browser/native mismatch: %+v", c.Options)
		}
		if !isTrustedCoverAsset(key, []byte(svg)) || !validSyncAsset(key, []byte(svg)) {
			t.Fatal("generated cover cannot be served or synced")
		}
		url, err := s.storeImageAsset([]byte(svg), "svg")
		if err != nil || url != "/__studio_assets/"+key {
			t.Fatalf("save: %s %v", url, err)
		}
		req := BuildRequest{Base: strings.Repeat("a", 40), Title: "Cover", Target: "/", Assets: []string{key}, Files: map[string]string{manifestPath: `{"version":2}`}}
		blobs, err := s.blobs(req, "edition")
		if err != nil || string(blobs["public/studio-media/"+key]) != svg {
			t.Fatalf("publish: %v", err)
		}
		tampered := []byte(strings.Replace(svg, "</svg>", "<script>alert(1)</script></svg>", 1))
		if isTrustedCoverAsset(imageAssetKey(tampered, "svg"), tampered) {
			t.Fatal("accepted altered generator output")
		}
	}
	for _, o := range []LegacyCoverOptions{{Palette: 6}, {Seed: -1}, {Seed: 2147483648}, {Flow: 101}, {Softness: -1}, {Grain: 101}} {
		if _, err := generateLegacyCover(o); err == nil {
			t.Fatalf("invalid input accepted: %+v", o)
		}
	}
}

func TestSeedOnlyCoverGeneratorBrowserParityAndStorage(t *testing.T) {
	for _, version := range []int{2, 3} {
		t.Run(strconv.Itoa(version), func(t *testing.T) { testSeededCoverVersion(t, version) })
	}
}
func testSeededCoverVersion(t *testing.T, version int) {
	data, err := os.ReadFile("testdata/cover-generator-v" + strconv.Itoa(version) + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Options CoverOptions `json:"options"`
		SHA     string       `json:"sha"`
	}
	if err = json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	s, err := newStudio(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	for _, c := range cases {
		if version == 2 {
			c.Options.Version = 2
		}
		svg, err := generateCover(c.Options)
		if err != nil {
			t.Fatal(err)
		}
		key := c.SHA + ".svg"
		if imageAssetKey([]byte(svg), "svg") != key {
			t.Fatalf("browser/native mismatch: %+v", c.Options)
		}
		if !isTrustedCoverAsset(key, []byte(svg)) || !validSyncAsset(key, []byte(svg)) {
			t.Fatal("generated cover cannot be served or synced")
		}
		url, err := s.StoreGeneratedCover(c.Options)
		if err != nil || url != "/__studio_assets/"+key {
			t.Fatalf("save: %s %v", url, err)
		}
		req := BuildRequest{Base: strings.Repeat("a", 40), Title: "Cover", Target: "/", Assets: []string{key}, Files: map[string]string{manifestPath: `{"version":2}`}}
		blobs, err := s.blobs(req, "edition")
		if err != nil || string(blobs["public/studio-media/"+key]) != svg {
			t.Fatalf("publish: %v", err)
		}
		tampered := []byte(strings.Replace(svg, "</svg>", "<script>alert(1)</script></svg>", 1))
		if isTrustedCoverAsset(imageAssetKey(tampered, "svg"), tampered) {
			t.Fatal("accepted altered generator output")
		}
	}
	for _, o := range []CoverOptions{{Seed: -1}, {Seed: 2147483648}} {
		if _, err := generateCover(o); err == nil {
			t.Fatalf("invalid input accepted: %+v", o)
		}
	}
}
