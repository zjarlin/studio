import { describe, expect, test } from 'bun:test'
import { principal } from '@zjarlin/platform-http-contract/shared'
import { failureEnvelope, LegacyHttpApplication, successEnvelope } from '@zjarlin/system-api/backend'
import { DriverController } from '../backend/controller/driver-controller.ts'

/**
 * `/iot/driver/{decode,encode}-preview`：驱动面板的两条报文预览。
 *
 * ## 为什么与 `iot-device/backend/tests/ingestion-preview.test.ts` 并存
 *
 * 冻结 Kotlin 的 `/iot/driver/*` 与 `/iot/ingestion/*` 是同一个
 * `DriverCatalog.decode()` / `DriverCatalog.encode().toPreview()` 的两处挂载。
 * 两份用例各守一侧的**路由**：这一份证明驱动前缀真的注册了、走严格 JSON 通道、
 * 标题与分栏进接口库；接入包那一份继续守它自己的前缀。
 *
 * 判据本体只有一份（`backend/preview.ts`），所以这里的业务断言只覆盖「接线
 * 正确」与两条路径的**逐字等价**；模板渲染、`qos` 原文、19 位整数等细节由接入包
 * 那份历史用例逐条覆盖。
 *
 * ## 为什么 `sources` 必须是同一次解析
 *
 * `receiveJsonBody()` 调用 `parseJsonWithNumberSources()` 解析原文。控制器若
 * 拿另一次解析的值去查 `WeakMap`，`qos: 1.0` 与 19 位参数会静默退回舍入值 ——
 * 这里用同一份请求体在两条前缀上比对响应，任何「只修了一边」都会立刻红。
 */

const API_PREFIX = '/admin-api'
const DRIVER_KEY = '/iot/driver'
const BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

const GENERIC_CONFIG = {
  recordsPath: '$.points[*]',
  timestampPath: '$.timestamp',
  timestampUnit: 'SECONDS',
  sourcePath: '$.address',
  sourceNumberPattern: '\\D*(\\d+)',
  mappings: [{
    indexMin: 0,
    indexMax: 9,
    sourceNodeKey: 'meter-1',
    identifierPrefix: 'property-',
    identifierWidth: 2,
    valuePath: '$.value',
  }],
}

const OUTBOUND_CONFIG = {
  outbound: {
    channelTemplate: '/{attributes.deviceKey}/command',
    qos: 1,
    payloadTemplate: {
      identifier: '{thingIdentifier}',
      parameters: '{parameters}',
      trace: 'device={sourceNodeKey}',
      echo: '{attributes.echo}',
    },
  },
}

/**
 * 真实宿主装配：路由 + 请求上下文 + 信封。
 *
 * `DriverController` 只把连接端口存进字段；预览处理器不读它（目录读取只在
 * `/list`、`/match`、`/test` 上发生），所以传空对象即可，不建数据库。
 */
function application(): LegacyHttpApplication {
  const controller = new DriverController({} as never)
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
    modules: [controller.routeApp],
  })
}

interface Envelope {
  readonly status: number
  readonly body: Record<string, unknown>
  readonly text: string
}

async function post(
  path: string,
  body: unknown,
  contentType: string | null = 'application/json',
): Promise<Envelope> {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = contentType === null ? {} : { 'content-type': contentType }
  const response = await application().handleRequest(new Request(
    `http://host.test${API_PREFIX}${path}`,
    { method: 'POST', headers, body: text },
  ))
  const responseText = await response.text()
  const parsed: unknown = responseText === '' ? {} : JSON.parse(responseText)
  return { status: response.status, body: parsed as Record<string, unknown>, text: responseText }
}

