# 随心记包（@zjarlin/memory-ui）开发约束

本包是**功能包**：`shared/` + `backend/` + `frontend/`，页面目录 `frontend/views/memory`。
通用约束见仓库根与 `studio/AGENTS.md`，这里只记本包特有的判据。

## 分层

- 页面与对话框只能 import `@zjarlin/memory-ui/shared`（模型 + `MemoryService` 抽象）。
  HTTP 实现在 `shared/api.ts`（`exports['./di']`），**页面不得 import**，也不得自己发 fetch。
- `frontend/views/memory/` 是一个功能切片，`components/`、`dialogs/` 是兄弟切片：
  跨目录只能走 `../public` / `../components/public`（门禁按切片判直连）。
- 后端半边按 `controller / service / model` 分目录；`backend/store/` 每个资源一份 SQL。
  Controller 构造函数里给 `routeApp` 赋值，`@inject` 显式写。
- 分享页渲染器（HTML）在 `backend/store/share.ts`，页面不能 import 它 —— 前端那份
  `markdown.ts` 与它**语法集刻意一致**，改语法要两边一起改并补用例。

## 装载契约（热插拔）

- **运行期绑定只走 `frontend/cordis-plugin.ts`**（`exports['./cordis-plugin']`）。
  `shared/api.ts` **禁止**再出现 `@Single(MemoryService)` / `@inject(...)` —— `@Single` 是启动期
  全局清单，`InversifyUi` 建容器时无条件绑定，与市场状态无关；那样「卸载」只是卡片变回「安装」，
  页面照旧能开。绑定写成 `apply(ctx) { ctx.di.bindInstance(MemoryService, impl) }`，随安装 Fiber 回收。
- `inject: ['di', 'host:request']`：请求端口没就绪就抛错，别绑半成品实现。
- `pages: ['memory/index']` 是页面归属的**唯一**判据，必须与 `index.vue` 的 `v-meta` component 一致；
  少了它卸载后侧栏入口残留、点进去白屏（服务取不到）。
- 判据测试 `tests/market-entry.test.ts`：未装解析不到 / 装上唯一实现 / 卸载解绑 / 重复装卸无残留。
  改了装载方式就改它，别只改文档。

## 三条不能省的语义

1. **原文只存密文**：`memory_sources.ciphertext` / `memory_attachments.ciphertext` /
   `memory_secrets.ciphertext` 一律经 `backend/cipher.ts`（`NOTE_VAULT_KEY` 派生）。
   `NOTE_VAULT_KEY` 缺失或变更 = 已存数据不可读，不做任何「明文兜底」。
2. **请求幂等**：`UNIQUE(space_id, created_by, request_id)`；同一请求 ID 再来时先解密原文比对，
   一样回原来源，不一样 400。改收件流程不要绕过这条唯一索引。
3. **删除是软删**：来源行保留（`status='deleted'` + 空密文），节点正文清空、标题改「已删除来源」、
   秘密与修订删除、任务取消。旧链接与旧任务租约都不能恢复内容。

## 安全边界

- 正文里的 `[[secret:<32 hex>]]` 是**内码**，不是给用户看的：列表预览、详情、分享页都必须
  折成 `［保密字段］`。新增展示面时先问「这里会不会把内码或明文露出去」。
- Markdown 渲染一律「先 HTML 转义、再套白名单标签」，链接只放行 `http/https/mailto`；
  不支持原始 HTML 与图片语法（图片走加密附件）。
- 分享页是匿名入口：CSP `default-src 'none'`，图片只允许 `data:`，不渲染脚本。
  **状态码恒 200** —— `rawResponse` 端点里的 404 会被平台当成「路径没匹配到」换成 JSON 信封。
- SSH 的 `deviceId` 是必填 UUID（与旧插件同一条校验）；设备通道未接入时
  `devices` / `import` 回 `SSH_CHANNEL_MISSING`，`apply` / `verify` 只回提示不写设备。

## URL 契约

`frontend/views/memory/query.ts` 是唯一真源：`tab / space / q / status / offset / note / node`。
- 默认值省略；非法值回落默认；只动本模块拥有的键，宿主其它 query 原样保留。
- 页面开了 `keepAlive`，同一文档内的 hash 导航不会重挂组件 —— 规范化必须挂在 `route.query`
  的 watch 上（`normalize()`），不能只在 `onMounted` 跑一次。
- 状态下拉的「不过滤」在 URL 里是**没有 `status`**；Element Plus 把空串当「没选」，所以
  控件上用非空标记 `all`，`changeStatus()` 再翻回 `undefined`。

## 测试

`tests/` 同时放后端 store / service 与页面纯函数的单元测试
（`bun test packages/biz/memory/tests`，失败数据用内存 SQLite）。

- `tests/query.test.ts` 钉 URL 契约与展示格式化：`parseQuery` / `serializeQuery` /
  `mergeQuery`（任意输入的形状）、`publicPreview` 与字素簇截断、`shareUrl`。
  这几条是页面**唯一真源**，改它们等于改所有链接的行为。
- `markdown.ts` / `graph-layout.ts` 仍在浏览器验收里覆盖（渲染与布局要看真 DOM）。
- 新增页面行为优先补浏览器用例并把截图放进 `frontend/views/memory/docs/`。

## 验收脚本

- `docs/router-selftest.mjs`：52 条端点逐条用**坏输入**敲门，判据是「404 没挂 / 5xx / 503 假存储」
  三者皆非。新增或改动端点时同步补一行；它看不见「路由表建了没挂到链上」以外的缺陷。
- `docs/memory-workspace.e2e.mjs`：真实浏览器验收，需要后端 48080 + 前端 5174 + 演示数据。
  两个脚本都不是单测（文件名不以 `.test.` / `.spec.` 结尾），不会被 `bun test` 捞走。
- **请求体形状**：新增端点必须走 `BODY_NORMALIZERS`（controller 内），并遵守一条判据 ——
  非法值原样交给 store 的校验函数，**不得静默折叠成默认值**（否则「参数写错」会变成
  「悄悄成功」）。若确属边界变化，在 `tests/errors.test.ts` 补一条 `inStore` 分档用例。
- `inStore` 只认**真数据库故障**（`DatabaseUnavailableError` / `DatabaseAuthError` / 驱动码）。
  程序缺陷（`TypeError` / `RangeError`）必须冒成 500，不要为了「更友好」把它翻成 503。

## 与旧插件对齐的判据

业务文案是协议（旧前端与文档按句子提示），改动前先对照
`aio-plugin-agent-memory/backend/src/service/*.rs`：

- 旧插件用 `Json<T>` 接收：字段缺失 / 类型不符 → **422 在进业务前**拒绝，业务里永远拿得到形状。
  本仓没有那一层，所以 `BODY_NORMALIZERS` 承担「形状收口」，文案仍交给 store 校验函数。
- 校验顺序也是语义：`spaces::add_member` 先 `require_space` → `validate_member`（个人空间 /
  改自己 / 成员长度）→ 再写库。顺序换了，错误文案就会指向错误原因
  （实测：改自己被报成「空间必须保留至少一位管理者」）。
- **不要**为「更友好」而放宽：`nodes::delete` 不清理 `[[双向链接]]` 的提及边、`ssh::import`
  只校验 UUID 后回未接线提示 —— 这些是旧行为，不是缺陷。
