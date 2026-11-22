import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EntitySchema } from "typeorm"

import * as dbPlugin from "../backend/index.ts"
import type { DbConnection, DbDriver, DbQueryResult } from "../backend/contract.ts"
import { nodeSqliteFileWriter } from "../backend/sqlite-file-writer.ts"
import { classifyDbWriteFailure, dbFieldTypeOf, isDbDialect, isDbIdentifier } from "../shared/index.ts"

/**
 * 这些断言针对的是 **静默缺陷**，不是 happy path：
 *
 * 1. `apply()` 里偷偷连库 → 装配顺序变成隐含依赖，且测试无法「只装配不连接」；
 * 2. 驱动注册表退化成「单值 + previous 快照」→ 卸载后前一个实现被复活，永久泄漏；
 * 3. 实体累加而不是替换 → 插件热重载后出现两份同名元数据，TypeORM 报重复；
 * 4. 用 `rows.length` 判断删除是否命中 → 无 `RETURNING` 的 DELETE 恒为 0，永远报 404。
 *
 * 所以这里既跑真实 sql.js 连接（真 SQL、真事务、真 RETURNING），也用假驱动直接读注册表。
 */

async function bootDb(config: Record<string, unknown> = {}) {
  const root = new Context()
  root.baseUrl = import.meta.url
  const fiber = await root.plugin(dbPlugin, dbPlugin.Config.parse(config))
  // 配了 `location` 就是要写文件；写入实现在服务端才有，所以由装配处注入。
  // 浏览器形态不给 `location`，也就不需要这一句（见 `sqlite-file-writer.ts` 的文件头）。
  root.db.useSqliteFileWriter(nodeSqliteFileWriter)
  return { root, fiber, db: root.db }
}

/** 一个不连库的假驱动：只用来观察「谁在生效」与「卸载后谁还在」。 */
function fakeDriver(name: string, tag: string, dialect = name): DbDriver & { readonly tag: string } {
  const driver = {
    name,
    dialect,
    tag,
    async connect(): Promise<DbConnection> {
      throw new Error("fake driver 不应被连接")
    },
  }
  return driver
}

const Widget = new EntitySchema({
  name: "Widget",
  tableName: "widget",
  columns: {
    id: { type: "integer", primary: true, generated: true },
    label: { type: "varchar", length: 64 },
  },
})

const Gadget = new EntitySchema({
  name: "Gadget",
  tableName: "gadget",
  columns: {
    id: { type: "integer", primary: true, generated: true },
    label: { type: "varchar", length: 64 },
  },
})

describe("装配顺序", () => {
  test("apply 不连库，ready 才连，且 ready 幂等", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    // 关键：插件装载后连接数必须是 0，否则「先 listen 再 ready」这种错误顺序
    // 会被掩盖成「反正已经连上了」。
    expect(db.openConnections()).toEqual([])
    expect(db.isReady).toBe(false)

    const [first, second] = await Promise.all([db.ready(), db.ready()])
    expect(first).toBeUndefined()
    expect(second).toBeUndefined()
    expect(db.isReady).toBe(true)
    expect(db.openConnections()).toEqual(["sqljs"])
    expect(db.isReady).not.toBe(false)

    // 再 ready 一次不新建连接（幂等：句柄身份不变）
    const before = await db.connection()
    await db.ready()
    expect(await db.connection()).toBe(before)
    await fiber.dispose()
  })

  test("ready 是方法、isReady 才是状态：同名 getter 会被方法覆盖", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    // 回归护栏：类里同时写 `get ready()` 与 `ready()` 时，后者静默胜出，
    // `db.ready === false` 会变成 `[Function]`，任何装配断言都永远为真。
    expect(typeof db.ready).toBe("function")
    expect(typeof db.isReady).toBe("boolean")
    await db.ready()
    expect(db.isReady).toBe(true)
    await fiber.dispose()
  })

  test("卸载后连接关闭、注册表与实体表都清空", async () => {
    const { root, fiber } = await bootDb({ driver: "sqljs" })
    const db = root.db
    await db.ready()
    await db.registerEntities("demo", [Widget])
    expect(db.entities()).toEqual({ demo: 1 })

    await fiber.dispose()
    // 服务随 fiber 注销，卸载后只能读实例；这里断言 Clear 的副作用而不是服务可达性。
    expect(db.openConnections()).toEqual([])
    expect(db.entities()).toEqual({})
    expect(db.driverNames()).toEqual(["postgres", "sqljs"])
  })
})

