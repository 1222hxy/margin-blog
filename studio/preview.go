package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
)

const manifestPath = "src/studio-publication.json"
const editionPath = "public/studio-release.json"

var generatedPath = regexp.MustCompile(`^src/studio-generated/(components/[a-z][a-z0-9-]*-v[1-9][0-9]*\.tsx|templates/[a-z][a-z0-9-]*-v[1-9][0-9]*/(list|article)\.astro)$`)
var liveRoute = regexp.MustCompile(`^/(?:[\p{L}\p{N}_-]+/)*$`)
var documentPath = regexp.MustCompile(`^src/studio-documents/[a-z0-9][a-z0-9-]{0,95}\.json$`)
var draftOwner = regexp.MustCompile(`(?m)^studioDraftId: ([a-z0-9][a-z0-9-]{0,95})\r?$`)
var postPath = regexp.MustCompile(`^src/content/posts/[a-z0-9][a-z0-9-]{0,95}\.mdx$`)
var shaFormat = regexp.MustCompile(`^[a-f0-9]{40}$`)
var originFormat = regexp.MustCompile(`^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+?)(?:\.git)?/?$`)

type SiteSource struct {
	Pending bool   `json:"pending,omitempty"`
	Path    string `json:"path"`
	Header  string `json:"header"`
}
type SiteState struct {
	Base                    string       `json:"base"`
	Manifest                string       `json:"manifest"`
	Posts                   []SiteSource `json:"posts"`
	DefaultLayout           string       `json:"defaultLayout"`
	CompatibleWorkspaceBase string       `json:"compatibleWorkspaceBase,omitempty"`
}
type BuildRequest struct {
	Deleted     []string          `json:"deleted,omitempty"`
	Base        string            `json:"base"`
	Slug        string            `json:"slug"`
	Title       string            `json:"title"`
	Files       map[string]string `json:"files"`
	Assets      []string          `json:"assets"`
	Target      string            `json:"target"`
	PreviewOnly bool              `json:"previewOnly"`
}
type Edition struct {
	ID     string `json:"id"`
	Slug   string `json:"slug"`
	Target string `json:"target"`
}
type PreviewInfo struct {
	ID    string   `json:"id"`
	URL   string   `json:"url"`
	Base  string   `json:"base"`
	Files []string `json:"files"`
}
type candidate struct {
	request    BuildRequest
	info       PreviewInfo
	root       string
	server     *http.Server
	created    time.Time
	blobs      map[string][]byte
	repo       string
	production string
}
type Release struct {
	ID         string `json:"id"`
	Slug       string `json:"slug"`
	Title      string `json:"title"`
	Target     string `json:"target"`
	Repository string `json:"repository"`
	Number     int    `json:"number"`
	PRURL      string `json:"prUrl"`
	Head       string `json:"head"`
	Base       string `json:"base"`
	Branch     string `json:"branch"`
	Production string `json:"production"`
	State      string `json:"state"`
	Detail     string `json:"detail"`
	URL        string `json:"url"`
	Ready      bool   `json:"ready"`
}

func tail(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[len(r)-n:])
	}
	return s
}

