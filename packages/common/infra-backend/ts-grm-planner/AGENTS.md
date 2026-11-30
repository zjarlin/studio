# ts-grm-planner Agent 使用指南

`@zjarlin/ts-grm-planner` 是**增量迁移规划器**：读真库 + 比 ts-grm 模型，算出「要改什么」，
产出 Flyway 命名的增量 SQL。

**它只做「算」。不记账、不执行、不新增历史表。** 执行与记账的唯一归属是
`@zjarlin/system-database/backend` 的 Flyway 兼容引擎（认 `flyway_schema_history`，
本仓已运行 425 条）。打包收口在宿主 `backend-ts/scripts/bundle-migrations.ts`。

## 适用场景

- 想在**动手改库之前**知道「模型与真库差在哪」。
- 想生成一份可直接进 `migrations/host/postgres/` 的增量 SQL（`V<版本>__<描述>.sql`）。
- 想在 CI 里做漂移门禁（`compare()` 永不抛错，连 DDL 表达不了的差异也拿得到）。
- 想删掉某张**模型外的**表（迁移链建的历史表、跑废的实验表）：`--prune <表名>`。

## 不适用场景（请勿绕过边界）

| 不要做 | 为什么 | 该做什么 |
| --- | --- | --- |
| 用本包执行迁移 | 会造成「一个库两本账」（`_migrations` vs `flyway_schema_history`），出问题先要判断哪本准 | `system-database` 的迁移引擎 |
| 用本包建 `_migrations` 表或加锁 | 同上；锁与事务语义已在引擎里 | 同上 |
| 用本包替代 `tgm`（上游 `ts-grm-migrate`）做 deploy | 上游 `deploy` 自带执行与记账，理由同上 | 本包的 `plan()` + 引擎 |
| 把 `destructive: 'allow'` 设成默认 | 删表/删列/改类型会进启动时**自动执行**的迁移 | 默认 `'reject'`；交付安全增量用 `'omit'` |
| 在 SQLite / MySQL 上跑本包 | 只有 PostgreSQL 的 introspector；上游那套 SQLite 实现已删（`dialect.ts` 文件头记了理由） | 直接写 SQLite 迁移 SQL（`migrations/host/sqlite/`） |
| 用 `--prune` 清 runtime crud 的表 | 那些表的生命周期归低代码（见下节） | 在低代码里删资源，或手工 `drop table` |

## 模型外的表默认不删（`pruneTables` / `--prune`）

这是本包唯一一处「删表」入口，也是最容易用错的地方，所以单独说。

**默认行为：一张都不删。** 库里有、模型里没有的表进 `result.ignored`
（受保护：既不 `drop` 也不 `alter`）。本仓库的形状是 151 张表 / 模型 59 张 /
模型外 92 张 —— `platform_agent` 8、`iot_notify` 7、`iot_rule` 7、`iot_device` 5、
`iot_patrol` 5、`iot_simulator` 5、`system_oauth2` 5 …… 它们**全部由历史迁移链管理**，
没有一张是「模型漏了」。

**要删必须逐张点名：**

```bash
bun run db:plan --prune old_experiment_table              # 只报，不落盘
bun run db:plan --prune a,b --write --why "退役 x"          # 两张，落盘
```

| 约束 | 为什么 |
| --- | --- |
| 不接受 `pruneTables: true` | 「删掉模型之外的一切」在这个库上等于一次删 92 张表。删除必须是**逐张的决定**，不是一个开关 |
| 不接受前缀 | 前缀把「点一张」放大成「点这一类」——本包已经踩过一次（见下方 `iot_device` / `iot_device_data`） |
| 与受管表重叠直接抛错 | 「删一张模型正在管理的表」语义自相矛盾：模型要么声明它（比列），要么不声明（才该删）。模糊通过的症状是 `--prune iot_device` 把一张有列漂移的业务表整个删了 |
| 不受 `destructive` 拦 | `destructive` 防的是**意外**（模型少声明一列）。点名删除是**声明过的意图**。若被 `'reject'` 拦 → 点一张表就整次抛错；若被 `'omit'` 摘 → 点了名却什么都没删。两种都是「开关拨了但没反应」 |
| 幂等：点一张已不存在的表 | 不产出语句、不进 `pruned`。否则第二次规划会永远报一条不存在的删除 |
| `pruned` 逐张列进 `summarize()` | 删表是全库最不可逆的一步，汇总成「N 条 drop」不够 —— 人要在执行前看见具体哪几张 |

**读范围必须覆盖待删表。** `PostgresIntrospector({ tables })` 是把范围下推到 SQL 的
白名单，名单外的表连列都不读 —— 于是「plan 说要删 `x`，introspector 没读 `x`」
会变成**静默什么都不做**（没有报错、没有语句，只是那张表还在）。所以：

```ts
const scope = plannerScope({ tables: modelTables, pruneTables: ['old_table'] })
new PostgresIntrospector({ query, tables: scope.readScope.tables })   // 读侧
plan({ managed: scope.managed, pruneTables: scope.pruneTables })      // 算侧
```

