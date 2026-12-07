import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { evaluateFlowBoolean, evaluateFlowExpression } from '../backend/index.ts'

/**
 * 流程表达式求值器（`ScadaFlowExpression.kt` 的 TS 移植）的纯函数用例。
 *
 * 这一份**不碰库**：它守的是「流程里那两串表达式算出来是什么」。
 * 语义以 Kotlin 为冻结基线，所以每条判据都能在 `ScadaFlowExpression.kt`
 * 里找到对应的一行 —— 文案也一样，前端把它们直接弹给用户。
 *
 * 六组：
 *
 * | 组 | 守什么 |
 * | --- | --- |
 * | 优先级与结合性 | `1 + 2 * 3` 是 `7` 不是 `9`；`-2 * 3` 是 `-6` |
 * | 比较只有一级 | `a > b > c` 是**语法错误**（Kotlin 原样），不是链式比较 |
 * | 真值判据 | `null` 假、`0` 假、`'RUN'` **真**、`'false'` 假 |
 * | `null` 值 = 未知变量 | `{a: null}` 里引用 `a` 是 400（Kotlin 的 `?:`）而非 `null` |
 * | 布尔不参与算术 | `true + 1` 是 `运算需要数值`，不是 `2` |
 * | 九句文案逐字 | 前端按文案给提示，改一个字就是两套话 |
 */

/** 一次失败的 `kind` + 文案。 */
function failureOf(run: () => unknown): { kind: string; message: string } {
  let caught: unknown = null
  try {
    run()
  } catch (error) {
    caught = error
  }
  expect(isPlatformError(caught)).toBe(true)
  return { kind: (caught as { kind: string }).kind, message: (caught as Error).message }
}

describe('流程表达式：算术与优先级', () => {
  test('四则与取模：`1 + 2 * 3` 是 7（乘优先），`(1 + 2) * 3` 是 9', () => {
    expect(evaluateFlowExpression('1 + 2 * 3', {})).toBe(7)
    expect(evaluateFlowExpression('(1 + 2) * 3', {})).toBe(9)
    expect(evaluateFlowExpression('10 - 4 - 3', {})).toBe(3)
    expect(evaluateFlowExpression('10 / 4', {})).toBe(2.5)
    expect(evaluateFlowExpression('10 % 3', {})).toBe(1)
  })

  test('一元负号：`-2 * 3` 是 -6；`--1` 是 1（Kotlin 递归 `parseUnary`）', () => {
    expect(evaluateFlowExpression('-2 * 3', {})).toBe(-6)
    expect(evaluateFlowExpression('--1', {})).toBe(1)
    expect(evaluateFlowExpression('0 - -5', {})).toBe(5)
  })

  test('小数与前后空白都收：`" .5 + 1 "` 是 1.5', () => {
    expect(evaluateFlowExpression(' .5 + 1 ', {})).toBe(1.5)
    expect(evaluateFlowExpression('2.25 * 2', {})).toBe(4.5)
  })

  test('负号只作用于数值：`-\'abc\'` 是 400「负号只能作用于数值」', () => {
    expect(failureOf(() => evaluateFlowExpression("-'abc'", {})))
      .toEqual({ kind: 'validation', message: '负号只能作用于数值' })
    expect(failureOf(() => evaluateFlowExpression('-null', {})))
      .toEqual({ kind: 'validation', message: '负号只能作用于数值' })
  })
})

