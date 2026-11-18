# platform-db Agent 使用指南

`@zjarlin/platform-db` 是 studio 的**数据库能力服务**：驱动注册表（同名栈）+ 连接池 + 实体注册表。
业务只认「跑参数化 SQL、开事务、登记实体」三件事，ORM（当前 TypeORM）是可替换的实现细节。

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
  多个 owner 声明同一实体时按元数据名去重（复用是常态，不是配置错误）。
- 连接池不归 fiber 管：插件卸载时由 `ctx.effect` 里的 disposer 逐个 `close()`，
  不会留半开的池。
- 写失败用 `classifyDbWriteFailure(error)` 分类，**不要自己判错误码**：
  PostgreSQL 是 `23xxx`，sql.js **没有错误码**，只有 `UNIQUE constraint failed: ...` 文案。
  混成一个 400 会让前端永远提示「数据库拒绝该操作」，用户不知道是「记录已存在」。

## 验证

本机只做编辑与只读静态核对，**不装依赖、不跑测试**；测试在 182 执行。

```bash
# 182 容器内（宿主机没有 bun）
docker exec ts-bun-dev sh -c "cd /w/studio/packages/common/platform-db && bun install"
docker exec ts-bun-dev sh -c "cd /w/studio/packages/common/platform-db && bun test tests"
docker exec ts-bun-dev sh -c "cd /w/studio/packages/common/platform-db && bun x tsc --noEmit -p tsconfig.json"

# PostgreSQL 真库用例（ts-pg 容器；不给 TS_PG_URL 时这 5 条自动 skip）
docker exec ts-bun-dev sh -c "cd /w/studio/packages/common/platform-db && \
  TS_PG_URL=postgresql://u:pw@ts-pg:5432/d bun test tests"
```

2026-11-18 于 182 实测读数：`bun test tests` = **18 pass / 5 skip / 0 fail**（不给 URL）；
给 URL 时 **23 pass / 0 fail / 92 expect**；`bun x tsc --noEmit -p tsconfig.json` exit 0。

## 不能做的事

- 不要在 `apply()` 里连库或注册实体：前者让装配顺序变成隐含依赖，后者让「谁声明了什么」不可追踪。
- 不要把 `shared/` 改成依赖 `typeorm` / `pg` / `sql.js` / `node:*`：前端表单要直接复用这些判据。
- 不要在业务里写 `rows.length > 0` 判「改到了没有」：无 `RETURNING` 的 UPDATE/DELETE 恒为空数组，
  必须看 `affected`。
- 不要在本包写 `export *`：`backend/index.ts` 的顶层 `name` / `provide` / `Config` 是 Cordis
  插件元数据，被同名导出顶掉会让插件永远 PENDING。
- 不要加第三个 SQLite 绑定：`sqlite3` 要 node-gyp（容器无工具链），`better-sqlite3` 在 Bun 1.3.14 panic。
- 不要承诺「已在生产库验证」：本包只在 182 的 `ts-pg` 空库与 sql.js 内存库上验过。
