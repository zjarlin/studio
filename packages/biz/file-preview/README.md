# 万能文件预览（`@zjarlin/file-preview-ui`）

把 `aio` 仓库里的 `aio-plugin-preview`（Rust/axum 插件 + 12 个原生 JS 渲染器）搬进 Studio：
**11 个渲染器、117 个扩展名**在浏览器内解析，一个 Vue 工作台 + 6 条后端端点 + 一张历史表。

旧实现的两块东西被拆开搬：

| 旧插件 | 本包 |
| --- | --- |
| `src/formats.rs`（格式事实来源，`/api/formats`） | `shared/models.ts` 的 `PREVIEW_FORMATS` + `/admin-api/file-preview/formats` |
| `src/main.rs` 的历史端点 + `preview_history` 表 | `/admin-api/file-preview/history*` + `file_preview_history` |
| `frontend/src/main.js` + `viewers/*.js` | `frontend/views/file-preview/` + `frontend/viewers/*.ts` |
| 宿主 iframe 嵌入协议（`__aio_embed=1` + postMessage） | **未迁移**，见下节 |

## 为什么历史里存的是字节，不是路径

预览器要能重开「昨天看的那份」，而源文件可能**在对象存储里已经过期**，或者用户**根本
没有该文件的读权限**。存一份 ≤ 4 MiB 的副本，让「重新打开」与「有没有权限读源站」彻底解耦。

代价是副本会涨，所以有三条上限（与旧插件逐字相同）：

| 上限 | 值 | 落点 |
| --- | --- | --- |
| 单文件 | 4 MiB | `service.save()` 两条判据（base64 长度反推 + 真解码）+ 库 `CHECK` |
| 单用户条数 | 100 条 | 写事务里按 `opened_at` 裁掉超额 |
| 单用户总量 | 256 MiB | 写事务里按 `SUM(octet_length(content))` 裁掉最旧的 |
| 保留期 | 30 天 | 读/写两侧都判，读侧也生效（不止清理任务） |

「同一个人重复打开同一份文件」只更新 `opened_at`，不增行：主键是
`(tenant_id, user_id, sha256(name \0 content))` 的十六进制。

## 身份与隔离

租户与用户**只从宿主上下文取**（`visitTenantIdOf` / `userIdOf`）。请求体里就算带了
`tenantId` / `userId` 也一律忽略 —— 旧插件就是「host 注入，浏览器不能指定」，少了这条，
一个用户能拿别人 id 的请求读别人的历史。跨用户 / 跨租户读同一个 `id` 在用例里都断言为 404 语义。

## 架构

```
浏览器 /#/infra/file-preview
  ├─ 左：本次打开（内存 File）+ 最近打开（服务端副本）
  ├─ 中：ViewerStage → registry.ts → 11 个懒加载渲染器
  └─ 右/下：名称、大小、渲染器、解析信息（页数 / 实体数 / 三角面…）
        │
        ▼  /admin-api/file-preview/**
   Elysia + Cordis（`FilePreviewController`，`@Single(ApiController)`）
        │
        ▼
   file_preview_history（PG: BYTEA/TIMESTAMPTZ，SQLite: BLOB/TEXT ISO-8601）
```

渲染全部在浏览器里：**没有转换服务、不上传第三方**。WASM 与 worker 用 Vite 的 `?url`
定位（build 后带内容哈希），不靠构建脚本往 `public/` 复制 —— 旧插件那样复制，页面挂到
别的子路径下就会 404。

### 渲染器与解析路径

