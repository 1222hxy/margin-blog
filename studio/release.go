package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type pull struct {
	Number         int
	HTMLURL        string `json:"html_url"`
	State          string
	Merged         bool
	Mergeable      *bool
	MergeableState string `json:"mergeable_state"`
	MergeCommitSHA string `json:"merge_commit_sha"`
	Head           struct {
		Sha, Ref string
		Repo     struct {
			FullName string `json:"full_name"`
		}
	}
	Base struct{ Sha, Ref string }
}

func ghJSON(ctx context.Context, dir, endpoint string, body any, dst any) error {
	args := []string{"api", "-H", "Accept: application/vnd.github+json", endpoint}
	var input []byte
	if body != nil {
		var err error
		input, err = json.Marshal(body)
		if err != nil {
			return err
		}
		args = append(args, "--method", "PUT", "--input", "-")
	}
	cmd := command(ctx, dir, "gh", args...)
	if input != nil {
		cmd.Stdin = bytes.NewReader(input)
	}
	raw, e := output(cmd)
	if e != nil {
		return e
	}
	return json.Unmarshal([]byte(raw), dst)
}
func (s *Studio) saveRelease(r Release) error {
	b, _ := json.Marshal(r)
	_, e := s.db.Exec("INSERT INTO releases VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value", r.ID, string(b), time.Now().UTC().Format(time.RFC3339Nano))
	return e
}
func (s *Studio) ListReleases() ([]json.RawMessage, error) {
	return s.collect("SELECT value FROM releases ORDER BY created DESC")
}
func (s *Studio) release(id string) (Release, error) {
	var r Release
	var b string
	e := s.db.QueryRow("SELECT value FROM releases WHERE id=?", id).Scan(&b)
	if e != nil {
		return r, e
	}
	e = json.Unmarshal([]byte(b), &r)
	return r, e
}

