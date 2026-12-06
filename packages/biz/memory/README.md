# 随心记功能包（@zjarlin/memory-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/memory-ui": "workspace:*"`，加密笔记 / 知识资料收件、团队空间、
知识图谱与 Wiki、秘密字段授权、SSH 主机元数据与分享外链就同时到位。

旧实现是 `aio` 仓库里的独立 Rust 插件（`aio-plugin-agent-memory`，自带 axum 服务与
`plugin_memory_*` 表）。本包把它的**业务语义逐条照搬**到本仓的三层功能包布局里：

| 旧插件 | 本包 |
| --- | --- |
| axum 服务 + `plugin_memory_*` 表 | Elysia 路由挂在 `/admin-api/memory`，表名统一 `memory_*` |
| `frontend/` 的 topcoat 服务端渲染页面 | `frontend/views/memory/` 的 Vue 单页工作台 |
| 独立公开基址 `/s/<token>` | 站内路径 `/admin-api/memory/share/<token>`（匿名、HTML） |
| Rust `graph_layout.rs` | `frontend/views/memory/graph-layout.ts`（同一套确定性力导向） |

## 页面

唯一的页面锚点是 `frontend/views/memory/index.vue`，菜单组件键 `memory/index`，
挂在「知识工具」目录下（`v-meta="{ parentName: '知识工具', name: '随心记' }"`）。
页签顺序沿用旧插件：**随心记 / Wiki / 图谱 / 来源 / 凭据 / SSH / 待整理**。

已提交状态全部由 URL 承担，刷新 / 复制链接 / 前进后退恢复同一份视图：

| 参数 | 含义 | 默认 | 合法值 |
| --- | --- | --- | --- |
| `tab` | 页签 | `notes` | `notes` `wiki` `graph` `sources` `credentials` `ssh` `pending` |
| `space` | 知识空间 | 第一个可读空间 | 空间 ID |
| `q` | 已提交搜索词 | 空 | ≤ 256 字符 |
| `status` | 整理状态筛选 | 空（全部） | `pending` `processing` `complete` `failed` `conflict` `quarantined` `recorded`，以及待整理页的 `unprocessed` |
| `offset` | 列表游标 | 0 | 0..1000000，按 24 对齐 |
| `note` / `node` | 记录 / 条目详情 | 空 | 对应 ID |

默认值一律省略；非法值回落默认（`normalize()` 用 `replace` 规范化，不制造历史节点）。
状态下拉的「不过滤」在 URL 里就是**没有 `status`**，界面上显示「全部状态」。

契约实现只有一份：`frontend/views/memory/query.ts`（纯函数，无 Vue 依赖）。
页面模板不拼 URL —— 分享、刷新、前进后退要靠同一份已提交状态。

## 目录结构

```
pages.ts                                   页面入口（import.meta.glob('./frontend/views/**')）
shared/                                    前端可见契约：模型 + MemoryService 抽象（+ 常量）
shared/api.ts                              HTTP 实现（页面不得 import；不再用 @Single 绑定）
frontend/cordis-plugin.ts                  插件市场条目 + MemoryService 的**唯一**安装点（exports['./cordis-plugin']）
tools/import-legacy/                       旧 Rust 插件库的一次性迁移器（不随包分发，宿主不加载）
backend/controller/memory-controller.ts    44 条业务端点 + 匿名 GET /share/:token
backend/service/                           收件/隔离/整理/分享的业务编排（按旧插件语义）
backend/store/                             每个资源一份 SQL（sources / nodes / graph / shares / ssh / secrets / spaces / queue）
backend/cipher.ts                          NOTE_VAULT_KEY 派生的 AES-256-GCM 加解密
frontend/views/memory/index.vue            工作台（页签、筛选、分页、全部对话框接线）
frontend/views/memory/query.ts             URL 契约（唯一真源）
frontend/views/memory/markdown.ts          极简 Markdown（语法集与分享页一致，先转义再套标签）
frontend/views/memory/graph-layout.ts      确定性力导向布局（照搬 graph_layout.rs）
frontend/views/memory/public.ts            切片公开入口（纯函数）
frontend/views/memory/components/          MarkdownView / MemoryGraph（含 components/public.ts）
frontend/views/memory/dialogs/             11 个对话框（写/改、详情、分享、导入、条目、SSH、提案、凭据）
frontend/views/memory/docs/                页面截图（README 引用）
tests/                                     后端 store / service + 页面纯函数单元测试（bun test）
```

