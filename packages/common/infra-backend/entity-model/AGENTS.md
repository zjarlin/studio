# entity-model Agent 使用指南

`@zjarlin/entity-model` 是 studio 的**系统域实体模型**：`SYSTEM_ENTITIES` 里 18 张系统表的
**纯数据列声明**，加上方言安全的数值归一函数。

**它是声明层，不是 ORM，也不碰连接。** 读走 `@zjarlin/tgm-ext` 的 `queries()` / `selects()` /
`view()`，写走 `@zjarlin/tgm-ext` 的 `save` / `saveModel`。本包**没有任何运行期依赖** ——
连数据库连接都不需要（见下面的「与 TypeORM 的关系：没有了」）。

## 与 TypeORM 的关系：没有了

本包原先导出 TypeORM 的 `EntitySchema` 实例，是全部读写路径的实体真相。换 ORM 之后
`EntitySchema` 的唯一目的地（TypeORM 元数据）**已无消费者**，所以声明收成了字面量
`EntityDefinition = { name, tableName, columns }`。

这一步不只是「删一个依赖」，它换来可核对性：

| | `EntitySchema` | `EntityDefinition` |
| --- | --- | --- |
| `JSON.stringify` 往返 | ❌ 带 `@instanceof` / `options.target` / 函数位 | ✅ 纯数据 |
| 存进 `runtime_resource.definition` 再读回来 | ❌ 读回来是普通对象，`options` 没了 | ✅ |
| 与 `EntityDescriptor` 一次 `toEqual` 比对 | ❌ 多一层 `options` 与函数 | ✅ |
| 谁能消费 | 只有 TypeORM | `tgm-ext`、低代码编辑器、迁移对拍脚本 |

低代码编辑器「改实体定义」那条路径**要求**纯数据：它把定义存进数据库、在另一个进程里
读回来重建。函数位在那里是 `undefined`。

## 列能力（trait）与可序列化声明

公共列不是一份固定的 `BaseEntity`，而是**按需组合的 trait**（`traits.ts`）：

```ts
export const SystemDept = defineEntity("SystemDept", "system_dept", [...BASE_AUDIT, TENANT], {
  leafFlag: { type: "boolean" },   // 列名由属性名推导，不必写 name
})
export const Area = defineEntity("Area", "system_area", [], { id: { type: "integer", primary: true }, ... })
```

- `BASE_ENTITY` = `[SNOWFLAKE_ID, CREATE_TIME, UPDATE_TIME]`、`BASE_AUDIT` 再加 `AUDIT_STAFF`。
  这只是**排好的序列**，不是基类：只要创建时间就写 `[SNOWFLAKE_ID, CREATE_TIME]`，
  只要主键就写 `[SNOWFLAKE_ID]`（复合主键映射表连主键 trait 都不套）。
- trait 是**纯数据**（`ColumnSpec.default` 只允许字面量），所以整份模型可以
  `JSON.stringify` 往返；`descriptorOf()` / `entityFromDescriptor()` 是这条保证的入口。
- `traitsOf()` 能从列定义反推「这张表有哪些能力」。低代码编辑器据此决定
  「更新时间这一列能不能关掉」—— 关不掉就说明模型里没有这个可寻址概念。
- 逻辑删除的 `readFilter` 挂在 `LOGICAL_DELETED` 上：列和「读侧必须补 `deleted <> 1`」
  是同一份声明，不会有人只加了列。**过滤谓词要显式当判据传**
  （`tgm-ext` 的 `FieldFilter { kind: 'notEquals', property: 'deleted', value: 1 }`），
  没有任何东西替你自动补。
- 新增 trait 必须经 `trait(...)` 工厂定义（自动登记），否则 `traitsOf()` 反查不到。
- **能力共享的前提是列定义逐字相同**：`SystemMenu.name` 是 `NOT NULL`、
  `SystemDept.name` 可空，两者不做成同一个 name trait —— 那只会把差异藏进参数。

## 职责边界

- **只有 Node 半边**：没有 `frontend/`、没有 `pages.ts`。虽然零基础设施依赖让它**技术上**
  能进浏览器，`exports` 仍只给 `.` / `./backend`：消费方全是后端。
