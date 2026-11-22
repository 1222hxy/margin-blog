import { forwardRef, useImperativeHandle, useRef } from "react";
import type { DragEvent } from "react";
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
} from "@blocknote/core";
import type { PartialBlock } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import {
  createReactBlockSpec,
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
} from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import { Box, Sigma, Settings2 } from "lucide-react";
import katex from "katex";
import { bridge } from "./bridge";
import {
  packageValues,
  readValues,
  type JsonBlock,
  type LocalPackage,
} from "./domain";

const formula = createReactBlockSpec(
  { type: "formula", propSchema: { latex: { default: "" } }, content: "none" },
  {
    render: ({ block, editor }) => {
      let html = "";
      try {
        if (block.props.latex)
          html = katex.renderToString(block.props.latex, {
            displayMode: true,
            throwOnError: true,
            trust: false,
            output: "htmlAndMathml",
          });
      } catch {
        /* An unfinished expression is normal. */
      }
      return (
        <div className="formula-block" contentEditable={false}>
          <label>
            <Sigma size={15} /> LaTeX 公式
            <input
              aria-label="LaTeX 源码"
              placeholder="例如：E = mc^2"
              value={block.props.latex}
              onChange={(e) =>
                editor.updateBlock(block, { props: { latex: e.target.value } })
              }
            />
          </label>
          {html && (
            <div
              aria-label="公式预览"
              className="formula-output"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </div>
      );
    },
  },
);
const component = createReactBlockSpec(
  {
    type: "studioComponent",
    propSchema: {
      packageKey: { default: "" },
      title: { default: "" },
      labels: { default: "{}" },
      values: { default: "{}" },
    },
    content: "none",
  },
  {
    render: ({ block, editor }) => {
      const labels = readValues(block.props.labels);
      const values = readValues(block.props.values);
      return (
        <div className="component-block" contentEditable={false}>
          <div className="component-name">
            <Box size={15} />
            <strong>{block.props.title || "自定义组件"}</strong>
            <code>{block.props.packageKey}</code>
          </div>
          {Object.entries(labels).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                aria-label={label}
                value={values[key] ?? ""}
                onChange={(e) =>
                  editor.updateBlock(block, {
                    props: {
                      values: JSON.stringify({
                        ...values,
                        [key]: e.target.value,
                      }),
                    },
                  })
                }
              />
            </label>
          ))}
          <p>样式与交互在站点预览中显示</p>
        </div>
      );
    },
  },
);
const {
  audio: _audio,
  video: _video,
  file: _file,
  ...textSpecs
} = defaultBlockSpecs;
const schema = BlockNoteSchema.create({
  blockSpecs: {
    ...textSpecs,
    formula: formula(),
    studioComponent: component(),
  },
});
type EditorBlock = PartialBlock<
  typeof schema.blockSchema,
  typeof schema.inlineContentSchema,
  typeof schema.styleSchema
>;
export type EditorActions = {
  markdown: (blocks: JsonBlock[]) => string;
  insert: (pkg: LocalPackage) => void;
};
export const componentDragType = "application/x-margin-component";
const packageBlock = (pkg: LocalPackage): EditorBlock => ({
  type: "studioComponent",
  props: {
    packageKey: pkg.key,
    title: pkg.name,
    labels: JSON.stringify(
      Object.fromEntries((pkg.fields ?? []).map((f) => [f.key, f.label])),
    ),
    values: JSON.stringify(packageValues(pkg)),
  },
});
export const Editor = forwardRef<
  EditorActions,
  {
    blocks: JsonBlock[];
    packages: LocalPackage[];
    dark: boolean;
    onChange: (blocks: JsonBlock[]) => void;
    onError: (error: unknown) => void;
    onConfigure: () => void;
  }
>(function Editor(
  { blocks, packages, dark, onChange, onError, onConfigure },
  ref,
) {
  const latest = useRef(onError);
  latest.current = onError;
  const editor = useCreateBlockNote({
    schema,
    dictionary: zh,
    initialContent: blocks.length ? (blocks as EditorBlock[]) : undefined,
    uploadFile: async (file) => {
      try {
        return await bridge.upload(file);
      } catch (e) {
        latest.current(e);
        throw e;
      }
    },
    domAttributes: { editor: { "aria-label": "文章正文" } },
  });
  const insert = (pkg: LocalPackage) => {
    insertOrUpdateBlockForSlashMenu(editor, packageBlock(pkg));
    editor.focus();
  };
  useImperativeHandle(ref, () => ({
    markdown: (input) => editor.blocksToMarkdownLossy(input as EditorBlock[]),
    insert,
  }));
  function drop(e: DragEvent<HTMLDivElement>) {
    const key = e.dataTransfer.getData(componentDragType);
    if (!key) return;
    const pkg = packages.find((p) => p.key === key);
    if (!pkg) return;
    e.preventDefault();
    e.stopPropagation();
    const element = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-node-type='blockContainer'][data-id]",
    );
    const block = element?.dataset.id
      ? editor.getBlock(element.dataset.id)
      : undefined;
    if (block && element) {
      const rect = element.getBoundingClientRect();
      editor.insertBlocks(
        [packageBlock(pkg)],
        block,
        e.clientY < rect.top + rect.height / 2 ? "before" : "after",
      );
    } else insert(pkg);
  }
  return (
    <div
      className="editor-body"
      onDragOverCapture={(e) => {
        if (e.dataTransfer.types.includes(componentDragType)) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDropCapture={drop}
    >
      <BlockNoteView
        editor={editor}
        theme={dark ? "dark" : "light"}
        slashMenu={false}
        onChange={() => onChange(editor.document as JsonBlock[])}
      >
        <SuggestionMenuController
          triggerCharacter="/"
          getItems={async (query) =>
            filterSuggestionItems(
              [
                {
                  title: "文章配置",
                  subtext: "标签、地址、日期和发布属性（Markdown 文件头）",
                  aliases: [
                    "settings",
                    "metadata",
                    "tags",
                    "frontmatter",
                    "配置",
                    "标签",
                  ],
                  group: "博客",
                  icon: <Settings2 size={16} />,
                  onItemClick: onConfigure,
                },
                ...getDefaultReactSlashMenuItems(editor),
                {
                  title: "公式",
                  subtext: "插入 LaTeX 公式块",
                  aliases: ["math", "formula", "latex"],
                  group: "博客",
                  icon: <Sigma size={16} />,
                  onItemClick: () =>
                    insertOrUpdateBlockForSlashMenu(editor, {
                      type: "formula",
                    }),
                },
                ...packages.map((pkg) => ({
                  title: pkg.name,
                  aliases: [pkg.key],
                  group: "组件库",
                  icon: <Box size={16} />,
                  onItemClick: () => insert(pkg),
                })),
              ],
              query,
            )
          }
        />
      </BlockNoteView>
    </div>
  );
});
