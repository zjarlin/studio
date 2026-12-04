# grm-db Agent 使用指南

`@zjarlin/grm-db` 是**数据库半边**：ts-grm 的驱动表（PostgreSQL + sql.js）、连接与
模型注册表、只读查询、显式写入端口，以及 `save` 一族的写入口。业务代码里的库访问
只经过这里。

## 出口

| 出口 | 内容 | 谁用 |
| --- | --- | --- |
| `.` / `./backend` | `Db` Cordis 服务、`GRM_DB` token、模型注册表、全部端口与 `save` 一族 | 后端装配、功能包 |
| `./shared` | 纯类型与纯函数词表（方言名、字段类型、标识符、写失败分类），**零 import** | 浏览器侧也安全 import |
| `./contract` | 连接契约与类型（`DbConnection` / `DbStrategy` / `OrmSession` …） | 需要按结构收窄的包 |
| `./postgres` / `./sqljs` | 两套驱动 | 装配层显式注册 |
| `./sqlite-file-writer` | sql.js 落盘端口 | 宿主 / 桌面壳 |
| `./embeds` | `applyPatches()`，必须在任何模型定义前执行 | 装配层 |

**不要**在 `./shared` 里写任何 `import`：它被浏览器图引用，一旦引入 `pg` /
`sql.js` / `@deepseek-ai/cordis`，那半边的打包路径就会被驱动污染。

## 2026-12-06 合并进来的两半

本包原先是三个包，合并之后**只剩一个**：

| 旧包 | 搬到这里 | 为什么 |
| --- | --- | --- |
| `@zjarlin/platform-db`（`shared/index.ts`） | `backend/vocabulary.ts`（`./shared` 出口） | 那个包的另一半（连接原语 + 驱动表）已由本包与 `system-database` 各自吃掉，只剩 190 行纯函数还有消费者 |
| `@zjarlin/ts-grm-ext`（`backend/{index,save,meta}.ts`） | `backend/save/{index,one,plan}.ts` | 它只用本包的 `Db` / `DbStrategy` / `placeholderOf`；分居两包时「按模型写」有两套元数据反查（`saveModel` 与 `writes()`），改一处不知道另一处 |

### 合并后 `save` 一族的入口

| 导出 | 说明 |
| --- | --- |
| `save(db, input, obj, options?)` | 单条写。`options.root` 缺省 `UPSERT`；给了 `options.view` 就回读并带 `data` |
| `save(db, input, objs, options?)` | 批量写。逐条**串行**，`$total` 是求和 |
| `saveOnSession(db, session)` | 事务内的 `save`。**必须**用它，不能 `db.transaction(() => save(db, …))` |
| `saveModel(db, model, obj, options?)` | 按模型写。语义与 `save` 相同，计划从 `Entity` 元数据推 |
| `saveModelOnSession(db, session)` | 事务内的 `saveModel` |
| `saveNamed(db, modelName, obj, options?)` | 按模型名写（手里只有名字时用） |
| `saveNamedOnSession(db, session)` | 事务内的 `saveNamed`；一次事务里同名多次调用只反查一次元数据 |
| `planOf` / `planOfModel` | 从 Input / 模型读出写入计划（诊断与测试用） |
| `saveOne` / `saveOneWithPlan` | 一条记录的分派核心；`save` 的批量只是循环它 |

上游 `@ts-grm/sql` 的 `SqlClient.save()` 至今仍是 `throw new Error("UnsupportedOperation")`
（`tests/save/upstream-save.test.ts` 是这条的到期闹钟）。它落地后：

- `save/one.ts` 退化成一次转交，**调用点一处不动**（签名逐字同形）；
- `saveModel` / `saveNamed` 继续存在 —— 上游只收 `dto.input(...)` 的产物，
  按模型 / 按名字的入口没有对应物；退场配方钉在 `tests/save/upstream-handoff.test.ts`。

## 连接所有权：`useConnection()` 是**借入**

`Db.useConnection(connection)` 把调用方开好的连接登记进来，但**不接管所有权**：
`ctx.effect` 的 disposer 与 `invalidate()` 都跳过借入的连接，只有驱动自己 `connect()`
出来的那条才会被关。

这不是猜的，是生产启动次序逼出来的：`migrate → connect → prepare → listen`。
`prepare`（管理员口令门禁）临时装一个 `Db`、跑完 `dispose()`，之后 `listen` 阶段的
`createApp()` 要用**同一条**连接。借入的连接被关掉时，第一条业务查询报
`Cannot use a pool after calling end on the pool` —— 症状与「门禁跑过」看着毫无关系。

## `withNaming()`：命名覆盖必须跟着连接走

借来的连接是调用方建的，`config.options.naming` 的覆盖（例如
`SystemConfig.key → config_key`）不在它身上；直接用会让生成的 SQL 退回默认规则。
实测症状：`/infra/config/page` 500，`no such column: tb_1_.key`（真表列名 `config_key`）。

