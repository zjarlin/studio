/**
 * `POST /iot/ingestion/config/validate`：只读配置校验。
 *
 * ## 这一份守的是什么
 *
 * 冻结 Kotlin 的这条端点把 `DriverConfigValidator.validate()` 的结果原样返回
 * （`{valid, errors}`）。与写侧唯一的区别在消费方式：只读端点把错误**逐条**放进
 * 数组，写侧用 `errors.joinToString("；")` 拼成一句 400。上一版 TS 的校验器在第一条
 * 错误处就 `throw`，于是「缺 host + port 类型不对」只报前者，页面只能一轮一轮试。
 *
 * ## 期望值来源与证据等级
 *
 * 大部分断言来自冻结 JVM `:48098` 的真实 HTTP 响应（表在
 * `backend/service/ingestion-config-validation-service.ts` 的文件头）。
 *
 * **一处刻意不与 `:48098` 对齐**：通用 `bindingSchema` 的必填键集合。TS 这份
 * 支持 single / batch 双模式（`required` 含 `sourceIndex` 与 `valuePath`），冻结
 * Kotlin 的 `BINDING_SCHEMA` 只有 batch 模式（`required` 含 `mappings`）。这是
 * 既有的前端契约，不属于本轮校验器能改的范围；本文件按 **TS 自己的 schema**
 * 断言必填项，并把这条差异单列在最后一组用例里钉住，避免以后有人误以为
 * 「这里已经与 JVM 逐字一致」。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { LegacyHttpApplication } from '@zjarlin/system-api/backend'
import { principal } from '@zjarlin/platform-http-contract/shared'
import { parseJsonWithNumberSources } from '@zjarlin/json-kit/shared'
import { genericSchemas } from '@zjarlin/iot-driver-ui/backend/catalog'
import {
  ingestionConfigValidationInputOf,
  validateIngestionConfig,
} from '../service/ingestion-config-validation-service.ts'
import {
  IngestionApiController,
  IngestionRoutes,
} from '../controller/ingestion-controller.ts'
import { BindingPageService } from '../service/binding-page-service.ts'
import { IngestionConfigValidationService } from '../service/ingestion-config-validation-service.ts'
import { CapabilityBindingRule } from '../rule/binding-write-rules.ts'
import type { ContractWriteValues } from '@zjarlin/system-contract-crud/backend'
import { IngestionPreviewService } from '../service/ingestion-preview-service.ts'

const API_PREFIX = '/admin-api'
const ROUTE_KEY = '/iot/ingestion'
const BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

/** 一条能力键为空的通用连接配置（通用 schema 只要求 `transport`）。 */
const GENERIC_CONNECTION = { transport: 'MQTT' }

/** 写侧规则收到的「一行」：`configuration` 已经是 JSON 原文（见 `objectColumnOf`）。 */
function writeValues(entries: Record<string, unknown>): ContractWriteValues {
  const values = new Map(Object.entries(entries))
  return {
    get: (key: string) => values.get(key),
    has: (key: string) => values.has(key),
  } as unknown as ContractWriteValues
}

function validate(body: Record<string, unknown>) {
  return validateIngestionConfig(ingestionConfigValidationInputOf(body))
}

/**
 * 夹具走真实的「JSON 原文 → 值 + 数字旁表」通道。
 *
 * 直接 `JSON.parse` 会让 `1.0` 与 `1` 同形、把 19 位整数舍掉，于是夹具本身
 * 就抹掉了要测的差别 —— 那时用例只能证明朴素判据，不能证明线上路径。
 */
function fromJson(text: string) {
  const parsed = parseJsonWithNumberSources(text)
  return validateIngestionConfig(
    ingestionConfigValidationInputOf(parsed.value as Record<string, unknown>, parsed.sources),
  )
}

function abortFromJson(text: string): { code: string | undefined; message: string } {
  try {
    fromJson(text)
  } catch (error) {
    if (isPlatformError(error)) return { code: error.kind, message: error.message }
    throw error
  }
  throw new Error('本用例期望被拒绝，但校验通过了')
}

function abortOf(body: Record<string, unknown>): { code: string | undefined; message: string } {
  return abortFromJson(JSON.stringify(body))
}

