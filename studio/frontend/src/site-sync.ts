import type { Draft, Workspace, RoutingManifest } from "./domain.ts";
export type FileSnapshot = Record<string, string | null>;
export type SyncConflict = {
  path: string;
  base: string | null;
  local: string | null;
  remote: string | null;
};
export type SyncSnapshot = {
  revision: string;
  base: string;
  remote: string;
  repository: string;
  baseFiles: FileSnapshot;
  localFiles: FileSnapshot;
  remoteFiles: FileSnapshot;
};
const equal = (a: string | null, b: string | null, path: string) => {
  if (a === b) return true;
  if (a === null || b === null || !path.endsWith(".json")) return false;
  try {
    return stable(JSON.parse(a)) === stable(JSON.parse(b));
  } catch {
    return false;
  }
};
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ":" + stable(v))
      .join(",")}}`;
  return JSON.stringify(value);
}
/** Missing keys are deletions, not an empty file. Neither side wins a conflict by timestamp. */
export function mergeSnapshots(
  base: FileSnapshot,
  local: FileSnapshot,
  remote: FileSnapshot,
  choices: Record<string, "local" | "remote"> = {},
) {
  const files: FileSnapshot = {},
    conflicts: SyncConflict[] = [];
  for (const path of new Set([
    ...Object.keys(base),
    ...Object.keys(local),
    ...Object.keys(remote),
  ])) {
    const b = base[path] ?? null,
      l = local[path] ?? null,
      r = remote[path] ?? null;
    if (equal(l, r, path) || equal(b, r, path)) files[path] = l;
    else if (equal(b, l, path)) files[path] = r;
    else if (choices[path]) files[path] = choices[path] === "local" ? l : r;
    else {
      conflicts.push({ path, base: b, local: l, remote: r });
      files[path] = l;
    }
  }
  return { files, conflicts };
}
export function difference(base: FileSnapshot, next: FileSnapshot) {
  return Object.fromEntries(
    [...new Set([...Object.keys(base), ...Object.keys(next)])]
      .filter((p) => !equal(base[p] ?? null, next[p] ?? null, p))
      .map((p) => [p, next[p] ?? null]),
  );
}
const manifestPath = "src/studio-publication.json";
function readDraft(raw: string | null | undefined): Draft | null {
  if (!raw) return null;
  const value = JSON.parse(raw);
  if (
    value.version !== 1 ||
    typeof value.id !== "string" ||
    !Array.isArray(value.blocks) ||
    typeof value.slug !== "string"
  )
    throw Error("远端块原稿格式无效");
  const { version: _v, publication: _p, ...draft } = value;
  return draft;
}
function sameDraft(a: Draft | null, b: Draft | null) {
  if (!a || !b) return a === b;
  const { updated: _a, ...left } = a,
    { updated: _b, ...right } = b;
  return (
    stable(left).replaceAll("/__studio_assets/", "/studio-media/") ===
    stable(right).replaceAll("/__studio_assets/", "/studio-media/")
  );
}
export function prepareSync(
  snapshot: SyncSnapshot,
  workspace: Workspace,
  drafts: Draft[],
  choices: Record<string, "local" | "remote"> = {},
) {
  const base = workspace.syncBaseline ?? snapshot.baseFiles;
  const local = {
    ...base,
    ...difference(
      workspace.syncLocalBaseline ?? snapshot.baseFiles,
      snapshot.localFiles,
    ),
    ...workspace.syncFiles,
  };
  if (workspace.routing)
    local[manifestPath] = JSON.stringify(workspace.routing);
  const merged = mergeSnapshots(base, local, snapshot.remoteFiles, choices);
  const restored: Draft[] = [];
  if (merged.conflicts.length)
    return { conflicts: merged.conflicts, drafts: restored, workspace };
  for (const [path, raw] of Object.entries(base)) {
    if (
      !/^src\/studio-documents\/[a-z0-9-]+\.json$/.test(path) ||
      !raw ||
      merged.files[path]
    )
      continue;
    const previous = readDraft(raw)!;
    const current = drafts.find((d) => d.id === previous.id);
    if (current && !sameDraft(current, previous)) {
      const key = `本地草稿/${current.id}`;
      if (choices[key] === "remote")
        restored.push({ ...current, isDraft: true });
      else if (choices[key] !== "local")
        merged.conflicts.push({
          path: key,
          base: JSON.stringify(previous),
          local: JSON.stringify(current),
          remote: null,
        });
    }
  }
  for (const [path, raw] of Object.entries(merged.files)) {
    if (!/^src\/studio-documents\/[a-z0-9-]+\.json$/.test(path) || !raw)
      continue;
    const d = readDraft(raw)!;
    const document = JSON.parse(raw);
    const mdx = merged.files[`src/content/posts/${d.slug}.mdx`];
    if (document.publication !== mdx)
      throw Error(
        `文章 ${d.title} 的 MDX 与块原稿不一致，请先解决源文件冲突，不能有损转换原稿。`,
      );
    const current = drafts.find((x) => x.id === d.id),
      previous = readDraft(base[path]);
    if (!current || sameDraft(current, previous) || sameDraft(current, d))
      restored.push(d);
    else if (!sameDraft(previous, d)) {
      const key = `本地草稿/${d.id}`;
      if (choices[key] === "remote") restored.push(d);
      else if (choices[key] !== "local")
        merged.conflicts.push({
          path: key,
          base: previous ? JSON.stringify(previous, null, 2) : null,
          local: JSON.stringify(current, null, 2),
          remote: JSON.stringify(d, null, 2),
        });
    }
  }
  if (!merged.files[manifestPath])
    throw Error("远端和本地都没有可用的站点配置");
  const routing = JSON.parse(merged.files[manifestPath]!) as RoutingManifest;
  if (![1, 2].includes(routing.version)) throw Error("不支持此版本的站点配置");
  return {
    conflicts: merged.conflicts,
    drafts: restored,
    workspace: {
      ...workspace,
      routing,
      base: snapshot.remote,
      syncBase: snapshot.remote,
      syncFiles: difference(snapshot.remoteFiles, merged.files),
      syncBaseline: snapshot.remoteFiles,
      syncLocalBaseline: snapshot.localFiles,
    } satisfies Workspace,
  };
}
