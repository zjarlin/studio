import { describe, expect, test } from 'bun:test'
import { parseJsonPreservingIntegers } from '@zjarlin/platform-http/shared'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import {
  DEVICE_FIELDS,
  PRODUCT_FIELDS,
  readAssetBody,
  type AssetBodyValues,
} from '../service/asset-body-rules.ts'
import { categoryIdsOf } from '../service/grm-asset-write.ts'

/**
 * 请求体里 19 位整数的主键/关联原文保真（产品与设备写侧）。
 *
 * ## 为什么单独一份用例
 *
 * `asset-body-rules.test.ts` 钉的是**判据表**（哪种形状 400 / 500），全部用
 * 手写的 `number` / `string` 构造 body。这一份钉的是**另一个维度**：
 * 同一个判据在「解析层给了保真标记」之后是否还走同一条路。
 *
 * 缺陷形状（同一份库 `wt_tele_probe` 实测）：
 *
 * ```
 * POST /iot/product/create {"id":8120000000000000101,"name":"n1"}
 * JVM → 8120000000000000101    TS（修前）→ 8120000000000000000   ← 另一行
 * POST /iot/product/create {"id":…301,"thingModels":[8120000000000000302]}
 * JVM → 关联到 8120000000000000302    TS（修前）→ 关联到 …300
 * ```
 *
 * 标记是**不透明对象**（`ExactIntegerText`），所以探索性代码里最容易出的两个错
 * 都在这份用例里被钉住：
 *
 * 1. `associationIdsOf` 把它当「对象元素」→ 500（JVM 对 `thingModels:[19位数字]` 是 400）；
 * 2. `readAssetBody` 的 `id` 走 `String(coerced)`，若读取层给的是被舍过的
 *    `number`，主键就静默指向另一行。
 */

/** 走真实入口：原文 → 请求体（与控制器里 `receiveJsonBody` 同一个解析器）。 */
function bodyOf(json: string): Readonly<Record<string, unknown>> {
  return parseJsonPreservingIntegers(json) as Readonly<Record<string, unknown>>
}

function read(
  fields: typeof PRODUCT_FIELDS | typeof DEVICE_FIELDS,
  body: Readonly<Record<string, unknown>>,
): AssetBodyValues {
  return readAssetBody(fields, body, {})
}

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

describe('产品/设备的 `id`：数字形态的 19 位编号保真', () => {
  test('产品 create 的 `id` 给原文（不是被舍过的邻近值）', () => {
    const body = bodyOf('{"id":8120000000000000101,"name":"n1"}')
    expect(read(PRODUCT_FIELDS, body).id).toBe('8120000000000000101')
    // 朴素解析会给 8120000000000000000 —— 那就是「落到另一行」。
    expect(String(JSON.parse('{"id":8120000000000000101}').id)).toBe('8120000000000000000')
  })

  test('设备 create 的 `id` 同样保真', () => {
    const body = bodyOf('{"id":8120000000000000201,"name":"d1","deviceKey":"dk1"}')
    const parsed = read(DEVICE_FIELDS, body)
    expect(parsed.id).toBe('8120000000000000201')
    expect(parsed.values.name).toBe('d1')
  })

  test('`id` 仍是 `Long?`：`""` / `"null"` 折成「没给」，超 int64 是 400', () => {
    expect(read(PRODUCT_FIELDS, { id: '' }).id).toBeUndefined()
    expect(read(PRODUCT_FIELDS, { id: 'null' }).id).toBeUndefined()
    expect400(() => read(PRODUCT_FIELDS, bodyOf('{"id":123456789012345678901}')))
  })
})

describe('关联集合的元素：数字形态的 19 位编号', () => {
  test('`thingModels: [19位数字]` 是 400（JVM 的判据），不是 500', () => {
    // JVM：`Cannot deserialize value of type IotThingModel from Number` → 400。
    // 标记是不透明对象，若先按「对象元素」分支走会得到 500（实测踩过这一格）。
    const body = bodyOf('{"id":8120000000000000101,"thingModels":[8120000000000000302]}')
    expect400(() => read(PRODUCT_FIELDS, body))
  })

  test('`categoryIds: [19位数字]` 给原文（这一族**是**标量数组，合法）', () => {
    const body = bodyOf('{"categoryIds":[8120000000000000401]}')
    expect(read(PRODUCT_FIELDS, body).categories).toEqual(['8120000000000000401'])
  })

  test('`categories: [{"id": 19位数字}]` 的内层 id 给原文', () => {
    const body = bodyOf('{"categories":[{"id":8120000000000000501}]}')
    expect(read(PRODUCT_FIELDS, body).categories).toEqual(['8120000000000000501'])
  })

  test('`categoryIdsOf`（grm 写侧的那一份）同样给原文', () => {
    // `grm-asset-write.ts` 与 `asset-body-rules.ts` 是两条并行的写侧通道，
    // 两处各有一份 `categoryIds` 判据 —— 只修一处会让「同一份请求体经两个端点
    // 落成两个关联」这种最难查的分叉活下来。
    const body = bodyOf('{"categoryIds":[8120000000000000601,"x"]}')
    expect(categoryIdsOf(body)).toEqual(['8120000000000000601', 'x'])
  })
})

describe('jsonb 列（`config`）：内嵌的 19 位数字逐字落库', () => {
  test('`config` 里的 19 位数字在 `JSON.stringify` 后仍是原数字字面量', () => {
    // 换成字符串会改变落库形态（`{"big":"2126…"}`），那是比精度更严重的差异 ——
    // 标记的 `toJSON()` 还原成数字字面量就是为了这一条。
    const body = bodyOf('{"id":8120000000000000101,"config":{"big":2121000000000000009}}')
    const config = read(DEVICE_FIELDS, body).values.config
    expect(typeof config).toBe('string')
    expect(config).toBe('{"big":2121000000000000009}')
  })

  test('`displayConfig` 的字符串形态不受影响（那条路本来就没有数字 token）', () => {
    const body = bodyOf('{"displayConfig":"{\\"twoDimensional\\":{\\"x\\":2}}"}')
    expect(read(DEVICE_FIELDS, body).values.displayConfig)
      .toBe('{"twoDimensional":{"x":2}}')
  })
})
