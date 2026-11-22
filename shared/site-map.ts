/** Page topology, not a content-processing graph. Shared by Studio and Astro. */
export type PageNodeKind = "home" | "list" | "detail" | "page";
export type PageNode = {
  id: string;
  kind: PageNodeKind;
  title: string;
  path: string;
  template?: string;
  description?: string;
  tags?: string[];
  order?: "newest" | "oldest";
  document?: string;
  navigation?: boolean;
};
export type PageLink = { id: string; source: string; target: string };
export type SiteMap = {
  version: 1;
  nodes: PageNode[];
  links: PageLink[];
  retireLegacy: boolean;
};
export type MapArticle = {
  id: string;
  title: string;
  tags: string[];
  date: string;
  draft?: boolean;
  template?: string;
};
export type NavigationItem = {
  id: string;
  label: string;
  url: string;
  children: NavigationItem[];
};
export type ResolvedPage = {
  path: string;
  nodeId: string;
  kind: PageNodeKind;
  title: string;
  template: string;
  article?: string;
  articles: string[];
  source: "page" | "rule" | "site" | "builtin";
};
export type SiteMapIssue = { nodeId?: string; message: string };
export const defaultSiteMap = (): SiteMap => ({
  version: 1,
  retireLegacy: true,
  nodes: [
    { id: "home", kind: "home", title: "首页", path: "/", template: "yhklab" },
    {
      id: "posts",
      kind: "list",
      title: "全部文章",
      path: "/posts/",
      template: "yhklab",
    },
    {
      id: "detail",
      kind: "detail",
      title: "文章详情",
      path: "/posts/{slug}/",
      template: "yhklab",
      navigation: false,
    },
  ],
  links: [
    { id: "home-posts", source: "home", target: "posts" },
    { id: "posts-detail", source: "posts", target: "detail" },
  ],
});
const segment = /^[\p{L}\p{N}_-]+$/u;
export function validPagePath(path: string, dynamic = false): boolean {
  if (path === "/") return !dynamic;
  if (!path.startsWith("/") || !path.endsWith("/")) return false;
  const parts = path.slice(1, -1).split("/");
  return (
    parts.every((p) => segment.test(p) || (dynamic && p === "{slug}")) &&
    (!dynamic || parts.filter((p) => p === "{slug}").length === 1)
  );
}
export function protectedPagePath(path: string): boolean {
  return (
    /^\/(?:products|projects|notes|yhklab|_next|_astro|__studio|studio-media|themes|zh-Hans-CN)(?:\/|$)/.test(
      path,
    ) ||
    ["/search/", "/archive/", "/blog/", "/tags/", "/404/"].some(
      (p) => path === p || path.startsWith(p),
    )
  );
}
export const isNativePageTemplate = (kind: "list" | "article", key: string) =>
  key === "yhklab" || key === "openai" || (kind === "list" && key === "list");
