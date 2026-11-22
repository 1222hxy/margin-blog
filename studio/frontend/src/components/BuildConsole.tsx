import { useEffect, useRef } from "react";
import { ExternalLink, Terminal, X } from "lucide-react";
import type { Preview } from "../domain";

export function BuildConsole({
  state,
  output,
  preview,
  onOpenPreview,
  onClose,
}: {
  state: "running" | "success" | "failed";
  output: string;
  preview: Preview | null;
  onOpenPreview: (url: string) => void;
  onClose: () => void;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    if (follow.current && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [output]);

  const clean =
    output
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
      .replace(/\r(?!\n)/g, "\n") || "等待构建输出…";

  return (
    <section className="ms-console" aria-label="构建输出">
      <header className="ms-console-head">
        <div className="ms-console-title">
          <Terminal size={14} />
          <strong>构建输出</strong>
          <span className={`ms-build-dot is-${state}`}>
            {state === "running"
              ? "构建中"
              : state === "success"
                ? "构建成功"
                : "构建失败"}
          </span>
        </div>
        <div className="ms-console-actions">
          {preview && (
            <button
              type="button"
              className="ms-btn ms-btn-outline ms-btn-sm"
              onClick={() => onOpenPreview(preview.url)}
            >
              <ExternalLink size={13} />
              打开预览
            </button>
          )}
          <button
            type="button"
            className="ms-icon-btn"
            aria-label="收起构建输出"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </header>
      <pre
        ref={preRef}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24;
        }}
      >
        {clean}
      </pre>
    </section>
  );
}
