// scalar-kit 的行为契约：把「三种口径」钉住，让迁移时不会把 null 写成 undefined（或反向）。
// 用 node:test：本包两侧都直接 import，宿主的 `bun run test` 用 node 跑。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  boolOf,
  boolOr,
  boolOrNull,
  intOf,
  intOrUndefined,
  longText,
  nullableSafeInteger,
  optionalText,
  optionalTextOrUndefined,
  requiredInteger,
  requiredText,
  safeIntegerOf,
  textOf,
  trimmedOrNull,
  trimmedTextOrUndefined
} from '../shared/index.ts'

test('optionalText：null/undefined → null，其余 String；空串保留', () => {
  assert.equal(optionalText(null), null)
  assert.equal(optionalText(undefined), null)
  assert.equal(optionalText(''), '', '空串是「用户清空了」，与「从来没值」不同')
  assert.equal(optionalText(0), '0')
  assert.equal(optionalText(1.5), '1.5')
})

test('optionalTextOrUndefined：键缺失口径，不产出 null', () => {
  assert.equal(optionalTextOrUndefined(null), undefined)
  assert.equal(optionalTextOrUndefined(undefined), undefined)
  assert.equal(optionalTextOrUndefined(''), '')
  assert.equal(optionalTextOrUndefined(42), '42')
})

test('textOf：非空列兜底成空串，不产出 null', () => {
  assert.equal(textOf(null), '')
  assert.equal(textOf(undefined), '')
  assert.equal(textOf('x'), 'x')
  assert.equal(textOf(0), '0')
})

test('trimmedOrNull：optionalTrim()?.let 语义，空白也是「没给」', () => {
  assert.equal(trimmedOrNull(null), null)
  assert.equal(trimmedOrNull(undefined), null)
  assert.equal(trimmedOrNull(''), null)
  assert.equal(trimmedOrNull('   '), null, '纯空白必须清成 NULL，否则库里留下空格串')
  assert.equal(trimmedOrNull(' a '), 'a')
})

test('intOf：toInt() 语义，截断不回绕，坏值回 null', () => {
  assert.equal(intOf(null), null)
  assert.equal(intOf(undefined), null)
  assert.equal(intOf('42'), 42)
  assert.equal(intOf(1.9), 1)
  assert.equal(intOf('1.9'), 1)
  assert.equal(intOf('abc'), null)
  assert.equal(intOf(Number.NaN), null)
  assert.equal(intOf(Number.POSITIVE_INFINITY), null)
})

test('intOrUndefined：键缺失口径', () => {
  assert.equal(intOrUndefined(null), undefined)
  assert.equal(intOrUndefined('7'), 7)
  assert.equal(intOrUndefined('abc'), undefined)
})

test('longText：字符串原样、安全整数转字符串、越界数字抛错（不许静默舍入）', () => {
  const snowflake = '2123782952679591936'
  assert.equal(longText(snowflake), snowflake)
  assert.equal(longText(42), '42')
  assert.equal(longText(42n), '42')
  assert.equal(longText(null), null)
  assert.throws(() => longText(Number(snowflake)), /cast/)
})

test('boolOf：boolean / 0-1 数字 / t-true-1 文本都认，null 当 false', () => {
  assert.equal(boolOf(true), true)
  assert.equal(boolOf(false), false)
  assert.equal(boolOf(1), true)
  assert.equal(boolOf(0), false)
  assert.equal(boolOf('t'), true)
  assert.equal(boolOf('TRUE'), true)
  assert.equal(boolOf('1'), true)
  assert.equal(boolOf('f'), false)
  assert.equal(boolOf(null), false)
  assert.equal(boolOf(undefined), false)
})

test("boolOf：'0' 是 false（Boolean('0') 会是 true，这是不要用 Boolean() 的原因）", () => {
  assert.equal(Boolean('0'), true, '原生 Boolean 的错误语义，留作对照')
  assert.equal(boolOf('0'), false)
})

test('boolOrNull：NULL 与 false 必须能区分', () => {
  assert.equal(boolOrNull(null), null)
  assert.equal(boolOrNull(undefined), null)
  assert.equal(boolOrNull(false), false)
  assert.equal(boolOrNull(0), false)
})

test('nullableSafeInteger：可空但要求精确，坏值抛而不是静默回 null', () => {
  assert.equal(nullableSafeInteger(null, '用户状态'), null)
  assert.equal(nullableSafeInteger(undefined, '用户状态'), null)
  assert.equal(nullableSafeInteger('12', '用户状态'), 12)
  assert.equal(nullableSafeInteger(12, '用户状态'), 12)
  assert.throws(() => nullableSafeInteger('abc', '用户状态'), /用户状态非法/)
  assert.throws(() => nullableSafeInteger(1.5, '用户状态'), /用户状态非法/)
  assert.throws(() => nullableSafeInteger('2123782952679591936', '用户状态'), /用户状态非法/)
})

test('requiredInteger：标签由调用方给，缺失时文案带标签', () => {
  assert.equal(requiredInteger('12', '菜单排序'), 12)
  assert.throws(() => requiredInteger(null, '菜单排序'), /菜单排序缺失/)
  assert.throws(() => requiredInteger(undefined, '用户编号'), /用户编号缺失/)
})

test('requiredText：不 trim（口令里的空格是内容的一部分）', () => {
  assert.equal(requiredText(' a ', '名称'), ' a ')
  assert.throws(() => requiredText(null, '名称'), /名称缺失/)
})

test('safeIntegerOf：拒收小数与越界值（与宽松的 intOf 分工不同）', () => {
  assert.equal(safeIntegerOf('12'), 12)
  assert.equal(safeIntegerOf(12), 12)
  assert.equal(safeIntegerOf(1.5), null, '精确整数列不接受小数')
  assert.equal(safeIntegerOf('2123782952679591936'), null, '越界必须被拒，不能静默舍入')
  assert.equal(safeIntegerOf(null), null)
  assert.equal(intOf(1.5), 1, '宽松版照旧截断')
})

test('trimmedTextOrUndefined：trim 后判空，但「没给」是 undefined', () => {
  assert.equal(trimmedTextOrUndefined(null), undefined)
  assert.equal(trimmedTextOrUndefined(undefined), undefined)
  assert.equal(trimmedTextOrUndefined(''), undefined)
  assert.equal(trimmedTextOrUndefined('   '), undefined, '纯空白也算没给')
  assert.equal(trimmedTextOrUndefined(' 张三 '), '张三')
})

test('boolOr：缺失用调用方给的领域兜底，不是硬编码 false', () => {
  assert.equal(boolOr(null, true), true, 'visible 这类老表：NULL 意味着启用')
  assert.equal(boolOr(undefined, false), false)
  assert.equal(boolOr(0, true), false, '有值就按值判，兜底只管缺失')
  assert.equal(boolOr('t', false), true)
})