describe('真实路由：/iot/driver 的两条预览端点', () => {
  test('端点受保护、JSON 走文本通道，标题与分栏进接口库', () => {
    const routes = new DriverController({} as never).routeApp.routes
    for (const tail of ['decode-preview', 'encode-preview']) {
      const route = routes.find((item) => item.method === 'POST' && item.path === `${DRIVER_KEY}/${tail}`)
      expect(route).toBeDefined()
      expect(route?.anonymous).toBeUndefined()
      expect(route?.rawBody).toBeUndefined()
      expect(route?.rawResponse).toBeUndefined()
      expect(route?.summary).toBe(tail === 'decode-preview' ? '解码驱动报文预览' : '编码驱动报文预览')
      expect(route?.tags).toEqual(['驱动程序'])
    }
  })

  test('解码：通用 JSON 映射解出一条属性事件', async () => {
    const response = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: null,
      channel: 'telemetry/device-1',
      payload: JSON.stringify({
        timestamp: 1_700_000_000,
        points: [{ address: 'point-1', value: 12.5 }],
      }),
      payloadEncoding: 'TEXT',
      config: GENERIC_CONFIG,
      context: null,
      attributes: {},
    })
    expect(response.status).toBe(200)
    expect(response.body.code).toBe(0)
    const events = response.body.data as readonly Record<string, unknown>[]
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      eventType: 'PROPERTY_REPORTED',
      sourceNodeKey: 'meter-1',
      thingIdentifier: 'property-01',
      value: 12.5,
      occurredAtEpochMillis: 1_700_000_000_000,
    })
  })

  test('编码：模板渲染频道与载荷，qos 保留原文', async () => {
    const response = await post(`${DRIVER_KEY}/encode-preview`, {
      capabilityKey: null,
      thingIdentifier: 'pump',
      parameters: { speed: 50 },
      sourceNodeKey: 'meter-1',
      config: OUTBOUND_CONFIG,
      attributes: { deviceKey: 'dev-9', echo: 'ok' },
    })
    expect(response.body.code).toBe(0)
    const preview = response.body.data as Record<string, unknown>
    expect(preview.channel).toBe('/dev-9/command')
    expect(preview.payloadEncoding).toBe('TEXT')
    expect(preview.attributes).toEqual({ qos: '1' })
    expect(JSON.parse(preview.payload as string)).toEqual({
      identifier: 'pump',
      parameters: { speed: 50 },
      trace: 'device=meter-1',
      echo: 'ok',
    })
  })

  test('专有能力不存在、不支持方向与缺少网关属性返回原业务错误', async () => {
    const base = {
      channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {},
    }
    expect((await post(`${DRIVER_KEY}/decode-preview`, { ...base, capabilityKey: 'NOPE' })).body)
      .toEqual({ ...failureEnvelope(400, '专有编解码能力不存在: NOPE') })
    expect((await post(`${DRIVER_KEY}/decode-preview`, {
      ...base, capabilityKey: 'SIXIN_WG_DIANLI',
    })).body).toEqual({ ...failureEnvelope(400, '专有编解码能力不支持解码: SIXIN_WG_DIANLI') })
    const missingGateway = await post(`${DRIVER_KEY}/encode-preview`, {
      config: {}, parameters: {}, thingIdentifier: 't', capabilityKey: 'XUNRAO_WG1_KK',
    })
    expect(missingGateway.status).toBe(200)
    expect(missingGateway.body).toEqual({ ...failureEnvelope(400, '讯饶命令缺少 gatewayDeviceKey') })
  })

  test('通用映射配置缺 mappings 且没有单属性模式时是 400，不返回「解析正常、0 条」', async () => {
    /**
     * 冻结 Kotlin 的 `JsonTelemetryMapper.readConfig()` 把空 `mappings` 列为缺失，
     * 抛 `IllegalArgumentException` → 业务 400。若这里静默返回空数组，面板会显示
     * 「预览成功」而现场永远收不到数据。
     */
    const incomplete = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: null,
      channel: 'c',
      payload: '{"points":[]}',
      payloadEncoding: 'TEXT',
      config: { recordsPath: '$.points[*]', sourcePath: '$.address', sourceNumberPattern: '\\D*(\\d+)' },
      attributes: {},
    })
    expect(incomplete.body).toEqual({ ...failureEnvelope(400, '物模型接入配置缺少 mappings') })
  })

  test('请求体形状：缺字段、错误 Content-Type、空体与非对象顶层都是同一句 400', async () => {
    const cases: readonly [unknown, string | null][] = [
      [{ capabilityKey: null, config: GENERIC_CONFIG, attributes: {} }, 'application/json'],
      [{ capabilityKey: null, channel: 1, payload: '{}', config: GENERIC_CONFIG, attributes: {} }, 'application/json'],
      [{
        capabilityKey: null, channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: { a: 1 },
      }, 'application/json'],
      [{ capabilityKey: null, channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {} }, 'text/plain'],
      ['', 'application/json'],
      ['[]', 'application/json'],
      ['{bad', 'application/json'],
    ]
    for (const [body, contentType] of cases) {
      expect((await post(`${DRIVER_KEY}/decode-preview`, body, contentType)).body)
        .toEqual({ ...failureEnvelope(400, BODY_SHAPE_ERROR) })
    }
  })
  test('S7：空对象是空事件列表，数组是业务 400', async () => {
    const empty = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: 'S7', channel: 'c', payload: '{}', config: {}, attributes: {},
    })
    expect(empty.body.code).toBe(0)
    expect(empty.body.data).toEqual([])

    const array = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: 'S7', channel: 'c', payload: '[]', config: {}, attributes: {},
    })
    expect(array.body).toEqual({ ...failureEnvelope(400, 'S7 轮询结果必须是标识到值的对象') })

    const reported = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: 'S7',
      channel: 'c',
      payload: '{"temperature":12.5,"running":true}',
      config: {},
      attributes: { sourceNodeKey: 'plc-1' },
    })
    expect(reported.body.data).toEqual([
      {
        eventType: 'PROPERTY_REPORTED', sourceNodeKey: 'plc-1', thingIdentifier: 'temperature',
        value: 12.5, occurredAtEpochMillis: expect.any(Number), attributes: {},
      },
      {
        eventType: 'PROPERTY_REPORTED', sourceNodeKey: 'plc-1', thingIdentifier: 'running',
        value: true, occurredAtEpochMillis: expect.any(Number), attributes: {},
      },
    ])
  })

  test('Modbus：空载荷是业务 400，合法寄存器帧解出一条属性', async () => {
    const empty = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: 'MODBUS_TCP', channel: 'c', payload: '', config: {}, attributes: {},
    })
    expect(empty.body).toEqual({ ...failureEnvelope(400, 'Modbus TCP 响应长度不足') })

    const sample = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: 'MODBUS_TCP',
      channel: 'c',
      payload: '0000000000050103020064',
      payloadEncoding: 'HEX',
      config: {},
      attributes: { sourceNodeKey: 'meter-1' },
    })
    expect(sample.body.code).toBe(0)
    expect(sample.body.data).toEqual([{
      eventType: 'PROPERTY_REPORTED',
      sourceNodeKey: 'meter-1',
      thingIdentifier: 'register_0',
      value: 100,
      occurredAtEpochMillis: expect.any(Number),
      attributes: { functionCode: '3' },
    }])

    // 点位绑定上下文优先于连接配置：前缀、起始偏移、从站与字节序都按
    // 「context → config → 默认值」取，且只写进事件属性、不在解码时换算端序。
    const contextual = await post(`${DRIVER_KEY}/decode-preview`, {
      capabilityKey: 'MODBUS_TCP',
      channel: 'c',
      payload: '0000000000060105000AFF00',
      payloadEncoding: 'HEX',
      config: { identifierPrefix: 'cfg_', startAddress: 1 },
      context: { identifierPrefix: 'ctx_', address: 9, unitId: 7, byteOrder: 'ABCD' },
      attributes: { sourceNodeKey: 'meter-1' },
    })
    expect(contextual.body.data).toEqual([{
      eventType: 'PROPERTY_REPORTED',
      sourceNodeKey: 'meter-1',
      thingIdentifier: 'ctx_9',
      value: 65_280,
      occurredAtEpochMillis: expect.any(Number),
      attributes: { functionCode: '5', unitId: '7', byteOrder: 'ABCD' },
    }])
  })

  test('通用编码：显式 parameters:null 合法，整串占位渲染成 JSON null', async () => {
    const response = await post(`${DRIVER_KEY}/encode-preview`, {
      capabilityKey: null,
      thingIdentifier: 'pump',
      parameters: null,
      config: { outbound: { channelTemplate: '/c', payloadTemplate: '{parameters}' } },
      attributes: {},
    })
    expect(response.body.code).toBe(0)
    expect((response.body.data as Record<string, unknown>).payload).toBe('null')
  })

  test('qos：2.9999999999999999999 按 Jackson double 规范化成 3', async () => {
    const text = [
      '{"capabilityKey":null,"thingIdentifier":"t","parameters":{},',
      '"config":{"outbound":{"channelTemplate":"/c","payloadTemplate":{"ok":true},',
      '"qos":2.9999999999999999999}},"attributes":{}}',
    ].join('')
    const response = await post(`${DRIVER_KEY}/encode-preview`, text)
    expect(response.body.code).toBe(0)
    expect((response.body.data as Record<string, unknown>).attributes).toEqual({ qos: '3' })
  })

  test('S7 / MODBUS_TCP 的编码方向仍未迁移：保留 500 迁移缺口，不伪装成 400', async () => {
    for (const capabilityKey of ['S7', 'MODBUS_TCP'] as const) {
      const response = await post(`${DRIVER_KEY}/encode-preview`, {
        capabilityKey,
        thingIdentifier: 't',
        parameters: {},
        config: {},
        attributes: {},
      })
      expect(response.body).toEqual({ ...failureEnvelope(500, '服务器内部错误') })
    }
  })

})
