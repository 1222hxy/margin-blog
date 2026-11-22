import {
  compileSiteMap,
  isNativePageTemplate,
} from "../../../shared/site-map.ts";
import { stringify, parse } from "yaml";
import { slug as githubSlug } from "github-slugger";
import {
  emptyManifest,
  assertManifest,
  assertRouteTargets,
  managedRoute,
  keyPattern,
  resolveRoute,
  type RoutingManifest,
  type PackageInfo,
  type PageKind,
} from "../../../shared/studio-routing.ts";
export { resolveRoute, emptyManifest };
export type { RoutingManifest, PageKind };
export type JsonBlock = {
  id?: string;
  type?: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: JsonBlock[];
};
export type Draft = {
  id: string;
  slug: string;
  title: string;
  description: string;
  date: string;
  section: string;
  isDraft?: boolean;
  tags: string;
  cover: string;
  blocks: JsonBlock[];
  updated: string;
};
export type LocalPackage = PackageInfo & {
  key: string;
  files: Record<string, string>;
};
export type Workspace = {
  theme: "light" | "dark";
  packages: Record<string, LocalPackage>;
  routing: RoutingManifest | null;
  base?: string;
  mapPositions?: Record<string, { x: number; y: number }>;
  autoSync?: boolean;
  syncBase?: string;
  syncFiles?: Record<string, string | null>;
  syncBaseline?: Record<string, string | null>;
  syncLocalBaseline?: Record<string, string | null>;
};
export type Settings = {
  repo: string;
  productionUrl: string;
  apiRoot: string;
  model: string;
};
export type SiteSource = { path: string; header: string; pending?: boolean };
export type SiteState = {
  base: string;
  manifest: string;
  posts: SiteSource[];
  defaultLayout: string;
  compatibleWorkspaceBase?: string;
};
export type SitePost = {
  slug: string;
  title: string;
  section?: string;
  legacy?: string;
  managed: boolean;
  pending?: boolean;
  draftId?: string;
  path: string;
  tags: string[];
  date: string;
};
export type BuildRequest = {
  deleted?: string[];
  base: string;
  slug: string;
  title: string;
  target: string;
  files: Record<string, string>;
  assets: string[];
  previewOnly?: boolean;
};
export type Preview = {
  id: string;
  url: string;
  base: string;
  files: string[];
};
export type BuildStatus = {
  state: "running" | "success" | "failed";
  output: string;
  offset: number;
  truncated: boolean;
  more: boolean;
  error?: string;
  result?: Preview;
};
export type Release = {
  id: string;
  slug: string;
  title: string;
  target: string;
  number: number;
  prUrl: string;
  repository: string;
  head: string;
  state: string;
  detail: string;
  url: string;
  ready: boolean;
};
const mediaKey = /^[a-f0-9]{64}\.(png|jpg|webp|gif|svg)$/;
const assetPrefix = "/__studio_assets/";
const componentPath = (key: string) =>
  `src/studio-generated/components/${key}.tsx`;
const templatePath = (key: string, kind: PageKind) =>
  `src/studio-generated/templates/${key}/${kind}.astro`;
