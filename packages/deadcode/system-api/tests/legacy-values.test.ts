import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyLocalDate,
  legacyDateText,
  legacyOptionalLong,
} from '../backend/index.ts'

/**
 * `LocalDate` 与「64 位可选条件参数」的判据，加上 `date` 列的响应侧换算。
 *
 * 这一组函数各自都有一条**看起来无害、实际改契约**的历史，所以每个断言都对着
 * 182 的实测输出（JVM `:48095` / 库 `wt_user_probe`）：
 *
 * | 函数 | 那条坑 |
 * | --- | --- |
 * | {@link legacyBodyLocalDate} | 数字是 **epochDay** 而不是 epoch 毫秒；`T` 是繁简分流点；`+` 只在年份位数 > 4 时合法 |
 * | {@link legacyOptionalLong} | 按 int32 判会把 `2147483648` 这条**合法**请求变成 400 |
 * | {@link legacyDateText} | 读出来的日期**不等于**写进去的那一个（JDBC 把儒略历日期按公历折算） |
 */

/** 一次调用的结果：成功给值，失败只给「是形状错误」这一个判据。 */
function localDateOf(value: unknown): string | null | undefined {
  return legacyBodyLocalDate({ entryDate: value }, 'entryDate')
}

function expectShapeError(value: unknown): void {
  let thrown: unknown = null
  try {
    localDateOf(value)
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(LEGACY_BODY_SHAPE_ERROR)
}

describe('legacyBodyLocalDate：带时间的日期（ISO 分支）', () => {
  test('`T` 分隔的完整 / 省秒 / 小数 / 尾 `Z` 都收，时间部分被丢掉', () => {
    // 逐条来自 182：`POST /system/user/create {"entryDate": …}` 后回读 `entryDate`。
    for (const text of [
      '2020-03-04T00:00:00',
      '2020-03-04T10:00',
      '2020-03-04T10:00:00.5',
      '2020-03-04T10:00:00.',
      '2020-03-04T10:00:00.123456789',
      '2020-03-04T10:00:00Z',
      '2020-03-04T23:59:59Z',
    ]) {
      expect(localDateOf(text)).toBe('2020-03-04')
    }
  })

  test('ISO 分支是 strict：越界日期 / 越界时刻 / 偏移 / 小写 / 空格分隔全是 400', () => {
    for (const text of [
      '2020-02-31T00:00:00',
      '2019-02-29T00:00:00',
      '2020-03-04T24:00:00',
      '2020-03-04T10:60:00',
      '2020-03-04T10:00:60',
      '2020-03-04T10:00:00+08:00',
      '2020-03-04T10:00:00-05:00',
      '2020-03-04t10:00:00',
      '2020-03-04T10:00:00z',
      '2020-03-04 00:00:00',
      '2020-03-04T10',
      '2020-03-04T',
      '2020-03-04T10:00:00.1234567890',
      '2020-03-04T10:00:00ZZ',
    ]) {
      expectShapeError(text)
    }
  })

  test('`T` 是**分流点**：`"2020-03-04Z"` 走的是纯日期分支，所以是 400', () => {
    // Jackson 的 `_fromString` 是 `if (len > 10 && string.charAt(10) == 'T')` 才去掉 `Z`。
    // 第 10 位不是 `T` 时走 `LocalDate.parse`，那里不认尾 `Z`。
    // 「先剥 Z 再判断」会把这一条从 400 变成 200。
    expect(localDateOf('2020-03-04T20:00:00Z')).toBe('2020-03-04')
    expectShapeError('2020-03-04Z')
  })
})

describe('legacyBodyLocalDate：纯日期（`LocalDate.parse` 分支）', () => {
  test('两侧 trim；空串与全空白是 NULL', () => {
    expect(localDateOf(' 2020-03-04 ')).toBe('2020-03-04')
    expect(localDateOf('')).toBeNull()
    expect(localDateOf('   ')).toBeNull()
    expect(localDateOf(null)).toBeNull()
  })

  test('月/日必须补零，不接受紧凑写法', () => {
    for (const text of ['2020-1-2', '2020-3-04', '2020-03-4', '20200304']) {
      expectShapeError(text)
    }
  })

  test('年份符号：`+` 只在位数 > 4 时合法，`-` 恒合法，`-0000` 是 400', () => {
    // `SignStyle.EXCEEDS_PAD` + `minWidth = 4`，逐条 182 实测。
    expectShapeError('+0001-01-01')
    expectShapeError('+1000-01-01')
    expect(localDateOf('+10000-01-01')).toBe('10000-01-01')
    expect(localDateOf('+00001-01-01')).toBe('0001-01-01')
    expect(localDateOf('-0001-01-01')).toBe('-0001-01-01')
    expect(localDateOf('-0999-01-01')).toBe('-0999-01-01')
    expectShapeError('-0000-01-01')
    expectShapeError('999-01-01')
    expectShapeError('999999999-01-01')
    expectShapeError('10000-01-01')
  })
})

describe('legacyBodyLocalDate：数组与数字', () => {
  test('`[y,m,d]` 收；长度、元素类型、越界都是 400', () => {
    expect(localDateOf([2020, 3, 4])).toBe('2020-03-04')
    for (const value of [
      [2020, 3],
      [2020],
      [2020, 3, 4, 5],
      ['2020', 3, 4],
      [2020, 3, 4.5],
      [null, 3, 4],
      [2020, 13, 4],
      [2020, 0, 1],
      [2020, 1, 32],
      [2020, 2, 31],
      [2019, 2, 29],
    ]) {
      expectShapeError(value)
    }
  })

  test('数组里的浮点字面量：**已知偏离** —— JVM 400，TS 照收', () => {
    // `JSON.parse` 已经把 `2020.0` 变成 `2020`，两者在这个对象上无法区分
    // （见 `legacy-body.ts` 的「已知偏离」一节）。
    expect(localDateOf([2020.0, 3, 4])).toBe('2020-03-04')
    expect(localDateOf([2020, 3, 4.0])).toBe('2020-03-04')
  })

  test('数字是 **epochDay**：`12345` 是 2003-10-20，不是 1970-01-01', () => {
    // 这条被前一版实现写成「epoch 毫秒」，是本节最贵的一条：
    // `LocalDateDeserializer` 的数字分支走 `LocalDate.ofEpochDay(long)`。
    expect(localDateOf(0)).toBe('1970-01-01')
    expect(localDateOf(1)).toBe('1970-01-02')
    expect(localDateOf(-1)).toBe('1969-12-31')
    expect(localDateOf(12345)).toBe('2003-10-20')
    expect(localDateOf(20000)).toBe('2024-10-04')
    expect(localDateOf(-719162)).toBe('0001-01-01')
    expect(localDateOf(2932896)).toBe('9999-12-31')
  })

  test('边界取 `LocalDate.MAX` / `MIN` 的 epochDay：`365241780471` / `-365243219162`', () => {
    // 182 实测 `365241780472` 与 `-365243219163` 是 400，而这两个能过反序列化
    // （之后落到 PostgreSQL 的日期范围外才 500）。
    expect(localDateOf(365241780471)).toBe('999999999-12-31')
    expect(localDateOf(-365243219162)).toBe('-999999999-01-01')
    expectShapeError(365241780472)
    expectShapeError(-365243219163)
  })

  test('小数 / 布尔 / 字面量 `"null"` / 对象都是 400', () => {
    for (const value of [1.5, 12345.9, true, 'null', 'NULL', {}, ['2020']]) {
      expectShapeError(value)
    }
  })
})

describe('legacyOptionalLong：int64 判据（不是 int32）', () => {
  test('缺键 → null；`+` 前导正号收；返回十进制字符串', () => {
    expect(legacyOptionalLong(null, 'deptId')).toBeNull()
    expect(legacyOptionalLong(undefined, 'deptId')).toBeNull()
    expect(legacyOptionalLong('101', 'deptId')).toBe('101')
    expect(legacyOptionalLong('+101', 'deptId')).toBe('101')
    expect(legacyOptionalLong('-1', 'deptId')).toBe('-1')
    // 19 位编号过 `Number` 会丢精度，所以返回字符串。
    expect(legacyOptionalLong('2080523674778288146', 'deptId')).toBe('2080523674778288146')
  })

  test('`2147483648` 合法（越 int32、在 int64 内）：按 int32 判会误报 400', () => {
    expect(legacyOptionalLong('2147483648', 'deptId')).toBe('2147483648')
    expect(legacyOptionalLong('9223372036854775807', 'deptId')).toBe('9223372036854775807')
    expect(legacyOptionalLong('-9223372036854775808', 'deptId')).toBe('-9223372036854775808')
  })

  test('空串 / 小数 / 前导空格 / 越 int64 都是 400', () => {
    for (const value of ['', '1.0', ' 101', 'abc', '9223372036854775808']) {
      let thrown: unknown = null
      try {
        legacyOptionalLong(value, 'deptId')
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(true)
      expect((thrown as Error).message).toBe('请求参数 deptId 格式错误')
    }
  })
})

describe('legacyDateText：`date` 列的读侧换算（儒略历 → 公历）', () => {
  test('1582-10-15 之前按儒略历解释，读出来的日期整体后移', () => {
    // 182 实测：写 `"0001-01-01"` → 响应 `0000-12-30`；写 `"1582-10-04"` → `1582-10-14`。
    expect(legacyDateText('0001-01-01')).toBe('0000-12-30')
    expect(legacyDateText('0100-01-01')).toBe('0099-12-30')
    expect(legacyDateText('1000-01-01')).toBe('1000-01-06')
    expect(legacyDateText('1582-10-04')).toBe('1582-10-14')
    expect(legacyDateText('1582-10-14')).toBe('1582-10-24')
    expect(legacyDateText('1148-08-18')).toBe('1148-08-25')
  })

  test('1582-10-15 之后（含当天）是恒等变换', () => {
    for (const text of ['1582-10-15', '1582-10-16', '1600-01-01', '1752-09-14', '2020-03-04']) {
      expect(legacyDateText(text)).toBe(text)
    }
  })

  test('`Date` 与文本走同一个换算；null / 非法值原样短路', () => {
    expect(legacyDateText(new Date(2020, 2, 4))).toBe('2020-03-04')
    expect(legacyDateText(null)).toBeUndefined()
    expect(legacyDateText(undefined)).toBeUndefined()
  })
})
