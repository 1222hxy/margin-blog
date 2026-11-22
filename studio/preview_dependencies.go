package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

var (
	toolVerOnce sync.Once
	cachedNode  string
	cachedNpm   string
)

const previewDependencySlots = 2

var dependencyHash = regexp.MustCompile(`^[a-f0-9]{64}$`)
var localDependency = regexp.MustCompile(`"link"\s*:\s*true|"(?:file|link|workspace):`)

// A dependency cache is only for registry-style, relocatable node_modules trees.
// A workspace or file: link may refer back to a specific snapshot directory.
func previewDependencyKey(root, repo, nodeVersion, npmVersion, userNpmrc string) string {
	manifest, err := os.ReadFile(filepath.Join(root, "package.json"))
	if err != nil || localDependency.Match(manifest) {
		return ""
	}
	var pkg struct{ Workspaces json.RawMessage }
	if json.Unmarshal(manifest, &pkg) != nil || len(pkg.Workspaces) != 0 {
		return ""
	}
	lockName := "npm-shrinkwrap.json"
	lock, err := os.ReadFile(filepath.Join(root, lockName))
	if errors.Is(err, os.ErrNotExist) {
		lockName = "package-lock.json"
		lock, err = os.ReadFile(filepath.Join(root, lockName))
	}
	if err != nil || localDependency.Match(lock) {
		return ""
	}
	key := sha256.New()
	appendField := func(field []byte) {
		// Length-prefix the fields: file contents can include any delimiter.
		fmt.Fprintf(key, "%d:", len(field))
		key.Write(field)
	}
	for _, field := range []string{"preview-deps-v1", filepath.Clean(repo), runtime.GOOS, nodeVersion, npmVersion, lockName} {
		appendField([]byte(field))
	}
	appendField(manifest)
	appendField(lock)
	for _, config := range []string{filepath.Join(root, ".npmrc"), userNpmrc} {
		var data []byte
		if config != "" {
			data, err = os.ReadFile(config)
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				return ""
			}
		}
		appendField(data)
	}
	return hex.EncodeToString(key.Sum(nil))
}

func dependencyKeyForPreview(ctx context.Context, root, repo string) string {
	toolVerOnce.Do(func() {
		node := command(ctx, root, "node", "-p", `JSON.stringify([process.version,process.arch,process.execPath])`)
		node.Env = previewEnv("")
		if out, err := node.Output(); err == nil {
			cachedNode = strings.TrimSpace(string(out))
		}
		if out, err := npmCommand(ctx, root, "", "--version").Output(); err == nil {
			cachedNpm = strings.TrimSpace(string(out))
		}
	})
	if cachedNode == "" || cachedNpm == "" {
		return ""
	}
	npmrc := ""
	if home, err := os.UserHomeDir(); err == nil {
		npmrc = filepath.Join(home, ".npmrc")
	}
	return previewDependencyKey(root, repo, cachedNode, cachedNpm, npmrc)
}

func readyDependencies(path string) bool {
	dir, err := os.Lstat(path)
	if err != nil || !dir.IsDir() {
		return false
	}
	lock, err := os.Lstat(filepath.Join(path, ".package-lock.json"))
	return err == nil && lock.Mode().IsRegular()
}

// Lend the directory to one snapshot by rename rather than copying thousands
// of files or resolving through a shared symlink. The project keeps normal npm
// resolution. The caller releases it before removing the snapshot directory.
func preparePreviewDependencies(ctx context.Context, dir, root, key string, install func() error, log *buildJob) (func(), error) {
	deps := filepath.Join(root, "node_modules")
	cache := ""
	if dependencyHash.MatchString(key) {
		if err := os.MkdirAll(dir, 0700); err == nil {
			cache = filepath.Join(dir, key)
		}
	}
	reused := false
	if _, err := os.Lstat(deps); cache != "" && errors.Is(err, os.ErrNotExist) {
		if readyDependencies(cache) {
			reused = os.Rename(cache, deps) == nil
		} else if _, err := os.Lstat(cache); err == nil {
			retirePreviewDependencySlot(dir, key)
		}
	}
	if reused {
		stage(log, "复用本地依赖缓存（跳过 npm ci）")
	} else {
		stage(log, "依赖缓存不可用，执行 npm ci --ignore-scripts --no-audit --no-fund")
		if err := install(); err != nil {
			return nil, err
		}
	}
	return func() {
		if cache == "" || ctx.Err() != nil || !readyDependencies(deps) || !clearBuildToolCaches(deps) {
			return
		}
		// If another Studio process populated the slot while we built, use
		// that copy and let the snapshot cleanup remove this duplicate.
		if _, err := os.Lstat(cache); !errors.Is(err, os.ErrNotExist) {
			return
		}
		if os.Rename(deps, cache) == nil {
			_ = os.Chtimes(cache, time.Now(), time.Now())
			prunePreviewDependencyCache(dir, key)
		}
	}, nil
}

func clearBuildToolCaches(deps string) bool {
	root, err := os.OpenRoot(deps)
	if err != nil {
		return false
	}
	defer root.Close()
	// Astro's data store may contain draft text; never put it in the reusable
	// dependency cache. Preserve node_modules/.vite prebundled third-party deps
	// so subsequent previews skip Vite dependency re-optimization.
	for _, child := range []string{".astro", ".vite-temp"} {
		if err := root.RemoveAll(child); err != nil {
			return false
		}
	}
	return true
}

func prunePreviewDependencyCache(dir, keep string) {
	children, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	type slot struct {
		key  string
		used time.Time
	}
	var slots []slot
	for _, child := range children {
		if child.Name() == keep || !child.IsDir() || !dependencyHash.MatchString(child.Name()) {
			continue
		}
		if info, err := child.Info(); err == nil {
			slots = append(slots, slot{key: child.Name(), used: info.ModTime()})
		}
	}
	sort.Slice(slots, func(i, j int) bool { return slots[i].used.After(slots[j].used) })
	for i := previewDependencySlots - 1; i < len(slots); i++ {
		retirePreviewDependencySlot(dir, slots[i].key)
	}
}

// Move the old slot out of circulation before deleting its contents. A second
// Studio instance attempting to borrow it either wins the rename or sees a miss.
func retirePreviewDependencySlot(dir, key string) {
	if !dependencyHash.MatchString(key) {
		return
	}
	trash, err := os.MkdirTemp(dir, "retired-")
	if err != nil {
		return
	}
	_ = os.Rename(filepath.Join(dir, key), filepath.Join(trash, "node_modules"))
	removeChild(dir, filepath.Base(trash))
}
