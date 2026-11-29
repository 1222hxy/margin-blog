import publication from "../../../studio-publication.json";
import {
  navigationFor,
  type NavigationItem,
  type SiteMap,
} from "../../../../shared/site-map";

export function getSiteNavigation(): NavigationItem[] {
  const map = (publication as { siteMap?: SiteMap }).siteMap;
  return map ? navigationFor(map) : [];
}

export interface NavMegaPanel {
  id: string;
  label: string;
  url: string;
  summary: string;
  primaryLinks: { label: string; href: string }[];
  tagLinks: { label: string; href: string }[];
  featured: { title: string; subtitle: string; href: string; seed: string };
}

const DEFAULT_SUMMARIES: Record<string, string> = {
  research: "探索底层原理、系统观察与长期可复查的研究笔记。",
  products: "从原型到成品的设计记录、工具实验与交互思考。",
  math: "公式推导、结构直觉与让抽象概念清晰可见的笔记。",
  computing: "编程语言、系统架构、算法与工程实践沉淀。",
  network: "协议、分布式连接与信息流动的底层脉络。",
  ai: "模型能力、智能体协作与人工智能前沿观察。",
  life: "散步、阅读与日常片段，为思考保留一点余地。",
};

export function getNavMegaPanels(
  nav: NavigationItem[],
  activeTags?: ReadonlySet<string>,
): NavMegaPanel[] {
  const map = (publication as { siteMap?: SiteMap }).siteMap;
  const nodeById = new Map((map?.nodes ?? []).map((n) => [n.id, n]));

  return nav.map((item) => {
    const node = nodeById.get(item.id);
    const primaryLinks: { label: string; href: string }[] = [
      { label: `${item.label}概览`, href: item.url },
      ...item.children.map((c) => ({ label: c.label, href: c.url })),
      { label: "查看全部归档", href: "/archive/" },
    ];
    const seenTags = new Set<string>();
    const tagLinks = (node?.tags ?? [])
      .filter((t) => {
        if (activeTags && !activeTags.has(t)) return false;
        const key = t.toLowerCase();
        if (seenTags.has(key)) return false;
        seenTags.add(key);
        return true;
      })
      .slice(0, 4)
      .map((tag) => ({
        label: tag,
        href: "/tags/" + encodeURIComponent(tag) + "/",
      }));

    return {
      id: item.id,
      label: item.label,
      url: item.url,
      summary:
        node?.description?.trim() ||
        DEFAULT_SUMMARIES[item.id] ||
        `浏览「${item.label}」栏目下的公开文章与专题整理。`,
      primaryLinks,
      tagLinks,
      featured: {
        title: `进入「${item.label}」专题`,
        subtitle:
          node?.description?.trim() ||
          DEFAULT_SUMMARIES[item.id] ||
          `查看 ${item.label} 全部更新`,
        href: item.url,
        seed: `nav-${item.id}`,
      },
    };
  });
}

export function formatOpenAIDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
}

export function estimateReadingMinutes(text: string): number {
  const clean = text.replace(/<[^>]+>/g, " ").trim();
  if (!clean) return 1;
  const cjk = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
  const words = (clean.replace(/[\u4e00-\u9fff]/g, " ").match(/\S+/g) || [])
    .length;
  return Math.max(1, Math.round(cjk / 380 + words / 220));
}

export interface FooterColumn {
  heading: string;
  links: { label: string; href: string }[];
}

export function getFooterColumns(nav: NavigationItem[]): FooterColumn[] {
  const byId = new Map(nav.map((item) => [item.id, item]));
  const pick = (ids: string[]) =>
    ids.flatMap((id) => {
      const item = byId.get(id);
      return item ? [{ label: item.label, href: item.url }] : [];
    });

  const used = new Set<string>();
  const take = (ids: string[]) => {
    ids.forEach((id) => used.add(id));
    return pick(ids);
  };

  const research = take(["research", "math"]);
  const engineering = take(["computing", "network", "ai"]);
  const creation = take(["products", "life"]);
  const rest = nav
    .filter((item) => !used.has(item.id))
    .map((item) => ({ label: item.label, href: item.url }));

  const columns: FooterColumn[] = [];
  if (research.length) columns.push({ heading: "研究", links: research });
  if (engineering.length)
    columns.push({ heading: "技术", links: engineering });
  if (creation.length) columns.push({ heading: "探索", links: creation });
  if (rest.length) columns.push({ heading: "栏目", links: rest });

  columns.push({
    heading: "站点",
    links: [
      { label: "首页", href: "/" },
      { label: "文章归档", href: "/archive/" },
      { label: "站内搜索", href: "/search/" },
      { label: "订阅 RSS", href: "/rss.xml" },
    ],
  });

  return columns;
}

/**
 * OpenAI-inspired luminous abstract gradients for posts without a custom cover.
 * Deterministic per slug so each article keeps a consistent visual identity.
 */
