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
	"strings"
	"time"
)

type SyncSnapshot struct {
	Revision    string             `json:"revision"`
	Base        string             `json:"base"`
	Remote      string             `json:"remote"`
	Repository  string             `json:"repository"`
	BaseFiles   map[string]*string `json:"baseFiles"`
	LocalFiles  map[string]*string `json:"localFiles"`
	RemoteFiles map[string]*string `json:"remoteFiles"`
}
type syncBase struct {
	Repo string `json:"repo"`
	Base string `json:"base"`
}

func validSyncAsset(key string, data []byte) bool {
	if strings.HasSuffix(key, ".svg") {
		return isTrustedCoverAsset(key, data)
	}
	return len(data) <= 20<<20 && imageAssetKey(data, strings.TrimPrefix(filepath.Ext(key), ".")) == key
}

func syncPath(p string) bool {
	return p == manifestPath || generatedPath.MatchString(p) || postPath.MatchString(p) || documentPath.MatchString(p)
}
func (s *Studio) syncRevision() (string, error) {
	w, e := s.ReadWorkspace()
	if e != nil {
		return "", e
	}
	ds, e := s.ListDrafts()
	if e != nil {
		return "", e
	}
	cfg, e := s.GetSettings()
	if e != nil {
		return "", e
	}
	b, _ := json.Marshal(struct {
		W json.RawMessage
		D []json.RawMessage
		C Settings
	}{w, ds, cfg})
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:]), nil
}
func syncFiles(ctx context.Context, repo, revision string, working bool) (map[string]*string, error) {
	list, e := gitOutput(ctx, repo, "ls-tree", "-r", "-z", "--name-only", revision, "--", "src/studio-publication.json", "src/content/posts", "src/studio-generated", "src/studio-documents")
	if e != nil {
		return nil, e
	}
	if working {
		extra, e := gitOutput(ctx, repo, "ls-files", "--others", "--exclude-standard", "-z", "--", "src/content/posts", "src/studio-generated", "src/studio-documents")
		if e != nil {
			return nil, e
		}
		list += "\x00" + extra
		// Staged additions are neither in HEAD nor --others.
		extra, e = gitOutput(ctx, repo, "ls-files", "-z", "--", "src/studio-publication.json", "src/content/posts", "src/studio-generated", "src/studio-documents")
		if e != nil {
			return nil, e
		}
		list += "\x00" + extra
	}
	out := map[string]*string{}
	total := 0
	for _, p := range strings.Split(list, "\x00") {
		if !syncPath(p) {
			continue
		}
		var b []byte
		if working {
			dest, e := pathInside(repo, p)
			if e != nil {
				return nil, e
			}
			info, e := os.Lstat(dest)
			if errors.Is(e, os.ErrNotExist) {
				out[p] = nil
				continue
			}
			if e != nil {
				return nil, e
			}
			if !info.Mode().IsRegular() {
				return nil, fmt.Errorf("同步不读取链接或特殊文件：%s", p)
			}
			b, e = os.ReadFile(dest)
			if e != nil {
				return nil, e
			}
		} else {
			var err error
			b, err = command(ctx, repo, "git", "show", revision+":"+p).Output()
			if err != nil {
				return nil, err
			}
		}
		total += len(b)
		if len(b) > 8<<20 || total > 32<<20 {
			return nil, errors.New("同步内容超过大小限制")
		}
		v := strings.ReplaceAll(string(b), "\r\n", "\n")
		out[p] = &v
	}
	return out, nil
}

