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
  for (const dir of ["src", "shared", "scripts"])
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
  for (const dir of ["node_modules", "assets", "public"]) {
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
  for (const n of map.nodes) if (n.kind === "detail") n.path = "/writing/{slug}/";
  map.nodes.push({
    id: "about",
    kind: "page",
    title: "关于",
    path: "/about/",
    document: "route-proof",
    template: "openai",
  });
  map.links.push({ id: "about", source: "research", target: "about" });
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
  const front = (title, flags = "") =>
    `---\ntitle: ${title}\ndescription: Route integration test\ndate: 2026-11-20\ntags: [数学, 研究]\n${flags}---\n\n`;
  await writeFile(
    path.join(scratch, "src/content/posts/route-proof.mdx"),
    front("Routing proof") +
      'import Proof from "../../studio-generated/components/routing-proof-v1.tsx";\n\n## Formula\n\n$$\nx^2+y^2=z^2\n$$\n\n<Proof client:visible />\n',
  );
  await writeFile(
    path.join(scratch, "src/content/posts/secret-proof.mdx"),
    front("PRIVATE MUST NOT APPEAR", "draft: true\n") +
      "PRIVATE MUST NOT APPEAR",
  );

  await run([path.join(root, "node_modules/astro/bin/astro.mjs"), "build"], scratch);
  const html = async (p) =>
    readFile(path.join(scratch, "dist", p, "index.html"), "utf8");
  const [home, math, article, about] = await Promise.all([
    html(""),
    html("topics/math"),
    html("writing/route-proof"),
    html("about"),
  ]);
  for (const page of [home, math, article, about]) {
    assert.match(page, /Routing proof|关于/);
    assert.doesNotMatch(page, /PRIVATE MUST NOT APPEAR/);
    assert.match(page, /\/topics\/math\//);
  }
  assert.match(article, /REUSABLE COMPONENT/);
  assert.match(article, /astro-island/);
  assert.match(article, /katex/);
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
  console.log(
    "PASS: site-map routing, tag lists, custom detail route, MDX component, formula, RSS/search and draft exclusions.",
  );
} finally {
  for (const dir of ["node_modules", "assets", "public"])
    await rm(path.join(scratch, dir), { force: true, recursive: false }).catch(
      () => {},
    );
  if (
    path.dirname(scratch) === tmpdir() &&
    path.basename(scratch).startsWith("margin-route-test-")
  )
    await rm(scratch, { recursive: true, force: true });
}
