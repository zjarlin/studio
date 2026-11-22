# entity-model Agent 使用指南

`@zjarlin/entity-model` 是 studio 的**系统域实体模型**：16 张系统表的 TypeORM `EntitySchema`
声明，加上方言安全的读写辅助（CAST 投影、值归一、部分更新、关联查询守卫）。
**功能包的后端访问数据库走这里，不再手写 `SELECT` / `INSERT` 字符串。**

它是**持久化工具层，不是 ORM**：没有 relations 加载、没有 identity map / Unit of Work、
不生成 DDL 与迁移。TypeORM 在本仓被降级成「连接池 + 参数化绑定」，实体只承担
「列名映射 + 类型词表」。这不是缺陷，是有意的边界 —— 本仓的读侧为了 `CAST` 精度
与键序全部手写投影，ORM 的加载能力一次都用不上。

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
  是同一份声明，不会有人只加了列。
- 新增 trait 必须经 `trait(...)` 工厂定义（自动登记），否则 `traitsOf()` 反查不到。
- **能力共享的前提是列定义逐字相同**：`SystemMenu.name` 是 `NOT NULL`、
  `SystemDept.name` 可空，两者不做成同一个 name trait —— 那只会把差异藏进参数。

## 职责边界

- **只有 Node 半边**：没有 `frontend/`、没有 `pages.ts`。前端不得 import ——
  `typeorm` 会把它依赖的 `fs` / `net` 拖进浏览器产物。
- **只做映射与归一，不建表**：两个方言的 DDL 归 Flyway（`system-database` 的迁移引擎）。
  `synchronize` 永远是 `false`（`platform-db` 已写死）。所以实体里**不声明索引与外键约束** ——
  声明了也不会生效，只会让人误以为「改实体就改了库」。
- **不做查询编排**：分页、排序、权限过滤、租户隔离都在功能包的 service 里。
  本包只提供「把已知条件变成 Safe SQL」「把驱动交回的值变成协议形状」这两件事。
- **不认识协议**：`AreaNode.id` 是十进制字符串、`data` 包不包信封，都是功能包与
  `system-api` 的事。本包给的是 `string | null`，不是 JSON。
- **不放进 `platform-db`**：那是与业务无关的连接能力（驱动注册表、连接池、实体注册表），
  它不认识 `system_dept`。混在一起会让「换一套表」变成改平台核心。

## 真实依赖入口

- 公共入口（`package.json` 的 `exports`）：`.` 与 `./backend`，同一个 `backend/index.ts`。
- 运行期依赖：`@zjarlin/platform-db`（连接与实体注册）、`typeorm` 0.3.x。
- `pg` 与 `sql.js` 在 `devDependencies`，只为让测试在两种方言上各跑一遍；宿主自己装驱动。
- 仓库内消费写包名：`import { SystemDept, castText } from '@zjarlin/entity-model/backend'`。
- **禁止 `export *`**：`backend/index.ts` 是这个包唯一的入口面，显式命名导出，
  这样「谁引用了一个不存在的辅助函数」在 `tsc` 就暴露，而不是运行时 `undefined`。

## 最小使用

```ts
import {
  applyPage, bindId, castIdentifiers, ConditionBuilder, metadataOf,
  SystemDept, SYSTEM_ENTITIES,
} from '@zjarlin/entity-model/backend'

// 1) 宿主装配（只有一处，见 backend-ts/src/index.ts）
await connection.setEntities([...SYSTEM_ENTITIES])

// 2) 读：QueryBuilder + CAST 投影。别退回 find() —— 19 位编号会经 double 丢精度。
const manager = connection.manager()
const qb = manager.getRepository(SystemDept).createQueryBuilder('d')
castIdentifiers(qb, 'd', metadataOf(manager, SystemDept))
  .addSelect('d.name', 'name')
  .addSelect('d.status', 'status')
const cond = new ConditionBuilder().equals('d.tenant_id', tenantId)
cond.apply(qb)
applyPage(qb, pageNo, pageSize)
const rows = await qb.getManyRaw()          // 扁平对象，键名 = CAST 别名

// 3) 写：部分更新走 update()，不要用 save()（save 是整行覆盖，缺的列会写 NULL）
await manager.getRepository(SystemDept).update({ id: bindId(nodeId) }, { parentId: null })
```

## 必须遵守的四条（每条都是「不这么做就静默错」）

