import { newSqlClient, PostgresDriver, type spi } from '@ts-grm/sql'
import { Pool, type PoolClient, type QueryResult } from 'pg'
import type {
  DbConnectOptions,
  DbConnection,
  DbDriver,
  DbOpenContext,
  DbQueryResult,
  LockHold,
} from '../contract.ts'
import { databaseStrategyOf, type NamingOverrides } from '../naming.ts'
import { escapeLikePredicates } from '../like.ts'
import { repairNullsKeywordOf } from '../order-executor.ts'
import { installRawSql, recordRawSqlMeta, type RawSqlExecutor } from '../sql-client-extension.ts'
import { rawSqlOpenContext } from '../raw-sql-context.ts'

/**
 * 会话时区钉在 **UTC** —— 这一条不是风格，是「同一行数据在两侧必须同值」的判据载体。
 *
 * ## 它挡的是什么
 *
 * PostgreSQL 的 `timestamp without time zone` 没有时区标签，所以「`DEFAULT now()`
 * 存下的那串数字代表哪个绝对时刻」取决于**写它的那个会话**当时的 `TimeZone`。
 * `timestamp with time zone` 更直接：`cast(col as text)` 给出的就是会话时区的文本。
 *
 * 服务端的默认值来自 `postgresql.conf` / 容器的 `TZ`。本仓的对拍环境实测：
 *
 * | 进程 | 会话 `TimeZone` | `DEFAULT now()` 落到 `timestamp` |
 * | --- | --- | --- |
 * | JVM（容器 `Etc/UTC`，pgjdbc 按 JVM 默认时区设会话） | `UTC` | `2026-12-02 20:28:36.282529` |
 * | TS（修前，沿用 PG 服务端默认） | `Asia/Shanghai` | `2026-12-03 04:28:36.286943` |
 *
 * 同一个 `POST /runtime-crud/simulator/create` 两侧相差 8 小时。这不是「开发机的怪癖」：
 * 生产上 `oven/bun` 容器恰好也是 UTC，于是本地对、生产对、而**换一台机器部署就错**——
 * 判据不能取决于「跑在哪台机器上」。
 *
 * ## 为什么放在驱动层，而不是每个写语句自己传时间
 *
 * 三条理由，缺一条就够不成「驱动层」：
 *
 * 1. **`DEFAULT now()` 不在本仓代码里**。`create` 走的是「客户端没给这一列 → 交给库补」，
 *    要改只能改会话；写侧逐列补值班会让「登记成 `create: false` 的列」全都漏掉。
 * 2. **读侧的 `cast(col as text)` 同病**。`system-runtime-crud` 的 `dateTimeOf()` 已经在
 *    出口把带偏移的文本归到 UTC（台账第六十三轮），那是**兜底**；会话钉成 UTC 之后
 *    它不再被触发，但两条都留着 —— 出口那条挡的是「别人直连库的会话」，
 *    会话这条挡的是「本进程写进去的墙钟」。
 * 3. **必须是池级**。`pool.connect()` 拿到的会话、`transaction()` 里签出的会话、
 *    `tryLock()` 的专属会话都要同一份；逐个 `SET` 会漏掉其中一条路径，
 *    而漏掉的那条正好是缺陷的来源（上一版 `tryLock()` 的锁就漏过 `release()`）。
 *
 * ## `Etc/UTC` 还是 `UTC`
 *
 * 用 `UTC`：它是 PostgreSQL 认识的**时区名**（`pg_timezone_names` 里有），而
 * `Etc/UTC` 也能认。选短的 —— 会话参数里少几个字节，且 `SHOW TimeZone` 回 `UTC`
 * 与 JVM（`pgjdbc` 设的也是 `UTC`）逐字相同，比对日志时不需要在脑子里做同义词映射。
 */
const SESSION_TIME_ZONE_OPTION = '-c timezone=UTC'

