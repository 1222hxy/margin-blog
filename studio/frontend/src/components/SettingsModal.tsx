import type { FormEvent } from "react";
import { Check } from "lucide-react";
import type { Settings } from "../domain";
import { Modal } from "./Modal";

export function SettingsModal({
  settings,
  busy,
  onChange,
  onSave,
  onClose,
}: {
  settings: Settings | null;
  busy: boolean;
  onChange: (next: Settings) => void;
  onSave: (e: FormEvent) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title="仓库与发布设置"
      subtitle="连接本地 Astro 博客仓库与线上域名，即可在桌面端隔离预览与创建发布 PR。"
      onClose={onClose}
    >
      {settings && (
        <form className="ms-settings-form" onSubmit={onSave}>
          <label className="ms-field">
            <span>本地 Astro 博客仓库路径</span>
            <input
              value={settings.repo}
              onChange={(e) => onChange({ ...settings, repo: e.target.value })}
              placeholder="D:\myblog"
            />
            <small>包含 astro.config.mjs 的根目录绝对路径</small>
          </label>

          <label className="ms-field">
            <span>生产站点地址</span>
            <input
              value={settings.productionUrl}
              onChange={(e) =>
                onChange({ ...settings, productionUrl: e.target.value })
              }
              placeholder="https://margin-blog.yhl-3ca.workers.dev"
            />
            <small>用于核对线上部署版本与生成 canonical 链接</small>
          </label>

          <p className="ms-settings-note">
            本地预览需要 PATH 中的 git、Node.js/npm 和 Python（含字体子集依赖）。所有草稿保存在本机 SQLite 中，不会自动推送。
          </p>

          <div className="ms-modal-actions">
            <button
              type="button"
              className="ms-btn ms-btn-ghost"
              onClick={onClose}
            >
              取消
            </button>
            <button
              type="submit"
              className="ms-btn ms-btn-primary"
              disabled={busy}
            >
              <Check size={15} />
              保存设置
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
