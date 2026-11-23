/**
 * 驱动契约。
 *
 * 分两层，**业务默认只用第二层**：
 *
 * 1. **ORM 无关层**（`query` / `transaction` / `setEntities` / `persist`）：
 *    迁移引擎、动态表 CRUD、方言诊断这些「没有静态实体」的场景走这里。
 * 2. **实体层**（`manager` / `repository`）：业务读写走这里 —— 实体用 `EntitySchema`
 *    声明，SQL 由 ORM 生成。这是业务代码的默认路径，不要退回 `query` 手写 SQL。
 *
 * 为什么实体层直接暴露 TypeORM 类型而不是再包一层「ORM 无关仓库契约」：
 * 把 `insert/update/delete/find/count` 再抽象一遍，等于手写一个只覆盖本仓用到的子集
 * 的半成品 ORM —— 调用方拿不到 `QueryBuilder` 的表达式能力，每次多一个需求就要改契约；
 * 而换 ORM 的真实成本本来就在**方言映射**（bigint 精度、ILIKE、upsert 冲突键）上，
 * 不在类型名上。这条偏离记录在 `docs/features/ts-backend-migration` 的选型章节。
 */

import type { EntityManager, ObjectLiteral, Repository } from "typeorm"

/** 一次查询的返回。**两个字段都有语义**，不要只看其中一个。 */
export interface DbQueryResult<R = Record<string, unknown>> {
  /** 命中的行（`RETURNING` / `SELECT` 有，纯写操作是空数组）。 */
  readonly rows: R[]
  /** 实际影响的语句数。`update`/`delete` 用它判断「命中没有」，不是看 `rows.length`。 */
  readonly affected: number
}

/** 实体注册项的句柄（TypeORM `EntitySchema`、Prisma model 等都满足这个形状）。 */
export interface DbEntityLike {
  readonly options?: { readonly name?: string; readonly tableName?: string }
  readonly name?: string
}

/** 驱动在事务里看到的东西：`query` / `manager` 与池上那次调用**同一会话**。 */
export interface DbSession {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
  /**
   * 绑在这条会话上的 `EntityManager`：用它发出的每条语句都落在当前事务里。
   *
   * 与 `connection.manager()` 的区别不是「哪个更方便」，而是**正确性**：
   * 事务内用池上的 manager 等于另开一条连接，看不到未提交的行，写进去的也回滚不掉。
   */
  manager(): EntityManager
}

/** 一条已打开的连接（连接池 + ORM 容器）。 */
export interface DbConnection {
  readonly driver: string
  readonly dialect: string
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
  transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T>
  /**
   * 池上的 `EntityManager`（不在任何事务里）。
   *
   * **每次调用都可能拿到不同的底层连接**：TypeORM 的 `QueryRunner` 是按语句借还的。
   * 需要「多语句同会话」时必须走 `transaction(fn => fn.manager())`，不要把这里的
   * manager 抓出事务外连发几条再指望它们原子。
   */
  manager(): EntityManager
  /**
   * 按实体名取 `Repository`。
   *
   * 走 `manager().getRepository(name)` 同一张元数据表，所以**实体必须先注册**
   * （`setEntities`）。没注册时报 `No metadata for "X"`，不是静默返回空 —— 这个
   * 错误比「查出来 0 行」更容易定位。
   */
  repository<Entity extends ObjectLiteral>(name: string): Repository<Entity>
  /** 注册/替换实体集合。`apply` 不调它，装配层在 `ready()` 前调。 */
  setEntities(entities: readonly DbEntityLike[]): Promise<void>
  /**
   * **增量**追加实体：与已注册集合合并，同名的后者覆盖前者。
   *
   * 与 `setEntities()` 的差别只有一个，但那是致命的：`setEntities()` 是整体替换，
   * 后调的一方会把先前注册的实体一起冲掉。运行期才出现的实体（`runtime_resource`
   * 定义出来的动态表）必须走这里 —— 宿主在 `createApp()` 里注册的系统域实体
   * 不该因为「某个业务插件登记了一张运行期表」而消失。
   *
   * 幂等：同一份实体重复追加不会产生重复元数据（按名字去重）。
   */
  addEntities(entities: readonly DbEntityLike[]): Promise<void>
  /**
   * 按元数据名**增量**摘除实体；名字不存在的项忽略。
   *
   * 摘掉之后旧 `Repository` / `QueryBuilder` 句柄报 `No metadata for "X"`
   * （不是静默返回空），所以「卸了还在查」是可诊断的错误。
   */
  removeEntities(names: readonly string[]): Promise<void>
  /** 已注册实体名（诊断用）。 */
  entityNames(): string[]
  /**
   * sql.js 方言的**内存库句柄**；PostgreSQL 上是 `undefined`。
   *
   * ## 为什么要有这个成员
   *
   * 「前后端不分离」的浏览器形态里，同一个页面只有**一份**内存库：迁移、TypeORM 的
   * 业务读写、ts-grm 的读写、导出字节都必须落在它上面。各建一份的后果是
   * 「迁移成功但业务表 no such table」（见 {@link DbConnectOptions.sharedDatabase}
   * 的实测记录），而两边各自都自洽，极难定位。
   *
   * 之前这件事靠调用方**传两次**：`browser-runtime` 把同一个 `raw` 既塞进
   * `sharedDatabase` 又（将来）塞进 ts-grm 的连接参数。两处各写一遍的必然结果是
   * 「一处改了、另一处没改」，而症状就是上面那个 no such table。所以句柄从
   * **已建好的连接**上读出来：谁建了 TypeORM 连接，谁就已经定了库，下一个人只能复用它。
   *
   * 类型是 `unknown` 而不是 import `sql.js` 的类型：本包不该依赖 `sql.js`
   * （wasm 定位方式随宿主而异，见 `drivers/index.ts` 的说明）。
   */
  sqlJsDatabase?(): unknown
  /**
   * 把当前连接中的可变状态刷入外部存储。
   *
   * PostgreSQL 不需要该能力；sql.js 用它把内存数据库原子导出到文件。
   * 调用方不应依赖方言分支，存在即可在写入事务提交后统一调用。
   */
  persist?(): Promise<void>
  /** 关闭连接；sql.js 配置了文件位置时，关闭前先完成最后一次持久化。 */
  close(): Promise<void>
}