| 渲染器 | 解析方式 | 扩展名 |
| --- | --- | --- |
| `image` | `<img>` + `blob:` | png jpg gif webp bmp svg avif ico tif… |
| `pdf` | pdfjs 6（`canvas` + `loadingTask.destroy()`） | pdf |
| `video` / `audio` | 浏览器原生解码 | mp4 webm mov / mp3 wav flac… |
| `text` | 文本 + Highlight.js 按需加载语言 | 80+ 个代码扩展名 |
| `markdown` | marked + DOMPurify（先净化再插 DOM） | md markdown mdx |
| `docx` | docx-preview | docx |
| `xlsx` | SheetJS + `spreadsheet-layout.ts`（字体/填充/边框/对齐/行高列宽/打印区域/网格线） | xlsx xls xlsm ods |
| `dwg` | libredwg WASM（DWG）/ `dxf-parser`（DXF）→ 同一套 SVG 渲染 | dwg dxf |
| `model` | OpenCascade WASM（step/stp/iges/igs/brep）+ Three.js 11 个加载器 | glb gltf obj stl ply fbx dae 3mf vtk pcd xyz |
| `archive` | JSZip 只列目录（前 5000 项） | zip tar gz tgz bz2 xz 7z rar |
| `download` | 兜底：不给内嵌、给下载 | 未识别 |

`registry.ts` 用 `Record<Renderer, …>` 声明，**新增渲染器时类型会点名**，而不是等用户
打开某个扩展名才发现白屏。

DXF 的覆盖面小于 DWG：`dxf-parser` 不实现 `HATCH`、`WIPEOUT`、`XLINE`、`RAY`、`MLINE`，
这些实体不会画出来。DXF 又比 DWG 的解析**更稳**（纯文本、不进 WASM），所以两条路径各自兜底。

## 嵌入模式：明确未迁移

旧插件有第三种用法：被 `aio-plugin-file` 的文件列表页用 `<iframe>` 挂进右侧预览区，
靠 `__aio_embed=1` + `postMessage` 交接字节（协议常量在
`aio-plugin-preview/frontend/src/embed.js`）。

**本包没有搬它**，原因不是漏了：

- 那套协议的另一半在 **AIO 宿主**：原生页面（Dioxus）挂运行时插件 iframe、把已鉴权的
  字节递进去，是 `aio-platform` 的契约；Studio 没有「原生页面挂运行时前端」这层等价物。
- 只搬 iframe 侧等于造一个没人调用的协议；要搬就得先在 Studio 里做出**第二个**宿主契约，
  那是另一个功能（要单独立规格、单独验收），不是这次的语言迁移。

所以本包只提供「站内页面 + 站内路由」一种用法。将来 Studio 有了等价挂载契约，再把
`embed` 那半边按同一份协议常量接回来。

## 页面

唯一页面锚点 `frontend/views/file-preview/index.vue`，菜单组件键 `file-preview/index`，
`v-meta="{ parentName: '基础设施', name: '文件预览' }"` → 真实地址 **`/#/infra/file-preview`**
（直达 `/#/file-preview` 会被兜底路由踢回 `#/home`：路径由父目录拼出来）。

已提交状态落 URL：`?h=<historyId>` 表示「正在看哪条历史」，刷新 / 复制链接回到同一份。
**本地刚打开的文件不落 URL** —— 它的字节只在内存里，落进去等于产出一条骗人的地址。

| 交互 | 行为 |
| --- | --- |
| 拖拽（整个窗口都算投放区） / 选择 / 筛选 | 立即预览，≤ 4 MiB 自动写入历史 |
| 超 4 MiB | 正常预览，只提示「未写入历史」 |
| 历史条目 | 点击从服务端取回字节重开（`?h=` 同步） |
| 单条删除 / 清空 | 二次确认；`?h=` 指向被删项时一起撤掉 |
| 渲染器失败 | 舞台显示错误 + 保留下载入口，不白屏 |

## 市场条目与热插拔

`frontend/cordis-plugin.ts` 注册 `file-preview/workspace`（`defaultEnabled: true`、
`builtIn: false`），`pages: ['file-preview/index']`。

它同时是前端服务的**唯一**安装点：装 = `ctx.di.bindInstance(FilePreviewService, …)` 绑在
本次安装的 Fiber 上，卸 = 随 Fiber 解绑 + 页面路由一起撤掉。

`shared/api.ts` 里**刻意不写** `@Single(FilePreviewService)`：那是启动期全局清单，容器建时
无条件绑进去，卸载只会让卡片变回「安装」、页面照旧能开（本仓实测过）。另外 `./di` 出口被
两端共用，前端装饰器元数据在后端 tsconfig 下不可见，会直接报「构造函数缺注入元数据」。

