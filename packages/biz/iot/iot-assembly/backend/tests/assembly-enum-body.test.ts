import { describe, expect, test } from 'bun:test'
import {
  receiveIndexedBody,
  sourceAt,
} from '../controller/assembly-controller.ts'

/**
 * `call.receive<AssemblyConfiguration>()` 里两处**枚举**位置的判据。
 *
 * ## 为什么要钉这一组
 *
 * 修前这两处一个方向都没判对：
 *
 * | 提交 | JVM（`:48099` 实测） | 修前 TS |
 * | --- | --- | --- |
 * | `kind: "write"`（小写）| 400 `请求体缺失…` | 200，把 `"write"` 原样存进库 |
 * | `kind: "READ"`（不存在的常量）| 400 同上 | 200，同样存进库 |
 * | `kind: 1`（序号）| 200（= `WAIT`）| 400 —— JVM 认得的写法被拒 |
 * | `kind: 1.0`（JSON 小数）| 400 | （随上一行一起被拒，理由不对）|
 *
 * 前两行是「存进了脏数据」，后两行是「把合法请求判成非法」。而 `kind: 1`
 * 这种写法在导出的旧 JSON 里确实出现过，所以不是假想输入。
 *
 * ## 为什么 1 与 1.0 在 JS 里区分不出来
 *
 * `JSON.parse('1.0')` 与 `JSON.parse('1')` 都是 `number 1`。Jackson 那边是
 * `DoubleNode` 与 `IntNode` 两种节点，只有后者能转枚举序号。所以判据必须回到
 * **原文** —— `receiveIndexedBody()` 用 `JSON.parse` 的 reviver 第三参
 * （`context.source`，ES2025，Bun 与 Node 都已实现）把「父容器 → 槽位 → 原文」
 * 记下来，`sourceAt()` 再沿实际的父子关系取。
 */

const PUT = (body: string) => {
  const { body: parsed, origin } = receiveIndexedBody(body, 'application/json')
  return { parsed, origin }
}

describe('整数原文索引：认得出 1 与 1.0 的差别', () => {
  test('整数字面量有原文，小数/指数没有', () => {
    const { parsed, origin } = PUT('{"a":1,"b":1.0,"c":1e0,"d":-3,"e":"1"}')
    const root = parsed as Record<string, unknown>
    expect(sourceAt(origin, root, 'a')).toBe('1')
    expect(sourceAt(origin, root, 'b')).toBe('1.0')
    expect(sourceAt(origin, root, 'c')).toBe('1e0')
    expect(sourceAt(origin, root, 'd')).toBe('-3')
    expect(sourceAt(origin, root, 'e')).toBeUndefined()
  })

  test('数组下标与对象键名各记各的，不互相污染', () => {
    const { parsed, origin } = PUT('{"steps":[{"kind":0},{"kind":2}],"condition":{"kind":1}}')
    const root = parsed as Record<string, any>
    const [first, second] = root.steps as Record<string, unknown>[]
    expect(sourceAt(origin, first!, 'kind')).toBe('0')
    expect(sourceAt(origin, second!, 'kind')).toBe('2')
    expect(sourceAt(origin, root.condition, 'kind')).toBe('1')
  })

  test('两数组元素同值时按下标取：`[{ "k": 1 }, { "k": 1 }]` 各自的原文都在', () => {
    const { parsed, origin } = PUT('{"list":[{"k":1},{"k":2}]}')
    const root = parsed as Record<string, any>
    const [a, b] = root.list as Record<string, unknown>[]
    expect(sourceAt(origin, a!, 'k')).toBe('1')
    expect(sourceAt(origin, b!, 'k')).toBe('2')
  })

  test('转义串里的引号与括号不会打乱层级', () => {
    const { parsed, origin } = PUT(JSON.stringify({ text: 'a " } ] \\ b', n: 7 }))
    const root = parsed as Record<string, unknown>
    expect(sourceAt(origin, root, 'n')).toBe('7')
  })

  test('非对象父容器 / 数组上用键名查 → undefined', () => {
    const { parsed, origin } = PUT('{"list":[1,2]}')
    const root = parsed as Record<string, any>
    expect(sourceAt(origin, root.list, 'kind')).toBeUndefined()
    expect(sourceAt(origin, 42, 'kind')).toBeUndefined()
    expect(sourceAt(origin, null, 'kind')).toBeUndefined()
  })
})

describe('请求体形状与平台层同一句文案', () => {
  test('空体 / 非对象顶层 / 非 json Content-Type 都是请求体那句', () => {
    expect(() => receiveIndexedBody('', 'application/json')).toThrow('请求体缺失')
    expect(() => receiveIndexedBody('[]', 'application/json')).toThrow('请求体缺失')
    expect(() => receiveIndexedBody('42', 'application/json')).toThrow('请求体缺失')
    expect(() => receiveIndexedBody('{}', 'text/plain')).toThrow('请求体缺失')
    expect(() => receiveIndexedBody('{bad', 'application/json')).toThrow('请求体缺失')
  })
})
