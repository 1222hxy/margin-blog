import { useMemo, useState } from "react";
import {
  Copy,
  FileText,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type { Draft, SitePost } from "../domain";
import {
  formatRelativeTime,
  parseTags,
  placeholderGradient,
} from "../utils";

type StatusFilter = "all" | "draft" | "published";

export function ArticlesView({
  drafts,
  posts,
  dark,
  onCreate,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  drafts: Draft[];
  posts: SitePost[];
  dark: boolean;
  onCreate: () => void;
  onSelect: (draft: Draft) => void;
  onDuplicate: (draft: Draft) => void;
  onDelete: (draft: Draft) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest" | "title">("newest");
  const [layout, setLayout] = useState<"grid" | "list">("grid");

  const items = useMemo(() => {
    const merged = [
      ...drafts.map((d) => ({
        id: d.id,
        title: d.title,
        description: d.description,
        slug: d.slug,
        cover: d.cover,
        tags: parseTags(d.tags),
        draft: d,
        isPrivate: !!d.isDraft,
        isPublished: posts.some((p) => p.draftId === d.id && !p.pending),
        date: d.updated,
      })),
      ...posts
        .filter((p) => p.managed && !drafts.some((d) => d.id === p.draftId))
        .map((p) => ({
          id: p.draftId ?? p.slug,
          title: p.title,
          description: "",
          slug: p.slug,
          cover: "",
          tags: p.tags,
          draft: undefined as Draft | undefined,
          isPrivate: false,
          isPublished: !p.pending,
          date: p.date,
        })),
    ];
    return merged;
  }, [drafts, posts]);

  const allTags = useMemo(
    () => [...new Set(items.flatMap((x) => x.tags))],
    [items],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        if (status === "draft" && item.isPublished) return false;
        if (status === "published" && !item.isPublished) return false;
        if (tag && !item.tags.includes(tag)) return false;
        if (
          q &&
          !`${item.title} ${item.description} ${item.slug} ${item.tags.join(" ")}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) =>
        sort === "title"
          ? a.title.localeCompare(b.title)
          : sort === "oldest"
            ? a.date.localeCompare(b.date)
            : b.date.localeCompare(a.date),
      );
  }, [items, query, status, tag, sort]);

  return (
    <section className="ms-page">
      <header className="ms-page-head">
        <div>
          <p className="ms-eyebrow">ARTICLES</p>
          <h1>文章库</h1>
          <p>管理本机草稿与站点已发布文章，支持复制草稿、筛选状态与快速清理。</p>
        </div>
        <button type="button" className="ms-btn ms-btn-primary" onClick={onCreate}>
          <Plus size={15} />
          新建文章
        </button>
      </header>

      <div className="ms-articles-bar">
        <div className="ms-segmented" role="tablist" aria-label="按状态筛选">
          {(
            [
              ["all", `全部 (${items.length})`],
              ["draft", "本地草稿"],
              ["published", "已发布"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={status === k}
              className={status === k ? "is-active" : ""}
              onClick={() => setStatus(k)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ms-articles-controls">
          <label className="ms-search-box">
            <Search size={14} />
            <input
              aria-label="搜索文章"
              placeholder="搜索标题、地址或标签…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          {allTags.length > 0 && (
            <select
              aria-label="按标签筛选"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            >
              <option value="">全部标签</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="排序方式"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <option value="newest">最近更新</option>
            <option value="oldest">最早更新</option>
            <option value="title">按标题</option>
          </select>

          <div className="ms-view-switch" role="group" aria-label="切换视图">
            <button
              type="button"
              aria-pressed={layout === "grid"}
              aria-label="卡片视图"
              onClick={() => setLayout("grid")}
            >
              <LayoutGrid size={14} />
            </button>
            <button
              type="button"
              aria-pressed={layout === "list"}
              aria-label="列表视图"
              onClick={() => setLayout("list")}
            >
              <List size={14} />
            </button>
          </div>
        </div>
      </div>

      {filtered.length ? (
        <div className={`ms-articles-container is-${layout}`}>
          {filtered.map((item) => (
            <article key={item.id} className="ms-article-card">
              <div
                className="ms-article-thumb"
                style={
                  item.cover
                    ? undefined
                    : { background: placeholderGradient(item.slug || item.id, dark) }
                }
                onClick={() => item.draft && onSelect(item.draft)}
              >
                {item.cover ? (
                  <img src={item.cover} alt={item.title || "封面"} />
                ) : (
                  <span className="ms-thumb-badge">
                    {item.tags[0] || "文章"}
                  </span>
                )}
              </div>

              <div className="ms-article-info">
                <div className="ms-article-top-meta">
                  <span
                    className={`ms-status-pill ${item.isPublished ? "is-live" : "is-draft"}`}
                  >
                    {item.isPublished ? "已发布" : "本地草稿"}
                  </span>
                  {item.isPrivate && (
                    <span className="ms-status-pill is-private">
                      <Lock size={11} />
                      私密
                    </span>
                  )}
                  <time>{formatRelativeTime(item.date)}</time>
                </div>

                <h2
                  onClick={() => item.draft && onSelect(item.draft)}
                  className={item.draft ? "is-clickable" : ""}
                >
                  {item.title || "未命名文章"}
                </h2>

                {item.description && (
                  <p className="ms-article-desc">{item.description}</p>
                )}

                <div className="ms-article-foot">
                  <div className="ms-article-tags">
                    <code>/{item.slug}/</code>
                    {item.tags.slice(0, 3).map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                  <div className="ms-article-actions">
                    {item.draft ? (
                      <>
                        <button
                          type="button"
                          className="ms-btn ms-btn-outline ms-btn-sm"
                          onClick={() => onSelect(item.draft!)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="ms-icon-btn"
                          title="复制为新草稿"
                          aria-label="复制为新草稿"
                          onClick={() => onDuplicate(item.draft!)}
                        >
                          <Copy size={14} />
                        </button>
                        <button
                          type="button"
                          className="ms-icon-btn is-danger"
                          title="删除草稿"
                          aria-label="删除草稿"
                          onClick={() => onDelete(item.draft!)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    ) : (
                      <span className="ms-muted-copy">请先在站点页同步原稿</span>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="ms-empty-box">
          <FileText size={24} />
          <h3>没有符合条件的文章</h3>
          <p>尝试清除搜索关键词，或新建一篇文章开始写作。</p>
          <button
            type="button"
            className="ms-btn ms-btn-outline"
            onClick={() => {
              setQuery("");
              setStatus("all");
              setTag("");
            }}
          >
            重置筛选
          </button>
        </div>
      )}
    </section>
  );
}
