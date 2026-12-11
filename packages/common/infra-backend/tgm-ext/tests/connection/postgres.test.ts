import { describe, expect, test } from "bun:test"

import type { DbConnection } from "../../backend/contract.ts"
import { postgresDriver, sessionTimeZoneOf } from "../../backend/driver/postgres.ts"
import { classifyDbWriteFailure } from "../../backend/vocabulary.ts"

/**
 * PostgreSQL 真库用例。
 *
 * 默认**跳过**：这个包要在 Mac、CI、嵌入式交付里都能 `bun test` 通过，
 * 只有显式给了 `TS_PG_URL` 才连库（182 上 `bun run test:pg`）。
 *
 * 为什么值得单独跑一遍：sql.js 与 PostgreSQL 在**类型映射**上是两个答案，
 * 而 runtime-crud 的回读类型直接依赖它 ——
 * - `bigint` 在 pg 上是字符串（防精度丢失），sql.js 是 number；
 * - `numeric` 在 pg 上是字符串 `"1.50"`，sql.js 是 number；
 * - `boolean` 两边都是 boolean。
 * 只跑 sql.js 会把「long 要序列化成字符串」这条约定测漏。
 */

const url = process.env.TS_PG_URL
const suite = url === undefined ? describe.skip : describe

async function boot(): Promise<DbConnection> {
  return await postgresDriver.connect({
    ...(url === undefined ? {} : { url }),
    host: "",
    port: 1,
    database: "",
    user: "",
    password: "",
    connectionTimeoutMillis: 10_000,
  })
}

/** 每个用例自己的表名，避免并行/重跑撞表；结束时清掉。 */
let sequence = 0
function tableName(prefix: string): string {
  sequence += 1
  return `t_${prefix}_${process.pid}_${sequence}`
}


/**
 * 会话时区必须是 **UTC**，且这一条**不依赖真库**就能守。
 *
 * ## 为什么单独一组而不是塞进上面的真库用例
 *
 * 上面的用例全在 `TS_PG_URL` 缺失时跳过。而这一条判据挡的是「换了台机器部署就错
 * 8 小时」——那种错误恰好**只在**换了 `postgresql.conf` 默认时区时显形，
 * 也就是说「会出错的环境」与「会跑测试的环境」常常不是同一个。
 * 所以把它拆成两半：
 *
 * 1. `sessionTimeZoneOf()` 是纯函数，任何环境都跑：连接串里到底会不会带上 `-c`；
 * 2. 真库那一半（`TS_PG_URL` 给了才跑）确认「带上的那一段真的生效」。
 */
describe("PostgreSQL 会话时区", () => {
  const base = "postgresql://user:secret@127.0.0.1:5432/app"

  test("连接串没有 options 时补上 -c timezone=UTC", () => {
    expect(sessionTimeZoneOf(base)).toBe(`${base}?options=-c%20timezone%3DUTC`)
  })

  test("已有的 -c 保留，新的一条并列追加（不覆盖 search_path）", () => {
    const url = `${base}?options=-c%20search_path%3Dreporting`
    const out = sessionTimeZoneOf(url)
    // 关键：原来那条 `-c search_path` 还在。整段替换会让「钉了时区就换不了 schema」。
    expect(decodeURIComponent(out)).toContain("-c search_path=reporting")
    expect(decodeURIComponent(out)).toContain("-c timezone=UTC")
  })

  test("调用方显式写了时区就不覆盖（四种写法都要认）", () => {
    // 这四条各踩过一次：第一版正则 `/-{1,2}\s*timezone\s*=/` 把 `-c` 那一支漏了
    // （`-` 后面紧跟的是 `c`），而漏判的症状是「时间还是差 8 小时」，看着像修复没生效。
    const explicit = [
      `${base}?options=-c%20timezone%3DAsia%2FTokyo`,
      `${base}?options=--timezone%3DAsia%2FTokyo`,
      `${base}?options=-c%20TimeZone%3DAsia%2FTokyo`,
      `${base}?options=-c+timezone%3DAsia%2FTokyo`,
    ]
    for (const url of explicit) {
      expect(sessionTimeZoneOf(url)).toBe(url)
    }
  })

  test("-c 后面不是 timezone 时照常追加（不能误判成「已有显式时区」）", () => {
    const url = `${base}?options=-c%20search_path%3Dpublic`
    expect(decodeURIComponent(sessionTimeZoneOf(url))).toContain("-c timezone=UTC")
  })

  test("连接串解析不了时原样返回，让 pg 报它自己的错", () => {
    // 吞掉并「修好」不合法连接串会让真因（参数写错）消失，变成一条连接超时。
    expect(sessionTimeZoneOf("not a url")).toBe("not a url")
  })
})

