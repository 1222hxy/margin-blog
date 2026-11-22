import type { Draft, JsonBlock } from "./domain";

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : String(e);

function extractBlockText(blocks: JsonBlock[]): string {
  const parts: string[] = [];
  const walk = (nodes: JsonBlock[]) => {
    for (const node of nodes) {
      if (Array.isArray(node.content)) {
        for (const item of node.content as Array<{ text?: string }>) {
          if (typeof item?.text === "string") parts.push(item.text);
        }
      } else if (typeof node.content === "string") {
        parts.push(node.content);
      }
      if (node.type === "formula" && typeof node.props?.latex === "string") {
        parts.push(node.props.latex);
      }
      if (Array.isArray(node.children)) walk(node.children);
    }
  };
  walk(blocks);
  return parts.join(" ");
}

export function draftStats(draft: Pick<Draft, "title" | "description" | "blocks">) {
  const text = [draft.title, draft.description, extractBlockText(draft.blocks)]
    .join(" ")
    .trim();
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (
    text.replace(/[\u4e00-\u9fff]/g, " ").match(/[A-Za-z0-9_'-]+/g) || []
  ).length;
  const chars = cjk + latin;
  const minutes = Math.max(1, Math.round(cjk / 380 + latin / 220));
  return { cjk, latin, chars, minutes };
}

export function formatRelativeTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function parseTags(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
}

const MINI_GRADIENTS = [
  "linear-gradient(135deg, #eef2ff 0%, #e0e7ff 48%, #f5d0fe 100%)",
  "linear-gradient(135deg, #fff1e6 0%, #ffe4e6 52%, #fef3c7 100%)",
  "linear-gradient(135deg, #ecfdf5 0%, #dbeafe 54%, #f0fdf4 100%)",
  "linear-gradient(135deg, #f3e8ff 0%, #e0e7ff 52%, #fce7f3 100%)",
  "linear-gradient(135deg, #f4f4f5 0%, #e4e4e7 52%, #fafafa 100%)",
  "linear-gradient(135deg, #e0f2fe 0%, #ede9fe 52%, #ffedd5 100%)",
];

const MINI_GRADIENTS_DARK = [
  "linear-gradient(135deg, #172554 0%, #1e1b4b 52%, #3b0764 100%)",
  "linear-gradient(135deg, #431407 0%, #3f1024 52%, #36250b 100%)",
  "linear-gradient(135deg, #064e3b 0%, #0c4a6e 52%, #143627 100%)",
  "linear-gradient(135deg, #2e1065 0%, #1e293b 52%, #4a044e 100%)",
  "linear-gradient(135deg, #18181b 0%, #27272a 52%, #09090b 100%)",
  "linear-gradient(135deg, #082f49 0%, #1e1b4b 52%, #3b220d 100%)",
];

export function placeholderGradient(seed: string, dark: boolean): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = Math.abs(h) % MINI_GRADIENTS.length;
  return (dark ? MINI_GRADIENTS_DARK : MINI_GRADIENTS)[idx];
}
