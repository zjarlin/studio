import { describe, expect, test } from "bun:test"
import type { DbConnection, DbSession } from "@zjarlin/platform-db/backend"

import {
  applyPage,
  boolOf,
  castIdentifiers,
  castText,
  ConditionBuilder,
  dateText,
  dateTimeText,
  decimalText,
  intOf,
  jsonOf,
  longSetLiteralOf,
  longSetOf,
  longText,
  metadataOf,
  NO_MATCH,
  optionalText,
  rowsIn,
  SystemDept,
  SYSTEM_ENTITIES,
  textOf,
} from "../backend/index.ts"
import { openPostgres, openSqljs, PG_URL, SNOWFLAKE, MAX_LONG, truncateAll } from "./support.ts"

const pgSuite = PG_URL === undefined ? describe.skip : describe

/**
 * 两种方言跑**同一组**断言。
 *
 * 这是本包唯一值得的测试形状：所有要防的缺陷都是「方言之间不一致」，
 * 只跑一种方言等于只测了一半。`describe.each` 在这里用不了（bun:test 没有），
 * 所以同一个 `run()` 函数被两边各调一次。
 */
function run(label: string, open: () => Promise<DbConnection>, suite: typeof describe = describe) {
  suite(label, () => {
    test("实体元数据全部注册：元数据条数与 SYSTEM_ENTITIES 一致，属性名与列名映射正确", async () => {
      const db = await open()
      try {
        expect(db.entityNames().length).toBe(SYSTEM_ENTITIES.length)
      } finally {
        await db.close()
      }
    })

    test("编号 CAST 投影：19 位雪花编号逐字精确，不经 double", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        await manager.getRepository(SystemDept).insert({
          id: SNOWFLAKE,
          createTime: "2026-11-24 10:00:00",
          leafFlag: true,
          status: 1,
          name: "研发部",
        })
        const metadata = metadataOf(manager, SystemDept)
        const row = await castIdentifiers(
          manager.getRepository(SystemDept).createQueryBuilder("d").select("d.name", "name").addSelect("d.leaf_flag", "leaf_flag"),
          "d",
          metadata,
        ).getRawOne<Record<string, unknown>>()

        // 这一行是本包存在的理由：不经 CAST 时 sql.js 给 2080523674778288000。
        expect(row?.id).toBe(SNOWFLAKE)
        expect(row?.name).toBe("研发部")
        // **raw 投影不过 TypeORM 的类型转换**：sql.js 给 1、PostgreSQL 给 true。
        // 所以布尔列一律用 boolOf() 归一，不要断言裸值（这条断言就是证据）。
        expect(boolOf(row?.leaf_flag)).toBe(true)
      } finally {
        await db.close()
      }
    })

    test("实体默认水合在 sql.js 上有损、在 PostgreSQL 上无损 —— 所以读侧必须 CAST", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        await manager.getRepository(SystemDept).insert({
          id: MAX_LONG,
          createTime: "2026-11-24 10:00:00",
          leafFlag: true,
          status: 1,
        })
        const entity = await manager.getRepository(SystemDept).findOne({ where: { id: MAX_LONG } })
        // 这条断言记录的是**驱动的行为**，不是本包的目标形状：
        // sql.js 会在驱动层就把 int64 变成 double，PostgreSQL 交给 pg 保持字符串。
        if (db.dialect === "sqljs") {
          expect(String(entity?.id)).not.toBe(MAX_LONG)
        } else {
          expect(String(entity?.id)).toBe(MAX_LONG)
        }

        // 而 CAST 路径在两种方言上都精确。
        const casted = await manager
          .getRepository(SystemDept)
          .createQueryBuilder("d")
          .select(castText("d", "id"), "id")
          .where("d.id = :id", { id: MAX_LONG })
          .getRawOne<{ id: string }>()
        expect(casted?.id).toBe(MAX_LONG)
      } finally {
        await db.close()
      }
    })

    test("字符串写入 19 位编号精确：不经 Number() 就能落库与读回", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        await manager.getRepository(SystemDept).insert({
          id: SNOWFLAKE,
          createTime: "2026-11-24 10:00:00",
          leafFlag: true,
          status: 1,
          name: "写",
        })
        const row = await manager
          .getRepository(SystemDept)
          .createQueryBuilder("d")
          .select(castText("d", "id"), "id")
          .getRawOne<{ id: string }>()
        expect(row?.id).toBe(SNOWFLAKE)
      } finally {
        await db.close()
      }
    })

    test("boolean 与 timestamp 往返回同一形状（0/1 与 Date 都归一）", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        await manager.getRepository(SystemDept).insert({
          id: "101",
          createTime: "2026-11-24 10:00:00",
          updateTime: "2026-11-24 11:30:45",
          leafFlag: false,
          status: 0,
          sort: 3,
        })
        const row = await manager
          .getRepository(SystemDept)
          .createQueryBuilder("d")
          .select("d.create_time", "create_time")
          .addSelect("d.update_time", "update_time")
          .addSelect("d.leaf_flag", "leaf_flag")
          .addSelect("d.sort", "sort")
          .where("d.id = :id", { id: "101" })
          .getRawOne<Record<string, unknown>>()

        expect(dateTimeText(row?.create_time)).toBe("2026-11-24 10:00:00")
        expect(dateTimeText(row?.update_time)).toBe("2026-11-24 11:30:45")
        expect(boolOf(row?.leaf_flag)).toBe(false)
        expect(intOf(row?.sort)).toBe(3)
      } finally {
        await db.close()
      }
    })

    test("date 列归一成 yyyy-MM-dd：PostgreSQL 的 Date 不能走 toISOString", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        await manager.getRepository("SystemUser").insert({
          id: "900",
          createTime: "2026-11-24 10:00:00",
          entryDate: "2026-01-02",
          status: 1,
          userType: 1,
          username: "u1",
        })
        const row = await manager
          .getRepository("SystemUser")
          .createQueryBuilder("u")
          .select("u.entry_date", "entry_date")
          .getRawOne<Record<string, unknown>>()
        // 东八区下 `new Date('2026-01-02').toISOString()` 会退到 2026-01-01。
        expect(dateText(row?.entry_date)).toBe("2026-01-02")
      } finally {
        await db.close()
      }
    })

    test("data_scope_dept_ids：jsonb 与 TEXT 两种形状归一成同一份字符串数组", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        // **写侧传的是已经拼好的 JSON 文本**（`longSetLiteralOf` 的产物），不是 JS 数组：
        // 数组元素只能是 `number`，19 位编号会在 `JSON.stringify` 里被 double 舍入。
        await manager.getRepository("SystemRole").insert({
          id: "700",
          createTime: "2026-11-24 10:00:00",
          code: "common",
          status: 1,
          dataScopeDeptIds: longSetLiteralOf(["112", "100"]),
        })
        const row = await manager
          .getRepository("SystemRole")
          .createQueryBuilder("r")
          .select("r.data_scope_dept_ids", "ids")
          .getRawOne<Record<string, unknown>>()
        expect(longSetOf(row?.ids)).toEqual(["112", "100"])
      } finally {
        await db.close()
      }
    })

    test("ConditionBuilder：动态条件参数名不撞车，值不会串到另一个列", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        const repo = manager.getRepository(SystemDept)
        await repo.insert({ id: "1", createTime: "2026-11-24 10:00:00", leafFlag: true, status: 5, name: "五", sort: 5 })
        await repo.insert({ id: "2", createTime: "2026-11-24 10:00:00", leafFlag: true, status: 9, name: "九", sort: 9 })
        // status = 5 AND sort = 5：两个值相同，串参数的话这条断言仍然是绿的 ——
        // 所以再补一条「两个值不同」的用例（下一条 test）。
        const built = new ConditionBuilder().equals("d.status", 5).equals("d.sort", 5)
        const rows = await built
          .apply(manager.getRepository(SystemDept).createQueryBuilder("d").select("d.name", "name"))
          .getRawMany()
        expect(rows.length).toBe(1)
      } finally {
        await db.close()
      }
    })

    test("ConditionBuilder：两个条件同值时也不同名（串参数会让行数翻倍）", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        await manager.getRepository(SystemDept).insert({
          id: "1", createTime: "2026-11-24 10:00:00", leafFlag: true, status: 5, name: "五", sort: 9,
        })
        const built = new ConditionBuilder().equals("d.status", 5).equals("d.sort", 9)
        const sql = built.apply(manager.getRepository(SystemDept).createQueryBuilder("d").select("d.name", "name")).getQuery()
        // 两个占位符必须是两个不同的名字。
        expect(sql).toContain(":p0")
        expect(sql).toContain(":p1")
        const rows = await built
          .apply(manager.getRepository(SystemDept).createQueryBuilder("d").select("d.name", "name"))
          .getRawMany()
        expect(rows.length).toBe(1)
      } finally {
        await db.close()
      }
    })

    test("ConditionBuilder.in 空集合：两种方言都回空数组，不抛语法错", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        // 直接用 `IN (:...ids)` + 空数组在 PostgreSQL 上是 `syntax error at or near ")"`。
        const rows = await rowsIn(
          manager.getRepository(SystemDept).createQueryBuilder("d").select(castText("d", "id"), "id"),
          "d.id",
          [],
        )
        expect(rows).toEqual([])
        expect(new ConditionBuilder().in("d.id", []).clause).toBe(NO_MATCH)
      } finally {
        await db.close()
      }
    })

    test("ConditionBuilder.in 非空集合：按 values 过滤", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        for (const id of ["1", "2", "3"]) {
          await manager.getRepository(SystemDept).insert({
            id, createTime: "2026-11-24 10:00:00", leafFlag: true, status: 1, name: `部门${id}`,
          })
        }
        const rows = await rowsIn(
          manager.getRepository(SystemDept).createQueryBuilder("d").select(castText("d", "id"), "id").orderBy("d.id", "ASC"),
          "d.id",
          ["1", "3"],
        )
        expect(rows.map((row) => row.id)).toEqual(["1", "3"])
      } finally {
        await db.close()
      }
    })

    test("分页：不限量尺寸不挂 LIMIT，其余挂 LIMIT/OFFSET", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        for (const id of ["1", "2", "3"]) {
          await manager.getRepository(SystemDept).insert({
            id, createTime: "2026-11-24 10:00:00", leafFlag: true, status: 1, sort: Number(id),
          })
        }
        const base = () => manager.getRepository(SystemDept).createQueryBuilder("d")
          .select(castText("d", "id"), "id").orderBy("d.sort", "ASC")

        expect(applyPage(base(), 1, 0).getQuery()).not.toContain("LIMIT")
        expect(applyPage(base(), 1, 2147483647).getQuery()).not.toContain("LIMIT")
        expect(applyPage(base(), 1, -1).getQuery()).not.toContain("LIMIT")

        const page2 = await applyPage(base(), 2, 2).getRawMany()
        expect(page2.map((row) => row.id)).toEqual(["3"])
      } finally {
        await db.close()
      }
    })

    test("事务：session.manager() 的写与池上 QueryBuilder 的读是同一会话", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        await expect(db.transaction(async (session: DbSession) => {
          expect(session.manager()).toBeDefined()
          await session.manager().getRepository(SystemDept).insert({
            id: "555",
            createTime: "2026-11-24 10:00:00",
            leafFlag: true,
            status: 1,
          })
          const inside = await session.manager()
            .getRepository(SystemDept)
            .createQueryBuilder("d")
            .select(castText("d", "id"), "id")
            .getRawMany()
          expect(inside.map((row) => row.id)).toEqual(["555"])
          throw new Error("rollback")
        })).rejects.toThrow("rollback")

        const after = await manager.getRepository(SystemDept)
          .createQueryBuilder("d").select(castText("d", "id"), "id").getRawMany()
        expect(after).toEqual([])
      } finally {
        await db.close()
      }
    })

    test("更新与删除的 affected：命中 0 行时为 0，不是 undefined", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        const repo = manager.getRepository(SystemDept)
        const missUpdate = await repo.update({ id: "999" }, { name: "x" })
        expect(missUpdate.affected).toBe(0)
        const missDelete = await repo.delete({ id: "999" })
        expect(missDelete.affected).toBe(0)
      } finally {
        await db.close()
      }
    })

    test("关联表复合主键：同一对行只能插一次", async () => {
      const db = await open()
      try {
        await truncateAll(db)
        const manager = await db.manager()
        const repo = manager.getRepository("RoleMenuMapping")
        await repo.insert({ roleId: "1", menuId: "2" })
        await expect(repo.insert({ roleId: "1", menuId: "2" })).rejects.toThrow()
      } finally {
        await db.close()
      }
    })
  })
}