`frontend/views/memory/` 是**一个**功能切片，其下的 `components/`、`dialogs/` 是兄弟切片：
门禁要求跨目录只能走公开入口，所以 `dialogs/*.vue` 从 `../public` 与
`../components/public` 取函数与组件，而不是直连 `../format`、`../markdown`。

## 配置

| 键 | 必填 | 说明 |
| --- | --- | --- |
| `NOTE_VAULT_KEY` | **是** | 主密钥。所有来源原文、附件字节、秘密值都用它派生的 AES-256-GCM 加密；缺失或变更时读原文/揭示凭据/分享页全部失败（`存储暂不可用`），**已存密文不可恢复**。 |
| `APP_ID` 族 | 宿主已有 | 库名、部署目录、容器名从 `.env` 派生，包内不硬编码。 |

新增配置只在 `.env` / 部署注入 / 配置中心加一行，不改 TypeScript（运行期配置不建实体清单）。

## Cordis 插件：装才有、卸就没

市场条目只有一个入口 `frontend/cordis-plugin.ts`（`exports['./cordis-plugin']`），
它同时是服务的**唯一**安装点：

```ts
plugin: {
  name: 'memory/workspace',
  inject: ['di', 'host:request'],   // 宿主请求端口就绪后才 apply
  apply(ctx) {
    ctx.di.bindInstance(MemoryService, new HttpMemoryService(ctx.get('host:request').value))
  }
}
```

三条判据：

1. **绑定写在 Fiber 上，不写 `@Single`**。`@Single` 是启动期全局清单，`InversifyUi` 建容器时
   无条件绑进去，与市场状态无关 —— 那样「卸载」只会让卡片变回「安装」，页面照旧能开。
   `ctx.di.bindInstance()` 把 `this.ctx` 指到本次安装的 Fiber，装 = 绑、卸 = 随 Fiber 解绑。
   所以 `shared/api.ts` 里只有 `HttpMemoryService` 类，没有注解；`./di` 退化为「默认实现从哪来」。
2. **`pages: ['memory/index']` 不能省**。页面由构建期 `virtual:page-catalog` 注册进路由，
   市场条目是运行期开关，两者没有天然联系；`pages` 是「这个条目拥有哪一页」的唯一判据
   （值 = `index.vue` 的 `v-meta` component）。少了它，卸载只解绑服务、侧栏入口还在，点进去白屏。
3. **`inject` 声明依赖**。缺 `host:request` 时 `apply` 抛错而不是绑一个半成品实现。

`tests/market-entry.test.ts` 钉住「未装解析不到 / 装上唯一实现 / 卸载解绑 / 重复装卸无残留」。

## 与旧插件的差异（逐条）

1. **密文不互通，但提供离线迁移器**。旧 Rust 插件的 `plugin_memory_*` 表用另一套信封与 AAD，
   本包**运行期从不读旧库**；存量数据走 `tools/import-legacy/`（见下节）一次性搬迁，
   由工具解旧宿主信封、用 `NOTE_VAULT_KEY` 重封成本包格式。
2. **错误通道**。旧插件回 `{error}` + 真 HTTP 400/403/404/409/503；本仓 `/admin-api` 统一信封，
   所以改走 `platformError`（→ `{code,msg,data:null}`）与业务码 503（`存储暂不可用，请稍后重试`）。
   文案逐字保留，只有形状变了。
3. **分享页**。地址是 `apiBase + /memory/share/<token>`（开发环境
   `http://127.0.0.1:48080/admin-api/memory/share/…`），不是旧插件的独立公开基址。
   页面**恒回 200**（正文区分「失效」与「正常」）：`rawResponse` 端点里的 404 会被平台
   当成「路径没匹配到」换成 JSON 404 信封，旧插件「链接不存在 → 404 页面」的语义反而丢失。
4. **SSH 设备动作未接线**。本仓没有设备通道，`GET /memory/ssh/devices`、`POST /memory/ssh/import`
   回 `SSH_CHANNEL_MISSING`（「尚未接入配对设备通道…」）；`apply` / `verify` 只校验主机存在并
   原样回这条提示，不写任何设备配置。主机元数据（别名 / 主机名 / 用户名 / 端口 / 身份文件 /
   跳板与代理互斥 / 配对设备 ID）完整可维护。
   **配对设备 ID 是必填 UUID**（旧插件同一条校验），从设备导入拿不到时手工填。
