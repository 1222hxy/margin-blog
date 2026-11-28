import recipe from "./cover-v3.json" with { type: "json" };

/** Shared recipe and integer math keep preview and published SVG bytes identical. */
export function renderCoverV3(seed: number): string {
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647)
    throw Error("种子必须是 0 到 2147483647 的整数");
  let state = seed >>> 0;
  const next = (n: number) => {
    state = (state + 0x9e3779b9) >>> 0;
    let x = Math.imul(state ^ (state >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return ((x ^ (x >>> 15)) >>> 0) % n;
  };
  const primary = recipe.palettes[next(recipe.palettes.length)];
  const accent = recipe.palettes[next(recipe.palettes.length)];
  const p: Record<string, number> = {};
  // Alphabetical order is part of v3's reproducible seed contract.
  for (const name of Object.keys(
    recipe.params,
  ).sort() as (keyof typeof recipe.params)[]) {
    const [lo, hi] = recipe.params[name];
    p[name] = lo + next(hi - lo + 1);
  }
  function blend(a: string, b: string, w: number) {
    return (
      "#" +
      [1, 3, 5]
        .map((i) =>
          Math.floor(
            (parseInt(a.slice(i, i + 2), 16) * (100 - w) +
              parseInt(b.slice(i, i + 2), 16) * w +
              50) /
              100,
          )
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  }
  const a = blend(primary[0], accent[0], p.w),
    b = blend(primary[1], accent[1], p.w);
  const c1 = p.cy + p.arch,
    c2 = p.cy + p.swing,
    end = p.cy + p.rise;
  const values: Record<string, string | number> = {
    ...p,
    seed,
    a,
    b,
    c1,
    c2,
    end,
    angle: p.turn + 180 * p.flip,
    b2: c2 + p.tip,
    b1: c1 + p.mouth,
    startB: p.cy + p.mouth + p.lift,
    bank0: p.cy + p.shelf,
    bank1: c1 + p.mouth + p.shelf,
    bank2: c2 + p.shelf * 2,
    bank3: end + p.shelf * 3,
    mid: blend(a, b, p.mix),
    deep: blend(a, "#272643", p.shade),
    pale: blend(a, "#f6ebec", p.tint),
    shine: blend(b, "#fff3df", p.tint),
  };
  return recipe.svg.replace(/\{(\w+)\}/g, (_, name: string) =>
    String(values[name]),
  );
}
