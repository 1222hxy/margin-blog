package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/zalando/go-keyring"
	_ "modernc.org/sqlite"
)

const vault = "MARGIN Studio"

type Studio struct {
	syncMu      sync.Mutex
	dataMu      sync.Mutex
	db          *sql.DB
	home        string
	closeWindow func()
	buildMu     sync.Mutex
	buildID     string
	builds      map[string]*buildJob
	previewMu   sync.Mutex
	previews    map[string]candidate
	releaseMu   sync.Mutex
}

type Settings struct {
	Repo          string `json:"repo"`
	ProductionURL string `json:"productionUrl"`
	APIRoot       string `json:"apiRoot"`
	Model         string `json:"model"`
}

func newStudio(home string) (*Studio, error) {
	if home == "" {
		base, e := os.UserConfigDir()
		if e != nil {
			return nil, e
		}
		home = filepath.Join(base, "MARGIN Studio")
	}
	home, e := filepath.Abs(home)
	if e != nil {
		return nil, e
	}
	if e := os.MkdirAll(filepath.Join(home, "assets"), 0700); e != nil {
		return nil, e
	}
	db, e := sql.Open("sqlite", filepath.Join(home, "studio.sqlite"))
	if e != nil {
		return nil, e
	}
	db.SetMaxOpenConns(1)
	if _, e = db.Exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY, value TEXT NOT NULL, updated TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS revisions(id TEXT NOT NULL,seq INTEGER NOT NULL,value TEXT NOT NULL,PRIMARY KEY(id,seq));
 CREATE TABLE IF NOT EXISTS releases(id TEXT PRIMARY KEY,value TEXT NOT NULL, created TEXT NOT NULL);`); e != nil {
		db.Close()
		return nil, e
	}
	return &Studio{db: db, home: home, previews: make(map[string]candidate), builds: make(map[string]*buildJob)}, nil
}
func (s *Studio) FinishClose() {
	if s.closeWindow != nil {
		s.closeWindow()
	}
}

var ident = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,95}$`)

