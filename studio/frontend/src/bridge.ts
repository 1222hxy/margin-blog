import {
  generateCover,
  coverDataUrl,
  type CoverOptions,
} from "./cover-generator";
import type { SyncSnapshot } from "./site-sync";
import type {
  Draft,
  Workspace,
  Settings,
  SiteState,
  BuildRequest,
  BuildStatus,
  Release,
} from "./domain.ts";

const win = window as Window & {
  chrome?: { webview?: { postMessage?: unknown } };
};
export const native = typeof win.chrome?.webview?.postMessage === "function";

const call = async <T>(name: string, ...args: unknown[]): Promise<T> => {
  const { Call } = await import("@wailsio/runtime");
  return Call.ByName(`main.Studio.${name}`, ...args) as Promise<T>;
};

function local<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(`margin-studio:${key}`);
  return raw ? (JSON.parse(raw) as T) : fallback;
}

function set(key: string, data: unknown) {
  localStorage.setItem(`margin-studio:${key}`, JSON.stringify(data));
}

const missing = (): never => {
  throw Error("此操作需要运行 Windows 桌面客户端。");
};

export const bridge = {
  drafts: () =>
    native
      ? call<Draft[]>("ListDrafts")
      : Promise.resolve(local<Draft[]>("drafts", [])),

  save: async (draft: Draft) => {
    if (native) return call<void>("SaveDraft", JSON.stringify(draft));
    const list = local<Draft[]>("drafts", []).filter((x) => x.id !== draft.id);
    set("drafts", [draft, ...list]);
    const histKey = `history:${draft.id}`;
    const hist = local<Draft[]>(histKey, []);
    if (!hist.length || JSON.stringify(hist[0]) !== JSON.stringify(draft)) {
      set(histKey, [draft, ...hist].slice(0, 40));
    }
  },

  deleteDraft: async (id: string) => {
    if (native) return call<void>("DeleteDraft", id);
    const list = local<Draft[]>("drafts", []).filter((x) => x.id !== id);
    set("drafts", list);
    localStorage.removeItem(`margin-studio:history:${id}`);
  },

  draftHistory: async (id: string): Promise<Draft[]> => {
    if (native) return call<Draft[]>("DraftHistory", id);
    return local<Draft[]>(`history:${id}`, []);
  },

  workspace: () =>
    native
      ? call<Workspace | null>("ReadWorkspace")
      : Promise.resolve(local<Workspace | null>("workspace", null)),

  saveWorkspace: async (workspace: Workspace) =>
    native
      ? call<void>("SaveWorkspace", JSON.stringify(workspace))
      : set("workspace", workspace),

  settings: () =>
    native
      ? call<Settings>("GetSettings")
      : Promise.resolve(
          local<Settings>("settings", {
            repo: "",
            productionUrl: "",
            apiRoot: "",
            model: "",
          }),
        ),

  saveSettings: async (settings: Settings, key = "", clear = false) =>
    native
      ? call<void>("SaveSettings", settings, key, clear)
      : set("settings", settings),

  generateCover: async (options: CoverOptions) =>
    native
      ? call<string>("StoreGeneratedCover", options)
      : coverDataUrl(generateCover(options)),

  coverPreset: async (id: string, browserImage: string) =>
    native ? call<string>("StoreCoverPreset", id) : browserImage,

  upload: async (file: File) => {
    const data = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(Error("读取图片失败"));
      r.readAsDataURL(file);
    });
    return native ? call<string>("StoreImage", data) : data;
  },

  syncSnapshot: async () =>
    native ? call<SyncSnapshot>("SyncSnapshot") : missing(),

  applySync: async (data: {
    revision: string;
    remote: string;
    workspace: Workspace;
    drafts: Draft[];
  }) => (native ? call<void>("ApplySync", JSON.stringify(data)) : missing()),

  site: async () => (native ? call<SiteState>("Site") : missing()),

  startPreview: async (req: BuildRequest) =>
    native ? call<string>("StartPreview", JSON.stringify(req)) : missing(),

  previewStatus: async (id: string, offset: number) =>
    native ? call<BuildStatus>("PreviewStatus", id, offset) : missing(),

  releases: async () => (native ? call<Release[]>("ListReleases") : []),

  createRelease: async (id: string) =>
    native ? call<Release>("CreateRelease", id) : missing(),

  refresh: async (id: string) =>
    native ? call<Release>("RefreshRelease", id) : missing(),

  merge: async (id: string, sha: string) =>
    native ? call<Release>("MergeRelease", id, sha) : missing(),

  open: async (url: string) => {
    if (native) {
      const { Browser } = await import("@wailsio/runtime");
      Browser.OpenURL(url);
    } else window.open(url, "_blank", "noopener,noreferrer");
  },

  onClose: async (fn: () => void) =>
    native
      ? (await import("@wailsio/runtime")).Events.On("studio:close-request", fn)
      : () => {},

  finishClose: () => call<void>("FinishClose"),
};