/**
 * 把 {@link SESSION_TIME_ZONE_OPTION} 并进连接串的 `options` 参数，**不覆盖**已有的 `-c`。
 *
 * ## 为什么不能直接把 `options` 当 Pool 字段传
 *
 * `pg` 的优先级实测（`pg` 8.x，2026-12-03）：连接串里的 `options` 参数**胜**过
 * `new Pool({ options })` 字段。所以 `new Pool({ connectionString, options })` 在
 * 「连接串自己带了 `options=-c search_path=…`」时，时区设置了等于没设，
 * 而症状是「某台部署上首页数据差 8 小时」——和根本原因差得很远。
 *
 * ## 为什么要合并而不是替换
 *
 * 调用方写进 `options` 的东西（`search_path`、`application_name`）是本仓既有能力：
 * `flyway-ts` 的迁移与多 schema 交付都用它。整段替换会让「钉了时区就换不了
 * schema」，而那个症状（找不到表）比时区错更难查。
 *
 * ## 解析失败时原样返回
 *
 * 连接串不合法时应该让 `pg` 自己报错（它的报错带参数名与位置），本函数只负责
 * 「能解析就补一条 `-c`」。这里 catch 住不吞错：`pg` 拿到原串会抛它自己的错。
 */
export function sessionTimeZoneOf(url: string): string {
  try {
    const parsed = new URL(url)
    const current = parsed.searchParams.get('options') ?? ''
    // 已有显式时区时**不覆盖**：调用方写了 `Asia/Tokyo` 就按它走，覆盖会让
    // 「我明明写了时区」变成一个查不出来的现象。
    //
    // 四种写法的正则是一处判据（PG 的 `-c name=value` 与 `--name=value` 两种形态、
    // 参数名大小写不敏感）：
    //
    // | 写法 | 命中 |
    // | --- | --- |
    // | `-c timezone=UTC` | ✓ |
    // | `--timezone=Asia/Tokyo` | ✓ |
    // | `-c TimeZone=UTC` | ✓（PG 参数名不分大小写）|
    // | `-c search_path=public` | ✗（不能误判成「已有显式时区」）|
    //
    // 第一版写成 `/-{1,2}\s*timezone\s*=/`，`-c timezone=` 里 `-` 后面紧跟的是 `c`，
    // 于是**四种写法全都漏判** —— 而漏判的症状是「时间还是差 8 小时」，
    // 看着像修复没生效。`--` 那一支能过、`-c` 那一支不能，正是这种半对最难查。
    if (/(?:-c\s+|--)\s*timezone\s*=/i.test(current)) {
      return url
    }
    parsed.searchParams.set(
      'options',
      current.length === 0 ? SESSION_TIME_ZONE_OPTION : `${current} ${SESSION_TIME_ZONE_OPTION}`,
    )
    /**
     * `URLSearchParams.toString()` 按 `application/x-www-form-urlencoded` 把空格写成 `+`。
     * 而 PostgreSQL 的 `options` 是**按 shell 规则分词**的一段命令行：`-c+search_path`
     * 在它眼里是一个整体参数、不是两条。`pg` 的连接串解析器恰好把 `+` 当空格
     * （实测能过），但那是它解析器的宽松行为，不是协议保证 —— 换一个客户端
     * （`psql`、JDBC 的 `options`）就会解析成另一件事。
     *
     * 所以这里只把这一个参数值的 `+` 换回 `%20`：`+` 在 base64 与正则里都是
     * 合法且常见的字符（`search_path` 不含，但 `application_name` 可能），
     * 只对 `options` 这一段做替换就不会误伤别的参数。
     */
    return parsed.toString().replace(/([?&]options=[^&]*)/, (segment) => segment.replaceAll('+', '%20'))
  } catch {
    return url
  }
}

