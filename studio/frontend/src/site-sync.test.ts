import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mergeSnapshots,
  difference,
  prepareSync,
  type SyncSnapshot,
} from "./site-sync.ts";
import { newDraft, newWorkspace } from "./domain.ts";
test("three-way sync merges independent changes and treats missing keys as deletion", () => {
  const result = mergeSnapshots(
    { a: "1", b: "2", c: "3" },
    { a: "4", b: "2" },
    { a: "1", b: "5", c: "3" },
  );
  assert.deepEqual(result.files, { a: "4", b: "5", c: null });
  assert.equal(result.conflicts.length, 0);
});
test("edit/edit and edit/delete conflicts require explicit resolution", () => {
  const result = mergeSnapshots(
    { a: "old", b: "old" },
    { a: "local", b: "local" },
    { a: "remote" },
  );
  assert.equal(result.conflicts.length, 2);
  assert.deepEqual(
    mergeSnapshots({ a: "old" }, { a: "local" }, {}, { a: "remote" }).files,
    { a: null },
  );
});
test("JSON formatting is not a conflict and pending deletion survives", () => {
  assert.equal(
    mergeSnapshots(
      { "x.json": '{"b":2,"a":1}' },
      { "x.json": '{"a":1,"b":2}' },
      { "x.json": '{"b":3,"a":1}' },
    ).conflicts.length,
    0,
  );
  assert.deepEqual(difference({ a: "old" }, { a: null }), { a: null });
});
const manifest =
  '{"version":2,"defaults":{},"sections":{},"assignments":{},"overrides":{},"packages":{}}';
const draft = {
  ...newDraft("example"),
  slug: "example",
  title: "本地",
  description: "描述",
};
const doc = (d = draft) =>
  JSON.stringify({ version: 1, ...d, publication: "mdx" });
const base = {
  "src/studio-publication.json": manifest,
  "src/studio-documents/example.json": doc(),
  "src/content/posts/example.mdx": "mdx",
};
const snapshot: SyncSnapshot = {
  revision: "revision",
  base: "a".repeat(40),
  remote: "b".repeat(40),
  repository: "repo",
  baseFiles: base,
  localFiles: base,
  remoteFiles: base,
};
test("restores published blocks but preserves unrelated private drafts", () => {
  const result = prepareSync(snapshot, newWorkspace(), [newDraft("private")]);
  assert.deepEqual(
    result.drafts.map((d) => d.id),
    ["example"],
  );
  assert.equal(result.workspace.base, snapshot.remote);
  assert.deepEqual(result.workspace.syncFiles, {});
});
test("remote body changes never overwrite concurrent local draft edits", () => {
  const remote = {
    ...base,
    "src/studio-documents/example.json": doc({ ...draft, title: "远端" }),
  };
  const result = prepareSync(
    { ...snapshot, remoteFiles: remote },
    newWorkspace(),
    [{ ...draft, title: "正在编辑" }],
  );
  assert.equal(result.conflicts[0].path, "本地草稿/example");
  assert.equal(result.drafts.length, 0);
  const resolved = prepareSync(
    { ...snapshot, remoteFiles: remote },
    newWorkspace(),
    [{ ...draft, title: "正在编辑" }],
    { "本地草稿/example": "local" },
  );
  assert.equal(resolved.conflicts.length, 0);
  assert.equal(resolved.drafts.length, 0);
});
test("rejects a mismatched Markdown/BlockNote pair instead of reverse converting", () => {
  assert.throws(
    () =>
      prepareSync(
        {
          ...snapshot,
          remoteFiles: {
            ...base,
            "src/content/posts/example.mdx": "changed outside",
          },
        },
        newWorkspace(),
        [],
      ),
    /不一致/,
  );
});
test("accepting remote once does not repeatedly reintroduce unchanged local repository edits", () => {
  const local = {
    ...base,
    "src/studio-publication.json": manifest.replace(
      '"version":2',
      '"version":1',
    ),
  };
  const state = {
    ...newWorkspace(),
    syncBaseline: base,
    syncLocalBaseline: local,
    syncFiles: {},
  };
  assert.equal(
    prepareSync({ ...snapshot, localFiles: local }, state, []).workspace.routing
      ?.version,
    2,
  );
});
