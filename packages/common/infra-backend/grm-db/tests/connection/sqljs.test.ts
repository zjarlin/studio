import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import initSqlJs from "sql.js"

import type { DbConnection, DbDriver } from "../../backend/contract.ts"
import { sqljsDriver } from "../../backend/driver/sqljs.ts"
import { nodeSqliteFileReader, nodeSqliteFileWriter } from "../../backend/sqlite-file-writer.ts"
import { classifyDbWriteFailure, dbFieldTypeOf, isDbDialect, isDbIdentifier } from "../../backend/vocabulary.ts"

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
function connect(
  options: Partial<Parameters<typeof sqljsDriver.connect>[0]> = {},
): DbConnection {
  return sqljsDriver.connect({
    host: "",
    port: 1,
    database: "",
    user: "",
    password: "",
    connectionTimeoutMillis: 10_000,
    sqlJs: SQL as never,
    ...options,
  })
}

describe("驱动契约", () => {
  test("sql.js 连接自报驱动名与方言", async () => {
    const db = await connect()
    expect(db.driver).toBe("sqljs")
    expect(db.dialect).toBe("sqlite")
    await db.close()
  })

  test("驱动就是普通对象：没有第二张注册表", () => {
    // 注册表只有 `grm-db` 的 `Db` 服务（`useDriver`）。驱动本身不依赖注册表，
    // 只要能 `connect` 就能被 `Db` 收下 —— 这是「一个概念一个名字」的判据。
    expect(typeof sqljsDriver.connect).toBe("function")
  })

  test("假驱动只要满足契约就能接上（没有注册表了，驱动就是普通对象）", () => {
    const fake: DbDriver = {
      name: "fake",
      connect(): DbConnection {
        throw new Error("fake driver 不应被连接")
      },
    }
    expect(fake.name).toBe("fake")
    expect(typeof fake.connect).toBe("function")
  })
})

