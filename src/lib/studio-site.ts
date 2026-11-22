import {
  compileSiteMap,
  isNativePageTemplate,
  defaultSiteMap,
  type MapArticle,
} from "../../shared/site-map";

import { published } from "./content";
import { studioManifest, templateModule, publicPost } from "./studio-templates";
export async function studioSite() {
  const posts = await published();
  const map = studioManifest.siteMap ?? defaultSiteMap();
  const input: MapArticle[] = posts.map((p) => ({
    id: p.id,
    title: p.data.title,
    tags: p.data.tags,
    date: p.data.date.toISOString(),
  }));
  const compiled = compileSiteMap(map, input, {
    defaults: studioManifest.defaults,
    overrides: studioManifest.overrides,
    installed: (kind, key) =>
      isNativePageTemplate(kind, key) || !!templateModule(kind, key),
  });
  const present = (post: (typeof posts)[number]) => ({
    ...publicPost(post),
    url:
      compiled.articlePaths[post.id] ??
      compiled.pages.find((p) => p.article === post.id)?.path ??
      "",
  });
  return { ...compiled, map, posts, present };
}