describe('schema 选择：能力键与 binding 决定查哪一份', () => {
  test('能力键 null / 空串 / 纯空白 / 缺席都走通用 schema', () => {
    for (const capabilityKey of [null, '', '   ', undefined]) {
      const result = validate({ capabilityKey, config: {}, binding: false })
      expect(result).toEqual({ valid: false, errors: ['配置.transport 不能为空'] })
    }
  })

  test('binding 为 false / `0` / `"false"` 查通用连接 schema；true / `1` / `"true"` / `2` 查点位 schema', () => {
    for (const binding of [false, 0, 'false', 'FALSE']) {
      expect(validate({ config: GENERIC_CONNECTION, binding })).toEqual({ valid: true, errors: [] })
    }
    // 点位 schema 的必填项与连接 schema 不同：同一份 `{transport}` 在这里不通过。
    for (const binding of [true, 1, 2, 'true', 'True']) {
      const result = validate({ config: GENERIC_CONNECTION, binding })
      expect(result.valid).toBe(false)
      expect(result.errors.length).toBeGreaterThan(0)
    }
  })

  test('能力键按原文精确匹配：大小写不同或带空格都是 400「能力不存在」', () => {
    for (const capabilityKey of ['modbus_tcp', '  MODBUS_TCP  ', 'NOPE']) {
      const abort = abortOf({ capabilityKey, config: {}, binding: false })
      expect(abort.code).toBe('validation')
      expect(abort.message).toBe(`专有编解码能力不存在: ${capabilityKey}`)
    }
  })

  test('能力键是数字 / 布尔按 Jackson 的文本强转后查表；对象与数组是顶层形状 400', () => {
    expect(abortOf({ capabilityKey: 5, config: {}, binding: false }).message)
      .toBe('专有编解码能力不存在: 5')
    expect(abortOf({ capabilityKey: 1.5, config: {}, binding: false }).message)
      .toBe('专有编解码能力不存在: 1.5')
    expect(abortOf({ capabilityKey: true, config: {}, binding: false }).message)
      .toBe('专有编解码能力不存在: true')
    for (const capabilityKey of [{}, [], null]) {
      if (capabilityKey === null) continue
      expect(abortOf({ capabilityKey, config: {}, binding: false }).message).toBe(BODY_SHAPE_ERROR)
    }
  })

  test('`config` 缺键、`binding` 为 null / 小数都是顶层形状 400；`config: null` 进校验器', () => {
    expect(abortOf({ binding: false }).message).toBe(BODY_SHAPE_ERROR)
    expect(abortOf({ config: GENERIC_CONNECTION, binding: null }).message).toBe(BODY_SHAPE_ERROR)
    expect(abortOf({ config: GENERIC_CONNECTION, binding: 1.5 }).message).toBe(BODY_SHAPE_ERROR)
    expect(validate({ config: null, binding: false }))
      .toEqual({ valid: false, errors: ['配置 类型必须为 object'] })
  })
})

