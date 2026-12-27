# tgm-ext Agent 使用指南

> 本文件是常驻上下文，与 `studio/AGENTS.md` 共用同一份 32768 字节项目指令预算（超出从尾部静默截断）。
> 完整规则、逐文件清单与实测证据在 [`merge-and-introspect.md`](docs/merge-and-introspect.md)、[`connection-and-locking.md`](docs/connection-and-locking.md)、[`raw-sql.md`](docs/raw-sql.md)，按需打开；这里只留判据。

`@zjarlin/tgm-ext` 是**数据库半边**：ts-grm 的驱动表（PostgreSQL + sql.js）、连接与
模型注册表、只读查询、显式写入端口，以及 `save` 一族的写入口。业务代码里的库访问
只经过这里。

## 出口

| 出口 | 内容 | 谁用 |
| --- | --- | --- |
| `.` / `./backend` | `Db` Cordis 服务、`GRM_DB` token、`sqlClient` 门面、模型注册表、全部端口与 `save` 一族 | 后端装配、功能包 |
| `./shared` | 纯类型与纯函数词表（方言名、字段类型、标识符、写失败分类），**零运行期 import**（只允许 `import type`；方言类型就是 `ts-grm-patches` 的 `Dialect`，不收窄、不改名） | 浏览器侧也安全 import |
| `./contract` | 连接契约与类型（`DbConnection` / `DbStrategy` / `OrmSession` …） | 需要按结构收窄的包 |
| `./postgres` / `./sqljs` | 两套驱动 | 装配层显式注册 |
| `./drivers` | 方言名 → 驱动名（`grmDriverOf`，零运行期 import） | 装配层 / CLI / worker |
| `./node-connection` | 摊平连接事实 → `DbConnectOptions` / `DbConnection`（含 SQLite 先读字节再建库） | 服务端进程 / CLI / 独立 worker |
| `./sqlite-file-writer` | sql.js 落盘端口 | Node 形态的 `./node-connection` / 桌面壳 |
| `./embeds` | `applyPatches()`，必须在任何模型定义前执行 | 装配层 |
| `./di` | `SQL_CLIENT` bean 注册（副作用 import） | 已建立 DI 桥的进程 |

`Db.client()` 与事务会话的 `session.sql` 都带 `rawSql(sql, params)`：原生 SQL 回**数组行**，
写语句回 `[]`。它由驱动构造客户端时安装，因为上游 `SqlClient` 只是接口、没有可打的 prototype。
`rawSql` 的占位符是方言中立的：写裸 `?` 或编号 `?1` / `$1` 即可，驱动在边界上归一，
调用方不读 `db.connection().placeholder`。SQL 方言函数仍由端口或片段构造器生成，见
[`docs/raw-sql.md`](docs/raw-sql.md)。

裸 ts-grm 客户端有两个入口，共用同一份代理（`backend/sql-client-handle.ts`）：
没有构造器的位置用根入口常量 `sqlClient`（`import { sqlClient } from '@zjarlin/tgm-ext'`），
已是 `@Single` 类的服务注入 `SQL_CLIENT`。两者都要求宿主先副作用 import `@zjarlin/tgm-ext/di`
并 `bindInstance(GRM_DB, db)`；缺装配时 `sqlClient` 在**第一次访问成员**才响亮失败（import 不炸）。
每次访问都解析 `Db.client()`，模型热插拔不会冻结旧客户端；`current()` 固定同一代裸客户端。
它与 `GRM_DB` 的分工见 [`docs/sql-client-bean.md`](docs/sql-client-bean.md)。
查询仍优先用 `reads` / `queries` / `writes`；原生 SQL 的适用范围、返回形状与事务语义见
[`docs/raw-sql.md`](docs/raw-sql.md)。

**不要**在 `./shared` 里写任何 `import`：它被浏览器图引用，一旦引入 `pg` /
`sql.js` / `@deepseek-ai/cordis`，那半边的打包路径就会被驱动污染。

`./drivers` 只取类型、零运行期 import，浏览器图也可以引用；`./node-connection` 与
`./sqlite-file-writer` 是同一类出口 —— 静态 import `node:path` / `node:fs/promises`
与 `pg`，**只给确实要有文件 / 真网络连接的宿主**。业务侧不要把 `DB_*` / `DATABASE_URL`
的解析塞进来：那段是宿主的配置约定，住 `@zjarlin/config-center/backend/connection`。

## 合并历史与表结构内省

本包原先是三个包（`platform-db` / `ts-grm-ext`），2026-12-06 合并成一个；`save` 一族是写入口的
唯一真源，上游 `@ts-grm/sql` 的 `save()` 落地后退场配方已钉在用例里。
`introspect.ts` 是**方言分支的唯一一处**：要全库就用 `tableSchemasOf()`，**不要再在功能包里写第二份
内省**；`generatedAlways` 与 SQLite 主键 `nullable` 都是踩过坑才加的位，别照推理改。

出口表、四条实测判断与 2026-12-04 的批量内省事故（158 张表全 0 列、HTTP 200）见
[`docs/merge-and-introspect.md`](docs/merge-and-introspect.md)。

连接**只借入不接管**（`useConnection()`）、`withNaming()` 必须跟着连接走、
`Config.options` 要声明驱动读的每个键、`sql.js@1.16.0` 的错误没有 `code`、
`tryLock` 的 `null` 语义与两种方言实现要点，见
[`docs/connection-and-locking.md`](docs/connection-and-locking.md)。

