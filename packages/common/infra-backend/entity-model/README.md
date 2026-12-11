# @zjarlin/entity-model

系统域实体模型：`SYSTEM_ENTITIES` 里 18 张系统表的**纯数据列声明**，加上方言安全的数值归一。

实体按**列能力（trait）组合**声明，而不是继承一份固定的 `BaseEntity`：
`SNOWFLAKE_ID` / `CREATE_TIME` / `UPDATE_TIME` / `AUDIT_STAFF` / `TENANT` / `LOGICAL_DELETED`
各自是一项纯数据能力，「有些表只要创建时间」「有些表只要 id」都是按需取子集。
整份模型可 JSON 往返（`descriptorOf()` / `entityFromDescriptor()`），供低代码侧编辑。

本包是**声明层**：不建连接、不发 SQL、不含 relations 加载与 DDL 生成（零基础设施依赖；
唯一的运行期依赖 `@zjarlin/cordis-ext` 只用于在 `./entities` 出口里登记
`@Single(EntityContribution)`，容器本身不在这里）。
读走 `@zjarlin/tgm-ext` 的 `queries()` / `selects()` / `view()`（见该包
[`backend/index.ts`](../tgm-ext/backend/index.ts) 的 `Db` 类），
写走 [`@zjarlin/tgm-ext`](../tgm-ext/AGENTS.md) 的 `save` / `saveModel`。
维护与扩展规则见 [AGENTS.md](AGENTS.md)。

## 为什么单独成包

`tgm-ext` 是**与业务无关的 ORM 端口**（驱动注册表、模型、方言策略），它不认识
`system_dept`；而实体是「系统域」的领域知识，随 Kotlin `lib/system/audit-model` 一起演进。
把两者混在一起，会让「换一个宿主 / 换一套表」变成改平台核心。

把实体放在功能包里也不可行：`system-area` 要 `Area`、`system-user` 要
`SystemDept` / `SystemRole` / `SystemMenu`，`system-foundation` 要 `DictType` / `SystemConfig`。
按功能包各放一半会得到 18 个共用实体的三份声明，而三份声明的列类型一旦漂移，
症状是「某个模块读出来的编号少了三位」，不是编译错。

## 公共 API

| 分组 | 导出 | 说明 |
| --- | --- | --- |
| 实体 | `SYSTEM_ENTITIES` | 全部 18 个实体，按登记顺序（顺序只影响 `INSERT` 的列序） |
| 实体 | `SystemDept` `SystemUser` `SystemMenu` `SystemRole` `Area` `Post` `DictData` `DictType` `SystemConfig` `MenuMetadata` `LowcodeRuntimeContract` `RuntimeResource` `RoleMenuMapping` `SystemUserRole` `SystemUserDept` `SystemUserPost` `SystemUserPreference` | 单表声明（`query(` 的模型名就是它的 `name`） |
| 声明 | `defineEntity(name, table, traits, columns)` | trait 序列 + 自有列 → `EntityDefinition`（trait 已展开） |
| 声明 | `traitsOf(columns)` / `descriptorOf(definition)` / `entityFromDescriptor(descriptor)` | 反推能力 / 折叠成可 JSON 往返的形态 / 重建 |
| 声明 | `columnNameOf(prop)` | 驼峰转蛇形（本域 151 列里 150 列成立，唯一例外显式覆盖） |
| 声明 | `SYSTEM_ENTITY_TRAITS` | 模型名 → 这张表的能力清单（低代码编辑器据此决定某列能不能关） |
| 桥 | `grmModelOf(definition)` / `grmModelOfDescriptor(descriptor)` / `grmModelsOf(definitions)` | → `@zjarlin/tgm-ext` 的 `ModelDescriptor` 形状（**按结构匹配，两个包互不 import**） |
| 归一 | `longText` `intOf` `textOf` `optionalText` `decimalText` `boolOf` `boolOrNull` `dateTimeText` `dateText` `jsonOf` `longSetOf` `longSetLiteralOf` `javaHashSetOrder` | 驱动交回的原始值 → 协议形状 |
| 写 | `bindId(value)` | 编号绑定成字符串；越界 number 直接抛 |
| 判据 | `castText(expression)` / `isIdentifierColumn(column)` | 编号 CAST 规则的**原文**，供诊断、迁移对拍与 `tgm-ext` 用例引用同一份常量 |

