import {
  assertManifest,
  type PageKind,
  type RoutingManifest,
} from "../../shared/studio-routing";
import type { StudioPublicPost } from "./studio-template-contract";
import manifest from "../studio-publication.json";

import type { AstroComponentFactory as AstroTemplate } from "astro/runtime/server/index.js";
const modules = import.meta.glob<AstroTemplate>(
  "../studio-generated/templates/*/*.astro",
  { eager: true, import: "default" },
);
export const templateModule = (kind: PageKind, key: string) =>
  modules[`../studio-generated/templates/${key}/${kind}.astro`];
export const studioManifest = manifest as RoutingManifest;
assertManifest(studioManifest, (kind, key) => !!templateModule(kind, key));

export const publicPost = (post: {
  id: string;
  data: {
    title: string;
    description: string;
    date: Date;
    tags: string[];
    cover?: string;
    section?: string;
  };
}): StudioPublicPost => ({
  slug: post.id,
  url: `/posts/${post.id}/`,
  title: post.data.title,
  description: post.data.description,
  date: post.data.date.toISOString(),
  tags: post.data.tags,
  cover: post.data.cover,
  section: post.data.section,
});
