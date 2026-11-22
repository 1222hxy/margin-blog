import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const assets = new URL("../dist/assets/", import.meta.url);
const styles = (await readdir(assets)).filter((file) => file.endsWith(".css"));
const css = (
  await Promise.all(
    styles.map((file) => readFile(new URL(file, assets), "utf8")),
  )
).join("\n");

// The editor can look fine until its portal opens if Tailwind skips the
// shadcn peer's sources or if the host forgets its color tokens.
for (const rule of [
  /\.bg-popover\s*\{[^}]*var\(--panel\)/,
  /\.text-popover-foreground\s*\{[^}]*var\(--strong\)/,
  /\.overflow-y-auto\s*\{[^}]*overflow-y:\s*auto/,
  /\.bn-suggestion-menu\[role[=]["']?listbox["']?\]\s*\{[^}]*overflow:\s*auto/,
]) {
  assert.match(css, rule, `Missing production editor CSS: ${rule}`);
}
console.info("BlockNote shadcn production CSS checks passed.");