describe('流程表达式：比较与逻辑', () => {
  test('六种比较运算符按数值比：`3 >= 3`、`2 != 3`、`2 < 3`', () => {
    expect(evaluateFlowExpression('3 >= 3', {})).toBe(true)
    expect(evaluateFlowExpression('3 <= 2', {})).toBe(false)
    expect(evaluateFlowExpression('2 != 3', {})).toBe(true)
    expect(evaluateFlowExpression('2 == 2', {})).toBe(true)
    expect(evaluateFlowExpression('2 > 3', {})).toBe(false)
    expect(evaluateFlowExpression('2 < 3', {})).toBe(true)
  })

  test('比较只有**一级**：`1 < 2 < 3` 是语法错误（不是链式比较）', () => {
    // Kotlin `parseComparison()` 读完 `1 < 2` 就返回，`requireEnd()` 看到剩下的 `< 3`。
    expect(failureOf(() => evaluateFlowExpression('1 < 2 < 3', {})))
      .toEqual({ kind: 'validation', message: '表达式包含不支持的语法：< 3' })
  })

  test('两边都能数值化就按数值，否则按文本：`"2" == 2` 为真、`"b" > "a"` 为真', () => {
    expect(evaluateFlowExpression('"2" == 2', {})).toBe(true)
    expect(evaluateFlowExpression('"b" > "a"', {})).toBe(true)
    // 一边数值一边文本 → 落到文本分支（`"abc" > "1"` 是字典序比较）。
    expect(evaluateFlowExpression('"abc" > "1"', {})).toBe(true)
  })

  test('`&&` / `||` 返回布尔（不是原值），且**不短路**', () => {
    expect(evaluateFlowExpression('1 && 2', {})).toBe(true)
    expect(evaluateFlowExpression('0 || 3', {})).toBe(true)
    expect(evaluateFlowExpression('0 || 0', {})).toBe(false)
    // 不短路：Kotlin 两边都算完再 `truthy(left) || truthy(right)`，
    // 所以左边为真时右边仍然会抛「除数不能为零」。照抄。
    expect(failureOf(() => evaluateFlowExpression('1 || 1 / 0', {})))
      .toEqual({ kind: 'validation', message: '除数不能为零' })
  })
})

describe('流程表达式：字符串与字面量', () => {
  test('单双引号都收，唯一的转义是反斜杠：`\'a\\\'b\'` 是 `a\'b`', () => {
    expect(evaluateFlowExpression("'abc'", {})).toBe('abc')
    expect(evaluateFlowExpression('"abc"', {})).toBe('abc')
    // `\` 后面的字符原样进结果（没有 `\n` 这类转义）。
    expect(evaluateFlowExpression("'a\\'b'", {})).toBe("a'b")
    expect(evaluateFlowExpression("'a\\\\b'", {})).toBe('a\\b')
    expect(evaluateFlowExpression("'a\\nb'", {})).toBe('anb')
  })

  test('三个字面量：`true` / `false` / `null`', () => {
    expect(evaluateFlowExpression('true', {})).toBe(true)
    expect(evaluateFlowExpression('false', {})).toBe(false)
    expect(evaluateFlowExpression('null', {})).toBeNull()
  })

  test('字符串缺少结束引号 → 400「表达式字符串缺少结束引号」', () => {
    expect(failureOf(() => evaluateFlowExpression("'abc", {})))
      .toEqual({ kind: 'validation', message: '表达式字符串缺少结束引号' })
  })

  test('括号不匹配 → 400「表达式括号不匹配」', () => {
    expect(failureOf(() => evaluateFlowExpression('(1 + 2', {})))
      .toEqual({ kind: 'validation', message: '表达式括号不匹配' })
  })

  test('空表达式 → 400「表达式意外结束」', () => {
    expect(failureOf(() => evaluateFlowExpression('', {})))
      .toEqual({ kind: 'validation', message: '表达式意外结束' })
    expect(failureOf(() => evaluateFlowExpression('   ', {})))
      .toEqual({ kind: 'validation', message: '表达式意外结束' })
  })

  test('无法识别的字符 → 400 并点名那个字符', () => {
    // 只有**表达式开头**的非法字符才落到 `parsePrimary` 的兜底句。
    expect(failureOf(() => evaluateFlowExpression('@', {})))
      .toEqual({ kind: 'validation', message: '表达式包含无法识别的字符：@' })
    expect(failureOf(() => evaluateFlowExpression('@ 2', {})))
      .toEqual({ kind: 'validation', message: '表达式包含无法识别的字符：@' })
    // **中段**的非法字符是 `requireEnd` 剩下的尾巴，文案是「不支持的语法」。
    expect(failureOf(() => evaluateFlowExpression('1 @ 2', {})))
      .toEqual({ kind: 'validation', message: '表达式包含不支持的语法：@ 2' })
    // 括号里的则不同：内层 `parseExpression` 不再 `requireEnd`，剩下的 `@` 挡在
    // 右括号前面，所以报的是「表达式括号不匹配」（Kotlin 同）。
    expect(failureOf(() => evaluateFlowExpression('(1 @ 2)', {})))
      .toEqual({ kind: 'validation', message: '表达式括号不匹配' })
  })
})

