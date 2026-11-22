// Code-only integration test. Never edits the working repository or opens a browser.
import assert from "node:assert/strict";
import {
  mkdtemp,
  cp,
  symlink,
  mkdir,
  readFile,
  writeFile,
  access,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = await mkdtemp(path.join(tmpdir(), "margin-route-test-"));
const run = (args, cwd = scratch, extra = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, ...extra },
      stdio: "inherit",
      windowsHide: true,
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(Error(`process exited ${code}`)),
    );
  });
const exists = async (p) => {
  try {
    await access(path.join(scratch, p));
    return true;
  } catch {
    return false;
  }
};
try {
  for (const dir of ["src", "shared", "content", "scripts"])
    await cp(path.join(root, dir), path.join(scratch, dir), {
      recursive: true,
    });
  for (const name of [
    "package.json",
    "package-lock.json",
    "astro.config.mjs",
    "tsconfig.json",
  ])
    await cp(path.join(root, name), path.join(scratch, name));
  for (const dir of [
    "node_modules",
    "assets",
    "public",
    "reference-input",
    "rebuilds",
  ]) {
    try {
      await access(path.join(root, dir));
    } catch {
      continue;
    }
    await symlink(
      path.join(root, dir),
      path.join(scratch, dir),
      process.platform === "win32" ? "junction" : "dir",
    );
  }
  const manifest = JSON.parse(
    await readFile(path.join(root, "src/studio-publication.json"), "utf8"),
  );
  const map = manifest.siteMap;
  map.nodes.find((n) => n.id === "detail").path = "/writing/{slug}/";
  map.nodes.push(
    {
      id: "math",
      kind: "list",
      title: "数学",
      path: "/topics/math/",
      tags: ["数学"],
      template: "yhklab",
    },
    {
      id: "math-detail",
      kind: "detail",
      title: "数学详情",
      path: "/writing/{slug}/",
      template: "yhklab",
    },
    {
      id: "about",
      kind: "page",
      title: "关于",
      path: "/about/",
      document: "route-proof",
      template: "yhklab",
    },
  );
  map.links.push(
    { id: "math", source: "home", target: "math" },
    { id: "math-detail", source: "math", target: "math-detail" },
    { id: "about", source: "posts", target: "about" },
  );
  manifest.packages["routing-proof-v1"] = {
    kind: "component",
    name: "Test component",
  };
  await writeFile(
    path.join(scratch, "src/studio-publication.json"),
    JSON.stringify(manifest),
  );
  await mkdir(path.join(scratch, "src/studio-generated/components"), {
    recursive: true,
  });
  await writeFile(
    path.join(scratch, "src/studio-generated/components/routing-proof-v1.tsx"),
    'export default function Proof(){return <aside data-route-proof="component">REUSABLE COMPONENT</aside>}',
  );
  const front = (title, flags = "studioManaged: true") =>
    `---\ntitle: ${title}\ndescription: Route integration test\ndate: 2026-11-20\ntags: [数学, 研究]\n${flags}\n---\n\n`;
  await writeFile(
    path.join(scratch, "src/content/posts/route-proof.mdx"),
    front("Routing proof") +
      'import Proof from "../../studio-generated/components/routing-proof-v1.tsx";\n\n## Formula\n\n$$\nx^2+y^2=z^2\n$$\n\n<Proof client:visible />\n',
  );
  await writeFile(
    path.join(scratch, "src/content/posts/secret-proof.mdx"),
    front("PRIVATE MUST NOT APPEAR", "studioManaged: true\ndraft: true") +
      "PRIVATE MUST NOT APPEAR",
  );
  await writeFile(
    path.join(scratch, "src/content/posts/retired-proof.mdx"),
    front("RETIRED MUST NOT APPEAR", "studioManaged: false") +
      "RETIRED MUST NOT APPEAR",
  );
  await run(
    [path.join(root, "node_modules/astro/bin/astro.mjs"), "build"],
    scratch,
    { STUDIO_REFERENCE_PREVIEW: "1" },
  );
  const html = async (p) =>
    readFile(path.join(scratch, "dist", p, "index.html"), "utf8");
  const [home, list, math, article, about, reference] = await Promise.all([
    html(""),
    html("posts"),
    html("topics/math"),
    html("writing/route-proof"),
    html("about"),
    html("notes/reading-a-graph"),
  ]);
  for (const page of [home, list, math, article, about]) {
    assert.match(page, /Routing proof|关于/);
    assert.doesNotMatch(
      page,
      /PRIVATE MUST NOT APPEAR|RETIRED MUST NOT APPEAR/,
    );
    assert.match(page, /\/topics\/math\//);
    assert.match(page, /\/posts\//);
  }
  assert.match(article, /REUSABLE COMPONENT/);
  assert.match(article, /astro-island/);
  assert.match(article, /katex/);
  const header = (text) => text.match(/<header>[\s\S]*?<\/header>/)?.[0];
  assert.equal(
    header(article),
    header(reference),
    "article must use the exact reference header",
  );
  const styles = (text) =>
    [...text.matchAll(/<link\b[^>]*>/g)]
      .map((m) => m[0])
      .filter((t) => /rel="stylesheet"/.test(t));
  assert.deepEqual(
    styles(article),
    styles(reference),
    "native styles and order must match reference",
  );
  const search = JSON.parse(
    await readFile(path.join(scratch, "dist/search.json"), "utf8"),
  );
  assert.equal(
    search.find((p) => p.title === "Routing proof").url,
    "/writing/route-proof/",
  );
  assert.match(
    await readFile(path.join(scratch, "dist/rss.xml"), "utf8"),
    /\/writing\/route-proof\//,
  );
  assert.equal(await exists("dist/posts/route-proof/index.html"), false);
  assert.equal(await exists("dist/writing/secret-proof/index.html"), false);
  assert.equal(await exists("dist/writing/retired-proof/index.html"), false);
  await run(
    [
      "--experimental-vm-modules",
      path.join(root, "scripts/verify-yhklab-runtime.mjs"),
      path.join(scratch, "dist"),
    ],
    root,
  );
  console.log(
    "PASS: native template/header/styles, tag lists, custom detail route, MDX component, formula, RSS/search and unpublished/retired exclusions.",
  );
} finally {
  // Remove junctions explicitly before recursively cleaning only this mkdtemp child.
  for (const dir of [
    "node_modules",
    "assets",
    "public",
    "reference-input",
    "rebuilds",
  ])
    await rm(path.join(scratch, dir), { force: true, recursive: false }).catch(
      () => {},
    );
  if (
    path.dirname(scratch) === tmpdir() &&
    path.basename(scratch).startsWith("margin-route-test-")
  )
    await rm(scratch, { recursive: true, force: true });
}