## 四处方言归一：都不许在调用点各写一份

| 归一 | 文件 | 为什么必须在包里 |
| --- | --- | --- |
| `rawSql` 的占位符与参数展开 | `backend/sql-placeholders.ts` | PG 要 `$n`、better-sqlite3 只认位置 `?`；编号占位在 SQLite 上还要展开参数 |
| 裸 SQL 的 JSON / 时间 / 雪花号片段 | `backend/sql-dialect.ts` | `jsonb` cast、库侧 `now()`、无时区 timestamp 投影、`bigint` 谓词都是列类型相关，不能在功能包里各判一次 |
| `like` / `ilike` 的 `escape '\\'` | `backend/like.ts` | SQLite 默认不认反斜杠、PG 默认认 —— 同一份模式两侧给不同结果 |
| `ORDER BY` 的 `nulls first/last` | `backend/order.ts` + `backend/order-executor.ts` | PG 把 NULL 当最大、SQLite 当最小 —— 同一个 `?orderBy=` 两侧给不同第一页 |

`order.ts` 是**判据**（照 PG），`order-executor.ts` 是**兜底**：上游
`@ts-grm/sql` 0.0.13 / 0.0.14 渲染 `nulls first/last` 时丢了一个前导空格
（`ascnulls last`），两个方言都报语法错，而报错指不到这里 —— sqlite 形态上
**连登录都 500**；0.0.15 还多一个 `do update set` 后缺空格（`do update set"col"`），
同样在 `executorCreator`（上游官方扩展点）兜住。0.0.15 的 `execute` / `executeUpdate` /
`executeQuery` / `executeQueries` 四条入口都包一层，`tests/order-executor.test.ts` 守着。

- 四个 `ORDER BY` 出口（`page` / `select` / `read` / `query`）都走 `order.ts` 的同一份判据，
  不许在调用点另写一份。
- 上游补上两处空格之后，`order-executor.ts` 与驱动里的那一行可以整块删掉，
  调用方一行不改。删之前先看 `tests/order-executor.test.ts` 仍然绿的判据是什么。
- 不要在 `node_modules` 里手改：`bun install` 之后补丁消失，症状是「本地绿、CI 红」
  （本轮实测过一次：`dist/index.mjs` 被改过、`dist/index.cjs` 没有）。

## 与 `flyway-ts` 的分工

| 阶段 | 谁 | 用什么 |
| --- | --- | --- |
| 建表之前（Flyway 迁移、启动门禁） | `@zjarlin/flyway-ts` | 它自己的连接原语（PG + sql.js） |
| 建表之后（业务读写） | 本包 | `Db` 端口 + `save` 一族 |

**不要**把迁移执行器搬进来：`Db` 是「模型注册表 + ts-grm 客户端」的服务，而迁移发生在
任何模型存在之前。两边共用的是方言与占位符的**判据**（`./shared` 的
`DB_DIALECTS` / `isDialect` / `Dialect`），不是实现。

## 加一个写入口的步骤

要新增「按 X 写库」的入口（已有：Input DTO / 模型 / 模型名），只做三件事：

1. **先判断它是不是「只换了模型的来源」**。`saveNamed` 就是这样加进来的：它没有新的
   计划来源（`planOfModel` 照用），只是把「名字 → 模型」这一步放进包里。这一层进
   `save/index.ts`，**不要**进 `save/plan.ts`。
2. 真有新的计划来源时，在 `save/plan.ts` 加 `planOfX(...)`，**复用 `planOfFields()`**
   —— 跳过关联 / 公式 / 嵌入、去重、主键必填这三条判据只有一份实现。然后在
   `save/index.ts` 的入口里调 `runModel()`（它内含 `assertKnownKeys()` + `runWith()`）。
   **不要**另写一条写流水线：`saveOneWithPlan()` 已经把五种模式 + 部分列 + 双 cast 主键
   封好了，绕开它等于把那些语义重写一遍。
3. 在 `tests/save/` 加**对拍**用例：同一份数据分别走新旧入口，断言落在库里那一行上。
   各写一份期望值不算对拍 —— 两处抄错成同一个错值时，两边都会绿。

## 测试

- `tests/` 与源码分开，**不**与 `backend/` 同目录。
- 双方言用例连本机 `pg-tst-252`（`127.0.0.1:55432`，`tst/tst`），库名由用例给，
  每个用例自己建/清表。**并行会话会互相 drop 库**：手工验证请换独立库名，别用
  `wt_grm_db_test` / `wt_grm_save_test`。
- `bun test tests` 跑全量，`bun test tests/save` 只跑写侧。**从本包目录运行**：仓库根没有
  tsconfig，从根直接跑单文件不会生成装饰器元数据，`SQL_CLIENT` 用例会假红。
- 两组用例的门控**不一样**，别混：
  - `tests/connection/postgres.test.ts` 那组默认**跳过**，显式给 `TS_PG_URL` 才连库。
  - 其余双方言用例（`read` / `select` / `lock` …）走 `tests/support/harness.ts`，
    **无条件**连 `127.0.0.1:55432`：它们本地跑不了就直接红，而不是静默少一半覆盖。
     本机实测：无 env **131 pass / 6 skip / 0 fail**（29 文件），
     有 env **137 pass / 0 fail / 1255 expect()**。**同一条命令不要并发跑两份**。