1. **读一律 `CAST(... AS TEXT)` 投影 + `getRawOne()/getManyRaw()`。**
   实体的 `find()` 在 sql.js 上把 `bigint` 交给 JS 时已经是有损 double
   （`2080523674778288146` → `...288000`），到 JS 侧再补救不回来。
   已实测：`CAST(别名.属性名 AS TEXT)` 在**两种方言上**都会被 TypeORM 的
   `replacePropertyNames` 翻译成真实列名，所以调用方写属性名、不用记列名。
2. **写编号一律十进制字符串**（`bindId()`）。传 JS `number` 在 sql.js 上先舍入再绑定。
3. **`boolean` 传真布尔**，`timestamp` 传 `yyyy-MM-dd HH:mm:ss` 文本。
   传 `0`/`1` 在 PostgreSQL 上是 `column is boolean but expression is integer`；
   传 `new Date()` 会被 `pg` 按 UTC 序列化，`+08:00` 的机器上落库差 8 小时。
4. **`IN (:...ids)` 的空数组必须显式处理**（`ConditionBuilder.in()` 或 `NO_MATCH`）。
   空数组在 sql.js 上静默回空集，在 PostgreSQL 上**抛 `syntax error at or near ")"`**。

## 生命周期与错误

- 实体是**不可变常量**，进程内实例化一次。不要写「实体工厂」：同一个表被实例化两次会
  产生两份元数据互相覆盖列的默认值。
- 实体**必须先注册**才有元数据。没注册时报 `No metadata for "X"` —— 这是可诊断的失败，
  比「查出来 0 行」好定位。注册归属见 `platform-db` 的 `registerEntities(owner, …)`。
- `longText()` 拿到非安全整数时**抛错**而不是静默 `String()`：走到那里说明读侧漏了 CAST，
  报错比让「查不到刚写的那行」在几分钟后才被发现好。
- `changeSetOf()` 空对象回 `null`：`repo.update(id, {})` 在 TypeORM 0.3.31 上生成
  `UPDATE t SET  WHERE ...`（语法错），不是「什么都不做」。调用方接到 `null` 就该跳过写。
- `conflictedColumns()` 抽唯一键冲突的列名：PostgreSQL 从 `Key (code)=(x)` 抽、
  sql.js 从 `UNIQUE constraint failed: t.c` 抽。抽不出来回 `[]`（冲突了但看不出是哪个键）。

## 验证

本机只做编辑与只读静态核对，**不装依赖、不跑测试**；测试在 252 执行（`okm252` 上 bun 在
`/tmp/bun142/bun-linux-x64/bun`，不在 `$PATH`）。

```bash
# 只 sql.js（默认，PostgreSQL 用例自动 skip）
cd studio/packages/common/entity-model && bun test tests          # 22 pass / 15 skip / 0 fail

# 两种方言（需要一台真 PostgreSQL；252 上用 docker run … -p 127.0.0.1:55432:5432 postgres:15-alpine）
cd studio/packages/common/entity-model && \
  TS_PG_URL=postgresql://u:pw@127.0.0.1:55432/d bun test tests   # 37 pass / 0 fail / 96 expect

cd studio/packages/common/entity-model && bun x tsc --noEmit -p tsconfig.json   # exit 0
```

2026-11-24 于 okm252 实测读数即上面三行（bun 1.4.2 / typeorm 0.3.31 / sql.js 1.16 / pg 15.19）。

## 不能做的事

- 不要给实体声明 `relations`：本仓读侧全是手写投影（为了 CAST 与键序），`relations` 的
  N+1 式加载一次都用不上；声明了就要维护 `inverseSide`，一错就是运行时
  `EntityPropertyNotFoundError`。要联表就显式 `leftJoin` 或第二条 `IN` 查询。
- 不要按 Kotlin 的 `allScalarFields()` 给实体补列：`system_area` 真库只有四列，
  Kotlin 自己那条查询在 182 上是 500。列集合以**迁移 SQL** 为准，不以 Kotlin 实体类为准。
- 不要把 `Area.leafFlag`（Kotlin `@Formula`）当列声明：`SystemDept.leafFlag` 是持久列，
  两者名字一样但性质相反，抄错会让整棵部门树的所有节点都被当成叶子。
- 不要在功能包里 `new DataSource()`：连接池与生命周期归 `platform-db`，两处各建一个池
  会让「事务里看不到未提交的行」这类问题变成看源码才知道的事。
- 不要把本包改成 `shared/` + `backend/` 两半：`EntitySchema` 与 `typeorm` 在浏览器侧
  没有意义，加一个空的 `shared/` 只会让门禁误以为这里也有前端契约。