/**
 * 把一条已签出的 pg 会话包成 ts-grm 驱动：只暴露 connect()，归还由事务自己管。
 *
 * 0.0.15 的 DML 会走 `driver.transactionManager.execute(MANDATORY, …)`。这里不能直接用
 * 上游的事务管理器：`db.transaction()` 已经手写了 `BEGIN`，再走一条会重复 `BEGIN`；
 * 而改用 `sql.execute()` 会把会话驱动写进模块级 `AsyncLocalStorage`，导致事务回调里
 * 的池上读也「加入」这条事务（PostgreSQL 上会看到未提交的行）。
 *
 * 所以会话驱动自带一个绑定当前 pg 会话的 TransactionManager：`execute` 直接执行
 * 回调（外层事务已打开），`defaultExecutor` 直接执行到这条会话；不碰 ALS，池上
 * 客户端因此仍走另一条连接。
 */
class SessionPostgresDriver extends PostgresDriver {
  constructor(private readonly session: PoolClient) {
    super({
      connect: async () => ({ query: session.query.bind(session), release() {} }),
    } as unknown as Pool)
  }

  protected override createTransactionManager(): spi.TransactionManager {
    const session = this.session
    const executor: spi.Executor = {
      async execute(text) {
        await session.query(text)
      },
      async executeUpdate(text, args) {
        const result = await session.query({
          text,
          values: args.map((arg) => arg.value),
          rowMode: 'array',
        })
        rememberPgResult(result)
        return result.rowCount ?? 0
      },
      async executeQuery(text, args) {
        const result = await session.query({
          text,
          values: args.map((arg) => arg.value),
          rowMode: 'array',
        })
        rememberPgResult(result)
        return result.rows
      },
      async executeQueries() {
        throw new Error('Unsupported Operation')
      },
    }
    return {
      async execute<R>(_options: unknown, fn: () => Promise<R>): Promise<R> {
        return await fn()
      },
      async executeReadonly<R>(fn: () => Promise<R>): Promise<R> {
        return await fn()
      },
      setRollbackOnly() {},
      get defaultExecutor() {
        return executor
      },
    }
  }
}

function driverForSession(session: PoolClient): PostgresDriver {
  const driver = new SessionPostgresDriver(session)
  // 事务里的客户端与池上的客户端必须是**同一个** LIKE 语义，否则「同一个端点在
  // 事务内外给出不同结果」。见 `like.ts` 文件头。
  escapeLikePredicates(driver.nodeRender)
  return driver
}

/**
 * 把 `pg` 的 `QueryResult` 归一成 {@link DbQueryResult}。
 *
 * 抽成一处只为一件事：`columns` 必须**和行一起**回来，否则「零行结果没有表头」
 * （`select … where 1=0`）在每个调用点各补一遍，而其中一处忘了就是空白表。
 * `result.fields` 是 `pg` 按查询列序给出的数组，重名别名会各占一位 —— 这正是
 * {@link DbQueryResult.columns} 想要的形状，不需要去重。
 *
 * 零列（`INSERT` 不带 `RETURNING`）时 `fields` 是空数组，`columns` 也给空数组：
 * 与「驱动没提供」的 `undefined` 区分开（前者是「确实没有列」，后者是「不知道」）。
 */
function resultOf<R extends object>(result: QueryResult<Record<string, unknown>>): DbQueryResult<R> {
  const rows = result.rows as R[]
  const rowCount = result.rowCount ?? 0
  // `fields` 为 `undefined` 只在**非真 `pg` 的结果**上出现（用例里的记录连接、
  // 以及把 `pool.query` 换掉的宿主）。那时省略 `columns` 而不是给空数组：
  // 「空数组」= 确实没有列（`INSERT` 不带 `RETURNING`），「没有这个字段」= 不知道。
  const fields = result.fields as Array<{ name: string }> | undefined
  return fields === undefined ? { rows, rowCount } : { rows, rowCount, columns: fields.map((f) => f.name) }
}

