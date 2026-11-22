import assert from "node:assert/strict";
import { test } from "node:test";
import {
  articleRoutes,
  assertRouteTargets,
  traceRoute,
  assertManifest,
  resolveRoute,
  emptyManifest,
} from "../../../shared/studio-routing.ts";
import {
  makeRequest,
  listSite,
  newDraft,
  newWorkspace,
  parseProposal,
} from "./domain.ts";

const base = "a".repeat(40);
const site = {
  base,
  defaultLayout: "standard",
  manifest: JSON.stringify(emptyManifest()),
  posts: [],
};
const calc = parseProposal(
  JSON.stringify({
    kind: "component",
    id: "result-card",
    name: "实验结果卡",
    fields: [{ key: "result", label: "结果", default: "42" }],
    code: "export default function Result() { return null; }",
  }),
  "component",
  [],
);

test("routing inherits in order and keeps the public path", () => {
  const m = emptyManifest();
  m.defaults.article = "journal";
  m.sections.research = { article: "technical" };
  m.overrides["/posts/entry/"] = "standard";
  m.assignments.entry = "research";
  const input = { kind: "article", slug: "entry" } as const;
  assert.equal(resolveRoute(m, input).source, "page");
  delete m.overrides["/posts/entry/"];
  assert.equal(
    resolveRoute(m, { ...input, legacy: "standard" }).source,
    "legacy",
  );
  assert.equal(resolveRoute(m, input).template, "technical");
  delete m.sections.research;
  assert.deepEqual(resolveRoute(m, input), {
    kind: "article",
    path: "/posts/entry/",
    template: "journal",
    source: "site",
    section: "research",
  });
  assert.throws(
    () =>
      articleRoutes(
        [
          { id: "entry", data: {} },
          { id: "entry", data: {} },
        ],
        m,
      ),
    /Duplicate/,
  );
  m.defaults.list = "journal";
  assert.throws(() => assertManifest(m, () => false), /incompatible/);
});

test("proposal versions are immutable and use constrained filenames", () => {
  const proposal = {
    kind: "component",
    id: "result-card",
    name: "结果",
    fields: [],
    code: "export default function Result(){ return null; }",
  };
  assert.equal(
    parseProposal(JSON.stringify(proposal), "component", [calc.key]).key,
    "result-card-v2",
  );
  assert.throws(
    () =>
      parseProposal(
        JSON.stringify({ ...proposal, id: "../outside" }),
        "component",
        [],
      ),
    /缺少/,
  );
  assert.throws(
    () =>
      parseProposal(
        JSON.stringify({
          ...proposal,
          fields: [{ key: "constructor", label: "非法", default: "" }],
        }),
        "component",
        [],
      ),
    /字段无效/,
  );
});