5. **工作身份**。旧插件区分「交互式用户」与「后台 worker」；本仓宿主没有第二类身份（认领整理
   任务的也是登录用户），所以不模拟 `worker` 布尔值 —— 权限只看「是不是原提交者 / 有没有写权」。
6. **`[[secret:<32 hex>]]` 占位符**。库里的正文永远是净化后的引用，不是明文；页面、列表预览、
   分享页都把引用折成 `［保密字段］`（或 `[保密字段]`）。**不要把 32 位内码展示给用户** ——
   列表卡片曾经直接显示 `[[secret:…]]`，本轮已修。

## 明确没做的

- 设备通道（SSH apply/verify/import 的真实副作用）。
- 旧库的**增量**同步：迁移器是一次性快照（无 binlog / 变更流），切换后旧插件须停写。
- 表格 / 图片 / 脚注等 Markdown 语法：分享页与页面都只支持
  标题、段落、列表、引用、围栏代码、分隔线、行内代码 / 链接 / 粗斜体。
  图片是加密附件，不走 Markdown 语法。

## 从旧插件迁移（一次性，可重复执行）

```bash
NOTE_VAULT_KEY=… bun studio/packages/biz/memory/tools/import-legacy/import.ts \
  --legacy-url 'postgresql://okmy:***@192.168.31.252:5432/aio_plugin_components' \
  --legacy-schema 'p_876d8a95…' \
  --plugin-source 790cf06f-… --legacy-tenant 71d108ca-… \
  --keyring /data/aio-idea/data/component-storage/keyring.json \
  --target-url 'postgresql://okmy:***@192.168.31.252:5432/aio_studio_dev' \
  --tenant 2002 --user 1 --space 389f5d5d… \
  [--dry-run] [--verify-only]
```

参数从哪来、为什么必须有：

| 参数 | 来源 / 理由 |
| --- | --- |
| `--legacy-schema` | 旧库 `aio_plugin_host.database_bindings` 里该插件的 schema（`p_<sha1>`） |
| `--plugin-source` / `--legacy-tenant` | 同一张表的 `source_id` / tenant；它们与 `purpose` 一起拼 AAD，缺一项解密全失败 |
| `--keyring` | 旧宿主的 `component-storage/keyring.json`（0600，32 字节 JSON 数组）。**只读**，工具不解密后落盘 |
| `--space` | 多租户模型不同，空间不做「猜哪个最像」：所有旧空间显式映射到这一个已存在的本仓空间 |
| `--tenant` / `--user` | 旧 `created_by` 一律映射到该用户；`memory_spaces.tenant_id` 必须匹配 |
| `NOTE_VAULT_KEY` | 与后端同一份；重封后的密文只有它读得开 |

- **先计划后写**：`--dry-run` 只连旧库、只打印将写入的行数（不读密钥、不连目标库）。
- **幂等**：全部 `ON CONFLICT DO NOTHING`（`memory_edges` / `memory_revisions` 按业务唯一键）。
  重复执行不新增、不覆盖；先跑过一次再 `--verify-only` 应当零差异。
- **ID 保留**：节点 / 来源 / 秘密 ID 原样搬，旧分享链接、`[[双向链接]]`、图谱边才能对齐。
- **`--verify-only`**：比对目标库 4 张表的行数与计划，并抽样解密 5 条来源；不一致以非零码退出。
- **孤儿跳过并记账**：缺父行的边 / 证据 / 修订进 `plan.skipped`，不静默丢弃。
- 单测：`bun test studio/packages/biz/memory/tools/import-legacy/tests`（信封解码 + 计划纯函数）。

## 验收

全部命令都在仓库根执行；`docs/*.mjs` 是可复跑的验收脚本（不是单测，不会被 `bun test` 捞走）。
`memory-workspace.e2e.mjs` 的 `playwright-core` 与 Chromium 来自仓库根 `node_modules`（`ui` 的 devDependency），所以要在仓库根环境里跑，不要在包目录单独 `bun install`。

