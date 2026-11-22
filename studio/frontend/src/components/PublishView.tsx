import {
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  GitPullRequest,
  RefreshCw,
} from "lucide-react";
import type { Release } from "../domain";

const STATE_LABELS: Record<string, string> = {
  checking: "检查中",
  ready: "可合并",
  failed: "检查失败",
  closed: "已关闭",
  changed: "快照已失效",
  deployFailed: "部署失败",
  deploying: "部署中",
  live: "已上线",
};

export function PublishView({
  releases,
  busy,
  onBackToWrite,
  onOpenUrl,
  onRefresh,
  onMerge,
}: {
  releases: Release[];
  busy: boolean;
  onBackToWrite: () => void;
  onOpenUrl: (url: string) => void;
  onRefresh: (id: string) => void;
  onMerge: (release: Release) => void;
}) {
  return (
    <section className="ms-page">
      <header className="ms-page-head">
        <div>
          <p className="ms-eyebrow">PUBLICATION</p>
          <h1>发布记录</h1>
          <p>跟踪 GitHub PR 检查状态、确认合并并验证线上部署结果。</p>
        </div>
      </header>

      {!releases.length ? (
        <div className="ms-empty-box">
          <GitPullRequest size={24} />
          <h3>还没有发布记录</h3>
          <p>在写作页或站点页点击「预览站点」通过构建后，即可创建发布 PR。</p>
          <button
            type="button"
            className="ms-btn ms-btn-outline"
            onClick={onBackToWrite}
          >
            返回写作
            <ArrowRight size={14} />
          </button>
        </div>
      ) : (
        <div className="ms-release-list">
          {releases.map((r) => (
            <article key={r.id} className="ms-release-card">
              <div className="ms-release-head">
                <div>
                  <span className={`ms-release-badge state-${r.state}`}>
                    {STATE_LABELS[r.state] ?? r.state}
                  </span>
                  <h2>{r.title}</h2>
                </div>
                <code className="ms-release-num">PR #{r.number}</code>
              </div>

              <p className="ms-release-detail">{r.detail || "等待 GitHub CI 检查结果…"}</p>

              <div className="ms-release-actions">
                <button
                  type="button"
                  className="ms-btn ms-btn-outline ms-btn-sm"
                  onClick={() => onOpenUrl(r.prUrl)}
                >
                  查看 PR
                  <ArrowUpRight size={13} />
                </button>
                <button
                  type="button"
                  className="ms-btn ms-btn-outline ms-btn-sm"
                  disabled={busy}
                  onClick={() => onRefresh(r.id)}
                >
                  <RefreshCw size={13} />
                  刷新状态
                </button>
                {r.ready && (
                  <button
                    type="button"
                    className="ms-btn ms-btn-primary ms-btn-sm"
                    disabled={busy}
                    onClick={() => onMerge(r)}
                  >
                    确认合并并上线
                  </button>
                )}
                {r.url && (
                  <button
                    type="button"
                    className="ms-btn ms-btn-primary ms-btn-sm"
                    onClick={() => onOpenUrl(r.url)}
                  >
                    访问线上页面
                    <ExternalLink size={13} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