后端 Controller 不受市场开关影响（属宿主装配层），与随心记 / 隧道门户一致。

卸载的语义是 **`enabled:false` 落库，不是删行**：删行会让它在下次启动被 `installBuiltIns()`
当成「没被关过」又装回来。

## 目录

```
pages.ts                                  页面入口（import.meta.glob('./frontend/views/**')）
shared/models.ts                          格式表 + 渲染器联合类型 + 三条上限（格式的唯一起源）
shared/detect.ts                          文件名 → 渲染器的唯判据（前后端同 import）
shared/service.ts / api.ts                服务抽象 / HTTP 实现（绑定动作不在这里）
backend/controller/                       /file-preview 的 6 条端点
backend/service/                          preview-service（校验 + 事务边界）/ errors
backend/store/history-store.ts            手写 SQL（PG `$N` / SQLite `?N`，两种方言一份）
frontend/cordis-plugin.ts                 市场条目 + FilePreviewService 唯一安装点
frontend/viewers/*.ts                     11 个渲染器 + registry + contract
frontend/views/file-preview/index.vue     工作台
frontend/views/file-preview/components/ViewerStage.vue   薄 Vue 壳（ticket 竞态 + 失败兜底）
tests/                                    detect / history-store / route / market-entry / cad-render
docs/workspace.e2e.mjs                    工作台浏览器验收（本机 dev 与生产同一份脚本）
docs/formats.e2e.mjs                      格式矩阵验收（PDF/XLSX/ZIP/DXF/STL）
docs/hotplug.e2e.mjs                      市场卸载 → 入口与路由消失 → 装回
docs/shots/                               验收截图
scripts/make-samples.mjs                  生成 5 份最小合法样张（不把二进制塞进仓库）
```

## 为什么手写 SQL 而不是 ts-grm 模型

这个表的读写全落在一条显式语句上：`ON CONFLICT … DO UPDATE` 幂等写入、
`SUM(octet_length(content))` 聚合、窗口函数按最近打开裁超额。「单用户不超 256 MiB」
需要**原子性**（并发两次保存不能都通过检查），模型端口只能表达成「查回来在内存里算」。
与 `memory` 包同一口径：纯函数集合 `(ctx, session, …)`，事务边界由 service 持有。

## 迁移

`backend-ts/migrations/host/{postgres,sqlite}/V20270116_100000__file_preview.sql`，
表 `file_preview_history`（不是旧插件的 `preview_history`：本仓有 `system_file*`，裸
`preview_history` 读起来像平台表）。两端方言差异只有三处：`BYTEA→BLOB`、
`TIMESTAMPTZ→TEXT(ISO-8601)`、SQLite 侧 30 天边界由应用层算好传参（不在 SQL 里做日期运算）。

## 验收记录（2026-12-06，真实输出）

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 包单测 | `bun test studio/packages/biz/file-preview/tests` | **50 pass / 0 fail**（479 expect，5 文件） |
| 包类型检查 | `bunx tsc -p studio/packages/biz/file-preview/tsconfig.json` | 0 行输出 |
| 宿主前端类型 | `bun run --cwd ui typecheck` | 通过 |
| 页面目录 | `bun run --cwd ui verify:page-catalog` | 通过（`component=file-preview/index`，3 个按钮权限项） |
| 控制器清单 | `bun run --cwd backend-ts bundle:controllers` | 22 个包，含 `@zjarlin/file-preview-ui/controllers` |
| 前端构建 | `bun run --cwd ui build` | 通过（17s），产物含 libredwg 11.3 MB / occt 7.6 MB / pdf worker |
| 后端单机编译 | `bun run --cwd backend-ts build:standalone --target=bun-linux-x64` | 通过，98 MB ELF |
| 宿主后端全测 | `bun run --cwd backend-ts test` | **730 pass / 0 fail**（53 文件，11054 expect；含迁移链 472 PG / 154 SQLite、控制器清单 56 类） |
| 宿主后端类型 | `bun run --cwd backend-ts typecheck` | exit 0 |
| 全局门禁 | `bun run check:agents` / `check:single-instance` / `check:typescript` / `check:bun-only` / `check:root-clean` | 全绿 |
| 本地浏览器（工作台） | `docs/workspace.e2e.mjs`（dev 5175 + 48080） | `failures []` / `consoleErrors []` |
| 本地浏览器（格式矩阵） | `docs/formats.e2e.mjs` | PDF canvas 1 / XLSX 9 格 / ZIP 4 行 / DXF SVG 1（实体 3、图层 3）/ STL canvas 1，`failures []` |
| 生产浏览器（工作台） | `BASE=https://aio-studio.lyokm.cn … docs/workspace.e2e.mjs`（`zjarlin`） | `failures []`，`/#/infra/file-preview`，历史重开写 `?h=` |
| 生产浏览器（格式矩阵） | 同上 `docs/formats.e2e.mjs` | 五种渲染器全出产物，`failures []`，`consoleErrors []` |
| 生产热插拔 | `docs/hotplug.e2e.mjs` | 卸载后入口消失、直达被踢回 `#/home`；装回后入口与页面恢复，`failures []` |