func command(ctx context.Context, dir, name string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	hideConsole(cmd)
	return cmd
}
func output(cmd *exec.Cmd) (string, error) {
	b, e := cmd.CombinedOutput()
	if e != nil {
		return "", fmt.Errorf("%s: %w\n%s", filepath.Base(cmd.Path), e, tail(string(b), 5000))
	}
	return strings.TrimSpace(string(b)), nil
}
func gitOutput(ctx context.Context, repo string, args ...string) (string, error) {
	return output(command(ctx, repo, "git", args...))
}
func (s *Studio) Site() (SiteState, error) {
	cfg, e := s.GetSettings()
	if e != nil {
		return SiteState{}, e
	}
	if cfg.Repo == "" {
		return SiteState{}, errors.New("请先在设置里选择 Astro 博客仓库")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	base, e := s.effectiveBase(ctx, cfg.Repo)
	if e != nil {
		return SiteState{}, e
	}
	var overlay struct {
		SyncFiles map[string]*string `json:"syncFiles"`
		Base      string             `json:"base"`
	}
	if raw, err := s.ReadWorkspace(); err == nil {
		_ = json.Unmarshal(raw, &overlay)
	}
	if overlay.Base != base {
		overlay.SyncFiles = nil
	}
	manifest, e := gitOutput(ctx, cfg.Repo, "show", base+":"+manifestPath)
	if overlay.SyncFiles[manifestPath] != nil {
		manifest = *overlay.SyncFiles[manifestPath]
		e = nil
	}
	if e != nil {
		return SiteState{}, errors.New("该仓库的当前提交没有 Studio 路由引擎；请先提交或拉取 Studio 接入改动")
	}
	files, e := gitOutput(ctx, cfg.Repo, "ls-tree", "-r", "-z", "--name-only", base, "--", "src/content/posts", "src/content/tsx")
	if e != nil {
		return SiteState{}, e
	}
	out := SiteState{Base: base, Manifest: manifest, Posts: []SiteSource{}, DefaultLayout: "standard"}
	// Reuse pending rules across code-only updates, not after a routing change
	// or after switching to an unrelated branch/repo.
	var workspace struct {
		Base    string
		Routing map[string]json.RawMessage
	}
	if raw, err := s.ReadWorkspace(); err == nil && json.Unmarshal(raw, &workspace) == nil && workspace.Routing != nil && workspace.Base != base && shaFormat.MatchString(workspace.Base) {
		if prior, err := gitOutput(ctx, cfg.Repo, "show", workspace.Base+":"+manifestPath); err == nil &&
			command(ctx, cfg.Repo, "git", "merge-base", "--is-ancestor", workspace.Base, base).Run() == nil {
			var before, after struct {
				Version int `json:"version"`
			}
			_ = json.Unmarshal([]byte(prior), &before)
			_ = json.Unmarshal([]byte(manifest), &after)
			if prior == manifest || (before.Version == 1 && after.Version == 2) {
				out.CompatibleWorkspaceBase = workspace.Base
			}
		}
	}

	if config, e := gitOutput(ctx, cfg.Repo, "show", base+":src/config.ts"); e == nil {
		if m := regexp.MustCompile(`defaultLayout:\s*["'](standard|technical|journal)["']`).FindStringSubmatch(config); m != nil {
			out.DefaultLayout = m[1]
		}
	}
	for p := range overlay.SyncFiles {
		if postPath.MatchString(p) && !strings.Contains("\x00"+files+"\x00", "\x00"+p+"\x00") {
			files += "\x00" + p
		}
	}
	for _, p := range strings.Split(files, "\x00") {
		ext := filepath.Ext(p)
		if strings.HasPrefix(p, "src/content/tsx/") {
			if ext != ".json" || strings.Contains(strings.TrimPrefix(p, "src/content/tsx/"), "/") {
				continue
			}
		} else if ext != ".md" && ext != ".mdx" {
			continue
		}
		raw, e := gitOutput(ctx, cfg.Repo, "show", base+":"+p)
		if value, ok := overlay.SyncFiles[p]; ok {
			if value == nil {
				continue
			}
			raw = *value
			e = nil
		}
		if e != nil {
			return SiteState{}, e
		}
		if ext != ".json" {
			raw = strings.ReplaceAll(raw, "\r\n", "\n")
			if !strings.HasPrefix(raw, "---\n") {
				continue
			}
			header, _, ok := strings.Cut(raw[4:], "\n---")
			if !ok {
				continue
			}
			raw = header
		}
		if len(raw) <= 128<<10 {
			_, pending := overlay.SyncFiles[p]
			out.Posts = append(out.Posts, SiteSource{Path: p, Header: raw, Pending: pending})
		}
	}
	return out, nil
}
func newID() (string, error) {
	var b [16]byte
	_, e := rand.Read(b[:])
	return hex.EncodeToString(b[:]), e
}
func pathInside(root, name string) (string, error) {
	if strings.ContainsAny(name, `\:`) || strings.HasPrefix(name, "/") {
		return "", errors.New("Invalid file path")
	}
	for _, part := range strings.Split(strings.TrimSuffix(name, "/"), "/") {
		if part == "" || part == "." || part == ".." {
			return "", errors.New("Invalid file path")
		}
	}
	dest := filepath.Join(root, filepath.FromSlash(name))
	rel, e := filepath.Rel(root, dest)
	if e != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", errors.New("File escapes preview directory")
	}
	return dest, nil
}
func gitArchive(ctx context.Context, repo, base, root string) error {
	archive := filepath.Join(root, ".studio-snapshot.zip")
	args := []string{
		"archive", "--format=zip", "-o", archive, base, "--",
		".",
		":(exclude)studio",
		":(exclude)next-site",
		":(exclude)docs",
		":(exclude)tests",
		":(exclude)assets/font-sources",
		":(exclude)reference-input",
		":(exclude)rebuilds",
	}
	if _, e := gitOutput(ctx, repo, args...); e != nil {
		// Fallback for older/minimal fixture repos where pathspec excludes may fail.
		if _, e2 := gitOutput(ctx, repo, "archive", "--format=zip", "-o", archive, base); e2 != nil {
			return e2
		}
	}
	zr, e := zip.OpenReader(archive)
	if e != nil {
		return e
	}
	defer func() { zr.Close(); os.Remove(archive) }()
	for _, f := range zr.File {
		dest, e := pathInside(root, f.Name)
		if e != nil {
			return e
		}
		if f.Mode().IsDir() {
			if e = os.MkdirAll(dest, 0700); e != nil {
				return e
			}
			continue
		}
		if !f.Mode().IsRegular() {
			return fmt.Errorf("不支持仓库里的链接或特殊文件：%s", f.Name)
		}
		if e = os.MkdirAll(filepath.Dir(dest), 0700); e != nil {
			return e
		}
		src, e := f.Open()
		if e != nil {
			return e
		}
		dst, e := os.OpenFile(dest, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if e != nil {
			src.Close()
			return e
		}
		_, e = io.Copy(dst, src)
		closeErr := dst.Close()
		src.Close()
		if e != nil {
			return e
		}
		if closeErr != nil {
			return closeErr
		}
	}
	return nil
}
func (s *Studio) blobs(req BuildRequest, id string) (map[string][]byte, error) {
	if !shaFormat.MatchString(req.Base) || len(req.Title) > 400 || strings.TrimSpace(req.Title) == "" || strings.ContainsAny(req.Title, "\r\n") || len(req.Assets) > 100 || len(req.Files) > 100 {
		return nil, errors.New("发布候选参数无效")
	}
	if req.Slug != "" && !ident.MatchString(req.Slug) {
		return nil, errors.New("URL slug 只支持小写英文字母、数字和横线")
	}
	if !liveRoute.MatchString(req.Target) {
		return nil, errors.New("预览地址必须是站点内的页面路径")
	}
	out := map[string][]byte{}
	total := 0
	for p, raw := range req.Files {
		limit := 1 << 20
		if documentPath.MatchString(p) {
			limit = 8 << 20
		}
		if len(raw) > limit || !(p == manifestPath || generatedPath.MatchString(p) || postPath.MatchString(p) || documentPath.MatchString(p)) {
			return nil, fmt.Errorf("文件不在允许的发布范围：%s", p)
		}
		if p == manifestPath && !json.Valid([]byte(raw)) {
			return nil, errors.New("站点规则不是有效 JSON")
		}
		if postPath.MatchString(p) && (len(draftOwner.FindSubmatch([]byte(raw))) != 2 || !strings.Contains(raw, "\nstudioManaged: true\n")) {
			return nil, errors.New("不能写入非托管文章")
		}
		if documentPath.MatchString(p) && !json.Valid([]byte(raw)) {
			return nil, errors.New("文章原稿不是有效 JSON")
		}
		out[p] = []byte(raw)
		total += len(raw)
	}
	if req.PreviewOnly {
		if req.Slug != "" || len(out) != 0 || len(req.Assets) != 0 || len(req.Deleted) != 0 {
			return nil, errors.New("仅预览请求不能包含发布文件")
		}
		return out, nil
	}
	for _, p := range req.Deleted {
		if !(postPath.MatchString(p) || documentPath.MatchString(p)) {
			return nil, errors.New("只允许移除托管文章及原稿")
		}
		if _, ok := out[p]; ok {
			return nil, errors.New("同一路径不能同时写入和删除")
		}
		out[p] = nil
	}
	if len(req.Deleted) > 100 {
		return nil, errors.New("单次删除超过限制")
	}
	if len(out) == 0 || total > 16<<20 {
		return nil, errors.New("没有变更，或生成代码太大")
	}
	if req.Slug != "" {
		post := out["src/content/posts/"+req.Slug+".mdx"]
		if len(draftOwner.FindSubmatch(post)) != 2 || !bytes.Contains(post, []byte("\nstudioManaged: true\n")) {
			return nil, errors.New("缺少 Studio 文章快照")
		}
	}
	for _, key := range req.Assets {
		if !assetKey.MatchString(key) {
			return nil, errors.New("图片标识无效")
		}
		b, e := os.ReadFile(filepath.Join(s.home, "assets", key))
		if e != nil {
			return nil, fmt.Errorf("找不到本地图片：%s", key)
		}
		if strings.HasSuffix(key, ".svg") && !isTrustedCoverAsset(key, b) {
			return nil, errors.New("SVG 封面不是有效的 Studio 生成结果")
		}
		total += len(b)
		if total > 64<<20 {
			return nil, errors.New("发布包超过 64 MB")
		}
		out["public/studio-media/"+key] = b
	}
	marker, _ := json.Marshal(Edition{ID: id, Slug: req.Slug, Target: req.Target})
	out[editionPath] = marker
	return out, nil
}
func materialize(root string, files map[string][]byte) error {
	for p, b := range files {
		dest, e := pathInside(root, p)
		if e != nil {
			return e
		}
		if b == nil {
			prior, err := os.ReadFile(dest)
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			if err != nil {
				return err
			}
			if postPath.MatchString(p) && !bytes.Contains(prior, []byte("studioManaged: true")) {
				return fmt.Errorf("不能删除非托管文章：%s", p)
			}
			if !(postPath.MatchString(p) || documentPath.MatchString(p)) {
				return errors.New("不能删除模板、资源或代码")
			}
			if err = os.Remove(dest); err != nil {
				return err
			}
			continue
		}
		if prior, e := os.ReadFile(dest); e == nil {
			if (generatedPath.MatchString(p) || strings.HasPrefix(p, "public/studio-media/")) && !bytes.Equal(prior, b) {
				return fmt.Errorf("不可覆盖已发布版本：%s", p)
			}
			if postPath.MatchString(p) && (!bytes.Contains(prior, []byte("\nstudioManaged: true\n")) || !bytes.Equal(draftOwner.Find(prior), draftOwner.Find(b))) {
				return fmt.Errorf("文章路径与现有文章冲突：%s", p)
			}
		} else if !errors.Is(e, os.ErrNotExist) {
			return e
		}
		if e = os.MkdirAll(filepath.Dir(dest), 0700); e != nil {
			return e
		}
		if e = os.WriteFile(dest, b, 0600); e != nil {
			return e
		}
	}
	return nil
}
func previewEnv(production string) []string {
	var env []string
	for _, key := range []string{"PATH", "PATHEXT", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "TMPDIR", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "HOME", "LANG"} {
		if v, ok := os.LookupEnv(key); ok {
			env = append(env, key+"="+v)
		}
	}
	return append(env, "CI=1", "NO_COLOR=1", "GIT_TERMINAL_PROMPT=0", "NODE_OPTIONS=--max-old-space-size=4096", "PYTHONUTF8=1", "SKIP_FONT_SUBSET=1", "STUDIO_FAST_PREVIEW=1", "SITE_URL="+production)
}

func npmCommand(ctx context.Context, root, production string, args ...string) *exec.Cmd {
	name := "npm"
	if runtime.GOOS == "windows" {
		name = "cmd.exe"
		args = append([]string{"/d", "/c", "npm.cmd"}, args...)
	}
	cmd := command(ctx, root, name, args...)
	cmd.Env = previewEnv(production)
	return cmd
}

func npm(ctx context.Context, root, production string, log io.Writer, args ...string) error {
	cmd := npmCommand(ctx, root, production, args...)
	cmd.Stdout = log
	cmd.Stderr = log
	return cmd.Run()
}

func hasPrebuiltFonts(root string) bool {
	matches, err := filepath.Glob(filepath.Join(root, "public", "fonts", "*.woff2"))
	return err == nil && len(matches) > 0
}

func hasAstroBin(root string) bool {
	st, err := os.Stat(filepath.Join(root, "node_modules", "astro", "bin", "astro.mjs"))
	return err == nil && st.Mode().IsRegular()
}

func runAstroBuild(ctx context.Context, root, production string, log io.Writer) error {
	cmd := command(ctx, root, "node", filepath.Join("node_modules", "astro", "bin", "astro.mjs"), "build")
	cmd.Env = previewEnv(production)
	cmd.Stdout = log
	cmd.Stderr = log
	return cmd.Run()
}

func (s *Studio) buildPreview(ctx context.Context, req BuildRequest, id string, log *buildJob) (PreviewInfo, error) {
	stage(log, "读取已提交的站点基线")
	cfg, e := s.GetSettings()
	if e != nil {
		return PreviewInfo{}, e
	}
	if cfg.Repo == "" {
		return PreviewInfo{}, errors.New("请设置博客仓库")
	}
	base, e := s.effectiveBase(ctx, cfg.Repo)
	if e != nil {
		return PreviewInfo{}, e
	}
	if base != req.Base {
		return PreviewInfo{}, errors.New("博客基线已变化，请刷新站点后重试")
	}
	files, e := s.blobs(req, id)
	if e != nil {
		return PreviewInfo{}, e
	}
	builds := filepath.Join(s.home, "preview-builds")
	root := filepath.Join(builds, id)
	if e = os.MkdirAll(root, 0700); e != nil {
		return PreviewInfo{}, e
	}
	returnedDeps := false
	returnDepsFn := func() {}
	defer func() {
		if !returnedDeps {
			returnDepsFn()
			returnedDeps = true
		}
		go removeChild(builds, id)
	}()
	stage(log, "复制 %s 并准备 %s", base[:12], req.Target)
	if e = gitArchive(ctx, cfg.Repo, base, root); e != nil {
		return PreviewInfo{}, e
	}
	if e = materialize(root, files); e != nil {
		return PreviewInfo{}, e
	}
	key := dependencyKeyForPreview(ctx, root, cfg.Repo)
	returnDependencies, e := preparePreviewDependencies(ctx, filepath.Join(s.home, "preview-dependencies"), root, key, func() error {
		return npm(ctx, root, cfg.ProductionURL, log, "ci", "--ignore-scripts", "--no-audit", "--no-fund")
	}, log)
	if e != nil {
		return PreviewInfo{}, fmt.Errorf("npm ci 失败：%w", e)
	}
	returnDepsFn = returnDependencies
	stage(log, "npm run build")
	if hasPrebuiltFonts(root) && hasAstroBin(root) {
		stage(log, "检测到已有预生成字体，跳过 Python 字体子集化，直接执行快速构建")
		if e := npm(ctx, root, cfg.ProductionURL, log, "run", "content:generate"); e != nil {
			return PreviewInfo{}, fmt.Errorf("content:generate 失败：%w", e)
		}
		if e := runAstroBuild(ctx, root, cfg.ProductionURL, log); e != nil {
			return PreviewInfo{}, fmt.Errorf("astro build 失败：%w", e)
		}
	} else {
		if e := npm(ctx, root, cfg.ProductionURL, log, "run", "build"); e != nil {
			return PreviewInfo{}, fmt.Errorf("npm run build 失败：%w", e)
		}
	}
	stage(log, "检查构建产物与发布快照")
	target := filepath.Join(root, "dist", filepath.FromSlash(strings.Trim(req.Target, "/")), "index.html")
	if st, e := os.Stat(target); e != nil || !st.Mode().IsRegular() {
		return PreviewInfo{}, errors.New("构建未生成目标页面")
	}
	for p, b := range files {
		after, e := os.ReadFile(filepath.Join(root, filepath.FromSlash(p)))
		if b == nil && errors.Is(e, os.ErrNotExist) {
			continue
		}
		if e != nil || !bytes.Equal(b, after) {
			return PreviewInfo{}, fmt.Errorf("构建期间发布源文件被修改：%s", p)
		}
	}
	materialized := make([]string, 0, len(files))
	for p := range files {
		materialized = append(materialized, p)
	}
	sort.Strings(materialized)
	previewParent := filepath.Join(s.home, "previews")
	if e = os.MkdirAll(previewParent, 0700); e != nil {
		return PreviewInfo{}, e
	}
	built := filepath.Join(root, "dist")
	if st, err := os.Lstat(built); err != nil || !st.IsDir() {
		return PreviewInfo{}, errors.New("构建输出不是普通目录")
	}
	rendered := filepath.Join(previewParent, id)
	if e = os.Rename(built, rendered); e != nil {
		return PreviewInfo{}, e
	}
	server, e := servePreview(id, rendered)
	if e != nil {
		removeChild(previewParent, id)
		return PreviewInfo{}, e
	}
	info := PreviewInfo{ID: id, URL: (&url.URL{Scheme: "http", Host: server.Addr, Path: "/" + id + req.Target}).String(), Base: base, Files: materialized}
	s.previewMu.Lock()
	s.previews[id] = candidate{request: req, info: info, root: rendered, server: server, created: time.Now().UTC(), blobs: files, repo: cfg.Repo, production: cfg.ProductionURL}
	s.previewMu.Unlock()
	stage(log, "预览已就绪：%s", req.Target)
	return info, nil
}

// Only remove a named child rooted under the explicitly configured app data directory.
func removeChild(parent, child string) {
	if !filepath.IsAbs(parent) || !filepath.IsLocal(child) || filepath.Base(child) != child || child == "." {
		return
	}
	root, e := os.OpenRoot(parent)
	if e != nil {
		return
	}
	defer root.Close()
	_ = root.RemoveAll(child)
}

func (s *Studio) closePreviews() {
	s.previewMu.Lock()
	defer s.previewMu.Unlock()
	for id, preview := range s.previews {
		_ = preview.server.Close()
		removeChild(filepath.Dir(preview.root), id)
	}
}

func servePreview(id, rendered string) (*http.Server, error) {
	listener, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		return nil, e
	}
	addr := listener.Addr().String()
	cookieName := "margin_preview_" + strings.ReplaceAll(id, "-", "_")
	server := &http.Server{Addr: addr, ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != addr || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if rest, ok := strings.CutPrefix(r.URL.Path, "/"+id+"/"); ok && liveRoute.MatchString("/"+rest) {
			http.SetCookie(w, &http.Cookie{Name: cookieName, Value: id, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode})
			http.Redirect(w, r, "/"+rest, http.StatusFound)
			return
		}
		cookie, e := r.Cookie(cookieName)
		if e != nil || cookie.Value != id {
			http.NotFound(w, r)
			return
		}
		root, e := os.OpenRoot(rendered)
		if e != nil {
			http.NotFound(w, r)
			return
		}
		defer root.Close()
		relative := strings.TrimPrefix(r.URL.Path, "/")
		if relative == "" || strings.HasSuffix(relative, "/") {
			relative += "index.html"
		}
		if strings.Contains(relative, "\\") || !filepath.IsLocal(filepath.FromSlash(relative)) {
			http.NotFound(w, r)
			return
		}
		f, e := root.Open(filepath.FromSlash(relative))
		if e != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		st, e := f.Stat()
		if e != nil || !st.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		http.ServeContent(w, r, filepath.Base(relative), st.ModTime(), f)
	})}
	go func() { _ = server.Serve(listener) }()
	return server, nil
}