## 数据形状

```ts
export interface EntityDefinition {
  readonly name: string          // 也是 tgm-ext 的 db.modelNamed() 名字
  readonly tableName: string
  readonly columns: Readonly<Record<string, EntityColumn>>   // trait 已展开
}

export interface EntityColumn {
  readonly type: "bigint" | "varchar" | "integer" | "boolean" | "simple-json" | "double precision"
  readonly name: string          // 库里的列名（不是属性名），声明时就算好
  readonly primary?: boolean
  readonly nullable?: boolean    // 省略 = NOT NULL（与 SQL DDL 一致）
  readonly default?: string | number | boolean   // 只允许字面量，函数位类型上就不存在
}
```

## 为什么读侧不自己 cast

这是本包不再提供 `castIdentifiers` / `ConditionBuilder` 的原因：那些辅助长在 TypeORM 的
`QueryBuilder` 上。换成 ts-grm 之后同一套结论由 `tgm-ext` 承担 —— 它的 `queries()` /
`selects()` / `view()` 都按描述符里的 `type: 'bigint'` 自动加 `cast(… as text)`。

结论本身没变，仍是本仓的地基（实测，typeorm 0.3.31 / sql.js 1.16 / pg 15.19，2026-11-24
于 okm252）：

| 事实 | sql.js | PostgreSQL |
| --- | --- | --- |
| 裸投影 `bigint` | ❌ 驱动层变 double，有损（`2080523674778288146` → `...288000`） | ✅ 字符串，精确 |
| `CAST(col AS TEXT)` 投影 | ✅ 精确 | ✅ 精确 |
| 以字符串写入 19 位编号 | ✅ 精确 | ✅ 精确 |
| `BIGINT` 列按 `Number()` 绑定 | ❌ 先舍入再绑定 | ❌ 同 |
| `IN (…)` 空数组 | `[]`（静默） | ❌ 抛 `syntax error at or near ")"` |

所以：**编号的精确性在 SQL 层解决，本包只管「哪些列算编号列」这条判据与最后一跳归一。**

## 实体声明约定

- **列集合以迁移 SQL 为准，不以 Kotlin 实体类为准。** 典型反例是 `system_area`：
  真库只建了 `id / name / type / parent_id` 四列，Kotlin 的 `AREA_TREE_FETCHER` 要
  `allScalarFields()`（含 `create_time`），在 182 上 `GET /system/area/tree` 直接 500。
  所以 `Area` 实体**刻意不声明**那五列。
- **不声明 `relations`。** 读侧全是显式列清单（为了 CAST 与键序），N+1 式加载用不上；
  `EntityColumn` 里也没有这个键，写了就抛。
- **不声明索引与外键约束。** DDL 归 Flyway，这里声明了也不生效，只会让人误以为
  「改实体就改了库」。
- **`Area.leafFlag` 是 Kotlin `@Formula`（`children.isEmpty()`），不是列；
  `SystemDept.leafFlag` 是持久列。** 两者同名反向，抄错会让整棵部门树都被当成叶子。

## 验证

本包**不连数据库**，所以没有方言夹具、不需要 `TS_PG_URL`、可以并行跑：

```bash
export PATH="/tmp/bun142/bun-linux-x64:$PATH"
cd studio/packages/common/infra-backend/entity-model && bun x tsc --noEmit -p tsconfig.json   # exit 0
cd studio/packages/common/infra-backend/entity-model && bun test tests                        # 39 pass / 0 fail / 878 expect
```

真库那一侧的闭环（两种方言 × 真实迁移链 × 全部 18 张表的列集合）在宿主：

```bash
cd backend-ts && bun test tests/database/entity-model-bridge.test.ts
```

消费方的回归：

```bash
cd studio/packages/common/infra-backend/tgm-ext && bun test tests && bun x tsc --noEmit -p tsconfig.json
cd studio/packages/system/system-area && bun test tests && bun x tsc --noEmit -p tsconfig.json
cd backend-ts && bun run typecheck && bun test tests
```