`readScope.tables = 模型表 ∪ 待删表`，`managed.tables` 仍**只含**模型表。
这是 `structuralTables` 那个「必须传两次」陷阱的可修版本：从同一个对象派生就不会漏。

### 运行期动态表（runtime crud）不需要建 ts-grm 模型，也不需要 `--prune`

低代码建的表，表名来自 `runtime_resource.definition.table` —— 管理员在界面上填的
**任意标识符，没有统一前缀**（`runtime_crud_` 只是测试夹具里编的一个名字，代码里不存在）。
这些表由低代码自己建、自己删，走 `db.pages()/selects()/inserts()/updates()/deletes()`
五条只读描述符的端口。

所以：

- **不要**为它们建模型。模型是「编译期就知道了的表清单」，而它们的表名要到运行时
  才从 `runtime_resource` 读出来；给它们建模型只会让「模型是唯一真相」这条不成立。
- **不要**用 `--prune` 清它们。它们的生命周期归低代码，`--prune` 是给「历史迁移链建的、
  现在确实不要了的表」用的。
- 也不要用 `prefixes` 把它们圈进受管范围：没有稳定前缀可圈（见 `ManagedScope.prefixes`
  的注释 —— 里头的 `runtime_crud_` 是举例，不是本仓的约定）。

## 与上游 `ts-grm-migrate` 的差异（fork 的全部理由）

