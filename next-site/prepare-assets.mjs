import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const target = join(here, "public");
const checkedIn = join(root, "public");
const theme = join(root, "src/themes/openai/blueprint/Shell0.html");
const tree = parse(await readFile(theme, "utf8"));
const html = tree.childNodes.find((node) => node.tagName === "html");
const head = html.childNodes.find((node) => node.tagName === "head");
const attr = (node, key) => node.attrs?.find(({ name }) => name === key)?.value;
const styles = head.childNodes
  .filter((node) => node.tagName === "link" && attr(node, "rel") === "stylesheet")
  .map((node) => attr(node, "href"))
  .filter((href) => /^\/(?:_next\/static\/immutable\/chunks|fonts)\//.test(href));

async function copy(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, { recursive: true });
}
for (const href of styles)
  await copy(join(checkedIn, href.slice(1)), join(target, href.slice(1)));
for (const asset of ["_next/static/immutable/media", "fonts", "icons", "yhklab"])
  await copy(join(checkedIn, asset), join(target, asset));
const katex = join(root, "node_modules/katex/dist");
await copy(join(katex, "katex.min.css"), join(target, "katex/katex.min.css"));
await copy(join(katex, "fonts"), join(target, "katex/fonts"));
styles.push("/katex/katex.min.css", "/yhklab/disclosure.css");

const runtime = join(target, "yhklab/chart-runtime");
const source = join(root, "src/themes/yhklab/components");
for (const file of await readdir(source)) {
  if (/^(markdown-bar|markdown-chart|product-chart)-.+\.mjs$/.test(file))
    await copy(join(source, file), join(runtime, file));
}
const vega = await readFile(join(root, "node_modules/vega/build/vega.min.js"), "utf8");
await writeFile(join(runtime, "vega.mjs"), `const module={exports:{}};const exports=module.exports;\n${vega}\nexport default module.exports;`);
await writeFile(join(here, "lib/styles.generated.json"), JSON.stringify(styles, null, 2));
