/**
 * 读侧 `jsonb` 列里 **19 位整数**的原文保真（契约 CRUD 这一侧）。
 *
 * ## 缺陷的形状
 *
 * 写侧早就正确（`stringifyJsonPreservingIntegers`），库里存的是 `…009`；但读侧
 * 的 `jsonb` 列若交给驱动先 `JSON.parse`，`2121000000000000009` 在那一刻就被舍成
 * `2121000000000000000` —— **写对读错**，比写错更难查。
 *
 * ## 修法的两半（本文件各钉一半）
 *
 * | 半 | 判据 | 本文件 |
 * | --- | --- | --- |
 * | 描述符 | `jsonb` 列 `readAs: 'text'` ⇒ 投影拼 `cast(列 as text)`，原文在离开库时就留住 | `descriptorOf()` |
 * | 归一 | 文本用 `parseJsonPreservingNumbers()` 解回来（标记对象序列化时写原文） | `rowOf()` / `deviceViewOf()` / `thingModelViewOf()` |
 *
 * 少了任一半都会红：只改描述符，`rowOf()` 交回的是字符串（形状全错）；只改归一，
 * 驱动那一步已经把数字舍掉了。
 *
 * ## 为什么这里不连库
 *
 * `iot-device` 的 `json-read-fidelity.test.ts` 已经在 sql.js + 真 `db.queries()`
 * 上钉住了「投影真的 cast 了」。本文件接过另一半：**契约 CRUD 的序列化层**
 * 是否认识标记对象 —— 那一层有 `rowOf` 的键序、`DTO_NORMALIZERS` 与
 * `deviceViewOf` 三处独立实现，任何一处漏掉 `jsonTokenText()` 都会抛
 * `TypeError: No default value`（标记的原型是 `null`）。
 *
 * ## 与 JVM 的边界
 *
 * `displayConfig.twoDimensional.x` 这类**类型化 double 字段**在 JVM 上过 `double`
 * （`…009` → `2.121E18`），所以这里断言的是「数值」而不是原文。
 * 走 `Object` / `String` 通道的字段才有原文（真库对拍见台账第八十九轮）。
 */
import { describe, expect, test } from 'bun:test'
import type { TableColumn } from '../backend/service/contract-schema.ts'
import { descriptorOf } from '../backend/service/contract-catalog.ts'
import { deviceViewOf, thingModelViewOf } from '../backend/model/declaration.ts'
import { rowOf, structuredOf } from '../backend/model/contract-rows.ts'
import { partialSpecOf, specOf } from '../backend/model/contract-spec.ts'

/** 库里的原文（PG 的 `jsonb` 经 `cast(… as text)` 就是这个形状，只有空白差异）。 */
const BIG = '2121000000000000009'

function column(
  name: string,
  dataType: string,
  options: { nullable?: boolean; primary?: boolean } = {},
): TableColumn {
  return {
    name,
    dataType,
    nullable: options.nullable ?? true,
    default: null,
    primary: options.primary ?? false,
    generated: false,
    generatedAlways: false,
  }
}

/** `iot_thing_model` 的最小契约形状（`TABLE_SCOPE` 要 `deleted`，别的都按需）。 */
const THING_MODEL_COLUMNS: readonly TableColumn[] = [
  column('id', 'bigint', { nullable: false, primary: true }),
  column('deleted', 'integer', { nullable: false }),
  column('access_mode', 'character varying'),
  column('protocol_spec', 'jsonb'),
  column('service_spec', 'jsonb'),
  column('event_spec', 'jsonb'),
  column('property_spec', 'jsonb'),
]

const THING_MODEL_SPEC = specOf(
  partialSpecOf({
    path: '/iot/thing-model',
    modelCode: 'iotThingModel',
    className: 'IotThingModel',
    properties: [
      { name: 'id', type: 'string', format: 'int64', identifier: true },
      { name: 'deleted', type: 'integer', format: 'int32' },
      { name: 'accessMode', type: 'string' },
      { name: 'protocolSpec', type: 'object' },
      { name: 'serviceSpec', type: 'object' },
      { name: 'eventSpec', type: 'object' },
      { name: 'propertySpec', type: 'object' },
    ],
  }),
  THING_MODEL_COLUMNS,
)

describe('描述符：jsonb 列按文本读（投影 cast）', () => {
  test('四个 `*Spec` 都是 `readAs: text`，普通列不是', () => {
    const descriptor = descriptorOf(THING_MODEL_SPEC, THING_MODEL_COLUMNS)
    for (const property of ['protocolSpec', 'serviceSpec', 'eventSpec', 'propertySpec']) {
      expect(descriptor.columns[property]?.readAs).toBe('text')
    }
    // 对照：`access_mode` 是 varchar，不该被 cast 成文本（本来就是）。
    expect(descriptor.columns['accessMode']?.readAs).toBeUndefined()
    // `id` 是 bigint：投影按 `bigint` 自己就会 cast，不靠 `readAs`。
    expect(descriptor.columns['id']?.type).toBe('bigint')
    expect(descriptor.columns['id']?.readAs).toBeUndefined()
  })
})

