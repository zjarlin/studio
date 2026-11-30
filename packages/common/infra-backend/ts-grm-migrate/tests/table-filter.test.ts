import { describe, expect, test } from 'bun:test'
import { createTableMatcher, globToRegExp } from '../backend/index.ts'

/**
 * `excludeTables` 的匹配器 —— 上游 `alpha.8` 的能力，本包用自带的 glob 编译实现。
 *
 * 判据只有两条，但两条都不能松：
 *
 * 1. **精确优先**：没有 glob 符号的字符串必须走 `===`。`iot_device(2)` 这类表名
 *    （低代码手填的标识符）含有括号，若被当正则编译就会命中一批无关的表。
 * 2. **整串锚定**：`iot_*` 命中 `iot_device`，但 `iot` 不能命中 `iot_device`。
 *    「管一张」被放大成「管一类」在本包有过两次真事故。
 */
describe('globToRegExp', () => {
  test('* 匹配任意长度（含空串），? 匹配恰好一个', () => {
    expect(globToRegExp('iot_*').test('iot_device')).toBe(true)
    expect(globToRegExp('iot_*').test('iot_')).toBe(true)
    expect(globToRegExp('iot_?').test('iot_')).toBe(false)
    expect(globToRegExp('iot_?').test('iot_a')).toBe(true)
    expect(globToRegExp('iot_?').test('iot_ab')).toBe(false)
  })

  test('整串锚定：前缀写法不命中更长名字（除非带 *）', () => {
    expect(globToRegExp('iot').test('iot_device')).toBe(false)
    expect(globToRegExp('iot*').test('iot_device')).toBe(true)
  })

  test('字符集合与取反', () => {
    expect(globToRegExp('t_[ab]').test('t_a')).toBe(true)
    expect(globToRegExp('t_[ab]').test('t_c')).toBe(false)
    expect(globToRegExp('t_[!ab]').test('t_c')).toBe(true)
    expect(globToRegExp('t_[a-c]').test('t_b')).toBe(true)
  })

  test('括号与竖线按字面量（不当成扩展 glob）', () => {
    const pattern = globToRegExp('t_(x|y)')
    expect(pattern.test('t_(x|y)')).toBe(true)
    expect(pattern.test('t_x')).toBe(false)
  })

  test('转义：\\* 是字面量星号', () => {
    expect(globToRegExp('t_\\*').test('t_*')).toBe(true)
    expect(globToRegExp('t_\\*').test('t_abc')).toBe(false)
  })

  test('不闭合的集合直接抛错，不静默按字面量', () => {
    expect(() => globToRegExp('t_[ab')).toThrow(/没有闭合/)
    expect(() => globToRegExp('t_[]')).toThrow()
  })
})

describe('createTableMatcher', () => {
  test('undefined → 谁都不排除', () => {
    const match = createTableMatcher(undefined)
    expect(match('iot_device')).toBe(false)
  })

  test('精确名与 glob 混用', () => {
    const match = createTableMatcher(['platform_agent', 'iot_rule*'])
    expect(match('platform_agent')).toBe(true)
    expect(match('platform_agent_log')).toBe(false)
    expect(match('iot_rule')).toBe(true)
    expect(match('iot_rule_condition')).toBe(true)
    expect(match('iot_device')).toBe(false)
  })

  test('RegExp 语义与 lastIndex 不污染', () => {
    const pattern = /^flyway_/i
    const match = createTableMatcher([pattern])
    // 连查两次必须同结论：若实现直接复用调用方的正则，`g` / `y` 会留下 lastIndex。
    expect(match('flyway_schema_history')).toBe(true)
    expect(match('flyway_schema_history')).toBe(true)
  })

  // 诊断文案由 `DiagnosticError` 渲染成**英文**（`diagnostics[key].en`，见
  // `diagnostics/error.ts` 的 `render()` 调用）：中文模板只在 GUI 侧按语言选一次。
  // 断言只认「哪一条诊断」，不认措辞 —— 措辞属于翻译，不属于契约。
  test('有状态的 g / y 正则直接抛错', () => {
    expect(() => createTableMatcher([/x/g])).toThrow(/must not use stateful g or y flags/)
    expect(() => createTableMatcher([/x/y])).toThrow()
  })

  test('取反写法 !x 直接抛错（清单本身就是排除项）', () => {
    expect(() => createTableMatcher(['!iot_*'])).toThrow(/must not start with !/)
  })

  test('空串 / 非字符串 / 含 null 字节 → 抛错', () => {
    expect(() => createTableMatcher([''])).toThrow()
    expect(() => createTableMatcher(['  '])).toThrow()
    expect(() => createTableMatcher(['a\u0000b'])).toThrow()
    expect(() => createTableMatcher([42])).toThrow()
    expect(() => createTableMatcher('iot_*')).toThrow()
  })
})
