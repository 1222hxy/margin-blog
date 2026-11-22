import {
  FileText,
  GitPullRequest,
  Globe2,
  Layers,
  Moon,
  Plus,
  Settings2,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { Draft } from "../domain";

export type View = "write" | "articles" | "site" | "publish";

const NAV_ITEMS = [
  { key: "write" as const, label: "写作", icon: FileText },
  { key: "articles" as const, label: "文章", icon: Layers },
  { key: "site" as const, label: "站点", icon: Globe2 },
  { key: "publish" as const, label: "发布", icon: GitPullRequest },
];

export function Sidebar({
  view,
  drafts,
  activeDraftId,
  releaseCount,
  loaded,
  dark,
  open,
  onClose,
  onNavigate,
  onCreate,
  onSelectDraft,
  onDeleteDraft,
  onOpenSettings,
  onToggleTheme,
}: {
  view: View;
  drafts: Draft[];
  activeDraftId?: string;
  releaseCount: number;
  loaded: boolean;
  dark: boolean;
  open: boolean;
  onClose: () => void;
  onNavigate: (view: View) => void;
  onCreate: () => void;
  onSelectDraft: (draft: Draft) => void;
  onDeleteDraft: (draft: Draft) => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
}) {
  return (
    <>
      <aside className={`ms-sidebar ${open ? "is-open" : ""}`} aria-label="工作区导航">
        <div className="ms-brand">
          <div className="ms-brand-id">
            <span className="ms-brand-dot" aria-hidden="true" />
            <div>
              <strong>MARGIN</strong>
              <span>STUDIO</span>
            </div>
          </div>
          <button
            type="button"
            className="ms-icon-btn ms-mobile-only"
            aria-label="收起导航"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <button
          type="button"
          className="ms-btn ms-btn-primary ms-new-btn"
          onClick={onCreate}
          disabled={!loaded}
        >
          <Plus size={15} />
          <span>新建文章</span>
          <kbd>Ctrl+N</kbd>
        </button>

        <nav className="ms-nav" aria-label="主视图">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = view === key;
            const badge =
              key === "articles"
                ? drafts.length
                : key === "publish" && releaseCount > 0
                  ? releaseCount
                  : null;
            return (
              <button
                key={key}
                type="button"
                className={`ms-nav-item ${active ? "is-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => onNavigate(key)}
              >
                <Icon size={16} />
                <span>{label}</span>
                {badge !== null && badge > 0 && (
                  <em className="ms-nav-badge">{badge}</em>
                )}
              </button>
            );
          })}
        </nav>

        <div className="ms-section-label">
          <span>最近草稿</span>
          <em>{drafts.length}</em>
        </div>

        <div className="ms-draft-list">
          {drafts.length ? (
            drafts.map((d) => {
              const isCurrent = view === "write" && activeDraftId === d.id;
              return (
                <div
                  key={d.id}
                  className={`ms-draft-item ${isCurrent ? "is-current" : ""}`}
                >
                  <button
                    type="button"
                    className="ms-draft-select"
                    onClick={() => onSelectDraft(d)}
                    title={d.title || "未命名草稿"}
                  >
                    <span className="ms-draft-title">
                      {d.title || "未命名草稿"}
                    </span>
                    {d.isDraft && <em className="ms-mini-tag">私密</em>}
                  </button>
                  <button
                    type="button"
                    className="ms-draft-del"
                    aria-label={`删除草稿 ${d.title || "未命名草稿"}`}
                    title="删除草稿"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteDraft(d);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          ) : (
            <p className="ms-draft-empty">暂无草稿，点击上方新建</p>
          )}
        </div>

        <div className="ms-sidebar-foot">
          <button
            type="button"
            className="ms-btn ms-btn-ghost"
            onClick={onOpenSettings}
          >
            <Settings2 size={15} />
            <span>仓库设置</span>
          </button>
          <button
            type="button"
            className="ms-icon-btn"
            aria-label={dark ? "切换到浅色模式" : "切换到深色模式"}
            title={dark ? "浅色模式" : "深色模式"}
            onClick={onToggleTheme}
          >
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </aside>
      {open && (
        <button
          type="button"
          className="ms-scrim"
          aria-label="关闭侧边栏"
          onClick={onClose}
        />
      )}
    </>
  );
}
