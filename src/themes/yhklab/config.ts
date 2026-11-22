import publication from "../../studio-publication.json";
import { navigationFor, type SiteMap } from "../../../shared/site-map";
export const siteNavigation = navigationFor(publication.siteMap as SiteMap);
export const brand = "YhkLab";
export const productPath = "/products/folio/";
export const articlePath = "/notes/reading-a-graph/";
export const nav: [string, string][] = siteNavigation.map((n) => [
  n.label,
  n.url,
]);
export const features = { login: false, trial: false, listen: false } as const;
// Footer columns belong to the original template, not the navigation tree's depth.
// Resolve their links from the map so moving a page does not change its column.
const footerLinks = (...ids: string[]): [string, string][] =>
  ids.flatMap((id) => {
    const page = siteNavigation.find((n) => n.id === id);
    return page ? [[page.label, page.url] as [string, string]] : [];
  });
export const groups: [string, [string, string][]][] = [
  ["研究", footerLinks("research", "math")],
  ["实验室", [...footerLinks("products"), ["组件目录", productPath + "#library"]]],
  ["技术", footerLinks("computing", "network", "ai")],
  ["手记", footerLinks("life")],
  ["本站", [["首页", "/"], ["文章归档", "/archive/"], ["订阅 RSS", "/rss.xml"]]],
];
export const mockProduct = {
  title: "Folio · 研究笔记台",
  intro: "产品介绍占位 · Mock",
  description:
    "Mock 产品：把一次观察、一组数据和一份可复查的笔记放在同一页。以下案例、价格和评价均为虚构示例。",
};
export const mockArticle = {
  title: "从一张图开始，记录一次研究",
  description:
    "一篇 Mock 研究手记：把问题、观察和可复查的证据放回同一条阅读路径。文中数值均为演示数据。",
  date: "2026年11月18日",
};