```bash
# 单元测试（含本轮新增的 errors.test.ts：只有真库故障才算 503）
cd studio && bun test packages/biz/memory/tests
# 市场热插拔 + 迁移器（信封解码 / 计划）
cd studio && bun test packages/biz/memory/tests/market-entry.test.ts packages/biz/memory/tools/import-legacy/tests
# 前端类型（pretypecheck 会先生成 virtual:page-catalog 的类型）
cd ui && bunx vue-tsc --noEmit -p tsconfig.pages.json
# 门禁
node studio/scripts/feature-package-check/cli.mjs
node studio/scripts/naming-check/cli.mjs
node studio/scripts/cohesion-check/index.mjs
bun run check:agents
cd backend-ts && bun run typecheck
```

### 路由与请求体形状自检（只读，需要后端已启动）

59 条路由里最容易坏的一条是「路由表建了但没挂到链上」：构建和类型检查全绿，端点静默 404。
`docs/router-selftest.mjs` 用**坏输入**逐条敲门（非法 ID、空体），三类结果都算失败：

| 结果 | 含义 |
| --- | --- |
| `404 请求地址不存在` | 路由没挂上 |
| HTTP 5xx | 处理期崩溃 |
| `code: 503 存储暂不可用` | 参数错误被伪装成服务故障（客户端会无限重试）—— 本轮修掉的缺陷 |

```bash
TOKEN=$(cat /tmp/aio-token) node studio/packages/biz/memory/docs/router-selftest.mjs
# 或自行登录：BASE=http://127.0.0.1:48080 USERNAME=admin PASSWORD=… node …/router-selftest.mjs
```

本轮实测：`routes: 52  unmounted/5xx/fake-storage: 0`。

### 本轮另外核对过的边界（未改代码，结论写在这里）

- **跨租户**：带 `tenant-id: 2001` 读 2002 的数据，宿主切面回 `403 您无权访问该租户的数据`；
  未登录读 `/memory/**` 一律 `401`。
- **加密**：错误密钥、用途串互换（`source` ↔ `secret`）、密文篡改都被 GCM 拒绝；
  空 `NOTE_VAULT_KEY` 在请求期 503（有单测）。
- **分享**：重新生成会让旧令牌立刻失效；撤销后匿名页正文变「暂时无法打开」且不含占位。
- **幂等**：同一 `requestId` 重复收件返回同一来源，内容不同回 `400 同一请求 ID 不能提交不同内容`。
- **数据一致性**（dev 库 9 条 SQL）：软删来源无残留密文、无孤儿 ownership / secret / grant /
  share / task、无跨空间边。
- **已知不修**：删除来源后 `[[双向链接]]` 生成的「提及」边仍指向「已删除来源」——旧插件
  `nodes::delete` 同样不清理，且图谱只取非 SOURCE 节点，边不会显示出来。

### 浏览器验收（headless Chromium + 真实后端 + 真实库）

```bash
API=http://127.0.0.1:48080 BASE=http://127.0.0.1:5174 \
CHROMIUM=/path/to/chromium SHOT_DIR=/tmp/memory-shots \
node studio/packages/biz/memory/docs/memory-workspace.e2e.mjs
```

前置：后端 48080（`bun run dev`，需要 `NOTE_VAULT_KEY`）、前端 5174，库里是演示态
（3 条来源、`一号泵` / `巡检手册` 两个节点及一条「覆盖」关系、1 个 SSH 主机、1 条凭据）。
脚本会新建并删除自己的 Wiki 条目，但**分享撤销不可逆**；在别人的环境跑之前先确认这一点。

覆盖：写收件（含图片）、详情 + 查看原文、刷新恢复详情、页签前进后退、图谱点击、
Wiki 新建/编辑/删除条目、分享生成 / 打开 / 撤销、SSH 增删改 + apply/verify 提示、
导入资料校验、凭据揭示、分页 offset、非法 URL 规范化、搜索与状态筛选、未知空间回落、
编辑器预览不泄漏 `[[`。本轮实测：`0 failure / 0 console error`。

页面截图在 `frontend/views/memory/docs/`（Chromium 157 headless + 真实 PG 库）：

- `01-workspace.png` 列表与保密占位 · `02-note-detail.png` 详情 + 原文
- `03-graph.png` 图谱 · `04-wiki.png` Wiki · `05-node-detail.png` 条目详情
- `06-share.png` 分享外链 · `07-ssh.png` / `07-ssh-editor.png` SSH
- `08-credential.png` 凭据

生产部署（182，2026-12-06）的实测截图也在同一目录，文件名前缀 `prod-`：

