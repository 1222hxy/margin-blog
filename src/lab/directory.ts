import { studioSite } from "../lib/studio-site";
export async function directory() {
 const site = await studioSite();
 return site.posts.map(p => ({ title: p.data.title, url: site.present(p).url, description: p.data.description, topics: p.data.tags, mock: false }));
}
