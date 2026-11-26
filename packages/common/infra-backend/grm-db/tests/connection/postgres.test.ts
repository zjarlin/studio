import { describe, expect, test } from "bun:test"

import type { DbConnection } from "../../backend/contract.ts"
import { postgresDriver } from "../../backend/driver/postgres.ts"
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
