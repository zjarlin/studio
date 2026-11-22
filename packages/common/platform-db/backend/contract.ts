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
   * 把当前连接中的可变状态刷入外部存储。
   *
   * PostgreSQL 不需要该能力；sql.js 用它把内存数据库原子导出到文件。
   * 调用方不应依赖方言分支，存在即可在写入事务提交后统一调用。
   */
  persist?(): Promise<void>
  /** 关闭连接；sql.js 配置了文件位置时，关闭前先完成最后一次持久化。 */
  close(): Promise<void>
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
  readonly logging: boolean
  /** 连接建立失败就抛错的时限（毫秒）。 */
  readonly connectTimeoutMillis: number
}

export interface DbDriver {
  readonly name: string
  /** 方言标识，仅诊断用（`postgres` / `sqlite`）。 */
  readonly dialect: string
  connect(options: DbConnectOptions): Promise<DbConnection>
}
