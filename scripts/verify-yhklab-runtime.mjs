// Code-only verification of built artifacts. No browser or desktop automation.
// Run: node --experimental-vm-modules scripts/verify-yhklab-runtime.mjs [dist]
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, dirname, sep } from "node:path";
import { Script, SourceTextModule } from "node:vm";
import { parse, parseFragment } from "parse5";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createVideoIcons } from "../src/themes/yhklab/components/video-icons.mjs";
import { createPdfControls } from "../src/themes/yhklab/components/pdf-controls.mjs";

const root = resolve(process.argv[2] ?? "dist");
const read = (file) => readFileSync(file, "utf8");
// Exercise the original GPU provider without a DOM or browser. The local
// archive must take its own unconfigured-benchmark branch without a chunk fetch.
const gpuFile = "yhkgidj_ahk_r.js";
const gpuContext = {
  document: { currentScript: {} }, URLSearchParams,
  window: { location: { search: "" }, localStorage: { getItem: () => null }, matchMedia: () => ({ matches: false }) },
  navigator: { maxTouchPoints: 0 },
};
new Script(read(resolve(root, "_next/static/immutable/chunks", gpuFile))).runInNewContext(gpuContext);
const registrations = gpuContext.TURBOPACK[0];
const providerFactory = registrations[registrations.indexOf(215453) + 1];
const gpuExports = {};
const requestedChunks = [];
providerFactory({
  i: (id) => {
    if (id === 101372) return { jsx: (type, props) => ({ type, props }) };
    if (id === 901962) return {
      createContext: () => ({ Provider: "context" }), useState: (value) => [value, () => {}],
      useRef: () => ({ current: null }), useCallback: (fn) => fn, useMemo: (fn) => fn(),
    };
    if (id === 536925) return { T: () => false };
    if (id === 72010) return {};
    throw Error(`Unexpected GPU dependency: ${id}`);
  },
  A: async (id) => { requestedChunks.push(id); throw Error("Unavailable archived GPU module"); },
  s: (exports) => { for (let i = 0; i < exports.length; i += 3) gpuExports[exports[i]] = exports[i + 2]; },
});
const provider = gpuExports.g({ children: null }).props.value;
for (const request of [() => provider.requestProfile(), () => provider.refresh()]) {
  const profile = await request();
  assert.equal(profile.source, "benchmark-fetch-failed");
  assert.equal(profile.tier, 1);
}
assert.deepEqual(requestedChunks, [], "GPU fallback still fetches the missing chunk");
for (const page of ["products/folio/index.html", "notes/reading-a-graph/index.html"]) {
  const html = read(resolve(root, page));
  assert(html.includes(gpuFile), `${page}: missing local GPU provider`);
  assert(!html.includes("2qvgidj_ahk_r"), `${page}: still loads the archived GPU provider`);
}
const transports = ["article-tabs", "article-chart", "video", "pdf-deck", "embed", "testimonials"];
const ids = new Set();
for (const name of transports) {
  const filename = resolve(root, `yhklab/${name}.js`);
  const source = read(filename);
  // Both newline conventions must remain valid as ordinary scripts, as loaded
  // by Flight. Compiling as a module would hide the Windows import regression.
  for (const newline of ["\n", "\r\n"]) {
    const script = new Script(source.replace(/\r?\n/g, newline), { filename });
    const document = { currentScript: {} };
    const context = { document, window: { document } };
    script.runInNewContext(context, { timeout: 1000 });
    const chunks = context.TURBOPACK;
    assert.equal(chunks.length, 1, `${name}: must register its native transport`);
    const [scriptNode, id, factory] = chunks[0];
    assert.equal(scriptNode, document.currentScript);
    assert.equal(typeof factory, "function");
    if (newline === "\n") {
      assert(!ids.has(id), `${name}: duplicate native module ID`);
      ids.add(id);
    }
  }
}

// Link every emitted chart module, checking real import/export names and files.
const chartRoot = resolve(root, "yhklab/chart-runtime");
const files = readdirSync(chartRoot).filter((file) => file.endsWith(".mjs"));
const modules = new Map();
function load(file) {
  assert(file.startsWith(chartRoot + sep), `Unexpected chart dependency: ${file}`);
  if (!modules.has(file)) modules.set(file, new SourceTextModule(read(file), { identifier: file }));
  return modules.get(file);
}
const entry = new SourceTextModule(files.map((file) => `import ${JSON.stringify("./" + file)};`).join("\n"), {
  identifier: resolve(chartRoot, "__verification__.mjs"),
});
await entry.link((specifier, parent) => load(resolve(dirname(parent.identifier), specifier)));
await entry.evaluate();
const api = (file) => load(resolve(chartRoot, file)).namespace;
const vega = api("vega.mjs").default;
const data = {
  caption: "Chart runtime fixture", categoryTitle: "阶段", valueTitle: "刻度",
  rows: [["采集", 20], ["整理", 50], ["复核", 80]],
};
const specs = [api("markdown-bar-spec.mjs").markdownBarSpec(data)];
for (const mark of ["bar", "line"]) {
  specs.push(api("product-chart-spec.mjs").productChartSpec({
    ...data, benchmark: { mark, categoryOrder: data.rows.map(([key]) => key), tooltipTitle: "值", valueDomain: [0, 100] },
  }));
}
for (const spec of specs) {
  const view = new vega.View(vega.parse(spec), { renderer: "none" }).width(600).height(300);
  try {
    await view.runAsync();
    const svg = await view.toSVG();
    assert(svg.includes("<svg"), "Chart produced no SVG");
    assert.equal((svg.match(/aria-roledescription="(?:bar|point)"/g) ?? []).length, data.rows.length, "Chart lost its data marks");
  } finally { view.finalize(); }
}

const icons = new Set();
function inspect(node) {
  if (node.tagName === "use") {
    const href = node.attrs.find(({ name }) => name === "href" || name === "xlink:href")?.value;
    if (href?.startsWith("/icons/")) icons.add(href);
  }
  node.childNodes?.forEach(inspect);
  if (node.content) inspect(node.content);
}
for (const file of readdirSync(root, { recursive: true }).filter((file) => file.endsWith(".html"))) {
  inspect(parse(read(resolve(root, file))));
}
// Include controls that only appear after playing media or opening a panel.
const { IconButton } = createVideoIcons(React);
for (const icon of ["play-sm-fill", "pause-sm-fill", "ellipsis-horizontal", "arrow-up-right-arrow-down-left-md", "speaker-muted", "speaker-playing", "collapse"]) {
  inspect(parseFragment(renderToStaticMarkup(React.createElement(IconButton, { icon, label: icon }))));
}
const PdfControls = createPdfControls(React);
for (const rail of [true, false]) {
  inspect(parseFragment(renderToStaticMarkup(React.createElement(PdfControls, {
    index: 1, count: 3, rail, showThumbnails: true, railId: "fixture-rail",
    fullscreen: { supported: true, active: rail },
  }))));
}
for (const icon of icons) {
  const [path, symbol] = icon.split("#");
  const source = read(resolve(root, path.slice(1)));
  assert(source.includes(`id="${symbol}"`), `Missing SVG symbol: ${icon}`);
}
console.log(`Passed: native GPU fallback without missing-chunk requests, ${transports.length} classic transports (LF/CRLF), ${files.length} linked chart modules, ${specs.length} SVG chart renders, ${icons.size} icon references.`);