describe('流程表达式：变量引用', () => {
  test('从变量表取值，`a.b` 是**一个** token（不拆属性访问）', () => {
    expect(evaluateFlowExpression('a + b', { a: 1, b: 2 })).toBe(3)
    expect(evaluateFlowExpression('a.b', { 'a.b': 7 })).toBe(7)
  })

  test('未知变量 → 400 并点名标识', () => {
    expect(failureOf(() => evaluateFlowExpression('nope + 1', {})))
      .toEqual({ kind: 'validation', message: '表达式引用了未知变量：nope' })
  })

  test('值为 `null` 的变量**等同未知**（Kotlin `values[token] ?: throw`）', () => {
    expect(failureOf(() => evaluateFlowExpression('a', { a: null })))
      .toEqual({ kind: 'validation', message: '表达式引用了未知变量：a' })
    // 值为 `0` / `''` / `false` 的变量**不是**未知：只有 `null` 走那条路。
    expect(evaluateFlowExpression('a', { a: 0 })).toBe(0)
    expect(evaluateFlowExpression('a', { a: '' })).toBe('')
    expect(evaluateFlowExpression('a', { a: false })).toBe(false)
  })

  test('字符串型数值参与算术：`{n: "5"}` 的 `n * 2` 是 10', () => {
    expect(evaluateFlowExpression('n * 2', { n: '5' })).toBe(10)
    expect(evaluateFlowExpression('n * 2', { n: ' 5 ' })).toBe(10)
  })

  test('布尔不参与算术：`true + 1` 是 400「运算需要数值」', () => {
    expect(failureOf(() => evaluateFlowExpression('true + 1', {})))
      .toEqual({ kind: 'validation', message: '运算需要数值' })
    // 但 `evaluateBoolean` 认布尔（两处口径不同是 Kotlin 原样）。
    expect(evaluateFlowBoolean('flag', { flag: true })).toBe(true)
  })

  test('除零与取模除零各一句（文案带「取模」二字）', () => {
    expect(failureOf(() => evaluateFlowExpression('1 / 0', {})))
      .toEqual({ kind: 'validation', message: '除数不能为零' })
    expect(failureOf(() => evaluateFlowExpression('1 % 0', {})))
      .toEqual({ kind: 'validation', message: '取模的除数不能为零' })
  })
})

describe('流程表达式：evaluateBoolean 的四支判据', () => {
  test('null → 假、布尔原样、数值非零为真', () => {
    expect(evaluateFlowBoolean('null', {})).toBe(false)
    expect(evaluateFlowBoolean('true', {})).toBe(true)
    expect(evaluateFlowBoolean('false', {})).toBe(false)
    expect(evaluateFlowBoolean('1', {})).toBe(true)
    expect(evaluateFlowBoolean('0', {})).toBe(false)
    expect(evaluateFlowBoolean('0.0', {})).toBe(false)
  })

  test('其余：`"true"` 真、`"false"` 假、**任何非空白文本都真**', () => {
    // 最后那一条是这条判据最容易被写成 `Boolean(text)` 的地方：
    // JS 的 `Boolean('false')` 是 `true`，而 Kotlin 的
    // `toBooleanStrictOrNull()` 认 `false` 之后落到 `isNotBlank()` ——
    // 恰好也是 `true`。所以两种写法在 `'false'` 上意外的同结果，
    // 但在 `''` 上不同（Kotlin 走到 `isNotBlank()` 得假）。
    expect(evaluateFlowBoolean('"true"', {})).toBe(true)
    expect(evaluateFlowBoolean('"false"', {})).toBe(false)
    expect(evaluateFlowBoolean('"RUN"', {})).toBe(true)
    expect(evaluateFlowBoolean('"TRUE"', {})).toBe(true)
    expect(evaluateFlowBoolean('""', {})).toBe(false)
    expect(evaluateFlowBoolean('"   "', {})).toBe(false)
  })
})
