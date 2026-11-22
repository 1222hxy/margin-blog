import rss from "@astrojs/rss";
import { studioSite } from "../lib/studio-site";
import { site } from "../config";
import type { APIContext } from "astro";
export async function GET(context: APIContext) {
  const index = await studioSite();
  return rss({
    title: site.title,
    description: site.description,
    site: context.site!,
    items: index.posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: index.present(p).url,
    })),
  });
}
