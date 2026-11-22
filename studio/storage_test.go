package main

import (
	"database/sql"
	"io"
	"net/http"
	"net/http/cookiejar"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrivateDraftRevisions(t *testing.T) {
	s, e := newStudio(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	first := `{"id":"draft-a","title":"一","blocks":[]}`
	second := `{"id":"draft-a","title":"二","blocks":[{"type":"paragraph"}]}`
	for _, d := range []string{first, first, second} {
		if e = s.SaveDraft(d); e != nil {
			t.Fatal(e)
		}
	}
	drafts, e := s.ListDrafts()
	if e != nil || len(drafts) != 1 || string(drafts[0]) != second {
		t.Fatalf("drafts: %s, %v", drafts, e)
	}
	revisions, e := s.DraftHistory("draft-a")
	if e != nil || len(revisions) != 2 || string(revisions[1]) != first {
		t.Fatalf("revisions: %s, %v", revisions, e)
	}
	if _, e = s.release("draft-a"); e != sql.ErrNoRows {
		t.Fatalf("unexpected release: %s", e)
	}
	if e = s.DeleteDraft("draft-a"); e != nil {
		t.Fatalf("delete draft failed: %v", e)
	}
	drafts, e = s.ListDrafts()
	if e != nil || len(drafts) != 0 {
		t.Fatalf("drafts after delete: %s, %v", drafts, e)
	}
	revisions, e = s.DraftHistory("draft-a")
	if e != nil || len(revisions) != 0 {
		t.Fatalf("revisions after delete: %s, %v", revisions, e)
	}
	if e = s.DeleteDraft("../bad"); e == nil {
		t.Fatal("expected invalid draft id error")
	}
}
func TestPublicationAllowlistAndOwnership(t *testing.T) {
	s, e := newStudio(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	path := "src/content/posts/example.mdx"
	post := func(id string) string { return "---\nstudioManaged: true\nstudioDraftId: " + id + "\n---\n\n# Article" }
	req := BuildRequest{Base: strings.Repeat("a", 40), Slug: "example", Title: "Example", Target: "/posts/example/", Files: map[string]string{path: post("draft-a")}}
	files, e := s.blobs(req, "test-edition")
	if e != nil {
		t.Fatal(e)
	}
	dir := t.TempDir()
	if e = materialize(dir, files); e != nil {
		t.Fatal(e)
	}
	req.Files[path] = post("draft-b")
	different, e := s.blobs(req, "test-edition")
	if e != nil {
		t.Fatal(e)
	}
	if e = materialize(dir, different); e == nil {
		t.Fatal("second draft should not overwrite the first")
	}
	if raw, e := os.ReadFile(filepath.Join(dir, filepath.FromSlash(path))); e != nil || string(raw) != post("draft-a") {
		t.Fatalf("published text changed: %s / %v", raw, e)
	}
	req.Files[".github/workflows/publish.yml"] = "not allowed"
	if _, e = s.blobs(req, "test-edition"); e == nil {
		t.Fatal("workflow path accepted")
	}
	for _, p := range []string{"../escape", "folder/../../escape", "c:/escape", "folder\\escape", "/escape"} {
		if _, e = pathInside(dir, p); e == nil {
			t.Fatalf("escaped path accepted: %s", p)
		}
	}
}

func TestPrivateStaticPreviewRequiresCapability(t *testing.T) {
	root := t.TempDir()
	if err := materialize(root, map[string][]byte{"posts/example/index.html": []byte("example preview")}); err != nil {
		t.Fatal(err)
	}
	server, err := servePreview("abc123", root)
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	origin := "http://" + server.Addr
	const route = "/posts/example/"
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Jar: jar}
	fetch := func(path string, status int) string {
		t.Helper()
		r, err := client.Get(origin + path)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		if r.StatusCode != status {
			t.Fatalf("%s status = %d; want %d", path, r.StatusCode, status)
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Fatal(err)
		}
		return string(body)
	}
	fetch(route, http.StatusNotFound)
	fetch("/other"+route, http.StatusNotFound)
	if got := fetch("/abc123"+route, http.StatusOK); got != "example preview" {
		t.Fatalf("unexpected body: %q", got)
	}
	fetch("/../outside.txt", http.StatusNotFound)
}
