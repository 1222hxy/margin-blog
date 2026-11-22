import {
  author,
  bodyGrid,
  entryHeader,
  part,
  recommendations,
  related,
} from "./blocks";
import type { Entry } from "./blocks";
import { readingContents } from "./components/readingContents";
import type { ArticleHeading } from "../openai/types";

const articleClass = "flex min-w-0 flex-col gap-12 @md:gap-16 mt-10";
const gridClass =
  "max-w-container @container w-full toc-visible:md:grid-cols-10 grid grid-cols-12 gap-x-(--grid-gap) [--grid-gap:8px] md:[--grid-gap:16px] lg:[--grid-gap:24px]";

interface ReadingArticleOptions {
  entry: Entry;
  body: string;
  sections: ArticleHeading[];
  tools: boolean;
  byline: boolean;
  next: boolean;
  relatedEntries?: typeof recommendations;
}

function readingParts(
  entry: Entry,
  sections: ArticleHeading[],
  tools = true,
  byline = true,
) {
  return {
    header: entryHeader(entry),
    controls: tools
      ? `<div class="contents" data-yhk-share>${part("ReadingControls")}</div>`
      : "",
    outline: readingContents(sections),
    author: byline ? author(entry) : "",
  };
}

// Give the shared document renderer one article root. Inlining a rendered
// Astro <article> slot also inlines its dev-only Vite head tags into Flight.
export function readingArticle({
  entry,
  body,
  sections,
  tools,
  byline,
  next,
  relatedEntries = recommendations,
}: ReadingArticleOptions) {
  const parts = readingParts(entry, sections, tools, byline);
  return (
    `<article class="${articleClass}">` +
    `<div class="flex flex-col gap-[inherit]">${parts.header}${parts.controls}</div>` +
    `<div class="${gridClass}">${parts.outline}<div data-toc-content="" class="${bodyGrid}" id="article-body">${body}</div></div>` +
    parts.author +
    (next ? related(relatedEntries) : "") +
    "</article>"
  );
}
