import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  entityFilters,
  type EntityFilterSpec,
  type FieldFilter,
  parameterFilters,
  type QueryFilterSpec,
} from '../backend/index.ts'

/**
 * `entityFilters()` / `parameterFilters()` 的**判据层**用例（纯 JS，不连库）。
 *
 * ## 这一组守什么
 *
 * 判据层是「请求 → {@link FieldFilter}」那一段，它**不知道方言**：元素怎么强转、
 * 空串算不算提交、`[1.0]` 变成 `[1]` 还是 `["1.0"]` 全在这里定，而
 * 「两段 JSON 在这个方言上怎么判等」在 `tgm-ext` 的渲染层。
 *
 * 所以这里断言的是**判据的产物**（`FieldFilter[]` 的 kind + value），
 * 不是 SQL。渲染那一半由 `tgm-ext/tests/json-filter.test.ts` 的双方言用例守着。
 *
 * ## 断言里的字面量逐条来自 182 实测
 *
 * 每一条都对应 `legacy-conditions.ts` 里被复用函数（`jsonArrayLiteral` /
 * `canonicalLongSet`）的注释表 —— 那两个函数是 `entityConditions()`（老路径）与
 * `entityFilters()`（新路径）**共用**的，所以这里断言「新路径产出什么」等于同时
 * 确认两条路径的判据没有分叉。
 */

/** 租户形状的判据表：`websites` 是 `List<String>`，`menuIds` 是 `List<Long>`。 */
const TENANT_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    name: { property: 'name', kind: 'text' },
    status: { property: 'status', kind: 'int' },
    websites: { property: 'websites', kind: 'jsonArray', element: 'string' },
    menuIds: { property: 'menuIds', kind: 'jsonArray', element: 'long' },
  },
  ignored: {
    contactUserId: 'long',
  },
}

/** 角色形状的判据表：`dataScopeDeptIds` 是 `Set<Long>`。 */
const ROLE_SPEC: EntityFilterSpec = {
  scalars: {
    dataScopeDeptIds: { property: 'dataScopeDeptIds', kind: 'longset' },
  },
  ignored: {},
}

/** 只取一条判据（用例里都是一条一测）。 */
function only(filters: readonly FieldFilter[]): FieldFilter {
  expect(filters).toHaveLength(1)
  return filters[0] as FieldFilter
}