const postFile = (slug: string) => `src/content/posts/${slug}.mdx`;
const manifestFile = "src/studio-publication.json";
const letters = /^[a-z][a-z0-9-]{0,40}$/;
const flatSlug = /^[a-z0-9][a-z0-9-]{0,95}$/;
export const fieldKey = /^[a-z][a-zA-Z0-9_]{0,35}$/;
export const protectedKeys = new Set(["constructor", "prototype", "__proto__"]);
export function newDraft(draftId = crypto.randomUUID()): Draft {
  const now = new Date();
  const date = new Date(now.valueOf() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  return {
    id: draftId,
    slug: `draft-${draftId.slice(0, 8)}`,
    title: "",
    description: "",
    date,
    section: "",
    tags: "",
    cover: "",
    blocks: [],
    updated: now.toISOString(),
  };
}
export const newWorkspace = (): Workspace => ({
  theme: "light",
  packages: {},
  routing: null,
});
export function listSite(site: SiteState): SitePost[] {
  return site.posts.flatMap((f) => {
    const data = parse(f.header) as Record<string, unknown> | null;
    if (!data || data.draft === true || typeof data.title !== "string")
      return [];
    const slug = data.slug
      ? String(data.slug)
      : f.path
          .replace(/^src\/content\/(posts|tsx)\//, "")
          .replace(/\.(md|mdx|json)$/, "")
          .split("/")
          .map((segment) => githubSlug(segment))
          .join("/")
          .replace(/\/index$/, "");
    return [
      {
        slug,
        title: data.title,
        section: typeof data.section === "string" ? data.section : undefined,
        legacy: typeof data.template === "string" ? data.template : undefined,
        managed: data.studioManaged === true,
        pending: f.pending ?? false,
        draftId:
          typeof data.studioDraftId === "string"
            ? data.studioDraftId
            : undefined,
        path: f.path,
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
        date: String(data.date ?? ""),
      },
    ];
  });
}
export function readManifest(site: SiteState): RoutingManifest {
  const manifest = JSON.parse(site.manifest) as RoutingManifest;
  assertManifest(manifest, () => true);
  return manifest;
}
export function parseProposal(
  raw: string,
  kind: "component" | "template",
  keys: string[],
): LocalPackage {
  const fenced = raw.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(fenced?.[1] ?? raw);
  } catch {
    throw Error("模型没有返回有效 JSON，请重试。");
  }
  if (
    !p ||
    p.kind !== kind ||
    typeof p.id !== "string" ||
    !letters.test(p.id) ||
    p.id.endsWith("-") ||
    p.id.includes("--") ||
    typeof p.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 70
  )
    throw Error("提案缺少有效的类型、ID 或名称。");
  const id = p.id;
  const latest = keys.reduce((n, k) => {
    const prefix = id + "-v";
    return k.startsWith(prefix) &&
      keyPattern.test(k) &&
      /^[0-9]+$/.test(k.slice(prefix.length))
      ? Math.max(n, Number(k.slice(prefix.length)))
      : n;
  }, 0);
  const key = `${id}-v${latest + 1}`;
  const source = (x: unknown) => {
    if (
      typeof x !== "string" ||
      !x.trim() ||
      x.length > 90000 ||
      /^```/.test(x.trim())
    )
      throw Error("生成的源码为空、太长或仍包含 Markdown 围栏。");
    return x.replaceAll("\r\n", "\n").trim() + "\n";
  };
  if (kind === "template") {
    const article = source(p.article);
    if (!/<slot\b/.test(article))
      throw Error("文章模板必须包含用于呈现正文的 <slot />。");
    return {
      kind,
      key,
      name: p.name.trim(),
      files: {
        [templatePath(key, "article")]: article,
        [templatePath(key, "list")]: source(p.list),
      },
    };
  }
  if (!Array.isArray(p.fields) || p.fields.length > 16)
    throw Error("组件需提供字段数组（最多 16 项）。");
  const names = new Set<string>();
  const fields = p.fields.map(
    (f: PackageInfo["fields"] extends (infer T)[] | undefined ? T : never) => {
      if (
        !f ||
        typeof f.key !== "string" ||
        !fieldKey.test(f.key) ||
        protectedKeys.has(f.key) ||
        names.has(f.key) ||
        typeof f.label !== "string" ||
        !f.label.trim() ||
        f.label.length > 80 ||
        typeof f.default !== "string" ||
        f.default.length > 3000
      )
        throw Error("组件字段无效或有重复。");
      names.add(f.key);
      return { key: f.key, label: f.label, default: f.default };
    },
  );
  return {
    kind,
    key,
    name: p.name.trim(),
    fields,
    files: { [componentPath(key)]: source(p.code) },
  };
}
export function agentMessages(kind: "component" | "template", prompt: string) {
  const contract =
    kind === "component"
      ? `Return ONLY strict JSON {"kind":"component","id":"english-kebab-case","name":"display name","fields":[{"key":"fieldName","label":"label","default":"text"}],"code":"React TSX source"}. Export default React component taking {values}: {values: Record<string,string>}. Access only declared fields. You may import from react and lucide-react. The module is rendered through Astro with client:visible; SSR must work. Use semantic HTML, responsive layout, light/dark colors via inherited CSS, and accessible interactions.`
      : `Return ONLY strict JSON {"kind":"template","id":"english-kebab-case","name":"display name","article":"complete Astro source","list":"complete Astro source"}. Begin each frontmatter with a type-only import from "../../../lib/studio-template-contract", importing StudioArticleProps for article.astro or StudioListProps for list.astro, and declare type Props = StudioArticleProps; or type Props = StudioListProps; before using Astro.props. The article receives Astro.props.article {slug,url,title,description,date,tags,cover,section,author}, headings {depth,slug,text}[], related (same public post shape) and MUST render the article body through <slot />. The list receives Astro.props.posts {slug,url,title,description,date,tags,cover,section}[] and tags string[]. Use one h1 per template. Layout can vary. The outer site frame and SEO are handled by the host. Put styles in Astro <style>; make it responsive and legible in dark/light without wrapping Base or html/body.`;
  return [
    {
      role: "system",
      content: `You generate publication UI for a personal Astro blog. Output only the requested files inside JSON. No filesystem, process, fetch, external services, secrets, new dependencies, scripts, deployment, or configuration changes. ${contract}`,
    },
    { role: "user", content: prompt.trim() },
  ];
}
export function packageValues(pkg: PackageInfo): Record<string, string> {
  return Object.fromEntries((pkg.fields ?? []).map((f) => [f.key, f.default]));
}
export function readValues(raw: unknown): Record<string, string> {
  try {
    const p = JSON.parse(String(raw));
    return Object.fromEntries(
      Object.entries(p).filter(
        ([k, v]) =>
          fieldKey.test(k) && !protectedKeys.has(k) && typeof v === "string",
      ),
    ) as Record<string, string>;
  } catch {
    return {};
  }
}
// Escape MDX expressions in rich text without touching fenced/inline code, links, or escaped characters.
function escapeExpressions(markdown: string): string {
  let fence = "";
  return markdown
    .split("\n")
    .map((line) => {
      const start = line.match(/^\s*(`{3,}|~{3,})/);
      if (start) {
        if (!fence) fence = start[1];
        else if (start[1][0] === fence[0] && start[1].length >= fence.length)
          fence = "";
        return line;
      }
      if (fence) return line;
      return line.replace(
        /(\\.|(`+).*?\2)|([{}<])/g,
        (all, keep, _ticks, char) =>
          keep ??
          { "{": "&#123;", "}": "&#125;", "<": "&lt;", ">": "&gt;" }[
            char as "{" | "}" | "<" | ">"
          ] ??
          all,
      );
    })
    .join("\n");
}
export function makeRequest(opts: {
  site: SiteState;
  workspace: Workspace;
  draft?: Draft;
  previewPath?: string;
  markdown: (blocks: JsonBlock[]) => string;
}): BuildRequest {
  const { site, workspace, draft, markdown } = opts;
  if (workspace.routing && workspace.base !== site.base)
    throw Error("站点设置基于旧提交，请先重新加载并同步站点设置。");
  const manifest = structuredClone(workspace.routing ?? readManifest(site));
  const published = readManifest(site);
  const publicSlugs = listSite(site).map((p) => p.slug);
  if (draft && !publicSlugs.includes(draft.slug.trim()))
    publicSlugs.push(draft.slug.trim());
  if (!manifest.siteMap) assertRouteTargets(manifest, publicSlugs);
  if (opts.previewPath && !manifest.siteMap) {
    const route = managedRoute(opts.previewPath);
    if (!route || (route.slug && !publicSlugs.includes(route.slug)))
      throw Error("预览地址不是已知文章页面");
  }
  const files: Record<string, string> = Object.fromEntries(
    Object.entries(workspace.syncFiles ?? {}).filter(
      (entry): entry is [string, string] => entry[1] !== null,
    ),
  );
  const assets = new Set<string>();
  const include = (key: string, kind: "component" | "template") => {
    if (
      Object.hasOwn(published.packages, key) &&
      published.packages[key].kind === kind
    )
      return;
    const pkg = workspace.packages[key];
    if (!keyPattern.test(key) || pkg?.kind !== kind)
      throw Error(`找不到${kind === "component" ? "组件" : "模板"} ${key}`);
    manifest.packages[key] = {
      kind,
      name: pkg.name,
      ...(pkg.fields ? { fields: pkg.fields } : {}),
    };
    Object.assign(files, pkg.files);
  };
  for (const value of [
    ...(manifest.siteMap?.nodes.map((n) => n.template) ?? []),
    ...Object.values(manifest.defaults),
    ...Object.values(manifest.overrides),
    ...Object.values(manifest.sections).flatMap((r) => Object.values(r)),
  ]) {
    if (value && keyPattern.test(value)) include(value, "template");
  }
  function useAsset(src: string) {
    if (src.startsWith(assetPrefix)) {
      const key = src.slice(assetPrefix.length);
      if (!mediaKey.test(key)) throw Error("引用的图片无效");
      assets.add(key);
      return "/studio-media/" + key;
    }
    if (
      src &&
      !/^https?:\/\//i.test(src) &&
      !(src.startsWith("/") && !src.startsWith("//"))
    )
      throw Error("图片必须是本地导入、站点内路径或 HTTP(S) 地址");
    return src;
  }
  let title = "更新站点模板";
  if (draft) {
    if (draft.isDraft)
      throw Error(
        "这篇文章设置为私人草稿，请在 /文章配置 中取消后再创建发布预览。",
      );
    title = draft.title.trim();
    const desc = draft.description.trim();
    const slug = draft.slug.trim();
    if (!title || !desc) throw Error("发布前请填写标题和摘要。");
    if (!flatSlug.test(slug))
      throw Error("请填写有效的英文 URL slug（小写字母、数字或横线）。");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
      Number.isNaN(Date.parse(draft.date))
    )
      throw Error("请输入有效的发布日期。");
    for (const existing of listSite(site).filter((p) => p.slug === slug)) {
      if (
        !existing.managed ||
        existing.draftId !== draft.id ||
        existing.path !== postFile(slug)
      )
        throw Error(`文章地址已存在：/posts/${slug}/`);
    }
    const imports = new Map<string, string>();
    const paragraphs: string[] = [];
    let batch: JsonBlock[] = [];
    const replaceMedia = (s: string) =>
      s.replace(
        /\/__studio_assets\/[a-f0-9]{64}\.(?:png|jpg|webp|gif|svg)/g,
        useAsset,
      );
    const flush = () => {
      if (batch.length)
        paragraphs.push(
          replaceMedia(escapeExpressions(markdown(batch))).trim(),
        );
      batch = [];
    };
    const inspect = (block: JsonBlock) => {
      if (block.type === "image" && typeof block.props?.url === "string")
        useAsset(block.props.url);
      if (["audio", "video", "file"].includes(block.type ?? ""))
        throw Error("首期只支持图片附件，请移除视频、音频或文件块。");
      for (const child of block.children ?? []) {
        if (child.type === "studioComponent" || child.type === "formula")
          throw Error("请将组件或公式移到文章顶层后再预览。");
        inspect(child);
      }
    };
    for (const block of draft.blocks) {
      inspect(block);
      if (block.type === "formula") {
        flush();
        const formula = String(block.props?.latex ?? "").trim();
        if (!formula || formula.includes("$$"))
          throw Error("公式不能为空，也不用输入 $$ 分隔符。");
        paragraphs.push(`$$\n${formula}\n$$`);
      } else if (block.type === "studioComponent") {
        flush();
        const key = String(block.props?.packageKey ?? "");
        include(key, "component");
        const alias = imports.get(key) ?? `StudioBlock${imports.size + 1}`;
        imports.set(key, alias);
        const data = JSON.stringify(readValues(block.props?.values)).replaceAll(
          "<",
          "\\u003c",
        );
        paragraphs.push(`<${alias} values={${data}} client:visible />`);
      } else batch.push(block);
    }
    flush();
    const tags = [
      ...new Set(
        draft.tags
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    const cover = draft.cover.trim();
    const yaml = stringify({
      title,
      description: desc,
      date: draft.date,
      tags,
      draft: false,
      studioManaged: true,
      studioDraftId: draft.id,
      ...(cover ? { cover: useAsset(cover) } : {}),
      ...(draft.section.trim() ? { section: draft.section.trim() } : {}),
    });
    const declarations = [...imports]
      .map(
        ([key, alias]) =>
          `import ${alias} from "../../studio-generated/components/${key}.tsx";`,
      )
      .join("\n");
    files[`src/studio-documents/${draft.id}.json`] =
      JSON.stringify(
        {
          version: 1,
          ...draft,
          cover: cover ? useAsset(cover) : "",
          blocks: JSON.parse(replaceMedia(JSON.stringify(draft.blocks))),
        },
        null,
        2,
      ) + "\n";
    files[postFile(slug)] =
      `---\n${yaml}---\n\n${declarations ? declarations + "\n\n" : ""}${paragraphs.filter(Boolean).join("\n\n")}\n`;
  }
  if (draft) {
    const key = `src/studio-documents/${draft.id}.json`;
    const doc = JSON.parse(files[key]);
    doc.publication = files[postFile(draft.slug.trim())];
    files[key] = JSON.stringify(doc, null, 2) + "\n";
  }
  let mapTarget: string | undefined;
  if (manifest.siteMap) {
    const inputs = listSite(site)
      .filter((p) => p.managed && p.slug !== draft?.slug)
      .map((p) => ({ id: p.slug, title: p.title, tags: p.tags, date: p.date }));
    if (draft)
      inputs.push({
        id: draft.slug.trim(),
        title: draft.title,
        tags: draft.tags
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
        date: draft.date,
      });
    const result = compileSiteMap(manifest.siteMap, inputs, {
      installed: (kind, key) =>
        isNativePageTemplate(kind, key) ||
        manifest.packages[key]?.kind === "template",
      defaults: manifest.defaults,
      overrides: manifest.overrides,
    });
    mapTarget =
      opts.previewPath ??
      (draft
        ? (result.articlePaths[draft.slug.trim()] ??
          result.pages.find((p) => p.article === draft.slug.trim())?.path)
        : "/");
    if (!mapTarget || !result.pages.some((p) => p.path === mapTarget))
      throw Error("所选地址没有对应的公开页面，请检查网站地图。");
  }
  if (JSON.stringify(manifest) !== JSON.stringify(published))
    files[manifestFile] = JSON.stringify(manifest, null, 2) + "\n";
  assertManifest(
    manifest,
    (kind, key) =>
      Object.hasOwn(published.packages, key) ||
      Object.hasOwn(files, templatePath(key, kind)),
  );
  for (const raw of Object.values(files))
    for (const match of raw.matchAll(
      /\/studio-media\/([a-f0-9]{64}\.(?:png|jpg|webp|gif|svg))/g,
    ))
      assets.add(match[1]);
  const previewOnly =
    Object.keys(files).length === 0 &&
    !Object.values(workspace.syncFiles ?? {}).some((v) => v === null);
  const slug = draft?.slug.trim() ?? "";
  return {
    base: site.base,
    slug,
    title,
    target:
      mapTarget ?? opts.previewPath ?? (slug ? `/posts/${slug}/` : "/posts/"),
    files,
    assets: [...assets],
    deleted: Object.entries(workspace.syncFiles ?? {})
      .filter(([, v]) => v === null)
      .map(([p]) => p),
    ...(previewOnly ? { previewOnly } : {}),
  };
}
