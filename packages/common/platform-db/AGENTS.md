# platform-db Agent 使用指南

`@zjarlin/platform-db` 是 studio 的**数据库能力服务**：驱动注册表（同名栈）+ 连接池 + 实体注册表。
对外分两层，**业务默认只用第二层**：

1. **ORM 无关层**（`query` / `transaction` / `setEntities` / `persist`）—— 迁移引擎、
   动态表 CRUD、方言诊断这些「没有静态实体」的场景走这里；
2. **实体层**（`manager()` / `repository(name)`）—— 业务读写走这里，实体用 `EntitySchema`
   声明、SQL 由 ORM 生成。实体声明与方言归一在 `@zjarlin/entity-model`。

为什么不把实体层再包一层「ORM 无关仓库契约」：把 `insert/update/delete/find/count` 再抽象
一遍等于手写一个只覆盖本仓用到的子集，调用方拿不到 `QueryBuilder` 的表达式能力，每多一个需求
就要改契约；而换 ORM 的真实成本本来在**方言映射**（bigint 精度、`ILIKE`、upsert 冲突键）上，
不在类型名上。这条偏离记录在 `docs/features/ts-backend-migration` 的选型章节。

## 职责边界

- **只有 Node 半边**：`shared/`（纯类型与纯函数，浏览器可 import）+ `backend/`（Cordis 服务与驱动）。
  没有前端半边，不提供 Vue 组件、页面或 HTTP 路由。
- **不做业务**：不认识租户、CRUD 语义、权限、字段校验。它不拼 SQL、不知道表名从哪来。
- **不做迁移**：迁移由宿主或功能包自己的 `db/migration*` 目录管，本包只提供连接与事务。
- **不做方言探测**：方言由驱动名决定（`postgres` / `sqljs`），业务不写 `if (dialect === ...)`。
- 依赖方向单向：业务包依赖本包，本包不反向依赖 `biz/`，也不 import `vue` / `elysia`。

## 真实依赖入口

- 公共入口（`package.json` 的 `exports`）：
  - `.` 与 `./backend` —— 同一个 Cordis 插件入口 `backend/index.ts`；
  - `./shared` —— 浏览器可安全 import 的一半（方言名、字段类型、标识符白名单、写失败分类）；
  - `./drivers` —— `BUILTIN_DRIVERS`（`sqljsDriver` / `postgresDriver`）。
- 运行期依赖：`@deepseek-ai/cordis`（服务生命周期）、`typeorm` 0.3.x、`reflect-metadata`、`zod`。
- `pg` 与 `sql.js` 是**可选**驱动依赖，写在 `devDependencies` 只为让 182 的自证跑得起来：
  宿主用 postgres 就在自己那里 `bun add pg`，用嵌入式就在自己那里 `bun add sql.js`。
  把它们写成本包 `dependencies` 会让只用一种方言的宿主白装另一套（`sql.js` 带 1.2 MB wasm）。
- 仓库内消费一律写包名加子路径（`@zjarlin/platform-db/shared`），不要写跨包深层相对路径。

## 最小使用

```ts
import { Context } from "@deepseek-ai/cordis"
import { EntitySchema } from "typeorm"
import { apply, Config } from "@zjarlin/platform-db"

const ctx = new Context()
await ctx.plugin({ name: "zjarlin/db", apply, Config }, Config.parse({
  driver: "postgres",
  connect: { url: process.env.DATABASE_URL },
}))

// 装配顺序：apply → registerEntities（可选）→ ready() → listen(port)
await ctx.db.registerEntities("iot/assembly", [Widget])
await ctx.db.ready()                       // 首连；失败会抛，允许重试
console.log(ctx.db.isReady)                // true

const page = await ctx.db.query<{ id: string }>(
  "SELECT id FROM widget WHERE label=$1 LIMIT $2",
  ["x", 20],
)
console.log(page.rows, page.affected)      // 纯 SELECT：rows 有值、affected = rows.length

await ctx.db.transaction(async (session) => {
  await session.query("UPDATE widget SET label=$1 WHERE id=$2", ["y", page.rows[0]?.id])
})
```

实体层的用法（**业务默认走这条**）：

```ts
const manager = await ctx.db.manager()                           // 池上，不在事务里
const repo = await ctx.db.repository<Widget>("Widget")           // 按元数据名取仓库

await ctx.db.transaction(async (session) => {
  // session.manager() 的每条语句都落在当前事务里；用池上的 manager 等于另开连接
  await session.manager().getRepository("Widget").update({ id: "1" }, { label: "y" })
})
```

两条**正确性**规则，不是风格问题：

- 事务里必须用 `session.manager()`，不能用 `connection.manager()` —— 后者每次借一条新连接，
  看不到未提交的行，写进去的也回滚不掉。
