import { attr, inner, nodes } from "../openai/lib/html";
import { proseHTML, section } from "./blocks";
import type { ArticleHeading } from "../openai/types";

// Use the same source prose blocks and heading anchors as the original .lab.md
// path. Keep MDX markup and Astro island attributes untouched.
export function readingProse(html: string, outline: ArticleHeading[]) {
  const headings = new Map(outline.map(({ id, text }) => [id, text]));
  return nodes(html)
    .filter((node) => node.parentNode?.nodeName === "#document-fragment" && node.sourceCodeLocation)
    .map((node) => {
      const { startOffset, endOffset } = node.sourceCodeLocation;
      const original = html.slice(startOffset, endOffset);
      const id = attr(node, "id");
      if (node.tagName === "h2" && id && headings.has(id) && !/<[^>]+>/.test(inner(html, node)))
        return section(id, headings.get(id)!);
      if (["script", "style", "link", "template"].includes(node.tagName) || node.nodeName === "#comment" || !original.trim())
        return original;
      return proseHTML(original);
    })
    .join("");
}