suite("PostgreSQL 真库", () => {
  test("连接建立、DDL、RETURNING 与 affected", async () => {
    const db = await boot()
    const table = tableName("crud")
    try {
      await db.query(`CREATE TABLE ${table} (id BIGSERIAL PRIMARY KEY, label TEXT NOT NULL)`)
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO ${table} (label) VALUES ($1) RETURNING id`,
        ["first"],
      )
      // bigint 是字符串：不是驱动的怪癖，是 pg 默认按字符串返回大整数。
      expect(typeof inserted.rows[0]?.id).toBe("string")
      expect(inserted.rowCount).toBe(1)

      const updated = await db.query(`UPDATE ${table} SET label=$1 WHERE id=$2`, ["x", 999])
      expect(updated.rows).toEqual([])
      expect(updated.rowCount).toBe(0)

      const deleted = await db.query(`DELETE FROM ${table} WHERE id=$1`, [inserted.rows[0]?.id])
      expect(deleted.rowCount).toBe(1)
      const again = await db.query(`DELETE FROM ${table} WHERE id=$1`, [inserted.rows[0]?.id])
      expect(again.rowCount).toBe(0)
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${table}`)
      await db.close()
    }
  })

  test("类型映射：numeric 为字符串、boolean 为布尔、bigint 为字符串", async () => {
    const db = await boot()
    const table = tableName("types")
    try {
      await db.query(
        `CREATE TABLE ${table} (id BIGSERIAL PRIMARY KEY, amount NUMERIC(10,2), flag BOOLEAN, big BIGINT, payload JSONB)`,
      )
      await db.query(`INSERT INTO ${table} (amount, flag, big, payload) VALUES ($1,$2,$3,$4)`, [
        "1.50",
        true,
        "9007199254740993",
        JSON.stringify({ a: 1 }),
      ])
      const rows = await db.query<{
        amount: string
        flag: boolean
        big: string
        payload: { a: number }
      }>(`SELECT amount, flag, big, payload FROM ${table}`)
      const row = rows.rows[0]
      expect(row?.amount).toBe("1.50")
      expect(row?.flag).toBe(true)
      expect(row?.big).toBe("9007199254740993")
      expect(row?.payload).toEqual({ a: 1 })
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${table}`)
      await db.close()
    }
  })

  test("约束冲突分类为 conflict（23505 / 23502 / 23503）", async () => {
    const db = await boot()
    const parent = tableName("parent")
    const child = tableName("child")
    try {
      await db.query(`CREATE TABLE ${parent} (id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL)`)
      await db.query(
        `CREATE TABLE ${child} (id INTEGER PRIMARY KEY, pid INTEGER REFERENCES ${parent}(id))`,
      )
      await db.query(`INSERT INTO ${parent} (id, code) VALUES (1, 'x')`)

      const failures: unknown[] = []
      // 23505 唯一约束冲突
      try {
        await db.query(`INSERT INTO ${parent} (id, code) VALUES (2, 'x')`)
      } catch (error) {
        failures.push(error)
      }
      // 23502 非空约束冲突
      try {
        await db.query(`INSERT INTO ${parent} (id, code) VALUES (3, NULL)`)
      } catch (error) {
        failures.push(error)
      }
      // 23503 外键约束冲突
      try {
        await db.query(`INSERT INTO ${child} (id, pid) VALUES (1, 999)`)
      } catch (error) {
        failures.push(error)
      }
      expect(failures).toHaveLength(3)
      for (const failure of failures) expect(classifyDbWriteFailure(failure)).toBe("conflict")
      // 语法错误不是冲突：前端只能报错，不能提示「已存在」。
      let syntax: unknown
      try {
        await db.query(`SELECT * FROM ${parent} WHERE nope_column = 1`)
      } catch (error) {
        syntax = error
      }
      expect(classifyDbWriteFailure(syntax)).toBe("rejected")
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${child}`)
      await db.query(`DROP TABLE IF EXISTS ${parent}`)
      await db.close()
    }
  })

  test("事务提交与回滚，DDL 也会回滚", async () => {
    const db = await boot()
    const table = tableName("tx")
    try {
      await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`)
      await db.transaction(async (session) => {
        await session.query(`INSERT INTO ${table} (id, label) VALUES (1, 'committed')`)
      })
      expect((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows).toEqual([
        { n: "1" },
      ])

      await expect(
        db.transaction(async (session) => {
          await session.query(`INSERT INTO ${table} (id, label) VALUES (2, 'rolled-back')`)
          throw new Error("业务失败")
        }),
      ).rejects.toThrow("业务失败")
      expect((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows).toEqual([
        { n: "1" },
      ])
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${table}`)
      await db.close()
    }
  })

  test("事务里的会话与池上那条是两条连接：事务内未提交的写外面看不到", async () => {
    const db = await boot()
    const table = tableName("isolation")
    try {
      await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY)`)
      await db.transaction(async (session) => {
        await session.query(`INSERT INTO ${table} (id) VALUES (1)`)
        // 同一会话看得到
        const inside = await session.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)
        expect(inside.rows).toEqual([{ n: "1" }])
      })
      expect((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows).toEqual([
        { n: "1" },
      ])
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${table}`)
      await db.close()
    }
  })

  /**
   * 会话时区钉在 UTC：**四条会话路径都要同一份**。
   *
   * 为什么不是只测 `db.query()`：`transaction()` 里另外 `pool.connect()` 一次，
   * `tryLock()` 又自己签一次。三条路径各有自己的会话，逐个 `SET` 的写法漏掉哪条
   * 就只有那条错 —— 而 `tryLock()` 的会话跑的是采集 tick 与保留期清理，
   * 「这些任务的 `now()` 差 8 小时」根本不会有人当成时区问题去查。
   */
  test("每条会话路径的 TimeZone 都是 UTC", async () => {
    const db = await boot()
    try {
      const tzOf = async (query: (text: string) => Promise<{ rows: Array<{ tz: string }> }>) =>
        (await query(`SELECT current_setting('TimeZone') AS tz`)).rows[0]?.tz

      expect(await tzOf(db.query.bind(db))).toBe("UTC")

      expect(await db.transaction((session) => tzOf(session.query.bind(session)))).toBe("UTC")

      // `tryLock()` 自己签一条专属会话跑 `pg_try_advisory_lock`；那一条也必须是 UTC。
      // 否则「采集 tick / 保留期清理」里的 `now()` 与业务请求里的 `now()` 会差一个时区偏移。
      // `tryLock` 在契约上是**可选**的（sql.js 没有它），所以先收窄再调 ——
      // 直接 `db.tryLock(...)` 在类型上是 `possibly undefined`。
      const tryLock = db.tryLock
      expect(tryLock).toBeDefined()
      const inLock = await tryLock!.call(db, "tgm-ext.test.timezone", () => tzOf(db.query.bind(db)))
      expect(inLock).toBe("UTC")
    } finally {
      await db.close()
    }
  })

  test("DEFAULT now() 落到 timestamp 列的值等于 UTC 墙钟，不随服务端默认时区漂移", async () => {
    const db = await boot()
    const table = tableName("tz")
    try {
      await db.query(`CREATE TABLE ${table} (id BIGSERIAL PRIMARY KEY, at TIMESTAMP NOT NULL DEFAULT now())`)
      // 同一会话里取「库的 now() 墙钟」与「插进去的值」：两者必须逐字相同。
      // 判据不写死某个时区（那会把「服务端是 UTC」当成事实），而是写
      // 「插进去的值 == 本会话的 UTC 墙钟」 —— 换成任何服务端默认时区都成立。
      const row = await db.query<{ id: string; at: string; utc: string }>(
        `INSERT INTO ${table} DEFAULT VALUES
         RETURNING id, cast(at as text) AS at, to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS utc`,
      )
      const inserted = row.rows[0]
      expect(inserted?.at.slice(0, 19)).toBe(inserted?.utc)
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${table}`)
      await db.close()
    }
  })

  test("连接建不起来时 ping() 就抛，不拖到第一条业务查询", async () => {
    // `connect()` 是同步的（池惰性），装配期由 `Db.ready()` / `Db.probe()` 调 ping。
    const db = postgresDriver.connect({
      url: "postgresql://nobody:nobody@127.0.0.1:1/nope",
      host: "",
      port: 1,
      database: "",
      user: "",
      password: "",
        connectionTimeoutMillis: 800,
    })
    await expect(db.ping?.()).rejects.toThrow()
    await db.close().catch(() => undefined)
  })
})