func (s *Studio) SaveDraft(data string) error {
	s.dataMu.Lock()
	defer s.dataMu.Unlock()
	var d struct {
		ID     string          `json:"id"`
		Blocks json.RawMessage `json:"blocks"`
	}
	if len(data) > 8<<20 || json.Unmarshal([]byte(data), &d) != nil || !ident.MatchString(d.ID) || len(d.Blocks) == 0 || d.Blocks[0] != '[' {
		return errors.New("无效的草稿")
	}
	tx, e := s.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var old string
	e = tx.QueryRow("SELECT value FROM drafts WHERE id=?", d.ID).Scan(&old)
	if e != nil && e != sql.ErrNoRows {
		return e
	}
	if old == data {
		return nil
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	if _, e = tx.Exec("INSERT INTO drafts VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,updated=excluded.updated", d.ID, data, now); e != nil {
		return e
	}
	if _, e = tx.Exec("INSERT INTO revisions SELECT ?,coalesce(max(seq),0)+1,? FROM revisions WHERE id=?", d.ID, data, d.ID); e != nil {
		return e
	}
	if _, e = tx.Exec("DELETE FROM revisions WHERE id=? AND seq <= (SELECT max(seq)-40 FROM revisions WHERE id=?)", d.ID, d.ID); e != nil {
		return e
	}
	return tx.Commit()
}
func (s *Studio) collect(query string, args ...any) ([]json.RawMessage, error) {
	rows, e := s.db.Query(query, args...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []json.RawMessage{}
	for rows.Next() {
		var x string
		if e = rows.Scan(&x); e != nil {
			return nil, e
		}
		out = append(out, json.RawMessage(x))
	}
	return out, rows.Err()
}
func (s *Studio) ListDrafts() ([]json.RawMessage, error) {
	return s.collect("SELECT value FROM drafts ORDER BY updated DESC")
}
func (s *Studio) DraftHistory(id string) ([]json.RawMessage, error) {
	return s.collect("SELECT value FROM revisions WHERE id=? ORDER BY seq DESC", id)
}
func (s *Studio) DeleteDraft(id string) error {
	s.dataMu.Lock()
	defer s.dataMu.Unlock()
	if !ident.MatchString(id) {
		return errors.New("无效的草稿标识")
	}
	tx, e := s.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if _, e = tx.Exec("DELETE FROM drafts WHERE id=?", id); e != nil {
		return e
	}
	if _, e = tx.Exec("DELETE FROM revisions WHERE id=?", id); e != nil {
		return e
	}
	return tx.Commit()
}
func (s *Studio) ReadWorkspace() (json.RawMessage, error) { return s.readKV("workspace") }
func (s *Studio) SaveWorkspace(data string) error {
	s.dataMu.Lock()
	defer s.dataMu.Unlock()
	if !json.Valid([]byte(data)) || len(data) > 4<<20 {
		return errors.New("工作区无效或太大")
	}
	var next struct {
		Routing struct {
			Version int `json:"version"`
		} `json:"routing"`
	}
	if json.Unmarshal([]byte(data), &next) == nil && next.Routing.Version == 2 {
		prior, err := s.ReadWorkspace()
		if err != nil {
			return err
		}
		var old struct {
			Routing struct {
				Version int `json:"version"`
			} `json:"routing"`
		}
		if json.Unmarshal(prior, &old) == nil && old.Routing.Version != 2 && string(prior) != "null" {
			if _, err = s.db.Exec("INSERT OR IGNORE INTO settings(key,value) VALUES('workspace-routing-v1-backup',?)", string(prior)); err != nil {
				return err
			}
		}
	}
	return s.kv("workspace", data)
}
func (s *Studio) readKV(key string) (json.RawMessage, error) {
	var v string
	e := s.db.QueryRow("SELECT value FROM settings WHERE key=?", key).Scan(&v)
	if e == sql.ErrNoRows {
		return json.RawMessage("null"), nil
	}
	return json.RawMessage(v), e
}
func (s *Studio) kv(key, value string) error {
	_, e := s.db.Exec("INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, value)
	return e
}
func (s *Studio) GetSettings() (Settings, error) {
	out := Settings{ProductionURL: "https://margin-blog.yhl-3ca.workers.dev"}
	if root, e := os.Getwd(); e == nil {
		for p := root; ; p = filepath.Dir(p) {
			if _, e = os.Stat(filepath.Join(p, "astro.config.mjs")); e == nil {
				out.Repo = p
				break
			}
			if filepath.Dir(p) == p {
				break
			}
		}
	}
	v, e := s.readKV("settings")
	if e != nil {
		return out, e
	}
	e = json.Unmarshal(v, &out)
	return out, e
}
func endpoint(raw string, allowLocal bool) (*url.URL, error) {
	u, e := url.Parse(strings.TrimSpace(raw))
	if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("请输入不含密钥、查询或片段的完整地址")
	}
	hostname := u.Hostname()
	ip := net.ParseIP(hostname)
	local := hostname == "localhost" || (ip != nil && ip.IsLoopback())
	if u.Scheme != "https" && !(allowLocal && local && u.Scheme == "http") {
		return nil, errors.New("地址必须使用 HTTPS（本地模型可使用 HTTP）")
	}
	return u, nil
}
func (s *Studio) SaveSettings(settings Settings, secret string, clear bool) error {
	s.dataMu.Lock()
	defer s.dataMu.Unlock()
	settings.Repo = strings.TrimSpace(settings.Repo)
	settings.ProductionURL = strings.TrimRight(strings.TrimSpace(settings.ProductionURL), "/")
	settings.APIRoot = strings.TrimRight(strings.TrimSpace(settings.APIRoot), "/")
	settings.Model = strings.TrimSpace(settings.Model)
	if settings.Repo != "" {
		if !filepath.IsAbs(settings.Repo) {
			return errors.New("请选择 Astro 仓库的绝对路径")
		}
		if _, e := os.Stat(filepath.Join(settings.Repo, "astro.config.mjs")); e != nil {
			return errors.New("该路径不是 Astro 博客根目录")
		}
	}
	if settings.ProductionURL != "" {
		u, e := endpoint(settings.ProductionURL, false)
		if e != nil {
			return e
		}
		if u.Path != "" && u.Path != "/" {
			return errors.New("生产站点地址不能包含子路径")
		}
	}
	old, e := s.GetSettings()
	if e != nil {
		return e
	}
	if settings.APIRoot != "" {
		if _, e := endpoint(settings.APIRoot, true); e != nil {
			return e
		}
	}
	if clear && old.APIRoot != "" {
		if e := keyring.Delete(vault, old.APIRoot); e != nil && !errors.Is(e, keyring.ErrNotFound) {
			return e
		}
	}
	if secret != "" {
		if settings.APIRoot == "" {
			return errors.New("请先填写模型 API 地址")
		}
		if e := keyring.Set(vault, settings.APIRoot, secret); e != nil {
			return e
		}
	}
	raw, _ := json.Marshal(settings)
	return s.kv("settings", string(raw))
}
func (s *Studio) Generate(messages string) (string, error) {
	settings, e := s.GetSettings()
	if e != nil {
		return "", e
	}
	u, e := endpoint(settings.APIRoot, true)
	if e != nil || settings.Model == "" {
		return "", errors.New("请先在设置里填写模型地址和模型名")
	}
	var content []struct {
		Role    string `json:"role"`
		Content string `json:"content"`
	}
	if len(messages) > 120000 || json.Unmarshal([]byte(messages), &content) != nil || len(content) != 2 || content[0].Role != "system" || content[1].Role != "user" {
		return "", errors.New("无效的生成请求")
	}
	key, e := keyring.Get(vault, settings.APIRoot)
	if e != nil && !errors.Is(e, keyring.ErrNotFound) {
		return "", e
	}
	payload, _ := json.Marshal(map[string]any{"model": settings.Model, "messages": content, "stream": false})
	u.Path = strings.TrimRight(u.Path, "/") + "/chat/completions"
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	req, e := http.NewRequestWithContext(ctx, "POST", u.String(), bytes.NewReader(payload))
	if e != nil {
		return "", e
	}
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return "", e
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "", fmt.Errorf("模型 API 返回 HTTP %d；请检查地址、模型和凭据", res.StatusCode)
	}
	var out struct {
		Choices []struct{ Message struct{ Content string } }
	}
	if e = json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out); e != nil || len(out.Choices) == 0 || out.Choices[0].Message.Content == "" {
		return "", errors.New("模型未返回可用提案")
	}
	return out.Choices[0].Message.Content, nil
}

