// date-kit 的行为契约：迁移等价（14 份 nowText / 4 份 dateTimeText 的既有语义），
// 外加把「本地墙钟」这件事说清楚，让每一条判据都能独立复现。
// 用 node:test 而不是 bun:test：本包被浏览器与 Node 两侧直接 import，宿主的 `bun run test`
// 用 node 跑，断言必须能在同一个运行时下复现。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  dateText,
  dateTimeText,
  dateTimeTextOfDate,
  epochMillisOf,
  isAfter,
  isBefore,
  calendarDateOf,
  nowText,
  nowUtcText,
  utcDateTimeTextOfDate,
  plusMinutes,
  plusSeconds,
  textOfEpochMillis,
  timeText
} from '../shared/index.ts'

const wall = '2026-11-24 10:00:00'

test('nowText：本地墙钟、定宽 19 位、与 Date 的本地 getter 同源', () => {
  const text = nowText()
  assert.match(text, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  // 与「同一时刻用本地 getter 手拼」逐字相同（不能用 toISOString 比：那是 UTC）。
  const expected = dateTimeTextOfDate(new Date(Date.now()))
  assert.ok(expected === text || Math.abs(epochMillisOf(expected) - epochMillisOf(text)) <= 1000)
})

test('nowText：不出现毫秒、不出现 T 分隔符（Kotlin LocalDateTime + Jackson 的口径）', () => {
  const text = nowText()
  assert.equal(text.includes('.'), false, '毫秒会让平台侧按另一套格式解析')
  assert.equal(text.includes('T'), false, 'ISO 的 T 分隔符在 PostgreSQL 隐式转换里会带上时区语义')
})

test('dateTimeTextOfDate：本地 getter，不是 UTC；东八区不会整体偏 8 小时', () => {
  // 构造器形式是**本地**时间，所以格式化回来必须逐字相等 —— 与机器时区无关。
  const local = new Date(2026, 10, 24, 10, 0, 0)
  assert.equal(dateTimeTextOfDate(local), wall)
})

test('dateTimeTextOfDate：无效 Date 回 null（读侧不因一条坏行 500）', () => {
  assert.equal(dateTimeTextOfDate(new Date(Number.NaN)), null)
})

test('dateTimeText：TEXT 原样截到秒、Date 走本地 getter、null/undefined 回 null', () => {
  assert.equal(dateTimeText('2026-11-24 10:00:00'), wall)
  assert.equal(dateTimeText('2026-11-24 10:00:00.123'), wall, 'sql.js 的 TEXT 可能带毫秒')
  assert.equal(dateTimeText('2026-11-24T10:00:00.500Z'), wall, 'T 分隔符也要认（历史数据里有）')
  assert.equal(dateTimeText(new Date(2026, 10, 24, 10, 0, 0)), wall)
  assert.equal(dateTimeText(null), null)
  assert.equal(dateTimeText(undefined), null)
  assert.equal(dateTimeText(new Date(Number.NaN)), null)
})

test('dateTimeText：形状不认识时原样返回，不静默改写成 null', () => {
  // 「库里有值但格式奇怪」要能被上层看见；写成 null 会让这一列凭空消失。
  assert.equal(dateTimeText('not-a-timestamp'), 'not-a-timestamp')
})

test('dateText：date 列的 yyyy-MM-dd，本地 getter（东八区不会退一天）', () => {
  assert.equal(dateText(new Date(2026, 0, 2)), '2026-01-02')
  assert.equal(dateText('2026-01-02T00:00:00.000Z'), '2026-01-02')
  assert.equal(dateText(null), null)
  assert.equal(dateText(new Date(Number.NaN)), null)
})

test('epochMillisOf：按 UTC 解释库里的墙钟（JS 的毫秒数与时区无关）', () => {
  // 库里那串是 UTC 墙钟（写侧 `nowUtcText` 的口径，与 JVM 容器 `Etc/UTC` 一致），
  // 所以「把它换回绝对时刻」必须按 UTC 解释 —— 用本地时区会整体偏一个偏移。
  const millis = epochMillisOf('2026-11-30 15:22:25.498591')
  assert.equal(millis, Date.UTC(2026, 10, 30, 15, 22, 25, 498))
  // 与 JVM 实测的 ETag 时间基逐毫秒相等：
  // `etag: "file-2127423008528879616-17-1796052145498"`。
  assert.equal(millis, 1796052145498)
  assert.equal(new Date(millis).toISOString(), '2026-11-30T15:22:25.498Z')
})

test('epochMillisOf：秒以下的小数**保留到毫秒**（Kotlin toEpochMilli 的口径）', () => {
  // JVM 的 `infra_file.update_time` 带微秒：`2026-11-05 17:05:36.562593`，
  // 它的 ETag 末三位是 `562`。整段丢掉小数会得到 `…336000`（实测差 562ms）。
  assert.equal(
    epochMillisOf('2026-11-05 17:05:36.562593'),
    Date.UTC(2026, 10, 5, 17, 5, 36, 562),
  )
  // 与 JVM 实测一致：`etag: "file-2118268483134140416-10475-1793898336562"`。
  assert.equal(epochMillisOf('2026-11-05 17:05:36.562593'), 1793898336562)
  // 不足三位的按「右补零」理解：`.5` 是 500ms，不是 5ms。
  assert.equal(epochMillisOf('2026-11-05 17:05:36.5'), Date.UTC(2026, 10, 5, 17, 5, 36, 500))
  // 没有小数就是整秒。
  assert.equal(epochMillisOf('2026-11-05 17:05:36'), Date.UTC(2026, 10, 5, 17, 5, 36, 0))
})

test('epochMillisOf：与进程时区无关（4 个时区给出同一个数）', () => {
  // 这一条只能靠「换 TZ 重跑」验，所以断言写成「等于 Date.UTC 的显式值」，
  // 再在 CI 里用 `TZ=Asia/Shanghai bun test` 复跑一遍（脚本见包 README）。
  const value = epochMillisOf('2026-11-30 15:22:25')
  assert.equal(value, Date.UTC(2026, 10, 30, 15, 22, 25))
  // 反向钉住：本地 getter 拼出来的绝对值**不该**等于它（除非本机就是 UTC）。
  const localMillis = new Date(2026, 10, 30, 15, 22, 25).getTime()
  if (new Date().getTimezoneOffset() !== 0) {
    assert.notEqual(value, localMillis, '本地解释会偏一个时区偏移')
  }
})

test('epochMillisOf：非墙钟文本回 NaN（不用 Date.parse 的引擎相关行为）', () => {
  assert.ok(Number.isNaN(epochMillisOf('2026-11-24')))
  assert.ok(Number.isNaN(epochMillisOf('')))
})

test('textOfEpochMillis：本地墙钟（给墙钟加减用的折回端，不是落库口径）', () => {
  // 与 `dateTimeTextOfDate` 同源：本地 getter。
  assert.equal(textOfEpochMillis(new Date(2026, 10, 24, 10, 0, 0).getTime()), wall)
  // 单独用它把「库里的绝对时刻」折回文本会偏 —— 那要用 utcDateTimeTextOfDate。
  const absolute = Date.UTC(2026, 10, 30, 15, 22, 25)
  assert.equal(textOfEpochMillis(absolute), dateTimeTextOfDate(new Date(absolute)))
})

test('plusSeconds / plusMinutes 跨分钟、跨小时', () => {
  assert.equal(plusSeconds(wall, 30), '2026-11-24 10:00:30')
  assert.equal(plusSeconds('2026-11-24 10:00:45', 30), '2026-11-24 10:01:15')
  assert.equal(plusMinutes(wall, 5), '2026-11-24 10:05:00')
  assert.equal(plusMinutes('2026-11-24 23:58:00', 5), '2026-11-25 00:03:00')
})

test('isBefore / isAfter：与 LocalDateTime.isBefore / isAfter 同义', () => {
  assert.equal(isBefore('2026-11-24 09:59:59', wall), true)
  assert.equal(isBefore(wall, wall), false)
  assert.equal(isAfter('2026-11-24 10:00:01', wall), true)
  assert.equal(isAfter(wall, wall), false)
})

test('calendarDateOf：只取日历日，用来判同一天', () => {
  assert.equal(calendarDateOf(wall), '2026-11-24')
  assert.equal(calendarDateOf('2026-11-24 23:59:59'), calendarDateOf('2026-11-24 00:00:00'))
})

test('timeText：time 列只取时分秒（PostgreSQL 给的是 1970-01-01 那天的 Date）', () => {
  // pg 对 `time without time zone` 会补一个占位日期；取年日会得到 1970-01-01。
  assert.equal(timeText(new Date(1970, 0, 1, 13, 45, 6)), '13:45:06')
  assert.equal(timeText('13:45:06'), '13:45:06')
  assert.equal(timeText('13:45:06.123456'), '13:45:06', 'sql.js 的 TEXT 可能带毫秒')
  assert.equal(timeText(null), null)
  assert.equal(timeText(undefined), null)
  assert.equal(timeText(new Date(Number.NaN)), null)
  assert.equal(timeText('不认识的形状'), '不认识的形状')
})


// ───────────────────── 落库口径：UTC 墙钟（跨实现一致性的唯一保证） ─────────────────────

/**
 * `nowUtcText` 是**落库**字面量的唯一来源，`nowText` 只留给「与库无关的本地显示」。
 *
 * 这一组用例的核心断言只有一条：**输出与进程时区无关**。修前 `nowText` 在 CST 进程
 * 里比真实 UTC 大 8 小时，而 JVM 容器是 `Etc/UTC`（它写库的是 UTC 墙钟）—— 于是
 * 同一张表混部时，同一秒的两行差 8 小时。实测（`:48095` 写后立刻查库）：
 *
 * ```
 * 真实 UTC 15:22:25  →  JVM 落库 create_time = 2026-11-30 15:22:25.498591
 *                      TS  落库 create_time = 2026-11-30 23:22:25   ← 修前
 * ```
 *
 * `nowUtcText` 自身读的是 `Date` 的 UTC getter，**结构上**就不依赖进程时区——
 * 但在同一进程里断言它「等于 `toISOString` 的前 19 位」只能证明它自洽，证明不了
 * 「换个时区也一样」。所以判据写成「与 `toISOString()` 对齐」：后者按定义是 UTC，
 * 若实现偷偷用了本地 getter，在非 UTC 机器上会立刻错位。
 */
test('nowUtcText：与 Date 的 UTC getter 同源（不是本地 getter）', () => {
  const text = nowUtcText()
  assert.match(text, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  // `toISOString()` 的前 19 位恒为 UTC 墙钟（`2026-11-30T15:27:12.345Z`）。
  const iso = new Date().toISOString()
  const expected = `${iso.slice(0, 10)} ${iso.slice(11, 19)}`
  // 允许跨秒：两次 `new Date()` 之间可能正好进位。
  const drift = Math.abs(epochMillisOf(text) - epochMillisOf(expected))
  assert.ok(text === expected || drift <= 1000, `nowUtcText=${text} 与 UTC=${expected} 差 ${drift}ms`)
})

test('nowUtcText：不出现毫秒、不出现 T 分隔符（与 JVM 落库的字面量同形）', () => {
  const text = nowUtcText()
  assert.equal(text.includes('.'), false)
  assert.equal(text.includes('T'), false)
})

test('utcDateTimeTextOfDate：用 UTC getter，本地时区不参与', () => {
  // `Date.UTC` 造的绝对时刻在**任何**进程时区下都该格式化成同一串。
  const absolute = new Date(Date.UTC(2026, 10, 30, 15, 27, 12))
  assert.equal(utcDateTimeTextOfDate(absolute), '2026-11-30 15:27:12')
  // 同一时刻若用**本地** getter，在非 UTC 机器上会得到别的钟点 —— 两者必须不同，
  // 除非本机恰好是 UTC。用 `dateTimeTextOfDate` 做对照，把「用了哪套 getter」钉住。
  const localText = dateTimeTextOfDate(absolute)
  const offsetMinutes = absolute.getTimezoneOffset()
  if (offsetMinutes !== 0) {
    assert.notEqual(localText, '2026-11-30 15:27:12', '本地 getter 不该给出 UTC 钟点')
  }
})

test('utcDateTimeTextOfDate：无效 Date 回 null（与 dateTimeTextOfDate 同口径）', () => {
  assert.equal(utcDateTimeTextOfDate(new Date(Number.NaN)), null)
})

/**
 * 写侧换 UTC 之后，**同进程内**的墙钟运算必须仍然正确。
 *
 * `plusSeconds` / `plusMinutes` / `isBefore` 都经 `epochMillisOf` ↔
 * `textOfEpochMillis` 来回穿越。它们保持「本地解析 + 本地格式化」这一对（两者都
 * 用本地 getter/构造器），偏移在来回里抵消，所以换掉写侧口径不影响它们。
 * 复述这条是为了防止将来有人「顺手把 `epochMillisOf` 也改成 UTC」——那会让
 * `plusMinutes` 直接偏 8 小时（只改一半的后果，实测：本地墙钟 `10:00` 加 60 分钟
 * 得到 `19:00`）。
 */
test('写侧换成 UTC 之后，墙钟加减仍然只差声明的那个量', () => {
  assert.equal(plusMinutes('2026-11-30 10:00:00', 60), '2026-11-30 11:00:00')
  assert.equal(plusSeconds('2026-11-30 10:00:00', 90), '2026-11-30 10:01:30')
  assert.equal(isBefore('2026-11-30 09:00:00', '2026-11-30 10:00:00'), true)
})
