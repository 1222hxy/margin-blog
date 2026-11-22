# MARGIN Studio

Windows 本地博客工作台。Wails + Go + SQLite，前端是 Vite、React、TypeScript、Tailwind CSS 和 BlockNote shadcn。没有 Next.js、Docker 或本地数据库服务。

## 先开始写作

- 直接打开 `artifacts/MARGIN-Studio.exe`（需要 Windows WebView2 Runtime）。从源码重建：在仓库根运行 `powershell -ExecutionPolicy Bypass -File studio/build.ps1`。构建工具需要 Node.js 24、Go 1.26 和可下载仓库依赖的网络。构建脚本不启动应用。
- 不接 GitHub 或模型也可以写作。左侧新建草稿；在正文中使用 BlockNote 的 `/`、选区菜单和块拖拽。可在文章属性里填写 URL slug、摘要、日期、栏目、标签和封面。双栏变窄后，侧栏与助手通过顶部按钮打开。
- 文章属性的「封面图」提供渐变封面生成器：输入种子或点击「换一张」，种子唯一决定色彩、形状、模糊和颗粒，实时预览后「应用到文章」。支持下载 SVG，重开草稿会从生成封面恢复参数；也可以上传 PNG、JPEG、WebP 或 GIF。封面跟随草稿保存，只有被引用的图片会进入预览和发布包。
- SQLite 文件和图片默认在 `%APPDATA%\MARGIN Studio`，可通过 `MARGIN_STUDIO_HOME` 指向另外的目录。备份时先关闭应用，然后复制整个目录。草稿保存 BlockNote 块和最近 40 个修订；Markdown/MDX 只是发布产物，不会反向覆盖编辑原稿。首期不把已有文章批量导入为可编辑草稿。
- 助手配置的是兼容 `/chat/completions` 的模型 API：填基址（例如兼容服务的 `https://…/v1`）、模型 ID 和 Key，Key 只存 Windows 凭据管理器。向模型发送的是助手输入框里的指令，不会自动附加整篇文章。生成后选择「插入」或「应用」，不会自动改正文或推送。组件在组件库复用，文本字段按文章实例保存；组件和 Astro 模板按版本注册。

## 接入现有 Astro 博客

在应用设置中填本机博客仓库的绝对路径（本工作区为 `D:\myblog`），以及根路径上的生产站点 HTTPS 地址。站点预览需要 PATH 中的 `git`、Node.js / npm、Python；在供应用使用的 Python 环境安装 `python -m pip install -r requirements-fonts.txt`。Windows 若有多个 Python，请确认仓库的构建脚本能找到对应可执行文件。

**预览读取所选仓库的已提交 `HEAD`，不读取未提交的工作区。** 因此这次新增的 Astro 路由、模板契约和发布配置需要先作为常规代码提交纳入基线；若要创建发布 PR，该基线还必须与 GitHub `main` 一致。可以在单独的克隆中使用，避免把工作区现有的其他修改混入。不需要提前提交 SQLite、草稿或私人 Agent 输入。

本机如果在设置里看到 `D:\myblog\artifacts\studio-blog`，这是单独配置好的本地预览仓库，包含 Studio 接入提交，不读取原工作区的未提交内容。不要删除它，除非已经把设置切换到了另一个已接入的仓库。这份本地预览配置不会自动推送到 GitHub。

站点页管理 `/posts/` 和 `/posts/{slug}/`。继承顺序是：单页覆盖 → 原有文章显式版式（兼容旧文章）→ 栏目默认 → 站点按页面类型的默认 → 内置。清除当前范围规则会恢复继承。模板只负责文章页结构或列表结构，外层站点布局、文章地址和 SEO 由现有 Astro 代码负责。`/notes/`、`/products/` 与 YhkLab 专用页面不迁移。

