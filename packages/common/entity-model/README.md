# @zjarlin/entity-model

系统域实体模型：16 张系统表的 TypeORM `EntitySchema`，加上方言安全的读写辅助。

实体按**列能力（trait）组合**声明，而不是继承一份固定的 `BaseEntity`：
`SNOWFLAKE_ID` / `CREATE_TIME` / `UPDATE_TIME` / `AUDIT_STAFF` / `TENANT` / `LOGICAL_DELETED`
各自是一项纯数据能力，「有些表只要创建时间」「有些表只要 id」都是按需取子集。
整份模型可 JSON 往返（`descriptorOf()` / `entityFromDescriptor()`），供低代码侧编辑。
本包是**持久化工具层**：不含 relations 加载、Unit of Work 与 DDL 生成。
**后端业务访问数据库的唯一入口** —— 功能包不再手写 `SELECT` / `INSERT` 字符串。
维护与扩展规则见 [AGENTS.md](AGENTS.md)。

## 为什么单独成包

`platform-db` 是**与业务无关的连接能力**（驱动注册表、连接池、实体注册表），它不认识
`system_dept`；而实体是「系统域」的领域知识，随 Kotlin `lib/system/audit-model` 一起演进。
把两者混在一起，会让「换一个宿主 / 换一套表」变成改平台核心。

把实体放在功能包里也不可行：`system-area` 要 `Area`、`system-user` 要
`SystemDept` / `SystemRole` / `SystemMenu`，`system-foundation` 要 `DictType` / `SystemConfig`。
按功能包各放一半会得到 16 个共用实体的三份声明，而三份声明的列类型一旦漂移，
症状是「某个模块读出来的编号少了三位」，不是编译错。

## 公共 API

| 分组 | 导出 | 说明 |
| --- | --- | --- |
| 实体 | `SYSTEM_ENTITIES` | 全部 16 个实体，按登记顺序（顺序不影响建表） |
| 实体 | `SystemDept` `SystemUser` `SystemMenu` `SystemRole` `Area` `Post` `DictData` `DictType` `SystemConfig` `MenuMetadata` `LowcodeRuntimeContract` `RuntimeResource` `RoleMenuMapping` `SystemUserRole` `SystemUserDept` `SystemUserPost` | 单表引用（`getRepository(SystemDept)` 与 `getRepository('SystemDept')` 等价） |
| 读 | `castText(alias, prop)` | `CAST(alias.prop AS TEXT)`，属性名由 TypeORM 翻成列名 |
| 读 | `selectCastText(qb, alias, props, aliasNames?)` | 批量加 CAST 投影，别名默认逐字等于属性名 |
| 读 | `identifierProperties(metadata)` / `castIdentifiers(qb, alias, metadata, aliasNames?)` | 按元数据自动取「主键 + 所有 `bigint`」列，不会漏列 |
| 读 | `metadataOf(manager, entity)` | 取实体元数据（绕开 `QueryBuilder.connection` 的 `protected`） |
| 读 | `ConditionBuilder` / `NO_MATCH` / `rowsIn(qb, column, values)` | 动态条件拼装、空集恒假谓词、`IN` 批量取回 |
| 读 | `applyPage(qb, pageNo, pageSize)` / `isUnlimitedPageSize(size)` | 分页；`-1` / `0` / `2147483647` 都是「不限量」 |
| 写 | `bindId(value)` | 编号绑定成字符串；越界 number 直接抛 |
| 写 | `changeSetOf(patch)` | 部分更新列集；空对象回 `null` |
| 写 | `affectedOf(result)` | `UpdateResult.affected` 归一成 `number`（`null` → `0`） |
| 写 | `inTransaction(manager, fn)` / `repoOf(manager, target)` | 事务（事务内嵌套走 savepoint）、取仓库 |
| 写 | `conflictedColumns(error)` | 唯一键冲突的列名（PostgreSQL / sql.js 两种文案） |
| 归一 | `longText` `intOf` `textOf` `optionalText` `decimalText` `boolOf` `boolOrNull` `dateTimeText` `dateText` `jsonOf` `longSetOf` | 驱动交回的原始值 → 协议形状 |

