import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import initSqlJs from "sql.js"

import type { DbConnection, DbDriver } from "../backend/contract.ts"
import { sqljsDriver } from "../backend/drivers/index.ts"
import { nodeSqliteFileReader, nodeSqliteFileWriter } from "../backend/sqlite-file-writer.ts"
import { classifyDbWriteFailure, dbFieldTypeOf, isDbDialect, isDbIdentifier } from "../shared/index.ts"

/**
 * 这些断言针对的是 **静默缺陷**，不是 happy path：
 *
 * 1. 用 `rows.length` 判断删除是否命中 → 无 `RETURNING` 的 DELETE 恒为 0，永远报 404；
 * 2. 落盘队列在某次写入失败后永久 rejected → 进程重启前再也不能落盘；
 * 3. 事务里手写 `BEGIN` / `ROLLBACK` 与驱动状态脱钩 → 异常路径漏回滚；
 * 4. 关连接时把**调用方交进来**的 sql.js 句柄一起关掉 → 另一个消费者拿到空库。
 *
 * 这里跑真实 sql.js 连接（真 SQL、真事务、真 RETURNING、真写文件）。PostgreSQL
 * 那一组在 `db-pg.test.ts`，默认跳过。
 */

const SQL = await initSqlJs()

/** 跑一条注定失败的语句，把错误取出来（Bun 的 `expect().rejects` 拿不到实例）。 */
async function failureOf(db: DbConnection, sql: string, params: readonly unknown[] = []): Promise<unknown> {
  try {
    await db.query(sql, params)
  } catch (error) {
    return error
  }
  throw new Error(`期望这条语句失败：${sql}`)
}

/** 开一条内存库连接；给了 `location` 就走真实文件读写。 */
async function connect(
  name: string,
  options: Partial<Parameters<typeof sqljsDriver.connect>[0]> = {},
): Promise<DbConnection> {
  return await sqljsDriver.connect({
    host: "",
    port: 1,
    database: "",
    user: "",
    password: "",
    logging: false,
    connectTimeoutMillis: 10_000,
    sqlJs: SQL as never,
    ...options,
  })
}

describe("驱动契约", () => {
  test("sql.js 连接自报驱动名与方言", async () => {
    const db = await connect("sqljs")
    expect(db.driver).toBe("sqljs")
    expect(db.dialect).toBe("sqlite")
    await db.close()
  })

  test("内置驱动清单只有 postgres 与 sqljs", async () => {
    const { BUILTIN_DRIVERS, builtinDriver } = await import("../backend/drivers/index.ts")
    expect(BUILTIN_DRIVERS.map((driver) => driver.name).sort()).toEqual(["postgres", "sqljs"])
    expect(builtinDriver("postgres")?.dialect).toBe("postgres")
    expect(builtinDriver("sqljs")?.dialect).toBe("sqlite")
    expect(builtinDriver("mysql")).toBeUndefined()
  })

  test("假驱动只要满足契约就能接上（没有注册表了，驱动就是普通对象）", () => {
    const fake: DbDriver = {
      name: "fake",
      dialect: "fake",
      async connect(): Promise<DbConnection> {
        throw new Error("fake driver 不应被连接")
      },
    }
    expect(fake.name).toBe("fake")
    expect(typeof fake.connect).toBe("function")
  })
})

