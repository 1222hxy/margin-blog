import { useEffect, useState } from "react";
import { History, RotateCcw, X } from "lucide-react";
import { bridge } from "../bridge";
import type { Draft } from "../domain";
import { draftStats, errorText, formatDateTime } from "../utils";

export function HistoryDrawer({
  draftId,
  onClose,
  onRestore,
}: {
  draftId: string;
  onClose: () => void;
  onRestore: (snapshot: Draft) => void;
}) {
  const [revisions, setRevisions] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    void bridge
      .draftHistory(draftId)
      .then((list) => {
        if (alive) setRevisions(list);
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [draftId]);

  return (
    <>
      <button
        type="button"
        className="ms-scrim"
        aria-label="关闭历史版本"
        onClick={onClose}
      />
      <aside className="ms-drawer" aria-label="修订历史">
        <div className="ms-drawer-head">
          <div className="ms-drawer-title">
            <History size={16} />
            <strong>修订历史</strong>
            <span>最多保留 40 个版本</span>
          </div>
          <button
            type="button"
            className="ms-icon-btn"
            aria-label="关闭历史版本"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <div className="ms-drawer-body">
          {loading && <p className="ms-muted-copy">正在读取历史版本…</p>}
          {error && <p className="ms-inline-error">{error}</p>}
          {!loading && !error && !revisions.length && (
            <p className="ms-muted-copy">当前草稿还没有历史版本记录。</p>
          )}
          <div className="ms-history-list">
            {revisions.map((rev, index) => {
              const stats = draftStats(rev);
              return (
                <article key={`${rev.updated}-${index}`} className="ms-history-card">
                  <div className="ms-history-meta">
                    <span className="ms-history-seq">
                      {index === 0 ? "最新保存" : `修订 #${revisions.length - index}`}
                    </span>
                    <time>{formatDateTime(rev.updated)}</time>
                  </div>
                  <strong>{rev.title || "未命名文章"}</strong>
                  <p>
                    {rev.description || "无摘要"} · {stats.chars} 字
                  </p>
                  {index > 0 && (
                    <button
                      type="button"
                      className="ms-btn ms-btn-outline ms-btn-sm"
                      onClick={() => onRestore(rev)}
                    >
                      <RotateCcw size={13} />
                      恢复到此版本
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </aside>
    </>
  );
}
