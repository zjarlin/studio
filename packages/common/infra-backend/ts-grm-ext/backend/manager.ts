/**
 * `manager()` / `query()` / `transaction()` —— 垫片的连接面。
 *
 * ## 为什么需要它，而不是直接把 `grm-db` 的 `Db` 递给功能包
 *
 * 待迁移的 Service 是按 **TypeORM 的 `EntityManager`** 写的：
 *
 * ```ts
 * const manager = await this.db.manager()
 * await repoOf(manager, 'IotNode').createQueryBuilder('n')…
 * await this.db.transaction(async (session) => repoOf(session.manager(), X)…)
 * ```
 *
 * 换成 ts-grm 之后这些调用点**一行都不该改**（那是 200 多处改动，且每处都要重新
 * 推读写意图）。所以这里给 `EntityManager` 一个同名同形的落点：它只持有「在哪执行」
 * 与「怎么翻译属性名」两件事，真正的执行仍然是连接自己的 `query()`。
 *
 * ## 为什么 `manager()` 是同步的
 *
 * TypeORM 里 `connection.manager()` 也是同步的（`await` 一个非 Promise 是合法的
 * 空操作）。旧代码统一写了 `await this.db.manager()`，所以返回同步对象即可，
 * 两种写法都能过。反过来把它做成 `async` 会让事务里的 `session.manager()` 也必须
 * await —— 那是无谓的改动面。
 *
 * ## 事务：语句必须落在**同一个会话**上
 *
 * `transaction(fn)` 把 `grm-db` 的会话包一层，会话里的 `manager` / `query` 都指向
 * 同一条连接。用池上的 manager 写事务内的语句等于另开一条连接：看不到未提交的行，
 * 写进去的也回滚不掉 —— 这个错误不会报任何异常，只会在并发下丢数据。
 */
import type { DbDialect } from '@zjarlin/grm-db/backend'
import type { BuilderContext, QueryRunner } from './builder.ts'
import type { Placeholder } from './params.ts'
import { repoOf, type LegacyRepo } from './repo.ts'

/** 一条语句的结果。三个字段都有语义。 */
export interface LegacyQueryResult<R extends object = Record<string, unknown>> {
  readonly rows: R[]
  readonly rowCount: number
  /**
   * `rowCount` 的别名。
   *
   * 待迁移代码里读的是 `result.affected`（TypeORM 的 `UpdateResult`），而
   * `grm-db` 叫 `rowCount`（与 `pg` 对齐）。两个名字都留着不是为了兼容两种写法，
   * 而是因为调用点在两套语义之间**已经写好了**：`telemetry-store` 判 `affected === 0`
   * 决定「这一条没抢到」，改它的字段名属于没有收益的改动。
   *
   * 与 TypeORM 的差别只有一处：这里恒为数字，不会是 `null`（驱动没回 rowCount 时
   * 归 0）。所以 `affectedOf()` 这个包装在本垫片里是恒等函数。
   */
  readonly affected: number
}

/** 垫片需要连接提供的三样：方言名、占位符风格、一条参数化执行。 */
export interface QuerySurface extends QueryRunner {
  readonly dialect: DbDialect
  readonly placeholder: Placeholder
}

/** `EntityManager` 的替身：只承载「在哪执行」与「怎么翻译属性名」。 */
export class LegacyManager {
  constructor(readonly ctx: BuilderContext) {}

  /** 与 `EntityManager.query()` 同名同形，便于把裸 SQL 也写成同一副样子。 */
  async query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<LegacyQueryResult<R>> {
    return resultOf(await this.ctx.runner.query<R>(text, params))
  }

  repo(entityName: string): LegacyRepo {
    return repoOf(this, entityName)
  }
}

/** 事务里的会话：与 TypeORM 的 `EntityManager` 事务回调参数同形。 */
export class LegacySession {
  private readonly managerOfSession: LegacyManager

  constructor(
    private readonly surface: QuerySurface,
    readonly dialect: DbDialect,
  ) {
    this.managerOfSession = new LegacyManager({
      runner: surface,
      dialect,
      style: surface.placeholder,
    })
  }

  manager(): LegacyManager {
    return this.managerOfSession
  }

  async query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<LegacyQueryResult<R>> {
    return resultOf(await this.surface.query<R>(text, params))
  }
}

/** `grm-db` 里垫片真正用到的那几项。`Pick` 而不是整个 `Db`：别让它长出第二把刀。 */
export interface LegacyDbPorts {
  /** 池上的连接资源（`grm-db` 的 `DbConnection`，含 `dialect` / `placeholder` / `query`）。 */
  connection(): QuerySurface
  /** 事务：回调拿到绑定在同一条连接上的 `query`。 */
  transaction<T>(fn: (session: QueryRunner) => Promise<T>): Promise<T>
}

/**
 * 功能包看到的**连接形状**。
 *
 * 名字里带 `Legacy` 是刻意的：这个接口随 `ts-grm-ext` 一起退役。等 `ts-grm` 的
 * save 落地、调用点全部改写成 `db.queries()` / `db.writes()` 之后，功能包应当
 * 直接依赖 `Db` 的那几个端口，而不是这层形状。
 */
export interface LegacyDbConnection {
  /** 本连接的方言名（`'postgres'` / `'sqlite'`）。 */
  readonly dialect: DbDialect
  /** 池上的 manager。 */
  manager(): LegacyManager
  /** 池上跑一条参数化 SQL。 */
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<LegacyQueryResult<R>>
  /** 开一个事务；回调里的 manager / query 都落在同一条连接上。 */
  transaction<T>(fn: (session: LegacySession) => Promise<T>): Promise<T>
}

/**
 * 默认实现。装配处只 new 一次，然后按 `Pick<LegacyDbConnection, …>` 收窄递给
 * 各个 Service —— 与迁移前 `Pick<DbConnection, 'manager' | 'dialect'>` 逐字对应。
 */
export class LegacyDb implements LegacyDbConnection {
  constructor(private readonly ports: LegacyDbPorts) {}

  get dialect(): DbDialect {
    return this.ports.connection().dialect
  }

  /** 池上的 manager：不在任何事务里（与 TypeORM 同语义）。 */
  manager(): LegacyManager {
    const surface = this.ports.connection()
    return new LegacyManager({ runner: surface, dialect: surface.dialect, style: surface.placeholder })
  }

  async query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<LegacyQueryResult<R>> {
    return resultOf(await this.ports.connection().query<R>(text, params))
  }

  async transaction<T>(fn: (session: LegacySession) => Promise<T>): Promise<T> {
    const surface = this.ports.connection()
    const dialect = surface.dialect
    return await this.ports.transaction(async (session) => {
      // 事务里的 surface 只保证 `query`；方言与占位符风格取自**同一条**连接资源，
      // 所以两者不会在事务内外分叉（写死 `'numbered'` 只在「占位符恒升序」这个
      // 巧合下成立，见 `grm-db/backend/save/one.ts` 的 executorOfSession）。
      const scoped: QuerySurface = {
        dialect,
        placeholder: surface.placeholder,
        query: (text, params) => session.query(text, params),
      }
      return await fn(new LegacySession(scoped, dialect))
    })
  }
}

function resultOf<R extends object>(result: { rows: R[]; rowCount: number }): LegacyQueryResult<R> {
  return { rows: result.rows, rowCount: result.rowCount, affected: result.rowCount }
}