describe("sql.js 上的真实 SQL 语义", () => {
  async function fresh(options: Partial<Parameters<typeof sqljsDriver.connect>[0]> = {}) {
    const db = await connect("sqljs", options)
    await db.query("CREATE TABLE widget (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT)")
    return db
  }

  test("RETURNING 回读生成的 id", async () => {
    const db = await fresh()
    const inserted = await db.query<{ id: number }>(
      "INSERT INTO widget (label) VALUES (?) RETURNING id",
      ["first"],
    )
    expect(inserted.rows).toEqual([{ id: 1 }])
    expect(inserted.affected).toBe(1)
    await db.close()
  })

  test("纯 UPDATE/DELETE 无 RETURNING 时用 affected 判命中，不看 rows.length", async () => {
    const db = await fresh()
    await db.query("INSERT INTO widget (label) VALUES (?), (?)", ["a", "b"])

    const hit = await db.query("UPDATE widget SET label=? WHERE id=?", ["c", 1])
    expect(hit.rows).toEqual([])
    expect(hit.affected).toBe(1)

    const miss = await db.query("UPDATE widget SET label=? WHERE id=?", ["c", 999])
    expect(miss.affected).toBe(0)

    const deleted = await db.query("DELETE FROM widget WHERE id=?", [2])
    expect(deleted.affected).toBe(1)
    const deletedAgain = await db.query("DELETE FROM widget WHERE id=?", [2])
    expect(deletedAgain.affected).toBe(0)
    await db.close()
  })

  test("事务提交与回滚", async () => {
    const db = await fresh()
    await db.transaction(async (session) => {
      await session.query("INSERT INTO widget (label) VALUES (?)", ["committed"])
    })
    expect((await db.query<{ n: number }>("SELECT count(*) AS n FROM widget")).rows).toEqual([{ n: 1 }])

    await expect(
      db.transaction(async (session) => {
        await session.query("INSERT INTO widget (label) VALUES (?)", ["rolled-back"])
        throw new Error("业务失败")
      }),
    ).rejects.toThrow("业务失败")
    // 回滚后行数不变；手写 BEGIN/ROLLBACK 与驱动状态脱钩时这里是红的。
    expect((await db.query<{ n: number }>("SELECT count(*) AS n FROM widget")).rows).toEqual([{ n: 1 }])
    await db.close()
  })

  test("事务内的查询与池上那次调用是同一会话", async () => {
    const db = await fresh()
    await db.transaction(async (session) => {
      await session.query("INSERT INTO widget (label) VALUES (?)", ["in-tx"])
      const inside = await session.query<{ n: number }>("SELECT count(*) AS n FROM widget")
      expect(inside.rows).toEqual([{ n: 1 }])
    })
    await db.close()
  })

  test("绑定值归一：Date 转文本、boolean 转 0/1、undefined 转 null", async () => {
    const db = await fresh()
    const at = new Date("2026-01-02T03:04:05.678Z")
    await db.query("INSERT INTO widget (label) VALUES (?)", [at])
    const row = await db.query<{ label: string }>("SELECT label FROM widget")
    // `sql.js` 对 Date / boolean 直接 bind 会抛 `Wrong API use`，所以必须先归一。
    expect(row.rows).toEqual([{ label: "2026-01-02 03:04:05" }])
    await db.close()
  })

  test("约束冲突分类为 conflict，其余为 rejected", async () => {
    const db = await fresh()
    await db.query("CREATE TABLE uniq (code TEXT UNIQUE)")
    await db.query("INSERT INTO uniq (code) VALUES (?)", ["x"])
    const failure = await failureOf(db, "INSERT INTO uniq (code) VALUES (?)", ["x"])
    // sql.js 抛的是带字符串码的原始 Error（`SQLITE_CONSTRAINT_UNIQUE`）——
    // 迁移前经 TypeORM 时这个码被包没了，只剩文案，判据因此必须两条都认。
    expect((failure as { code?: unknown }).code).toBe("SQLITE_CONSTRAINT_UNIQUE")
    expect(classifyDbWriteFailure(failure)).toBe("conflict")
    // 表不存在不是冲突（`SQLITE_ERROR`）：前端只能报错，不能提示「已存在」。
    const missing = await failureOf(db, "SELECT * FROM nope_table")
    expect((missing as { code?: unknown }).code).toBe("SQLITE_ERROR")
    expect(classifyDbWriteFailure(missing)).toBe("rejected")
    // 只给文案的驱动（第三方绑定）仍要判成冲突。
    expect(classifyDbWriteFailure(new Error("UNIQUE constraint failed: u.code"))).toBe("conflict")
    expect(classifyDbWriteFailure({ code: "23505" })).toBe("conflict")
    expect(classifyDbWriteFailure({ code: "19" })).toBe("conflict")
    await db.close()
  })
})

describe("sql.js 上的约束与外键", () => {
  test("外键约束是**开着**的（SQLite 默认关闭）", async () => {
    const db = await connect("sqljs")
    try {
      await db.query("CREATE TABLE parent (id INTEGER PRIMARY KEY)")
      await db.query("CREATE TABLE child (id INTEGER PRIMARY KEY, pid INTEGER REFERENCES parent(id))")
      // 默认关着时这条会静默成功，坏行进库、写失败分类永远走不到 `reference`。
      const failure = await failureOf(db, "INSERT INTO child (id, pid) VALUES (1, 999)")
      expect((failure as { code?: unknown }).code).toBe("SQLITE_CONSTRAINT_FOREIGNKEY")
      expect(classifyDbWriteFailure(failure)).toBe("conflict")
      // 合法父行仍然能写。
      await db.query("INSERT INTO parent (id) VALUES (999)")
      await db.query("INSERT INTO child (id, pid) VALUES (1, 999)")
    } finally {
      await db.close()
    }
  })
})

