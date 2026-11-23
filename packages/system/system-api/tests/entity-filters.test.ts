import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http/shared'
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
 * 「两段 JSON 在这个方言上怎么判等」在 `grm-db` 的渲染层。
 *
 * 所以这里断言的是**判据的产物**（`FieldFilter[]` 的 kind + value），
 * 不是 SQL。渲染那一半由 `grm-db/tests/json-filter.test.ts` 的双方言用例守着。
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

describe('parameterFilters：`?query=` 那一路（与上面不是同一套强转）', () => {
  const FIELDS: readonly QueryFilterSpec[] = [
    { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
    { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
    { parameter: 'id', property: 'id', kind: 'long', errorName: 'id' },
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
})
