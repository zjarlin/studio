import { describe, expect, test } from "bun:test"

import {
  bindId,
  boolOf,
  castText,
  dateText,
  dateTimeText,
  decimalText,
  intOf,
  isIdentifierColumn,
  jsonOf,
  longSetLiteralOf,
  longSetOf,
  longText,
  optionalText,
  SYSTEM_ENTITIES,
  textOf,
} from "../backend/index.ts"

/**
 * 本包**不连数据库**。
 *
 * 这条边界是本轮换 ORM 的直接结果：包原先导出的读写辅助全部长在 TypeORM 的
 * `QueryBuilder` 上，于是它的用例必须先起一个真库才能验「CAST 保精度」「布尔归一」
 * —— 而那些结论现在**只属于一个包**，即 `grm-db`：
 *
 * | 要证明的事 | 现在守它的用例 |
 * | --- | --- |
 * | 编号列 cast 后逐字精确（两种方言） | `grm-db/tests/precision.test.ts` |
 * | 空集合 / `LIKE` 转义 / json 判据的方言一致 | `grm-db/tests/{filter,like,json-filter}.test.ts` |
 * | 描述符 → 模型 → 真表列集合 | 宿主 `backend-ts/tests/database/entity-model-bridge.test.ts` |
 *
 * 留一份在这里只会是**第三份**同一结论的副本，而三份都有自己的方言夹具要维护 ——
 * 本仓已经吃过这个亏（`system-api` 的 `projection.ts` 与 `entity-model` 的
 * `castIdentifiers` 是同一口径的两份实现）。
 *
 * 所以本文件只剩下「纯函数与纯数据的形状」：归一的最后一跳、编号绑定的守卫、
 * CAST 片段的原文、以及「哪些列算编号列」的判据。
 */

/** 182 真库里有 19 位雪花编号；夹具用**同一量级**的值，小于 2^53 的整数测不出精度丢失。 */
const SNOWFLAKE = "2080523674778288146"

describe("编号与文本的归一", () => {
  test("longText：字符串原样、安全整数转字符串、越界数字抛错", () => {
    expect(longText(SNOWFLAKE)).toBe(SNOWFLAKE)
    expect(longText(42)).toBe("42")
    expect(longText(null)).toBeNull()
    expect(longText(undefined)).toBeNull()
    // 走到这个分支说明 SQL 层忘了 CAST：报错比静默舍入好，后者会让「查不到刚写的那行」。
    expect(() => longText(Number(SNOWFLAKE))).toThrow("CAST")
  })

  test("bindId：字符串原样、number 走安全整数断言、null / undefined 都是 NULL", () => {
    expect(bindId(SNOWFLAKE)).toBe(SNOWFLAKE)
    expect(bindId(42)).toBe("42")
    expect(bindId(null)).toBeNull()
    expect(bindId(undefined)).toBeNull()
    // 19 位编号过一遍 `Number()` 就已经丢精度了，写进库是**另一行**。
    expect(() => bindId(Number(SNOWFLAKE))).toThrow("Number()")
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

describe("方言归一的最后一跳", () => {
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

  test("longSetLiteralOf：输出数字字面量，19 位编号不经过 double", () => {
    // `JSON.stringify([9223372036854775807])` 会给 `[9223372036854776000]`，
    // 所以这里手拼。断言的是**字面量原文**，不是解析回来的数字。
    expect(longSetLiteralOf(["112", "100"])).toBe("[112,100]")
    expect(longSetLiteralOf([9223372036854775807n.toString()])).toBe("[9223372036854775807]")
    expect(longSetLiteralOf([null, "1"])).toBe("[null,1]")
  })
})

describe("编号列的判据与 CAST 片段", () => {
  test("castText：两种方言同一份写法", () => {
    expect(castText("t.id")).toBe("CAST(t.id AS TEXT)")
  })

  test("isIdentifierColumn：主键与 bigint 都算，integer 不算", () => {
    // 主键：`Area.id` 是 integer、`RuntimeResource.code` 是 varchar —— 它们不是
    // `bigint`，但漏掉主键的后果是「查不回刚写的那一行」，所以按主键也算。
    expect(isIdentifierColumn({ primary: true, type: "integer" })).toBe(true)
    expect(isIdentifierColumn({ primary: true, type: "varchar" })).toBe(true)
    // 外键：`system_dept.leader_user_id` / `system_menu.parent_id` 也是 bigint，
    // 与主键一样会越过 2^53。
    expect(isIdentifierColumn({ type: "bigint" })).toBe(true)
    // integer：走 CAST 只会让前端拿到字符串再做一次 `Number()`，是多一跳而不是精确。
    expect(isIdentifierColumn({ type: "integer" })).toBe(false)
    expect(isIdentifierColumn({ type: "varchar" })).toBe(false)
    expect(isIdentifierColumn({ type: "boolean" })).toBe(false)
  })

  test("判据覆盖 SYSTEM_ENTITIES 里的真实列：每张表都至少有一个编号列", () => {
    // 这条不是同义反复：`Area` 只有四列且主键是 integer，早期按 `type === 'bigint'`
    // 判会让它的 `id` 整列不 cast，而它是读侧的主键条件。
    for (const entity of SYSTEM_ENTITIES) {
      const identifiers = Object.entries(entity.columns)
        .filter(([, column]) => isIdentifierColumn(column))
        .map(([prop]) => prop)
      expect({ name: entity.name, hasIdentifier: identifiers.length > 0 })
        .toEqual({ name: entity.name, hasIdentifier: true })
    }
  })
})
