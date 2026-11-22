import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  Menu,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  X,
} from "lucide-react";
import { defaultSiteMap } from "../../../shared/site-map";
import { bridge, native } from "./bridge";
import type { EditorActions } from "./Editor";
import {
  listSite,
  makeRequest,
  newDraft,
  newWorkspace,
  readManifest,
  type Draft,
  type LocalPackage,
  type Preview,
  type Release,
  type RoutingManifest,
  type Settings,
  type SiteState,
  type Workspace,
} from "./domain";
import { errorText } from "./utils";
import { Sidebar, type View } from "./components/Sidebar";
import { WriteView } from "./components/WriteView";
import { ArticlesView } from "./components/ArticlesView";
import { SiteView } from "./components/SiteView";
import { PublishView } from "./components/PublishView";
import { BuildConsole } from "./components/BuildConsole";
import { SettingsModal } from "./components/SettingsModal";
import { Modal } from "./components/Modal";

type Confirm = {
  title: string;
  confirmLabel?: string;
  danger?: boolean;
  body: ReactNode;
  run: () => Promise<unknown>;
};

const VIEW_LABELS: Record<View, string> = {
  write: "写作",
  articles: "文章",
  site: "站点",
  publish: "发布",
};

export function App() {
  const [view, setView] = useState<View>("write");
  const [sideOpen, setSideOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);

  const [workspace, setWorkspace] = useState<Workspace>(newWorkspace);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [site, setSite] = useState<SiteState | null>(null);
  const [siteError, setSiteError] = useState("");
  const [route, setRoute] = useState("/");

  const [buildLog, setBuildLog] = useState<{
    state: "running" | "success" | "failed";
    output: string;
  } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);

  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [save, setSave] = useState<"saved" | "saving" | "failed">("saved");
  const [loaded, setLoaded] = useState(false);

  const current = useRef<Draft | null>(null);
  const ws = useRef(workspace);
  const editor = useRef<EditorActions>(null);
  const activity = useRef(0);
  const coverRequest = useRef(0);
  const syncGuard = useRef({ activity: 0, workspace });
  const queue = useRef(Promise.resolve());
  const workspaceQueue = useRef(Promise.resolve());
  const due = useRef<number | undefined>(undefined);
  const pending = useRef<Draft[]>([]);
  const failed = useRef(false);
  const workspaceFailure = useRef(false);
  const busyRef = useRef(false);

  const fail = (e: unknown) => setError(errorText(e));
  const invalidate = () => {
    activity.current++;
    setPreview(null);
  };

  const storeWorkspace = (next: Workspace, changesPublication = true) => {
    if (changesPublication) invalidate();
    ws.current = next;
    setWorkspace(next);
    workspaceQueue.current = workspaceQueue.current
      .then(() => bridge.saveWorkspace(next))
      .then(() => {
        workspaceFailure.current = false;
      })
      .catch((e) => {
        workspaceFailure.current = true;
        fail(e);
      });
  };

  const flush = () => {
    window.clearTimeout(due.current);
    due.current = undefined;
    const toSave = pending.current.splice(0);
    if (!toSave.length) return queue.current;
    const ids = new Set(toSave.map((x) => x.id));
    setSave("saving");
    queue.current = queue.current
      .then(async () => {
        for (const d of toSave) await bridge.save(d);
        failed.current = false;
        setDrafts((old) =>
          [...toSave].reverse().concat(old.filter((d) => !ids.has(d.id))),
        );
        if (!pending.current.length) setSave("saved");
      })
      .catch((e) => {
        failed.current = true;
        for (const d of toSave) {
          if (!pending.current.some((x) => x.id === d.id)) {
            pending.current.push(d);
          }
        }
        setSave("failed");
        fail(e);
      });
    return queue.current;
  };

  const select = (d: Draft) => {
    coverRequest.current++;
    void flush();
    invalidate();
    current.current = d;
    setDraft(d);
    setView("write");
    setSideOpen(false);
  };

  const patchDraft = (part: Partial<Draft>, base = current.current) => {
    if (!base) return;
    invalidate();
    const d = { ...base, ...part, updated: new Date().toISOString() };
    current.current = d;
    setDraft(d);
    pending.current = pending.current.filter((x) => x.id !== d.id).concat(d);
    setSave("saving");
    window.clearTimeout(due.current);
    due.current = window.setTimeout(() => void flush(), 350);
  };

  const create = () => {
    const d = newDraft();
    select(d);
    patchDraft({}, d);
  };

  const duplicateDraft = (source: Draft) => {
    const base = newDraft();
    const copy: Draft = {
      ...structuredClone(source),
      id: base.id,
      slug: `${source.slug || "post"}-copy`,
      title: source.title ? `${source.title}（副本）` : "未命名文章（副本）",
      updated: new Date().toISOString(),
    };
    select(copy);
    patchDraft({}, copy);
  };

  const requestDeleteDraft = (target: Draft) => {
    setConfirm({
      title: "删除本地草稿",
      confirmLabel: "确认删除",
      danger: true,
      body: (
        <p>
          确定要删除草稿 <strong>「{target.title || "未命名草稿"}」</strong>{" "}
          及其历史修订记录吗？此操作仅删除本机草稿，不会删除已发布到仓库的线上文章。
        </p>
      ),
      run: async () => {
        pending.current = pending.current.filter((x) => x.id !== target.id);
        await flush();
        await bridge.deleteDraft(target.id);
        setDrafts((old) => {
          const remaining = old.filter((d) => d.id !== target.id);
          if (current.current?.id === target.id) {
            const next = remaining[0] ?? null;
            current.current = next;
            setDraft(next);
            setInspectorOpen(false);
          }
          return remaining;
        });
        invalidate();
      },
    });
  };

  const restoreRevision = (snapshot: Draft) => {
    if (!current.current) return;
    const restored: Draft = {
      ...structuredClone(snapshot),
      id: current.current.id,
      updated: new Date().toISOString(),
    };
    patchDraft(restored, current.current);
    setEditorEpoch((e) => e + 1);
  };

  const loadSite = async () => {
    if (!native) return;
    try {
      const snapshot = await bridge.site();
      readManifest(snapshot);
      listSite(snapshot);
      const existing = ws.current.routing ?? readManifest(snapshot);
      if (
        !existing.siteMap &&
        (!ws.current.routing ||
          ws.current.base === snapshot.base ||
          ws.current.base === snapshot.compatibleWorkspaceBase)
      ) {
        const managedPaths = new Set(
          listSite(snapshot)
            .filter((p) => p.managed)
            .map((p) => `/posts/${p.slug}/`),
        );
        const migrated = {
          ...existing,
          version: 2 as const,
          siteMap: defaultSiteMap(),
          sections: {},
          assignments: {},
          overrides: Object.fromEntries(
            Object.entries(existing.overrides).filter(([path]) =>
              managedPaths.has(path),
            ),
          ),
        };
        storeWorkspace(
          { ...ws.current, routing: migrated, base: snapshot.base },
          false,
        );
      }
      if (
        snapshot.compatibleWorkspaceBase &&
        ws.current.routing &&
        ws.current.base === snapshot.compatibleWorkspaceBase
      ) {
        storeWorkspace({ ...ws.current, base: snapshot.base }, false);
      }
      setSite(snapshot);
      setSiteError("");
      return snapshot;
    } catch (e) {
      setSite(null);
      setSiteError(errorText(e));
      return undefined;
    }
  };

  const go = (next: View) => {
    void flush();
    setView(next);
    setSideOpen(false);
    setInspectorOpen(false);
    if (next !== "write") setFocusMode(false);
    if (next === "site") void loadSite();
  };

  const run = async <T,>(label: string, fn: () => Promise<T>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(label);
    setError("");
    try {
      return await fn();
    } catch (e) {
      fail(e);
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  };

  useEffect(() => {
    let alive = true;
    void Promise.all([
      bridge.drafts(),
      bridge.workspace(),
      bridge.settings(),
      bridge.releases(),
    ])
      .then(([ds, w, c, rs]) => {
        if (!alive) return;
        setDrafts(ds);
        const d = ds[0] ?? null;
        current.current = d;
        setDraft(d);
        if (w) {
          setWorkspace(w);
          ws.current = w;
        }
        setSettings(c);
        setReleases(rs);
        setLoaded(true);
        void loadSite();
      })
      .catch((e) => {
        if (alive) {
          fail(e);
          setLoaded(true);
        }
      });

    const cleanup = bridge.onClose(
      () =>
        void (async () => {
          if (busyRef.current) {
            fail(Error("操作进行中，请等待完成后关闭。"));
            return;
          }
          await flush();
          await workspaceQueue.current;
          if (!failed.current && !workspaceFailure.current) {
            await bridge.finishClose();
          }
        })().catch(fail),
    );

    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        create();
      } else if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        setInspectorOpen(false);
        setSideOpen(false);
      }
    };
    const onBlur = () => void flush();
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);

    return () => {
      alive = false;
      void cleanup.then((off) => off()).catch(() => {});
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = workspace.theme;
    document.documentElement.classList.toggle("dark", workspace.theme === "dark");
  }, [workspace.theme]);

  const published = site ? readManifest(site) : null;
  const manifest =
    workspace.routing && workspace.base === site?.base
      ? workspace.routing
      : published;
  const library = Object.assign(
    {},
    published?.packages,
    manifest?.packages,
    workspace.packages,
  );
  const components: LocalPackage[] = Object.entries(library)
    .filter(([, p]) => p.kind === "component")
    .map(([key, p]) => ({
      ...p,
      key,
      files: workspace.packages[key]?.files ?? {},
    }));
  const templates = Object.entries(library)
    .filter(([, p]) => p.kind === "template")
    .map(([key, p]) => ({ key, name: p.name }));
  const posts = site ? listSite(site) : [];

  const changedBase = !!(
    workspace.routing &&
    site &&
    workspace.base !== site.base
  );

  const editRules = (change: (m: RoutingManifest) => void) => {
    if (!site || !manifest || changedBase) throw Error("请先同步站点基线");
    const next = structuredClone(manifest);
    change(next);
    storeWorkspace({ ...ws.current, routing: next, base: site.base });
  };

  const compilePreview = (mode: "write" | "site") =>
    run("正在构建站点预览", async () => {
      if (!native) throw Error("构建预览需要运行 Windows 桌面客户端。");
      const stamp = activity.current;
      await flush();
      await workspaceQueue.current;
      if (failed.current || workspaceFailure.current) {
        throw Error("先解决保存失败再构建。");
      }
      const baseline = await loadSite();
      if (!baseline) throw Error("无法读取已提交的站点基线。");
      const focused =
        mode === "write" ? (current.current ?? undefined) : undefined;
      const print = editor.current?.markdown;
      if (focused && !print) throw Error("编辑器尚未准备好。");
      const req = makeRequest({
        site: baseline,
        workspace: ws.current,
        draft: focused,
        markdown: print ?? (() => ""),
        previewPath: mode === "site" ? route : undefined,
      });
      setPreview(null);
      setBuildLog({ state: "running", output: "" });
      setLogOpen(true);
      let result: Preview;
      try {
        const id = await bridge.startPreview(req);
        let offset = 0;
        let output = "";
        for (;;) {
          const status = await bridge.previewStatus(id, offset);
          offset = status.offset;
          if (status.truncated) output = "[较早的输出已截断]\n";
          output = (output + status.output).slice(-512_000);
          if (status.error && !status.more) output += `\n${status.error}\n`;
          setBuildLog({ state: status.state, output });
          if (status.state !== "running" && !status.more) {
            if (!status.result) throw Error(status.error || "构建没有返回预览");
            result = status.result;
            break;
          }
          if (!status.more) {
            await new Promise((resolve) => setTimeout(resolve, 120));
          }
        }
      } catch (e) {
        setBuildLog((prev) => ({
          state: "failed",
          output: prev?.output ? prev.output : errorText(e),
        }));
        throw e;
      }
      if (stamp !== activity.current) {
        throw Error("构建期间内容已变化，请重新预览。");
      }
      setPreview(result);
      await bridge.open(result.url);
    });

  const updateRelease = (r: Release) => {
    setReleases((list) => [r, ...list.filter((x) => x.id !== r.id)]);
  };

  const publish = () => {
    const snapshot = preview;
    const stamp = activity.current;
    if (!snapshot) return;
    setConfirm({
      title: "创建发布 PR",
      confirmLabel: "创建 PR",
      body: (
        <>
          <p>
            以下 {snapshot.files.length} 个文件将推送至公开 GitHub 仓库分支并创建
            PR，此时不会自动合并或部署：
          </p>
          <ul className="ms-changed-files">
            {snapshot.files.map((f) => (
              <li key={f}>
                <code>{f}</code>
              </li>
            ))}
          </ul>
        </>
      ),
      run: async () => {
        if (stamp !== activity.current) {
          throw Error("预览已失效，请重新构建。");
        }
        updateRelease(await bridge.createRelease(snapshot.id));
        setPreview(null);
        go("publish");
      },
    });
  };

  const merge = (r: Release) => {
    setConfirm({
      title: "确认合并并发布",
      confirmLabel: "合并到 main",
      body: (
        <p>
          PR #{r.number} 将合并到 <code>main</code> 并触发线上部署。桌面端会再次核对提交{" "}
          <code>{r.head.slice(0, 8)}</code>。
        </p>
      ),
      run: async () => updateRelease(await bridge.merge(r.id, r.head)),
    });
  };

  const saveConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    await run("保存设置", async () => {
      await bridge.saveSettings(settings, "", false);
      invalidate();
      setSettingsOpen(false);
      await loadSite();
    });
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    void bridge.settings().then(setSettings).catch(fail);
  };

  return (
    <div className={`ms-shell ${focusMode ? "is-focus-mode" : ""}`}>
      {!focusMode && (
        <Sidebar
          view={view}
          drafts={drafts}
          activeDraftId={draft?.id}
          releaseCount={releases.length}
          loaded={loaded}
          dark={workspace.theme === "dark"}
          open={sideOpen}
          onClose={() => setSideOpen(false)}
          onNavigate={go}
          onCreate={create}
          onSelectDraft={select}
          onDeleteDraft={requestDeleteDraft}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleTheme={() =>
            storeWorkspace(
              {
                ...ws.current,
                theme: workspace.theme === "dark" ? "light" : "dark",
              },
              false,
            )
          }
        />
      )}

      <div className="ms-main-col">
        <header className="ms-topbar">
          <div className="ms-topbar-left">
            {!focusMode && (
              <button
                type="button"
                className="ms-icon-btn ms-mobile-only"
                aria-label="打开导航"
                onClick={() => setSideOpen(true)}
              >
                <Menu size={18} />
              </button>
            )}
            <div className="ms-crumb">
              <span>{VIEW_LABELS[view]}</span>
              {view === "write" && draft && (
                <>
                  <ChevronRight size={13} />
                  <strong title={draft.title}>
                    {draft.title || "无标题文章"}
                  </strong>
                </>
              )}
            </div>
          </div>

          <div className="ms-topbar-right">
            {view === "write" && draft && (
              <span className={`ms-save-pill is-${save}`} role="status">
                <i aria-hidden="true" />
                {save === "saving"
                  ? "保存中"
                  : save === "failed"
                    ? "保存失败"
                    : "已保存"}
              </span>
            )}

            {buildLog && (
              <button
                type="button"
                className={`ms-icon-btn ${logOpen ? "is-active" : ""}`}
                title="构建输出"
                aria-label="构建输出"
                onClick={() => setLogOpen(!logOpen)}
              >
                <Terminal size={15} />
              </button>
            )}

            {(view === "write" || view === "site") && (
              <button
                type="button"
                className="ms-btn ms-btn-outline ms-btn-sm"
                disabled={!!busy || (view === "write" && !draft)}
                onClick={() =>
                  void compilePreview(view === "write" ? "write" : "site")
                }
              >
                <ExternalLink size={14} />
                <span>预览站点</span>
              </button>
            )}

            {!!preview?.files.length && (
              <button
                type="button"
                className="ms-btn ms-btn-primary ms-btn-sm"
                disabled={!!busy}
                onClick={publish}
              >
                <span>创建发布 PR</span>
                <ArrowUpRight size={14} />
              </button>
            )}

            {view === "write" && draft && (
              <button
                type="button"
                className={`ms-icon-btn ${inspectorOpen ? "is-active" : ""}`}
                title="文章属性与封面"
                aria-label="文章属性与封面"
                onClick={() => setInspectorOpen(!inspectorOpen)}
              >
                <SlidersHorizontal size={16} />
              </button>
            )}
          </div>
        </header>

        {!!busy && (
          <div className="ms-banner is-progress" role="status">
            <RefreshCw size={13} className="spin" />
            <span>{busy}…</span>
          </div>
        )}

        {error && (
          <div className="ms-banner is-error" role="alert">
            <CircleAlert size={15} />
            <details open={error.length < 180}>
              <summary>{error.split("\n")[0].slice(0, 180)}</summary>
              {error.length >= 180 && <pre>{error}</pre>}
            </details>
            <button
              type="button"
              className="ms-icon-btn"
              aria-label="关闭错误提示"
              onClick={() => setError("")}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {!native && (
          <div className="ms-banner is-info">
            浏览器预览模式 · 草稿保存在本地浏览器；SQLite、仓库构建预览与 PR 发布需运行桌面端
          </div>
        )}

        <main id="workspace-main" className="ms-workspace">
          {view === "write" && (
            <WriteView
              draft={draft}
              loaded={loaded}
              dark={workspace.theme === "dark"}
              editorEpoch={editorEpoch}
              editorRef={editor}
              components={components}
              focusMode={focusMode}
              inspectorOpen={inspectorOpen}
              onToggleFocus={() => setFocusMode(!focusMode)}
              onToggleInspector={setInspectorOpen}
              onCreate={create}
              onPatch={patchDraft}
              onApplyCover={(load) => {
                if (!draft) return;
                const reqId = ++coverRequest.current;
                const isCurrent = () =>
                  reqId === coverRequest.current &&
                  current.current?.id === draft.id;
                void load()
                  .then((cover) => {
                    if (isCurrent()) patchDraft({ cover });
                  })
                  .catch((e: unknown) => {
                    if (isCurrent()) fail(e);
                  });
              }}
              onClearCover={() => {
                coverRequest.current++;
                patchDraft({ cover: "" });
              }}
              onRestoreRevision={restoreRevision}
              onDeleteDraft={requestDeleteDraft}
              onError={fail}
            />
          )}

          {view === "articles" && (
            <ArticlesView
              drafts={drafts}
              posts={posts}
              dark={workspace.theme === "dark"}
              onCreate={create}
              onSelect={select}
              onDuplicate={duplicateDraft}
              onDelete={requestDeleteDraft}
            />
          )}

          {view === "site" && (
            <SiteView
              site={site}
              siteError={siteError}
              manifest={manifest}
              posts={posts}
              templates={templates}
              workspace={workspace}
              changedBase={changedBase}
              loaded={loaded}
              busy={!!busy}
              route={route}
              onOpenSettings={() => setSettingsOpen(true)}
              onChangeManifest={editRules}
              onPositions={(mapPositions) =>
                storeWorkspace({ ...ws.current, mapPositions }, false)
              }
              onSelectRoute={(path) => {
                setRoute(path);
                setError("");
              }}
              onAutoSyncChange={(enabled) =>
                storeWorkspace({ ...ws.current, autoSync: enabled }, false)
              }
              beforeSync={async () => {
                await flush();
                await workspaceQueue.current;
                if (failed.current || workspaceFailure.current) {
                  throw Error("请先解决保存失败");
                }
                syncGuard.current = {
                  activity: activity.current,
                  workspace: ws.current,
                };
                return {
                  workspace: structuredClone(ws.current),
                  drafts: await bridge.drafts(),
                };
              }}
              afterSync={async () => {
                const [next, ds] = await Promise.all([
                  bridge.workspace(),
                  bridge.drafts(),
                ]);
                if (
                  syncGuard.current.activity !== activity.current ||
                  syncGuard.current.workspace !== ws.current
                ) {
                  throw Error(
                    "同步结果返回时又发生了编辑，当前编辑已保留，请再次同步。",
                  );
                }
                invalidate();
                if (next) {
                  ws.current = next;
                  setWorkspace(next);
                }
                setDrafts(ds);
                if (current.current) {
                  const restored = ds.find((d) => d.id === current.current?.id);
                  if (restored) {
                    current.current = restored;
                    setDraft(restored);
                    setEditorEpoch((e) => e + 1);
                  }
                }
                await loadSite();
              }}
            />
          )}

          {view === "publish" && (
            <PublishView
              releases={releases}
              busy={!!busy}
              onBackToWrite={() => go("write")}
              onOpenUrl={(url) => void bridge.open(url)}
              onRefresh={(id) =>
                void run("刷新发布状态", async () =>
                  updateRelease(await bridge.refresh(id)),
                )
              }
              onMerge={merge}
            />
          )}
        </main>

        {logOpen && buildLog && (
          <BuildConsole
            state={buildLog.state}
            output={buildLog.output}
            preview={preview}
            onOpenPreview={(url) => void bridge.open(url)}
            onClose={() => setLogOpen(false)}
          />
        )}
      </div>

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          busy={!!busy}
          onChange={setSettings}
          onSave={saveConfig}
          onClose={closeSettings}
        />
      )}

      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <div className="ms-confirm-copy">{confirm.body}</div>
          <div className="ms-modal-actions">
            <button
              type="button"
              className="ms-btn ms-btn-ghost"
              onClick={() => setConfirm(null)}
            >
              取消
            </button>
            <button
              type="button"
              className={`ms-btn ${confirm.danger ? "ms-btn-danger" : "ms-btn-primary"}`}
              onClick={() => {
                const choice = confirm;
                setConfirm(null);
                void run(choice.title, choice.run);
              }}
            >
              {confirm.confirmLabel || confirm.title}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