const ARTWORK_PALETTES = [
  // Luminous sky & indigo mist
  {
    light:
      "radial-gradient(120% 95% at 18% 15%, #dce8ff 0%, rgba(220,232,255,0) 58%), radial-gradient(100% 90% at 86% 24%, #b5d1ff 0%, rgba(181,209,255,0) 55%), radial-gradient(110% 100% at 52% 96%, #f5d8f0 0%, rgba(245,216,240,0) 62%), linear-gradient(145deg, #eef3fb 0%, #dfe7f5 52%, #e9e4f4 100%)",
    dark:
      "radial-gradient(115% 95% at 18% 15%, #1d3566 0%, rgba(29,53,102,0) 60%), radial-gradient(95% 85% at 86% 24%, #254b8f 0%, rgba(37,75,143,0) 58%), radial-gradient(105% 100% at 52% 96%, #4e234b 0%, rgba(78,35,75,0) 64%), linear-gradient(145deg, #0b101d 0%, #101727 52%, #181224 100%)",
    accent: "#2563eb",
  },
  // Warm peach & coral dusk (classic OpenAI editorial palette)
  {
    light:
      "radial-gradient(115% 95% at 14% 20%, #ffe6d5 0%, rgba(255,230,213,0) 58%), radial-gradient(95% 95% at 84% 18%, #ffd1e6 0%, rgba(255,209,230,0) 56%), radial-gradient(105% 95% at 60% 92%, #ffe3a8 0%, rgba(255,227,168,0) 60%), linear-gradient(140deg, #fbf1eb 0%, #f9e6e2 50%, #f4ebe0 100%)",
    dark:
      "radial-gradient(115% 95% at 14% 20%, #5c2a1b 0%, rgba(92,42,27,0) 60%), radial-gradient(95% 95% at 84% 18%, #59203d 0%, rgba(89,32,61,0) 58%), radial-gradient(105% 95% at 60% 92%, #4c3917 0%, rgba(76,57,23,0) 62%), linear-gradient(140deg, #170f0e 0%, #1c1215 50%, #18140f 100%)",
    accent: "#ea580c",
  },
  // Emerald & mint atmospheric glass
  {
    light:
      "radial-gradient(110% 90% at 20% 18%, #d2f5e6 0%, rgba(210,245,230,0) 58%), radial-gradient(100% 90% at 85% 30%, #c6e9ff 0%, rgba(198,233,255,0) 56%), radial-gradient(110% 95% at 45% 95%, #e5f3d3 0%, rgba(229,243,211,0) 60%), linear-gradient(145deg, #ecf7f3 0%, #e1f0ef 52%, #edf3eb 100%)",
    dark:
      "radial-gradient(110% 90% at 20% 18%, #104539 0%, rgba(16,69,57,0) 60%), radial-gradient(100% 90% at 85% 30%, #133c59 0%, rgba(19,60,89,0) 58%), radial-gradient(110% 95% at 45% 95%, #274423 0%, rgba(39,68,35,0) 62%), linear-gradient(145deg, #0a1413 0%, #0d171c 52%, #111812 100%)",
    accent: "#059669",
  },
  // Violet & lilac prism
  {
    light:
      "radial-gradient(115% 95% at 22% 16%, #e7dcff 0%, rgba(231,220,255,0) 58%), radial-gradient(95% 90% at 82% 24%, #d3e5ff 0%, rgba(211,229,255,0) 56%), radial-gradient(110% 95% at 54% 94%, #ffd8ec 0%, rgba(255,216,236,0) 60%), linear-gradient(145deg, #f3effb 0%, #eae7f9 52%, #f6ecf4 100%)",
    dark:
      "radial-gradient(115% 95% at 22% 16%, #392466 0%, rgba(57,36,102,0) 60%), radial-gradient(95% 90% at 82% 24%, #1f3769 0%, rgba(31,55,105,0) 58%), radial-gradient(110% 95% at 54% 94%, #52203f 0%, rgba(82,32,63,0) 62%), linear-gradient(145deg, #110d1b 0%, #121222 52%, #1a1019 100%)",
    accent: "#7c3aed",
  },
  // Architectural silver & obsidian studio
  {
    light:
      "radial-gradient(115% 95% at 24% 18%, #ffffff 0%, rgba(255,255,255,0) 55%), radial-gradient(100% 90% at 82% 82%, #d4dae3 0%, rgba(212,218,227,0) 62%), linear-gradient(145deg, #f5f6f8 0%, #e7eaef 52%, #eef0f3 100%)",
    dark:
      "radial-gradient(115% 95% at 24% 18%, #343942 0%, rgba(52,57,66,0) 58%), radial-gradient(100% 90% at 82% 82%, #1e232b 0%, rgba(30,35,43,0) 62%), linear-gradient(145deg, #17191d 0%, #101215 52%, #15171b 100%)",
    accent: "#52525b",
  },
  // Sunlit cyan & sand
  {
    light:
      "radial-gradient(115% 95% at 16% 22%, #ccf1ff 0%, rgba(204,241,255,0) 58%), radial-gradient(95% 95% at 84% 26%, #e7dcff 0%, rgba(231,220,255,0) 56%), radial-gradient(110% 95% at 50% 94%, #ffebd1 0%, rgba(255,235,209,0) 60%), linear-gradient(145deg, #ecf7fb 0%, #eceef9 52%, #f8f2ea 100%)",
    dark:
      "radial-gradient(115% 95% at 16% 22%, #13445e 0%, rgba(19,68,94,0) 60%), radial-gradient(95% 95% at 84% 26%, #36255e 0%, rgba(54,37,94,0) 58%), radial-gradient(110% 95% at 50% 94%, #4f3a1f 0%, rgba(79,58,31,0) 62%), linear-gradient(145deg, #0b141a 0%, #12121f 52%, #181410 100%)",
    accent: "#0284c7",
  },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function cardArtworkStyle(seed: string): string {
  const palette = ARTWORK_PALETTES[hashString(seed) % ARTWORK_PALETTES.length];
  return `--oa-art-light:${palette.light};--oa-art-dark:${palette.dark};`;
}
