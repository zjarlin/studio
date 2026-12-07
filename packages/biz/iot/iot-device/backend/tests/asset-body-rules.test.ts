/**
 * `asset-body-rules.ts` 的判据用例（纯函数层）。
 *
 * 这一层测的是**反序列化**，不是业务：哪些请求体在 JVM 上根本进不到业务逻辑。
 * 每一条断言的注释里是 `:48099`（JVM）与 `:48200`（本仓）的实测结果 —— 两侧一致。
 *
 * 与 `device-write-wiring.test.ts` 的分工：那边证明「判据被服务用上了」，这边证明
 * 「判据本身对」。缺任一半都会留下盲区：判据对了但没接线 → 请求 200；接线了但判据错
 * → 请求 400/500 的门槛与 JVM 不同。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  DEVICE_FIELDS,
  PRODUCT_FIELDS,
  readAssetBody,
  type AssetBodyValues,
} from '../service/asset-body-rules.ts'

/** 400 的形状错误（平台层 `validation`）。 */
function expect400(run: () => unknown): void {
  let caught: unknown
  try {
    run()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeDefined()
  expect(isPlatformError(caught)).toBe(true)
  if (isPlatformError(caught)) expect(caught.status).toBe(400)
}

/** 500（普通 `Error`：平台层兜底那一档）。 */
function expect500(run: () => unknown): void {
  let caught: unknown
  try {
    run()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(Error)
  expect(isPlatformError(caught)).toBe(false)
}

/** 不抛，返回归一结果。 */
function read(
  fields: typeof PRODUCT_FIELDS | typeof DEVICE_FIELDS,
  body: Record<string, unknown>,
  options?: { looseCreator?: boolean },
): AssetBodyValues {
  return readAssetBody(fields, body, options ?? {})
}

describe('判据按文档顺序走，第一条坏的就抛', () => {
  /**
   * 实测（`:48099`，同一个 `PUT /iot/product/update`，只改键序）：
   *
   * ```
   * {"id":P,"createTime":"bad","deleted":"bad"} → 400 java.time.LocalDateTime
   * {"id":P,"deleted":"bad","createTime":"bad"} → 400 java.lang.Integer
   * ```
   *
   * 也就是说这不是「按实体属性序校验」，是 **Jackson 的流式顺序**。`Object.entries()`
   * 恰好就是 `JSON.parse` 的键序，所以不需要额外排序。
   */
  test('createTime 在前 → 报时间；deleted 在前 → 报 Integer（两条都是 400）', () => {
    expect400(() => read(PRODUCT_FIELDS, { createTime: 'bad', deleted: 'bad' }))
    expect400(() => read(PRODUCT_FIELDS, { deleted: 'bad', createTime: 'bad' }))
  })

  test('500 也会被后出现的 400 挡住：`creator:{}` 在前就是 500', () => {
    // `{"creator":{},"deleted":"bad"}`：先读到 creator → Jimmer 构造不出 → 500。
    expect500(() => read(PRODUCT_FIELDS, { creator: {}, deleted: 'bad' }))
    // 反过来：`deleted` 先炸 400，根本走不到 creator。
    expect400(() => read(PRODUCT_FIELDS, { deleted: 'bad', creator: {} }))
  })

  test('`create` 上 creator 宽松，于是同一份请求体变成 400（deleted 接手）', () => {
    // 实测：`POST /iot/product/create` + `{"creator":{},"deleted":"bad"}` 是 400 ——
    // create 的 creator 由 DraftInterceptor 覆盖，Jimmer 不构造它。
    expect400(() => read(PRODUCT_FIELDS, { creator: {}, deleted: 'bad' }, { looseCreator: true }))
  })

  test('不认识的键静默跳过（JVM 的 Jackson 也忽略未知属性）', () => {
    const parsed = read(PRODUCT_FIELDS, { bogusKey: { deep: [1, 2] }, name: 'ok' })
    expect(parsed.values).toEqual({ name: 'ok' })
  })
})

describe('「判形状、不落值」的六列', () => {
  /**
   * 这六列在 JVM 上由拦截器 / 上下文 / `delete` 端点写，提交值一律不落库 —— 但**形状**
   * 仍然要判，形状错照样 400。TS 侧如果只判不落，行为与 JVM 一致；如果连判都不判
   * （早先的白名单做法），症状是「同一份请求 200 但库没动」，比 400 更难发现。
   */
  test('deleted：`"1"` 与 `1.9` 都归一成 1，但不进 values、进 echo', () => {
    for (const [submitted, normalized] of [['1', 1], [1.9, 1], [0, 0]] as const) {
      const parsed = read(PRODUCT_FIELDS, { deleted: submitted })
      expect(parsed.values).toEqual({})
      // 回包要显示**归一后**的值：实测 JVM 回 `1`，不是 `"1"`。
      expect(parsed.echo.deleted).toBe(normalized)
    }
  })

  test('deleted：形状错是 400（`true` 不能读成 Int）', () => {
    expect400(() => read(PRODUCT_FIELDS, { deleted: true }))
  })

  test('tenantId：恒写上下文租户，提交值不落库', () => {
    const parsed = read(PRODUCT_FIELDS, { tenantId: 9999 })
    expect(parsed.values).toEqual({})
    expect(parsed.echo.tenantId).toBe('9999')
  })

  test('createTime / updateTime：判 `LocalDateTime`、不落库', () => {
    const parsed = read(PRODUCT_FIELDS, { createTime: '2020-01-01 00:00:00' })
    expect(parsed.values).toEqual({})
    expect(parsed.echo.createTime).toBe('2020-01-01 00:00:00')
    // 形状错（`"bad"` / 纯日期 / 数字）全是 400。
    expect400(() => read(PRODUCT_FIELDS, { createTime: 'bad' }))
    expect400(() => read(PRODUCT_FIELDS, { updateTime: '2020-01-01' }))
    expect400(() => read(PRODUCT_FIELDS, { updateTime: 2020 }))
  })

  test('updaterId：判 `@IdView` 的纯 Long 通道，但**不改** updater 列', () => {
    // 实测（`:48099`）：提交 `updaterId:888` 落库 `updater` 仍是 `1`。
    // 修前 TS 把 888 写进了 `updater` —— 这条钉的就是那一格。
    for (const submitted of [888, 0, '888']) {
      const parsed = read(PRODUCT_FIELDS, { updaterId: submitted })
      expect(parsed.values).toEqual({})
    }
    // 与 `creatorId` 同一套判据：`""` / `"null"` 是 400（`@IdView` 没有 null 字面量分支）。
    expect400(() => read(PRODUCT_FIELDS, { updaterId: '' }))
    expect400(() => read(PRODUCT_FIELDS, { updaterId: 'null' }))
  })

  test('creatorId：会真的改 creator 列（与 updaterId 相反）', () => {
    expect(read(PRODUCT_FIELDS, { creatorId: 777 }).values).toEqual({ creator: '777' })
    expect(read(PRODUCT_FIELDS, { creatorId: null }).values).toEqual({ creator: null })
  })
})

describe('`updater` 与 `creator` 的不对称（成因是「写不写」，不是「类型不同」）', () => {
  test('updater：外层形状错 400（标量 / 数组都不能构造对象）', () => {
    for (const raw of [1, 'x', [], 'null']) {
      expect400(() => read(PRODUCT_FIELDS, { updater: raw }))
    }
  })

  test('updater：空对象 / 缺 id / 空串 id 是 200（Jimmer 不构造它）', () => {
    for (const raw of [{}, { id: null }, { id: '' }, { id: 'null' }, null, { id: 1.9 }, { id: '777' }]) {
      const parsed = read(PRODUCT_FIELDS, { updater: raw })
      expect(parsed.values).toEqual({})
    }
  })

  test('updater：内层 id **读不出** 是 400（`true` / `"abc"` / `{}` / `[]`）', () => {
    // 这条是「只判外层形状」与「内外都判」的分界线：实测 JVM 四种全是 400。
    for (const inner of [true, 'abc', {}, []]) {
      expect400(() => read(PRODUCT_FIELDS, { updater: { id: inner } }))
    }
  })

  test('creator：`create` 上同样的空对象是 200，`update` 上是 500', () => {
    for (const raw of [{}, { id: null }, { id: '' }, { id: 'null' }]) {
      expect(read(PRODUCT_FIELDS, { creator: raw }, { looseCreator: true }).values).toEqual({
        creator: null,
      })
      expect500(() => read(PRODUCT_FIELDS, { creator: raw }))
    }
  })

  test('creator：内层 id 读不出时，`create` 也是 400（与「缺 id」不是一回事）', () => {
    // `{"id":"abc"}` 在三条路径上都是 400 —— 那是反序列化阶段，与构造不构造无关。
    expect400(() => read(PRODUCT_FIELDS, { creator: { id: 'abc' } }, { looseCreator: true }))
  })

  test('creator：`null` 是清空，三条路径都 200', () => {
    expect(read(PRODUCT_FIELDS, { creator: null }).values).toEqual({ creator: null })
    expect(read(PRODUCT_FIELDS, { creator: null }, { looseCreator: true }).values).toEqual({
      creator: null,
    })
  })
})

describe('同一个空串在五种类型上五个答案', () => {
  /**
   * 这一组是整个模块存在的理由：`""` 在 JVM 上不是「一种东西」。
   * 早先 TS 侧一律按「没提交」处理，于是 400 全变成 200。
   */
  test('`tenantId:""` → NULL（`Long?` 有 null 字面量分支）', () => {
    expect(read(PRODUCT_FIELDS, { tenantId: '' }).values).toEqual({})
  })

  test('`categoryId:""` → 400（扁平 `@IdView` 走纯 Long 通道）', () => {
    expect400(() => read(PRODUCT_FIELDS, { categoryId: '' }))
    expect400(() => read(DEVICE_FIELDS, { areaId: 'null' }))
  })

  test('`rulePlanId:""` → NULL（普通 `Long?`，不是 `@IdView`）', () => {
    expect(read(DEVICE_FIELDS, { rulePlanId: '' }).values).toEqual({ rulePlanId: null })
  })

  test('`installDate:""` → NULL（`LocalDate?`）', () => {
    expect(read(DEVICE_FIELDS, { installDate: '' }).values).toEqual({ installDate: null })
  })

  test('`latitude:""` → NULL（`BigDecimal`）', () => {
    expect(read(DEVICE_FIELDS, { latitude: '' }).values).toEqual({ latitude: null })
  })

  test('`status:""` → NULL，不是 400（`Int?`）', () => {
    expect(read(DEVICE_FIELDS, { status: '' }).values).toEqual({ status: null })
  })
})

describe('`installDate`（`LocalDate?`）的四档', () => {
  test('`yyyy-MM-dd` / ISO 时间 / epochDay / `[y,m,d]` 四档都收', () => {
    // 实测（`:48099`）：12345 → 2003-10-20（epochDay）；`[2020,3,4]` → 2020-03-04。
    expect(read(DEVICE_FIELDS, { installDate: '2020-03-04' }).values.installDate).toBe('2020-03-04')
    expect(read(DEVICE_FIELDS, { installDate: '2020-03-04T10:00:00' }).values.installDate)
      .toBe('2020-03-04')
    expect(read(DEVICE_FIELDS, { installDate: 12345 }).values.installDate).toBe('2003-10-20')
    expect(read(DEVICE_FIELDS, { installDate: [2020, 3, 4] }).values.installDate).toBe('2020-03-04')
  })

  test('读不出的形状是 400（`"bad"` / 小数 / 布尔）', () => {
    for (const raw of ['bad', 1.5, true, {}]) {
      expect400(() => read(DEVICE_FIELDS, { installDate: raw }))
    }
  })

  test('设备三个时间列在表里（早先整段缺席 → 静默丢字段）', () => {
    for (const column of ['onlineTime', 'offlineTime', 'activeTime']) {
      expect(read(DEVICE_FIELDS, { [column]: '2020-01-03 00:00:00' }).values[column])
        .toBe('2020-01-03 00:00:00')
    }
  })
})

describe('`BigDecimal` 与 `Double` 对 `"NaN"` 的答案相反', () => {
  test('`latitude:"NaN"` 是 400（BigDecimal 不认）', () => {
    for (const raw of ['NaN', 'Infinity', '-Infinity', '0x10', '1,5', '1_0']) {
      expect400(() => read(DEVICE_FIELDS, { latitude: raw }))
    }
  })

  test('`ratedCurrent:"NaN"` 是 200（Double 认三个字面量）', () => {
    expect(read(DEVICE_FIELDS, { ratedCurrent: 'NaN' }).values.ratedCurrent).toBeNaN()
    expect(read(DEVICE_FIELDS, { ratedCurrent: 'Infinity' }).values.ratedCurrent).toBe(Infinity)
    expect(read(DEVICE_FIELDS, { topologyLimitCurrent: '-Infinity' }).values.topologyLimitCurrent)
      .toBe(-Infinity)
  })

  test('`1e400`：BigDecimal 是 500、Double 是 `Infinity`', () => {
    expect500(() => read(DEVICE_FIELDS, { latitude: '1e400' }))
    expect(read(DEVICE_FIELDS, { ratedCurrent: '1e400' }).values.ratedCurrent).toBe(Infinity)
  })
})

describe('关联集合：元素类型决定 400 还是 500', () => {
  test('`categoryIds` 收标量、收不了对象', () => {
    expect(read(DEVICE_FIELDS, { categoryIds: ['1', 2] }).categories).toEqual(['1', '2'])
    expect400(() => read(DEVICE_FIELDS, { categoryIds: [{ id: 1 }] }))
  })

  test('`categories` / `thingModels` / `protocols` 收对象、收不了标量', () => {
    expect(read(DEVICE_FIELDS, { categories: [{ id: 1 }, { id: '2' }] }).categories)
      .toEqual(['1', '2'])
    expect400(() => read(DEVICE_FIELDS, { categories: ['1'] }))
    expect400(() => read(PRODUCT_FIELDS, { thingModels: ['1'] }))
    expect400(() => read(PRODUCT_FIELDS, { protocols: ['1'] }))
  })

  test('元素缺主键是 500（Jimmer 的 `NeitherIdNorKey`），不是 400', () => {
    expect500(() => read(PRODUCT_FIELDS, { thingModels: [{}] }))
    expect500(() => read(PRODUCT_FIELDS, { protocols: [{ name: 'x' }] }))
  })

  test('`[]` 与 `null` 都是「清空」，但只有提交过才算提交过', () => {
    const empty = read(PRODUCT_FIELDS, { thingModels: [] })
    expect(empty.thingModels).toEqual([])
    expect(read(PRODUCT_FIELDS, {}).thingModels).toBeUndefined()
  })

  test('设备的 `hasCategories` 认两种写法（`categories` 与 `categoryIds`）', () => {
    expect(read(DEVICE_FIELDS, {}).hasCategories).toBe(false)
    expect(read(DEVICE_FIELDS, { categories: [] }).hasCategories).toBe(true)
    expect(read(DEVICE_FIELDS, { categoryIds: [] }).hasCategories).toBe(true)
  })
})

describe('设备的两个 JSON 列判据不同', () => {
  test('`config` 只收对象，连能 parse 的字符串都是 400', () => {
    expect(read(DEVICE_FIELDS, { config: { a: 1 } }).values.config).toBe('{"a":1}')
    expect400(() => read(DEVICE_FIELDS, { config: '{}' }))
    expect400(() => read(DEVICE_FIELDS, { config: [1, 2] }))
  })

  test('`displayConfig` 收对象，也收能 parse 成对象的字符串', () => {
    // 落库前按 JVM 的反序列化补全复合形状：两个已知键恒出、子对象四键恒出。
    expect(read(DEVICE_FIELDS, { displayConfig: { twoDimensional: { x: 2 } } }).values.displayConfig)
      .toBe('{"twoDimensional":{"x":2,"y":null,"height":null,"width":null},"threeDimensional":null}')
    expect(read(DEVICE_FIELDS, { displayConfig: '{"twoDimensional":{"x":2}}' }).values.displayConfig)
      .toBe('{"twoDimensional":{"x":2,"y":null,"height":null,"width":null},"threeDimensional":null}')
    // 空串 / 不是对象 / 数组 全 400。
    for (const raw of ['', '  ', 'abc', '[1,2]']) {
      expect400(() => read(DEVICE_FIELDS, { displayConfig: raw }))
    }
    // 顶层 19 位整数文本：保真解析会把它包成 `JSON.rawJSON`（`typeof` 仍是 object），
    // 必须判成「不是对象」，不能落成 `{rawJSON: …}`。`"x"` 同理。
    expect400(() => read(DEVICE_FIELDS, { displayConfig: '2121000000000000009' }))
    expect400(() => read(DEVICE_FIELDS, { displayConfig: '"x"' }))
  })
})

describe('同一列被两种写法命中时，后出现的赢', () => {
  test('`{"categoryId":11,"category":{"id":22}}` 落 22，反过来落 11', () => {
    // 实测（`:48099`）：Jimmer 按流式顺序逐次 set，后写的覆盖先写的。
    expect(read(PRODUCT_FIELDS, { categoryId: 11, category: { id: 22 } }).values.categoryId)
      .toBe('22')
    expect(read(PRODUCT_FIELDS, { category: { id: 22 }, categoryId: 11 }).values.categoryId)
      .toBe('11')
  })

  test('`creatorId` 与 `creator` 共用 `creator` 列', () => {
    expect(read(PRODUCT_FIELDS, { creator: { id: 11 }, creatorId: 22 }).values.creator).toBe('22')
    expect(read(PRODUCT_FIELDS, { creatorId: 22, creator: { id: 11 } }).values.creator).toBe('11')
  })
})

describe('分类表比实体表窄', () => {
  test('设备分类提交 `sort` 是 200 且忽略（该表没有这一列）', () => {
    const parsed = readAssetBody(
      { id: { column: 'id', kind: 'long' }, name: { column: 'name', kind: 'text' } },
      { name: 'x', sort: true },
    )
    expect(parsed.values).toEqual({ name: 'x' })
  })

  test('产品分类的 `sort` 是 `Int?`，形状错 400', () => {
    expect400(() => readAssetBody(
      { sort: { column: 'sort', kind: 'int' } },
      { sort: [] },
    ))
  })
})

describe('主键', () => {
  test('`id` 走 `Long?`：`""` / `"null"` 折成「没给」', () => {
    expect(read(PRODUCT_FIELDS, { id: '', name: 'x' }).id).toBeUndefined()
    expect(read(PRODUCT_FIELDS, { id: 'null', name: 'x' }).id).toBeUndefined()
    expect(read(PRODUCT_FIELDS, { id: 1.9 }).id).toBe('1')
    expect(read(PRODUCT_FIELDS, { id: '  42  ' }).id).toBe('42')
  })

  test('`id` 形状错是 400（对象 / 数组 / 布尔）', () => {
    for (const raw of [{}, [], true]) {
      expect400(() => read(PRODUCT_FIELDS, { id: raw }))
    }
  })
})
