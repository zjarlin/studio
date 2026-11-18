import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"
import { EntitySchema } from "typeorm"

import * as dbPlugin from "../backend/index.ts"
import { classifyDbWriteFailure } from "../shared/index.ts"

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

async function boot() {
  const root = new Context()
  root.baseUrl = import.meta.url
  const fiber = await root.plugin(
    dbPlugin,
    dbPlugin.Config.parse({ driver: "postgres", connect: { url } }),
  )
  const db = root.db
  await db.ready()
  return { root, fiber, db }
}

/** 每个用例自己的表名，避免并行/重跑撞表；结束时清掉。 */
let sequence = 0
function tableName(prefix: string): string {
  sequence += 1
  return `t_${prefix}_${process.pid}_${sequence}`
}

suite("PostgreSQL 真库", () => {
  test("连接建立、DDL、RETURNING 与 affected", async () => {
    const { db, fiber } = await boot()
    const table = tableName("crud")
    try {
      await db.query(`CREATE TABLE ${table} (id BIGSERIAL PRIMARY KEY, label TEXT NOT NULL)`)
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO ${table} (label) VALUES ($1) RETURNING id`,
        ["first"],
      )
      // bigint 是字符串：不是 TypeORM 的怪癖，是 pg 默认按字符串返回大整数。
      expect(typeof inserted.rows[0]?.id).toBe("string")
      expect(inserted.affected).toBe(1)

      const updated = await db.query(`UPDATE ${table} SET label=$1 WHERE id=$2`, ["x", 999])
      expect(updated.rows).toEqual([])
      expect(updated.affected).toBe(0)

      const deleted = await db.query(`DELETE FROM ${table} WHERE id=$1`, [inserted.rows[0]?.id])
      expect(deleted.affected).toBe(1)
      const again = await db.query(`DELETE FROM ${table} WHERE id=$1`, [inserted.rows[0]?.id])
      expect(again.affected).toBe(0)
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${table}`)
      await fiber.dispose()
    }
  })

  test("类型映射：numeric 为字符串、boolean 为布尔、bigint 为字符串", async () => {
    const { db, fiber } = await boot()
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
      await fiber.dispose()
    }
  })

  test("约束冲突分类为 conflict（23505 / 23502 / 23503）", async () => {
    const { db, fiber } = await boot()
    const parent = tableName("parent")
    const child = tableName("child")
    try {
      await db.query(`CREATE TABLE ${parent} (id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL)`)
      await db.query(
        `CREATE TABLE ${child} (id INTEGER PRIMARY KEY, pid INTEGER REFERENCES ${parent}(id))`,
      )
      await db.query(`INSERT INTO ${parent} (id, code) VALUES (1, 'x')`)

      const failures: unknown[] = []
      // 23505 UNIQUE
      try {
        await db.query(`INSERT INTO ${parent} (id, code) VALUES (2, 'x')`)
      } catch (error) {
        failures.push(error)
      }
      // 23502 NOT NULL
      try {
        await db.query(`INSERT INTO ${parent} (id, code) VALUES (3, NULL)`)
      } catch (error) {
        failures.push(error)
      }
      // 23503 FOREIGN KEY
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
      await fiber.dispose()
    }
  })

  test("事务提交与回滚，DDL 也会回滚", async () => {
    const { db, fiber } = await boot()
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
      await fiber.dispose()
    }
  })

  test("实体运行时装/卸：元数据清单跟着变，重复声明同名实体不报错", async () => {
    const { db, fiber } = await boot()
    const table = tableName("entity")
    sequence += 1
    const entityName = `Entity${sequence}`
    const schema = new EntitySchema({
      name: entityName,
      tableName: table,
      columns: {
        id: { type: "integer", primary: true, generated: true },
        label: { type: "varchar", length: 32 },
      },
    })
    try {
      await db.query(`CREATE TABLE ${table} (id SERIAL PRIMARY KEY, label VARCHAR(32))`)
      await db.registerEntities("demo", [schema])
      const connection = await db.connection()
      expect(connection.entityNames()).toEqual([entityName])

      // 两个 owner 声明同一个实体：必须去重，否则 TypeORM 抛「重复元数据」。
      await db.registerEntities("other", [schema])
      expect(connection.entityNames()).toEqual([entityName])
      expect(db.entities()).toEqual({ demo: 1, other: 1 })

      await db.unregisterEntities("demo")
      expect(connection.entityNames()).toEqual([entityName])
      await db.unregisterEntities("other")
      expect(connection.entityNames()).toEqual([])
      // 实体表清空后，裸 SQL 仍然可用 —— 实体注册只管 ORM 元数据，不是权限闸门。
      expect((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows).toEqual([
        { n: "0" },
      ])
    } finally {
      await db.query(`DROP TABLE IF EXISTS ${table}`)
      await fiber.dispose()
    }
  })
})