- **只做映射与归一，不建表**：两个方言的 DDL 归 Flyway（`flyway-ts` 的迁移引擎）。
  所以实体里**不声明索引与外键约束** —— 那里本来也没有位置（`EntityColumn` 只有五个键，
  多一个键 `toColumnSpec()` 就抛错）。「改实体就改了库」在这套声明里不成立，也不该成立。
- **不做查询编排**：分页、排序、权限过滤、租户隔离都在功能包的 service 里。
  本包只提供「列集合 + 列名 + 类型」这份事实。
- **不认识协议**：`AreaNode.id` 是十进制字符串、`data` 包不包信封，都是功能包与
  `system-api` 的事。本包给的是 `string | null`，不是 JSON。
- **不放进 `tgm-ext`**：那是与业务无关的 ORM 端口（驱动注册表、模型、方言策略），
  它不认识 `system_dept`。混在一起会让「换一套表」变成改平台核心。

## 真实依赖入口

- 公共入口（`package.json` 的 `exports`）：`.` 与 `./backend`，同一个 `backend/index.ts`。
- **运行期依赖：无。** `dependencies` 整个不存在。`devDependencies` 只有
  `@types/bun` + `typescript`（只为 `bun test` 与 `tsc`）。
- 消费方装驱动：宿主自己装 `pg`，浏览器形态用 `tgm-ext` 内置的 `sql.js`。
- 仓库内消费写包名：`import { SystemDept, grmModelOf } from '@zjarlin/entity-model/backend'`。
- **禁止 `export *`**：`backend/index.ts` 是这个包唯一的入口面，显式命名导出，
  这样「谁引用了一个不存在的辅助函数」在 `tsc` 就暴露，而不是运行时 `undefined`。

## 最小使用

```ts
import {
  grmModelOf, SYSTEM_ENTITIES, dateTimeText, longText,
} from '@zjarlin/entity-model/backend'
import { saveModel, splitModelsOfDescriptors } from '@zjarlin/tgm-ext/backend'

// 1) 宿主装配（只有一处，见 backend-ts/src/app/grm-models.ts 的 registerGrmModels）
const { models } = splitModelsOfDescriptors(SYSTEM_ENTITIES.map(grmModelOf))
db.registerModels('entity-model', models)
await db.ready()          // 顺序：先注册再 ready，反了就少一次过滤器快照

// 2) 读：属性名进、属性名出。编号列由 tgm-ext 自动 cast(… as text)，
//    功能包不必知道哪一列是 bigint，也不要自己拼 CAST。
const rows = await db.queries<{ id: unknown; key: string }>('SystemConfig', ['id', 'key']).list({
  filters: [{ kind: 'equals', property: 'category', value: 'ui' }],
  orders: [{ property: 'id', direction: 'asc' }],
})

// 3) 写：saveModel 按属性名收，缺的属性不动（部分更新）。
await saveModel(db, db.modelNamed('SystemConfig'), { id, value: 'beta' })

// 4) 归一只做「驱动交回的值 → 协议形状」这最后一跳。
const createdAt = dateTimeText(row.createTime)   // Date | 文本 → 'yyyy-MM-dd HH:mm:ss'
```

## 必须遵守的四条（每条都是「不这么做就静默错」）

1. **编号列不要自己拼 `CAST`，也不要退回裸投影。** `tgm-ext` 的 `queries()` / `view()` /
   `selects()` 都按描述符里的 `type: 'bigint'` 自动加 `cast(… as text)`
   （`tgm-ext/backend/text.ts` 与 `query.ts` 的 `projectionOf()`）。手工拼一条
   `select id from …` 在 sql.js 上会拿到 `2080523674778288000`，而真值是
   `2080523674778288146` —— 驱动层就舍了，事后补不回来。
2. **写编号一律十进制字符串**（`bindId()`）。传 JS `number` 在 sql.js 上先舍入再绑定。
3. **`boolean` 传真布尔**，`timestamp` 传 `yyyy-MM-dd HH:mm:ss` 文本。
   传 `0`/`1` 在 PostgreSQL 上是 `column is boolean but expression is integer`；
   传 `new Date()` 会被 `pg` 按 UTC 序列化，`+08:00` 的机器上落库差 8 小时。
4. **`oneOf` 的空数组必须显式处理**（`tgm-ext` 的 `FieldFilter { kind: 'oneOf', value: [] }`
   渲染成恒假）。空数组在 sql.js 上静默回空集，在 PostgreSQL 上
   **抛 `syntax error at or near ")"`**。