describe("驱动同名栈", () => {
  test("同名可叠多份，最后注册的生效", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    const first = fakeDriver("sqljs", "first")
    const second = fakeDriver("sqljs", "second")
    const offFirst = db.useDriver(first)
    expect(db.driver("sqljs")).toBe(first)
    const offSecond = db.useDriver(second)
    expect(db.driver("sqljs")).toBe(second)
    offFirst()
    offSecond()
    // 两个都摘掉后回到内置实现，而不是留着已卸载的假驱动。
    expect(db.driver("sqljs").name).toBe("sqljs")
    expect(db.driver("sqljs").dialect).toBe("sqljs")
    await fiber.dispose()
  })

  test("退订只摘自己：乱序卸载不会把别人的实现摘掉或复活前一个", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    const a = fakeDriver("sqljs", "a")
    const b = fakeDriver("sqljs", "b")
    const offA = db.useDriver(a)
    const offB = db.useDriver(b)

    // 先卸载被压住的 a：生效实现仍是 b，不能「回退成内置」也不能把 a 复活。
    offA()
    expect(db.driver("sqljs")).toBe(b)
    offA()
    expect(db.driver("sqljs")).toBe(b)

    offB()
    // b 摘掉后 a 已被摘过，栈空 → 内置。快照式回退在这里会返回 a（已卸载），是缺陷。
    expect(db.driver("sqljs")).not.toBe(a)
    expect(db.driver("sqljs").name).toBe("sqljs")
    await fiber.dispose()
  })

  test("注册数超限抛错且不留下残项", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs", maxDriversPerName: 2 })
    db.useDriver(fakeDriver("sqljs", "1"))
    db.useDriver(fakeDriver("sqljs", "2"))
    expect(() => db.useDriver(fakeDriver("sqljs", "3"))).toThrow("超过上限 2")
    expect(db.inspect().stacks).toEqual({ sqljs: 2 })
    await fiber.dispose()
  })

  test("空驱动名与未知驱动名都报错", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    expect(() => db.useDriver(fakeDriver("", "x"))).toThrow("驱动名不能为空")
    expect(() => db.driver("mysql")).toThrow('未注册驱动 "mysql"')
    await fiber.dispose()
  })
})

describe("实体注册表", () => {
  test("同一 owner 重新登记是替换而不是累加", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    await db.registerEntities("demo", [Widget])
    expect(db.entities()).toEqual({ demo: 1 })
    await db.registerEntities("demo", [Widget, Gadget])
    expect(db.entities()).toEqual({ demo: 2 })
    await db.registerEntities("demo", [Gadget])
    expect(db.entities()).toEqual({ demo: 1 })

    await db.ready()
    expect(db.inspect().connections.sqljs?.sort()).toEqual(["Gadget"])
    await fiber.dispose()
  })

  test("两个 owner 声明同表只留一份元数据，不同表则都生效", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    await db.registerEntities("a", [Widget])
    await db.registerEntities("b", [Widget, Gadget])
    await db.ready()
    // 同名元数据重复会让 TypeORM 直接抛错，去重是必需的复用路径。
    expect(db.inspect().connections.sqljs?.sort()).toEqual(["Gadget", "Widget"])
    expect(db.entities()).toEqual({ a: 1, b: 2 })

    await db.unregisterEntities("b")
    expect(db.inspect().connections.sqljs).toEqual(["Widget"])
    await fiber.dispose()
  })

  test("ready 之前登记会在首连时一并应用", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    await db.registerEntities("demo", [Widget])
    expect(db.openConnections()).toEqual([])
    await db.ready()
    expect(db.inspect().connections.sqljs).toEqual(["Widget"])
    await fiber.dispose()
  })

  test("空 owner 抛错", async () => {
    const { db, fiber } = await bootDb({ driver: "sqljs" })
    await expect(db.registerEntities("", [Widget])).rejects.toThrow("实体 owner 不能为空")
    await fiber.dispose()
  })
})

