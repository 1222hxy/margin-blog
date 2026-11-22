import { ArticleCoverField } from "./ArticleCoverField";
import { SyncControls } from "./SyncControls";
import { SiteMapEditor } from "./SiteMapEditor";
import { defaultSiteMap } from "../../../shared/site-map";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  FileText,
  GitPullRequest,
  Globe2,
  Menu,
  Moon,
  PanelRight,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { bridge, native } from "./bridge";
import { Editor, componentDragType, type EditorActions } from "./Editor";
import {
  agentMessages,
  listSite,
  makeRequest,
  newDraft,
  newWorkspace,
  parseProposal,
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

type View = "write" | "articles" | "site" | "publish";
type Panel = "article" | "agent" | "components";
type Confirm = { title: string; body: ReactNode; run: () => Promise<unknown> };
const nav = [
  { key: "write", label: "写作", icon: FileText },
  { key: "articles", label: "文章列表", icon: FileText },
  { key: "site", label: "站点", icon: Globe2 },
  { key: "publish", label: "发布记录", icon: GitPullRequest },
] as const;
const states: Record<string, string> = {
  checking: "检查中",
  ready: "待确认",
  failed: "检查失败",
  closed: "已关闭",
  changed: "快照已失效",
  deployFailed: "部署失败",
  deploying: "部署中",
  live: "已上线",
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App() {
  const [view, setView] = useState<View>("write"),
    [panel, setPanel] = useState<Panel | null>(null),
    [side, setSide] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]),
    [draft, setDraft] = useState<Draft | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>(newWorkspace),
    [settings, setSettings] = useState<Settings | null>(null),
    [settingsOpen, openSettings] = useState(false);
  const [site, setSite] = useState<SiteState | null>(null),
    [siteError, setSiteError] = useState("");
  const [buildLog, setBuildLog] = useState<{
    state: "running" | "success" | "failed";
    output: string;
  } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const logView = useRef<HTMLPreElement>(null);
  const followLog = useRef(true);
  const [preview, setPreview] = useState<Preview | null>(null),
    [releases, setReleases] = useState<Release[]>([]),
    [confirm, setConfirm] = useState<Confirm | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [save, setSave] = useState<"saved" | "saving" | "failed">("saved"),
    [loaded, setLoaded] = useState(false);
  const [prompt, setPrompt] = useState(""),
    [agentKind, setAgentKind] = useState<"component" | "template">("component"),
    [proposal, setProposal] = useState<LocalPackage | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [articleQuery, setArticleQuery] = useState(""),
    [articleTag, setArticleTag] = useState(""),
    [articleSort, setArticleSort] = useState("newest");
  const [route, setRoute] = useState("/");
  const [vaultKey, setVaultKey] = useState("");
  const current = useRef<Draft | null>(null),
    ws = useRef(workspace),
    editor = useRef<EditorActions>(null),
    activity = useRef(0);
  const coverRequest = useRef(0);
  const syncGuard = useRef({ activity: 0, workspace });
  const queue = useRef(Promise.resolve()),
    workspaceQueue = useRef(Promise.resolve()),
    due = useRef<number | undefined>(undefined),
    pending = useRef<Draft[]>([]),
    failed = useRef(false),
    workspaceFailure = useRef(false),
    busyRef = useRef(false);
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
          if (!pending.current.some((x) => x.id === d.id))
            pending.current.push(d);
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
    setSide(false);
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
    setSide(false);
    setPanel(null);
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
          if (!failed.current && !workspaceFailure.current)
            await bridge.finishClose();
        })().catch(fail),
    );
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        setPanel(null);
        setSide(false);
      }
    };
    const before = () => void flush();
    window.addEventListener("keydown", esc);
    window.addEventListener("blur", before);
    return () => {
      alive = false;
      void cleanup.then((off) => off()).catch(() => {});
      window.removeEventListener("keydown", esc);
      window.removeEventListener("blur", before);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = workspace.theme;
    document.documentElement.classList.toggle(
      "dark",
      workspace.theme === "dark",
    );
  }, [workspace.theme]);
  const published = site ? readManifest(site) : null;
  const manifest =
    workspace.routing && workspace.base === site?.base
      ? workspace.routing
      : published;
  const library = Object.assign({}, published?.packages, manifest?.packages, workspace.packages);
  const components = Object.entries(library)
    .filter(([, p]) => p.kind === "component")
    .map(([key, p]): LocalPackage => ({
      ...p,
      key,
      files: workspace.packages[key]?.files ?? {},
    }));
  const templates = Object.entries(library).filter(
    ([, p]) => p.kind === "template",
  );
  const posts = site ? listSite(site) : [];
  useEffect(() => {
    if (logOpen && followLog.current && logView.current)
      logView.current.scrollTop = logView.current.scrollHeight;
  }, [logOpen, buildLog?.output]);
  const changedBase = !!(
    workspace.routing &&
    site &&
    workspace.base !== site.base
  );
  function editRules(change: (m: RoutingManifest) => void) {
    if (!site || !manifest || changedBase) throw Error("请先同步站点基线");
    const next = structuredClone(manifest);
    change(next);
    storeWorkspace({ ...ws.current, routing: next, base: site.base });
  }
  const compilePreview = (mode: "write" | "site") =>
    run("正在构建站点", async () => {
      if (!native) throw Error("构建需要 Windows 桌面客户端。");
      const stamp = activity.current;
      await flush();
      await workspaceQueue.current;
      if (failed.current || workspaceFailure.current)
        throw Error("先解决保存失败再构建。");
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
      followLog.current = true;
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
          if (!status.more)
            await new Promise((resolve) => setTimeout(resolve, 320));
        }
      } catch (error) {
        setBuildLog((prev) => ({
          state: "failed",
          output: prev?.output ? prev.output : errorText(error),
        }));
        throw error;
      }
      if (stamp !== activity.current)
        throw Error("构建期间内容已变化，请重新预览。");
      setPreview(result);
      await bridge.open(result.url);
    });
  function generate(e: FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    const kind = agentKind,
      input = prompt;
    void run("Agent 正在生成", async () => {
      setProposal(null);
      const answer = await bridge.generate(agentMessages(kind, input));
      setProposal(
        parseProposal(answer, kind, [
          ...Object.keys(ws.current.packages),
          ...Object.keys(published?.packages ?? {}),
        ]),
      );
    });
  }
  function keepProposal(
    p: LocalPackage,
    action: "library" | "insert" | "apply",
  ) {
    try {
      if (action === "apply") {
        if (!site || !manifest || changedBase)
          throw Error("请先连接并刷新站点。");
        const next = structuredClone(manifest);
        next.defaults = { list: p.key, article: p.key };
        if (next.siteMap)
          next.siteMap.nodes = next.siteMap.nodes.map((n) => ({
            ...n,
            template: p.key,
          }));
        storeWorkspace({
          ...ws.current,
          packages: { ...ws.current.packages, [p.key]: p },
          routing: next,
          base: site.base,
        });
      } else {
        storeWorkspace({
          ...ws.current,
          packages: { ...ws.current.packages, [p.key]: p },
        });
        if (action === "insert") editor.current?.insert(p);
      }
      setProposal(null);
    } catch (e) {
      fail(e);
    }
  }
  function updateRelease(r: Release) {
    setReleases((list) => [r, ...list.filter((x) => x.id !== r.id)]);
  }
  function publish() {
    const snapshot = preview;
    const stamp = activity.current;
    if (!snapshot) return;
    setConfirm({
      title: "创建发布 PR",
      body: (
        <>
          {snapshot.files.length} 个文件将进入公开 GitHub
          仓库，包含本次预览所列内容。现在不会合并或部署。
          <ul className="changed-files">
            {snapshot.files.map((f) => (
              <li key={f}>
                <code>{f}</code>
              </li>
            ))}
          </ul>
        </>
      ),
      run: async () => {
        if (stamp !== activity.current) throw Error("预览已失效，请重新构建。");
        updateRelease(await bridge.createRelease(snapshot.id));
        setPreview(null);
        go("publish");
      },
    });
  }
  function merge(r: Release) {
    setConfirm({
      title: "确认合并并发布",
      body: (
        <>
          PR #{r.number} 将合并到 main 并触发生产部署。App 会再次检查提交{" "}
          {r.head.slice(0, 8)}。
        </>
      ),
      run: async () => updateRelease(await bridge.merge(r.id, r.head)),
    });
  }
  async function saveConfig(e: FormEvent, clear = false) {
    e.preventDefault();
    if (!settings) return;
    await run("保存设置", async () => {
      await bridge.saveSettings(settings, clear ? "" : vaultKey, clear);
      invalidate();
      setVaultKey("");
      openSettings(false);
      await loadSite();
    });
  }
  const openAgent = (kind: "component" | "template") => {
    setAgentKind(kind);
    setPanel("agent");
  };
  const closeSettings = () => {
    openSettings(false);
    setVaultKey("");
    void bridge.settings().then(setSettings).catch(fail);
  };
  return (
    <div
      className={`studio ${side ? "nav-open" : ""} ${panel ? "panel-open" : ""}`}
    >
      <a className="skip-link" href="#workspace-main">
        跳到主要内容
      </a>
      <aside className="sidebar" aria-label="工作区导航">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            M
          </div>
          <div>
            <strong>MARGIN</strong>
            <span>STUDIO</span>
          </div>
          <button
            type="button"
            className="icon mobile-only side-close"
            aria-label="收起导航"
            onClick={() => setSide(false)}
          >
            <X size={17} />
          </button>
        </div>
        <button className="new-post" onClick={create} disabled={!loaded}>
          <Plus size={16} /> 新建文章
        </button>
        <div className="sidebar-label">工作区</div>
        <nav>
          {nav.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              className={view === key ? "active" : ""}
              aria-current={view === key ? "page" : undefined}
              onClick={() => go(key)}
            >
              <Icon size={17} />
              {label}
              {view === key && <ChevronRight size={14} className="nav-caret" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-label recent-label">
          最近草稿 <span>{drafts.length}</span>
        </div>
        <div className="draft-list">
          {drafts.length ? (
            drafts.map((d) => (
              <button
                key={d.id}
                className={
                  view === "write" && draft?.id === d.id ? "current" : ""
                }
                onClick={() => select(d)}
                title={d.title || "未命名草稿"}
              >
                <FileText size={14} />
                <span>{d.title || "未命名草稿"}</span>
              </button>
            ))
          ) : (
            <p>还没有草稿</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <button className="button subtle" onClick={() => openSettings(true)}>
            <Settings2 size={16} /> 设置
          </button>
          <button
            className="icon"
            aria-label={workspace.theme === "dark" ? "切换浅色" : "切换深色"}
            onClick={() =>
              storeWorkspace(
                {
                  ...ws.current,
                  theme: workspace.theme === "dark" ? "light" : "dark",
                },
                false,
              )
            }
          >
            {workspace.theme === "dark" ? (
              <Sun size={17} />
            ) : (
              <Moon size={17} />
            )}
          </button>
        </div>
      </aside>
      {side && (
        <button
          className="nav-scrim"
          aria-label="关闭导航"
          onClick={() => setSide(false)}
        />
      )}
      <div className="main-column">
        <header className="topbar">
          <button
            className="icon mobile-only"
            aria-label="打开导航"
            aria-expanded={side}
            onClick={() => {
              setSide(!side);
              setPanel(null);
            }}
          >
            <Menu size={19} />
          </button>
          <div className="crumb">
            <span>{nav.find((x) => x.key === view)?.label}</span>
            {view === "write" && draft && (
              <>
                <ChevronRight size={14} />
                <strong title={draft.title}>
                  {draft.title || "未命名草稿"}
                </strong>
              </>
            )}
          </div>
          <div className="top-actions">
            {view === "write" && draft && (
              <span className={`save-state ${save}`} role="status">
                <i aria-hidden="true" />
                {save === "saving"
                  ? "保存中"
                  : save === "failed"
                    ? "保存失败"
                    : "已保存"}
              </span>
            )}
            {(view === "write" || view === "site") && (
              <button
                className="button outline preflight"
                title="预览站点"
                aria-label="预览站点"
                disabled={!!busy || (view === "write" && !draft)}
                onClick={() =>
                  void compilePreview(view === "write" ? "write" : "site")
                }
              >
                <ExternalLink size={15} />
                <span>预览站点</span>
              </button>
            )}
            {buildLog && (
              <button
                className="icon"
                type="button"
                title="构建输出"
                aria-label="构建输出"
                aria-expanded={logOpen}
                onClick={() => setLogOpen(!logOpen)}
              >
                <Terminal size={16} />
              </button>
            )}
            {!!preview?.files.length && (
              <button
                className="button primary"
                disabled={!!busy}
                onClick={publish}
              >
                创建发布 PR <ArrowUpRight size={14} />
              </button>
            )}
            <button
              className="icon panel-toggle"
              aria-label={panel ? "收起右侧面板" : "打开右侧面板"}
              aria-expanded={!!panel}
              onClick={() => {
                setSide(false);
                setPanel(
                  panel
                    ? null
                    : view === "write" && draft
                      ? "article"
                      : "agent",
                );
              }}
            >
              <PanelRight size={19} />
            </button>
          </div>
        </header>
        {!!busy && (
          <div className="notice progress" role="status">
            <RefreshCw size={14} className="spin" />
            {busy}…
          </div>
        )}
        {error && (
          <div className="notice failure" role="alert">
            <CircleAlert size={16} />
            <details open={error.length < 180}>
              <summary>{error.split("\n")[0].slice(0, 180)}</summary>
              {error.length >= 180 && <pre>{error}</pre>}
            </details>
            <button
              className="icon"
              aria-label="关闭提示"
              onClick={() => setError("")}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {!native && (
          <div className="notice browser-notice">
            浏览器调试模式 · SQLite、生成、构建与发布在桌面客户端可用
          </div>
        )}
        <div hidden={view !== "site"}>
          <SyncControls
            workspace={workspace}
            ready={loaded && !busy}
            onAutoChange={(enabled) =>
              storeWorkspace({ ...ws.current, autoSync: enabled }, false)
            }
            beforeSync={async () => {
              await flush();
              await workspaceQueue.current;
              if (failed.current || workspaceFailure.current)
                throw Error("请先解决保存失败");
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
              )
                throw Error(
                  "同步结果返回时又发生了编辑，当前编辑已保留，请再次同步。",
                );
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
        </div>
        <main id="workspace-main" className={`workspace view-${view}`}>
          {view === "write" &&
            (draft ? (
              <div className="paper">
                <div className="doc-kicker">
                  <span className="status-badge">
                    <i /> 草稿
                  </span>
                  <span>仅存于本机</span>
                </div>
                <textarea
                  className="title-input"
                  rows={1}
                  placeholder="文章标题"
                  aria-label="文章标题"
                  maxLength={180}
                  value={draft.title}
                  onChange={(e) =>
                    patchDraft({
                      title: e.target.value.replace(/[\r\n]/g, " "),
                    })
                  }
                />
                <textarea
                  className="summary-input"
                  rows={2}
                  placeholder="写一段简短的摘要，让读者知道这篇文章谈什么。"
                  aria-label="文章摘要"
                  maxLength={360}
                  value={draft.description}
                  onChange={(e) => patchDraft({ description: e.target.value })}
                />
                <div className="doc-divider">
                  <span>正文</span>
                </div>
                <Editor
                  key={`${draft.id}:${editorEpoch}`}
                  ref={editor}
                  blocks={draft.blocks}
                  packages={components}
                  dark={workspace.theme === "dark"}
                  onChange={(blocks) => patchDraft({ blocks })}
                  onError={fail}
                  onConfigure={() => setPanel("article")}
                />
              </div>
            ) : (
              <div className="empty editor-empty">
                <span className="empty-icon">
                  <FileText size={25} />
                </span>
                <p className="eyebrow">MARGIN STUDIO</p>
                <h1>{loaded ? "从一篇文章开始" : "正在读取草稿…"}</h1>
                <p>写作时只看正文。需要时，再展开组件库或助手。</p>
                <button
                  className="button primary"
                  onClick={create}
                  disabled={!loaded}
                >
                  <Plus size={16} /> 新建文章
                </button>
              </div>
            ))}
          {view === "articles" && (
            <section className="work-page">
              <div className="page-intro">
                <p className="eyebrow">ARTICLES</p>
                <h1>文章列表</h1>
                <p>标签在编辑器的 /文章配置 中设置，对应 Markdown 文件头。</p>
              </div>
              <div className="article-search">
                <input
                  aria-label="搜索文章"
                  placeholder="搜索标题或地址"
                  value={articleQuery}
                  onChange={(e) => setArticleQuery(e.target.value)}
                />
                <select
                  aria-label="筛选标签"
                  value={articleTag}
                  onChange={(e) => setArticleTag(e.target.value)}
                >
                  <option value="">全部标签</option>
                  {[
                    ...new Set([
                      ...drafts.flatMap((d) =>
                        d.tags
                          .split(/[,，]/)
                          .map((t) => t.trim())
                          .filter(Boolean),
                      ),
                      ...posts.filter((p) => p.managed).flatMap((p) => p.tags),
                    ]),
                  ].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
                <select
                  aria-label="文章排序"
                  value={articleSort}
                  onChange={(e) => setArticleSort(e.target.value)}
                >
                  <option value="newest">最近更新</option>
                  <option value="oldest">最早更新</option>
                  <option value="title">按标题</option>
                </select>
                <button className="button primary" onClick={create}>
                  <Plus size={15} />
                  新建文章
                </button>
              </div>
              {[
                ...drafts.map((d) => ({
                  id: d.id,
                  title: d.title,
                  slug: d.slug,
                  tags: d.tags.split(/[,，]/).map((t) => t.trim()),
                  draft: d,
                  public: posts.some((p) => p.draftId === d.id && !p.pending),
                  date: d.updated,
                })),
                ...posts
                  .filter(
                    (p) => p.managed && !drafts.some((d) => d.id === p.draftId),
                  )
                  .map((p) => ({
                    id: p.draftId ?? p.slug,
                    title: p.title,
                    slug: p.slug,
                    tags: p.tags,
                    draft: undefined,
                    public: !p.pending,
                    date: p.date,
                  })),
              ]
                .filter(
                  (p) =>
                    (!articleQuery ||
                      (p.title + p.slug)
                        .toLowerCase()
                        .includes(articleQuery.toLowerCase())) &&
                    (!articleTag || p.tags.includes(articleTag)),
                )
                .sort((a, b) =>
                  articleSort === "title"
                    ? a.title.localeCompare(b.title)
                    : articleSort === "oldest"
                      ? a.date.localeCompare(b.date)
                      : b.date.localeCompare(a.date),
                )
                .map((p) => (
                  <div className="article-row" key={p.id}>
                    <FileText size={18} />
                    <div>
                      <strong>{p.title || "未命名文章"}</strong>
                      <small>
                        {p.tags.filter(Boolean).join(" · ") || "无标签"} ·{" "}
                        {p.slug}
                      </small>
                    </div>
                    <span>{p.public ? "已有发布版本" : "本地待发布"}</span>
                    <button
                      className="button outline"
                      disabled={!p.draft}
                      onClick={() => p.draft && select(p.draft)}
                    >
                      {p.draft ? "编辑" : "同步以恢复原稿"}
                    </button>
                  </div>
                ))}
            </section>
          )}
          {view === "site" && (
            <section className="work-page">
              <div className="page-intro">
                <p className="eyebrow">SITE WORKSPACE</p>
                <h1>页面与路由</h1>
                <p>从首页连接其他页面。保留原模板，自动生成导航入口。</p>
              </div>
              {!site && (
                <div className="card site-empty">
                  <p>{siteError || "请连接博客仓库"}</p>
                  <button
                    className="button outline"
                    onClick={() => openSettings(true)}
                  >
                    打开设置
                  </button>
                </div>
              )}
              {changedBase && (
                <div className="notice failure">
                  仓库基线已变化，请先同步，避免覆盖待发布配置。
                </div>
              )}
              {site && manifest && !changedBase && (
                <SiteMapEditor
                  map={manifest.siteMap ?? defaultSiteMap()}
                  positions={workspace.mapPositions ?? {}}
                  articles={posts
                    .filter((p) => p.managed)
                    .map((p) => ({
                      id: p.slug,
                      title: p.title,
                      tags: p.tags,
                      date: p.date,
                    }))}
                  templates={templates.map(([key, p]) => ({
                    key,
                    name: p.name,
                  }))}
                  defaults={manifest.defaults}
                  overrides={manifest.overrides}
                  onOverrides={(overrides) =>
                    editRules((m) => {
                      m.overrides = overrides;
                    })
                  }
                  onChange={(siteMap) =>
                    editRules((m) => {
                      m.version = 2;
                      m.siteMap = siteMap;
                    })
                  }
                  onPositions={(mapPositions) =>
                    storeWorkspace({ ...ws.current, mapPositions }, false)
                  }
                  onPreview={(path) => {
                    setRoute(path);
                    setError("");
                  }}
                />
              )}
              <div className="card">
                <p>
                  当前预览入口：<code>{route}</code>
                </p>
                <button
                  className="button outline"
                  onClick={() => openAgent("template")}
                >
                  <Sparkles size={15} />
                  生成模板提案
                </button>
                <p>
                  新模板进入模板库后，可在页面节点中选用；不会自动改动网站。
                </p>
              </div>
            </section>
          )}
          {view === "publish" && (
            <section className="work-page">
              <div className="page-intro">
                <p className="eyebrow">PUBLICATION</p>
                <h1>发布记录</h1>
                <p>在这里确认合并，跟踪真实的部署结果。</p>
              </div>
              {!releases.length ? (
                <div className="card empty">
                  <GitPullRequest size={26} />
                  <h2>还没有发布记录</h2>
                  <p>文章或站点预览通过后，点击「创建发布 PR」。</p>
                  <button
                    className="button outline"
                    onClick={() => go("write")}
                  >
                    返回写作 <ArrowRight size={15} />
                  </button>
                </div>
              ) : (
                <div className="releases">
                  {releases.map((r) => (
                    <article key={r.id} className="card release-card">
                      <div className="card-head">
                        <div>
                          <span className={`release-status ${r.state}`}>
                            {states[r.state] ?? r.state}
                          </span>
                          <h2>{r.title}</h2>
                        </div>
                        <span className="release-id">#{r.number}</span>
                      </div>
                      <p>{r.detail || "等待 GitHub 检查"}</p>
                      <div className="release-actions">
                        <button
                          className="button outline"
                          onClick={() => void bridge.open(r.prUrl)}
                        >
                          查看 PR <ArrowUpRight size={14} />
                        </button>
                        <button
                          className="button outline"
                          disabled={!!busy}
                          onClick={() =>
                            void run("刷新发布状态", async () =>
                              updateRelease(await bridge.refresh(r.id)),
                            )
                          }
                        >
                          <RefreshCw size={15} /> 刷新状态
                        </button>
                        {r.ready && (
                          <button
                            className="button primary"
                            disabled={!!busy}
                            onClick={() => merge(r)}
                          >
                            确认合并并发布
                          </button>
                        )}
                        {r.url && (
                          <button
                            className="button primary"
                            onClick={() => void bridge.open(r.url)}
                          >
                            打开线上页面 <ExternalLink size={14} />
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>
        {logOpen && buildLog && (
          <section className="build-console" aria-label="构建输出">
            <header>
              <Terminal size={16} />
              <strong>构建输出</strong>
              <span className={`build-status ${buildLog.state}`} role="status">
                {buildLog.state === "running"
                  ? "构建中"
                  : buildLog.state === "success"
                    ? "构建成功"
                    : "构建失败"}
              </span>
              <div className="console-actions">
                {preview && (
                  <button
                    className="button subtle"
                    onClick={() => void bridge.open(preview.url)}
                  >
                    打开预览
                  </button>
                )}
                <button
                  className="icon"
                  onClick={() => setLogOpen(false)}
                  aria-label="收起构建输出"
                >
                  <X size={16} />
                </button>
              </div>
            </header>
            <pre
              tabIndex={0}
              ref={logView}
              onScroll={(e) => {
                const el = e.currentTarget;
                followLog.current =
                  el.scrollHeight - el.clientHeight - el.scrollTop < 20;
              }}
            >
              {buildLog.output
                .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
                .replace(/\r(?!\n)/g, "\n") || "等待构建输出…"}
            </pre>
          </section>
        )}
        {view === "write" && draft && (
          <footer className="editor-footer">
            <span>
              输入 <kbd>/</kbd> 插入内容块
            </span>
            <div>
              <button
                className={`button subtle ${panel === "components" ? "selected-tab" : ""}`}
                onClick={() =>
                  setPanel(panel === "components" ? null : "components")
                }
              >
                <Box size={16} /> 组件库
              </button>
              <button
                className={`button subtle ${panel === "agent" ? "selected-tab" : ""}`}
                onClick={() =>
                  panel === "agent" ? setPanel(null) : openAgent("component")
                }
              >
                <Sparkles size={16} /> 助手
              </button>
            </div>
          </footer>
        )}
      </div>
      {panel && (
        <>
          <button
            className="panel-scrim"
            aria-label="关闭右侧面板"
            onClick={() => setPanel(null)}
          />
          <aside className="right-panel" aria-label="编辑工具">
            <div className="right-head">
              <strong>
                {panel === "article"
                  ? "文章属性"
                  : panel === "agent"
                    ? "写作助手"
                    : "组件库"}
              </strong>
              <button
                className="icon"
                aria-label="收起面板"
                onClick={() => setPanel(null)}
              >
                <X size={17} />
              </button>
            </div>
            <div className="right-tabs">
              <button
                className={panel === "article" ? "active" : ""}
                onClick={() => setPanel("article")}
                disabled={view !== "write" || !draft}
              >
                属性
              </button>
              <button
                className={panel === "components" ? "active" : ""}
                onClick={() => setPanel("components")}
              >
                组件
              </button>
              <button
                className={panel === "agent" ? "active" : ""}
                onClick={() => setPanel("agent")}
              >
                助手
              </button>
            </div>
            {panel === "article" && draft && (
              <div className="panel-body property-list">
                <label>
                  文章地址{" "}
                  <input
                    value={draft.slug}
                    maxLength={96}
                    onChange={(e) => patchDraft({ slug: e.target.value })}
                  />
                  <small>/posts/{draft.slug || "slug"}/</small>
                </label>
                <label>
                  日期{" "}
                  <input
                    type="date"
                    value={draft.date}
                    onChange={(e) => patchDraft({ date: e.target.value })}
                  />
                </label>
                <label className="map-check">
                  <input
                    type="checkbox"
                    checked={!!draft.isDraft}
                    onChange={(e) => patchDraft({ isDraft: e.target.checked })}
                  />
                  私人草稿（不允许发布）
                </label>
                <label>
                  标签{" "}
                  <input
                    value={draft.tags}
                    onChange={(e) => patchDraft({ tags: e.target.value })}
                    placeholder="技术，随笔"
                  />
                </label>
                <ArticleCoverField
                  key={draft.id}
                  cover={draft.cover}
                  apply={(load) => {
                    const request = ++coverRequest.current;
                    const isCurrent = () =>
                      request === coverRequest.current &&
                      current.current?.id === draft.id;
                    void load()
                      .then((cover) => {
                        if (isCurrent()) patchDraft({ cover });
                      })
                      .catch((error: unknown) => {
                        if (isCurrent()) fail(error);
                      });
                  }}
                  clear={() => {
                    coverRequest.current++;
                    patchDraft({ cover: "" });
                  }}
                />
              </div>
            )}
            {panel === "components" && (
              <div className="panel-body library">
                <p>点击组件插入，或拖到正文两段之间。</p>
                {components.length ? (
                  components.map((p) => (
                    <button
                      key={p.key}
                      className="library-item"
                      disabled={view !== "write" || !draft}
                      draggable={view === "write" && !!draft}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(componentDragType, p.key);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => editor.current?.insert(p)}
                    >
                      <Box size={17} />
                      <span>
                        {p.name}
                        <small>{p.key}</small>
                      </span>
                      <Plus size={15} />
                    </button>
                  ))
                ) : (
                  <div className="empty compact">
                    <Box size={23} />
                    <p>组件库还是空的。</p>
                    <button
                      className="button outline"
                      onClick={() => openAgent("component")}
                    >
                      生成第一个组件
                    </button>
                  </div>
                )}
              </div>
            )}
            {panel === "agent" && (
              <div className="panel-body agent-pane">
                <form onSubmit={generate}>
                  <label>
                    生成类型
                    <select
                      value={agentKind}
                      onChange={(e) =>
                        setAgentKind(e.target.value as typeof agentKind)
                      }
                    >
                      <option value="component">正文组件</option>
                      <option value="template">页面模板套装</option>
                    </select>
                  </label>
                  <label>
                    描述想要的效果
                    <textarea
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder={
                        agentKind === "component"
                          ? "例如：做一张实验结果卡，包含数据集、指标和结论。"
                          : "例如：生成研究日志风格，让文章目录放右边。"
                      }
                      rows={5}
                      maxLength={9000}
                    />
                  </label>
                  <button
                    className="button primary"
                    disabled={!!busy || !prompt.trim()}
                  >
                    <Sparkles size={16} /> 生成提案
                  </button>
                </form>
                {proposal && (
                  <article className="proposal">
                    <p className="eyebrow">
                      {proposal.kind === "component" ? "组件提案" : "模板套装"}
                    </p>
                    <strong>{proposal.name}</strong>
                    <code>{proposal.key}</code>
                    {proposal.fields?.map((f) => (
                      <p key={f.key}>
                        {f.label}：{f.default}
                      </p>
                    ))}
                    {proposal.kind === "template" && (
                      <p>
                        可替换文章列表和详情默认模板。单页与栏目覆盖保留；当前清单含{" "}
                        {posts.length} 篇已发布文章。
                      </p>
                    )}
                    <div>
                      <button
                        className="button outline"
                        onClick={() => keepProposal(proposal, "library")}
                      >
                        加入库
                      </button>
                      {proposal.kind === "component" &&
                        view === "write" &&
                        draft && (
                          <button
                            className="button primary"
                            onClick={() => keepProposal(proposal, "insert")}
                          >
                            插入
                          </button>
                        )}
                      {proposal.kind === "template" && (
                        <button
                          className="button primary"
                          onClick={() => keepProposal(proposal, "apply")}
                        >
                          应用默认
                        </button>
                      )}
                    </div>
                  </article>
                )}
              </div>
            )}
          </aside>
        </>
      )}
      {settingsOpen && (
        <Modal title="设置" onClose={closeSettings}>
          <form className="settings-form" onSubmit={saveConfig}>
            {settings && (
              <>
                <label>
                  Astro 博客仓库
                  <input
                    value={settings.repo}
                    onChange={(e) =>
                      setSettings({ ...settings, repo: e.target.value })
                    }
                    placeholder="D:\myblog"
                  />
                </label>
                <label>
                  生产站点地址
                  <input
                    value={settings.productionUrl}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        productionUrl: e.target.value,
                      })
                    }
                    placeholder="https://…"
                  />
                </label>
                <div className="settings-rule" />
                <label>
                  模型 API 根地址{" "}
                  <input
                    value={settings.apiRoot}
                    onChange={(e) =>
                      setSettings({ ...settings, apiRoot: e.target.value })
                    }
                    placeholder="https://…/v1"
                  />
                </label>
                <label>
                  模型名
                  <input
                    value={settings.model}
                    onChange={(e) =>
                      setSettings({ ...settings, model: e.target.value })
                    }
                  />
                </label>
                <label>
                  API Key
                  <input
                    type="password"
                    value={vaultKey}
                    onChange={(e) => setVaultKey(e.target.value)}
                    placeholder="留空保留已有 Key"
                    autoComplete="off"
                  />
                </label>
                <p>
                  模型请求由桌面端发出。构建需本机
                  Node、npm、Python。预览生成代码会以当前用户权限运行。
                </p>
                <div className="modal-actions">
                  <button
                    type="button"
                    className="button outline"
                    disabled={!!busy}
                    onClick={(e) => void saveConfig(e, true)}
                  >
                    移除已保存 Key
                  </button>
                  <button className="button primary" disabled={!!busy}>
                    <Check size={16} /> 保存设置
                  </button>
                </div>
              </>
            )}
          </form>
        </Modal>
      )}
      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <div className="confirm-copy">{confirm.body}</div>
          <div className="modal-actions">
            <button className="button outline" onClick={() => setConfirm(null)}>
              取消
            </button>
            <button
              className="button primary"
              onClick={() => {
                const choice = confirm;
                setConfirm(null);
                void run(choice.title, choice.run);
              }}
            >
              {confirm.title}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="modal"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-label={title}
    >
      <div className="card-head">
        <h2>{title}</h2>
        <button className="icon" aria-label="关闭对话框" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