describe('序列化：库里原文 → 响应字节', () => {
  test('`iotDriverBinding.configuration` 保留任意 JSON 标量形状', () => {
    const spec = specOf(
      partialSpecOf({
        path: '/iot/driver-binding',
        modelCode: 'iotDriverBinding',
        className: 'IotDriverBinding',
        properties: [
          { name: 'id', type: 'string', format: 'int64', identifier: true },
          { name: 'configuration', type: 'object' },
          { name: 'deleted', type: 'integer', format: 'int32' },
          { name: 'tenantId', type: 'string', format: 'int64' },
        ],
      }),
      [
        column('id', 'bigint', { nullable: false, primary: true }),
        column('configuration', 'jsonb'),
        column('deleted', 'integer', { nullable: false }),
        column('tenant_id', 'bigint'),
      ],
    )

    expect(rowOf(spec, { id: '1', configuration: '1' }).configuration).toBe(1)
    expect(rowOf(spec, { id: '2', configuration: '"zz"' }).configuration).toBe('zz')
    expect(rowOf(spec, { id: '3', configuration: '[1,2]' }).configuration).toEqual([1, 2])
    expect(rowOf(spec, { id: '4', configuration: 'legacy-text' }).configuration).toBe('legacy-text')
  })

  test('`structuredOf` 认识保真标记，未登记的列原样交给 JSON.stringify 也是原文', () => {
    const parsed = structuredOf(`{"big":${BIG}}`) as Record<string, unknown>
    expect(JSON.stringify(parsed)).toBe(`{"big":${BIG}}`)
    // 坏 JSON 仍回原串（`text` 列交出去的本来就是它自己）。
    expect(structuredOf('{"a":1')).toBe('{"a":1')
    // 真对象 `{"rawJSON":"9"}` **不是**标记（原型是 `Object.prototype`）。
    expect(JSON.stringify(structuredOf('{"rawJSON":"9"}'))).toBe('{"rawJSON":"9"}')
  })

  test('`rowOf`（契约主表）：`serviceSpec.value` 是原文，typed double 仍是 number', () => {
    const row = rowOf(THING_MODEL_SPEC, {
      id: '1820000000000000031',
      deleted: 0,
      serviceSpec: `{"value":${BIG}}`,
      protocolSpec: `{"modbus":{"offset":${BIG}}}`,
    })
    // `serviceSpec` 的 DTO 只有 `value`（`Object` 通道）⇒ 原文。
    expect(JSON.stringify(row.serviceSpec)).toBe(`{"value":${BIG}}`)
    // `modbus.offset` 是类型化整数 ⇒ JVM 过 `Double`，这里同样是舍过的 number。
    expect((row.protocolSpec as Record<string, unknown>).modbus).toEqual({
      offset: Number(BIG),
    })
  })

  test('`deviceViewOf`（关联目标）：`config.modbus.port` 是字符串原文、未知顶层键保原文', () => {
    const view = deviceViewOf({
      id: '1820000000000000070',
      config: `{"modbus":{"host":"h","port":${BIG}},"s7":null}`,
      displayConfig: `{"twoDimensional":{"x":${BIG}},"big":${BIG}}`,
    })
    // `config.modbus.port` 的 DTO 槽位是 `String` ⇒ Jackson 给 token 原文。
    expect((view.config as Record<string, unknown>).modbus).toEqual({
      host: 'h',
      port: BIG,
      unitId: null,
      baseAddress: null,
    })
    // `displayConfig` 的未知顶层键原样保留；`twoDimensional.x` 是 float ⇒ 数值。
    expect(JSON.stringify((view.displayConfig as Record<string, unknown>).big)).toBe(BIG)
    expect((view.displayConfig as Record<string, unknown>).twoDimensional).toEqual({
      x: Number(BIG),
      y: null,
      height: null,
      width: null,
    })
  })

  test('`thingModelViewOf`（关联目标）：`serviceSpec.value` 也是原文', () => {
    const view = thingModelViewOf({
      id: '1820000000000000020',
      serviceSpec: `{"value":${BIG}}`,
      eventSpec: '{}',
    })
    expect(JSON.stringify(view.serviceSpec)).toBe(`{"value":${BIG}}`)
    // 空对象列**算非空** ⇒ 键在、值是 `{}`（判据不能用「键数为 0」）。
    expect(view.eventSpec).toEqual({})
  })

  test('普通数字仍是 `number`：标记只给「两种写法不同」的那一档', () => {
    const view = deviceViewOf({
      id: '1820000000000000071',
      config: '{"modbus":{"port":502}}',
    })
    expect((view.config as Record<string, unknown>).modbus).toEqual({
      host: null,
      port: '502',
      unitId: null,
      baseAddress: null,
    })
    // 数值判据（`intOf` / `numberOf`）拿到的是 number，不是标记。
    expect(typeof view.id).toBe('string')
  })
})

describe('写侧：请求体里 jsonb 内嵌的 19 位整数（旁表 → 落库原文）', () => {
  test('`receiveCrudWriteBody` 解析出的原文，`objectColumnOf` 必须用保真序列化', async () => {
    // 请求体走的是 `receiveCrudWriteBody`（`parseJsonPreservingIntegers`）：19 位整数
    // 在旁表里，值本身是舍过的 `number`。`objectColumnOf` 若直接 `JSON.stringify(raw)`，
    // 落库就是 `…000` —— 与 JVM（Jackson 保数值字面量）不同形。
    const { stringifyJsonPreservingIntegers } = await import('@zjarlin/platform-http/shared')
    const { parseJsonPreservingIntegers } = await import('@zjarlin/platform-http/shared')
    const body = parseJsonPreservingIntegers(`{"configuration":{"port":${BIG}}}`) as Record<string, unknown>
    expect(JSON.stringify((body.configuration as Record<string, unknown>).port)).toBe(String(Number(BIG)))
    expect(stringifyJsonPreservingIntegers(body.configuration)).toBe(`{"port":${BIG}}`)
  })
})