describe("sql.js 上的真实 SQL 语义", () => {
  async function fresh() {
    const booted = await bootDb({ driver: "sqljs" })
    await booted.db.ready()
    await booted.db.query("CREATE TABLE widget (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT)")
    return booted
  }

  test("RETURNING 回读生成的 id", async () => {
    const { db, fiber } = await fresh()
    const inserted = await db.query<{ id: number }>(
      "INSERT INTO widget (label) VALUES (?) RETURNING id",
      ["first"],
    )
    expect(inserted.rows).toEqual([{ id: 1 }])
    expect(inserted.affected).toBe(1)
    await fiber.dispose()
  })

  test("纯 UPDATE/DELETE 无 RETURNING 时用 affected 判命中，不看 rows.length", async () => {
    const { db, fiber } = await fresh()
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
    await fiber.dispose()
  })

  test("事务提交与回滚", async () => {
    const { db, fiber } = await fresh()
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
    // 回滚后行数不变；手写 BEGIN/ROLLBACK 在 sqljs 上会和 runner 状态脱钩，这里是回归护栏。
    expect((await db.query<{ n: number }>("SELECT count(*) AS n FROM widget")).rows).toEqual([{ n: 1 }])
    await fiber.dispose()
  })

  test("事务内的查询与池上那次调用是同一会话", async () => {
    const { db, fiber } = await fresh()
    await db.transaction(async (session) => {
      await session.query("INSERT INTO widget (label) VALUES (?)", ["in-tx"])
      const inside = await session.query<{ n: number }>("SELECT count(*) AS n FROM widget")
      expect(inside.rows).toEqual([{ n: 1 }])
    })
    await fiber.dispose()
  })

  test("SQLite 原子写回失败后，下一次持久化仍可恢复", async () => {
    const directory = await mkdtemp(join(tmpdir(), "platform-db-persist-"))
    const location = join(directory, "database.sqlite")
    try {
      const { root, fiber } = await bootDb({
        driver: "sqljs",
        connect: { location },
      })
      const db = root.db
      await db.ready()
      // 占住最终路径让原子 rename 失败，模拟一次磁盘持久化故障。
      await mkdir(location)
      await expect(
        db.query("CREATE TABLE widget (id INTEGER PRIMARY KEY, label TEXT)"),
      ).rejects.toThrow()
      // 恢复目标路径后用一个新写入验证持久化队列可继续工作。首次 CREATE 已进入内存库，
      // 若重跑同名 CREATE 会先因「表已存在」失败，反而掩盖持久化队列是否恢复。
      await rm(location, { recursive: true })
      await db.query("INSERT INTO widget (id, label) VALUES (?, ?)", [1, "persisted"])
      expect((await readFile(location)).byteLength).toBeGreaterThan(0)
      await fiber.dispose()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("约束冲突分类为 conflict，其余为 rejected", async () => {
    const { db, fiber } = await fresh()
    await db.query("CREATE TABLE uniq (code TEXT UNIQUE)")
    await db.query("INSERT INTO uniq (code) VALUES (?)", ["x"])
    let failure: unknown
    try {
      await db.query("INSERT INTO uniq (code) VALUES (?)", ["x"])
    } catch (error) {
      failure = error
    }
    expect(failure).toBeDefined()
    // sql.js 的约束错误码是 19（SQLITE_CONSTRAINT）—— 前端的「数据已存在」提示靠这一条。
    expect(classifyDbWriteFailure(failure)).toBe("conflict")
    expect(classifyDbWriteFailure(new Error("syntax error"))).toBe("rejected")
    expect(classifyDbWriteFailure({ code: "23505" })).toBe("conflict")
    await fiber.dispose()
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
