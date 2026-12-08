# 页间 · MARGIN

一个内容优先的中文静态博客，使用 Astro、React 和 Tailwind CSS，部署配置面向 Cloudflare Workers Static Assets。

当前首页、分类列表和文章详情由 `src/studio-publication.json` 的站点映射生成，默认使用 `src/themes/openai/studio/` 模板。`/blog/` 只是重定向到 `/`，不是另一套博客首页。这里的 OpenAI 风格模板是非官方实现，不代表与 OpenAI 存在关联；本仓库不再提供 `theme:export` 命令，也不保证与第三方页面像素一致。

## 本地运行

使用 Node.js 24、Python 3.12（与 CI 一致）及字体构建依赖：

```sh
npm ci
pip install -r requirements-fonts.txt
npm run dev
```

打开 http://127.0.0.1:4321 。`npm run check` 检查类型；`npm run build` 生成 `dist/`；`npm run preview` 服务已有生产输出。开发与构建前都会生成 TSX 内容注册表和字体子集。

## 写作

文章放在 `src/content/posts/`，支持 `.md` 和 `.mdx`：

```yaml
---
title: 我的第一篇文章
description: 一句话摘要
date: 2026-10-28
tags: [技术, 随笔]
draft: false
---
```

文件名提供文章 slug；当前默认地址是 `/posts/{slug}/`，可在站点映射中调整。不要随意重命名已发布文章，否则已有链接可能失效。`cover` 可选，使用 `public/` 下的 `/image.svg` 等路径。图片 title 会成为说明文字，例如 `![描述](/image.svg "图片说明")`。

草稿不会进入发布页面、搜索、RSS 或站点地图，但公开 GitHub 仓库里的源文件仍然公开，切勿放入私人内容或凭据。支持 GFM、脚注和 KaTeX 数学公式 `$...$`、`$$...$$`；KaTeX 不是完整 TeX 编译器。MDX 可以导入 React 组件，以 `client:visible` 等指令激活交互。

项目放在 `src/content/projects/`，包含 title、description、tags，可选 url。

## 当前配置入口

本项目保留两套页面入口，**`BLOG_THEME` 不是整个站点的统一模板开关**：

| 范围 | 配置位置 | 当前行为 |
| --- | --- | --- |
| 首页、分类列表、文章地址及导航结构 | `src/studio-publication.json` 的 `siteMap.nodes` / `links` | `[...lab].astro` 调用 `studioSite()` 编译并生成页面 |
| 映射页面模板 | 同一 manifest 的 `defaults`、节点 `template`、`overrides` | 当前节点显式使用 `openai`；只改 defaults 不会覆盖显式节点模板 |
| 作者及共享元数据 | `src/config.ts` | 当前作者是占位值，请换成自己的信息；具体页面标题也取决于节点或文章数据 |
| Base 页面，如 `/projects/`、`/search/`、`/archive/` | `src/config.ts` 与 `src/layouts/Base.astro` | `BLOG_THEME` 控制 Base 样式，默认 `paper` |
| 正式域名、canonical、RSS、sitemap | 构建环境变量 `SITE_URL` | 默认值见 `astro.config.mjs` |

例如，在 `src/studio-publication.json` 中找到 `id: "math"` 的节点，把 `title` 改成 `"数学笔记"`，然后重新构建，即可修改该分类页及其生成导航的显示名称。若改节点 `path`，需同时考虑旧链接；不要用它覆盖 `src/pages/` 已存在的固定路由。当前映射和模板校验逻辑在 `shared/site-map.ts`、`shared/studio-routing.ts`。

自定义模板注册入口是 `src/studio-generated/templates/<key>/article.astro` 或 `list.astro`，接口见 `src/lib/studio-template-contract.ts`。新增模板需与 manifest 注册和节点配置一起修改并验证。`Page.astro` 没有匹配的自定义模板时使用内置 OpenAI 模板；旧文章 frontmatter 的 `template: standard / technical / journal` 并不会直接切换这条主站渲染链。

### Base 样式和字体

Base 支持 `paper / city / workspace / study / editorial / terminal`，通过 `BLOG_THEME` 选择，未知值阻止构建。颜色与布局样式在 `src/styles/`；历史设计说明在 `design-system/`。这些主题不是当前主站模板的六种替代版本。

Base 的正文、标题、代码字体由 `src/config.ts` 的 `site.fonts` 配置，当前为 MiSans、MiSans、Anthropic Mono；可选标识见 `src/lib/fonts.ts`。OpenAI 模板使用自己的 Shell 样式与 OpenAI Sans，不会因修改 Base 字体而全部切换。公式使用 KaTeX 字体。