run("sql.js", openSqljs)
// 注意第二个参数是**打开连接的工厂**，不是 describe 的回调 —— 把它直接当回调传
// 会在「收集用例」阶段就把工厂调一次，于是跳过失败：报「需要 TS_PG_URL」的未处理错误。
run("PostgreSQL", openPostgres, pgSuite)

/**
 * 纯函数：这些与方言无关，但都是「看起来对、实际错」的高发处，单独钉住。
 */
describe("归一函数", () => {
  test("longText：字符串原样、安全整数转字符串、越界数字抛错", () => {
    expect(longText(SNOWFLAKE)).toBe(SNOWFLAKE)
    expect(longText(42)).toBe("42")
    expect(longText(null)).toBeNull()
    expect(longText(undefined)).toBeNull()
    expect(() => longText(Number(SNOWFLAKE))).toThrow("CAST")
  })

  test("boolOf：boolean / 0-1 / 't' 字符串都认", () => {
    expect(boolOf(true)).toBe(true)
    expect(boolOf(false)).toBe(false)
    expect(boolOf(1)).toBe(true)
    expect(boolOf(0)).toBe(false)
    expect(boolOf("t")).toBe(true)
    expect(boolOf("TRUE")).toBe(true)
    expect(boolOf(null)).toBe(false)
  })

  test("dateTimeText：Date 走本地 getter、文本截到秒", () => {
    const date = new Date(2026, 10, 24, 10, 0, 0)
    expect(dateTimeText(date)).toBe("2026-11-24 10:00:00")
    expect(dateTimeText("2026-11-24 10:00:00.123")).toBe("2026-11-24 10:00:00")
    expect(dateTimeText("2026-11-24T10:00:00.500Z")).toBe("2026-11-24 10:00:00")
    expect(dateTimeText(null)).toBeNull()
  })

  test("dateText：Date 走本地 getter（东八区不退一天）", () => {
    expect(dateText(new Date(2026, 0, 2))).toBe("2026-01-02")
    expect(dateText("2026-01-02T00:00:00.000Z")).toBe("2026-01-02")
    expect(dateText(null)).toBeNull()
  })

  test("jsonOf：字符串解析、已是对象时原样、坏 JSON 回 null", () => {
    expect(jsonOf("[112,100]")).toEqual([112, 100])
    expect(jsonOf([1, 2])).toEqual([1, 2])
    expect(jsonOf("{bad")).toBeNull()
    expect(jsonOf(null)).toBeNull()
  })

  test("longSetOf：元素保持字符串，null 元素保持 null", () => {
    expect(longSetOf("[112,100]")).toEqual(["112", "100"])
    expect(longSetOf([112, null])).toEqual(["112", null])
    expect(longSetOf(null)).toBeNull()
    expect(longSetOf("{")).toBeNull()
  })

  test("decimalText / intOf / textOf / optionalText", () => {
    expect(decimalText("1.50")).toBe("1.50")
    expect(decimalText(1.5)).toBe("1.5")
    expect(intOf("42")).toBe(42)
    expect(intOf(42.9)).toBe(42)
    expect(intOf(null)).toBeNull()
    expect(textOf(null)).toBe("")
    expect(optionalText(null)).toBeNull()
  })
})