/** 只比文案的校验类错误断言；入参是**已经调用**的函数。 */
function expectValidationError(run: () => unknown, message: string): void {
  let thrown: unknown = null
  try {
    run()
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

describe('jsonArray 判据：有序等值，元素按 Jackson 强转', () => {
  test('字符串数组原样进 JSON 文本（顺序即语义）', () => {
    expect(only(entityFilters({ websites: ['a', 'b'] }, TENANT_SPEC)))
      .toEqual({ kind: 'jsonArray', property: 'websites', value: '["a","b"]' })
    // 顺序不同就是不同的判据 —— 有序等值，不是集合。
    expect(only(entityFilters({ websites: ['b', 'a'] }, TENANT_SPEC)))
      .toEqual({ kind: 'jsonArray', property: 'websites', value: '["b","a"]' })
  })

  test('数字取 JSON token 原文、布尔取 `true`/`false`、`null` 保留', () => {
    // `1`（数字）进 `List<String>` 是 `"1"`，而 `[1]`（数字）留在 `List<Long>` 里。
    expect(only(entityFilters({ websites: [1, 'a'] }, TENANT_SPEC)))
      .toEqual({ kind: 'jsonArray', property: 'websites', value: '["1","a"]' })
    expect(only(entityFilters({ websites: [true] }, TENANT_SPEC)))
      .toEqual({ kind: 'jsonArray', property: 'websites', value: '["true"]' })
    expect(only(entityFilters({ websites: [null] }, TENANT_SPEC)))
      .toEqual({ kind: 'jsonArray', property: 'websites', value: '[null]' })
  })

  test('`List<Long>` 走 Long 强转：`"1"` 与 `1` 同值，`1e0` 截断成 `1`', () => {
    const expected = { kind: 'jsonArray', property: 'menuIds', value: '[1,2]' } as const
    expect(only(entityFilters({ menuIds: [1, 2] }, TENANT_SPEC))).toEqual(expected)
    expect(only(entityFilters({ menuIds: ['1', ' 2 '] }, TENANT_SPEC))).toEqual(expected)
    expect(only(entityFilters({ menuIds: [1e0, 2] }, TENANT_SPEC))).toEqual(expected)
  })

  test('空数组是**一条判据**（不是「没提交」）：与库里的 `[]` 比', () => {
    expect(only(entityFilters({ websites: [] }, TENANT_SPEC)))
      .toEqual({ kind: 'jsonArray', property: 'websites', value: '[]' })
  })

  test('元素是对象 / 数组是 400；整体不是数组也是 400', () => {
    expectValidationError(
      () => entityFilters({ websites: [{ a: 1 }] }, TENANT_SPEC),
      '请求参数 websites 格式错误',
    )
    expectValidationError(
      () => entityFilters({ websites: [['a']] }, TENANT_SPEC),
      '请求参数 websites 格式错误',
    )
    expectValidationError(
      () => entityFilters({ websites: 'a' }, TENANT_SPEC),
      '请求参数 websites 格式错误',
    )
  })

  test('`null` 的键整条跳过（等同于没提交）', () => {
    expect(entityFilters({ websites: null }, TENANT_SPEC)).toEqual([])
  })
})

describe('longset 判据：集合等值（顺序无关、重复折叠、截断成整数）', () => {
  test('升序去重后逗号连接', () => {
    expect(only(entityFilters({ dataScopeDeptIds: [112, 100] }, ROLE_SPEC)))
      .toEqual({ kind: 'longset', property: 'dataScopeDeptIds', value: '100,112' })
    // 带重复：`[100,100,112]` 与 `[112,100]` 是同一个集合。
    expect(only(entityFilters({ dataScopeDeptIds: [100, 100, 112] }, ROLE_SPEC)).value)
      .toBe('100,112')
  })

  test('元素截断：`112.9` → `112`（Java 的 `longValue()`）', () => {
    expect(only(entityFilters({ dataScopeDeptIds: [112.9] }, ROLE_SPEC)).value).toBe('112')
  })

  test('空集合是一条判据（规范串空串），与库里的 `[]` 比', () => {
    expect(only(entityFilters({ dataScopeDeptIds: [] }, ROLE_SPEC)))
      .toEqual({ kind: 'longset', property: 'dataScopeDeptIds', value: '' })
  })

  test('元素非法 / 整体不是数组 / 元素是 `null` 都是 400', () => {
    expectValidationError(
      () => entityFilters({ dataScopeDeptIds: ['x'] }, ROLE_SPEC),
      '请求参数 dataScopeDeptIds 格式错误',
    )
    expectValidationError(
      () => entityFilters({ dataScopeDeptIds: 1 }, ROLE_SPEC),
      '请求参数 dataScopeDeptIds 格式错误',
    )
    expectValidationError(
      () => entityFilters({ dataScopeDeptIds: [null] }, ROLE_SPEC),
      '请求参数 dataScopeDeptIds 格式错误',
    )
  })
})

describe('判据顺序与 ignored 形状校验仍然照旧', () => {
  test('遍历序 = 请求体键序：两个都非法时先出现的先报错', () => {
    expectValidationError(
      () => entityFilters({ websites: 'x', status: 'abc' }, TENANT_SPEC),
      '请求参数 websites 格式错误',
    )
    expectValidationError(
      () => entityFilters({ status: 'abc', websites: 'x' }, TENANT_SPEC),
      '请求参数 status 格式错误',
    )
  })

  test('`ignored.long` 的形状错了仍是 400，形状对了什么都不产出', () => {
    expect(entityFilters({ contactUserId: 2 }, TENANT_SPEC)).toEqual([])
    expectValidationError(
      () => entityFilters({ contactUserId: '' }, TENANT_SPEC),
      '请求参数 contactUserId 格式错误',
    )
  })

  test('标量判据与 json 判据可以共存，产出顺序与键序一致', () => {
    const filters = entityFilters({ status: 1, websites: ['a'] }, TENANT_SPEC)
    expect(filters.map((filter) => filter.kind)).toEqual(['equals', 'jsonArray'])
  })
})

describe('longlist 的两种 null：整体 null 与元素 null 都是 400', () => {
  /** 用户 / 菜单那一族：三个 `List<long>` 都是「不过滤但校验形状」。 */
  const USER_SPEC: EntityFilterSpec = {
    scalars: { username: { property: 'username', kind: 'text' } },
    ignored: {
      deptIds: 'longlist',
      roleIds: 'longlist',
      postIds: 'longlist',
      depts: 'associationlist',
      currentArea: 'association',
      updaterId: 'long',
    },
  }

  test('整体 `null` → 400（`List<long>` 的原始类型参数，Jackson 抛后落到兜底句）', () => {
    // 182 实测 `{"deptIds":null}` / `{"roleIds":null}` / `{"postIds":null}` 全是
    // `code:400 msg:请求体格式错误`（不是 `请求参数 deptIds 格式错误`）。
    expectValidationError(
      () => entityFilters({ deptIds: null }, USER_SPEC),
      '请求参数 deptIds 格式错误',
    )
    expectValidationError(
      () => entityFilters({ postIds: null }, USER_SPEC),
      '请求参数 postIds 格式错误',
    )
  })

  test('元素 `null` → 400（`Cannot map null into type long`）', () => {
    // 与 `longset` 相反：`{"dataScopeDeptIds":[null]}` 是 200（`Set<Long>` 的包装类型）。
    expectValidationError(
      () => entityFilters({ deptIds: [null] }, USER_SPEC),
      '请求参数 deptIds 格式错误',
    )
    expectValidationError(
      () => entityFilters({ deptIds: [1, null] }, USER_SPEC),
      '请求参数 deptIds 格式错误',
    )
  })

  test('其余四种 kind 的 `null` 都跳过（= 没提交）', () => {
    expect(entityFilters({ updaterId: null }, USER_SPEC)).toEqual([])
    expect(entityFilters({ depts: null }, USER_SPEC)).toEqual([])
    expect(entityFilters({ currentArea: null }, USER_SPEC)).toEqual([])
    expect(entityFilters({ username: null }, USER_SPEC)).toEqual([])
  })

  test('形状对的 longlist 什么都不产出', () => {
    expect(entityFilters({ deptIds: [101, 103] }, USER_SPEC)).toEqual([])
    expect(entityFilters({ deptIds: [] }, USER_SPEC)).toEqual([])
    // `1.9` 截断成 `1`：元素按 `long` 强转，形状合法即通过。
    expect(entityFilters({ deptIds: [1.9] }, USER_SPEC)).toEqual([])
  })
})

describe('parameterFilters：`?query=` 那一路（与上面不是同一套强转）', () => {
  const FIELDS: readonly QueryFilterSpec[] = [
    { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
    { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
    { parameter: 'id', property: 'id', kind: 'long', errorName: 'id' },
    { parameter: 'score', property: 'score', kind: 'double', errorName: 'score' },
  ]

  test('`like` 是 contains（`%` 由渲染层补），`int` 走严格十进制', () => {
    expect(parameterFilters({ name: ['部'] }, FIELDS))
      .toEqual([{ kind: 'contains', property: 'name', value: '部' }])
    expect(parameterFilters({ status: ['1'] }, FIELDS))
      .toEqual([{ kind: 'equals', property: 'status', value: 1 }])
    // 19 位编号走字符串：过 `Number` 会丢精度。
    expect(parameterFilters({ id: ['2080523674778288146'] }, FIELDS))
      .toEqual([{ kind: 'equals', property: 'id', value: '2080523674778288146' }])
  })

  test('`1.0` 在 `?status=` 上是 400，而在请求体里是按 1 过滤', () => {
    expectValidationError(
      () => parameterFilters({ status: ['1.0'] }, FIELDS),
      '请求参数 status 格式错误',
    )
    expect(only(entityFilters({ status: 1.0 }, TENANT_SPEC)))
      .toEqual({ kind: 'equals', property: 'status', value: '1' })
  })

  test('`double` 走 Java `Double.parseDouble`：十六进制、后缀、特殊值都合法', () => {
    expect(parameterFilters({ score: ['1.5'] }, FIELDS))
      .toEqual([{ kind: 'equals', property: 'score', value: 1.5 }])
    expect(parameterFilters({ score: ['0x1p3'] }, FIELDS))
      .toEqual([{ kind: 'equals', property: 'score', value: 8 }])
    expect(parameterFilters({ score: ['1d'] }, FIELDS))
      .toEqual([{ kind: 'equals', property: 'score', value: 1 }])
    expect(parameterFilters({ score: ['-Infinity'] }, FIELDS))
      .toEqual([{ kind: 'equals', property: 'score', value: Number.NEGATIVE_INFINITY }])
    const nan = only(parameterFilters({ score: ['NaN'] }, FIELDS))
    if (nan.kind !== 'equals') throw new Error('NaN 判据形状错误')
    expect(Number.isNaN(nan.value)).toBe(true)
    expectValidationError(
      () => parameterFilters({ score: ['abc'] }, FIELDS),
      '请求参数 score 格式错误',
    )
  })
})

describe('localdate 判据：`LocalDate` 列（`system_user.entry_date`）', () => {
  /**
   * 逐条来自 182 实测（JVM `:48095` / 库 `wt_user_probe`，2026-11-24，
   * `POST /system/user/list-by-condition`，库内 149 行）：
   *
   * ```
   * {}                        200 149（无过滤）
   * {"entryDate":"2020-03-04"} 200   2
   * {"entryDate":15829}        200   0   ← epochDay 2013-05-04
   * {"entryDate":18325}        200   2   ← epochDay 2020-03-04
   * {"entryDate":[2020,3,4]}   200   2
   * {"entryDate":[]}           200 149   ← 空数组 = **没提交**，不是 400 也不是比空集
   * {"entryDate":""}           200 149
   * {"entryDate":"  "}         200 149
   * {"entryDate":null}         200 149
   * {"entryDate":"abc"}        400 Cannot deserialize value of type `java.time.LocalDate`
   * {"entryDate":1.5}          400 Expected array or string.
   * {"entryDate":true}         400 Expected array or string.
   * {"entryDate":{}}           400 Expected array or string.
   * {"entryDate":[2020]}       400 Unexpected token … expected END_ARRAY
   * ```
   */
  const SPEC: EntityFilterSpec = {
    scalars: { entryDate: { property: 'entryDate', kind: 'localdate' } },
    ignored: {},
  }

  test('纯日期原样进 `equals`；两侧 trim', () => {
    const expected = { kind: 'equals', property: 'entryDate', value: '2020-03-04' } as const
    expect(only(entityFilters({ entryDate: '2020-03-04' }, SPEC))).toEqual(expected)
    expect(only(entityFilters({ entryDate: ' 2020-03-04 ' }, SPEC))).toEqual(expected)
    // ISO 带时间：时间部分被丢掉（`LocalDateDeserializer` 的 `charAt(10) === 'T'` 分流）。
    expect(only(entityFilters({ entryDate: '2020-03-04T00:00:00' }, SPEC))).toEqual(expected)
    expect(only(entityFilters({ entryDate: '2020-03-04T10:00:00.123Z' }, SPEC))).toEqual(expected)
  })

  test('数字是 **epochDay**，不是文本也不是毫秒', () => {
    // `18325` 是 2020-03-04（`LocalDate.ofEpochDay`），`15829` 是 2013-05-04。
    expect(only(entityFilters({ entryDate: 18325 }, SPEC)).value).toBe('2020-03-04')
    expect(only(entityFilters({ entryDate: 15829 }, SPEC)).value).toBe('2013-05-04')
    expect(only(entityFilters({ entryDate: 0 }, SPEC)).value).toBe('1970-01-01')
    expect(only(entityFilters({ entryDate: -1 }, SPEC)).value).toBe('1969-12-31')
  })

  test('`[y,m,d]` 数组；长度 / 元素类型 / 越界都是 400', () => {
    expect(only(entityFilters({ entryDate: [2020, 3, 4] }, SPEC)).value).toBe('2020-03-04')
    for (const value of [
      [2020],
      [2020, 3],
      [2020, 3, 4, 5],
      ['2020', 3, 4],
      [null, 3, 4],
      [2020, 13, 4],
      [2020, 2, 31],
    ]) {
      expectValidationError(
        () => entityFilters({ entryDate: value }, SPEC),
        '请求参数 entryDate 格式错误',
      )
    }
  })

  test('空数组 / 空串 / 全空白 / `null` 等于没提交（不留判据）', () => {
    // `[]` 这一条最容易写错：Jackson 的 `_fromArray` 遇 `END_ARRAY` 直接 `return null`，
    // 182 实测 `{"entryDate":[]}` 回 **149 行**（等于不过滤），不是 400。
    for (const value of [[], '', '  ', null]) {
      expect(entityFilters({ entryDate: value }, SPEC)).toEqual([])
    }
  })

  test('小数 / 布尔 / 对象 / 非法 ISO 文本都是 400', () => {
    for (const value of [1.5, true, {}, 'abc', '2020-03', '2020', '2020-03-04 00:00:00']) {
      expectValidationError(
        () => entityFilters({ entryDate: value }, SPEC),
        '请求参数 entryDate 格式错误',
      )
    }
  })

  test('过滤侧**不做**儒略 → 公历换算（与读侧 `legacyDateText` 相反）', () => {
    // 182 实测：`{"entryDate":"1582-10-04"}` 命中 1 行、`"1582-10-14"` 命中 0 行。
    // 库里存的是写进去那串 ISO 原文，Jimmer 把 `LocalDate` 交给 JDBC 的 `setDate` 直接比。
    expect(only(entityFilters({ entryDate: '1582-10-04' }, SPEC)).value).toBe('1582-10-04')
  })
})
