# OpenAI Editorial Theme (`src/themes/openai/studio/`)

纯原生 Astro + CSS 实现的 OpenAI 官网设计系统博客主题。零 `_next` 运行时、零 React Flight 字节流篡改、零快照字符串替换。

## 设计与特性

- **精确设计系统（`studio/studio.css`）**：提炼自 OpenAI 官方亮/暗色板（纯白 `#ffffff` / 纯黑 `#000000` 画布、透明阶梯 `primary-100`~`primary-2`）、流式字阶（Fluid Type Scale `h1`–`h5`、`p1`、`p2`、`meta`、`nav-header`）与官方缓动曲线（`ease-curve-a/c/d`、`ease-primary`）。
- **精简自托管字体（`public/fonts/openai-sans/`）**：仅保留拉丁字符 10 个字重（Light–Bold 含斜体）与简体中文 `unicode-range` 按需分片，移除无关语种与旧抓站目录依赖。
- **动态外壳（`studio/Shell.astro`）**：固定顶栏自动同步 `src/studio-publication.json` 网站地图导航，支持 OpenAI 招牌的导航悬停淡化联动、下拉子菜单、移动端全屏抽屉、站内实时搜索弹窗（`⌘K` / `Ctrl+K`，对接 `/search.json`）、亮/暗主题切换与多栏页脚。
- **首页与 Newsroom 列表页（`studio/List.astro`）**：首页展示大幅 Featured 头条与侧栏精选、栏目直达条与最新文章流；栏目列表页支持真实节点标题与描述、即时标签筛选、排序切换及 **3 列 1:1 网格 / 经典列表**双视图切换；无自定义封面的文章自动生成确定性高质感抽象渐变封面。
- **文章阅读页（`studio/Article.astro`）**：居中 Hero、阅读时长与分享复制条、桌面左侧吸顶目录 + 滚动高亮、移动端折叠吸顶目录、精确 670px 正文栏（完整支持 MDX、KaTeX 公式、Shiki 双模式代码高亮 + 一键复制、图片灯箱）、大圆角 `#citations` 标签与作者块及 3 列「继续阅读」卡片。

## 预览与接入

- 在 Studio 网站地图或模板配置中将页面模板设为 `openai` 即可生效。
- 独立预览示例路由：
  - 首页与列表视图：`/themes/openai/`
  - 文章详情视图：`/themes/openai/example/`
