package main

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestPendingRulesFollowCodeOnlyAncestor(t *testing.T) {
	repo := t.TempDir()
	run := func(args ...string) string {
		t.Helper()
		out, err := gitOutput(t.Context(), repo, args...)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	run("init", "-q")
	run("config", "user.name", "Studio fixture")
	run("config", "user.email", "studio@example.invalid")
	writeDependencyTestFile(t, filepath.Join(repo, "astro.config.mjs"), "export default {}")
	manifest := filepath.Join(repo, filepath.FromSlash(manifestPath))
	writeDependencyTestFile(t, manifest, `{"version":1,"defaults":{"article":"yhklab"}}`)
	run("add", manifestPath)
	run("commit", "-qm", "earlier baseline")
	base := run("rev-parse", "HEAD")
	s, err := newStudio(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	if err := s.SaveSettings(Settings{Repo: repo, ProductionURL: "https://example.invalid"}, "", false); err != nil {
		t.Fatal(err)
	}
	workspace, err := json.Marshal(map[string]any{"base": base, "routing": map[string]any{"defaults": map[string]string{"list": "openai"}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SaveWorkspace(string(workspace)); err != nil {
		t.Fatal(err)
	}
	run("commit", "--allow-empty", "-qm", "code-only update")
	if site, err := s.Site(); err != nil || site.CompatibleWorkspaceBase != base || site.Base == base {
		t.Fatalf("expected old pending rules to remain usable: %+v, %v", site, err)
	}
	writeDependencyTestFile(t, manifest, `{"version":1,"defaults":{"article":"openai"}}`)
	run("commit", "-qam", "routing change")
	if site, err := s.Site(); err != nil || site.CompatibleWorkspaceBase != "" {
		t.Fatalf("must not silently apply pending rules across a different routing manifest: %+v, %v", site, err)
	}
}