/**
 * PostgreSQL 驱动。
 *
 * 读走 ts-grm 查询，写走 0.0.15 DML 或 {@link DbSession.query} 的显式参数化 SQL；
 * 两者在同一个事务里共用同一条 pg 会话，所以写完立刻能读到未提交的数据。
 *
 * `placeholder: 'numbered'` 对应 pg 的 `$1`。sql.js 那边是 `'positional'`，
 * 由 {@link placeholderOf} 在拼 SQL 处统一处理 —— 业务代码里不该出现方言判断。
 *
 * `strategy` 由驱动自己给出（`PostgresDriver` 实现了 `quoteIdentifier`），
 * 读（`newSqlClient` 的 `strategy`）与写（`WriteExecutor` 拼标识符）都读它这一份。
 */
export const postgresDriver: DbDriver = {
  name: 'postgres',
  connect(options: DbConnectOptions): DbConnection {
    const session = {
      max: options.max ?? 5,
      connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
      statement_timeout: options.statementTimeoutMillis ?? 10_000,
    }
    const pool = options.url
      ? new Pool({ connectionString: sessionTimeZoneOf(options.url), ...session })
      : new Pool({
          host: options.host ?? '127.0.0.1',
          port: options.port ?? 5432,
          database: options.database ?? 'postgres',
          user: options.user ?? 'postgres',
          password: options.password ?? '',
          // 拆字段形态没有 URL 可改，用 `pg` 自己的 `options` 直达（见 {@link sessionTimeZoneOf}）。
          options: SESSION_TIME_ZONE_OPTION,
          ...session,
        })
    rememberPgResults(pool)

    const pgDriver = new PostgresDriver(pool)
    // `like` / `ilike` 的转义符统一。PostgreSQL 的**默认**转义符本来就是反斜杠，
    // 显式写出来是为了与 sql.js 对齐（那边默认不认），也是本仓既有 `likeClause`
    // 的口径 `ESCAPE '\'`。见 `like.ts` 文件头。
    escapeLikePredicates(pgDriver.nodeRender)

    return connectionOnPool({
      pool,
      pgDriver,
      strategy: databaseStrategyOf(pgDriver, options.naming),
    })
  },
}

/**
 * 在**一个已有的池**上组一份连接对象。
 *
 * 抽成函数是为了 `withNaming()`：宿主接管一条已建好的连接时要在同一份池上换一份
 * 标识符策略（见 `contract.ts` 的 `withNaming`）。复制一遍这四十行会让「换策略之后
 * 少了 `escapeLikePredicates`」这类缺陷只在某一条路径上出现。
 */
