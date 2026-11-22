package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeDependencyTestFile(t *testing.T, file, s string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(s), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestPreviewDependencyKey(t *testing.T) {
	root := t.TempDir()
	manifest := filepath.Join(root, "package.json")
	lock := filepath.Join(root, "package-lock.json")
	userConfig := filepath.Join(t.TempDir(), ".npmrc")
	writeDependencyTestFile(t, manifest, `{"name":"my-blog","version":"1.0.0"}`)
	writeDependencyTestFile(t, lock, `{"lockfileVersion":3}`)
	key := func(repo, node, npm string) string { return previewDependencyKey(root, repo, node, npm, userConfig) }
	base := key("repo", "node24", "npm11")
	if base == "" || key("repo2", "node24", "npm11") == base || key("repo", "node25", "npm11") == base || key("repo", "node24", "npm12") == base {
		t.Fatal("cache key not scoped by repo and tools")
	}
	writeDependencyTestFile(t, filepath.Join(root, "posts", "draft.mdx"), "private draft")
	if key("repo", "node24", "npm11") != base {
		t.Fatal("a draft edit invalidated the dependency cache")
	}
	writeDependencyTestFile(t, lock, `{"lockfileVersion":2}`)
	changed := key("repo", "node24", "npm11")
	if changed == "" || changed == base {
		t.Fatal("changed lockfile reused the same cache")
	}
	writeDependencyTestFile(t, userConfig, "install-strategy=nested\n")
	if key("repo", "node24", "npm11") == changed {
		t.Fatal("modified npm config reused the same cache")
	}
	writeDependencyTestFile(t, lock, `{"packages":{"node_modules/local":{"resolved":"../local","link":true}}}`)
	if key("repo", "node24", "npm11") != "" {
		t.Fatal("local link must not be moved between snapshots")
	}
}

func TestPreviewDependencyLeaseAndRecovery(t *testing.T) {
	parent := t.TempDir()
	cache := filepath.Join(parent, "dependencies")
	key := strings.Repeat("0", 64)
	count := 0
	build := func(root string, ctx context.Context) func() {
		t.Helper()
		log := &buildJob{state: "running"}
		finish, err := preparePreviewDependencies(ctx, cache, root, key, func() error {
			count++
			writeDependencyTestFile(t, filepath.Join(root, "node_modules", ".package-lock.json"), "{}")
			return nil
		}, log)
		if err != nil {
			t.Fatal(err)
		}
		return finish
	}
	first := t.TempDir()
	writeDependencyTestFile(t, filepath.Join(cache, key, "incomplete"), "")
	finish := build(first, t.Context())
	if count != 1 {
		t.Fatal("missing fresh install for incomplete slot")
	}
	writeDependencyTestFile(t, filepath.Join(first, "node_modules", ".astro", "draft.json"), "private draft")
	finish()

	second := t.TempDir()
	ctx, cancel := context.WithCancel(t.Context())
	finish = build(second, ctx)
	if count != 1 || !readyDependencies(filepath.Join(second, "node_modules")) || readyDependencies(filepath.Join(cache, key)) {
		t.Fatal("the cached tree was not borrowed into the next snapshot")
	}
	if _, err := os.Stat(filepath.Join(second, "node_modules", ".astro")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("draft data store escaped its build")
	}
	cancel()
	finish()
	if readyDependencies(filepath.Join(cache, key)) {
		t.Fatal("cancelled build re-published its borrowed dependencies")
	}

	third := t.TempDir()
	build(third, t.Context())()
	if count != 2 || !readyDependencies(filepath.Join(cache, key)) {
		t.Fatal("cache was not repaired after cancellation")
	}
}