export function validateSiteMap(
  map: SiteMap,
  installed: (
    kind: "list" | "article",
    key: string,
  ) => boolean = isNativePageTemplate,
): SiteMapIssue[] {
  const issues: SiteMapIssue[] = [];
  const error = (message: string, nodeId?: string) =>
    issues.push({ nodeId, message });
  if (
    !map ||
    map.version !== 1 ||
    !Array.isArray(map.nodes) ||
    !Array.isArray(map.links)
  )
    return [{ message: "网站地图格式无效" }];
  if (
    map.nodes.some(
      (n) =>
        !n ||
        typeof n !== "object" ||
        typeof n.title !== "string" ||
        typeof n.path !== "string",
    ) ||
    map.links.some(
      (e) =>
        !e ||
        typeof e.id !== "string" ||
        typeof e.source !== "string" ||
        typeof e.target !== "string",
    )
  )
    return [{ message: "页面节点或连线格式无效" }];
  if (map.nodes.length > 200 || map.links.length > 400)
    return [{ message: "网站地图超过 200 个页面或 400 条连线" }];
  const ids = new Set<string>(),
    paths = new Set<string>();
  for (const n of map.nodes) {
    if (
      !n ||
      typeof n.id !== "string" ||
      !/^[a-zA-Z0-9_-]+$/.test(n.id) ||
      ids.has(n.id)
    ) {
      error("节点 ID 无效或重复");
      continue;
    }
    ids.add(n.id);
    if (!["home", "list", "detail", "page"].includes(n.kind))
      error("未知页面类型", n.id);
    if (!n.title?.trim()) error("请填写页面名称", n.id);
    if (
      typeof n.path !== "string" ||
      !validPagePath(n.path, n.kind === "detail")
    )
      error("网址必须以 / 开头和结尾；详情规则必须包含一个 {slug}", n.id);
    else if (protectedPagePath(n.path))
      error("不能覆盖产品、资源或系统页面", n.id);
    if (n.kind !== "detail" && paths.has(n.path))
      error(`重复网址：${n.path}`, n.id);
    if (n.kind !== "detail") paths.add(n.path);
    if ((n.kind === "home") !== (n.path === "/"))
      error("只有首页可以使用 / 地址", n.id);
    if (n.kind === "page" && !n.document) error("请选择页面文档", n.id);
    if (
      n.tags &&
      (!Array.isArray(n.tags) ||
        n.tags.some((t) => typeof t !== "string" || !t.trim()))
    )
      error("标签条件无效", n.id);
    if (n.order && !["newest", "oldest"].includes(n.order))
      error("排序条件无效", n.id);
    if (
      n.template &&
      !installed(
        n.kind === "home" || n.kind === "list" ? "list" : "article",
        n.template,
      )
    )
      error(`模板不存在或类型不符：${n.template}`, n.id);
  }
  const homes = map.nodes.filter((n) => n.kind === "home");
  if (homes.length !== 1) error("网站必须有且只有一个首页");
  const parents = new Map<string, string>(),
    edges = new Set<string>();
  for (const e of map.links) {
    if (!ids.has(e.source) || !ids.has(e.target)) {
      error("连线引用了不存在的页面");
      continue;
    }
    if (edges.has(e.id)) error("连线 ID 重复");
    edges.add(e.id);
    if (parents.has(e.target)) error("页面只能有一个父节点", e.target);
    parents.set(e.target, e.source);
    const source = map.nodes.find((n) => n.id === e.source)!;
    const target = map.nodes.find((n) => n.id === e.target)!;
    if (source.kind === "detail" || target.kind === "home")
      error("首页不能有父节点，详情规则不能作为父节点", e.target);
    if (target.kind === "detail" && source.kind !== "list" && source.kind !== "home")
      error("详情规则只能连接在首页或文章列表下面", e.target);
  }
  for (const n of map.nodes) {
    if (n.kind !== "home" && !parents.has(n.id))
      error("页面尚未连接到首页", n.id);
    const visited = new Set<string>();
    let id: string | undefined = n.id;
    while (id) {
      if (visited.has(id)) {
        error("页面连线不能形成循环", n.id);
        break;
      }
      visited.add(id);
      id = parents.get(id);
    }
    if (
      n.kind === "list" &&
      map.links.filter(
        (e) =>
          e.source === n.id &&
          map.nodes.find((x) => x.id === e.target)?.kind === "detail",
      ).length !== 1
    )
      error("文章列表必须连接一个详情规则", n.id);
  }
  return issues;
}
export function navigationFor(map: SiteMap): NavigationItem[] {
  const seen = new Set<string>();
  const children = (id: string): NavigationItem[] =>
    map.links
      .filter((e) => e.source === id)
      .flatMap((e) => {
        const n = map.nodes.find((n) => n.id === e.target);
        if (
          !n ||
          seen.has(n.id) ||
          n.kind === "detail" ||
          n.navigation === false
        )
          return [];
        seen.add(n.id);
        return [
          { id: n.id, label: n.title, url: n.path, children: children(n.id) },
        ];
      });
  return children(map.nodes.find((n) => n.kind === "home")?.id ?? "");
}
export function compileSiteMap(
  map: SiteMap,
  input: MapArticle[],
  options: {
    defaults?: { list?: string; article?: string };
    overrides?: Record<string, string>;
    installed?: (kind: "list" | "article", key: string) => boolean;
  } = {},
) {
  const installed = options.installed ?? isNativePageTemplate;
  const issues = validateSiteMap(map, installed);
  if (issues.length) throw Error(issues.map((i) => i.message).join("\n"));
  const articles = input.filter((a) => !a.draft);
  if (new Set(articles.map((a) => a.id)).size !== articles.length)
    throw Error("重复文章标识");
  for (const a of articles)
    if (!a.id.split("/").every((p) => segment.test(p)))
      throw Error("文章 slug 无效");
  const pages: ResolvedPage[] = [],
    articlePaths: Record<string, string> = Object.create(null);
  const select = (n: PageNode) =>
    articles
      .filter((a) => !n.tags?.length || n.tags.some((t) => a.tags.includes(t)))
      .sort(
        (a, b) =>
          (n.order === "oldest" ? 1 : -1) * a.date.localeCompare(b.date) ||
          a.id.localeCompare(b.id),
      );
  const template = (n: PageNode, path: string, article?: MapArticle) => {
    const key = n.kind === "home" || n.kind === "list" ? "list" : "article";
    const override = options.overrides?.[path] ?? article?.template;
    const value = override || n.template || options.defaults?.[key] || "yhklab";
    if (!installed(key, value)) throw Error(`模板不存在或类型不符：${value}`);
    return {
      template: value,
      source: (override
        ? "page"
        : n.template
          ? "rule"
          : options.defaults?.[key]
            ? "site"
            : "builtin") as ResolvedPage["source"],
    };
  };
  for (const n of map.nodes) {
    if (n.kind === "detail") {
      const parent = map.nodes.find(
        (p) => p.id === map.links.find((e) => e.target === n.id)!.source,
      )!;
      for (const article of select(parent)) {
        const path = n.path.replace("{slug}", article.id);
        if (protectedPagePath(path))
          throw Error(`文章地址与保留路由冲突：${path}`);
        if (articlePaths[article.id] && articlePaths[article.id] !== path)
          throw Error(`文章 ${article.title} 匹配到了不同详情地址`);
        const resolved = {
          path,
          nodeId: n.id,
          kind: n.kind,
          title: article.title,
          article: article.id,
          articles: [],
          ...template(n, path, article),
        };
        const previous = pages.find((p) => p.path === path);
        if (
          previous &&
          (previous.article !== article.id ||
            previous.template !== resolved.template)
        )
          throw Error(`详情规则冲突：${path}`);
        articlePaths[article.id] = path;
        if (!previous) pages.push(resolved);
      }
    } else {
      const article =
        n.kind === "page"
          ? articles.find((a) => a.id === n.document)
          : undefined;
      if (n.kind === "page" && !article)
        throw Error(`页面 ${n.title} 引用了未发布或不存在的文档`);
      pages.push({
        path: n.path,
        nodeId: n.id,
        kind: n.kind,
        title: n.title,
        articles: n.kind === "page" ? [] : select(n).map((a) => a.id),
        ...(article ? { article: article.id } : {}),
        ...template(n, n.path, article),
      });
    }
  }
  if (new Set(pages.map((p) => p.path)).size !== pages.length)
    throw Error("页面和文章生成了重复网址");
  for (const p of pages)
    for (const id of p.articles)
      if (!articlePaths[id]) throw Error(`列表里的文章 ${id} 没有详情规则`);
  for (const path of Object.keys(options.overrides ?? {}))
    if (!pages.some((p) => p.path === path))
      throw Error(`模板覆盖指向不存在的页面：${path}`);
  return { pages, articlePaths, navigation: navigationFor(map) };
}
export function resolvePage(
  result: ReturnType<typeof compileSiteMap>,
  path: string,
) {
  return result.pages.find((p) => p.path === path);
}
