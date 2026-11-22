import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compileSiteMap,
  defaultSiteMap,
  navigationFor,
  validateSiteMap,
  resolvePage,
} from "../../../shared/site-map.ts";
import { emptyManifest } from "../../../shared/studio-routing.ts";
import { makeRequest, newDraft, newWorkspace } from "./domain.ts";
const articles = [
  { id: "one", title: "一", date: "2026-11-20", tags: ["数学", "研究"] },
  { id: "two", title: "二", date: "2026-11-19", tags: ["研究"] },
  {
    id: "secret",
    title: "私密",
    date: "2026-11-21",
    tags: ["数学"],
    draft: true,
  },
];
test("default page tree generates original-template home, list and article routes without per-article nodes", () => {
  const result = compileSiteMap(defaultSiteMap(), articles);
  assert.deepEqual(
    result.pages.map((p) => p.path),
    ["/", "/posts/", "/posts/one/", "/posts/two/"],
  );
  assert.deepEqual(
    result.navigation.map((n) => n.url),
    ["/posts/"],
  );
  assert.equal(result.navigation[0].children.length, 0);
  assert.equal(resolvePage(result, "/")?.template, "yhklab");
  assert.deepEqual(resolvePage(result, "/")?.articles, ["one", "two"]);
});
test("tag lists share canonical detail routes; tags are metadata, not category nodes", () => {
  const map = defaultSiteMap();
  map.nodes.push(
    {
      id: "math",
      kind: "list",
      title: "数学",
      path: "/topics/math/",
      tags: ["数学"],
    },
    {
      id: "math-detail",
      kind: "detail",
      title: "详情",
      path: "/posts/{slug}/",
      template: "yhklab",
    },
  );
  map.links.push(
    { id: "a", source: "home", target: "math" },
    { id: "b", source: "math", target: "math-detail" },
  );
  const result = compileSiteMap(map, articles);
  assert.deepEqual(resolvePage(result, "/topics/math/")?.articles, ["one"]);
  assert.equal(result.pages.filter((p) => p.article === "one").length, 1);
  map.nodes.find((n) => n.id === "math-detail")!.path = "/math/{slug}/";
  assert.throws(() => compileSiteMap(map, articles), /不同详情地址/);
});
test("reparenting changes navigation nesting but never rewrites page URL", () => {
  const map = defaultSiteMap();
  map.nodes.push({
    id: "about",
    kind: "page",
    title: "关于",
    path: "/about/",
    document: "one",
  });
  map.links.push({ id: "about-link", source: "home", target: "about" });
  const before = compileSiteMap(map, articles);
  map.links.find((e) => e.id === "about-link")!.source = "posts";
  const after = compileSiteMap(map, articles);
  assert.deepEqual(
    before.pages.map((p) => p.path),
    after.pages.map((p) => p.path),
  );
  assert.equal(after.navigation[0].children[0].url, "/about/");
});
test("single page template override can restore inheritance", () => {
  const map = defaultSiteMap();
  const overrides = { "/posts/one/": "openai" };
  assert.equal(
    resolvePage(compileSiteMap(map, articles, { overrides }), "/posts/one/")
      ?.template,
    "openai",
  );
  assert.equal(
    resolvePage(compileSiteMap(map, articles), "/posts/one/")?.template,
    "yhklab",
  );
});
test("invalid topology, paths, missing document and unavailable template are blocked", () => {
  for (const mutate of [
    (m: ReturnType<typeof defaultSiteMap>) =>
      m.links.push({ id: "bad", source: "detail", target: "home" }),
    (m: ReturnType<typeof defaultSiteMap>) => {
      m.nodes[1].path = "/";
    },
    (m: ReturnType<typeof defaultSiteMap>) => {
      m.nodes[1].path = "/products/folio/";
    },
    (m: ReturnType<typeof defaultSiteMap>) => {
      m.nodes[1].path = "/../secret/";
    },
    (m: ReturnType<typeof defaultSiteMap>) => {
      m.links = [];
    },
  ]) {
    const map = defaultSiteMap();
    mutate(map);
    assert.ok(validateSiteMap(map).length);
    assert.throws(() => compileSiteMap(map, articles));
  }
  assert.throws(
    () =>
      compileSiteMap(defaultSiteMap(), articles, { installed: () => false }),
    /模板/,
  );
  const map = defaultSiteMap();
  map.nodes.push({
    id: "p",
    kind: "page",
    title: "私密页面",
    path: "/private/",
    document: "secret",
  });
  map.links.push({ id: "p", source: "home", target: "p" });
  assert.throws(() => compileSiteMap(map, articles), /未发布/);
});
test("new editor article exports tags and recoverable blocks, supports custom detail route", () => {
  const manifest = {
    ...emptyManifest(),
    version: 2 as const,
    siteMap: defaultSiteMap(),
  };
  manifest.siteMap.nodes[2].path = "/writing/{slug}/";
  const site = {
    base: "a".repeat(40),
    defaultLayout: "yhklab",
    posts: [],
    manifest: JSON.stringify(manifest),
  };
  const draft = {
    ...newDraft("test-document"),
    slug: "hello",
    title: "Hello",
    description: "摘要",
    tags: "数学,研究",
    blocks: [{ type: "paragraph", content: "正文" }],
  };
  const result = makeRequest({
    site,
    workspace: newWorkspace(),
    draft,
    markdown: () => "正文",
  });
  assert.equal(result.target, "/writing/hello/");
  const source = JSON.parse(
    result.files["src/studio-documents/test-document.json"],
  );
  assert.equal(source.publication, result.files["src/content/posts/hello.mdx"]);
  assert.deepEqual(source.blocks, draft.blocks);
  assert.match(source.publication, /tags:\n  - 数学\n  - 研究/);
  assert.throws(
    () =>
      makeRequest({
        site,
        workspace: newWorkspace(),
        draft: { ...draft, isDraft: true },
        markdown: () => "",
      }),
    /私人草稿/,
  );
});