func (s *Studio) CreateRelease(id string) (Release, error) {
	s.releaseMu.Lock()
	defer s.releaseMu.Unlock()
	if r, e := s.release(id); e == nil {
		return r, nil
	}
	s.previewMu.Lock()
	candidate, ok := s.previews[id]
	s.previewMu.Unlock()
	if !ok {
		return Release{}, errors.New("预览已失效，请重新预览")
	}
	if candidate.request.PreviewOnly {
		return Release{}, errors.New("当前预览没有待发布的改动")
	}
	cfg, e := s.GetSettings()
	if e != nil {
		return Release{}, e
	}
	if cfg.Repo != candidate.repo || cfg.ProductionURL != candidate.production {
		return Release{}, errors.New("仓库或生产站点设置已变化，请重新预览")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	origin, e := gitOutput(ctx, cfg.Repo, "remote", "get-url", "origin")
	if e != nil {
		return Release{}, e
	}
	match := originFormat.FindStringSubmatch(origin)
	if match == nil {
		return Release{}, errors.New("发布只支持 GitHub origin；请检查仓库配置")
	}
	repo := match[1]
	var repoInfo struct {
		DefaultBranch string `json:"default_branch"`
	}
	if e = ghJSON(ctx, cfg.Repo, "repos/"+repo, nil, &repoInfo); e != nil {
		return Release{}, fmt.Errorf("无法读取 GitHub 仓库，请先 gh auth login：%w", e)
	}
	if repoInfo.DefaultBranch != "main" {
		return Release{}, errors.New("首期只支持通过 main 分支部署")
	}
	var remote struct{ Sha string }
	if e = ghJSON(ctx, cfg.Repo, "repos/"+repo+"/commits/main", nil, &remote); e != nil {
		return Release{}, e
	}
	if remote.Sha != candidate.request.Base {
		return Release{}, errors.New("预览基线与 GitHub main 不一致；更新本地已提交基线后重新预览")
	}
	branch := "studio/release-" + id
	r := Release{ID: id, Title: candidate.request.Title, Slug: candidate.request.Slug, Target: candidate.request.Target, Repository: repo, Base: remote.Sha, Branch: branch, Production: cfg.ProductionURL, State: "checking"}
	parent := filepath.Join(s.home, "publish")
	if e = os.MkdirAll(parent, 0700); e != nil {
		return Release{}, e
	}
	stage, e := os.MkdirTemp(parent, "candidate-")
	if e != nil {
		return Release{}, e
	}
	defer removeChild(parent, filepath.Base(stage))
	git := func(args ...string) (string, error) { return gitOutput(ctx, stage, args...) }
	if _, e = git("clone", "--shared", "--no-checkout", "--local", "--", cfg.Repo, "."); e != nil {
		return Release{}, e
	}
	if _, e = git("-c", "core.autocrlf=false", "checkout", "--detach", candidate.request.Base); e != nil {
		return Release{}, e
	}
	if e = materialize(stage, candidate.blobs); e != nil {
		return Release{}, e
	}
	if _, e = git(append([]string{"-c", "core.autocrlf=false", "add", "--"}, candidate.info.Files...)...); e != nil {
		return Release{}, e
	}
	for name, want := range candidate.blobs {
		// Check the staged Git blob rather than the working file: .gitattributes
		// and filters must not silently alter the successful preview snapshot.
		cmd := command(ctx, stage, "git", "show", ":"+name)
		got, err := cmd.Output()
		if want == nil && err != nil {
			continue
		}
		if err != nil || !bytes.Equal(want, got) {
			return Release{}, fmt.Errorf("Git 暂存内容与预览不一致：%s", name)
		}
	}
	name, e := gitOutput(ctx, cfg.Repo, "config", "user.name")
	if e != nil || name == "" {
		return Release{}, errors.New("请为博客仓库配置 Git user.name")
	}
	email, e := gitOutput(ctx, cfg.Repo, "config", "user.email")
	if e != nil || email == "" {
		return Release{}, errors.New("请为博客仓库配置 Git user.email")
	}
	commit := command(ctx, stage, "git", "-c", "core.hooksPath="+filepath.Join(stage, ".git", "no-hooks"), "-c", "commit.gpgsign=false", "commit", "-m", "Publish: "+r.Title)
	stamp := candidate.created.Format(time.RFC3339)
	commit.Env = append(os.Environ(), "GIT_AUTHOR_DATE="+stamp, "GIT_COMMITTER_DATE="+stamp, "GIT_AUTHOR_NAME="+name, "GIT_COMMITTER_NAME="+name, "GIT_AUTHOR_EMAIL="+email, "GIT_COMMITTER_EMAIL="+email)
	if _, e = output(commit); e != nil {
		return Release{}, fmt.Errorf("提交失败：%w", e)
	}
	r.Head, e = git("rev-parse", "HEAD")
	if e != nil {
		return Release{}, e
	}
	// A retry creates the same commit. Adopt an existing PR only if it still
	// describes this exact candidate (e.g. if its prior SQLite write failed).
	var existing []pull
	selector := url.QueryEscape(strings.Split(repo, "/")[0] + ":" + branch)
	if e = ghJSON(ctx, cfg.Repo, "repos/"+repo+"/pulls?state=open&head="+selector, nil, &existing); e != nil {
		return Release{}, e
	}
	if len(existing) > 0 {
		pr := existing[0]
		if len(existing) != 1 || pr.Head.Sha != r.Head || pr.Base.Sha != r.Base || pr.Base.Ref != "main" || pr.Number < 1 {
			return Release{}, errors.New("此候选已存在不同的远程 PR，请到 GitHub 检查")
		}
		r.Number, r.PRURL = pr.Number, pr.HTMLURL
		return r, s.saveRelease(r)
	}
	if _, e = git("push", "--", origin, "HEAD:refs/heads/"+branch); e != nil {
		return Release{}, e
	}
	result, e := output(command(ctx, stage, "gh", "pr", "create", "--repo", repo, "--head", branch, "--base", "main", "--title", "Publish: "+r.Title, "--body", "MARGIN Studio release `"+id+"`. The files are the explicitly previewed publication snapshot."))
	if e != nil {
		return Release{}, e
	}
	fields := strings.Fields(result)
	if len(fields) == 0 {
		return Release{}, errors.New("GitHub 没有返回 PR 地址")
	}
	r.PRURL = fields[len(fields)-1]
	prPrefix := "https://github.com/" + repo + "/pull/"
	if !strings.HasPrefix(r.PRURL, prPrefix) {
		return Release{}, errors.New("无法识别 PR 地址")
	}
	r.Number, e = strconv.Atoi(strings.TrimPrefix(r.PRURL, prPrefix))
	if e != nil || r.Number < 1 {
		return Release{}, errors.New("无法识别 PR 编号")
	}
	if e = s.saveRelease(r); e != nil {
		return Release{}, e
	}
	return r, nil
}
func (s *Studio) inspect(ctx context.Context, r Release) (Release, error) {
	var pr pull
	if e := ghJSON(ctx, "", "repos/"+r.Repository+"/pulls/"+strconv.Itoa(r.Number), nil, &pr); e != nil {
		return r, e
	}
	r.Ready = false
	r.URL = ""
	if pr.Merged {
		if pr.Head.Sha != r.Head {
			r.State = "changed"
			r.Detail = "合并的不是已验证提交"
			return r, nil
		}
		wasVerified := r.State == "live"
		r.State = "deploying"
		r.Detail = "PR 已合并，等待线上版本响应。"
		if wasVerified || verifyLive(ctx, r) {
			r.State = "live"
			r.URL = strings.TrimRight(r.Production, "/") + r.Target
			r.Detail = "线上版本已验证。"
			return r, nil
		}
		if shaFormat.MatchString(pr.MergeCommitSHA) {
			var status struct {
				Runs []struct{ Status, Conclusion string } `json:"workflow_runs"`
			}
			api := "repos/" + r.Repository + "/actions/workflows/studio-deploy.yml/runs?event=push&per_page=5&head_sha=" + pr.MergeCommitSHA
			if ghJSON(ctx, "", api, nil, &status) == nil && len(status.Runs) > 0 && status.Runs[0].Status == "completed" {
				switch status.Runs[0].Conclusion {
				case "success":
					r.Detail = "部署流程已结束，但生产站点未返回这次发布版本；请检查生产站点地址和部署设置。"
				case "skipped":
					r.State = "deployFailed"
					r.Detail = "部署被跳过；请检查 STUDIO_DEPLOY_ENABLED 或 GitHub 环境配置。"
				default:
					r.State = "deployFailed"
					r.Detail = "部署流程未成功：" + status.Runs[0].Conclusion
				}
			}
		}
		return r, nil
	}
	if pr.State != "open" {
		r.State = "closed"
		r.Detail = "PR 已关闭，未发布。"
		return r, nil
	}
	if pr.Head.Sha != r.Head || pr.Head.Ref != r.Branch || !strings.EqualFold(pr.Head.Repo.FullName, r.Repository) || pr.Base.Ref != "main" || pr.Base.Sha != r.Base {
		r.State = "changed"
		r.Detail = "PR 提交或生产基线已变，请更新仓库并重新预览。"
		return r, nil
	}
	var checks struct {
		Runs []struct {
			Name, Status, Conclusion string
			HeadSHA                  string `json:"head_sha"`
			App                      struct{ Slug string }
		} `json:"check_runs"`
	}
	if e := ghJSON(ctx, "", "repos/"+r.Repository+"/commits/"+r.Head+"/check-runs?filter=latest&per_page=100", nil, &checks); e != nil {
		return r, e
	}
	found := false
	for _, c := range checks.Runs {
		if c.Name != "build" || c.App.Slug != "github-actions" || c.HeadSHA != r.Head {
			continue
		}
		found = true
		if c.Status != "completed" {
			r.State = "checking"
			r.Detail = "等待 GitHub build 检查。"
			return r, nil
		}
		if c.Conclusion != "success" {
			r.State = "failed"
			r.Detail = "GitHub build 检查未通过：" + c.Conclusion
			return r, nil
		}
	}
	switch {
	case !found:
		r.State = "checking"
		r.Detail = "还没有当前提交的 GitHub build 检查结果。"
	case pr.Mergeable != nil && !*pr.Mergeable:
		r.State = "failed"
		r.Detail = "PR 有合并冲突。"
	case pr.Mergeable == nil || pr.MergeableState != "clean" && pr.MergeableState != "has_hooks":
		r.State = "checking"
		r.Detail = "构建已通过，等待 GitHub 允许合并。"
	default:
		r.State = "ready"
		r.Ready = true
		r.Detail = "当前预览提交的检查已通过。"
	}
	return r, nil
}
func (s *Studio) RefreshRelease(id string) (Release, error) {
	s.releaseMu.Lock()
	defer s.releaseMu.Unlock()
	r, e := s.release(id)
	if e != nil {
		return r, e
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	r, e = s.inspect(ctx, r)
	if e != nil {
		return r, e
	}
	return r, s.saveRelease(r)
}
func (s *Studio) MergeRelease(id, expectedHead string) (Release, error) {
	s.releaseMu.Lock()
	defer s.releaseMu.Unlock()
	r, e := s.release(id)
	if e != nil {
		return r, e
	}
	if r.Head != expectedHead {
		return r, errors.New("提交已经变化，需要重新确认")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 35*time.Second)
	defer cancel()
	r, e = s.inspect(ctx, r)
	if e != nil {
		return r, e
	}
	if !r.Ready {
		return r, errors.New(r.Detail)
	}
	var result struct {
		Merged  bool
		Message string
	}
	if e = ghJSON(ctx, "", "repos/"+r.Repository+"/pulls/"+strconv.Itoa(r.Number)+"/merge", map[string]string{"sha": r.Head, "merge_method": "squash"}, &result); e != nil {
		return r, e
	}
	if !result.Merged {
		return r, fmt.Errorf("GitHub 拒绝合并：%s", result.Message)
	}
	r.State = "deploying"
	r.Ready = false
	r.Detail = "PR 已合并，等待部署。"
	return r, s.saveRelease(r)
}
func verifyLive(ctx context.Context, r Release) bool {
	u, e := endpoint(r.Production, false)
	if e != nil {
		return false
	}
	u.Path = "/studio-release.json"
	u.RawQuery = "edition=" + r.ID
	c := http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	req, e := http.NewRequestWithContext(ctx, "GET", u.String(), nil)
	if e != nil {
		return false
	}
	req.Header.Set("Cache-Control", "no-cache")
	res, e := c.Do(req)
	if e != nil {
		return false
	}
	defer res.Body.Close()
	var edition Edition
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 2048)).Decode(&edition) != nil || edition.ID != r.ID || edition.Target != r.Target {
		return false
	}
	u.Path = edition.Target
	u.RawQuery = ""
	req, e = http.NewRequestWithContext(ctx, "GET", u.String(), nil)
	if e != nil {
		return false
	}
	page, e := c.Do(req)
	if e != nil {
		return false
	}
	defer page.Body.Close()
	return page.StatusCode == 200
}