生产部署与发行号见
[`docs/operations-aio-studio-prod-182-20261206.md`](../../../../docs/operations-aio-studio-prod-182-20261206.md) §8。

### 截图（Chromium 157 headless，同一份 `docs/*.e2e.mjs`）

`00`、`06`–`10`、`prod-*` 取自生产 182（`https://aio-studio.lyokm.cn`，`zjarlin`）；
`01`–`05` 取自本机 dev（vite 5175 + 后端 48080 + 真实 PG 库），脚本与断言完全相同。

| | |
| --- | --- |
| ![空态](docs/shots/00-empty.png) 空态与「支持 11 类格式」 | ![文本](docs/shots/01-workspace-text.png) 文本 + 本次打开 + 最近打开 |
| ![Markdown](docs/shots/02-markdown.png) Markdown | ![图片](docs/shots/03-image.png) 图片 |
| ![下载兜底](docs/shots/04-download-fallback.png) 未知扩展名 → 下载兜底 | ![历史重开](docs/shots/05-history-reopen.png) 历史重开（`?h=`） |
| ![PDF](docs/shots/06-pdf.png) PDF（pdfjs） | ![表格](docs/shots/07-xlsx.png) XLSX（SheetJS + 版式） |
| ![压缩包](docs/shots/08-zip.png) ZIP 目录 | ![DXF](docs/shots/09-dxf.png) DXF（实体 3 / 图层 3） |
| ![STL](docs/shots/10-stl.png) STL（three.js） | ![卸载](docs/shots/prod-01-uninstalled.png) 生产：卸载后入口消失 |

### 本轮修掉的三个真实缺陷

| 缺陷 | 症状 | 修法 |
| --- | --- | --- |
| `dwg-render.ts` 只对 `arcPath` 翻了 y | 包围盒按数学坐标（y 向上）算，但 line/circle/polyline/text 把数学 y 直接写进属性 → 图形全落在 viewBox 外，屏幕上只剩工具条 | 新增 `sy()` / `sax()` 在 `draw()` 输出层统一翻；bulge 与 ellipse/text 角度取负 |
| `dxf.ts` 只读 `TABLES/LAYER` 声明 | 很多导出器不写这张表 → 页面报「图层 0 个」，图层开关失效 | 再扫实体上的 `layer` 名补全 |
| `ViewerStage.vue` 的 `watch` 每次父组件重渲染都造新数组 | 渲染器画完就被清空重画，截图里永远「正在解析…」 | 改成多源 getter 数组 + `flush: 'post'`，逐项 `Object.is`；`.viewer-stage__host` 加 `height:100%`（否则 CAD/3D 在 flex + `min-height:0` 下被压成 0 高） |

另外两处是移植期的兼容修正：pdfjs 6 移除了 `isEvalSupported` 与 `PDFDocumentProxy.destroy()`
（改 `loadingTask.destroy()`，并对 `bytes.slice()` 防止 TypedArray 被转移）；TS 6 的
`Uint8Array<ArrayBufferLike>` 不能直接当 `BlobPart`（`contract.ts` 的 `blobOf()` 统一转）。