function connectionOnPool(input: {
  readonly pool: Pool
  readonly pgDriver: PostgresDriver
  readonly strategy: DbConnection['strategy']
  /** 只为 `withNaming` 的递归复用留着：池的所有者是否就是本对象。 */
  readonly ownsPool?: boolean
}): DbConnection {
  const { pool, pgDriver, strategy } = input
  const ownsPool = input.ownsPool ?? true
  /**
   * 本连接对象发出的长期占位。
   *
   * `close()` 要先把它们逐个 `release()` 再 `pool.end()`：`pg` 的 `end()` 不会
   * 回收仍被 `connect()` 占着的会话，于是「池关了、锁还在」—— 另一个实例抢不到，
   * 而本进程已经不打算再用那个号。见 `holdLock` 末尾的注释。
   */
  const holds = new Set<LockHold>()

  return {
    driver: 'postgres',
    placeholder: 'numbered',
    dialect: 'postgres',
    strategy,

    sql: (ctx: DbOpenContext) =>
      installRawSql(newSqlClient(pgDriver, {
        entityManager: ctx.entityManager,
        filterManager: ctx.filterManager,
        strategy: strategy.namingStrategy,
        // 上游把 `nulls first/last` 与前一段方向之间的空格丢了（见 `order-executor.ts`）。
        // 这是语句出库的最后一道，四个 `ORDER BY` 出口全过它。
        executorCreator: repairNullsKeywordOf as never,
      }), undefined, {}, 'numbered'),

    async query<R extends object = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<R>> {
      const result = await pool.query(text, params as unknown[] | undefined)
      return resultOf<R>(result)
    },

    // 两个重载（见 contract）：实现签名的会话参数用 `any` 桥接，形状由 `ctx` 决定。
    async transaction<T>(fn: (session: any) => Promise<T>, ctx?: DbOpenContext): Promise<T> {
      const session = await pool.connect()
      try {
        await session.query('BEGIN')
        const query = async <R extends object = Record<string, unknown>>(
          text: string,
          params?: readonly unknown[],
        ): Promise<DbQueryResult<R>> => {
          const result = await session.query(text, params as unknown[] | undefined)
          return resultOf<R>(result)
        }
        const open = ctx ?? rawSqlOpenContext()
        const sql = installRawSql(newSqlClient(driverForSession(session), {
              entityManager: open.entityManager,
              filterManager: open.filterManager,
              strategy: strategy.namingStrategy,
              // 事务会话是**另一个**客户端，必须同样包一层：漏了的话
              // 「同一份排序在事务里报语法错、在池上正常」。
              executorCreator: repairNullsKeywordOf as never,
            }), {
              executeStatement: async (text, args) => {
                const result = await session.query({
                  text,
                  values: args.map((arg) => arg.value),
                  rowMode: 'array',
                })
                rememberPgResult(result)
                return result.rows
              },
            } satisfies RawSqlExecutor, {}, 'numbered')
        const value = await fn({ sql, query })
        await session.query('COMMIT')
        return value
      } catch (error) {
        try {
          await session.query('ROLLBACK')
        } catch {
          // ROLLBACK 失败不覆盖原始错误，交给上层的连接归还处理。
        }
        throw error
      } finally {
        session.release()
      }
    },

    /**
     * 同一份池上的另一个标识符策略视图。
     *
     * `close()` 是空操作：池归最初建它的那个连接对象。不这么做的话，
     * `Db` 卸载时关掉视图就等于把宿主手里那条还在用的池 `end()` 掉 ——
     * 症状是下一次无关的查询报 `Cannot use a pool after calling end on the pool`。
     */
    withNaming(overrides: NamingOverrides): DbConnection {
      return connectionOnPool({
        pool,
        pgDriver,
        strategy: databaseStrategyOf(pgDriver, overrides),
        ownsPool: false,
      })
    },

    /**
     * 跨进程互斥：拿一条**专属会话**跑 `pg_try_advisory_lock`，跑完解锁并归还。
     *
     * 三条都必须照这个次序，每一条都对应一个真实故障：
     *
     * 1. **必须 `pool.connect()` 取专属会话**，不能用 `pool.query()`。会话级
     *    advisory lock 绑在持有它的那条连接上；`pool.query()` 每次可能给不同连接，
     *    锁于是在一条「下次谁也说不清是谁」的连接上，而这个池只有 `max` 条连接时
     *    第 `max+1` 次调用必然拿不到锁 —— 症状是「前几次成功，之后一直 false」。
     * 2. **`try` 语义**（`pg_try_advisory_lock` 而不是 `pg_advisory_lock`）：
     *    拿不到要立刻返回 `false`。等待会把「本轮跳过」变成长事务排队，
     *    而调用方（采集 tick、保留期清理）下一轮本来就会再来。
     * 3. **`finally` 里必须解锁并 `release()`**。少解锁会让这条连接带着锁回到池里，
     *    此后任何拿同一键的调用都失败；少 `release()` 会泄漏连接，第 `max` 次之后
     *    `connect()` 永久挂住（`connectionTimeoutMillis` 到了才报错）。
     *
     * 键用 `hashtextextended(key, 0)` 映射成 bigint，与 Kotlin `PostgresAdvisoryLock`
     * 逐字一致（PG 14+ 才有；本仓生产是 PG 15，实测可用）。键走 `$1` 绑定而不是
     * 拼进 SQL：键里常带租户号，拼接会把「来自请求的值」变成一次注入面。
     */
    async tryLock<T>(key: string, block: () => Promise<T>): Promise<T | null> {
      const session = await pool.connect()
      try {
        const locked = await session.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked',
          [key],
        )
        if (locked.rows[0]?.locked !== true) return null
        try {
          return await block()
        } finally {
          // 解锁失败不覆盖 `block` 抛出的原始错误：那时用户的堆栈更有用，
          // 而锁会随 `release()` 之后连接的回收一起消失（会话结束即释放）。
          try {
            await session.query('SELECT pg_advisory_unlock(hashtextextended($1,0))', [key])
          } catch {
            // 见上。
          }
        }
      } finally {
        session.release()
      }
    },

    /**
     * 长期占住一把 advisory lock，直到 `release()` 或池关闭。
     *
     * 与 {@link tryLock} 的唯一区别是**语义**，实现几乎相同 —— 都是「要一条专属会话」。
     * 但两者不能合并：
     *
     * - `tryLock` 的会话在 `block` 结束时就归还，锁跟着释放；
     * - `holdLock` 的会话**一直握着不还**，因为锁的有效性绑在那条会话上。还回池里
     *   等于把「这个号是我用的」这件事挂到一条「下次谁都可能拿到」的连接上 ——
     *   症状正是本能力要解决的那个：另一个实例立刻抢到同一号。
     *
     * 所以这里刻意**不** `session.release()`：只有 `release()`（关停路径）或池 `end()`
     * 才放。代价是池里长期少一条连接 —— 实例数 × 1，而 `max` 是 5，可接受；
     * 不可接受的是反过来（号被抢），那是主键冲突。
     *
     * 会话被数据库端掐掉（管理员 `pg_terminate_backend`、连接被网络断开）时锁自动释放，
     * 但本进程并不知情，会继续用那个号发号 —— 于是又撞。所以 `release()` 之外还提供
     * `isAlive()` 之外的东西是不必要的：宿主每 `instanceSlotLeaseMillis` 心跳一次
     * （`SELECT 1`），拿到 `false` 就走「重新申请槽位」的路径。心跳在这里实现成
     * 句柄上的 `alive()`，让宿主不必知道「锁是怎么实现的」。
     */
    async holdLock(key: string): Promise<LockHold | null> {
      const session = await pool.connect()
      try {
        const locked = await session.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked',
          [key],
        )
        if (locked.rows[0]?.locked !== true) {
          session.release()
          return null
        }
      } catch (error) {
        session.release()
        throw error
      }
      const relinquish = async (): Promise<void> => {
        try {
          await session.query('SELECT pg_advisory_unlock(hashtextextended($1,0))', [key])
        } catch {
          // 解锁失败（会话已死）不抛：调用方在关停路径上，原始错误更值得看。
        } finally {
          session.release()
        }
      }
      let relinquished = false
      const hold: LockHold = {
        async alive(): Promise<boolean> {
          if (relinquished) return false
          try {
            // 会话级锁断连即消失，所以「这条会话还能跑语句」就是「锁还在」的判据。
            await session.query('SELECT 1')
            return true
          } catch {
            return false
          }
        },
        async release(): Promise<void> {
          if (relinquished) return
          relinquished = true
          await relinquish()
        },
      }
      // 池关闭时必须先放锁再 `end()`：`pg` 的 `pool.end()` 只对**已归还**的连接
      // 生效，仍被 `connect()` 占着的会话会被直接丢弃 → 数据库端过一会儿才回收，
      // 而这段时间里这把锁还是「活的」，另一个实例抢不到。
      // 实测症状：`dispose()` 之后 `alive()` 仍 `true`（池里那条会话还没断）。
      holds.add(hold)
      return hold
    },

    /** 启动门禁：池是惰性的，这一句才真正验证连接串与认证。 */
    async ping() {
      await pool.query('SELECT 1')
    },

    async close() {
      // 视图不关池（见 `withNaming`）。
      if (!ownsPool) return
      // 先放长期占位：`end()` 不会回收仍被 `connect()` 占着的会话（见 `holds`）。
      for (const hold of [...holds]) {
        await hold.release()
      }
      holds.clear()
      await pool.end()
    },
  }
}

