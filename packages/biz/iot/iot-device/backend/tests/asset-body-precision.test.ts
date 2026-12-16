import { describe, expect, test } from 'bun:test'
import { receiveJsonBody } from '@zjarlin/platform-http/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'
import {
  DEVICE_FIELDS,
  PRODUCT_FIELDS,
  readAssetBody,
  type AssetBodyValues,
} from '../service/asset-body-rules.ts'
import { categoryIdsOf } from '../service/grm-asset-write.ts'
import { moveInputOf, parentInputOf } from '../controller/asset-controller.ts'

/**
 * 请求体里 19 位整数的主键/关联原文保真（产品与设备写侧）。
 *
 * ## 为什么单独一份用例
 *
 * `asset-body-rules.test.ts` 钉的是**判据表**（哪种形状 400 / 500），全部用
 * 手写的 `number` / `string` 构造 body。这一份钉的是**另一个维度**：
 * 同一个判据在「解析层把原文记进旁表」之后是否还走同一条路，以及写侧有没有
 * 把旁表查上。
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
 * ## 三件事各钉一层
 *
 * 1. `readAssetBody` 的 `id` 走 `String(coerced)`：读取层若拿到被舍过的
 *    `number`，主键就静默指向另一行 —— 所以 `legacyBodyLong(body, 'id')` 必须
 *    按 (body, 'id') 查旁表；
 * 2. 关联集合的元素是**数组下标槽位**，不能退回 `number`；同时**不能**因为
 *    查到原文就把协议形状判成「对象」（`thingModels:[19位数字]` 在 JVM 上是 400，
 *    按对象判会变成 500）；
 * 3. `config` / `displayConfig` 落 `jsonb` 靠序列化，`JSON.stringify` 看不到旁表
 *    —— 必须走 `stringifyJsonPreservingIntegers`，否则内嵌的 19 位数字静默损坏。
 */

/** 走真实入口：与控制器里那句 `receiveJsonBody(rawBody, content-type)` 同一条通道。 */
function bodyOf(json: string): Readonly<Record<string, unknown>> {
  return receiveJsonBody(json, 'application/json')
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
    // 值本身仍是朴素解析的形状（协议形状不变），原文只在旁表里。
    expect(body.id).toBe(8120000000000000000)
    expect(exactIntegerTextAt(body, 'id')).toBe('8120000000000000101')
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
    // 查询旁表**不改**协议形状判据：元素仍是数字，仍落到「标量元素给对象数组」那一支。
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

describe('jsonb 列（`config` / `displayConfig`）：内嵌的 19 位数字逐字落库', () => {
  test('`config` 里的 19 位数字在落库文本里仍是原数字字面量', () => {
    // 换成字符串会改变落库形态（`{"big":"2126…"}`），那是比精度更严重的差异 ——
    // `stringifyJsonPreservingIntegers` 用 `JSON.rawJSON` 还原成数字字面量就是为了这一条。
    const body = bodyOf('{"id":8120000000000000101,"config":{"big":2121000000000000009}}')
    const config = read(DEVICE_FIELDS, body).values.config
    expect(typeof config).toBe('string')
    expect(config).toBe('{"big":2121000000000000009}')
    // 对照组：朴素序列化在这条路上会静默损坏（这就是「必须走保真序列化」的证据）。
    expect(JSON.stringify(body.config)).toBe('{"big":2121000000000000000}')
  })

  test('`displayConfig` 的对象形态同样保真', () => {
    // 复合形状补全后，扩展字段 `big` 仍必须逐字写成 19 位数字字面量：
    // `displayConfigShapeOf()` 会重建容器，原文要靠 `copyIntegerText` 搬到新容器上。
    const body = bodyOf('{"displayConfig":{"big":2121000000000000009,"n":1}}')
    expect(read(DEVICE_FIELDS, body).values.displayConfig)
      .toBe('{"twoDimensional":null,"threeDimensional":null,"big":2121000000000000009,"n":1}')
  })

  test('`displayConfig` 的字符串形态：同样补全复合形状，且 19 位原文不丢', () => {
    const body = bodyOf('{"displayConfig":"{\\"twoDimensional\\":{\\"x\\":2},\\"big\\":2121000000000000009}"}')
    expect(read(DEVICE_FIELDS, body).values.displayConfig)
      .toBe('{"twoDimensional":{"x":2,"y":null,"height":null,"width":null},"threeDimensional":null,"big":2121000000000000009}')
  })
})

describe('树移动主键：裸 19 位整数不经 number 舍入', () => {
  test('move 的 sourceId / targetId 使用 JSON 原文', () => {
    const input = moveInputOf(bodyOf(
      '{"sourceId":8120000000000000701,"targetId":8120000000000000702,"dropType":"inner"}',
    ))
    expect(input).toEqual({
      sourceId: '8120000000000000701',
      targetId: '8120000000000000702',
      dropType: 'inner',
    })
  })

  test('change-parent 的 nodeId / parentId 使用 JSON 原文', () => {
    const input = parentInputOf(bodyOf(
      '{"nodeId":8120000000000000801,"parentId":8120000000000000802}',
    ))
    expect(input).toEqual({
      nodeId: '8120000000000000801',
      parentId: '8120000000000000802',
    })
  })
})