`backend/` 的 introspector / differ / DDL 生成器来自
[guico52/ts-grm-migrate](https://github.com/guico52/ts-grm-migrate)（Apache-2.0，逐文件的出处见各文件头 `@see`），
本仓改的是**语义**。八处差异，每一处都对应真库实测踩到的缺陷：

| # | 差异 | 落点 | 不加会怎样 |
| --- | --- | --- | --- |
| 1 | 受管范围：全名 + 前缀**两个字段** | `planner.ts` 的 `ManagedScope` | 模型 59 张 / 库 150 张，91 张历史表被判 DROP；且本仓有 `iot_device` 与 `iot_device_data` 互为前缀，全名走 `startsWith` 会误删 8 张 |
| 2 | 受管**约束种类** | `schema/model.ts` 的 `managedConstraintKinds` | ts-grm 模型只能表达主键，库里的 16 个外键 / 4 个唯一 / 13 个 CHECK 全被判「模型要求删除」 |
| 3 | 破坏性三态 `reject`/`omit`/`allow` | `planner.ts` 的 `destructive` | 布尔只有「全要」「全不要」，而实际状态是「安全增量与待裁决缺口同时存在」 |
| 4 | 结构性表只比列 | `planner.ts` 的 `structuralTables` | 分区表（`iot_aggregate_telemetry`）会被当普通表重建，或生成 CREATE TABLE |
| 5 | 描述符补目标态 | `schema/descriptors.ts` | 7 张复合主键表建不出模型（`model()` 只收一个 idKey），被判成「库多出 7 张表」 |
| 6 | 类型可表达性分级 | `schema/types.ts` 的 `compareTypes()` | 模型只有 6 个类型词，库里 `timestamp`/`jsonb`/`uuid` 被压扁成 `varchar`，上游会一律 alter |
| 7 | 列默认值不默认管理 | `schema/adapter.ts` 的 `columnDefaultsManaged` | 「模型没写 default」= 「删掉库里 default」，实测 30 余条 `drop default` |
| 8 | 模型外的表默认不删，删需逐张点名 | `planner.ts` 的 `pruneTables` | 上游「模型里没有 = 该删」，在 151 表 / 59 模型的库上一次删 92 张历史表 |

另外两处是上游 bug（已在本包修好，注释里有实测记录）：

- `toPhysicalName()` 剥引号后未折叠大小写 → `"KEY"` 得到大写 `KEY`，而库里是 `key`。
- `autoIncrement` 进了 `changed` 判定但 PG 表达不了 → 产出空 ALTER 并让整次规划抛错。

## 公共 API 与最小示例

### 只算差异（CI 门禁，永不抛错）

```ts
import { compare } from '@zjarlin/ts-grm-planner/backend'

const result = await compare({
  introspector: new PostgresIntrospector({ query: pool, tables, structuralTables }),
  ddl: new PostgresDdlGenerator(),
  managed: { tables: modelDescriptors().map((d) => d.tableName) },
  structuralTables,
  targetSchema: async () => ({ tables: [...] }),
})
// result.diff.changes / result.diff.destructive / result.drift 都完整，不会因为是
// 「DDL 表达不了」就抛错 —— 人恰恰需要看清单来决定手工迁移怎么写。
```

### 交付安全增量（只写文件）

```ts
import { plan, renderFlywayFile, flywayVersion, nextVersionAfter } from '@zjarlin/ts-grm-planner/backend'

const result = await plan({ ...same, destructive: 'omit' })
if (result.statements.length > 0) {
  const at = nextVersionAfter('migrations/host/postgres', new Date())
  const file = renderFlywayFile(result, { version: flywayVersion(at), description: 'why, not what' })
  await writeFile(`migrations/host/postgres/${file.filename}`, file.sql)
}
// result.withheld 里是被摘掉的破坏性变更 —— **必须**打印出来，否则模型缺口会失联。
```

完整可运行的调用方见宿主 `backend-ts/scripts/plan-migrations.ts`（`bun run db:plan`）。

### 补齐 `createSchema()` 看不到的表

```ts
import { descriptorsToSchema, tableDefsToSchema } from '@zjarlin/ts-grm-planner/backend'

// 建成模型的那批：走 ts-grm 自己
const modeled = tableDefsToSchema(tableDefs, driver, { columnDefaultsManaged: false })
// 建不出模型的那批（复合主键）：走描述符投影
const unmodeled = descriptorsToSchema(descriptors, driver, { tables: skipped, columnDefaultsManaged: false })
const target = { tables: [...modeled.tables, ...unmodeled.tables] }
```

## 调用方必须做对的两件事

这两条**不在**本包里，但漏掉会让规划器报出假差异。踩过一次：

1. **命名覆盖要交给 ts-grm client**。`SystemConfig.key → config_key`、
   `IotNode.createTime → created_at` 这类例外只存在于描述符里；`model(...)` 的 `ctx.table()`
   只接管**表名**，列名一律由连接的命名策略翻译。
   ```ts
   const client = newSqlClient(driver, {
     entityManager,
     strategy: namingWithOverrides(namingOverridesOfDescriptors(descriptors)),
   })
   ```
   漏传的症状很有误导性：目标态少了 `config_key`、多了 `KEY`，于是生成
   「drop config_key / add key」两条 —— 看起来像库错了。

2. **`structuralTables` 要传两次**。`PostgresIntrospector` 那次是「放宽读取」
   （不因分区/继承抛错、且要把列读进来），`plan()` 那次是「拦住 DDL」。
   职责不同不能合并：只想放宽读取时不该顺带放宽 DDL。

## 生命周期与错误处理

- `compare()` **永不抛错**（除非连库/catalog 读取失败）。它给出的 `drift` 就是「DDL 表达不了
  的部分」的清单。
- `plan()` 可能抛 `DestructivePlanError`（`destructive: 'reject'` 时有破坏性变更）。
  错误对象带 `changes: ReadonlyArray<DestructiveChange>`，可直接渲染成人话
  （`describeDestructive()`）。
- `renderFlywayFile()` 拒绝空结果 —— 空迁移会让 checksum 与历史失去意义。
- 所有产出都**只写文件**；本包没有任何函数会改库。写文件的调用方应先人工审查。

## 依赖

| 包 | 用途 |
| --- | --- |
| `@ts-grm/core` / `@ts-grm/sql` | 模型构造与 `createSchema()` 的结构读取 |
| `ts-grm-patches` | `default` / `autoIncrement` 的 prop 读取器（`schema/patches.ts` 结构化探测，缺了不崩） |
| `pg`（peer，可选） | `PostgresIntrospector` 的查询能力，实际由调用方注入 |

不依赖 `@zjarlin/entity-model` / `@zjarlin/grm-db`：本包是通用基础设施，那两个是业务实体与
ORM 端口层，反向依赖会成环。描述符形状靠**结构匹配**（见 `schema/descriptors.ts` 的
`ModelTableDescriptor`）。

## 验证命令

```bash
cd studio/packages/common/infra-backend/ts-grm-planner
bun x tsc --noEmit -p tsconfig.json   # 类型检查
bun test tests                         # 73 条用例，全部不需要数据库
```

真库端到端（需要 `pg-tst-252`，`127.0.0.1:55432`）：

```bash
cd backend-ts
# 空库验收：先用完整迁移链建一个干净库
DB_DIALECT=postgres DATABASE_URL=postgresql://tst:tst@127.0.0.1:55432/<fresh_db> bun src/cli.ts migrate
# 规划：干净库上安全增量应当为空
DB_DIALECT=postgres DATABASE_URL=postgresql://tst:tst@127.0.0.1:55432/<fresh_db> bun run db:plan
```

## 测试位置

`tests/*.test.ts`，不与源码同目录（`feature-package-check` 第十五条会拦）：

- `planner.test.ts` —— 受管范围、破坏性三态、Flyway 产出
- `scope-leak.test.ts` —— 全名/前缀泄漏、约束种类、结构性表（**全部来自真库实测**）
- `prune.test.ts` —— 强制删除开关：默认不删、点名才删、与受管范围重叠即拒、
  `readScope` 必须覆盖待删表（**形状取自真库的 151 表 / 92 张模型外表**）
- `types.test.ts` —— `compareTypes()` 的偏序表
- `descriptors.test.ts` —— 复合主键表的描述符投影

## 修改本包时的判据

改 `differ.ts` / `planner.ts` 的任何过滤条件之前，先问：**它会不会把「管这一张」放大成
「管这一类」**。本包两次真事故都是这个形状（全名当 `startsWith`、约束种类不区分），
症状都要到真库上才显形。`scope-leak.test.ts` 就是为它们建的。

改 `pruneTables` 相关逻辑之前再问一句：**这次改动会不会让「点名删一张」变成
「默认删一批」**？那是同一种放大，只是入口在 `--prune` 而不是 scope 匹配。