/** 把 `pg` 的 `rowCount` / 列名记到结果数组上，供 `rawSql` 取回。 */
function isPromise(value: unknown): value is Promise<unknown> {
  return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof (value as { then?: unknown }).then === 'function'
}

function rememberPgResult(result: QueryResult): void {
  if (!Array.isArray(result.rows)) return
  recordRawSqlMeta(result.rows, {
    rowCount: result.rowCount ?? 0,
    columns: result.fields?.map((field) => field.name) ?? [],
  })
}

/**
 * 池与签出的会话都记元数据。
 *
 * 上游 Executor 的查询入口只返回 `result.rows`，列名和
 * 受影响行数被丢掉。在 `query` 返回前记到数组上，`rawSql` 仍能按同一引用取回。
 *
 * ## `connect` 必须同时支持回调与 Promise 两种形态
 *
 * `pg` 8.x 的 `Pool.prototype.query(text, values, cb)` 内部是
 * `this.connect((err, client) => …)` —— 走**回调**形态（`node_modules/pg-pool/index.js:449`）。
 * 只写成 `async () => { … }` 的包装会把这个回调参数整个吞掉：`pool.query()` 既不
 * resolve 也不 reject，启动门禁 `ping()`（`SELECT 1`）就永远挂着。实测症状是
 * 「迁移成功、后端不监听端口、日志没有任何错误」—— 那条命令在 240 秒里一直停在
 * `数据库迁移完成` 之后。所以这里显式分流：有回调就走回调，没有才返回 Promise。
 */
