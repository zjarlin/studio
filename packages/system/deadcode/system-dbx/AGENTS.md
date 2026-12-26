# SQL 工作台包 Agent 指南

## 适用场景与职责边界

手写 SQL 的**执行端点**（`/admin-api/system/dbx` 四条）与配套的三栏工作台页面
（左树 / Monaco / 结果格）。上游交互形态参考 [github.com/t8y2/dbx](https://github.com/t8y2/dbx)
（Apache-2.0），但这里是按本仓的权限与连接模型重新实现的 TypeScript 包，不含上游源码。

**不含**：连接配置档与凭据存储（宿主 `.env` / 配置页的职责）、零代码登记与数据网格编辑
（`system-runtime-crud` + `runtime-crud`）、建表与迁移、HTTP 服务与响应信封、
多种方言的连接池（v1 只认 ts-grm 已有的 `postgres` 与 `sqlite`）。
裁掉上游哪些部分、为什么，见 [README.md](README.md) 的 descoped 表 —— 想加回来之前先读那张表，
里面每一条都写了「加它要同时改哪几处」。

## 真实入口与依赖

本包未发布，以仓库路径 `packages/system/system-dbx` 与 workspace 依赖使用。

| 文件 | 是什么 |
| --- | --- |
| [backend/controller/sql-workbench-controller.ts](backend/controller/sql-workbench-controller.ts) | `@Single(ApiController) class SqlWorkbenchController`，`routeKey = '/system/dbx'`，`routeApp` **在构造函数里**赋值 |
| [backend/route.ts](backend/route.ts) | 四条端点；`/tables/:table/columns` 的表名从 `URL().pathname` 第 4 段取并百分号解码 |
| [backend/service/sql-workbench-service.ts](backend/service/sql-workbench-service.ts) | `@Single()` + `@inject(GRM_DB)`；`grantedOf()` 纯函数判据、`allowedKinds()`、`QUERY_TIMEOUT_MILLIS` |
| [backend/execute.ts](backend/execute.ts) | 执行与事务边界：读回滚、写提交、失败装进 `failure` 而不是抛 |
| [backend/statement.ts](backend/statement.ts) | 纯词法判定：`read` / `read-into` / `write` / `ddl` / `meta` / `session` / `unknown` |
| [backend/quoting.ts](backend/quoting.ts) | 方言的**每一处字符串差异**（开事务、超时、探边界）；加方言只改这里 |
| [backend/catalog.ts](backend/catalog.ts) | 表 / 列内省（PG `information_schema`、SQLite `sqlite_master`） |
| [backend/rows.ts](backend/rows.ts) | 行归一（时间走 `@zjarlin/date-kit`、二进制转文本、`null` 保真） |
| [backend/controllers.ts](backend/controllers.ts) | 本包贡献的 Controller 清单（`./controllers` 出口，宿主副作用 import） |
| [shared/index.ts](shared/index.ts) | **契约**：协议类型 + `SqlWorkbenchService` 抽象类 token |
| [shared/api.ts](shared/api.ts) | HTTP 实现（`./di` 出口）；`@inject(HOST_REQUEST_CLIENT)`，不 import 门面 |
| [shared/workbench.ts](shared/workbench.ts) | 页面要用的纯函数（重名列、标识符引用、行数上限、快捷键、历史裁剪） |
| [frontend/views/infra/sql-workbench/index.vue](frontend/views/infra/sql-workbench/index.vue) | 页面（`defineOptions({ name: 'InfraSqlWorkbench' })`，`v-meta` 的 `parent` 是 `/infra`） |
| [frontend/sql-editor.ts](frontend/sql-editor.ts) | Monaco 的动态 import 与唯一一个 worker |

`peerDependencies` 里的 `vue` / `element-plus` / `monaco-editor` 是**前端页面**用的，全部标了
`peerDependenciesMeta.optional`：后端宿主装本包时不会把 Monaco 拖进依赖图。不要把 Monaco
挪进 `dependencies` —— 它是以兆计的编辑器内核，而后端进程一次都不会 import 它。

## 维护规则

- **失败是结果，不是 HTTP 错误。** `executeQuery()` 不抛，`SqlQueryResult.failure` 装原因。
  理由是链路上三层中间件各改写一次文案（`platform-http` 的 `onError` → `legacy` 的
  `normalizeError` → `@zjarlin/http` 拦截器的 `ElNotification`），到页面上只剩「服务器内部错误」，
  而排查要的恰恰是原文与 `position`。反过来**权限不足仍是 403**：那不是「这句 SQL 有问题」，
  是「你不该在这里」。所以 `query()` 的第一句是 `authorize(READ)`，再取 `allowedKinds()`
  —— 少了前者，无权限主体拿到的是 `200 + "需要 system:dbx:write 权限"`（`tests/controller-di.test.ts`
  最后一条钉这个）。
- **只读靠回滚，不要「优化」回 `pragma query_only`。** 那个 pragma 实测会话级粘住
  （`commit` 与 `rollback` 之后都是 1），而连接是全应用共用的 sql.js 单句柄 ——
  粘住之后登录、登记、任何写都报 `attempt to write a readonly database`，直到重启进程。
  完整实测表在 `quoting.ts` 的 `transactionPlanOf()` 注释里。
- **`session` 类恒拒，不按权限放行。** `attach` / 赋值形式的 `pragma` / `begin` / `savepoint`
  回滚收不回来（实测），而权限说的是「你能不能改数据」，不是「你能不能让所有人的连接变成只读」。
  新增白名单之前先问：**回滚之后它还在吗？** 还在就不能放进来。
- **多语句必须在进驱动之前拒。** SQLite 的 `prepare()` 对 `a; b` **静默只跑第一条并返回成功**，
  PG 报 `42601`。同一个输入两种结局，其中一种是「成功但只做了一半」。
- **限行加在外层**（`select * from (<用户 SQL>) zj_wb_rows limit n`），不要覆盖用户自带的 `limit`；
  `ROW_ALIAS` 必须不可能与用户列名冲突。`truncated` 靠「多读一行」探边界（`probeLimitOf`）。
- **SQLite 没有 `SET TRANSACTION READ ONLY`**，不要给写事务装只读层；PG 上它必须**在事务第一条语句的位置**
  （`select 1` 之后再 `SET TRANSACTION` 会报错），所以 `TransactionPlan.begin` 的顺序不能换。
- **SQLite 超时只能报，不能中断**（驱动同步，`statement.step()` 阻塞事件循环）。超时之后驱动可能
  已经不在事务里，回滚会报 `cannot rollback - no transaction is active` —— 那条必须吞掉，
  否则「超时」会被报成「回滚失败」。
- **表名从 URL 原文取，不读 Elysia 的 `params`。** `params.table` 对 `%2F` 不解码、对解码失败的段给
  `undefined`，而表名可以包含 `/`、`%`、中文与引号（与 `system-runtime-crud` / `system-file` 同一条判据）。
- **`quoteIdentifier()` 不能用。** `tgm-ext` 那条**只给关键字加引号**，不转义内嵌 `"`、不引非 ASCII
  （`quoteIdentifier('a"b')` 原样返回 `a"b`）—— 它是给已可信的列名拼 SQL 用的。插用户点选的表名用
  `shared/workbench.ts` 的 `quoteIdentifierSafely()`（无条件加引号 + `"` 翻倍）。
- **页面不 import 后端、不 import 传输层。** 页面 `useService(SqlWorkbenchService)`；HTTP 实现在
  `shared/api.ts`、用 `@inject(HOST_REQUEST_CLIENT)`。`frontend-architecture-check` 的规则 A/D 拦这两条。
- **页面文案里不出现产品名**（DBX / DataGrip / Navicat）。上游只在本文件与 README 署一次：
  页面上说的事是「执行 SQL」，换一个编辑器实现这件事不变。
- **两套语言都写全**（`frontend/messages.ts` 的 `en-US`）。缺键时 `vue-i18n` 静默回落成键名，
  中文界面里看不出来。
- **不在本包做结果导出 / 复制为 INSERT 一类的功能**：结果格是「看一眼」。要导出就走那条有登记、
  有列白名单的 `system-runtime-crud` 路径，别让一句任意 SQL 的结果直接变成可下载文件。

## 验证与证据边界

```bash
cd studio/packages/system/system-dbx
../../../../node_modules/.bin/tsc --noEmit -p tsconfig.json   # 后端半边（不含 shared/**，理由见下）
bun test tests                                                # 70 pass / 6 files
```

`tsconfig.json` 的 `include` **故意不含 `shared/**`**：`shared/api.ts` 用了 DOM 的 `HeadersInit`，
而这份配置只有 `lib: ESNext` —— 列进来会让每次 `tsc` 都报 `Cannot find name 'HeadersInit'`。
后端真正要的 `shared/index.ts` 由 `backend/**` 的 import 自动带进程序。

页面侧的 `vue-tsc` 在宿主 `ui` 里跑，但 `ui/tsconfig.json` 的 `include` 只有 `src/**` ——
页面包靠 `virtual:page-catalog` 在**构建期**装配，`vue-tsc` **看不见**它们。页面包靠
`ui/tsconfig.pages.json` 那份独立配置进 program（`ui/package.json` 的 `typecheck` 第二条命令
就是它）。所以**新增页面包必须同时在那份 `include` 里加四条**
（`frontend/**/*.ts`、`frontend/**/*.vue`、`shared/**/*.ts`、`pages.ts`），否则「页面有类型错」
只会以「运行时白屏」的形式出现，而 `bun run typecheck` 全绿：

```bash
cd ui && bunx vue-tsc --noEmit -p tsconfig.pages.json
```

`tests/controller-di.test.ts` 单独守 **DI 装配**：`@Single(ApiController)` 能被 `getAll` 拿到、
`routeKey` 与 `shared/api.ts` 的 `ROUTE_KEY` 逐字一致、路由表由实现反查四条（多一条少一条都红）、
注入的连接就是宿主绑的那条。少了它，有人把 `@Single` 改回手工 `new`、或把 `@inject(GRM_DB)` 写掉，
业务测试照样全绿（它们直接 `new`），而线上症状是**端点静默 404**。

**记录连接与 sql.js 都证明不了一件事**：另一个方言的行为。`tests/execute.test.ts` 跑在真 sql.js 上，
PG 的差异（`SET LOCAL statement_timeout`、`57014`、`select … into` 的 `42601`、`COPY` 在只读事务里
**能成功**）目前只有 README 里那张真库实测表，没有自动化用例 —— 加 PG 侧用例要 `TS_PG_URL`，
写法参考 `system-runtime-crud/tests/dialect-parity.test.ts`。改 `quoting.ts` 或 `statement.ts` 的方言分支时，
要么补 PG 用例，要么在那张表里写「未验收」，不要在 sql.js 上验完就写「两方言一致」。

前端验收目前**没有自动化用例**，只有一份手工脚本（2026-12-02 在 182 的 dev server 上跑过，
截图与结论见下表）。改页面时重新点一遍，并在交付记录里写清点了什么。

| 点的地方 | 判据 |
| --- | --- |
| 进 `/infra/sql-workbench` | 左树列出 152 张表、工具栏两个 tag 是「可改结构 / postgres」、Monaco 真的挂上（不是回退的 textarea） |
| 点一张表 | 下方「列 · 表名」区块出现，29 行的列表滚得动 |
| `Ctrl+Enter` | 真的执行（不是插入换行），结果区给出列名、行、耗时 |
| 写 `select from` | 结果区常驻「数据库报错 + `42601` + 位置 27」，不是弹一下就消失 |
| 写 `pragma query_only = 1` | 「判据拒绝」+ 那句关键解释（会让整站写失效） |
| 写 `select 1 as a, 2 as a` | 重名提示出现，两列显示同一个值 |
| 浏览器 console | 0 条错误 |

**这一页的三个视觉坑都是实测出来的，不是猜的**（数值见 README 的实测表）：写死
`min-height` 会让左栏的内部滚动从不发生；flex / `el-table` 子项的隐式 `min-width: auto`
会让长表名与长主键溢出到编辑器上。改样式之后按上表重点看这两处。
