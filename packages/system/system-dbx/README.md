# SQL 工作台包

包名 `@zjarlin/system-dbx-ui`（与 `system-area` 同一命名习惯：后端起家之后仍带 `-ui`，
因为 `ui/package.json`、`pages.ts` 的页面目录与 `backend-ts` 的 Controller 清单都按这个名字接线）。

职责：**给已经有库访问权的人一个手写 SQL 的地方**，以及配套的三栏工作台页面
（左表 / 右上编辑器 / 右下结果）。不建页面、不做零代码登记、不接管凭据、
不切换连接 —— 那三件事分别是 `system-runtime-crud`、`runtime-crud` 与宿主配置的职责。

## 上游与许可

本包的**形状**来自 [github.com/t8y2/dbx](https://github.com/t8y2/dbx)（DBX，Apache-2.0）：
它是一款跨平台数据库客户端（100+ 数据库、桌面端 / Docker / CLI、内置 AI 助手、MCP Server）。
它解决的是「本机装一个客户端、连很多库、看很多表」，而本仓要解决的是
「**在这套平台的权限体系里**，让管理员对**应用自己那条连接**写一句 SQL 并看见结果」——
两者的产品边界不同，所以这里是**按那份交互重新实现的 TypeScript 包**，不是它的移植，
也不包含它的任何源码或二进制。上游只在此处署名一次；页面文案不出现产品名
（`frontend/messages.ts` 的文件头写了这条规矩）。

## 相对上游被裁掉的部分（descoped，v1 明确不做）

| 不做 | 为什么 |
| --- | --- |
| **连接配置档**（保存多个主机 / 账号 / 密码） | 本包的连接**只有一条**，就是宿主绑进来的 `GRM_DB`。再加一份凭据存储等于在平台里长出一个密码仓库，那是宿主配置页的职责；而且 SQLite 部署上「第二条连接」是**另一份空内存库**（见下） |
| **100+ 数据库 / 方言自动识别** | v1 只认 `postgres` 与 `sqlite`（ts-grm 已有的两种）。加方言要同时改 `quoting.ts`（事务怎么开）、`catalog.ts`（系统表怎么查）、`statement.ts`（哪些是会话级语句）—— 那是三处实测各一遍，不是加一个分支 |
| **AI 助手 / MCP Server / Docker 镜像** | 与「给平台加一个可审计的 SQL 入口」无关；接 AI 要先把库结构搬到模型侧，那是另一个功能的体量 |
| **表数据网格编辑**（点单元格改值、行级增删） | 那需要行标识与并发控制，而工作台的输出是**任意 SQL 的结果集**，未必有主键。要做就去做 `system-runtime-crud` 那条有登记的路 |
| **多标签 / 多结果集** | 一次一条语句，结果区只放最后一条。多标签要引入「哪个标签对应哪次执行」的状态机，而 v1 的用法是「写一句、跑一下、看一下」 |
| **语法补全 / 格式化 / 结构树折叠** | Monaco 的 SQL 没有语言服务（只有 Monarch 高亮），补全只能来自当前文档的词。真接补全得把整个 catalog 搬到浏览器 —— 见 `frontend/sql-editor.ts` 的文件头 |

## 端点（`/admin-api/system/dbx`）

| 端点 | 方法 | 语义 |
| --- | --- | --- |
| `/tables` | GET | 当前连接上的用户表（左树）：`{ tables: SqlTableSummary[] }` |
| `/tables/:table/columns` | GET | 一张表的列（点开左树节点）：`{ columns: SqlColumnSummary[] }` |
| `/query` | POST | 执行**一条**语句：`{ sql, limit? }` → `SqlQueryResult` |
| `/health` | GET | 方言 / 行数上界 / 权限快照：`SqlWorkbenchHealth` |

`/health` **不要求** `read`：页面要在「什么都没有」时显示「没有访问权限」，
而不是弹一个 403 让用户以为系统坏了。它返回的都是结构性事实，没有一条是数据。

## 权限点

| 权限码 | 放开什么 | 隐含 |
| --- | --- | --- |
| `system:dbx:read` | 看表清单 / 看列 / 执行**读**语句与元语句（`explain` / 只读 `pragma` / `show`） | — |
| `system:dbx:write` | 执行 `insert` / `update` / `delete` / `merge` / `truncate` / `copy` / `call` / `do` | `read`（写完要能确认） |
| `system:dbx:ddl` | 执行 `create` / `alter` / `drop` / `comment` / `grant` / `revoke` / `vacuum` | `read` |

三个权限点**互不蕴含 write ↔ ddl**：能改数据不等于能改结构。判据三档任一命中即通过 ——
精确持有该码、持有**字面**通配符 `*:*` / `*:*:*`、或角色里有 `super_admin`
（`hasAnyGrant()` 是 `Set.has` 精确匹配，只判 `required` 会让超管什么都做不了，
见 `backend/service/sql-workbench-service.ts` 的文件头）。

## 三条结构性决定

1. **共用宿主那条连接**（`@inject(GRM_DB)`）。SQLite 部署是「一份内存库 + 定时落盘」，
   再开一条连接等于打开另一份空的库 —— 用户会看到 0 张表，而左边菜单里全是数据。
2. **只读靠回滚，不靠 `pragma query_only`。** 那个 pragma 实测**会话级粘住**
   （`commit` 与 `rollback` 之后都是 1），一旦粘住全站的写都会报
   `attempt to write a readonly database`，直到重启进程。现在 `read` / `meta` 是
   `begin` → 跑 → **无条件 `rollback`**：不是「禁止写」，而是「写了也不算」。
3. **会话级语句恒拒，不按权限放行。** `attach` / 赋值形式的 `pragma`（`foreign_keys`、
   `case_sensitive_like`、`journal_mode`）/ `begin` … 回滚收不回来，而连接是全应用共用的。
   这一类单列成 `session`，最大权限也拒 —— 权限说的是「你能不能改数据」，
   不是说「你能不能让所有人的连接变成只读」。

## 页面

`frontend/views/infra/sql-workbench/index.vue` → 菜单路径 `/infra/sql-workbench`，
挂在「基础设施」下，名字「SQL 工作台」。页面只认 `SqlWorkbenchService`（`useService`）
这一个 token，不认识 URL 也不认识传输层 —— HTTP 实现在 `shared/api.ts`，
由 `exports['./di']` 在模块求值期登记。

Monaco 是**动态 import**（`frontend/sql-editor.ts`），只有打开这一页且编辑器挂载时才拉；
`MonacoEnvironment.getWorker` 只回通用编辑 worker，一个语言服务 chunk 都不引。

## 接入（宿主组合根）

```ts
// 后端：Controller 由容器装配，routeApp 在构造函数里就建好了
root.di.bindInstance(GRM_DB, grm.db)                       // 已有依赖，本包不新增绑定
const controllers = [...root.di.getAll(ApiController)]
```

`backend-ts` 侧不需要手写这一段：`package.json` 的 `./controllers` 出口会被
`bun run bundle:all` 扫进 `generated/controllers.generated.ts`，装包即挂上。

## 验证

```bash
cd studio/packages/system/system-dbx
../../../../node_modules/.bin/tsc --noEmit -p tsconfig.json   # 后端半边
bun test tests                                                # 70 pass
```

`tsconfig.json` 的 `include` **故意不含 `shared/**`**：`shared/api.ts` 用了 DOM 的
`HeadersInit`，而这份配置只有 `lib: ESNext`。

页面侧的类型由宿主的 `ui/tsconfig.pages.json` 查 —— 它把本包的 `frontend/**` 与
`shared/**` 都列进了 `include`（`ui/package.json` 的 `typecheck` 会跑
`vue-tsc --noEmit -p tsconfig.pages.json`）。`ui/tsconfig.json` 本身看不见页面包：
页面靠 `virtual:page-catalog` 在**构建期**装配，`include: ["src/**"]` 里没有它们。
新增页面包时**必须**在那份 `include` 里加四条（`frontend/**/*.ts`、`frontend/**/*.vue`、
`shared/**/*.ts`、`pages.ts`），否则「页面有类型错」只会以运行时白屏的形式出现。

| 用例 | 守什么 |
| --- | --- |
| `tests/statement.test.ts` | 词法判定：种类、多语句必须拒、注释与字面量不能伪装成关键字、执行原文 |
| `tests/execute.test.ts` | **真 sql.js 库**上的执行语义：读真的回滚、写真的写、判据拒绝走 `failure.kind = rejected`、库侧报错原文回来 |
| `tests/catalog.test.ts` | 内省：单列主键 / 复合主键 / 零行也有列名 |
| `tests/permission.test.ts` | 权限三档与两级不蕴含 |
| `tests/workbench.test.ts` | 页面的纯判定：单元格文本、重名列、标识符引用、行数上限、快捷键、历史裁剪 |
| `tests/controller-di.test.ts` | **DI 装配**：`getAll(ApiController)` 能拿到、`routeKey` 与 `shared/api.ts` 逐字一致、路由表反查四条、注入的连接就是宿主绑的那条 |

`controller-di.test.ts` 单独存在的原因与 `system-area` 相同：业务测试直接 `new Service(db)`，
有人把 `@Single(ApiController)` 改回手工 `new`、或把 `@inject(GRM_DB)` 写掉时，
它们照样全绿，而线上症状是**端点静默 404**。

## 真库证据（2026-11 于 182）

| 事实 | 结论 |
| --- | --- |
| `pragma query_only` 自动恢复 | **不恢复**，粘住 |
| `pragma <name>=<val>` 只读 | 全是**会话级**，回滚收不回 |
| `attach` 事务性 | 回滚后仍在（`pragma database_list` 里能看到） |
| PG `set search_path` 泄漏 | **不泄漏**（事务局部）→ `set` 归 `meta` |
| PG `select … into` | 包一层后报 `42601` → 显式归 `read-into` 拒 |
| COPY 在只读事务里 | **能成功** → 归 `write` 拒 |
| 重名别名（PG） | `fields: ['a','a']` 而 `rows: [{a:2}]` → 第二列的值真的取不回，页面必须提示 |
| SQLite 超时 | 驱动同步，**不中断**，只影响报告什么 |
| PG `pg_sleep(5)` + 500ms | `57014 canceling statement due to statement timeout` |
| 内省性能（152 表 / 1651 列） | 聚合查询 冷 52ms / 暖 18ms（逐表内省要 3.85s） |
| `select` 的 `affectedRows` | 驱动的 `rowCount` 在 `select` 上是**行数**（PG `QueryResult.rowCount` / sql.js 的 `rows.length > 0 ? rows.length : …`）。直传会让 `select 1` 回 `affectedRows: 1` —— 实测过，现在读语句恒 0、只有写/DDL 才取驱动值 |
| 页面高度写 `min-height: 620px` | 152 张表把它撑到 **4259px**（视口 1050px）：滚动条在最外层，「左栏内部滚动」从不发生，选一张表之后可视区什么都不变。现在按宿主布局变量算高度（与 `DeviceWorkspace` 同一条判据） |
| 左栏三件套的截断 | 表名 / 主键 tag / 列名都是 flex 或 `el-table` cell 的子项，隐式的 `min-width: auto` 会压过 `max-width`，于是长名字**溢出到编辑器上或被硬切**。三处都要 `min-width: 0`（`el-tag` 还要夹住 `.el-tag__content`） |

未验收的部分：MySQL、Oracle 等其它方言（v1 不做）；SQLite 超时的**中断**
（驱动同步，做不到）；浏览器里 Monaco 的 worker 在生产构建下的加载
（只在 dev server 与实际构建产物上各看过一次，没有自动化用例）。
