import { useEffect, useRef, useState, type RefObject } from "react";
import {
  Calendar,
  FileText,
  History,
  Image as ImageIcon,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { ArticleCoverField } from "../ArticleCoverField";
import { Editor, type EditorActions } from "../Editor";
import type { Draft, LocalPackage } from "../domain";
import { draftStats, parseTags } from "../utils";
import { HistoryDrawer } from "./HistoryDrawer";

export function WriteView({
  draft,
  loaded,
  dark,
  editorEpoch,
  editorRef,
  components,
  focusMode,
  inspectorOpen,
  onToggleFocus,
  onToggleInspector,
  onCreate,
  onPatch,
  onApplyCover,
  onClearCover,
  onRestoreRevision,
  onDeleteDraft,
  onError,
}: {
  draft: Draft | null;
  loaded: boolean;
  dark: boolean;
  editorEpoch: number;
  editorRef: RefObject<EditorActions | null>;
  components: LocalPackage[];
  focusMode: boolean;
  inspectorOpen: boolean;
  onToggleFocus: () => void;
  onToggleInspector: (open: boolean) => void;
  onCreate: () => void;
  onPatch: (part: Partial<Draft>) => void;
  onApplyCover: (load: () => Promise<string>) => void;
  onClearCover: () => void;
  onRestoreRevision: (snapshot: Draft) => void;
  onDeleteDraft: (draft: Draft) => void;
  onError: (e: unknown) => void;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const summaryRef = useRef<HTMLTextAreaElement>(null);

  const autosize = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  useEffect(() => {
    autosize(titleRef.current);
  }, [draft?.id, draft?.title]);

  useEffect(() => {
    autosize(summaryRef.current);
  }, [draft?.id, draft?.description]);

  if (!draft) {
    return (
      <div className="ms-empty-stage">
        <div className="ms-empty-card">
          <div className="ms-empty-icon">
            <FileText size={24} />
          </div>
          <p className="ms-eyebrow">MARGIN STUDIO</p>
          <h1>{loaded ? "开始写一篇新文章" : "正在加载本地草稿…"}</h1>
          <p>
            极简黑白画布，专注文字本身。支持块编辑、LaTeX 公式、封面生成、40 版本修订历史与一键站点预览。
          </p>
          <button
            type="button"
            className="ms-btn ms-btn-primary"
            onClick={onCreate}
            disabled={!loaded}
          >
            <Plus size={15} />
            新建文章
          </button>
        </div>
      </div>
    );
  }

  const stats = draftStats(draft);
  const tags = parseTags(draft.tags);

  return (
    <div className={`ms-write-shell ${focusMode ? "is-focus" : ""}`}>
      <div className="ms-paper-scroll">
        <article className="ms-paper">
          {/* Subtle top hover action strip */}
          <div className="ms-paper-actions">
            <div className="ms-paper-action-group">
              <button
                type="button"
                className="ms-chip-btn"
                onClick={() => onToggleInspector(true)}
              >
                <ImageIcon size={13} />
                {draft.cover ? "更换封面" : "添加封面"}
              </button>
              <button
                type="button"
                className={`ms-chip-btn ${inspectorOpen ? "is-active" : ""}`}
                onClick={() => onToggleInspector(!inspectorOpen)}
              >
                <SlidersHorizontal size={13} />
                文章属性
              </button>
              <button
                type="button"
                className="ms-chip-btn"
                onClick={() => {
                  onToggleInspector(false);
                  setHistoryOpen(true);
                }}
              >
                <History size={13} />
                历史版本
              </button>
            </div>
            <div className="ms-paper-action-group">
              <button
                type="button"
                className={`ms-chip-btn ${focusMode ? "is-active" : ""}`}
                onClick={onToggleFocus}
                title={focusMode ? "退出专注模式" : "专注写作模式"}
              >
                {focusMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                {focusMode ? "退出专注" : "专注"}
              </button>
            </div>
          </div>

          {/* Optional wide article cover banner */}
          {draft.cover && (
            <div className="ms-paper-cover">
              <img src={draft.cover} alt={draft.title || "文章封面"} />
              <div className="ms-paper-cover-bar">
                <button
                  type="button"
                  className="ms-btn ms-btn-surface ms-btn-sm"
                  onClick={() => onToggleInspector(true)}
                >
                  更换封面
                </button>
                <button
                  type="button"
                  className="ms-btn ms-btn-surface ms-btn-sm"
                  onClick={onClearCover}
                >
                  移除
                </button>
              </div>
            </div>
          )}

          {/* Auto-growing Title & Summary */}
          <textarea
            ref={titleRef}
            className="ms-title-input"
            rows={1}
            placeholder="无标题文章"
            aria-label="文章标题"
            maxLength={180}
            value={draft.title}
            onChange={(e) =>
              onPatch({ title: e.target.value.replace(/[\r\n]/g, " ") })
            }
          />

          <textarea
            ref={summaryRef}
            className="ms-summary-input"
            rows={1}
            placeholder="写一句简短摘要，说明这篇文章的核心内容…"
            aria-label="文章摘要"
            maxLength={360}
            value={draft.description}
            onChange={(e) => onPatch({ description: e.target.value })}
          />

          {/* Compact inline metadata bar */}
          <div className="ms-meta-strip">
            <span className="ms-meta-pill">
              <Calendar size={12} />
              {draft.date}
            </span>
            <span className="ms-meta-pill ms-mono">
              /posts/{draft.slug || "slug"}/
            </span>
            {draft.isDraft && (
              <span className="ms-meta-pill is-private">
                <Lock size={12} />
                私人草稿
              </span>
            )}
            {tags.length > 0 ? (
              tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="ms-meta-pill is-clickable"
                  onClick={() => onToggleInspector(true)}
                >
                  <Tag size={11} />
                  {t}
                </button>
              ))
            ) : (
              <button
                type="button"
                className="ms-meta-pill is-clickable is-muted"
                onClick={() => onToggleInspector(true)}
              >
                <Tag size={11} />
                添加标签
              </button>
            )}
          </div>

          <div className="ms-paper-rule" />

          <Editor
            key={`${draft.id}:${editorEpoch}`}
            ref={editorRef}
            blocks={draft.blocks}
            packages={components}
            dark={dark}
            onChange={(blocks) => onPatch({ blocks })}
            onError={onError}
            onConfigure={() => onToggleInspector(true)}
          />
        </article>
      </div>

      {/* Minimalist bottom status bar */}
      <footer className="ms-write-footer">
        <div className="ms-write-footer-left">
          <span>
            输入 <kbd>/</kbd> 插入标题、代码块或 LaTeX 公式
          </span>
        </div>
        <div className="ms-write-footer-right">
          <span>{stats.chars} 字</span>
          <span>·</span>
          <span>约 {stats.minutes} 分钟阅读</span>
        </div>
      </footer>

      {/* Spacious 340px Article Properties & Cover Generator Drawer */}
      {inspectorOpen && (
        <>
          <button
            type="button"
            className="ms-scrim"
            aria-label="关闭文章属性面板"
            onClick={() => onToggleInspector(false)}
          />
          <aside className="ms-drawer" aria-label="文章属性">
            <div className="ms-drawer-head">
              <div className="ms-drawer-title">
                <SlidersHorizontal size={16} />
                <strong>文章属性</strong>
              </div>
              <button
                type="button"
                className="ms-icon-btn"
                aria-label="关闭属性面板"
                onClick={() => onToggleInspector(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="ms-drawer-body ms-prop-stack">
              <label className="ms-field">
                <span>文章地址（Slug）</span>
                <input
                  value={draft.slug}
                  maxLength={96}
                  placeholder="my-article"
                  onChange={(e) => onPatch({ slug: e.target.value })}
                />
                <small>/posts/{draft.slug || "slug"}/</small>
              </label>

              <label className="ms-field">
                <span>发布日期</span>
                <input
                  type="date"
                  value={draft.date}
                  onChange={(e) => onPatch({ date: e.target.value })}
                />
              </label>

              <label className="ms-field">
                <span>标签（用逗号分隔）</span>
                <input
                  value={draft.tags}
                  onChange={(e) => onPatch({ tags: e.target.value })}
                  placeholder="研究，数学，计算机科学"
                />
                <small>标签决定文章进入哪些站点栏目列表</small>
              </label>

              <label className="ms-switch-row">
                <div>
                  <strong>私人草稿</strong>
                  <small>开启后仅存于本机，禁止进入公开构建</small>
                </div>
                <input
                  type="checkbox"
                  checked={!!draft.isDraft}
                  onChange={(e) => onPatch({ isDraft: e.target.checked })}
                />
              </label>

              <ArticleCoverField
                key={draft.id}
                cover={draft.cover}
                apply={onApplyCover}
                clear={onClearCover}
              />

              <div className="ms-danger-zone">
                <button
                  type="button"
                  className="ms-btn ms-btn-danger-outline"
                  onClick={() => onDeleteDraft(draft)}
                >
                  <Trash2 size={14} />
                  删除这篇本地草稿
                </button>
              </div>
            </div>
          </aside>
        </>
      )}

      {historyOpen && (
        <HistoryDrawer
          draftId={draft.id}
          onClose={() => setHistoryOpen(false)}
          onRestore={(rev) => {
            onRestoreRevision(rev);
            setHistoryOpen(false);
          }}
        />
      )}
    </div>
  );
}