- 池上的 `manager()` **不保证多条语句同一会话**：TypeORM 的 `QueryRunner` 按语句借还。
  需要原子就包 `transaction()`。

实体用 `EntitySchema`（**不需要装饰器**，因此也不需要 `experimentalDecorators` 与
`emitDecoratorMetadata`）。完整方言差异、类型映射、诊断字段见 [`README.md`](./README.md)。

## 生命周期与错误

- **`apply()` 不连库**。连接是 `ready()` 的事，`ready()` 必须在 `listen()` 之前；
  顺序写错（先 listen 再 ready）是缺陷，不是「反正后来也连上了」。
- `ready()` 幂等且可重试：并发调用共享同一个 Promise，失败后清空，网络抖动不该锁死进程。
- `isReady` 是**状态**，`ready()` 是**方法**。两者不能同名：类里同时写 `get ready()`
  与 `ready()` 时方法静默胜出，读 `db.ready` 得到函数，装配断言永远为真。
- 驱动注册表是**同名栈**：后注册者生效，退订只摘自己（幂等），栈空回落到内置。
  不是「单值 + previous 快照」——快照式回退会让后注册者的 disposer 复活已卸载的实现。
- 实体注册表**按 owner 替换**，不是累加：同一插件热重载后不能留两份同名元数据。
  **`registerEntities(owner, …)` 与 `connection.setEntities(…)` 语义不同**：前者按 owner
  分组替换（多插件共存的安全入口），后者是单连接的**整体替换** —— 直接调它会把别的 owner
  的实体一起冲掉。宿主 `backend-ts/src/index.ts` 在 `createApp()` 里用的是后者，因为那里只有
  一个实体 owner；**一旦出现第二个 owner，必须改走 `registerEntities`**。
  多个 owner 声明同一实体时按元数据名去重（复用是常态，不是配置错误）。
- 连接池不归 fiber 管：插件卸载时由 `ctx.effect` 里的 disposer 逐个 `close()`，
  不会留半开的池。
- 写失败用 `classifyDbWriteFailure(error)` 分类，**不要自己判错误码**：
  PostgreSQL 是 `23xxx`，sql.js **没有错误码**，只有 `UNIQUE constraint failed: ...` 文案。
  混成一个 400 会让前端永远提示「数据库拒绝该操作」，用户不知道是「记录已存在」。

## 验证

本机只做编辑与只读静态核对，**不装依赖、不跑测试**；测试在 okm252 执行
（252 上 bun 在 `/tmp/bun142/bun-linux-x64/bun`，v1.4.2，不在 `$PATH`）。

```bash
# 只 sql.js（PostgreSQL 用例自动 skip）
cd studio/packages/common/platform-db && bun test tests
cd studio/packages/common/platform-db && bun x tsc --noEmit -p tsconfig.json

# PostgreSQL 真库用例（不给 TS_PG_URL 时这 5 条自动 skip）
docker run -d --name pg-orm-probe -e POSTGRES_USER=u -e POSTGRES_PASSWORD=pw \
  -e POSTGRES_DB=d -p 127.0.0.1:55432:5432 postgres:15-alpine
cd studio/packages/common/platform-db && \
  TS_PG_URL=postgresql://u:pw@127.0.0.1:55432/d bun test tests
```

2026-11-24 于 okm252 实测读数：`bun test tests` = **19 pass / 5 skip / 0 fail / 70 expect**
（不给 `TS_PG_URL`；比 11-18 多 1 条，是实体层 `manager()` / `repository()` 的用例）；
给 URL 时 **24 pass / 0 fail / 94 expect**；`bun x tsc --noEmit -p tsconfig.json` exit 0。
bun 在 `/tmp/bun142/bun-linux-x64/bun`（v1.4.2），不在 `$PATH`。

## 不能做的事

- 不要在 `apply()` 里连库或注册实体：前者让装配顺序变成隐含依赖，后者让「谁声明了什么」不可追踪。
- 不要把 `shared/` 改成依赖 `typeorm` / `pg` / `sql.js` / `node:*`：前端表单要直接复用这些判据。
- 不要在业务里写 `rows.length > 0` 判「改到了没有」：无 `RETURNING` 的 UPDATE/DELETE 恒为空数组，
  必须看 `affected`。
- 不要在本包写 `export *`：`backend/index.ts` 的顶层 `name` / `provide` / `Config` 是 Cordis
  插件元数据，被同名导出顶掉会让插件永远 PENDING。
- 不要加第三个 SQLite 绑定：`sqlite3` 要 node-gyp（容器无工具链），`better-sqlite3` 在 Bun 1.3.14 panic。
- 不要承诺「已在生产库验证」：本包只在 182 的 `ts-pg` 空库与 sql.js 内存库上验过。
