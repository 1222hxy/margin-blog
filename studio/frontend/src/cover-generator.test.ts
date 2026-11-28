import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { generateLegacyCover, legacyCoverOptions } from "./cover-generator.ts";

test("browser SVG output matches the desktop generator compatibility fixtures", () => {
  const cases = JSON.parse(
    readFileSync(
      new URL("../../testdata/cover-generator.json", import.meta.url),
      "utf8",
    ),
  );
  for (const { options, sha } of cases) {
    const actual = createHash("sha256")
      .update(generateLegacyCover(options))
      .digest("hex");
    assert.equal(actual, sha);
  }
  const original = generateLegacyCover(legacyCoverOptions);
  for (const patch of [
    { seed: 17 },
    { flow: 80 },
    { softness: 30 },
    { grain: 0 },
    { palette: 1 },
  ]) {
    assert.notEqual(
      generateLegacyCover({ ...legacyCoverOptions, ...patch }),
      original,
    );
  }
  assert.throws(() =>
    generateLegacyCover({ ...legacyCoverOptions, seed: NaN }),
  );
});

test("seed alone reproduces the full image and changes colors, shapes and texture", async () => {
  const { generateCover } = await import("./cover-generator.ts");
  const cases = JSON.parse(
    readFileSync(
      new URL("../../testdata/cover-generator-v2.json", import.meta.url),
      "utf8",
    ),
  );
  const colors = new Set<string>(),
    shapes = new Set<string>(),
    grain = new Set<string>();
  for (const { options, sha } of cases) {
    const svg = generateCover({ ...options, version: 2 });
    assert.equal(createHash("sha256").update(svg).digest("hex"), sha);
    assert.equal(generateCover({ seed: options.seed, version: 2 }), svg);
    colors.add(svg.match(/stop-color="[^"]+"/)![0]);
    shapes.add(svg.match(/<path d="[^"]+"/)![0]);
    grain.add(svg.match(/opacity="[^"]+" style=/)![0]);
  }
  assert.equal(colors.size, cases.length);
  assert.equal(shapes.size, cases.length);
  assert.ok(grain.size > 1);
  for (const seed of [NaN, Infinity, -1, 2147483648, 1.5])
    assert.throws(() => generateCover({ seed }));
});

test("current covers use a shared color family and deterministic native-compatible artwork", async () => {
  const { generateCover } = await import("./cover-generator.ts");
  const cases = JSON.parse(
    readFileSync(
      new URL("../../testdata/cover-generator-v3.json", import.meta.url),
      "utf8",
    ),
  );
  for (const { options, sha } of cases) {
    const svg = generateCover(options);
    assert.ok(!/undefined|NaN|\{\w+\}/.test(svg));
    assert.equal(createHash("sha256").update(svg).digest("hex"), sha);
    assert.equal(svg, generateCover({ ...options, version: 3 }));
    assert.ok(svg.includes(`<desc>studio-gradient-v3:${options.seed}</desc>`));
  }
});
