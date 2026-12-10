import { describe, expect, test } from "bun:test"

import {
  hasJsonDirectives,
  isJsonObject,
  jsonTokenText,
  parseJsonPreservingUnsafeIntegers,
  parseJsonText,
  rawJsonNumber,
  stripJsonDirectives,
} from "../shared/index.ts"

/**
 * 这些断言针对的是**迁移后的行为等价**，不是 happy path：
 *
 * 1. `parseJsonText` 失败必须抛错并保留 `cause`——运行时 CRUD 靠它区分「登记损坏」与「参数非法」，
 *    宽松地回退原串会让损坏的登记静默变成合法资源；
 * 2. `stripJsonDirectives` 必须递归到数组元素与嵌套对象——只剥第一层会让子表列把渲染态写进库；
 * 3. `isJsonObject` 必须排除 `null` 与数组——`typeof null === 'object'` 是很常见的漏判。
 */
describe("parseJsonText", () => {
  test("解析合法 JSON 文本", () => {
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 })
    expect(parseJsonText("[1,2]")).toEqual([1, 2])
    expect(parseJsonText('"text"')).toBe("text")
    expect(parseJsonText("null")).toBeNull()
  })

  test("非法 JSON 抛错并保留 cause", () => {
    let caught: unknown
    try {
      parseJsonText("{a:1}")
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toBe("JSON 数据格式非法")
    expect((caught as Error).cause).toBeInstanceOf(SyntaxError)
  })

  test("空串同样视为非法", () => {
    expect(() => parseJsonText("")).toThrow("JSON 数据格式非法")
  })
})

describe("stripJsonDirectives", () => {
  test("剥离顶层 $ 开头的键", () => {
    expect(stripJsonDirectives({ $index: 0, name: "设备" })).toEqual({ name: "设备" })
  })

  test("递归剥离数组元素与嵌套对象", () => {
    const input = {
      $cellEdit: true,
      columns: [{ $id: "c1", prop: "label", nested: { $id: "n1", value: 1 } }],
    }
    expect(stripJsonDirectives(input)).toEqual({
      columns: [{ prop: "label", nested: { value: 1 } }],
    })
  })

  test("不修改入参", () => {
    const input = { $index: 3, name: "保留" }
    stripJsonDirectives(input)
    expect(input).toEqual({ $index: 3, name: "保留" })
  })

  test("原始值与数组原样返回", () => {
    expect(stripJsonDirectives("text")).toBe("text")
    expect(stripJsonDirectives(3)).toBe(3)
    expect(stripJsonDirectives(null)).toBeNull()
    expect(stripJsonDirectives([1, "a"])).toEqual([1, "a"])
  })

  test("只剥前缀 $ 的键，中间含 $ 的键保留", () => {
    expect(stripJsonDirectives({ a$b: 1, $c: 2 })).toEqual({ a$b: 1 })
  })
})

describe("isJsonObject", () => {
  test("普通对象与无原型对象为真", () => {
    expect(isJsonObject({})).toBe(true)
    expect(isJsonObject({ a: 1 })).toBe(true)
    expect(isJsonObject(Object.create(null))).toBe(true)
  })

  test("null、数组与原始值为假", () => {
    expect(isJsonObject(null)).toBe(false)
    expect(isJsonObject([])).toBe(false)
    expect(isJsonObject([{}])).toBe(false)
    expect(isJsonObject("x")).toBe(false)
    expect(isJsonObject(0)).toBe(false)
    expect(isJsonObject(undefined)).toBe(false)
  })
})

/**
 * `stripJsonDirectives` 的**身份**语义（不是「内容相同」）。
 *
 * 这条不是洁癖：`jsonb` 列的 19 位整数原文靠 `WeakMap<父容器, 槽位>` 记着
 * （本包 `stringifyJsonPreservingIntegers`；`platform-wire/backend` 只是转发导出）。
 * 上一次这里一律 `Object.fromEntries(...)` 重建整棵树，于是**没有** `$index` 的
 * 正常提交也会把 `2121000000000000009` 写成 `…000` —— 缺陷只在空表 + 19 位编号上现形。
 */
