import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { bridge, native } from "./bridge";
import { prepareSync, type SyncSnapshot } from "./site-sync";
import type { Workspace, Draft } from "./domain";

export function SyncControls({
  workspace,
  ready,
  beforeSync,
  afterSync,
  onAutoChange,
}: {
  workspace: Workspace;
  ready: boolean;
  beforeSync: () => Promise<{ workspace: Workspace; drafts: Draft[] }>;
  afterSync: () => Promise<void>;
  onAutoChange: (enabled: boolean) => void;
}) {
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState("尚未同步"),
    [error, setError] = useState("");
  const [pending, setPending] = useState<{
    snapshot: SyncSnapshot;
    workspace: Workspace;
    drafts: Draft[];
  } | null>(null);
  const [choices, setChoices] = useState<Record<string, "local" | "remote">>(
    {},
  );
  const active = useRef(false),
    paused = useRef(false),
    runner = useRef<() => void>(() => {});
  async function synchronize() {
    if (active.current || !ready || !native || pending) return;
    active.current = true;
    setBusy(true);
    setError("");
    setStatus("获取远端并比较变更…");
    try {
      const state = await beforeSync();
      const snapshot = await bridge.syncSnapshot();
      const result = prepareSync(snapshot, state.workspace, state.drafts);
      if (result.conflicts.length) {
        setPending({ snapshot, ...state });
        setChoices({});
        paused.current = true;
        setStatus("同步暂停：请处理冲突");
      } else {
        await beforeSync();
        await bridge.applySync({
          revision: snapshot.revision,
          remote: snapshot.remote,
          workspace: result.workspace,
          drafts: result.drafts,
        });
        await afterSync();
        paused.current = false;
        setStatus(`已同步 ${new Date().toLocaleTimeString()} · 未发布`);
      }
    } catch (e) {
      setError(String((e as Error).message));
      setStatus("同步未完成，原内容保留");
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  runner.current = () => void synchronize();
  useEffect(() => {
    if (!workspace.autoSync || !ready || !native) return;
    if (!paused.current) runner.current();
    const id = window.setInterval(() => {
      if (!paused.current) runner.current();
    }, 300_000);
    return () => window.clearInterval(id);
  }, [workspace.autoSync, ready]);
  let conflicts: ReturnType<typeof prepareSync>["conflicts"] = [];
  let resolutionError = "";
  if (pending) {
    try {
      conflicts = prepareSync(
        pending.snapshot,
        pending.workspace,
        pending.drafts,
        choices,
      ).conflicts;
    } catch (e) {
      resolutionError = String((e as Error).message);
    }
  }
  async function apply() {
    if (!pending || active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      // Flush edits first so the backend revision comparison rejects stale conflict decisions.
      await beforeSync();
      const result = prepareSync(
        pending.snapshot,
        pending.workspace,
        pending.drafts,
        choices,
      );
      if (result.conflicts.length) throw Error("请先处理全部冲突");
      await bridge.applySync({
        revision: pending.snapshot.revision,
        remote: pending.snapshot.remote,
        workspace: result.workspace,
        drafts: result.drafts,
      });
      await afterSync();
      setPending(null);
      paused.current = false;
      setStatus("同步完成 · 未发布");
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="card sync-controls" aria-label="站点同步">
      <div className="map-toolbar">
        <button
          className="button outline"
          disabled={busy || !!pending || !ready || !native}
          onClick={() => void synchronize()}
        >
          <RefreshCw size={15} className={busy ? "spin" : ""} />
          立即同步
        </button>
        <label className="map-check">
          <input
            type="checkbox"
            disabled={busy || !!pending}
            checked={!!workspace.autoSync}
            onChange={(e) => onAutoChange(e.target.checked)}
          />
          自动同步（每 5 分钟）
        </label>
        <small role="status">{status}</small>
      </div>
      <p>仅获取远端、合并内容与页面配置；不会提交、推送或触发 CI。</p>
      {(error || resolutionError) && (
        <p className="notice failure" role="alert">
          {error || resolutionError}
        </p>
      )}
      {pending && (
        <div>
          <h3>同步冲突</h3>
          <p>删除与修改也需要选择；保留本地草稿不会直接发布它。</p>
          {conflicts.map((c) => (
            <details key={c.path} open>
              <summary>{c.path}</summary>
              <div className="sync-diff">
                <div>
                  <h4>本地</h4>
                  <pre>{c.local ?? "已删除"}</pre>
                </div>
                <div>
                  <h4>远端</h4>
                  <pre>{c.remote ?? "已删除"}</pre>
                </div>
              </div>
              <button
                className="button outline"
                onClick={() => setChoices({ ...choices, [c.path]: "local" })}
              >
                保留本地
              </button>
              <button
                className="button outline"
                onClick={() => setChoices({ ...choices, [c.path]: "remote" })}
              >
                采用远端
              </button>
            </details>
          ))}
          <button
            className="button primary"
            disabled={busy || conflicts.length > 0 || !!resolutionError}
            onClick={() => void apply()}
          >
            应用同步结果
          </button>
          <button
            className="button subtle"
            disabled={busy}
            onClick={() => {
              setPending(null);
              setChoices({});
              paused.current = true;
              setStatus("已取消；自动同步暂停，下次立即同步后恢复");
            }}
          >
            取消，保留现状
          </button>
          <button className="button subtle" onClick={() => setChoices({})}>
            重选全部冲突
          </button>
        </div>
      )}
    </section>
  );
}
