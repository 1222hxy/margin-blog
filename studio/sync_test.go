package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSyncFetchAndApplyNeverTouchWorktree(t *testing.T) {
	repo := t.TempDir()
	git := func(args ...string) string {
		t.Helper()
		v, e := gitOutput(t.Context(), repo, args...)
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	git("init", "-q", "-b", "main")
	git("config", "user.name", "Fixture")
	git("config", "user.email", "fixture@example.invalid")
	writeDependencyTestFile(t, filepath.Join(repo, "astro.config.mjs"), "export default {}")
	writeDependencyTestFile(t, filepath.Join(repo, "shared/site-map.ts"), "export const version = 1")
	writeDependencyTestFile(t, filepath.Join(repo, manifestPath), `{"version":2,"defaults":{}}`)
	cover, e := coverFiles.ReadFile(coverDir + "/" + "01-violet-drift.svg")
	if e != nil {
		t.Fatal(e)
	}
	key := imageAssetKey(cover, "svg")
	writeDependencyTestFile(t, filepath.Join(repo, "public", "studio-media", key), string(cover))
	git("add", ".")
	git("commit", "-qm", "base")
	// Local repository transport avoids any network, credentials, PRs, or CI.
	remote := t.TempDir()
	if _, e := gitOutput(t.Context(), repo, "clone", "--bare", repo, remote); e != nil {
		t.Fatal(e)
	}
	git("remote", "add", "origin", remote)
	s, e := newStudio(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	if e = s.SaveSettings(Settings{Repo: repo, ProductionURL: "https://example.invalid"}, "", false); e != nil {
		t.Fatal(e)
	}
	private := `{"id":"private","blocks":[],"title":"private"}`
	if e = s.SaveDraft(private); e != nil {
		t.Fatal(e)
	}
	writeDependencyTestFile(t, filepath.Join(repo, manifestPath), `{"version":2,"defaults":{"article":"yhklab"}}`)
	before := git("status", "--porcelain")
	head := git("rev-parse", "HEAD")
	snapshot, e := s.SyncSnapshot()
	if e != nil {
		t.Fatal(e)
	}
	if snapshot.LocalFiles[manifestPath] == nil || *snapshot.LocalFiles[manifestPath] == *snapshot.RemoteFiles[manifestPath] {
		t.Fatal("working changes missing")
	}
	req := SyncApply{Revision: snapshot.Revision, Remote: snapshot.Remote, Workspace: json.RawMessage(`{"theme":"dark"}`), Drafts: []json.RawMessage{json.RawMessage(`{"id":"restored","blocks":[],"title":"remote","cover":"/studio-media/` + key + `"}`)}}
	raw, _ := json.Marshal(req)
	if e = s.ApplySync(string(raw)); e != nil {
		t.Fatal(e)
	}
	if head != git("rev-parse", "HEAD") || before != git("status", "--porcelain") {
		t.Fatal("sync changed worktree or HEAD")
	}
	drafts, _ := s.ListDrafts()
	if len(drafts) != 2 {
		t.Fatal("private draft overwritten")
	}
	if saved, err := os.ReadFile(filepath.Join(s.home, "assets", key)); err != nil || string(saved) != string(cover) {
		t.Fatalf("restore preset cover: %v", err)
	}
	found := false
	for _, draft := range drafts {
		found = found || strings.Contains(string(draft), "\"cover\":\"/__studio_assets/"+key+"\"")
	}
	if !found {
		t.Fatal("restored draft does not reference its local cover")
	}
	if e = s.ApplySync(string(raw)); e == nil {
		t.Fatal("stale result reused")
	}
	snapshot, e = s.SyncSnapshot()
	if e != nil {
		t.Fatal(e)
	}
	req.Revision = snapshot.Revision
	if e = s.SaveDraft(`{"id":"private","blocks":[],"title":"new edit"}`); e != nil {
		t.Fatal(e)
	}
	raw, _ = json.Marshal(req)
	if e = s.ApplySync(string(raw)); e == nil || !strings.Contains(e.Error(), "新的编辑") {
		t.Fatalf("lost-edit protection: %v", e)
	}
}
func TestSiteWideSnapshotsAndProtectedDeletion(t *testing.T) {
	s, e := newStudio(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	req := BuildRequest{Base: strings.Repeat("a", 40), Title: "Update site", Target: "/", Files: map[string]string{manifestPath: `{"version":2}`, "src/studio-documents/one.json": `{"version":1,"id":"one","blocks":[]}`}}
	if _, e = s.blobs(req, "id"); e != nil {
		t.Fatal(e)
	}
	req.Target = "/../secret/"
	if _, e = s.blobs(req, "id"); e == nil {
		t.Fatal("accepted traversal")
	}
	req.Target = "/"
	req.Deleted = []string{"astro.config.mjs"}
	if _, e = s.blobs(req, "id"); e == nil {
		t.Fatal("deleted code")
	}
	root := t.TempDir()
	p := "src/content/posts/old.mdx"
	writeDependencyTestFile(t, filepath.Join(root, p), "---\ntitle: Old\n---\nOld")
	if e = materialize(root, map[string][]byte{p: nil}); e == nil {
		t.Fatal("deleted unmanaged content")
	}
	writeDependencyTestFile(t, filepath.Join(root, p), "---\nstudioManaged: true\nstudioDraftId: old\n---\nOld")
	if e = materialize(root, map[string][]byte{p: nil}); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(filepath.Join(root, p)); !os.IsNotExist(e) {
		t.Fatal("managed deletion not applied")
	}
}
