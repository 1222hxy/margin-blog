import { renderCoverV3 } from "./cover-v3.ts";
import templates from "./cover-templates.json" with { type: "json" };

export type LegacyCoverOptions = {
  palette: number;
  seed: number;
  flow: number;
  softness: number;
  grain: number;
};
export const legacyCoverOptions: LegacyCoverOptions = {
  palette: 0,
  seed: 0,
  flow: 50,
  softness: 50,
  grain: 19,
};
export const coverColors = ["紫雾", "橙蓝", "粉蓝", "薄荷青", "杏粉", "暮蓝"];
export function generateLegacyCover(o: LegacyCoverOptions): string {
  if (
    !Number.isInteger(o.palette) ||
    o.palette < 0 ||
    o.palette >= templates.length ||
    !Number.isInteger(o.seed) ||
    o.seed < 0 ||
    o.seed > 2147483647 ||
    [o.flow, o.softness, o.grain].some(
      (n) => !Number.isInteger(n) || n < 0 || n > 100,
    )
  )
    throw Error("封面参数无效");
  let state = o.seed >>> 0;
  const random = (span: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state % (span * 2 + 1)) - span;
  };
  const offset = (span: number) =>
    Math.trunc((random(span) * (o.seed === 0 ? o.flow - 50 : o.flow)) / 100);
  let svg = templates[o.palette];
  if (o.seed !== 0 || o.flow !== 50) {
    svg = svg.replace(/<ellipse[^>]+\/>/g, (ellipse) =>
      ellipse.replace(
        /(cx|cy|rx|ry)="(-?\d+)"/g,
        (_, name, value) => `${name}="${Number(value) + offset(100)}"`,
      ),
    );
    svg = svg.replace(/<path d="([^"]+)"/g, (_, path: string) => {
      const dx = offset(140),
        dy = offset(140),
        tilt = offset(35);
      let index = 0,
        x = 0;
      const shape = path.replace(/-?\d+/g, (value) => {
        const n = Number(value);
        if (index++ % 2 === 0) {
          x = n;
          return String(n + dx);
        }
        return String(n + dy + Math.trunc((x * tilt) / 100));
      });
      return `<path d="${shape}"`;
    });
    svg = svg.replace(/seed="\d+"/, `seed="${o.seed % 10000}"`);
  }
  svg = svg.replace(
    /stdDeviation="(\d+)"/g,
    (_, n) =>
      `stdDeviation="${Math.max(2, Number(n) + Math.trunc((o.softness - 50) / 3))}"`,
  );
  svg = svg.replace(
    'opacity=".19" style=',
    `opacity="${(o.grain / 100).toFixed(2)}" style=`,
  );
  const marker = `studio-gradient-v1:${o.palette}:${o.seed}:${o.flow}:${o.softness}:${o.grain}`;
  return svg.replace("  <defs>", `  <desc>${marker}</desc>\n  <defs>`);
}
export const coverDataUrl = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// Version 2: every visual decision is derived from this seed alone.
export type CoverOptions = { seed: number; version?: 2 | 3 };
export const defaultCoverOptions: CoverOptions = { seed: 0 };
export function generateCover({ seed, version = 3 }: CoverOptions): string {
  if (version === 3) return renderCoverV3(seed);
  if (version !== 2) throw Error("不支持的封面版本");
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647)
    throw Error("种子必须是 0 到 2147483647 的整数");
  let state = seed >>> 0;
  const next = (limit: number) => {
    state = (state + 0x9e3779b9) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return ((x ^ (x >>> 15)) >>> 0) % limit;
  };
  const options: LegacyCoverOptions = {
    palette: next(templates.length),
    seed: 1 + next(2147483647),
    flow: 45 + next(46),
    softness: 40 + next(41),
    grain: 8 + next(13),
  };
  let svg = generateLegacyCover(options);
  const hue = next(360),
    spread = 25 + next(101),
    saturation = 50 + next(25);
  const colors = new Map<string, string>();
  svg = svg.replace(/#[0-9a-f]{6}/gi, (hex) => {
    const saved = colors.get(hex);
    if (saved) return saved;
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const light = Math.max(
      40,
      Math.min(
        85,
        Math.floor(((Math.max(...rgb) + Math.min(...rgb)) * 100) / 510) +
          next(9) -
          4,
      ),
    );
    const color = `hsl(${(hue + next(spread * 2 + 1) - spread + 360) % 360},${saturation + next(11)}%,${light}%)`;
    colors.set(hex, color);
    return color;
  });
  svg = svg.replace(
    /(<linearGradient id="base" )x1="[^"]+" y1="[^"]+" x2="[^"]+" y2="[^"]+"/,
    (_, prefix) =>
      `${prefix}x1="${next(513)}" y1="${next(513)}" x2="${next(513)}" y2="${next(513)}"`,
  );
  svg = svg.replace(
    /<title id="title">[^<]+<\/title>/,
    `<title id="title">Gradient ${seed}</title>`,
  );
  return svg.replace(
    /<desc>studio-gradient-v1:[^<]+<\/desc>/,
    `<desc>studio-gradient-v2:${seed}</desc>`,
  );
}