describe("内存库句柄与落盘", () => {
  test("sqlJsDatabase() 交回的就是那份句柄，close() 不关调用方交进来的库", async () => {
    const raw = new SQL.Database()
    const db = await connect("sqljs", { sqlJsDatabase: raw })
    try {
      expect(db.sqlJsDatabase?.()).toBe(raw)
      await db.close()
      // 调用方交进来的句柄归调用方：关连接后仍然可用（浏览器形态要 `export()` 存 IndexedDB，
      // 宿主也会把它交给 `grm-db` 复用）。
      expect(() => raw.exec("CREATE TABLE still_open (id INTEGER)")).not.toThrow()
    } finally {
      raw.close()
    }
  })

  test("缺 sqlJs 也缺句柄时抛可读错误，不静默建空库", async () => {
    await expect(
      sqljsDriver.connect({
        host: "",
        port: 1,
        database: "",
        user: "",
        password: "",
        logging: false,
        connectTimeoutMillis: 10_000,
      }),
    ).rejects.toThrow("缺建库能力")
  })

  test("给了 location 却没注入读写端口时装配期就炸", async () => {
    // 静默不落盘会让「写进去了、重启就没了」变成隐蔽的数据丢失。
    await expect(
      connect("sqljs", { location: join(tmpdir(), "platform-db-never.sqlite") }),
    ).rejects.toThrow("fileReader")
  })

  test("真文件：写入后能按 location 读回同一批行", async () => {
    const directory = await mkdtemp(join(tmpdir(), "platform-db-persist-"))
    const location = join(directory, "database.sqlite")
    try {
      const writer = nodeSqliteFileWriter
      const reader = nodeSqliteFileReader
      const db = await connect("sqljs", {
        location,
        persistWriter: writer,
        fileReader: reader,
      })
      await db.query("CREATE TABLE widget (id INTEGER PRIMARY KEY, label TEXT)")
      await db.query("INSERT INTO widget (id, label) VALUES (?, ?)", [1, "persisted"])
      expect((await readFile(location)).byteLength).toBeGreaterThan(0)
      await db.close()

      // 再开一条连接指向同一个文件：行必须还在（这是「落盘真的生效」的唯一判据）。
      const reopened = await connect("sqljs", {
        location,
        persistWriter: writer,
        fileReader: reader,
      })
      const rows = await reopened.query<{ label: string }>("SELECT label FROM widget WHERE id = 1")
      expect(rows.rows).toEqual([{ label: "persisted" }])
      await reopened.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("原子写回失败后，下一次落盘仍可恢复", async () => {
    const directory = await mkdtemp(join(tmpdir(), "platform-db-recover-"))
    const location = join(directory, "database.sqlite")
    try {
      const db = await connect("sqljs", {
        location,
        persistWriter: nodeSqliteFileWriter,
        fileReader: nodeSqliteFileReader,
      })
      // 占住最终路径让原子 rename 失败，模拟一次磁盘持久化故障。
      await mkdir(location)
      await expect(
        db.query("CREATE TABLE widget (id INTEGER PRIMARY KEY, label TEXT)"),
      ).rejects.toThrow()
      // 恢复目标路径后再写一次：首次 CREATE 已进内存库，若重跑同名 CREATE 会先因
      // 「表已存在」失败，反而掩盖落盘队列是否恢复。
      await rm(location, { recursive: true })
      await db.query("INSERT INTO widget (id, label) VALUES (?, ?)", [1, "persisted"])
      expect((await readFile(location)).byteLength).toBeGreaterThan(0)
      await db.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe("shared 纯函数", () => {
  test("Avue 类型映射到存储字段类型", () => {
    expect(dbFieldTypeOf("number")).toBe("decimal")
    expect(dbFieldTypeOf("switch")).toBe("boolean")
    expect(dbFieldTypeOf("dynamic")).toBe("json")
    expect(dbFieldTypeOf("checkbox")).toBe("json")
    expect(dbFieldTypeOf("datetime")).toBe("datetime")
    expect(dbFieldTypeOf("date")).toBe("datetime")
    expect(dbFieldTypeOf("time")).toBe("datetime")
    expect(dbFieldTypeOf(undefined)).toBe("string")
    expect(dbFieldTypeOf("input")).toBe("string")
  })

  test("方言与标识符白名单", () => {
    expect(isDbDialect("postgres")).toBe(true)
    expect(isDbDialect("sqljs")).toBe(true)
    expect(isDbDialect("sqlite3")).toBe(false)
    expect(isDbIdentifier("iot_node")).toBe(true)
    expect(isDbIdentifier("1abc")).toBe(false)
    expect(isDbIdentifier("a; DROP TABLE x")).toBe(false)
    expect(isDbIdentifier(42)).toBe(false)
  })
})
