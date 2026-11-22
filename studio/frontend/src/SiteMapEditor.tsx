import { useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Position,
  type Node,
  type Edge,
  type Connection,
} from "@xyflow/react";
import { Plus, Undo2, Redo2, Trash2, X } from "lucide-react";
import "@xyflow/react/dist/style.css";
import {
  compileSiteMap,
  isNativePageTemplate,
  validateSiteMap,
  type SiteMap,
  type PageNode,
  type PageNodeKind,
  type MapArticle,
} from "../../../shared/site-map";

import "./site-map.css";

export type MapPositions = Record<string, { x: number; y: number }>;
const kindName: Record<PageNodeKind, string> = {
  home: "首页",
  list: "文章列表",
  detail: "文章详情规则",
  page: "普通页面",
};
export function SiteMapEditor({
  map,
  positions,
  articles,
  templates,
  onChange,
  onPositions,
  onPreview,
  overrides,
  onOverrides,
  defaults,
}: {
  map: SiteMap;
  positions: MapPositions;
  articles: MapArticle[];
  templates: { key: string; name: string }[];
  onChange: (map: SiteMap) => void;
  onPositions: (positions: MapPositions) => void;
  onPreview: (path: string) => void;
  overrides: Record<string, string>;
  onOverrides: (overrides: Record<string, string>) => void;
  defaults: { list?: string; article?: string };
}) {
  const [selected, select] = useState("home"),
    [pendingParent, addFrom] = useState<string | null>(null);
  const [parentId, setParent] = useState("home"),
    [childId, setChild] = useState("");
  const [message, setMessage] = useState("");
  const [moving, setMoving] = useState<MapPositions>({});
  const history = useRef<{ past: SiteMap[]; future: SiteMap[] }>({
    past: [],
    future: [],
  });
  const latest = useRef(map);
  latest.current = map;
  const node = map.nodes.find((n) => n.id === selected);
  const installed = (kind: "list" | "article", key: string) =>
    isNativePageTemplate(kind, key) || templates.some((t) => t.key === key);
  const issues = validateSiteMap(map, installed);
  const result = useMemo(() => {
    try {
      return {
        value: compileSiteMap(map, articles, {
          overrides,
          defaults,
          installed,
        }),
        error: "",
      };
    } catch (e) {
      return { value: null, error: String((e as Error).message) };
    }
  }, [map, articles, overrides, defaults, templates]);
  const depth = (id: string) => {
    const seen = new Set<string>();
    let parent = map.links.find((e) => e.target === id)?.source;
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      parent = map.links.find((e) => e.target === parent)?.source;
    }
    return seen.size;
  };
  const nodes: Node[] = map.nodes.map((n, i) => ({
    id: n.id,
    type:
      n.kind === "home" ? "input" : n.kind === "detail" ? "output" : "default",
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    position: moving[n.id] ??
      positions[n.id] ?? {
        x: 60 + depth(n.id) * 300,
        y:
          70 +
          map.nodes.slice(0, i).filter((p) => depth(p.id) === depth(n.id))
            .length *
            150,
      },
    selected: selected === n.id,
    data: {
      label: (
        <>
          <small>{kindName[n.kind]}</small>
          <strong>{n.title || "未命名页面"}</strong>
          <code>{n.path}</code>
          {issues.some((x) => x.nodeId === n.id) && (
            <span className="map-invalid">待配置</span>
          )}
        </>
      ),
    },
  }));
  const edges: Edge[] = map.links.map((e) => ({
    ...e,
    label:
      map.nodes.find((n) => n.id === e.target)?.kind === "detail"
        ? "生成详情"
        : "页面入口",
  }));
  function commit(next: SiteMap) {
    history.current.past.push(structuredClone(latest.current));
    if (history.current.past.length > 60) history.current.past.shift();
    history.current.future = [];
    onChange(next);
    setMessage("");
  }
  function patch(part: Partial<PageNode>) {
    if (node)
      commit({
        ...map,
        nodes: map.nodes.map((n) => (n.id === node.id ? { ...n, ...part } : n)),
      });
  }
  function connect(c: Connection) {
    const next = {
      ...map,
      links: [
        ...map.links.filter((e) => e.target !== c.target),
        { id: crypto.randomUUID(), source: c.source, target: c.target },
      ],
    };
    const errors = validateSiteMap(next).filter((i) =>
      /循环|父节点|只能连接/.test(i.message),
    );
    if (errors.length) {
      setMessage(errors[0].message);
      return;
    }
    commit(next);
  }
  function add(kind: PageNodeKind) {
    const id = crypto.randomUUID(),
      parent =
        pendingParent ??
        (node?.kind !== "detail" ? node?.id : undefined) ??
        "home";
    const short = id.slice(0, 6);
    const n: PageNode = {
      id,
      kind,
      title: kindName[kind],
      path: kind === "detail" ? "/posts/{slug}/" : `/page-${short}/`,
      template: "yhklab",
    };
    const next = structuredClone(map);
    next.nodes.push(n);
    next.links.push({ id: crypto.randomUUID(), source: parent, target: id });
    if (kind === "list") {
      const detail = {
        id: crypto.randomUUID(),
        kind: "detail" as const,
        title: "文章详情",
        path: "/posts/{slug}/",
        template: "yhklab",
        navigation: false,
      };
      // Repeated detail patterns are allowed when they resolve identical articles and templates.
      const original = map.nodes.find((x) => x.kind === "detail");
      detail.path = original?.path ?? detail.path;
      next.nodes.push(detail);
      next.links.push({
        id: crypto.randomUUID(),
        source: id,
        target: detail.id,
      });
    }
    commit(next);
    select(id);
    addFrom(null);
  }
  function remove() {
    if (!node || node.kind === "home") return;
    const ids = new Set([node.id]);
    for (const e of map.links)
      if (
        e.source === node.id &&
        map.nodes.find((n) => n.id === e.target)?.kind === "detail"
      )
        ids.add(e.target);
    commit({
      ...map,
      nodes: map.nodes.filter((n) => !ids.has(n.id)),
      links: map.links.filter((e) => !ids.has(e.source) && !ids.has(e.target)),
    });
    select("home");
  }
  return (
    <section className="site-map-workbench" aria-label="网站地图">
      <header className="map-toolbar">
        <div>
          <h2>网站地图</h2>
          <small>从首页连接页面，入口沿用网站原导航</small>
        </div>
        <button
          className="button outline"
          onClick={() =>
            addFrom(node?.kind === "detail" ? "home" : (node?.id ?? "home"))
          }
        >
          <Plus size={15} />
          添加页面
        </button>
        <button
          className="icon"
          aria-label="撤销地图修改"
          disabled={!history.current.past.length}
          onClick={() => {
            const prev = history.current.past.pop();
            if (prev) {
              history.current.future.push(map);
              onChange(prev);
            }
          }}
        >
          <Undo2 size={16} />
        </button>
        <button
          className="icon"
          aria-label="重做地图修改"
          disabled={!history.current.future.length}
          onClick={() => {
            const next = history.current.future.pop();
            if (next) {
              history.current.past.push(map);
              onChange(next);
            }
          }}
        >
          <Redo2 size={16} />
        </button>
      </header>
      {(message || result.error) && (
        <details className="map-errors">
          <summary>
            {message || "地图尚不能发布：" + result.error.split("\n")[0]}
          </summary>
          <pre>{message || result.error}</pre>
        </details>
      )}
      <div className="map-layout">
        <div className="map-canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodeClick={(_, n) => select(n.id)}
            onConnect={connect}
            onConnectEnd={(_, state) => {
              if (
                !state.isValid &&
                state.fromNode &&
                state.fromHandle?.type === "source"
              )
                addFrom(state.fromNode.id);
            }}
            onNodesChange={(changes) => {
              const moves = changes.getByType("position");
              if (moves.length)
                setMoving((old) => ({
                  ...old,
                  ...Object.fromEntries(
                    moves
                      .filter((c) => c.position)
                      .map((c) => [c.id, c.position!]),
                  ),
                }));
            }}
            onNodeDragStop={(_, n) => {
              onPositions({ ...positions, ...moving, [n.id]: n.position });
              setMoving({});
            }}

            onEdgesDelete={(removed) =>
              commit({
                ...map,
                links: map.links.filter(
                  (e) => !removed.some((r) => r.id === e.id),
                ),
              })
            }
            deleteKeyCode={null}
            fitView
            minZoom={0.25}
            maxZoom={1.8}
          >
            <Background gap={24} />
            <Controls />
            <MiniMap pannable zoomable />
          </ReactFlow>
        </div>
        {node && (
          <aside className="map-inspector" aria-label="页面属性">
            <div className="card-head">
              <h3>{kindName[node.kind]}</h3>
              <button
                className="icon"
                aria-label="收起页面属性"
                onClick={() => select("")}
              >
                <X size={16} />
              </button>
            </div>
            <label>
              页面名称
              <input
                value={node.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <label>
              网址
              <input
                value={node.path}
                disabled={node.kind === "home"}
                onChange={(e) => patch({ path: e.target.value })}
              />
              <small>重新连线不会改变网址</small>
            </label>
            <label>
              模板
              <select
                value={node.template ?? ""}
                onChange={(e) =>
                  patch({ template: e.target.value || undefined })
                }
              >
                <option value="">继承站点默认</option>
                <option value="yhklab">YhkLab 原模板</option>
                <option value="openai">OpenAI 模板</option>
                {templates.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {(node.kind === "home" || node.kind === "list") && (
              <>
                <label>
                  列表标签条件
                  <input
                    key={node.id}
                    defaultValue={node.tags?.join(", ") ?? ""}
                    onBlur={(e) =>
                      patch({
                        tags: e.target.value
                          .split(/[,，]/)
                          .map((t) => t.trim())
                          .filter(Boolean),
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                  <small>留空显示全部；多个标签满足任一即可</small>
                </label>
                <label>
                  排序
                  <select
                    value={node.order ?? "newest"}
                    onChange={(e) =>
                      patch({ order: e.target.value as "newest" | "oldest" })
                    }
                  >
                    <option value="newest">日期从新到旧</option>
                    <option value="oldest">日期从旧到新</option>
                  </select>
                </label>
                <label>
                  页面摘要
                  <textarea
                    value={node.description ?? ""}
                    onChange={(e) => patch({ description: e.target.value })}
                  />
                </label>
              </>
            )}
            {node.kind === "page" && (
              <label>
                页面文档
                <select
                  value={node.document ?? ""}
                  onChange={(e) => patch({ document: e.target.value })}
                >
                  <option value="">选择已发布文章作为文档</option>
                  {articles
                    .filter((a) => !a.draft)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {!["home", "detail"].includes(node.kind) && (
              <label className="map-check">
                <input
                  type="checkbox"
                  checked={node.navigation !== false}
                  onChange={(e) => patch({ navigation: e.target.checked })}
                />
                显示导航入口
              </label>
            )}
            <button
              className="button outline"
              disabled={node.kind === "home"}
              onClick={remove}
            >
              <Trash2 size={14} />
              删除节点（不删除文章）
            </button>
            {node.kind !== "home" && (
              <button
                className="button subtle"
                onClick={() =>
                  commit({
                    ...map,
                    links: map.links.filter((e) => e.target !== node.id),
                  })
                }
              >
                断开父页面连接
              </button>
            )}
            <button
              className="button outline"
              disabled={!!result.error || node.kind === "detail"}
              onClick={() => onPreview(node.path)}
            >
              选择此页作为预览入口
            </button>
          </aside>
        )}
      </div>
      <details className="map-keyboard">
        <summary>使用表单连接页面 / 调整导航顺序</summary>
        <div className="map-toolbar">
          <label>
            父页面
            <select
              value={parentId}
              onChange={(e) => setParent(e.target.value)}
            >
              {map.nodes
                .filter((n) => n.kind !== "detail")
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            子页面
            <select value={childId} onChange={(e) => setChild(e.target.value)}>
              <option value="">选择页面</option>
              {map.nodes
                .filter((n) => n.kind !== "home")
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="button outline"
            disabled={!childId}
            onClick={() =>
              connect({
                source: parentId,
                target: childId,
                sourceHandle: null,
                targetHandle: null,
              })
            }
          >
            连接
          </button>
          <button
            className="button outline"
            disabled={!node || node.kind === "home"}
            onClick={() => {
              const next = [...map.links],
                i = next.findIndex((e) => e.target === node?.id);
              const prev = next.findLastIndex(
                (e, j) => j < i && e.source === next[i]?.source,
              );
              if (prev >= 0) {
                [next[i], next[prev]] = [next[prev], next[i]];
                commit({ ...map, links: next });
              }
            }}
          >
            选中页面的入口上移
          </button>
        </div>
      </details>
      <details className="map-results" open>
        <summary>
          解析结果 · {result.value?.pages.length ?? 0} 个页面（不需要构建）
        </summary>
        {result.value?.pages.map((p) => (
          <div className="map-result" key={p.path}>
            <span>
              {p.title}
              <code>{p.path}</code>
            </span>
            <small>
              {p.articles.length ? `${p.articles.length} 篇文章 · ` : ""}
              {p.template} · {p.source === "page" ? "单页覆盖" : "继承规则"}
            </small>
            <select
              aria-label={`${p.title} 单页模板覆盖`}
              value={overrides[p.path] ?? ""}
              onChange={(e) => {
                const next = { ...overrides };
                if (e.target.value) next[p.path] = e.target.value;
                else delete next[p.path];
                onOverrides(next);
              }}
            >
              <option value="">恢复继承</option>
              <option value="yhklab">YhkLab 原模板</option>
              <option value="openai">OpenAI</option>
              {templates.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        ))}
      </details>
      {pendingParent && (
        <div
          className="map-add"
          role="dialog"
          aria-modal="true"
          aria-label="添加页面"
        >
          <div className="card">
            <h3>
              从「{map.nodes.find((n) => n.id === pendingParent)?.title}」连接
            </h3>
            <p>创建页面入口，不修改首页正文。</p>
            {(
              [
                "list",
                "page",
                ...(map.nodes.find((n) => n.id === pendingParent)?.kind ===
                "list"
                  ? ["detail"]
                  : []),
              ] as PageNodeKind[]
            ).map((k) => (
              <button className="button outline" key={k} onClick={() => add(k)}>
                {kindName[k]}
              </button>
            ))}
            <button className="button subtle" onClick={() => addFrom(null)}>
              取消
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