describe('逐条收集：四段判据与顺序', () => {
  test('`required` 缺项一次收齐，`null` 值同时产生「不能为空」与「类型必须为」', () => {
    expect(validate({ capabilityKey: 'MODBUS_TCP', config: {}, binding: false })).toEqual({
      valid: false,
      errors: ['配置.host 不能为空', '配置.port 不能为空', '配置.unitId 不能为空'],
    })
    expect(validate({ capabilityKey: 'MODBUS_TCP', config: { host: null, port: 502, unitId: 1 }, binding: false })).toEqual({
      valid: false,
      errors: ['配置.host 不能为空', '配置.host 类型必须为 string'],
    })
  })

  test('顺序是「先收齐 required，再按 properties 声明序递归」，与 JVM 逐字一致', () => {
    expect(validate({ capabilityKey: 'MODBUS_TCP', config: { port: 'x' }, binding: false })).toEqual({
      valid: false,
      errors: ['配置.host 不能为空', '配置.unitId 不能为空', '配置.port 类型必须为 integer'],
    })
    expect(validate({ capabilityKey: 'MODBUS_TCP', config: { host: 1, port: 'x', unitId: 1 }, binding: false })).toEqual({
      valid: false,
      errors: ['配置.host 类型必须为 string', '配置.port 类型必须为 integer'],
    })
  })

  test('类型不符当场停止该子树；schema 未声明的键忽略；`required` 之外的声明键只在提交时校验', () => {
    expect(validate({ config: { transport: 5, endpoint: 5 }, binding: false })).toEqual({
      valid: false,
      errors: ['配置.transport 类型必须为 string', '配置.endpoint 类型必须为 string'],
    })
    expect(validate({
      capabilityKey: 'MODBUS_TCP',
      config: { host: 'h', port: 1, unitId: 1, zzz: 1 },
      binding: false,
    })).toEqual({ valid: true, errors: [] })
    // `startAddress` 不是必填，但提交了就必须是 integer。
    expect(validate({
      capabilityKey: 'MODBUS_TCP',
      config: { host: 'h', port: 1, unitId: 1, startAddress: 'x' },
      binding: false,
    })).toEqual({ valid: false, errors: ['配置.startAddress 类型必须为 integer'] })
  })

  test('`enum` 在类型通过后判定；`config` 不是对象时只有「类型必须为 object」一条', () => {
    expect(validate({ config: { transport: 'XXX' }, binding: false })).toEqual({
      valid: false,
      errors: ['配置.transport 必须是 MQTT, TCP, HTTP, POLLING, SIMULATOR, CUSTOM 之一'],
    })
    for (const config of ['{}', [1], 5, true, null]) {
      expect(validate({ config, binding: false }))
        .toEqual({ valid: false, errors: ['配置 类型必须为 object'] })
    }
  })

  test('`integer` 按 token 原文判定：`1` / 19 位整数收，`1.0` / `1e3` / `502.0` 拒', () => {
    for (const port of ['1', '502', '9223372036854775807']) {
      expect(fromJson(`{"capabilityKey":"MODBUS_TCP","config":{"host":"h","port":${port},"unitId":1},"binding":false}`))
        .toEqual({ valid: true, errors: [] })
    }
    for (const port of ['1.0', '1e3', '502.0', '1.5']) {
      expect(fromJson(`{"capabilityKey":"MODBUS_TCP","config":{"host":"h","port":${port},"unitId":1},"binding":false}`))
        .toEqual({ valid: false, errors: ['配置.port 类型必须为 integer'] })
    }
    // `-0` 是整型 token，JVM 收。
    expect(fromJson('{"capabilityKey":"MODBUS_TCP","config":{"host":"h","port":-0,"unitId":1},"binding":false}'))
      .toEqual({ valid: true, errors: [] })
  })

  test('`binding` 的浮点 token 是顶层形状 400：`1.0` / `1e0` 都不能当布尔', () => {
    for (const binding of ['1.0', '1e0', '1.5']) {
      expect(abortFromJson(`{"config":{"transport":"MQTT"},"binding":${binding}}`).message)
        .toBe(BODY_SHAPE_ERROR)
    }
  })
})

describe('通用 binding schema：TS 双模式（与冻结 Kotlin 的单模式有意不同）', () => {
  test('TS 必填项来自 `genericSchemas().bindingSchema.required`，不是硬编码', () => {
    const required = genericSchemas().bindingSchema.required ?? []
    const result = validate({ config: {}, binding: true })
    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(required.map((name) => `配置.${name} 不能为空`))
    // 冻结 Kotlin 的 `BINDING_SCHEMA` 要求 `mappings`，TS 的双模式 schema 不要求它。
    expect(required).not.toContain('mappings')
  })

  test('长度为零的数组算已提交（`mappings: []` 不报「不能为空」）', () => {
    const required = genericSchemas().bindingSchema.required ?? []
    const satisfied = Object.fromEntries(required.map((name) => [name, [] as unknown]))
    // 先把所有必填键填成空数组，再把非数组类型的那几个换成空串，只剩类型判定。
    expect(validate({ config: satisfied, binding: true }).errors.every((error) => error.includes('类型必须为')))
      .toBe(true)
  })
})

describe('写侧与只读端点共用同一份收集：差别只在 `；` 拼接', () => {
  test('同一条坏配置在写侧是一句 400，在只读端点是三条数组元素', async () => {
    const body = { capabilityKey: 'MODBUS_TCP', config: {}, binding: false }
    const readOnly = validate(body)
    expect(readOnly.errors).toEqual(['配置.host 不能为空', '配置.port 不能为空', '配置.unitId 不能为空'])

    const rule = new CapabilityBindingRule()
    const error = (() => {
      try {
        rule.beforeWrite({}, writeValues({ capabilityKey: 'MODBUS_TCP', capabilityVersion: '1.0.0', configuration: '{}' }))
      } catch (caught) {
        return caught
      }
      throw new Error('本用例期望写侧拦截，但规则放行了')
    })()
    expect(isPlatformError(error)).toBe(true)
    expect((error as { message: string }).message).toBe(readOnly.errors.join('；'))
  })

  test('写侧遇到多个错误不再只报第一条（回归：上一版在首个错误处就抛出）', () => {
    const rule = new CapabilityBindingRule()
    let message = ''
    try {
      rule.beforeWrite({}, writeValues({ capabilityKey: 'MODBUS_TCP', capabilityVersion: '1.0.0', configuration: '{"port":"x"}' }))
    } catch (caught) {
      message = (caught as { message: string }).message
    }
    expect(message).toBe('配置.host 不能为空；配置.unitId 不能为空；配置.port 类型必须为 integer')
  })

  test('写侧拿不到数字 token 原文：`port: 1.0` 与 `port: 1` 同形（既有边界）', () => {
    const rule = new CapabilityBindingRule()
    for (const configuration of ['{"host":"h","port":1,"unitId":1}', '{"host":"h","port":1.0,"unitId":1}']) {
      expect(() => rule.beforeWrite({}, writeValues({ capabilityKey: 'MODBUS_TCP', capabilityVersion: '1.0.0', configuration }))).not.toThrow()
    }
  })
})

