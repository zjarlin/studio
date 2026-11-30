import { describe, expect, test } from 'bun:test'
import {
  javaDoubleToString,
  javaStringOf,
  javaToString,
  renderMailTemplate,
  replaceAllLiteral,
} from '../backend/service/mail-template-render.ts'

/**
 * `mail.renderTemplate` 的 TS 实现 —— 对着 JEXL 存储函数的逐条判据。
 *
 * 上游是 `V20260902_091000__mail_template_function.sql` 里的 JEXL 脚本，
 * 而 JEXL 把 `String.replace` 映射到 Java 的 `String.replace(CharSequence, …)`，
 * 语义与 JS 的同名方法**三处不同**（全替换、每参数一轮、null 成空串）。
 * 这三处都是**可见行为**：前端看到的渲染结果是邮件正文，差一个字符就是另一封信。
 */

describe('replaceAllLiteral：Java String.replace 的「换全部」', () => {
  test('换全部，不是只换第一个', () => {
    // JS 的 `'a-a'.replace('a','b')` 只给 `b-a`；Java 的 `replace` 给 `b-b`。
    expect(replaceAllLiteral('a-a', 'a', 'b')).toBe('b-b')
    expect(replaceAllLiteral('xxx', 'x', 'yy')).toBe('yyyyyy')
  })

  test('替换结果**不再**参与本轮匹配（只扫一遍原文）', () => {
    // `{"a":"{a}"}` 时这是关键：Java 的 replace 不会对替换文本再匹配，
    // 否则会无限展开。
    expect(replaceAllLiteral('{a}', '{a}', '{a}')).toBe('{a}')
    expect(replaceAllLiteral('{a}', '{a}', 'X{a}Y')).toBe('X{a}Y')
  })

  test('空 needle 原样返回（不插入、不抛）', () => {
    expect(replaceAllLiteral('abc', '', 'X')).toBe('abc')
  })

  test('needle 不在原文里时原样返回', () => {
    expect(replaceAllLiteral('abc', 'zz', 'X')).toBe('abc')
  })

  test('多处命中且首尾相接', () => {
    expect(replaceAllLiteral('abab', 'ab', 'c')).toBe('cc')
    expect(replaceAllLiteral('aaaa', 'aa', 'b')).toBe('bb')
  })
})

describe('renderMailTemplate：每参数一轮、先 ${k} 再 {k}', () => {
  test('两种占位符都换，且各自换全部', () => {
    expect(renderMailTemplate('T ${name}-{name}-${name}', { name: 'ZO' })).toBe('T ZO-ZO-ZO')
  })

  test('`null` 模板渲染成空串', () => {
    expect(renderMailTemplate(null, { a: 'X' })).toBe('')
  })

  test('`${k}` 先于 `{k}`：同一轮里 `${a}` 不会残留 `$X`', () => {
    // 若顺序反了，`{a}` 先换成 `X`，模板里的 `${a}` 就变成 `$X`。
    expect(renderMailTemplate('${a}', { a: 'X' })).toBe('X')
  })

  test('**键序即轮次**：参数互相引用时结果依赖顺序（可见行为）', () => {
    // 摘录自上游客服的真实语义：`{"a":"{b}","b":"BB"}` 与反序给不同结果。
    // `a` 先跑把 `{a}` 换成 `{b}`，紧接着 `b` 轮把 `{b}` 换成 `BB` → `BB`。
    expect(renderMailTemplate('{a}', { a: '{b}', b: 'BB' })).toBe('BB')
    // 反序：`b` 轮时模板里还没有 `{b}`，`a` 轮把它换成 `{b}`，之后没人再处理 → 残留。
    expect(renderMailTemplate('{a}', { b: 'BB', a: '{b}' })).toBe('{b}')
  })

  test('空参数表原样返回', () => {
    expect(renderMailTemplate('T ${name}', {})).toBe('T ${name}')
  })

  test('未知占位符原样保留', () => {
    expect(renderMailTemplate('${x} {y}', { z: '1' })).toBe('${x} {y}')
  })

  test('参数值里的 `$` 不特殊（不是 JS 的替换模式）', () => {
    // 若用 `String.prototype.replace(pattern, string)`，`$&` / `$1` 会被解释成
    // 匹配内容的引用。Java 的 `replace(CharSequence, CharSequence)` 不解释它们。
    expect(renderMailTemplate('{a}', { a: '$&' })).toBe('$&')
    expect(renderMailTemplate('{a}', { a: '$1' })).toBe('$1')
    expect(renderMailTemplate('{a}', { a: "$'" })).toBe("$'")
  })
})

describe('javaStringOf / javaToString：Jackson + Java toString', () => {
  test('顶层 null 是空串，容器里的 null 是字面量 `null`', () => {
    // JEXL 那句是 `entry.value == null ? '' : entry.value.toString()`。
    expect(javaStringOf(null)).toBe('')
    expect(javaStringOf(undefined)).toBe('')
    expect(javaToString(null)).toBe('null')
  })

  test('字符串直通，布尔是小写', () => {
    expect(javaStringOf('007')).toBe('007')
    expect(javaStringOf(true)).toBe('true')
    expect(javaStringOf(false)).toBe('false')
  })

  test('**容器不是 `[object Object]`**：走 Java 的 toString', () => {
    // JS 的 `String({})` 是 `"[object Object]"`，差得最远的一条。
    expect(javaStringOf({})).toBe('{}')
    expect(javaStringOf({ b: 'c', d: null })).toBe('{b=c, d=null}')
    expect(javaStringOf([1, 2])).toBe('[1, 2]')
    // 数组里的 null 也是字面量（与顶层不同）。
    expect(javaStringOf([null])).toBe('[null]')
    // 嵌套。
    expect(javaStringOf({ a: [1, { b: null }] })).toBe('{a=[1, {b=null}]}')
  })

  test('整数：安全范围内直接给十进制', () => {
    expect(javaStringOf(1)).toBe('1')
    expect(javaStringOf(-42)).toBe('-42')
    expect(javaStringOf(0)).toBe('0')
    // `-0` 是 `"0"`（Java 的 `Double.toString(-0.0)` 也是 `-0.0`，但整型 `-0` 是 0）。
    expect(javaStringOf(-0)).toBe('0')
  })

  test('`Double.toString` 的排版：>= 1e7 转科学计数、大写 E、尾数带小数点', () => {
    // 摘录自上游客服的实测矩阵：JS 的 `String()` 在这几条上全错。
    expect(javaDoubleToString(12345678)).toBe('1.2345678E7')
    expect(javaDoubleToString(1e21)).toBe('1.0E21')
    expect(javaDoubleToString(1e-7)).toBe('1.0E-7')
    expect(javaDoubleToString(1000)).toBe('1000.0')
    expect(javaDoubleToString(1.5)).toBe('1.5')
  })

  test('`Double.toString` 的边界：1e-3 与 1e7', () => {
    expect(javaDoubleToString(0.001)).toBe('0.001')
    expect(javaDoubleToString(1e7)).toBe('1.0E7')
    expect(javaDoubleToString(9999999)).toBe('9999999.0')
  })

  test('特殊值：NaN / Infinity / -0', () => {
    expect(javaDoubleToString(Number.NaN)).toBe('NaN')
    expect(javaDoubleToString(Number.POSITIVE_INFINITY)).toBe('Infinity')
    expect(javaDoubleToString(Number.NEGATIVE_INFINITY)).toBe('-Infinity')
    expect(javaDoubleToString(-0)).toBe('0')
  })
})