function rememberPgResults(pool: Pool): void {
  const query = pool.query.bind(pool)
  pool.query = ((...args: unknown[]) => {
    const pending = query(...(args as Parameters<Pool['query']>))
    if (isPromise(pending)) {
      return pending.then((result) => {
        rememberPgResult(result as QueryResult)
        return result
      })
    }
    return pending
  }) as Pool['query']

  const connect = pool.connect.bind(pool)
  /** 给刚签出的会话包一层 query：列名/行数照样记，回调形态原样转发。 */
  const wrapClient = (client: PoolClient): PoolClient => {
    const clientQuery = client.query.bind(client)
    client.query = ((...args: unknown[]) => {
      const callback = args.length > 0 && typeof args[args.length - 1] === 'function'
        ? (args[args.length - 1] as (err: unknown, result?: QueryResult) => void)
        : undefined
      if (callback !== undefined) {
        // 回调形态：包装回调而不是丢弃它的返回值（`pg` 这里会返回 `undefined`）。
        // `PoolClient['query']` 的重载签名收不到「变长参数 + 末尾回调」这种形状，
        // 先落到无重载的调用签名上再展开。
        const call = clientQuery as (...a: unknown[]) => unknown
        const forwarded = args.slice(0, -1)
        return call(...forwarded, (err: unknown, result?: QueryResult) => {
          if (err === null || err === undefined) {
            if (result !== undefined) rememberPgResult(result)
            callback(null, result)
            return
          }
          callback(err)
        })
      }
      const pending = (clientQuery as (...a: unknown[]) => unknown)(...args)
      if (isPromise(pending)) {
        return pending.then((result) => {
          rememberPgResult(result as QueryResult)
          return result
        })
      }
      return pending
    }) as PoolClient['query']
    return client
  }

  pool.connect = ((...args: unknown[]) => {
    const callback = args.length > 0 && typeof args[args.length - 1] === 'function'
      ? (args[args.length - 1] as (err: Error | undefined, client?: PoolClient) => void)
      : undefined
    if (callback !== undefined) {
      // 回调形态（`Pool.prototype.query` 走的就是这条）：错误原样透传，成功时交出包装过的会话。
      return (connect as (...a: unknown[]) => void)((err: Error | undefined, client?: PoolClient) => {
        if (err !== undefined && err !== null) {
          callback(err)
          return
        }
        callback(undefined, client === undefined ? undefined : wrapClient(client))
      })
    }
    const pending = connect() as Promise<PoolClient>
    return pending.then(wrapClient)
  }) as Pool['connect']
}