/**
 * sql.js 内存库写回文件的端口。
 *
 * ## 为什么是端口而不是直接 `import { writeFile } from "node:fs/promises"`
 *
 * `typeorm-connection.ts` 会整个进浏览器产物：`backend-ts/src/browser-runtime.ts`
 * 调 `sqljsDriver.connect` 在页面里建库。它唯一碰文件系统的地方就是「把内存库写回
 * `location`」，而 `location` 在浏览器侧**恒为 undefined**（浏览器传 `database: bytes`）。
 * 把实现做成注入端口后，浏览器图里不再出现 `node:fs/promises`；而「谁提供文件系统」
 * 变成装配处显式回答的问题，而不是模块顶层的一句 import。
 *
 * 实测口径（okm252，Vite 8 / rolldown）：注入前 `vite build` 对
 * `platform-db/backend/typeorm-connection.ts` 报 `node:fs/promises`、`node:path` 两条
 * externalized（打包能过、调用点变 `undefined`）；改为端口后该文件 0 条。
 */
export interface SqliteFileWriter {
  /** 原子写入：失败不得破坏已存在的目标文件。 */
  write(location: string, bytes: Uint8Array): Promise<void>
}

export interface DbConnectOptions {
  /**
   * 完整连接串；与拆开的 host/port 同时存在时由驱动决定用哪个。
   *
   * 显式带 `| undefined`：宿主可能开 `exactOptionalPropertyTypes`，那种模式下
   * `{ url: maybeUndefined }` 不能赋给 `url?: string`。库侧把「缺省」写成
   * `T | undefined` 才能在两种编译设置下都被消费，而不是要求宿主关掉严格项。
   */
  readonly url?: string | undefined
  readonly host: string
  readonly port: number
  /**
   * 库名（postgres）。**sqljs 方言还接受已有字节**：浏览器侧没有文件系统，
   * 内存库只能靠「先把字节准备好、再交给驱动」来恢复（见 `typeorm-connection.ts`
   * 的 `sqljs` 分支）。给字节时该值就是 `Database` 的初始内容，不再当库名用。
   */
  readonly database: string | Uint8Array
  readonly user: string
  readonly password: string
  /**
   * sqljs 专用：内存库导出到文件时用；`undefined` = 纯内存、进程退出即消失。
   *
   * 与 `database` 传字节互斥：给 `location` 时驱动读文件，字节被忽略。
   */
  readonly location?: string | undefined
  /**
   * 给 `location` 落盘时用的写入端口；只有 Node / Bun 形态需要。
   *
   * 不提供而给了 `location` 是装配缺陷（会抛错说明该给哪个实现），
   * 因为「静默不落盘」会让数据看起来写进去了、重启就消失。
   */
  readonly persistWriter?: SqliteFileWriter | undefined
  readonly logging: boolean
  /** 连接建立失败就抛错的时限（毫秒）。 */
  readonly connectTimeoutMillis: number
  /**
   * sqljs 专用：**已存在的内存库句柄**，连接直接用它而不是新建一份。
   *
   * ## 为什么需要它（本轮实测的缺陷）
   *
   * TypeORM 的 sqljs 驱动在 `connect()` 时执行
   * `this.databaseConnection = new sqlite.Database(database)`（见
   * `typeorm/driver/sqljs/SqljsDriver.js:214-224`）—— 传字节就是**复制**一份新库。
   * 于是「迁移跑在一个库上、业务读写另一个库」，表面上一切正常：迁移建了 129 张表，
   * 业务侧也建了连接，直到第一条业务查询报 `no such table`。
   *
   * 实测（`okm252`，同一份字节喂给两个连接）：
   *
   * ```
   * typeorm sees on connect:            [{ name: 'from-raw' }]
   * raw 侧再插一行后 typeorm 看到的:     [{ id: 1 }]        ← 只有一行，没看到新行
   * raw 自己数出来的:                    [[2]]
   * ```
   *
   * 「前后端不分离」的浏览器形态里，同一个页面只有一份内存库，迁移、业务读写、
   * 导出都必须落在它上面。所以这里允许装配方把**句柄**交进来，
   * `typeorm-connection.ts` 用一个只返回该句柄的 `Database` 构造器替身接住
   * （实测这样能共用：给 TypeORM 建连接、再从共享句柄侧插一行，TypeORM 读得到）。
   *
   * 与 `database` 传字节互斥：给句柄时字节被忽略（句柄本来就带着数据）。
   * Node / Bun 形态不用它 —— 那里靠 `location` 指向同一个文件。
   */
  readonly sharedDatabase?: unknown
}

export interface DbDriver {
  readonly name: string
  /** 方言标识，仅诊断用（`postgres` / `sqlite`）。 */
  readonly dialect: string
  connect(options: DbConnectOptions): Promise<DbConnection>
}