## 生命周期与错误

- 实体是**不可变纯数据常量**，进程内求值一次。不要写「实体工厂」：同一个表被声明两次
  会得到两份 `columns`，而 `tgm-ext` 的 `splitModelsOfDescriptors()` 按名字复用模型 ——
  两份定义里后注册的那份悄悄赢，另一份的列就不见了。
- 声明顺序 = `columns` 的键序 = `INSERT` 的列序。改顺序**不影响行为**（本仓读侧全是显式
  列清单），但会让迁移对拍的字节序 diff 变大，没有理由就别动。
- `defineEntity` 在**导入时**抛三类错：同一列被两个 trait 声明、自有列与 trait 列重名、
  列类型不在词表里。都是「静默二选一」的缺陷，所以选择导入即失败。
- `descriptorOf()` 仍然逐键校验 `EntityColumn`（只认 `type` / `name` / `primary` /
  `nullable` / `default`）：多一个 `transformer` 之类的键就抛错。它也是「外部声明进本包」
  的唯一闸门（低代码编辑器、`runtime_resource` 里那份 JSON、迁移期没改完的调用点）。
- `longText()` 拿到非安全整数时**抛错**而不是静默 `String()`：走到那里说明读侧漏了 CAST，
  报错比让「查不到刚写的那行」在几分钟后才被发现好。
- descriptor 里引用了未登记的 trait code 时**抛错**（`entityFromDescriptor` 与
  `grmModelOfDescriptor` 各抛一次）：静默忽略等于少几列。

## 验证

测试在 252 执行（`okm252` 上 bun 在 `/tmp/bun142/bun-linux-x64/bun`，不在 `$PATH`）。
**本包不连数据库**，所以没有方言夹具、没有 `TS_PG_URL`、也不需要并发保护：

```bash
export PATH="/tmp/bun142/bun-linux-x64:$PATH"
cd studio/packages/common/infra-backend/entity-model && bun x tsc --noEmit -p tsconfig.json   # exit 0
cd studio/packages/common/infra-backend/entity-model && bun test tests                        # 39 pass / 0 fail / 878 expect（3 文件）
```

2026-11-26 于 okm252 实测读数即上面两行（bun 1.4.2）。

真库那一侧的闭环不在这里，在宿主：

```bash
cd backend-ts && bun test tests/database/entity-model-bridge.test.ts   # 两种方言 × 真实迁移链
```

「编号 cast 精确」「空集合恒假」「`LIKE` 转义」这三条结论的用例在 `tgm-ext`（
`tests/precision.test.ts` / `tests/filter.test.ts` / `tests/like.test.ts`）。本包**刻意不留副本**：
三份同一结论各带一套方言夹具，本仓已经吃过这个亏（`system-api/projection.ts` 与
`entity-model` 的 `castIdentifiers` 是同一口径的两份实现，两边各错一次）。

## 不能做的事

- 不要给实体声明 `relations`：`EntityColumn` 里没有这个键，写了 `toColumnSpec()` 会抛。
  本仓所有读侧都是显式列清单，`relations` 的 N+1 式加载一次都用不上；要联表就显式
  `leftJoin` 或第二条 `oneOf` 查询。
- 不要按 Kotlin 的 `allScalarFields()` 给实体补列：`system_area` 真库只有四列，
  Kotlin 自己那条查询在 182 上是 500。列集合以**迁移 SQL** 为准，不以 Kotlin 实体类为准。
- 不要把 `Area.leafFlag`（Kotlin `@Formula`）当列声明：`SystemDept.leafFlag` 是持久列，
  两者名字一样但性质相反，抄错会让整棵部门树的所有节点都被当成叶子。
- 不要在功能包里建连接：连接池与生命周期归 `tgm-ext` 的 `Db`（装配层 `registerGrmModels()`
  一处），两处各建一个池会让「事务里看不到未提交的行」这种问题变成看源码才知道的事。
- 不要在这里 import 任何驱动或 ORM。**零基础设施依赖**是门禁级纪律：
  `dependencies` 里只允许 `@zjarlin/cordis-ext` 一个（`entities-contribution.ts` 的
  `@Single(EntityContribution)` 要用），其它任何运行期依赖都会给浏览器产物与单机交付的
  依赖图多一条不可控的边。声明与归一函数本身必须保持纯数据 —— 这一点不因这条例外放宽。
