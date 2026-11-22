import { type SiteMap } from "./site-map.ts";
export type PageKind = "list" | "article";
export type PackageKind = "template" | "component";
export type PackageRef = `${string}-v${number}`;
export const keyPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*-v[1-9][0-9]*$/;
export const slugPattern = /^[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*$/u;
export const builtinArticles = ["standard", "technical", "journal"] as const;
export const baselineTemplates = {
  list: ["yhklab", "list", "openai"],
  article: ["yhklab", ...builtinArticles, "openai"],
} as const;
export const postListPath = "/posts/";
export type RouteSource = "page" | "legacy" | "section" | "site" | "builtin";
export function managedRoute(
  path: string,
): { kind: PageKind; slug?: string } | null {
  if (path === postListPath) return { kind: "list" };
  if (!path.startsWith(postListPath) || !path.endsWith("/")) return null;
  const slug = path.slice(postListPath.length, -1);
  return slugPattern.test(slug) ? { kind: "article", slug } : null;
}
export function validSection(section: unknown): section is string {
  return (
    typeof section === "string" &&
    section.trim() === section &&
    section.length > 0 &&
    section.length <= 100 &&
    !["constructor", "prototype", "__proto__"].includes(section)
  );
}
export interface PackageInfo {
  kind: PackageKind;
  name: string;
  fields?: { key: string; label: string; default: string }[];
}
export interface RoutingManifest {
  version: 1 | 2;
  siteMap?: SiteMap;
  defaults: Partial<Record<PageKind, string>>;
  sections: Record<string, Partial<Record<PageKind, string>>>;
  assignments: Record<string, string>;
  overrides: Record<string, string>;
  packages: Record<string, PackageInfo>;
}
export const emptyManifest = (): RoutingManifest => ({
  version: 1,
  defaults: {},
  sections: {},
  assignments: {},
  overrides: {},
  packages: {},
});
export interface RouteInput {
  kind: PageKind;
  slug?: string;
  section?: string;
  legacy?: string;
}
export const articlePath = (slug: string) => `${postListPath}${slug}/`;
export function traceRoute(
  manifest: RoutingManifest,
  input: RouteInput,
  defaultArticle = "standard",
) {
  const { kind, slug, legacy } = input;
  if (kind === "article" && (!slug || !slugPattern.test(slug)))
    throw Error(`Invalid article URL: ${slug ?? ""}`);
  const path = kind === "list" ? postListPath : articlePath(slug!);
  const section =
    (slug && Object.hasOwn(manifest.assignments, slug)
      ? manifest.assignments[slug]
      : undefined) || input.section;
  const sectionRule =
    section && Object.hasOwn(manifest.sections, section)
      ? manifest.sections[section]
      : undefined;
  const options = [
    [
      Object.hasOwn(manifest.overrides, path)
        ? manifest.overrides[path]
        : undefined,
      "page",
    ],
    [kind === "article" ? legacy : undefined, "legacy"],
    [sectionRule?.[kind], "section"],
    [manifest.defaults[kind], "site"],
    [kind === "list" ? "list" : defaultArticle, "builtin"],
  ] as const;
  return {
    path,
    kind,
    section,
    candidates: options.map(([template, source]) => ({ template, source })),
  };
}
export function resolveRoute(
  manifest: RoutingManifest,
  input: RouteInput,
  defaultArticle?: string,
) {
  const { path, kind, section, candidates } = traceRoute(
    manifest,
    input,
    defaultArticle,
  );
  const { template, source } = candidates.find(
    ({ template }) => template !== undefined,
  )!;
  return { path, kind, template: template!, source, section };
}
export function isBuiltin(kind: PageKind, key: string) {
  return (baselineTemplates[kind] as readonly string[]).includes(key);
}
export function assertManifest(
  manifest: RoutingManifest,
  installed: (kind: PageKind, key: string) => boolean,
) {
  const obj = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x);
  if (
    ![1, 2].includes(manifest?.version) ||
    ![
      manifest.defaults,
      manifest.sections,
      manifest.assignments,
      manifest.overrides,
      manifest.packages,
    ].every(obj)
  )
    throw Error("Invalid Studio routing manifest");
  for (const [key, pkg] of Object.entries(manifest.packages)) {
    if (
      !keyPattern.test(key) ||
      !pkg?.name ||
      !["template", "component"].includes(pkg.kind)
    )
      throw Error(`Invalid Studio package: ${key}`);
    if (
      pkg.kind === "template" &&
      (!installed("list", key) || !installed("article", key))
    )
      throw Error(
        `Template package ${key} must contain list.astro and article.astro`,
      );
  }
  const check = (kind: PageKind, key: string, where: string) => {
    if (
      !isBuiltin(kind, key) &&
      !(
        Object.hasOwn(manifest.packages, key) &&
        manifest.packages[key].kind === "template" &&
        installed(kind, key)
      )
    )
      throw Error(`Missing or incompatible ${kind} template ${key}: ${where}`);
  };
  const defaults = (
    settings: Partial<Record<PageKind, string>>,
    label: string,
  ) => {
    if (!obj(settings)) throw Error(`Invalid Studio settings: ${label}`);
    for (const [kind, key] of Object.entries(settings)) {
      if (kind !== "list" && kind !== "article")
        throw Error(`Invalid page kind: ${kind}`);
      check(kind, key, label);
    }
  };
  defaults(manifest.defaults, "site default");
  for (const [section, rules] of Object.entries(manifest.sections)) {
    if (!validSection(section)) throw Error(`Invalid section: ${section}`);
    defaults(rules, section);
  }
  for (const [slug, section] of Object.entries(manifest.assignments)) {
    if (!slugPattern.test(slug) || !validSection(section))
      throw Error(`Invalid section assignment: ${slug}`);
  }
  for (const [path, key] of Object.entries(manifest.overrides)) {
    if (manifest.siteMap) continue;
    const route = managedRoute(path);
    if (!route) throw Error(`Unsupported Studio route: ${path}`);
    check(route.kind, key, path);
  }
}
/** Rules can never create routes or silently point at unpublished content. */
export function assertRouteTargets(
  manifest: RoutingManifest,
  slugs: Iterable<string>,
) {
  const known = new Set<string>();
  for (const slug of slugs) {
    if (!slugPattern.test(slug)) throw Error(`Invalid article URL: ${slug}`);
    if (known.has(slug))
      throw Error(`Duplicate article URL: ${articlePath(slug)}`);
    known.add(slug);
  }
  for (const slug of Object.keys(manifest.assignments)) {
    if (!known.has(slug))
      throw Error(`栏目规则指向未发布的草稿或不存在的文章：${slug}`);
  }
  if (manifest.siteMap) return;
  for (const path of Object.keys(manifest.overrides)) {
    const route = managedRoute(path);
    if (!route || (route.slug && !known.has(route.slug)))
      throw Error(`模板覆盖指向未发布的草稿或不存在的文章：${path}`);
  }
}
export function articleRoutes<
  T extends { id: string; data: { section?: string; template?: string } },
>(posts: T[], manifest: RoutingManifest, defaultArticle?: string) {
  assertRouteTargets(
    manifest,
    posts.map((post) => post.id),
  );
  return posts.map((post) => {
    const route = resolveRoute(
      manifest,
      {
        kind: "article",
        slug: post.id,
        section: post.data.section,
        legacy: post.data.template,
      },
      defaultArticle,
    );
    return { post, route };
  });
}