**文章详情默认使用「YhkLab 阅读」**，直接使用 `/notes/reading-a-graph/` 的 `ReadingPage` 和原版页面外壳（顶部导航、下拉、搜索、移动端菜单、页脚、标题区和目录），只把正文换为 Astro/MDX，并保留组件的 hydration 资源。`/posts/` 列表页与已有显式版式不受影响；要切回默认模板，请在「站点 → 模板库」选择「YhkLab 阅读 · 文章详情」。

在「站点 → 模板库」里可以把 **OpenAI 风格**同时设为列表页和文章页的站点默认，也可以在对应路由的模板选择框做单页覆盖。它复用仓库中的 OpenAI 文章 Hero、样式和字体，不运行参考页的 Next.js / Flight 客户端；文章正文仍是原来的 Astro/MDX 插槽，原有 React 组件、公式、目录和 canonical 保留。点「查看模板匹配顺序」可确认实际命中了哪一条。旧文 frontmatter 中的显式模板视为原有单页设置，需要覆盖旧文时选「单页覆盖」。

点「预览站点」后，应用复制已提交基线和本次变更，在自己的临时目录执行原有 `npm run build`。首次预览、依赖锁定文件或 Node/npm 变更、缓存不可用时才执行 `npm ci`；其他预览复用 Studio 的本地依赖，不读取或修改博客工作区的 `node_modules`。Astro 和 Vite 的构建缓存不会随依赖复用。构建过程中，底部「构建输出」实时显示依赖安装和 Astro 的标准输出、错误输出；收起后可从顶栏再次打开。未修改规则也可以预览现有页面，这种只读预览不会创建发布候选。通过后用默认浏览器打开绑定 `127.0.0.1` 的 Astro 成品，关闭应用后预览地址失效。该目录不是沙盒：生成代码有当前 Windows 用户的权限。只构建信任的仓库、代码和模型输出，不把预览地址分享给别人。模型 Key 不作为构建环境变量注入。公开的发布候选只包含本次文章、所引用的图片和版本化组件、选择发布的模板规则及发布标记。

## 接通 GitHub / Cloudflare

1. 在本机运行 `gh auth login`，准备可创建分支和 PR 的 GitHub 登录，以及可推送到该仓库 `origin` 的 Git HTTPS/SSH 凭据。为 Git 配置 `user.name` / `user.email`。当前发布目标是 GitHub 仓库的 `main`，需允许 squash merge。
2. 在 GitHub 配置 `main` 分支规则，要求 `Check` 工作流的 `build` 检查通过，并要求发布分支与 `main` 保持最新。给应用使用的账户取消对这条规则的绕过权限。该规则是合并瞬间的服务端保护；应用也会独立核对预览基线、PR head SHA 和检查。
3. 如果选择仓库中的 `Studio deployment` 工作流，在 GitHub 建立 `production` Environment，限制为 `main`，设置 `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN` 环境密钥，在仓库 Actions variables 设置 `STUDIO_DEPLOY_ENABLED=true` 和生产 `SITE_URL`。此工作流向现有 `margin-blog` Worker 发布预构建的 Static Assets；如果该 Worker 也启用了 Cloudflare 的 Git 自动部署，切换成这条工作流时停用旧触发器，避免部署两次。新的流程在没有部署密钥的 job 构建，仅部署 job 能读取 Cloudflare 密钥。
4. 在应用预览并核对文件，再点「创建发布 PR」。仓库公开时，**PR 与分支一创建就公开**，不是等到合并。进入「发布记录」刷新进度；当前提交的检查通过且可合并时才显示可用的「确认合并并发布」。部署后再次刷新，应用要在生产站点看到匹配的发布版本标记和页面，才显示线上地址。发布完成后同步本地的 `main` 并在 App 重新读取站点，再开始下一次发布。应用不主动修改或拉取当前工作区。

## 代码检查

```powershell
cd studio/frontend
npm ci
npm test
npm run build
cd ..
go test ./...
```

第一次使用建议自行验证 Windows 中文输入法、图片粘贴、块拖动与撤销、窄窗抽屉，以及正式发布前的 GitHub 和 Cloudflare 设置。源码构建与代码检查不会打开桌面应用，也不会创建 PR 或上线。