describe("stripJsonDirectives 保持身份", () => {
  test("没有 `$` 键的树原样交回（同一引用，不是同内容的新对象）", () => {
    const tree = { a: { b: [1, { c: 2 }] } }
    const same = stripJsonDirectives(tree) as typeof tree
    expect(same).toBe(tree)
    expect(same.a).toBe(tree.a)
    expect(same.a.b).toBe(tree.a.b)
  })

  test("只有真要剥的那一层被重建，未受影响子树保持身份", () => {
    const keep = { deep: [1, 2] }
    const tree = { $index: 0, keep, other: 1 }
    const out = stripJsonDirectives(tree) as Record<string, unknown>
    expect(out).not.toBe(tree as unknown)
    expect(out.$index).toBeUndefined()
    expect(out.keep).toBe(keep)
  })

  test("`hasJsonDirectives` 递归到数组元素与嵌套值；纯数据树为假", () => {
    expect(hasJsonDirectives({ a: 1, b: { c: [2, 3] } })).toBe(false)
    expect(hasJsonDirectives([{ a: 1 }, { $id: 2 }])).toBe(true)
    expect(hasJsonDirectives({ a: { b: { $cellEdit: true } } })).toBe(true)
    expect(hasJsonDirectives("text")).toBe(false)
    expect(hasJsonDirectives(null)).toBe(false)
  })
})

/**
 * 保真数字标记的判据：只认 `JSON.rawJSON` 的真实形状。
 *
 * 这条判据同时服务三类调用方 —— 浏览器快照、数值编辑控件、后端读侧。
 * 放宽成「带 `rawJSON` 键就是标记」会把用户存进 `jsonb` 的业务对象当成框架元信息。
 */
describe("jsonTokenText", () => {
  test("认出真实标记并给出原文", () => {
    expect(jsonTokenText(rawJsonNumber("9007199254740993"))).toBe("9007199254740993")
    expect(jsonTokenText(rawJsonNumber("-2121000000000000009"))).toBe("-2121000000000000009")
  })

  test("普通值、有原型对象与假 rawJSON 键都不认", () => {
    expect(jsonTokenText(9)).toBeUndefined()
    expect(jsonTokenText("9007199254740993")).toBeUndefined()
    expect(jsonTokenText(null)).toBeUndefined()
    expect(jsonTokenText(undefined)).toBeUndefined()
    expect(jsonTokenText(JSON.parse('{"rawJSON":"9"}'))).toBeUndefined()
    expect(jsonTokenText(Object.assign(Object.create(null), { rawJSON: 9 }))).toBeUndefined()
  })
})


/**
 * 不安全整数保真标记用于协议读数：解析结果必须仍能直接 JSON 序列化，
 * 且不同原文在 `number` 会舍成同一个值时仍保持可区分。
 */
describe("unstable integer tokens", () => {
  test("rawJsonNumber only accepts JSON number text and serializes as a number", () => {
    const token = rawJsonNumber("9007199254740993")
    expect(jsonTokenText(token)).toBe("9007199254740993")
    expect(JSON.stringify({ value: token })).toBe('{"value":9007199254740993}')
    expect(() => rawJsonNumber("not-a-number")).toThrow()
  })

  test("only integer tokens that cannot round-trip as number keep their source text", () => {
    const parsed = parseJsonPreservingUnsafeIntegers(
      '{"low":9007199254740991,"edge":9007199254740992,"high":9007199254740993,"fraction":20.0}',
    ) as Record<string, unknown>
    expect(parsed.low).toBe(9007199254740991)
    expect(jsonTokenText(parsed.edge)).toBe("9007199254740992")
    expect(jsonTokenText(parsed.high)).toBe("9007199254740993")
    expect(parsed.fraction).toBe(20)
    expect(JSON.stringify(parsed)).toBe(
      '{"low":9007199254740991,"edge":9007199254740992,"high":9007199254740993,"fraction":20}',
    )
  })
})