`fonts:build` 扫描内容与界面字符，为 `assets/font-sources/` 的中文字体生成 WOFF2 子集。新增内容后需重新构建；缺失字形由系统字体回退。第三方字体的来源与许可边界见 [THIRD_PARTY.md](THIRD_PARTY.md)，不要把代码 MIT 许可当作字体使用授权。

### TSX 自定义文章

在 `src/content/tsx/` 创建同名的 `my-page.tsx` 和 `my-page.json`。前者默认导出 React 组件；后者提供标题、摘要、日期、标签、draft、searchText 和 headings，可参考 curve-lab 示例。首次 HTML 包含正文，进入视口时激活交互。

`searchText` 用于搜索和阅读时间估计；`headings` 使用 `{depth:2,slug:"section-id",text:"章节标题"}`，对应组件的 h2 id。不要再放 h1，外层模板已有文章标题。TSX 服务端渲染期间不能直接访问 window / document；浏览器 API 放在 useEffect 中。

开发中新增、删除文章或修改 draft 后重启开发服务器。草稿不注册进客户端代码；TSX slug 与 Markdown 不能重复。React island 内的交互由组件管理，不应被正文增强脚本重复修改。可复制代码组件见 `src/components/ArticleCode.tsx`。

## 检查与测试

首次运行浏览器测试前安装 Chromium：

```sh
npx playwright install chromium
npm run check
npm test
npm run test:content
node scripts/verify-site-map-build.mjs
npx wrangler deploy --dry-run
```

`npm test` 的 pretest 会先运行生产构建，再调用 `test:browser`。Playwright **始终启动生产 preview**，不复用已经运行的服务器；请先停止占用 4321 端口的 dev/preview。这样 `tests/audit.spec.ts` 从 `dist/` 收集的路由与被测页面来自同一次构建，而不是旧构建路由与开发页面的混合。

如果刚刚执行了 `npm run build` 且没有再改源文件，可以用 `npm run test:browser`（或追加 `-- --grep ...`）跳过重复构建。此命令要求现成且最新的 `dist/`，不是干净克隆的测试入口。CI 已先构建，故使用这条命令验收同一份输出。不要在测试运行期间修改或重建 `dist/`。

当前检查范围：
- 类型与内容检查，包含草稿隔离、搜索输出、数学、代码和 404。
- 站点映射集成测试在临时目录验证自定义路径、分类、MDX、RSS/search 与草稿排除，不修改工作目录。
- Playwright 检查主路由桌面/手机布局、搜索、亮暗模式、图片预览、无 JavaScript 阅读及 TSX 交互。
- `audit.spec.ts` 遍历生成的 `index.html` 做移动端可访问性、页面错误与内部链接检查，**排除 `/blog/` 重定向页**。

CI 在 Ubuntu、Node.js 24、Python 3.12 上执行上述流程，不是六种主题 × 三种文章布局的测试矩阵，也不证明 Windows 或线上 Cloudflare 部署已通过。失败时浏览器结果存放在 `test-results/`。

## Cloudflare 部署

1. 由站点所有者将 GitHub 仓库连接到 Cloudflare Workers & Pages，选择生产分支。
2. 构建环境需有 Node.js 24、Python 3 和 npm 依赖；字体依赖安装后执行构建：`pip install -r requirements-fonts.txt && npm run build`。
3. 设置 `SITE_URL=https://你的正式域名`；没有自定义域名时可用自己的 workers.dev 地址。不要把生产域名设为 localhost。
4. Worker 名称与 `wrangler.jsonc` 的 `name` 保持一致；部署命令 `npx wrangler deploy`，`assets.directory` 指向 `./dist`。
5. 发布后检查首页、文章、canonical、RSS、sitemap 和未知路径 404。自动部署行为由 Cloudflare 项目设置决定。

本地手动部署需要所有者授权：先 `npx wrangler login`，设置 `SITE_URL` 后执行 `npm run deploy`。PowerShell 设置示例：`$env:SITE_URL='https://你的域名'`。普通页面由静态资源服务，不需要 Worker 脚本。Cloudflare 账户、域名与部署凭据不应提交到仓库。

## 授权

代码采用 MIT，见 [LICENSE](LICENSE)。第三方字体、品牌及非原创资产不自动获得本项目的 MIT 授权；来源与已知许可信息见 [THIRD_PARTY.md](THIRD_PARTY.md)。复用者需自行确认适用许可。个人文章、摄影等内容可另行标明授权。
