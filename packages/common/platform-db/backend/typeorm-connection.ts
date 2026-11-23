import "reflect-metadata"

import { DataSource, type EntityManager, type ObjectLiteral, type QueryRunner, type Repository } from "typeorm"

import type {
  DbConnectOptions,
  DbConnection,
  DbEntityLike,
  DbQueryResult,
  DbSession,
} from "./contract.ts"

/**
 * TypeORM 的 `buildMetadatas()` 是 `protected`，运行时替换实体集合必须能调它，
 * 所以在**一处**包一层 public。散落 `(ds as any).buildMetadatas()` 会让
 * 「哪些地方在重建元数据」变得不可 grep。
 */
class RebuildableDataSource extends DataSource {
  async rebuildMetadatas(): Promise<void> {
    await (this as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas()
  }
}

/** 已实测：`postgres` 与 `sqljs` 的 `QueryRunner.query(text, params, true)` 都返回 `{ affected, records }`。 */
function toResult<R>(raw: { affected?: number | null; records?: R[] }): DbQueryResult<R> {
  const rows = Array.isArray(raw.records) ? raw.records : []
  // `affected` 在只读语句上可能为 null；用它判断「写了几行」的调用方必须先看语句类型。
  const affected = typeof raw.affected === "number" ? raw.affected : rows.length
  return { rows, affected }
}

function sessionOf(runner: QueryRunner): DbSession {
  return {
    async query<R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<DbQueryResult<R>> {
      const raw = await runner.query(text, [...params], true)
      return toResult<R>(raw)
    },
    manager: (): EntityManager => runner.manager,
  }
}

export interface TypeOrmConnectionOptions {
  readonly name: string
  readonly dialect: string
  readonly connect: DbConnectOptions
}

/**
 * 用 TypeORM 实现的一条连接。
 *
 * 两条实测结论决定了这个形状（`postgres` + `sqljs` 各验过一遍）：
 * 1. 原地改 `options.entities` 再 `buildMetadatas()` **不重建连接池**（池对象身份不变），
 *    所以实体可以运行时装/卸，不需要重连；
 * 2. 移除实体后旧仓库句柄会报 `No metadata for "X"`（不是静默返回空），
 *    所以「卸掉再查」是可诊断的错误，不是假成功。
 */
export async function openTypeOrmConnection(options: TypeOrmConnectionOptions): Promise<DbConnection> {
  const { connect } = options
  const dataSource = new RebuildableDataSource(
    options.dialect === "postgres"
      ? {
          type: "postgres",
          ...(connect.url === undefined ? {} : { url: connect.url }),
          ...(connect.url === undefined
            ? {
                host: connect.host,
                port: connect.port,
                username: connect.user,
                password: connect.password,
                // Postgres 只认库名字符串：`DbConnectOptions.database` 放宽成
                // `string | Uint8Array` 是为了 sqljs（浏览器里没有文件系统，
                // 内存库只能从字节恢复）。这里把 sqljs 那半边明确排除，
                // 而不是在契约上把两个方言的类型搅在一起 —— 传字节给 postgres
                // 是调用方的缺陷，应当在装配处就炸，不能静默 `String(bytes)`。
                database: postgresDatabaseNameOf(connect.database),
              }
            : {}),
          entities: [],
          synchronize: false,
          logging: connect.logging,
          connectTimeoutMS: connect.connectTimeoutMillis,
        }
      : {
          type: "sqljs",
          // 不自动落盘：内存库的生命周期与进程一致，落盘由宿主显式决定。
          autoSave: false,
          ...(connect.location === undefined ? {} : { location: connect.location }),
          // 从已有字节恢复内存库。
          //
          // Node 侧靠 `location`（文件路径）恢复；浏览器侧没有文件系统，
          // TypeORM 的 sqljs 驱动会退回 `window.SQL` 建一个**空库**。单机不分离的
          // 启动顺序是「先把已迁移/已持久化的字节准备好，再交给驱动」，所以这里必须
          // 能把字节直接灌进去，否则业务表全是「no such table」。
          //
          // 与 `location` 互斥：两者同时给时 `location` 优先（驱动内部就是先看 location）。
          ...(connect.database instanceof Uint8Array ? { database: connect.database } : {}),
          // 共享句柄：把 `Database` 构造器换成一个「不管传什么都返回这份句柄」的替身。
          //
          // 不加这一段时 TypeORM 会 `new sqlite.Database(bytes)` **复制**一个新库
          // （`typeorm/driver/sqljs/SqljsDriver.js:214-224`），于是迁移与业务读写落在
          // 两个不同的库上 —— 浏览器形态下表现为「迁移成功、业务表 no such table」。
          // 实测共用后：给 TypeORM 建连接，再从共享句柄侧插一行，TypeORM 读得到。
          ...(connect.sharedDatabase === undefined
            ? {}
            : { driver: sharedDriverOf(connect.sharedDatabase) }),
          entities: [],
          synchronize: false,
          logging: connect.logging,
        },
  )

  await dataSource.initialize()

  /** 实体集合是**替换**语义：按 owner 分组后拼成一份完整列表再重建。 */
  let entities: readonly DbEntityLike[] = []
  // 持久化按提交顺序串行，但队列自身必须始终回到 fulfilled。否则某次磁盘写入失败后，
  // 后续每次 persist 都会复用同一个 rejected Promise，进程重启前再也不能恢复落盘。
  let persistTail: Promise<void> = Promise.resolve()

  /**
   * 实体集合的**整体替换**：改 `dataSource.options.entities` 再重建元数据。
   *
   * 写成模块内的局部函数而不是对象上的方法，是为了让 `addEntities` / `removeEntities`
   * 能直接调到它 —— 在对象字面量里用 `this.setEntities()` 会在调用方解构
   * （`const { addEntities } = db`）时丢掉接收者，报「this is undefined」，
   * 而那是一次运行期才暴露、且只在某种调用风格下出现的缺陷。
   */
  const replaceEntities = async (next: readonly DbEntityLike[]): Promise<void> => {
    entities = [...next]
    // `DataSourceOptions.entities` 在类型上是 `readonly`，但运行时是可替换的普通字段：
    // 实测原地赋值后 `buildMetadatas()` 会按新列表重建元数据，池对象身份不变。
    // 这里必须走一次显式断言 —— 不是绕过校验，而是这条路径 TypeORM 没有给公开 API。
    ;(dataSource.options as { entities?: unknown }).entities = entities
    // 池不重建：实测池对象身份不变，加实体立即可用、删实体后旧句柄报 No metadata。
    await dataSource.rebuildMetadatas()
  }

  /**
   * 落盘只用**注入的**端口，绝不在这里 import `node:fs`。
   *
   * 本文件整体进浏览器产物（见文件头「单机不分离」），静态 import 一个 Node 内置
   * 会让 Vite 把它标成 externalized、把调用点变成 `undefined` —— 缺陷只在真正写盘时
   * 才炸，且堆栈指向 ORM。`location` 在浏览器侧恒为 undefined，所以这段不会执行。
   */
  const persistWriter = connect.persistWriter
  if (options.dialect === "sqljs" && connect.location !== undefined && persistWriter === undefined) {
    // 静默不落盘会让「写进去了、重启就没了」变成隐蔽的数据丢失，所以装配期就炸。
    throw new Error(
      "sql.js 给了 location 却没有注入 persistWriter：Node / Bun 形态请传 SqliteFileWriter（见 sqlite-file-writer.ts），浏览器形态不要传 location。",
    )
  }
  const persist = options.dialect === "sqljs" && connect.location !== undefined && persistWriter !== undefined
    ? async (): Promise<void> => {
        const location = connect.location as string
        const write = persistTail.then(async () => {
          const driver = dataSource.driver as unknown as SqljsDriverLike
          await persistWriter.write(location, driver.export())
        })
        persistTail = write.catch(() => undefined)
        await write
      }
    : undefined

  const persistIfSqlite = async (): Promise<void> => {
    if (persist !== undefined) {
      await persist()
    }
  }

  const connection: DbConnection = {
    driver: options.name,
    dialect: options.dialect,

    async query<R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<DbQueryResult<R>> {
      const runner = dataSource.createQueryRunner()
      try {
        await runner.connect()
        const raw = await runner.query(text, [...params], true)
        if (!isReadOnlyStatement(text)) {
          await persistIfSqlite()
        }
        return toResult<R>(raw)
      } finally {
        await runner.release()
      }
    },

    manager(): EntityManager {
      // 池上的 manager：不绑 QueryRunner，TypeORM 为每条语句自己借还连接。
      return dataSource.manager
    },

    repository<Entity extends ObjectLiteral>(name: string): Repository<Entity> {
      return dataSource.getRepository<Entity>(name)
    },

    async transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T> {
      const runner = dataSource.createQueryRunner()
      await runner.connect()
      // sqljs 上没有 `databaseConnection`（连接就是 driver 上的那一份），
      // 所以事务只能走 `startTransaction()`，不能自己发 BEGIN —— 实测 sqljs 的
      // 手写 BEGIN/ROLLBACK 会与 runner 的 `isTransactionActive` 脱钩，异常路径就漏 rollback。
      await runner.startTransaction()
      try {
        const value = await fn(sessionOf(runner))
        await runner.commitTransaction()
        await persistIfSqlite()
        return value
      } catch (error) {
        try {
          await runner.rollbackTransaction()
        } catch {
          // 不覆盖原始错误：回滚失败时调用方要看到的是业务异常，不是 rollback 的次生错误。
        }
        throw error
      } finally {
        await runner.release()
      }
    },

    setEntities(next: readonly DbEntityLike[]): Promise<void> {
      return replaceEntities(next)
    },

    /**
     * 增量追加：先按名字合并再一次性重建元数据。
     *
     * 一次重建而不是逐条重建：逐条会让「追 20 张运行期表」变成 20 次全量元数据校验，
     * 而每次校验都要过一遍所有实体（运行期表越多越慢，且中途失败会留下半套元数据）。
     */
    async addEntities(next: readonly DbEntityLike[]): Promise<void> {
      const merged = new Map<string, DbEntityLike>()
      const anonymous: DbEntityLike[] = []
      for (const entity of entities) {
        const name = entityNameOf(entity)
        if (name === undefined) {
          anonymous.push(entity)
          continue
        }
        merged.set(name, entity)
      }
      for (const entity of next) {
        const name = entityNameOf(entity)
        if (name === undefined) {
          // 没有名字的实体原样留给 ORM 报错，不静默丢弃（与 setEntities 同一条口径）。
          anonymous.push(entity)
          continue
        }
        merged.set(name, entity)
      }
      await replaceEntities([...merged.values(), ...anonymous])
    },

    async removeEntities(names: readonly string[]): Promise<void> {
      const removed = new Set(names)
      if (removed.size === 0) {
        return
      }
      const kept = entities.filter((entity) => {
        const name = entityNameOf(entity)
        return name === undefined || !removed.has(name)
      })
      if (kept.length === entities.length) {
        return
      }
      await replaceEntities(kept)
    },

    entityNames(): string[] {
      return entities.map((entity) => entityNameOf(entity)).filter((name): name is string => name !== undefined)
    },

    /**
     * sql.js：**TypeORM 正在用的那份**内存库句柄。
     *
     * 从驱动的 `databaseConnection` 读，而不是回读我们传进去的 `sharedDatabase`：
     * 两者在「传了句柄」时相等，但在「传了 location / 传了字节」时只有前者正确 ——
     * 那两种情况下真正的库是驱动自己 `new sqlite.Database(...)` 出来的。回读入参
     * 会给出 `undefined`，于是下游以为没有库、另建一份，症状又是 no such table。
     *
     * PostgreSQL 上不提供这个成员（`sqlJsDatabase` 为 `undefined`）：
     * pg 那边没有「一份内存库」的概念，给了它等于承诺一个不存在的共享面。
     */
    ...(options.dialect === "sqljs"
      ? {
          sqlJsDatabase: (): unknown =>
            (dataSource.driver as unknown as { databaseConnection?: unknown }).databaseConnection
            ?? connect.sharedDatabase,
        }
      : {}),

    ...(persist === undefined ? {} : { persist }),

    async close(): Promise<void> {
      if (!dataSource.isInitialized) {
        return
      }
      try {
        await persistIfSqlite()
      } finally {
        await dataSource.destroy()
      }
    },
  }

  return connection
}

function entityNameOf(entity: DbEntityLike): string | undefined {
  return entity.options?.name ?? entity.name
}

interface SqljsDriverLike {
  export(): Uint8Array
}

function isReadOnlyStatement(sql: string): boolean {
  const normalized = sql.trimStart().toLowerCase()
  return normalized.startsWith("select")
    || normalized.startsWith("pragma")
    || normalized.startsWith("explain")
}

/**
 * `DbConnectOptions.database` → PostgreSQL 库名。
 *
 * 契约上这个字段是 `string | Uint8Array`，因为 sqljs 方言要能直接从字节恢复
 * 内存库（浏览器侧没有文件系统）。PostgreSQL 没有「从字节建库」这回事，
 * 拿到 `Uint8Array` 说明装配错了方言 —— 当场抛，不 `String(bytes)`
 * 拼出一串乱码库名去连。
 */
/**
 * 「共享内存库」的驱动替身：只覆盖 TypeORM 用到的 `Database` 构造器。
 *
 * TypeORM 的 sqljs 驱动做两件事（`SqljsDriver.js`）：
 * 1. `loadDependencies()` 里取 `this.options.driver`（找不到才退回 `window.SQL`）；
 * 2. `createDatabaseConnectionWithImport()` 里 `new sqlite.Database(database)`。
 *
 * 第 2 步就是复制。这里让构造器**无视入参**、恒返回调用方给的那一份句柄，
 * 于是 `PRAGMA foreign_keys = ON` 与后续所有语句都落在同一份内存库上。
 *
 * 为什么不直接改 `options.database`：那个字段的类型是字节，驱动无论如何都会
 * `new Database(bytes)`；要让「同一份」成立，只能在构造器这一层接住。
 */
function sharedDriverOf(shared: unknown): unknown {
  const holder = shared as { Database?: unknown }
  // `sql.js` 的模块对象形状是 `{ Database }`；装配方传进来的常常就是 `Database` 实例本身。
  // 两种都收：前者的 `Database` 是构造器，后者没有 `Database` 成员。
  if (typeof holder?.Database === "function") {
    return { ...holder, Database: function SharedDatabase(): unknown { return shared } }
  }
  return { Database: function SharedDatabase(): unknown { return shared } }
}

function postgresDatabaseNameOf(database: string | Uint8Array): string {
  if (typeof database === "string") return database
  throw new Error("platform-db: postgres 方言的 database 必须是库名字符串，不接受字节（那是 sqljs 的恢复格式）")
}