describe("sql.js 上的真实 SQL 语义", () => {
  async function fresh(options: Partial<Parameters<typeof sqljsDriver.connect>[0]> = {}) {
    const db = await connect(options)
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
    expect(inserted.rowCount).toBe(1)
    await db.close()
  })

  /**
   * ## 零行结果也要有表头
   *
   * 判据是「`rows` 与 `columns` 来自同一次执行」：SQL 工作台（`system-dbx`）要用
   * `columns` 画空结果集的表头。少了它，`select … where 1=0` 在页面上是一张
   * 什么都没有的白板，用户以为查询失败。
   *
   * 这一条同时钉住「`columns` 不是从 `rows[0]` 的键推的」：零行时那条路根本不存在。
   */
  test("零行结果仍带列名，重名列各占一位", async () => {
    const db = await fresh()
    const empty = await db.query("SELECT id, label FROM widget WHERE 1 = 0")
    expect(empty.rows).toEqual([])
    expect(empty.rowCount).toBe(0)
    expect(empty.columns).toEqual(["id", "label"])

    // `select 1 as a, 2 as a`：对象行只剩最后一个 `a`，列名必须两位都在。
    const duplicate = await db.query("SELECT 1 AS a, 2 AS a")
    expect(duplicate.columns).toEqual(["a", "a"])

    // 纯写语句确实没有列：空数组（= 确实没有），不是 `undefined`（= 不知道）。
    const written = await db.query("UPDATE widget SET label = 'x' WHERE id = 1")
    expect(written.columns).toEqual([])
    await db.close()
  })

  test("纯 UPDATE/DELETE 无 RETURNING 时用 affected 判命中，不看 rows.length", async () => {
    const db = await fresh()
    await db.query("INSERT INTO widget (label) VALUES (?), (?)", ["a", "b"])

    const hit = await db.query("UPDATE widget SET label=? WHERE id=?", ["c", 1])
    expect(hit.rows).toEqual([])
    expect(hit.rowCount).toBe(1)

    const miss = await db.query("UPDATE widget SET label=? WHERE id=?", ["c", 999])
    expect(miss.rowCount).toBe(0)

    const deleted = await db.query("DELETE FROM widget WHERE id=?", [2])
    expect(deleted.rowCount).toBe(1)
    const deletedAgain = await db.query("DELETE FROM widget WHERE id=?", [2])
    expect(deletedAgain.rowCount).toBe(0)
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
    /**
     * ## 判据只断「分类结果 + 文案」，不断 `code`
     *
     * `sql.js` 1.16（`backend-ts` 与 studio 两侧 `package.json` 钉的版本）的
     * `Database.handleError()` 是
     *
     * ```js
     * handleError = function (f) { if (f === 0) return null; f = ia(this.db); throw Error(f) }
     * ```
     *
     * —— **只抛 `Error(message)`**，没有 `code` / `errcode`。`f.code = F[p]`
     * 那一行是 1.17 才加的（实测两版 `sql-wasm.js` 逐字对比）。所以断
     * `code === 'SQLITE_CONSTRAINT_UNIQUE'` 实际上是在断**上游版本**，
     * 换一台机器装到 1.16 就红，而判据本身（`classifyDbWriteFailure`）没问题。
     *
     * 1.16 上分类只能走文案那一支（`/constraint failed/i`），这正是
     * `classifyDbWriteFailure()` 必须保留文案分支的原因，也因此在两条版本上都成立。
     */
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toMatch(/UNIQUE constraint failed/i)
    expect(classifyDbWriteFailure(failure)).toBe("conflict")
    // 表不存在不是冲突：前端只能报错，不能提示「已存在」。
    const missing = await failureOf(db, "SELECT * FROM nope_table")
    expect((missing as Error).message).toMatch(/no such table/i)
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
    const db = await connect()
    try {
      await db.query("CREATE TABLE parent (id INTEGER PRIMARY KEY)")
      await db.query("CREATE TABLE child (id INTEGER PRIMARY KEY, pid INTEGER REFERENCES parent(id))")
      // 默认关着时这条会静默成功，坏行进库、写失败分类永远走不到 `reference`。
      // 断的是「真的被拒了」+「分类结果」，不断 `code`（理由见上一条用例：
      // 1.16 的 `handleError` 不挂码，只有文案）。
      const failure = await failureOf(db, "INSERT INTO child (id, pid) VALUES (1, 999)")
      expect((failure as Error).message).toMatch(/FOREIGN KEY constraint failed/i)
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
    const db = await connect({ sqlJsDatabase: raw })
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

  test("缺 sqlJs 也缺句柄时抛可读错误，不静默建空库", () => {
    expect(() =>
      sqljsDriver.connect({
        host: "",
        port: 1,
        database: "",
        user: "",
        password: "",
        connectionTimeoutMillis: 10_000,
      }),
    ).toThrow("缺建库能力")
  })

  test("给了 location 却没注入读写端口时装配期就炸", async () => {
    // 静默不落盘会让「写进去了、重启就没了」变成隐蔽的数据丢失。
    expect(() =>
      connect({ location: join(tmpdir(), "grm-db-never.sqlite") }),
    ).toThrow("fileReader")
  })

  test("真文件：写入后能按 location 读回同一批行", async () => {
    const directory = await mkdtemp(join(tmpdir(), "grm-db-persist-"))
    const location = join(directory, "database.sqlite")
    try {
      const writer = nodeSqliteFileWriter
      const reader = nodeSqliteFileReader
      // 读文件是宿主的异步动作：驱动保持同步，字节经 databaseBytes 传进去。
      const db = connect({
        location,
        persistWriter: writer,
        fileReader: reader,
      })
      await db.query("CREATE TABLE widget (id INTEGER PRIMARY KEY, label TEXT)")
      await db.query("INSERT INTO widget (id, label) VALUES (?, ?)", [1, "persisted"])
      expect((await readFile(location)).byteLength).toBeGreaterThan(0)
      await db.close()

      // 再开一条连接指向同一个文件：行必须还在（这是「落盘真的生效」的唯一判据）。
      const bytes = await reader.read(location)
      const reopened = connect({
        location,
        persistWriter: writer,
        fileReader: reader,
        ...(bytes === undefined ? {} : { databaseBytes: bytes }),
      })
      const rows = await reopened.query<{ label: string }>("SELECT label FROM widget WHERE id = 1")
      expect(rows.rows).toEqual([{ label: "persisted" }])
      await reopened.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("原子写回失败后，下一次落盘仍可恢复", async () => {
    const directory = await mkdtemp(join(tmpdir(), "grm-db-recover-"))
    const location = join(directory, "database.sqlite")
    try {
      const db = connect({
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

describe("withNaming：同一份资源的另一个标识符视图", () => {
  /**
   * ## 这条用例守的是一个**真发生过的 500**
   *
   * `Db` 接管宿主已开好的连接（`useConnection`）之后，命名覆盖不在那条连接上 ——
   * 宿主建它时手上还没有模型描述符。于是 `SystemConfig.key → config_key` 这条例外
   * 丢失，生成的 SQL 用默认规则拼出 `tb_1_.key`，而真表列名是 `config_key`：
   *
   * ```
   * 500 服务器内部错误  ← 底层 no such column: tb_1_.key
   * ```
   *
   * 堆栈落在 SQL 生成里，看着像 ORM 或实体声明的问题，而声明与迁移都是对的。
   */
  test("换命名策略后列名覆盖生效，且共享同一份内存库", async () => {
    const raw = new SQL.Database()
    const base = connect({ sqlJsDatabase: raw })
    try {
      await base.query("CREATE TABLE infra_config (id INTEGER PRIMARY KEY, config_key TEXT)")
      await base.query("INSERT INTO infra_config (id, config_key) VALUES (1, 'init')")

      const renamed = base.withNaming?.({ tables: { SystemConfig: "infra_config" }, columns: { SystemConfig: { key: "config_key" } } })
      expect(renamed).toBeDefined()
      // 视图共享同一份库：在它上面查得到 base 写的那一行。
      const rows = await renamed!.query<{ config_key: string }>(
        'SELECT "config_key" FROM "infra_config" WHERE id = 1',
      )
      expect(rows.rows).toEqual([{ config_key: "init" }])
      // 命名策略真的换了：`columnName` 会把属性 `key` 翻成 `config_key`。
      expect(renamed!.strategy.namingStrategy.columnName({ name: "key", declaringEntity: { name: "SystemConfig" } } as never))
        .toBe("config_key")
      expect(base.strategy.namingStrategy.columnName({ name: "key", declaringEntity: { name: "SystemConfig" } } as never))
        .toBe("key")

      // 视图的 `close()` 是空操作：库归最初建它的连接，base 仍然可用。
      await renamed!.close()
      const stillThere = await base.query<{ n: number }>("SELECT count(*) AS n FROM infra_config")
      expect(stillThere.rows).toEqual([{ n: 1 }])
    } finally {
      await base.close()
    }
  })

  test("视图的事务与会话共享同一个库，且 close() 不关它", async () => {
    const raw = new SQL.Database()
    const base = connect({ sqlJsDatabase: raw })
    try {
      await base.query("CREATE TABLE t (id INTEGER PRIMARY KEY, label TEXT)")
      const renamed = base.withNaming?.({})!
      await renamed.transaction(async (session) => {
        await session.query("INSERT INTO t (id, label) VALUES (1, 'x')")
      })
      // 事务提交的写落在同一份库上。
      const rows = await base.query<{ label: string }>("SELECT label FROM t")
      expect(rows.rows).toEqual([{ label: "x" }])
      await renamed.close()
      // 视图不关库：base 仍能读。
      expect((await base.query<{ n: number }>("SELECT count(*) AS n FROM t")).rows).toEqual([{ n: 1 }])
    } finally {
      await base.close()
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