所以 `DbConnection.withNaming?(overrides)` 是**同一份连接资源上的另一个标识符视图**
（`close()` 是空操作），`Db.useConnection()` 按 `config.options.naming` 套一层再登记。
新增驱动必须实现它；没实现时 `Db` 抛装配错误而不是静默退回默认命名 —— 后者会让例外列
在「某个部署形态下」才出错。

`NamingOverrides.tables` / `.columns` 是 `| undefined`（`exactOptionalPropertyTypes`
下 zod 的校验结果传不进去）。

## `Config.options` 必须声明驱动会读的每一个键

zod 的 `.object()` 默认**剥掉**未声明的键。所以漏声明 `location` / `persistWriter` /
`fileReader` / `databaseBytes` / `sqlJs` 的后果不是类型报错，而是「宿主传了，
驱动看到 `undefined`」—— 落盘变空操作，重启数据全没。新增连接参数时先改
`Config.options`，再改驱动。

## `sql.js@1.16.0` 抛的错误没有 `code`

上游那版的 `handleError` 只做 `throw Error(message)`，`f.code = F[p]` 是 1.17 才加的。
因此 `backend/errors.ts` 的写失败分类里：

- **码分支**在 1.16 上永远走不到；
- **文案分支**（`/UNIQUE constraint failed/i` 之类）是 1.16 上的唯一路径。

两者都保留：码更精确，文案兜住别的 SQLite 实现。用例断言要断**分类结果 + 文案**，
不要去断 `code` —— 那是在断上游版本，换机就红。

## `tryLock`：跨进程互斥是**连接**的能力，不是注入进来的服务

`DbConnection.tryLock?<T>(key, block): Promise<T | null>` 与 `Db.tryLock(key, block, driver?)`
是这条能力的唯一入口。签名与 Kotlin `DatabaseLock.tryExecute` 的 `T?` 同形：

- **`null` 表示没拿到锁**，所以 `0` / `''` / `false` 都是合法结果。
  写成 `if (!result)` 的调用方会把「拿到锁但结果是 0」误判成落选。
- **不等待**。等待会把一次并发变成长事务排队，而这类锁的用途（整表同步、采集选主）
  本来就该「要么我跑、要么你跑」。
- 驱动没实现时 `Db.tryLock` **抛错**，不静默放行 —— 静默放行的后果是多实例下
  同一个任务跑两遍，而重复落库不可逆、排查时只能靠对数。

两种方言的实现要点（都是踩过的）：

| 方言 | 必须 | 否则 |
| --- | --- | --- |
| PostgreSQL | 取**专属会话**（`pool.connect()`）再 `pg_try_advisory_lock`，`finally` 里 unlock + `release()` | ① 在 `transaction()` 里另发语句：锁留在**归还池**的连接上，第一次成功、之后永久拿不到；② 少 `release()`：第 `max+1` 次挂到 `connectionTimeoutMillis` |
| sql.js | 键集合按**库句柄**分（`WeakMap<SqlJsDatabase, Set<string>>`） | 按连接对象分会允许 `withNaming()` 造出的第二个视图同时进同一把锁 |

用例在 `tests/lock.test.ts`（8 条）：PG 那半条用两条**独立** `Db`（各自一个池）= 两个实例，
是真跨进程证据；sql.js 那半条只写「同库的两个视图」，**不要**当成跨进程证据 ——
把它伪装成跨进程证明会让下一个人以为「桌面交付也有跨实例保护」。

想加「长期当选」的语义（`while (isActive) { … }` 那种）不要在这里加循环：
用 `@zjarlin/iot-assembly-ui/backend/worker` 的 `LeaderLoop`，它把
「持锁跑完 block」翻译成「当选 → setup → run → 退位重试」。

## 表结构内省：`introspect.ts`（方言分支只此一处）

`tableNamesOf()` / `tableColumnsOf()` / `tableSchemaOf()` / `tableSchemasOf()` 回答「库里有什么表、
一张表长什么样」。两个消费者：契约驱动 CRUD（`system-contract-crud` 的 18 个基址）与运行期 CRUD 的
**零代码登记**（`system-runtime-crud` 的 `/tables` 与 `/registration/draft`）。

**要一次拿全库就用 `tableSchemasOf()`，不要自己 `for (name of tableNamesOf()) tableSchemaOf()`。**
2026-12-04 实测：逐表在本机 151 张表约 60ms，验收库在另一台机器上时每条往返 ~26ms，
158 张表 **4.1–4.3s** —— 而那是「点登记资源」的第一个页面。PG 侧它是一条
`information_schema.columns` 再分组，SQLite 侧仍逐表（进程内 `pragma`，没有往返）。
`tests/introspect.test.ts` 两个方言各有一条「批量 ≡ 逐表」逐表 `toEqual`：
**加字段（例如新的 `referencedTable` 那种）时两条路径共用 `POSTGRES_COLUMN_FIELDS`，
不要各写一份 `select` 列表** —— 漏一列的后果是「清单说库里没这张表」，
2026-12-04 真的发生过（`cea91772`：批量路径没有 `select c.table_name`，158 张表全部 0 列、
草案全部 `table-missing`），而 HTTP 全是 200，页面照样能开。

