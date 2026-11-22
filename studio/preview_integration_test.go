package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

// Opt-in code integration test; builds a private fixture against a committed
// Astro checkout. No desktop window, model request or GitHub write is involved.
func TestStudioReadingTemplateBuildIntegration(t *testing.T) {
	repo := os.Getenv("STUDIO_TEST_REPO")
	if repo == "" {
		t.Skip("set STUDIO_TEST_REPO to an integrated local checkout")
	}
	s, e := newStudio(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	defer s.closePreviews()
	const origin = "https://fixture.example"
	if e = s.SaveSettings(Settings{Repo: repo, ProductionURL: origin}, "", false); e != nil {
		t.Fatal(e)
	}
	site, e := s.Site()
	if e != nil {
		t.Fatal(e)
	}
	const slug = "studio-reading-fixture"
	const target = "/posts/" + slug + "/"
	var manifest map[string]any
	if e = json.Unmarshal([]byte(site.Manifest), &manifest); e != nil {
		t.Fatal(e)
	}
	manifest["packages"] = map[string]any{"fixture-island-v1": map[string]any{"name": "Fixture island", "kind": "component"}}
	manifestRaw, _ := json.Marshal(manifest)
	req := BuildRequest{Base: site.Base, Slug: slug, Title: "YhkLab fixture", Target: target, Files: map[string]string{
		manifestPath: string(manifestRaw),
		"src/studio-generated/components/fixture-island-v1.tsx": `export default function Fixture() { return <button data-fixture-island="true">Fixture island</button>; }`,
		"src/content/posts/" + slug + ".mdx":                    "---\ntitle: YhkLab fixture\ndescription: An Astro source fixture\ndate: 2026-11-20\nstudioManaged: true\nstudioDraftId: fixture-001\n---\n\nimport Fixture from '../../studio-generated/components/fixture-island-v1.tsx';\n\n## Actual heading\n\n## Another heading\n\n<Fixture client:visible />\n\n$$\na + b\n$$\n",
	}}
	build := func(req BuildRequest) (*PreviewInfo, string) {
		t.Helper()
		payload, e := json.Marshal(req)
		if e != nil {
			t.Fatal(e)
		}
		id, e := s.StartPreview(string(payload))
		if e != nil {
			t.Fatal(e)
		}
		var offset int64
		var log strings.Builder
		var result *PreviewInfo
		var liveOutput bool
		for deadline := time.Now().Add(4 * time.Minute); time.Now().Before(deadline); time.Sleep(100 * time.Millisecond) {
			status, e := s.PreviewStatus(id, offset)
			if e != nil {
				t.Fatal(e)
			}
			log.WriteString(status.Output)
			offset = status.Offset
			if status.State == "running" && status.Output != "" {
				liveOutput = true
			}
			if status.More || status.State == "running" {
				continue
			}
			if status.Error != "" {
				t.Fatalf("%s\n%s", status.Error, log.String())
			}
			result = status.Result
			break
		}
		if result == nil || !liveOutput || !strings.Contains(log.String(), "npm run build") {
			t.Fatalf("missing result or live log: %s", log.String())
		}
		return result, log.String()
	}
	result, coldLog := build(req)
	if !strings.Contains(coldLog, "执行 npm ci --ignore-scripts") {
		t.Fatalf("expected cold dependency install: %s", coldLog)
	}
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar, Timeout: 5 * time.Second}
	preview, e := url.Parse(result.URL)
	if e != nil {
		t.Fatal(e)
	}
	base := preview.Scheme + "://" + preview.Host
	check := func(address string, needles ...string) string {
		t.Helper()
		res, e := client.Get(address)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		data, e := io.ReadAll(res.Body)
		if e != nil || res.StatusCode != 200 {
			t.Fatalf("%s response %d: %v", address, res.StatusCode, e)
		}
		html := string(data)
		for _, needle := range needles {
			if !strings.Contains(html, needle) {
				t.Errorf("%s missing %q", address, needle)
			}
		}
		return html
	}
	reading := check(result.URL, `data-testid="header-bar"`, `href="#actual-heading"`, `data-toc-content`, `data-yhk-share`, `data-fixture-island="true"`, `<astro-island`, "customElements.define(\x60astro-island\x60", `application/ld+json`, `katex`, `self.__next_f.push`, origin+target)
	note := check(base+"/", `data-testid="header-bar"`, `self.__next_f.push`)
	// Identical markup is insufficient: Astro can hoist an unselected layout's
	// side-effect CSS into this route and override the original font and grid.
	stylesheets := func(html string) []string {
		var hrefs []string
		for _, link := range regexp.MustCompile(`<link\b[^>]*>`).FindAllString(html, -1) {
			if !strings.Contains(link, `rel="stylesheet"`) {
				continue
			}
			if match := regexp.MustCompile(`href="([^"]+)"`).FindStringSubmatch(link); len(match) == 2 {
				hrefs = append(hrefs, match[1])
			}
		}
		return hrefs
	}
	if actual, expected := stylesheets(reading), stylesheets(note); len(expected) == 0 || !slices.Equal(actual, expected) {
		t.Fatalf("article stylesheet list/order differs from the original reading page\narticle: %v\nreference: %v", actual, expected)
	}
	for _, href := range stylesheets(reading) {
		check(base + href)
	}
	for _, element := range []string{"header", "footer"} {
		part := func(html string) string {
			start := strings.Index(html, "<"+element+">")
			if start == -1 {
				start = strings.Index(html, "<"+element+" ")
			}
			if start == -1 {
				return ""
			}
			end := strings.Index(html[start:], "</"+element+">")
			if end == -1 {
				return ""
			}
			return html[start : start+end+len(element)+3]
		}
		if reference := part(note); reference == "" || part(reading) != reference {
			t.Fatalf("rendered %s differs from the original YhkLab reading template", element)
		}
	}
	check(base+"/posts/", `data-result`, `/posts/studio-reading-fixture/`)
	for _, old := range []string{"/posts/math-and-code/", "/posts/slow-notes/", "/notes/reading-a-graph/"} {
		res, err := client.Get(base + old)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != http.StatusNotFound {
			t.Fatalf("retired route %s still public: %d", old, res.StatusCode)
		}
	}
	// A new draft snapshot must rebuild and replace its content, not just
	// serve the previous result. It can still borrow the same dependencies.
	for path, file := range req.Files {
		if strings.HasPrefix(path, "src/content/posts/") {
			req.Files[path] = strings.ReplaceAll(file, "Actual heading", "Updated heading")
		}
	}
	warm, warmLog := build(req)
	if !strings.Contains(warmLog, "复用本地依赖缓存") || strings.Contains(warmLog, "执行 npm ci --ignore-scripts") {
		t.Fatalf("expected cache hit with no install: %s", warmLog)
	}
	if strings.Contains(check(warm.URL, `href="#updated-heading"`, `data-fixture-island="true"`), `id="actual-heading"`) {
		t.Fatal("warm preview retained outdated article source")
	}
}