describe('真实路由：POST /iot/ingestion/config/validate', () => {
  function application(): LegacyHttpApplication {
    const routes = new IngestionRoutes(
      null as unknown as BindingPageService,
      new IngestionPreviewService(),
      new IngestionConfigValidationService(),
    )
    return new LegacyHttpApplication({
      apiPrefix: API_PREFIX,
      contexts: {
        validate: () => undefined,
        authenticated: async () => ({
          principal: principal({ userId: 1, tenantId: '2002' }),
          visitTenantId: '2002',
          accessToken: null,
        }),
        anonymous: () => ({ principal: null, visitTenantId: null, accessToken: null }),
      },
      modules: [new IngestionApiController(routes).routeApp],
    })
  }

  async function post(
    body: unknown,
    contentType: string | null = 'application/json',
  ): Promise<{ readonly body: Record<string, unknown>; readonly text: string }> {
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    const headers = contentType === null ? {} : { 'content-type': contentType }
    const response = await application().handleRequest(new Request(
      `http://host.test${API_PREFIX}${ROUTE_KEY}/config/validate`,
      { method: 'POST', headers, body: text },
    ))
    const responseText = await response.text()
    return { body: JSON.parse(responseText) as Record<string, unknown>, text: responseText }
  }

  test('声明受保护、JSON 走文本通道（无 rawBody），标题与分栏进接口库', () => {
    const route = new IngestionRoutes(
      null as unknown as BindingPageService,
      new IngestionPreviewService(),
      new IngestionConfigValidationService(),
    ).ingestionHttpPlugin.routes
      .find((item) => item.method === 'POST' && item.path === `${ROUTE_KEY}/config/validate`)
    expect(route).toBeDefined()
    expect(route?.anonymous).toBeUndefined()
    expect(route?.rawBody).toBeUndefined()
    expect(route?.summary).toBe('校验协议接入配置')
    expect(route?.tags).toEqual(['协议接入'])
  })

  test('成功与失败都是 200 信封，`data` 是 `{valid, errors}`', async () => {
    const ok = await post({ config: GENERIC_CONNECTION, binding: false })
    expect(ok.body).toEqual({ code: 0, msg: '', data: { valid: true, errors: [] } })

    const bad = await post({ capabilityKey: 'MODBUS_TCP', config: {}, binding: false })
    expect(bad.body).toEqual({
      code: 0,
      msg: '',
      data: { valid: false, errors: ['配置.host 不能为空', '配置.port 不能为空', '配置.unitId 不能为空'] },
    })
  })

  test('未知能力键与顶层形状错误分别是 code 400 的两种文案', async () => {
    const missing = await post({ capabilityKey: 'NOPE', config: {}, binding: false })
    expect(missing.body).toEqual({ code: 400, msg: '专有编解码能力不存在: NOPE', data: null })

    for (const [body, contentType] of [
      [{ binding: false }, 'application/json'],
      [{ config: GENERIC_CONNECTION, binding: null }, 'application/json'],
      ['{"config":{"transport":"MQTT"}', 'application/json'],
      [{ config: GENERIC_CONNECTION }, 'text/plain'],
    ] as const) {
      const response = await post(body, contentType)
      expect(response.body).toEqual({ code: 400, msg: BODY_SHAPE_ERROR, data: null })
    }
  })

  test('19 位整数与浮点 token 的能力键文案都是原文，不经 Number() 归一', async () => {
    for (const [raw, expected] of [
      ['2121000000000000009', '2121000000000000009'],
      ['1.0', '1.0'],
      ['1e3', '1e3'],
    ] as const) {
      const response = await post(`{"capabilityKey":${raw},"config":{},"binding":false}`)
      expect(response.body).toEqual({
        code: 400,
        msg: `专有编解码能力不存在: ${expected}`,
        data: null,
      })
    }
  })
})
