package main

import (
	"bytes"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBundledCoverPresets(t *testing.T) {
	s, err := newStudio(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	seen := map[string]bool{}
	for _, id := range []string{"01-violet-drift", "02-ember-cobalt", "03-rose-sky", "04-glacier-mint", "05-saffron-bloom", "06-blue-hour"} {
		t.Run(id, func(t *testing.T) {
			data, err := coverFiles.ReadFile(coverDir + "/" + id + ".svg")
			if err != nil {
				t.Fatal(err)
			}
			key := imageAssetKey(data, "svg")
			if seen[key] {
				t.Fatal("duplicate artwork")
			}
			seen[key] = true
			url, err := s.StoreCoverPreset(id)
			if err != nil || url != "/__studio_assets/"+key {
				t.Fatalf("store: %q, %v", url, err)
			}
			req := httptest.NewRequest(http.MethodGet, url, nil)
			res := httptest.NewRecorder()
			s.serveAsset(res, req, key)
			if res.Code != http.StatusOK || res.Header().Get("Content-Type") != "image/svg+xml" || !bytes.Equal(res.Body.Bytes(), data) {
				t.Fatalf("serve: %d %v", res.Code, res.Header())
			}
			build := BuildRequest{
				Base: strings.Repeat("a", 40), Slug: "example", Title: "Example", Target: "/posts/example/", Assets: []string{key},
				Files: map[string]string{"src/content/posts/example.mdx": "---\nstudioManaged: true\nstudioDraftId: example\ncover: /studio-media/" + key + "\n---\n"},
			}
			files, err := s.blobs(build, "edition")
			if err != nil || !bytes.Equal(files["public/studio-media/"+key], data) {
				t.Fatalf("package: %v", err)
			}
		})
	}
	for _, id := range []string{"../01-violet-drift", "01-violet-drift.svg", "99-unknown"} {
		if _, err := s.StoreCoverPreset(id); err == nil {
			t.Fatalf("accepted unknown preset: %s", id)
		}
	}
	custom := []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`)
	if _, err := s.StoreImage("data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString(custom)); err == nil {
		t.Fatal("accepted arbitrary SVG upload")
	}
	key := imageAssetKey(custom, "svg")
	if err := os.WriteFile(filepath.Join(s.home, "assets", key), custom, 0600); err != nil {
		t.Fatal(err)
	}
	res := httptest.NewRecorder()
	s.serveAsset(res, httptest.NewRequest(http.MethodGet, "/__studio_assets/"+key, nil), key)
	if res.Code != http.StatusNotFound || validSyncAsset(key, custom) {
		t.Fatal("accepted a non-bundled SVG despite a valid hash")
	}
	build := BuildRequest{Base: strings.Repeat("a", 40), Title: "Example", Target: "/", Assets: []string{key}, Files: map[string]string{manifestPath: `{"version":2}`}}
	if _, err := s.blobs(build, "edition"); err == nil {
		t.Fatal("packaged a non-bundled SVG")
	}
}
