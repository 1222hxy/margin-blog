import { studioSite } from "../lib/studio-site";
export async function GET() {
  const index = await studioSite();
  return Response.json(
    index.posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      tags: p.data.tags,
      body: p.body || "",
      url: index.present(p).url,
    })),
  );
}