test("publishes exact custom component version, formula, and content-addressed assets", () => {
  const draft = newDraft("test-abc");
  const image = "a".repeat(64) + ".png";
  Object.assign(draft, {
    slug: "example",
    title: "中文标题",
    description: "摘要",
    date: "2026-11-20",
    cover: `/__studio_assets/${image}`,
    blocks: [
      { type: "paragraph" },
      { type: "formula", props: { latex: "\\frac{a}{b}" } },
      {
        type: "studioComponent",
        props: {
          packageKey: calc.key,
          values: JSON.stringify({ result: "<script>" }),
        },
      },
    ],
  });
  const workspace = newWorkspace();
  workspace.packages[calc.key] = calc;
  workspace.packages["unused-v1"] = { ...calc, key: "unused-v1" };
  const req = makeRequest({
    site,
    workspace,
    draft,
    markdown: () => "> quote {not code}\n\n`{code}`",
  });
  assert.equal(req.target, "/posts/example/");
  assert.deepEqual(req.assets, [image]);
  assert.ok(req.files["src/studio-generated/components/result-card-v1.tsx"]);
  assert.equal(Object.keys(req.files).length, 4);
  assert.ok(req.files["src/studio-documents/test-abc.json"]);
  const mdx = req.files["src/content/posts/example.mdx"];
  assert.match(mdx, /> quote &#123;not code&#125;/);
  assert.match(mdx, /`\{code\}`/);
  assert.match(mdx, /\$\$\n\\frac\{a\}\{b\}\n\$\$/);
  assert.match(mdx, /client:visible/);
  assert.match(mdx, /studioDraftId: test-abc/);
  assert.ok(!mdx.includes("<script>"));
});

test("publishes SVG cover references in the post and editable snapshot", () => {
  const draft = newDraft("cover-draft");
  const key = "b".repeat(64) + ".svg";
  Object.assign(draft, {
    slug: "cover-example",
    title: "封面测试",
    description: "渐变预设测试",
    cover: `/__studio_assets/${key}`,
  });
  const request = makeRequest({
    site,
    workspace: newWorkspace(),
    draft,
    markdown: () => "正文",
  });
  const mdx = request.files["src/content/posts/cover-example.mdx"];
  const doc = request.files["src/studio-documents/cover-draft.json"];
  assert.deepEqual(request.assets, [key]);
  assert.ok(mdx.includes(`cover: /studio-media/${key}`));
  assert.ok(doc.includes(`"cover": "/studio-media/${key}"`));
  assert.ok(!doc.includes("/__studio_assets/"));
});

test("site-only release does not expose local draft paths, and may preview an existing article", () => {
  const baseline = {
    ...site,
    posts: [
      { path: "src/content/posts/real.md", header: "title: Real article" },
    ],
  };
  const workspace = newWorkspace();
  workspace.routing = emptyManifest();
  workspace.base = base;
  workspace.routing.overrides["/posts/private/"] = "journal";
  assert.throws(
    () => makeRequest({ site: baseline, workspace, markdown: () => "" }),
    /未发布的草稿/,
  );
  delete workspace.routing.overrides["/posts/private/"];
  workspace.routing.overrides["/posts/real/"] = "journal";
  const request = makeRequest({
    site: baseline,
    workspace,
    previewPath: "/posts/real/",
    markdown: () => "",
  });
  assert.equal(request.slug, "");
  assert.equal(request.target, "/posts/real/");
  assert.deepEqual(Object.keys(request.files), ["src/studio-publication.json"]);
});

test("OpenAI supports both page kinds and restoring a rule immediately resolves inheritance", () => {
  const m = emptyManifest();
  m.defaults = { list: "openai", article: "openai" };
  m.sections.notes = { article: "technical" };
  m.overrides["/posts/note/"] = "journal";
  assertManifest(m, () => false);
  assertRouteTargets(m, ["note"]);
  assert.equal(resolveRoute(m, { kind: "list" }).template, "openai");
  const input = { kind: "article", slug: "note", section: "notes" } as const;
  assert.deepEqual(
    traceRoute(m, input).candidates.map((entry) => entry.template),
    ["journal", undefined, "technical", "openai", "standard"],
  );
  delete m.overrides["/posts/note/"];
  assert.equal(resolveRoute(m, input).source, "section");
  delete m.sections.notes;
  assert.equal(resolveRoute(m, input).template, "openai");
  assert.throws(() => assertRouteTargets(m, ["note", "note"]), /Duplicate/);
  m.overrides["/posts/ghost/"] = "openai";
  assert.throws(() => assertRouteTargets(m, ["note"]), /不存在/);
});

test("the published YhkLab default applies to inherited articles only", async () => {
  const { readFile } = await import("node:fs/promises");
  const m = JSON.parse(await readFile(new URL("../../../src/studio-publication.json", import.meta.url), "utf8"));
  assertManifest(m, () => false);
  const article = { kind: "article", slug: "article" } as const;
  assert.deepEqual(resolveRoute(m, article), {
    path: "/posts/article/", kind: "article", section: undefined,
    template: "yhklab", source: "site",
  });
  assert.equal(resolveRoute(m, { kind: "list" }).template, "yhklab");
  assert.equal(resolveRoute(m, { ...article, legacy: "journal" }).template, "journal");
  m.overrides["/posts/article/"] = "openai";
  assert.equal(resolveRoute(m, article).template, "openai");
  delete m.overrides["/posts/article/"];
  assert.equal(resolveRoute(m, article).template, "yhklab");
  assert.doesNotThrow(() => assertManifest({ ...m, defaults: { list: "yhklab" } }, () => false));
});

test("existing routes honor Astro-style slugs and unchanged previews are not publication requests", () => {
  const existing = {
    ...site,
    posts: [
      {
        path: "src/content/posts/Notes & Links/index.mdx",
        header: "title: Notes",
      },
      {
        path: "src/content/posts/old.md",
        header: "title: Named\nslug: new-path",
      },
    ],
  };
  assert.deepEqual(
    listSite(existing).map((p) => p.slug),
    ["notes--links", "new-path"],
  );
  const req = makeRequest({
    site: existing,
    workspace: newWorkspace(),
    previewPath: "/posts/new-path/",
    markdown: () => "",
  });
  assert.equal(req.previewOnly, true);
  assert.deepEqual(req.files, {});
  assert.throws(
    () =>
      makeRequest({
        site: existing,
        workspace: newWorkspace(),
        previewPath: "/posts/old/",
        markdown: () => "",
      }),
    /不是已知/,
  );
});
