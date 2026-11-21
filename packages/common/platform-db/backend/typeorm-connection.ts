import "reflect-metadata"

import { mkdir, open, rename, rm } from "node:fs/promises"
import { dirname } from "node:path"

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
                database: connect.database,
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

  const persist = options.dialect === "sqljs" && connect.location !== undefined
    ? async (): Promise<void> => {
        const location = connect.location as string
        const write = persistTail.then(async () => {
          const driver = dataSource.driver as unknown as SqljsDriverLike
          await writeFileAtomically(location, driver.export())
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

    async setEntities(next: readonly DbEntityLike[]): Promise<void> {
      entities = [...next]
      // `DataSourceOptions.entities` 在类型上是 `readonly`，但运行时是可替换的普通字段：
      // 实测原地赋值后 `buildMetadatas()` 会按新列表重建元数据，池对象身份不变。
      // 这里必须走一次显式断言 —— 不是绕过校验，而是这条路径 TypeORM 没有给公开 API。
      ;(dataSource.options as { entities?: unknown }).entities = entities
      // 池不重建：实测池对象身份不变，加实体立即可用、删实体后旧句柄报 No metadata。
      await dataSource.rebuildMetadatas()
    },

    entityNames(): string[] {
      return entities.map((entity) => entityNameOf(entity)).filter((name): name is string => name !== undefined)
    },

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

async function writeFileAtomically(location: string, bytes: Uint8Array): Promise<void> {
  const directory = dirname(location)
  await mkdir(directory, { recursive: true })
  const temporary = `${location}.${process.pid}.${Date.now()}.tmp`
  const handle = await open(temporary, "wx")
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await rename(temporary, location)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}
