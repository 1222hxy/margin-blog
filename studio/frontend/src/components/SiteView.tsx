import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  GitBranch,
  Globe2,
  ListTree,
  Plus,
  Trash2,
} from "lucide-react";
import {
  compileSiteMap,
  defaultSiteMap,
  isNativePageTemplate,
  validateSiteMap,
  type MapArticle,
  type PageNode,
  type SiteMap,
} from "../../../../shared/site-map";
import { SiteMapEditor, type MapPositions } from "../SiteMapEditor";
import { SyncControls } from "../SyncControls";
import type { Draft, RoutingManifest, SitePost, SiteState, Workspace } from "../domain";

const BUILTIN_THEMES = [
  {
    key: "openai",
    name: "OpenAI 极简主题",
    desc: "纯白/纯黑画布、全宽丝滑悬停 Mega Menu、Newsroom 网格/列表双视图与吸顶目录。",
  },
  {
    key: "yhklab",
    name: "YhkLab 原生主题",
    desc: "经典 YhkLab 阅读壳、原生研究笔记排版与图表组件支持。",
  },
] as const;

export function SiteView({
  site,
  siteError,
  manifest,
  posts,
  templates,
  workspace,
  changedBase,
  loaded,
  busy,
  route,
  onOpenSettings,
  onChangeManifest,
  onPositions,
  onSelectRoute,
  onAutoSyncChange,
  beforeSync,
  afterSync,
}: {
  site: SiteState | null;
  siteError: string;
  manifest: RoutingManifest | null;
  posts: SitePost[];
  templates: { key: string; name: string }[];
  workspace: Workspace;
  changedBase: boolean;
  loaded: boolean;
  busy: boolean;
  route: string;
  onOpenSettings: () => void;
  onChangeManifest: (change: (m: RoutingManifest) => void) => void;
  onPositions: (positions: MapPositions) => void;
  onSelectRoute: (path: string) => void;
  onAutoSyncChange: (enabled: boolean) => void;
  beforeSync: () => Promise<{ workspace: Workspace; drafts: Draft[] }>;
  afterSync: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"tree" | "graph">("tree");
  const [expandedId, setExpandedId] = useState<string>("home");
  const [newTitle, setNewTitle] = useState("");
  const [newPath, setNewPath] = useState("");
  const [newTags, setNewTags] = useState("");
  const [adding, setAdding] = useState(false);

  const map: SiteMap = manifest?.siteMap ?? defaultSiteMap();
  const managedArticles: MapArticle[] = useMemo(
    () =>
      posts
        .filter((p) => p.managed)
        .map((p) => ({
          id: p.slug,
          title: p.title,
          tags: p.tags,
          date: p.date,
        })),
    [posts],
  );

  const installed = (kind: "list" | "article", key: string) =>
    isNativePageTemplate(kind, key) || templates.some((t) => t.key === key);

  const issues = useMemo(
    () => (manifest ? validateSiteMap(map, installed) : []),
    [manifest, map, templates],
  );

  const compiled = useMemo(() => {
    if (!manifest) return { value: null, error: "" };
    try {
      return {
        value: compileSiteMap(map, managedArticles, {
          defaults: manifest.defaults,
          overrides: manifest.overrides,
          installed,
        }),
        error: "",
      };
    } catch (e) {
      return { value: null, error: (e as Error).message };
    }
  }, [manifest, map, managedArticles, templates]);

  const homeNode = map.nodes.find((n) => n.kind === "home");
  const topNavLinks = map.links.filter(
    (e) => e.source === (homeNode?.id ?? "home"),
  );
  const topNavNodes = topNavLinks
    .map((e) => map.nodes.find((n) => n.id === e.target))
    .filter((n): n is PageNode => !!n && n.kind !== "detail");

  const activeGlobalTheme =
    manifest?.defaults.article === manifest?.defaults.list
      ? manifest?.defaults.article || "yhklab"
      : "mixed";

  const applyThemeToAll = (themeKey: string) => {
    onChangeManifest((m) => {
      m.version = 2;
      m.defaults = { list: themeKey, article: themeKey };
      const nextMap = m.siteMap ?? defaultSiteMap();
      nextMap.nodes = nextMap.nodes.map((n) => ({ ...n, template: themeKey }));
      m.siteMap = nextMap;
    });
  };

  const patchNode = (id: string, part: Partial<PageNode>) => {
    onChangeManifest((m) => {
      const nextMap = m.siteMap ?? defaultSiteMap();
      nextMap.nodes = nextMap.nodes.map((n) =>
        n.id === id ? { ...n, ...part } : n,
      );
      m.siteMap = nextMap;
    });
  };

  const moveTopNav = (nodeId: string, dir: -1 | 1) => {
    const homeId = homeNode?.id ?? "home";
    onChangeManifest((m) => {
      const nextMap = m.siteMap ?? defaultSiteMap();
      const navIndexes = nextMap.links
        .map((l, idx) => ({ l, idx }))
        .filter(({ l }) => {
          if (l.source !== homeId) return false;
          const target = nextMap.nodes.find((n) => n.id === l.target);
          return target && target.kind !== "detail";
        });
      const pos = navIndexes.findIndex(({ l }) => l.target === nodeId);
      const swapPos = pos + dir;
      if (pos < 0 || swapPos < 0 || swapPos >= navIndexes.length) return;
      const a = navIndexes[pos].idx;
      const b = navIndexes[swapPos].idx;
      const tmp = nextMap.links[a];
      nextMap.links[a] = nextMap.links[b];
      nextMap.links[b] = tmp;
      m.siteMap = nextMap;
    });
  };

  const removeNavNode = (nodeId: string) => {
    onChangeManifest((m) => {
      const nextMap = m.siteMap ?? defaultSiteMap();
      const childDetails = nextMap.links
        .filter((l) => l.source === nodeId)
        .map((l) => l.target)
        .filter(
          (tid) =>
            nextMap.nodes.find((n) => n.id === tid)?.kind === "detail",
        );
      const drop = new Set([nodeId, ...childDetails]);
      nextMap.nodes = nextMap.nodes.filter((n) => !drop.has(n.id));
      nextMap.links = nextMap.links.filter(
        (l) => !drop.has(l.source) && !drop.has(l.target),
      );
      m.siteMap = nextMap;
    });
  };

  const addTopicList = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const rawSlug =
      newPath
        .trim()
        .replace(/^\/+|\/+$/g, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "-")
        .toLowerCase() || `topic-${Date.now().toString(36).slice(-4)}`;
    const fullPath = rawSlug.includes("/")
      ? `/${rawSlug}/`
      : `/topics/${rawSlug}/`;
    const id = rawSlug.replace(/[^a-zA-Z0-9_-]/g, "-") + "-" + Math.random().toString(36).slice(2, 5);
    const detailId = `${id}-detail`;
    const themeKey = manifest?.defaults.list || "openai";
    const tags = newTags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);

    onChangeManifest((m) => {
      const nextMap = m.siteMap ?? defaultSiteMap();
      const homeId =
        nextMap.nodes.find((n) => n.kind === "home")?.id ?? "home";
      nextMap.nodes.push(
        {
          id,
          kind: "list",
          title,
          path: fullPath,
          template: themeKey,
          tags: tags.length ? tags : [title],
          order: "newest",
        },
        {
          id: detailId,
          kind: "detail",
          title: `${title}文章详情`,
          path: "/posts/{slug}/",
          template: manifest?.defaults.article || themeKey,
          navigation: false,
        },
      );
      nextMap.links.push(
        { id: `link-${id}`, source: homeId, target: id },
        { id: `link-${detailId}`, source: id, target: detailId },
      );
      m.siteMap = nextMap;
    });

    setNewTitle("");
    setNewPath("");
    setNewTags("");
    setAdding(false);
    setExpandedId(id);
  };

  const allThemeOptions = [
    ...BUILTIN_THEMES,
    ...templates.map((t) => ({ key: t.key, name: t.name, desc: "自定义模板" })),
  ];

  return (
    <section className="ms-page">
      <header className="ms-page-head">
        <div>
          <p className="ms-eyebrow">SITE WORKSPACE</p>
          <h1>站点与外观</h1>
          <p>一键切换全站主题模板、管理顶栏导航栏目与路由规则，修改后点右上角即可实时预览。</p>
        </div>
        {site && manifest && !changedBase && (
          <div className="ms-segmented" role="tablist" aria-label="站点编辑视图">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "tree"}
              className={mode === "tree" ? "is-active" : ""}
              onClick={() => setMode("tree")}
            >
              <ListTree size={14} />
              导航与栏目
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "graph"}
              className={mode === "graph" ? "is-active" : ""}
              onClick={() => setMode("graph")}
            >
              <GitBranch size={14} />
              可视化拓扑图
            </button>
          </div>
        )}
      </header>

      <SyncControls
        workspace={workspace}
        ready={loaded && !busy}
        onAutoChange={onAutoSyncChange}
        beforeSync={beforeSync}
        afterSync={afterSync}
      />

      {!site && (
        <div className="ms-empty-box">
          <Globe2 size={24} />
          <h3>尚未连接到本地博客仓库</h3>
          <p>{siteError || "请在设置中填写 Astro 博客根目录（例如 D:\\myblog）。"}</p>
          <button
            type="button"
            className="ms-btn ms-btn-primary"
            onClick={onOpenSettings}
          >
            打开仓库设置
          </button>
        </div>
      )}

      {changedBase && (
        <div className="ms-alert is-danger">
          仓库提交基线已发生变化，请先点击上方「立即同步」更新基线后再修改站点配置。
        </div>
      )}

      {site && manifest && !changedBase && (
        <>
          {/* 1. One-click Global Theme Switcher */}
          <section className="ms-card-block">
            <div className="ms-block-head">
              <div>
                <h2>全站外观模板</h2>
                <p>一键将首页、栏目列表与文章详情统一切换为所选主题。</p>
              </div>
              <span className="ms-mono-badge">
                预览入口：{route}
              </span>
            </div>

            <div className="ms-theme-grid">
              {allThemeOptions.map((theme) => {
                const selected = activeGlobalTheme === theme.key;
                return (
                  <button
                    key={theme.key}
                    type="button"
                    className={`ms-theme-card ${selected ? "is-selected" : ""}`}
                    onClick={() => applyThemeToAll(theme.key)}
                  >
                    <div className="ms-theme-card-top">
                      <strong>{theme.name}</strong>
                      <span className="ms-theme-check">
                        {selected && <Check size={13} />}
                      </span>
                    </div>
                    <p>{theme.desc}</p>
                    <code>{theme.key}</code>
                  </button>
                );
              })}
            </div>
          </section>

          {(issues.length > 0 || compiled.error) && (
            <div className="ms-alert is-danger">
              <strong>配置存在冲突：</strong>
              {compiled.error || issues.map((i) => i.message).join("；")}
            </div>
          )}

          {/* 2. Clean List/Tree Navigation Editor (Default) OR Optional ReactFlow Graph */}
          {mode === "tree" ? (
            <section className="ms-card-block">
              <div className="ms-block-head">
                <div>
                  <h2>顶栏导航与栏目</h2>
                  <p>
                    列表顺序即站点顶栏导航顺序；每个栏目根据标签自动收录对应文章。
                  </p>
                </div>
                <button
                  type="button"
                  className="ms-btn ms-btn-outline ms-btn-sm"
                  onClick={() => setAdding(!adding)}
                >
                  <Plus size={14} />
                  新增栏目
                </button>
              </div>

              {adding && (
                <form className="ms-add-topic-form" onSubmit={addTopicList}>
                  <label className="ms-field">
                    <span>栏目名称</span>
                    <input
                      required
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="例如：随笔"
                    />
                  </label>
                  <label className="ms-field">
                    <span>网址标识</span>
                    <input
                      value={newPath}
                      onChange={(e) => setNewPath(e.target.value)}
                      placeholder="essays（生成 /topics/essays/）"
                    />
                  </label>
                  <label className="ms-field">
                    <span>匹配标签（逗号分隔）</span>
                    <input
                      value={newTags}
                      onChange={(e) => setNewTags(e.target.value)}
                      placeholder="随笔, 日记"
                    />
                  </label>
                  <div className="ms-add-topic-actions">
                    <button
                      type="button"
                      className="ms-btn ms-btn-ghost ms-btn-sm"
                      onClick={() => setAdding(false)}
                    >
                      取消
                    </button>
                    <button type="submit" className="ms-btn ms-btn-primary ms-btn-sm">
                      添加栏目
                    </button>
                  </div>
                </form>
              )}

              <div className="ms-node-list">
                {homeNode && (
                  <div className="ms-node-row is-home">
                    <div className="ms-node-summary">
                      <button
                        type="button"
                        className="ms-node-expand"
                        onClick={() =>
                          setExpandedId(
                            expandedId === homeNode.id ? "" : homeNode.id,
                          )
                        }
                      >
                        {expandedId === homeNode.id ? (
                          <ChevronDown size={15} />
                        ) : (
                          <ChevronRight size={15} />
                        )}
                        <strong>{homeNode.title}</strong>
                        <code>{homeNode.path}</code>
                        <span className="ms-mini-tag">首页</span>
                      </button>
                      <div className="ms-node-actions">
                        <span className="ms-node-tpl">
                          {homeNode.template || manifest.defaults.list || "yhklab"}
                        </span>
                        <button
                          type="button"
                          className={`ms-btn ms-btn-ghost ms-btn-sm ${route === homeNode.path ? "is-selected" : ""}`}
                          onClick={() => onSelectRoute(homeNode.path)}
                        >
                          <ExternalLink size={13} />
                          设为预览页
                        </button>
                      </div>
                    </div>
                    {expandedId === homeNode.id && (
                      <div className="ms-node-detail">
                        <label className="ms-field">
                          <span>首页标题</span>
                          <input
                            value={homeNode.title}
                            onChange={(e) =>
                              patchNode(homeNode.id, { title: e.target.value })
                            }
                          />
                        </label>
                        <label className="ms-field">
                          <span>页面模板</span>
                          <select
                            value={homeNode.template || ""}
                            onChange={(e) =>
                              patchNode(homeNode.id, {
                                template: e.target.value || undefined,
                              })
                            }
                          >
                            <option value="">继承默认</option>
                            {allThemeOptions.map((t) => (
                              <option key={t.key} value={t.key}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="ms-field">
                          <span>首页简介</span>
                          <input
                            value={homeNode.description || ""}
                            onChange={(e) =>
                              patchNode(homeNode.id, {
                                description: e.target.value,
                              })
                            }
                            placeholder="可选简介文字"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {topNavNodes.map((n, index) => {
                  const open = expandedId === n.id;
                  const resolved = compiled.value?.pages.find(
                    (p) => p.nodeId === n.id,
                  );
                  return (
                    <div key={n.id} className="ms-node-row">
                      <div className="ms-node-summary">
                        <button
                          type="button"
                          className="ms-node-expand"
                          onClick={() => setExpandedId(open ? "" : n.id)}
                        >
                          {open ? (
                            <ChevronDown size={15} />
                          ) : (
                            <ChevronRight size={15} />
                          )}
                          <strong>{n.title || "未命名栏目"}</strong>
                          <code>{n.path}</code>
                          {resolved && (
                            <span className="ms-mini-tag">
                              {resolved.articles.length} 篇
                            </span>
                          )}
                        </button>
                        <div className="ms-node-actions">
                          <span className="ms-node-tpl">
                            {n.template || manifest.defaults.list || "yhklab"}
                          </span>
                          <button
                            type="button"
                            className="ms-icon-btn"
                            title="上移"
                            disabled={index === 0}
                            onClick={() => moveTopNav(n.id, -1)}
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            className="ms-icon-btn"
                            title="下移"
                            disabled={index === topNavNodes.length - 1}
                            onClick={() => moveTopNav(n.id, 1)}
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            className={`ms-btn ms-btn-ghost ms-btn-sm ${route === n.path ? "is-selected" : ""}`}
                            onClick={() => onSelectRoute(n.path)}
                          >
                            预览
                          </button>
                          <button
                            type="button"
                            className="ms-icon-btn is-danger"
                            title="删除栏目"
                            onClick={() => removeNavNode(n.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {open && (
                        <div className="ms-node-detail">
                          <label className="ms-field">
                            <span>栏目名称</span>
                            <input
                              value={n.title}
                              onChange={(e) =>
                                patchNode(n.id, { title: e.target.value })
                              }
                            />
                          </label>
                          <label className="ms-field">
                            <span>页面路径</span>
                            <input
                              value={n.path}
                              onChange={(e) =>
                                patchNode(n.id, { path: e.target.value })
                              }
                            />
                          </label>
                          <label className="ms-field">
                            <span>页面模板</span>
                            <select
                              value={n.template || ""}
                              onChange={(e) =>
                                patchNode(n.id, {
                                  template: e.target.value || undefined,
                                })
                              }
                            >
                              <option value="">继承默认</option>
                              {allThemeOptions.map((t) => (
                                <option key={t.key} value={t.key}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          {n.kind === "list" && (
                            <label className="ms-field">
                              <span>收录标签（逗号分隔）</span>
                              <input
                                value={(n.tags || []).join(", ")}
                                onChange={(e) =>
                                  patchNode(n.id, {
                                    tags: e.target.value
                                      .split(/[,，]/)
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  })
                                }
                              />
                            </label>
                          )}
                          <label className="ms-field ms-field-full">
                            <span>栏目描述</span>
                            <input
                              value={n.description || ""}
                              onChange={(e) =>
                                patchNode(n.id, { description: e.target.value })
                              }
                              placeholder="显示在栏目列表页标题下方"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <SiteMapEditor
              map={map}
              positions={workspace.mapPositions ?? {}}
              articles={managedArticles}
              templates={templates}
              defaults={manifest.defaults}
              overrides={manifest.overrides}
              onOverrides={(overrides) =>
                onChangeManifest((m) => {
                  m.overrides = overrides;
                })
              }
              onChange={(siteMap) =>
                onChangeManifest((m) => {
                  m.version = 2;
                  m.siteMap = siteMap;
                })
              }
              onPositions={onPositions}
              onPreview={onSelectRoute}
            />
          )}
        </>
      )}
    </section>
  );
}