- `prod-06-home-zjarlin.png` 登录后首页：右上角是 `zjarlin`（登录名与昵称都已随 2026-12-06 改名更新）
- `prod-01-market-running.png` 插件市场里「随心记 · 运行中」（`默认启用`）
- `prod-02-memory-597.png` 迁移后的工作台：个人记忆 · 534 条记录（含 597 节点）
- `prod-03-market-uninstalled.png` 点「卸载」后卡片变「已卸载」、按钮变「安装」
- `prod-04-route-gone.png` 卸载后直接访问 `/#/zhi-shi-gong-ju/memory` 被路由踢回 `/#/home`（服务确已解绑）
- `prod-05-memory-reinstalled.png` 重新安装后同一页恢复，数据原样

部署与迁移口径见 [`docs/operations-aio-studio-prod-182-20261206.md`](../../../../docs/operations-aio-studio-prod-182-20261206.md)。

```bash
# 注意别写成 `PW=$(...) node x.mjs "$PW"`：同一条命令里 $PW 会先展开成空串，必须分两条。
PW=$(ssh root@192.168.31.182 cat /srv/aio-studio-artifacts/admin-password)
# 2026-12-06 起生产管理员登录名是 zjarlin（`.app.env` 的 `ADMIN_USERNAME`）；
# 脚本缺省按 admin 登录，部署改过名字就必须显式带上，否则会红在「登录失败」而站点其实是好的。
ADMIN_USERNAME=zjarlin CHROMIUM=<chromium> node studio/packages/biz/memory/docs/prod-verify.mjs "$PW"
#   -> login / marketHasMemory / hasSpace 三项，failures: [] 才算通过
ADMIN_USERNAME=zjarlin CHROMIUM=<chromium> node studio/packages/biz/memory/docs/prod-hotplug.mjs "$PW"
#   -> 卸载后侧栏菜单消失 + /#/zhi-shi-gong-ju/memory 被踢回 /#/home；重装后两者都回来
```

`prod-verify.mjs` 默认**不忽略证书错误**（生产是公共 CA），只有内网私有 CA 环境才 `IGNORE_TLS=1`；
两个脚本都认 `BASE` / `SHOT_DIR` / `CHROMIUM` / `ADMIN_USERNAME`，可在别的部署上复用。侧栏判据是
`li.el-menu-item` 文本（宿主菜单不是 `a[href]`），这条 2026-12-06 实测踩过。

## 本轮修掉的缺陷

1. **参数错误被报成 503**。`jsonBodyOf` 原先只做类型断言，请求体缺字段时在 store 里
   `undefined.trim()` 抛 `TypeError`，被 `inStore` 归为「存储故障」→ `503 存储暂不可用`。
   现在 controller 逐端点把请求体归一化成契约形状（`BODY_NORMALIZERS`），`inStore` 只把
   `DatabaseUnavailableError` / `DatabaseAuthError` / 驱动故障码当成 storage，其余异常
   直接冒成 500（程序缺陷不再伪装成「服务暂不可用」）。实测修复前后：
   `POST /memory/spaces {}` → 503 → **400 空间名称须为 1 至 80 个字符**。
2. **成员接口缺少旧插件的两条守卫**。`upsertMember` 原先只校验「成员非空」：
   - 任意字符串都能写进 `memory_members.role`（之后整个空间读取会在 `parseRole` 上抛错）；
   - 个人空间能加成员、能改自己的角色。改自己时还会先撞上「至少一位管理者」那张网，
     提示词与真正原因不符。

   现在入口先 `parseRole(role)`，再按旧插件 `validate_member` 判 `space.personal || member === userId`
   → `400 不能更改个人空间或自己的成员权限`。`tests/store.test.ts` 逐条钉住文案。
3. **分享有效期被静默吞掉**。归一化早期版本把非数字的 `expiresInSeconds` 丢成默认值，
   等于「参数写错 → 悄悄建了一条 30 天分享」。现在非法值原样进 store 的区间校验
   （400「分享有效期必须在 5 分钟到 365 天之间」）。
4. **整理任务空体的 `result` 形状写错**（自查发现）。归一化兜底曾写成 `{nodes, edges}`，
   而 `CompilationResult` 的字段是 `entries`。虽然租约校验先失败、走不到解构，但默认值必须
   合法，已改为 `{ entries: [] }`。