**不要再在功能包里写第二份内省。** 2026-12 之前它只存在 `system-contract-crud`，两处各写一份的
代价不是「多几个文件」：`information_schema` 与 `pragma` 的类型词表不同，两份归一化迟早分叉，
症状是「同一张表在契约读侧与运行期 CRUD 上类型不同」。

四条判断，每条都有实测来源（`tests/introspect.test.ts` 双方言各跑一遍）：

| 判断 | 为什么 |
| --- | --- |
| `generated` 认 identity / `nextval(` / SQLite 的 rowid 别名 | 它是登记里 `storage.create` 的唯一正确来源 |
| `generatedAlways` 单独一位（只有 PG 能真） | `GENERATED ALWAYS` 显式提交值报 `428C9`（SQLSTATE **42** 类，不是 23 类）→ `classifyDbWriteFailureOf()` 判 `rejected` → 500。这一位让「必然失败」能在登记期就说 |
| SQLite 判库生成**不看** `AUTOINCREMENT` | 按 DDL 出现 `AUTOINCREMENT` 判会**整张表**的列都变 `generated: true`（`label` / `note` 也是），登记草案把每列写成 `create: false`，整表只读。判据只能是「单列主键 + 声明类型是 INTEGER」 |
| SQLite 的主键列 `nullable` 恒 false | `pragma table_info` 对 `INTEGER PRIMARY KEY` 报 `notnull = 0`（给 NULL 会被替换成新号），但那一列**永远读不出 NULL**。照抄会让同一张表在 SQLite 与 PG 上生成两份不同的草案 |

`storageTypeOf()` 返回 `undefined` = 运行期 CRUD 表达不了这一列（`bytea` / 数组 / 自定义 enum）。
**不要猜一个 `string`**：猜错的症状是「写进去了、读出来是 `[object Object]`」，而登记人没有任何
线索知道该怪哪一层。

本文件里的裸 SQL 不违背「业务代码零裸 SQL」：内省语句没有可移植写法（`pragma` 不是 SQL 标准，
PG 也没有 `pragma`），而这里没有业务。

## 两处方言归一：都不许在调用点各写一份

| 归一 | 文件 | 为什么必须在包里 |
| --- | --- | --- |
| `like` / `ilike` 的 `escape '\\'` | `backend/like.ts` | SQLite 默认不认反斜杠、PG 默认认 —— 同一份模式两侧给不同结果 |
| `ORDER BY` 的 `nulls first/last` | `backend/order.ts` + `backend/order-executor.ts` | PG 把 NULL 当最大、SQLite 当最小 —— 同一个 `?orderBy=` 两侧给不同第一页 |

`order.ts` 是**判据**（照 PG），`order-executor.ts` 是**兜底**：上游
`@ts-grm/sql` 0.0.13 / 0.0.14 渲染 `nulls first/last` 时丢了一个前导空格
（`ascnulls last`），两个方言都报语法错，而报错指不到这里 —— sqlite 形态上
**连登录都 500**。所以在 `executorCreator`（上游官方扩展点）上包一层，三条执行入口全过。

- 四个 `ORDER BY` 出口（`page` / `select` / `read` / `query`）都走 `order.ts` 的同一份判据，
  不许在调用点另写一份。
- 上游补上空格之后，`order-executor.ts` 与两个驱动里的那一行可以整块删掉，
  调用方一行不改。删之前先看 `tests/order-executor.test.ts` 仍然绿的判据是什么。
- 不要在 `node_modules` 里手改：`bun install` 之后补丁消失，症状是「本地绿、CI 红」
  （本轮实测过一次：`dist/index.mjs` 被改过、`dist/index.cjs` 没有）。

## 与 `system-database` 的分工

| 阶段 | 谁 | 用什么 |
| --- | --- | --- |
| 建表之前（Flyway 迁移、启动门禁） | `@zjarlin/system-database` | 它自己的连接原语（PG + sql.js） |
| 建表之后（业务读写） | 本包 | `Db` 端口 + `save` 一族 |

**不要**把迁移执行器搬进来：`Db` 是「模型注册表 + ts-grm 客户端」的服务，而迁移发生在
任何模型存在之前。两边共用的是方言与占位符的**判据**（`./shared` 的
`DB_DIALECTS` / `toDialectPlaceholders`），不是实现。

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
- `bun test tests` 跑全量，`bun test tests/save` 只跑写侧。
- 两组用例的门控**不一样**，别混：
  - `tests/connection/postgres.test.ts` 那组默认**跳过**，显式给 `TS_PG_URL` 才连库。
  - 其余双方言用例（`read` / `select` / `lock` …）走 `tests/support/harness.ts`，
    **无条件**连 `127.0.0.1:55432`：它们本地跑不了就直接红，而不是静默少一半覆盖。
     本机实测：无 env **131 pass / 6 skip / 0 fail**（29 文件），
     有 env **137 pass / 0 fail / 1255 expect()**。**同一条命令不要并发跑两份**。