## 为什么读侧不用 `find()`

这是本包存在的主要理由。同一份断言在两种方言上跑，**实测**（typeorm 0.3.31 /
sql.js 1.16 / pg 15.19，2026-11-24 于 okm252）：

| 事实 | sql.js | PostgreSQL |
| --- | --- | --- |
| 实体水合 `bigint`（`find()`） | ❌ 驱动层变 double，有损（`2080523674778288146` → `...288000`） | ✅ 字符串，精确 |
| `CAST(alias.prop AS TEXT)` 投影 | ✅ 精确 | ✅ 精确 |
| 以字符串写入 19 位编号 | ✅ 精确 | ✅ 精确 |
| `ILike` 操作符 | `UPPER() LIKE UPPER()` | `ILIKE` |
| `getCount()` | number | number |
| `IN (:...ids)` 空数组 | `[]`（静默） | ❌ 抛 `syntax error at or near ")"` |
| raw 投影不过 TypeORM 类型转换 | `leaf_flag` → `1` | → `true` |

结论：**实体只声明一次，读侧一律 raw 投影 + SQL 层 CAST，写侧以字符串绑编号。**
`find()` 在 PostgreSQL 上是对的、在 sql.js 上是错的，而单测夹具用小整数 —— 这正是
「单测全绿、真库查不回刚写的那行」的来源。

`CAST` 有个容易担心的点：TypeORM 会不会把 `CAST("d"."leafValue" AS TEXT)` 里的
**属性名**当列名发出去？实测**两种方言都翻译**成真实列名（`leaf_value`），
所以调用方写属性名即可。这条有专门的用例守着。

## 实体声明约定

- **列集合以迁移 SQL 为准，不以 Kotlin 实体类为准。** 典型反例是 `system_area`：
  真库只建了 `id / name / type / parent_id` 四列，Kotlin 的 `AREA_TREE_FETCHER` 要
  `allScalarFields()`（含 `create_time`），在 182 上 `GET /system/area/tree` 直接 500。
  所以 `Area` 实体**刻意不声明**那五列。
- **不声明 `relations`。** 读侧全是手写投影（为了 CAST 与键序），N+1 式加载用不上；
  声明了就要维护 `inverseSide`，一错就是运行时 `EntityPropertyNotFoundError`。
- **不声明索引与外键约束。** `synchronize` 永远是 `false`，声明了也不生效。
- **`Area.leafFlag` 是 Kotlin `@Formula`（`children.isEmpty()`），不是列；
  `SystemDept.leafFlag` 是持久列。** 两者同名反向，抄错会让整棵部门树都被当成叶子。

## 验证

本机只做编辑与只读静态核对，不装依赖、不跑测试；测试在 252 执行。

```bash
cd studio/packages/common/entity-model && bun test tests                            # 22 pass / 15 skip / 0 fail
cd studio/packages/common/entity-model && TS_PG_URL=postgresql://u:pw@127.0.0.1:55432/d bun test tests   # 37 pass / 0 fail / 96 expect
cd studio/packages/common/entity-model && bun x tsc --noEmit -p tsconfig.json      # exit 0
```

不给 `TS_PG_URL` 时 PostgreSQL 那 15 条自动 skip —— 本包要在 Mac、CI、嵌入式交付里
都能 `bun test` 通过。真库用 `docker run -d --name pg-orm-probe -e POSTGRES_USER=u
-e POSTGRES_PASSWORD=pw -e POSTGRES_DB=d -p 127.0.0.1:55432:5432 postgres:15-alpine`。

消费方的回归：

```bash
cd studio/packages/system/system-area && bun test tests && bun x tsc --noEmit -p tsconfig.json
cd backend-ts && bun run typecheck && bun test tests
```