const assetKeyPattern = `[a-f0-9]{64}\.(?:png|jpg|webp|gif|svg)`

var assetKey = regexp.MustCompile(`^` + assetKeyPattern + `$`)
var publishedAssetRef = regexp.MustCompile(`/studio-media/(` + assetKeyPattern + `)`)
var imageTypes = map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif"}

func (s *Studio) StoreImage(data string) (string, error) {
	_, raw, has := strings.Cut(data, ",")
	if !has || len(raw) > 14<<20 {
		return "", errors.New("图片必须小于 10 MB")
	}
	b, e := base64.StdEncoding.DecodeString(raw)
	if e != nil || len(b) > 10<<20 || len(b) == 0 {
		return "", errors.New("无效的图片")
	}
	ext := imageTypes[http.DetectContentType(b)]
	if ext == "" {
		return "", errors.New("仅支持 PNG、JPEG、WebP 与 GIF")
	}
	return s.storeImageAsset(b, ext)
}

func imageAssetKey(data []byte, ext string) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]) + "." + ext
}

func (s *Studio) storeImageAsset(data []byte, ext string) (string, error) {
	key := imageAssetKey(data, ext)
	if e := os.WriteFile(filepath.Join(s.home, "assets", key), data, 0600); e != nil {
		return "", e
	}
	return "/__studio_assets/" + key, nil
}
func (s *Studio) serveAsset(w http.ResponseWriter, r *http.Request, key string) {
	if !assetKey.MatchString(key) {
		http.NotFound(w, r)
		return
	}
	path := filepath.Join(s.home, "assets", key)
	ext := filepath.Ext(key)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if ext == ".svg" {
		data, err := os.ReadFile(path)
		if err != nil || !isTrustedCoverAsset(key, data) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/svg+xml")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		http.ServeContent(w, r, key, time.Time{}, bytes.NewReader(data))
		return
	}
	w.Header().Set("Content-Type", mime.TypeByExtension(ext))
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	http.ServeFile(w, r, path)
}
