import { useEffect, useMemo, useState } from "react";
import { bridge } from "./bridge";
import {
  generateCover,
  coverDataUrl,
  defaultCoverOptions,
  type CoverOptions,
} from "./cover-generator";

type Props = {
  cover: string;
  apply: (load: () => Promise<string>) => void;
  clear: () => void;
};

export function ArticleCoverField({ cover, apply, clear }: Props) {
  const [options, setOptions] = useState<CoverOptions>(defaultCoverOptions);
  const svg = useMemo(() => generateCover(options), [options]);
  const image = useMemo(() => coverDataUrl(svg), [svg]);
  const patch = (part: Partial<CoverOptions>) =>
    setOptions((o) => ({ ...o, ...part, version: 3 }));
  useEffect(() => {
    if (!cover) return;
    const controller = new AbortController();
    void fetch(cover, { signal: controller.signal })
      .then((r) => r.text())
      .then((text) => {
        const match = text.match(/<desc>studio-gradient-v([23]):(\d+)<\/desc>/);
        if (!match || controller.signal.aborted) return;
        const next: CoverOptions = {
          seed: Number(match[2]),
          version: match[1] === "2" ? 2 : 3,
        };
        generateCover(next);
        setOptions(next);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [cover]);
  return (
    <fieldset className="cover-field">
      <legend>封面图</legend>
      {cover && (
        <div className="cover-current">
          <img src={cover} alt="已选封面预览" />
          <div>
            <span>当前封面</span>
            <button type="button" className="button outline" onClick={clear}>
              移除封面
            </button>
          </div>
        </div>
      )}
      <details className="cover-generator" open>
        <summary>渐变封面生成器</summary>
        <img
          className="cover-generated-preview"
          src={image}
          width="1080"
          height="1080"
          alt="生成中的渐变封面"
        />
        <p className="cover-hint">
          种子决定色彩、形状和质感；相同种子生成相同封面。
        </p>
        <div className="cover-seed">
          <label>
            随机种子
            <input
              type="number"
              min="0"
              max="2147483647"
              step="1"
              value={options.seed}
              onChange={(e) => {
                const seed = e.currentTarget.valueAsNumber;
                if (Number.isInteger(seed) && seed >= 0 && seed <= 2147483647)
                  patch({ seed });
              }}
            />
          </label>
          <button
            type="button"
            className="button outline"
            onClick={() =>
              patch({
                seed:
                  (options.seed +
                    1 +
                    (crypto.getRandomValues(new Uint32Array(1))[0] %
                      2147483647)) %
                  2147483648,
              })
            }
          >
            换一张
          </button>
        </div>
        <div className="cover-generator-actions">
          <button
            type="button"
            className="button primary"
            onClick={() => apply(() => bridge.generateCover(options))}
          >
            应用到文章
          </button>
          <a
            className="button outline"
            href={image}
            download={`gradient-${options.seed}.svg`}
          >
            下载 SVG
          </a>
        </div>
      </details>
      <label>
        上传图片
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) apply(() => bridge.upload(file));
          }}
        />
      </label>
    </fieldset>
  );
}