// Fetch only: never checkout, merge, reset, stage or write into the user's repository.
func (s *Studio) SyncSnapshot() (SyncSnapshot, error) {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	cfg, e := s.GetSettings()
	if e != nil {
		return SyncSnapshot{}, e
	}
	rev, e := s.syncRevision()
	if e != nil {
		return SyncSnapshot{}, e
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	cmd := command(ctx, cfg.Repo, "git", "-c", "credential.interactive=false", "fetch", "--no-tags", "origin", "main")
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0")
	if _, e = output(cmd); e != nil {
		return SyncSnapshot{}, e
	}
	remote, e := gitOutput(ctx, cfg.Repo, "rev-parse", "FETCH_HEAD")
	if e != nil || !shaFormat.MatchString(remote) {
		return SyncSnapshot{}, errors.New("无法获取 origin/main")
	}
	if command(ctx, cfg.Repo, "git", "cat-file", "-e", remote+":shared/site-map.ts").Run() != nil {
		return SyncSnapshot{}, errors.New("远端 main 尚未包含网站地图引擎。请先合入站点代码升级，再同步内容；本地内容与预览基线未改变")
	}
	base, e := gitOutput(ctx, cfg.Repo, "merge-base", "HEAD", remote)
	if e != nil {
		return SyncSnapshot{}, errors.New("本地与远端没有共同基线，请检查仓库设置")
	}
	local, e := gitOutput(ctx, cfg.Repo, "rev-parse", "HEAD")
	if e != nil {
		return SyncSnapshot{}, e
	}
	b, e := syncFiles(ctx, cfg.Repo, base, false)
	if e != nil {
		return SyncSnapshot{}, e
	}
	l, e := syncFiles(ctx, cfg.Repo, local, true)
	if e != nil {
		return SyncSnapshot{}, e
	}
	for _, raw := range l {
		if raw == nil {
			continue
		}
		for _, match := range publishedAssetRef.FindAllStringSubmatch(*raw, -1) {
			key := match[1]
			data, err := os.ReadFile(filepath.Join(cfg.Repo, "public", "studio-media", key))
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			if err != nil {
				return SyncSnapshot{}, err
			}
			if !validSyncAsset(key, data) {
				return SyncSnapshot{}, errors.New("本地同步图片哈希无效")
			}
			if err = os.WriteFile(filepath.Join(s.home, "assets", key), data, 0600); err != nil {
				return SyncSnapshot{}, err
			}
		}
	}
	r, e := syncFiles(ctx, cfg.Repo, remote, false)
	if e != nil {
		return SyncSnapshot{}, e
	}
	snapshot := SyncSnapshot{rev, base, remote, cfg.Repo, b, l, r}
	raw, _ := json.Marshal(snapshot)
	if e = s.kv("sync-pending", string(raw)); e != nil {
		return SyncSnapshot{}, e
	}
	return snapshot, nil
}

type SyncApply struct {
	Revision  string            `json:"revision"`
	Remote    string            `json:"remote"`
	Workspace json.RawMessage   `json:"workspace"`
	Drafts    []json.RawMessage `json:"drafts"`
}

func (s *Studio) ApplySync(raw string) error {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	s.dataMu.Lock()
	defer s.dataMu.Unlock()
	var req SyncApply
	if len(raw) > 32<<20 || json.Unmarshal([]byte(raw), &req) != nil || !json.Valid(req.Workspace) {
		return errors.New("无效的同步结果")
	}
	var pending SyncSnapshot
	b, e := s.readKV("sync-pending")
	if e != nil {
		return e
	}
	if json.Unmarshal(b, &pending) != nil || pending.Remote != req.Remote || pending.Revision != req.Revision {
		return errors.New("同步快照已失效，请重新同步")
	}
	now, e := s.syncRevision()
	if e != nil {
		return e
	}
	if now != req.Revision {
		return errors.New("同步期间发生了新的编辑，已保留全部内容，请重新同步")
	}
	cfg, e := s.GetSettings()
	if e != nil {
		return e
	}
	if cfg.Repo != pending.Repository {
		return errors.New("仓库已切换")
	}
	// Restore content-addressed images into the private asset store, not the repository.
	for i, d := range req.Drafts {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		for _, match := range publishedAssetRef.FindAllSubmatch(d, -1) {
			key := string(match[1])
			dest := filepath.Join(s.home, "assets", key)
			if _, err := os.Stat(dest); err == nil {
				continue
			}
			data, err := command(ctx, cfg.Repo, "git", "show", req.Remote+":public/studio-media/"+key).Output()
			if err != nil {
				cancel()
				return fmt.Errorf("无法恢复文章图片 %s：%w", key, err)
			}
			if !validSyncAsset(key, data) {
				cancel()
				return errors.New("远端图片哈希不匹配")
			}
			if err = os.WriteFile(dest, data, 0600); err != nil {
				cancel()
				return err
			}
		}
		cancel()
		req.Drafts[i] = json.RawMessage(strings.ReplaceAll(string(d), "/studio-media/", "/__studio_assets/"))
	}
	tx, e := s.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	for _, d := range req.Drafts {
		var v struct {
			ID     string          `json:"id"`
			Blocks json.RawMessage `json:"blocks"`
		}
		if len(d) > 8<<20 || json.Unmarshal(d, &v) != nil || !ident.MatchString(v.ID) || len(v.Blocks) == 0 || v.Blocks[0] != '[' {
			return errors.New("同步原稿无效")
		}
		stamp := time.Now().UTC().Format(time.RFC3339Nano)
		if _, e = tx.Exec("INSERT INTO revisions SELECT ?,coalesce(max(seq),0)+1,? FROM revisions WHERE id=?", v.ID, string(d), v.ID); e != nil {
			return e
		}
		if _, e = tx.Exec("INSERT INTO drafts VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,updated=excluded.updated", v.ID, string(d), stamp); e != nil {
			return e
		}
	}
	base, _ := json.Marshal(syncBase{cfg.Repo, req.Remote})
	for k, v := range map[string]string{"workspace": string(req.Workspace), "sync-base": string(base), "sync-pending": "null"} {
		if _, e = tx.Exec("INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, v); e != nil {
			return e
		}
	}
	return tx.Commit()
}
func (s *Studio) effectiveBase(ctx context.Context, repo string) (string, error) {
	raw, e := s.readKV("sync-base")
	if e != nil {
		return "", e
	}
	var b syncBase
	if json.Unmarshal(raw, &b) == nil && filepath.Clean(b.Repo) == filepath.Clean(repo) && shaFormat.MatchString(b.Base) {
		return b.Base, nil
	}
	return gitOutput(ctx, repo, "rev-parse", "--verify", "HEAD")
}
