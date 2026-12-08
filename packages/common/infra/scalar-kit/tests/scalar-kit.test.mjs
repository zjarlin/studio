// scalar-kit 的行为契约：把「三种口径」钉住，让迁移时不会把 null 写成 undefined（或反向）。
// 用 node:test：本包两侧都直接 import，宿主的 `bun run test` 用 node 跑。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  boolOf,
  javaDigitOf,
  javaDoubleOrNullOf,
  javaIntOrNullOf,
  javaLongOrNullOf,
  boolOr,
  boolOrNull,
  intOf,
  intOrUndefined,
  integerTextOrUndefined,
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

test('integerTextOrUndefined：只认整数字面量，非编号文本回 undefined（键缺失口径的加严变体）', () => {
  assert.equal(integerTextOrUndefined(null), undefined)
  assert.equal(integerTextOrUndefined(undefined), undefined)
  assert.equal(integerTextOrUndefined('9000000000021'), '9000000000021')
  assert.equal(integerTextOrUndefined('-7'), '-7')
  assert.equal(integerTextOrUndefined(42), '42')
  assert.equal(integerTextOrUndefined(42n), '42', 'String(42n) 是 "42"，不受安全整数范围限制')
  assert.equal(integerTextOrUndefined(''), undefined, '空串不是编号')
  assert.equal(integerTextOrUndefined('runtime-resource:sys-user'), undefined, '运行期身份不是主键')
  assert.equal(integerTextOrUndefined('1.0'), undefined, '小数不是编号')
  assert.equal(integerTextOrUndefined('1e3'), undefined)
  assert.equal(integerTextOrUndefined('0x10'), undefined)
  assert.equal(integerTextOrUndefined(' 1'), undefined, 'node-key 按严格相等比较，前后空格不能替它 trim')
  assert.equal(integerTextOrUndefined('007'), '007', '只判形态不归一：归一交给 javaLongOrNullOf')
  assert.equal(javaLongOrNullOf('007'), '7', '对照：JVM 那套会归一前导零')
  assert.equal(integerTextOrUndefined(1.5), undefined, '小数根本不是编号：回 undefined，不抛')
  assert.equal(integerTextOrUndefined(Number.NaN), undefined, 'NaN 同理，没丢精度')
  const snowflake = '2123782952679591936'
  assert.throws(() => integerTextOrUndefined(Number(snowflake)), /cast/, '整数但越界：丢精度，必须抛')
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

// ---------------------------------------------------------------------------
// Java 整数判据：`Long.parseLong` / `Integer.parseInt` 的等价物
//
// 这一组是**对拍出来**的：JVM 侧主键入参全是 `String.toLongOrNull()`，而
// `parseLong` 不认「ASCII 数字 + 符号」那套 —— 它逐字符走 `Character.digit(ch, 10)`。
// 真库实测（`:48099`）`GET /iot/device/get?id=<阿拉伯-印度数字写的 19 位主键>`
// 在 JVM 上 200 并查到同一行，修前 TS 回 400 `格式错误`。
// ---------------------------------------------------------------------------

test('javaDigitOf：ASCII 数字之外还认 Unicode 的 Nd 区（每个书写系统一套 0–9）', () => {
  assert.equal(javaDigitOf(0x0031), 1, 'ASCII 1')
  assert.equal(javaDigitOf(0x0661), 1, '阿拉伯-印度数字 ١')
  assert.equal(javaDigitOf(0x06f1), 1, '扩展阿拉伯数字 ۱')
  assert.equal(javaDigitOf(0x0967), 1, '天城文 १')
  assert.equal(javaDigitOf(0xff11), 1, '全角 １')
  assert.equal(javaDigitOf(0x00b2), -1, '上标 ² 不是 Nd 类（JVM 也不认）')
  assert.equal(javaDigitOf(0x2160), -1, '罗马数字 Ⅰ 不是 Nd 类')
  assert.equal(javaDigitOf(0xd835), -1, '补充平面的高位代理：Long.parseLong 按 char 走，各自 -1')
})

test('javaLongOrNullOf：ASCII 与各种 Unicode 数字写法解析成同一串', () => {
  assert.equal(javaLongOrNullOf('123'), '123')
  assert.equal(javaLongOrNullOf('١٢٣'), '123')
  assert.equal(javaLongOrNullOf('１２３'), '123')
  assert.equal(javaLongOrNullOf('१२३'), '123')
  assert.equal(javaLongOrNullOf('\uD835\uDFCE'), null, '数学数字 𝟎 在补充平面，JVM 解析不了')
})

test('javaLongOrNullOf：符号、空串、空白、小数点、下划线全部照 JVM 拒绝', () => {
  assert.equal(javaLongOrNullOf(''), null)
  assert.equal(javaLongOrNullOf('+'), null, '只有符号不算数字')
  assert.equal(javaLongOrNullOf('-'), null)
  assert.equal(javaLongOrNullOf('+123'), '123', '前导正号合法')
  assert.equal(javaLongOrNullOf('-123'), '-123')
  assert.equal(javaLongOrNullOf('-+1'), null, '两个符号不合法')
  assert.equal(javaLongOrNullOf(' 1'), null, 'Long.parseLong 不 trim')
  assert.equal(javaLongOrNullOf('1 '), null)
  assert.equal(javaLongOrNullOf('\u20091'), null, '窄空格也不是数字')
  assert.equal(javaLongOrNullOf('1.0'), null)
  assert.equal(javaLongOrNullOf('1_0'), null, 'BigInt 认下划线，这里必须拒')
  assert.equal(javaLongOrNullOf('0x10'), null, 'BigInt 认十六进制，这里必须拒')
})

test('javaLongOrNullOf：int64 边界（越界是异常而不是回绕）', () => {
  assert.equal(javaLongOrNullOf('9223372036854775807'), '9223372036854775807')
  assert.equal(javaLongOrNullOf('9223372036854775808'), null)
  assert.equal(javaLongOrNullOf('-9223372036854775808'), '-9223372036854775808')
  assert.equal(javaLongOrNullOf('-9223372036854775809'), null)
  assert.equal(javaLongOrNullOf('\u0669\u0662\u0662\u0663\u0663\u0667\u0662\u0660\u0663\u0666\u0668\u0665\u0664\u0667\u0667\u0665\u0668\u0660\u0667'),
    '9223372036854775807', '阿拉伯数字写满 19 位同样是 int64 上界')
})

test('javaLongOrNullOf：前导零与 -0 归一', () => {
  assert.equal(javaLongOrNullOf('007'), '7')
  assert.equal(javaLongOrNullOf('-0'), '0')
  assert.equal(javaLongOrNullOf('000000000000000000001'), '1')
})

test('javaIntOrNullOf：同一套字符判据 + int32 边界', () => {
  assert.equal(javaIntOrNullOf('2147483647'), 2147483647)
  assert.equal(javaIntOrNullOf('2147483648'), null, '越 int32')
  assert.equal(javaIntOrNullOf('-2147483648'), -2147483648)
  assert.equal(javaIntOrNullOf('-2147483649'), null)
  assert.equal(javaIntOrNullOf('\u0662\u0661'), 21, 'Unicode 数字在 Int 上同样合法')
  assert.equal(javaIntOrNullOf('abc'), null)
})

test('javaDoubleOrNullOf：Java Double.parseDouble 的十进制与特殊值语法', () => {
  assert.equal(javaDoubleOrNullOf(' 1.5 '), 1.5)
  assert.equal(javaDoubleOrNullOf('+1.'), 1)
  assert.equal(javaDoubleOrNullOf('.5'), 0.5)
  assert.equal(javaDoubleOrNullOf('1e3'), 1000)
  assert.equal(javaDoubleOrNullOf('1d'), 1)
  assert.equal(javaDoubleOrNullOf('-2F'), -2)
  assert.ok(Object.is(javaDoubleOrNullOf('-0'), -0))
  assert.ok(Number.isNaN(javaDoubleOrNullOf('-NaN')))
  assert.equal(javaDoubleOrNullOf('+Infinity'), Number.POSITIVE_INFINITY)
  assert.equal(javaDoubleOrNullOf('-Infinity'), Number.NEGATIVE_INFINITY)
  assert.equal(javaDoubleOrNullOf('1e400'), Number.POSITIVE_INFINITY)
})

test('javaDoubleOrNullOf：十六进制浮点与 Java 拒绝的形态', () => {
  assert.equal(javaDoubleOrNullOf('0x1p3'), 8)
  assert.equal(javaDoubleOrNullOf('0X1.8P1'), 3)
  assert.equal(javaDoubleOrNullOf('0x.8p1'), 1)
  assert.equal(javaDoubleOrNullOf('0x1p1024'), Number.POSITIVE_INFINITY)
  assert.equal(javaDoubleOrNullOf(`0x1${'0'.repeat(300)}p-1200`), 1, '大尾数先精确舍入，不能先转 Number')
  assert.equal(javaDoubleOrNullOf('0x1p-1000000000'), 0, '远低于最小次正规数时直接下溢')
  assert.equal(javaDoubleOrNullOf('0x1p-1075'), 0, '半最小次正规数按偶数舍入到 0')
  assert.equal(javaDoubleOrNullOf('0x3p-1075'), Number.MIN_VALUE * 2)
  assert.equal(javaDoubleOrNullOf('0x1.fffffffffffff8p1023'), Number.POSITIVE_INFINITY)
  assert.equal(javaDoubleOrNullOf(''), null)
  assert.equal(javaDoubleOrNullOf('   '), null)
  assert.equal(javaDoubleOrNullOf('0x1'), null, '十六进制浮点必须有 p 指数')
  assert.equal(javaDoubleOrNullOf('infinity'), null, '特殊值大小写敏感')
  assert.equal(javaDoubleOrNullOf('1_0'), null)
  assert.equal(javaDoubleOrNullOf('1,0'), null)
  assert.equal(javaDoubleOrNullOf('010'), 10)
  assert.equal(javaDoubleOrNullOf('Infinityd'), null, '特殊值后不能带数值类型后缀')
  assert.equal(javaDoubleOrNullOf('NaNd'), null)
})
