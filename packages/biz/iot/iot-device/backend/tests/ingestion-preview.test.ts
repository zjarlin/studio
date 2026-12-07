import { describe, expect, test } from 'bun:test'
import { LegacyHttpApplication, failureEnvelope, successEnvelope } from '@zjarlin/system-api/backend'
import { principal } from '@zjarlin/platform-http-contract/shared'
import { DriverController } from '@zjarlin/iot-driver-ui/backend'
import {
  IngestionApiController,
  IngestionRoutes,
} from '../controller/ingestion-controller.ts'
import { BindingPageService } from '../service/binding-page-service.ts'
import { IngestionPreviewService } from '../service/ingestion-preview-service.ts'
import { IngestionConfigValidationService } from '../service/ingestion-config-validation-service.ts'

/**
 * 协议接入的两条预览端点：路由注册、请求体形状、通用映射、错误语义与 19 位数字。
 *
 * 为什么经过 `LegacyHttpApplication` 而不是直接调 service：
 *
 * - `decode-preview` / `encode-preview` 的 JSON 通道判据在适配器那一层：
 *   Content-Type 必须正好是 `application/json`，空体、非对象顶层与截断 JSON
 *   都回同一句 400；
 * - `platformError('validation')` 与普通错误的区别也只在适配器那一层显形：
 *   前者是 HTTP 200 + 信封 `code:400`，后者是 HTTP 200 + `code:500`；
 * - 19 位整数靠 `LegacyHttpApplication` 转发原始正文给处理器，直接调 service
 *   会绕过这条通道。
 *
 * 运行期只依赖内存与纯函数：不连接数据库、不建立设备连接。
 */
const API_PREFIX = '/admin-api'
const ROUTE_KEY = '/iot/ingestion'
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

/** 与生产宿主同一条装配路径：真实路由 + 请求上下文解析器 + 信封。 */
function application(): LegacyHttpApplication {
  const routes = new IngestionRoutes(
    { driverPage: () => { throw new Error('预览不应访问分页服务') } } as unknown as BindingPageService,
    new IngestionPreviewService(),
    new IngestionConfigValidationService(),
  )
  const controller = new IngestionApiController(routes)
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

async function post(
  path: 'decode-preview' | 'encode-preview',
  body: unknown,
  contentType: string | null = 'application/json',
): Promise<{ readonly status: number; readonly body: Record<string, unknown>; readonly text: string }> {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = contentType === null ? {} : { 'content-type': contentType }
  const response = await application().handleRequest(new Request(
    `http://host.test${API_PREFIX}${ROUTE_KEY}/${path}`,
    { method: 'POST', headers, body: text },
  ))
  const responseText = await response.text()
  const parsed: unknown = responseText === '' ? {} : JSON.parse(responseText)
  return { status: response.status, body: parsed as Record<string, unknown>, text: responseText }
}

function dataOf(response: { readonly body: Record<string, unknown> }): unknown {
  return response.body.data
}

describe('预览路由注册', () => {
  test('两条 POST 真实注册，受保护，且**不**声明 rawBody（JSON 走文本通道）', () => {
    const routes = new IngestionRoutes(
      null as never,
      new IngestionPreviewService(),
      new IngestionConfigValidationService(),
    )
    const specs = routes.ingestionRouteApp.routes
    for (const tail of ['decode-preview', 'encode-preview']) {
      const route = specs.find((item) => item.method === 'POST' && item.path === `${ROUTE_KEY}/${tail}`)
      expect(route?.anonymous).toBeUndefined()
      // `rawBody: true` 是二进制通道开关；JSON 端点声明它以后 `rawBody` 反而恒为 `""`。
      expect(route?.rawBody).toBeUndefined()
      expect(route?.summary).toBe(tail === 'decode-preview' ? '解码协议报文预览' : '编码协议报文预览')
    }
  })
})

describe('POST /iot/ingestion/decode-preview', () => {
  test('通用 JSON 映射：TEXT 载荷按配置解出一条属性事件', async () => {
    const response = await post('decode-preview', {
      capabilityKey: null,
      channel: '/example/report',
      payload: '{"timestamp":"1724428800","points":[{"address":"point005","value":"12.5"},{"address":"quality","value":"good"}]}',
      payloadEncoding: 'TEXT',
      config: GENERIC_CONFIG,
      context: null,
      attributes: {},
    })
    expect(response.status).toBe(200)
    const data = dataOf(response) as readonly Record<string, unknown>[]
    expect(data).toEqual([{
      eventType: 'PROPERTY_REPORTED',
      sourceNodeKey: 'meter-1',
      thingIdentifier: 'property-05',
      value: '12.5',
      occurredAtEpochMillis: 1_724_428_800_000,
      attributes: { source: 'point005' },
    }])
  })

  test('HEX 与 BASE64 载荷先解码成文本再交给同一份映射', async () => {
    const payload = '{"points":[{"address":"point1","value":7}]}'
    const hex = Buffer.from(payload, 'utf8').toString('hex').toUpperCase()
    const base64 = Buffer.from(payload, 'utf8').toString('base64')
    for (const [payloadEncoding, encoded] of [['HEX', hex], ['BASE64', base64]] as const) {
      const response = await post('decode-preview', {
        capabilityKey: null,
        channel: 'c',
        payload: encoded,
        payloadEncoding,
        config: GENERIC_CONFIG,
        context: null,
        attributes: {},
      })
      const data = dataOf(response) as readonly Record<string, unknown>[]
      expect({ payloadEncoding, value: data[0]?.value }).toEqual({ payloadEncoding, value: 7 })
    }
  })

  test('单属性模式：没有 mappings，只有 sourceIndex + valuePath 也能解', async () => {
    const response = await post('decode-preview', {
      capabilityKey: '',
      channel: 'c',
      payload: '{"points":[{"address":"point3","value":42}]}',
      config: {
        recordsPath: 'points',
        sourcePath: 'address',
        sourceNumberPattern: 'point(\\d+)',
        sourceIndex: '3',
        valuePath: 'value',
        sourceNodeKey: 'meter-x',
        thingIdentifier: 'temperature',
      },
      attributes: {},
    })
    const data = dataOf(response) as readonly Record<string, unknown>[]
    expect(data[0]).toMatchObject({ thingIdentifier: 'temperature', value: 42, sourceNodeKey: 'meter-x' })
  })

  test('配置缺 mappings 且没有单属性模式 → 200 + code 400（不是 500，也不是空成功）', async () => {
    const response = await post('decode-preview', {
      capabilityKey: '',
      channel: 'c',
      payload: '{"points":[]}',
      config: {
        recordsPath: 'points',
        sourcePath: 'address',
        sourceNumberPattern: 'point(\\d+)',
      },
      attributes: {},
    })
    expect(response.body).toEqual({ ...failureEnvelope(400, '物模型接入配置缺少 mappings') })
  })

  test('非法 HEX → 200 + code 400 原始文案；坏 JSON → code 500', async () => {
    const invalidHex = await post('decode-preview', {
      channel: 'c', payload: 'zz', payloadEncoding: 'HEX', config: GENERIC_CONFIG, attributes: {},
    })
    expect(invalidHex.body).toEqual({ ...failureEnvelope(400, 'HEX 报文包含非法字符') })

    const brokenJson = await post('decode-preview', {
      channel: 'c', payload: '{bad', config: GENERIC_CONFIG, attributes: {},
    })
    expect(brokenJson.body).toEqual({ ...failureEnvelope(500, '服务器内部错误') })
  })

  test('专有能力不存在 / 不支持解码 / 支持解码但未迁移分别是 400 / 400 / 500', async () => {
    const missing = await post('decode-preview', {
      capabilityKey: 'NOPE', channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {},
    })
    expect(missing.body).toEqual({ ...failureEnvelope(400, '专有编解码能力不存在: NOPE') })

    const unsupported = await post('decode-preview', {
      capabilityKey: 'SIXIN_WG_DIANLI', channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {},
    })
    expect(unsupported.body).toEqual({ ...failureEnvelope(400, '专有编解码能力不支持解码: SIXIN_WG_DIANLI') })

    const unmigrated = await post('decode-preview', {
      capabilityKey: 'SIXIN_WG', channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {},
    })
    expect(unmigrated.status).toBe(200)
    expect(unmigrated.body).toEqual({ ...failureEnvelope(500, '服务器内部错误') })
  })
})

describe('POST /iot/ingestion/encode-preview', () => {
  const encode = (overrides: Record<string, unknown> = {}) => post('encode-preview', {
    capabilityKey: null,
    thingIdentifier: 'switch',
    parameters: { enabled: true },
    sourceNodeKey: 'meter-1',
    config: OUTBOUND_CONFIG,
    attributes: { deviceKey: 'example-1', echo: 'ok' },
    ...overrides,
  })

  test('渲染频道、载荷、qos，并保留整串占位符的 JSON 类型', async () => {
    const response = await encode()
    expect(response.body.code).toBe(0)
    const data = dataOf(response) as Record<string, unknown>
    expect(data.channel).toBe('/example-1/command')
    expect(data.payloadEncoding).toBe('TEXT')
    expect(data.attributes).toEqual({ qos: '1' })
    expect(JSON.parse(data.payload as string)).toEqual({
      identifier: 'switch',
      parameters: { enabled: true },
      trace: 'device=meter-1',
      echo: 'ok',
    })
  })

  test('缺 outbound / channelTemplate / payloadTemplate → 200 + code 400 逐字文案', async () => {
    const cases = [
      [{ outbound: undefined }, '物模型接入配置缺少 outbound'],
      [{ outbound: { payloadTemplate: {} } }, '物模型接入配置缺少 outbound.channelTemplate'],
      [{ outbound: { channelTemplate: '/' } }, '物模型接入配置缺少 outbound.payloadTemplate'],
    ] as const
    for (const [config, message] of cases) {
      const response = await encode({ config })
      expect(response.body).toEqual({ ...failureEnvelope(400, message) })
    }
  })

  test('未知变量 / 缺参数 / 缺属性 → 200 + code 400', async () => {
    const cases: readonly [Record<string, unknown>, string][] = [
      [{ payloadTemplate: { x: '{nope}' } }, '不支持的命令模板变量: nope'],
      [{ payloadTemplate: { x: '{parameters.missing}' } }, '命令参数不存在: parameters.missing'],
      [{ payloadTemplate: { x: '{attributes.missing}' } }, '命令属性不存在: attributes.missing'],
    ]
    for (const [outbound, message] of cases) {
      const response = await encode({ config: { outbound: { channelTemplate: '/c', ...outbound } } })
      expect(response.body).toEqual({ ...failureEnvelope(400, message) })
    }
  })

  test('内嵌数值变量不是 stringValue() 能读的文本 → 200 + code 400', async () => {
    const response = await encode({
      config: { outbound: { channelTemplate: '/c', payloadTemplate: { n: 'value={parameters.n}' } } },
      parameters: { n: 3 },
    })
    expect(response.body).toEqual({ ...failureEnvelope(400, '命令模板变量不是文本: parameters.n') })
  })

  test('qos：小数部分为零的数按 Jackson intValue() 取整；1.5 与非数字是 400', async () => {
    const decimal = await post('encode-preview', {
      capabilityKey: null,
      thingIdentifier: 't',
      parameters: {},
      config: { outbound: { channelTemplate: '/c', payloadTemplate: { ok: true }, qos: 1.0 } },
      attributes: {},
    })
    expect((dataOf(decimal) as Record<string, unknown>).attributes).toEqual({ qos: '1' })

    for (const qos of [1.5, '1', true, null] as const) {
      const response = await post('encode-preview', {
        capabilityKey: null,
        thingIdentifier: 't',
        parameters: {},
        config: { outbound: { channelTemplate: '/c', payloadTemplate: { ok: true }, qos } },
        attributes: {},
      })
      expect(response.body).toEqual({ ...failureEnvelope(400, '物模型接入配置的 outbound.qos 必须是整数') })
    }
  })

  test('19 位参数整串占位与内嵌字段都逐字节保真', async () => {
    const literal = '2121000000000000009'
    const response = await post('encode-preview', [
      '{"capabilityKey":null,"thingIdentifier":"t",',
      `"parameters":{"id":${literal},"nested":{"id":${literal}}},`,
      '"config":{"outbound":{"channelTemplate":"/c","payloadTemplate":',
      `{"id":"{parameters.id}","nested":"{parameters.nested}","list":["{parameters.id}"],"all":"{parameters}"}}},`,
      '"attributes":{}}',
    ].join(''))
    expect(response.body.code).toBe(0)
    const payload = (dataOf(response) as Record<string, unknown>).payload as string
    expect(payload).toContain(`"id":${literal}`)
    expect(payload.match(new RegExp(`",|:${literal}`, 'g'))).not.toBeNull()
    // 逐槽断言：顶层、嵌套对象与数组元素都不能退回舍入值。
    expect(payload).toContain(`"nested":{"id":${literal}}`)
    expect(payload).toContain(`"list":[${literal}]`)
    expect(payload).toContain(`"all":{"id":${literal},"nested":{"id":${literal}}}`)
    expect(payload).not.toContain('2121000000000000000')
  })
})

describe('请求体形状', () => {
  test('缺字段 / 类型不对 / attributes 非字符串 → 200 + code 400 固定文案', async () => {
    const cases: readonly unknown[] = [
      { capabilityKey: null, config: GENERIC_CONFIG, attributes: {} },
      { capabilityKey: null, channel: 1, payload: '{}', config: GENERIC_CONFIG, attributes: {} },
      { capabilityKey: null, channel: 'c', payload: '{}', config: [], attributes: {} },
      { capabilityKey: null, channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: { a: 1 } },
      { capabilityKey: null, channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {}, payloadEncoding: 'hex' },
      { capabilityKey: null, channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {}, context: [] },
    ]
    for (const body of cases) {
      const response = await post('decode-preview', body)
      expect(response.status).toBe(200)
      expect(response.body).toEqual({ ...failureEnvelope(400, BODY_SHAPE_ERROR) })
    }
  })

  test('Content-Type 不是 application/json → 200 + code 400，且不进服务', async () => {
    const response = await post('decode-preview', {
      capabilityKey: null, channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {},
    }, 'text/plain')
    expect(response.body).toEqual({ ...failureEnvelope(400, BODY_SHAPE_ERROR) })
  })

  test('空体 / 非对象顶层 / 截断 JSON → 同一句 400', async () => {
    for (const text of ['', '[]', '42', '{bad']) {
      const response = await post('decode-preview', text)
      expect(response.body).toEqual({ ...failureEnvelope(400, BODY_SHAPE_ERROR) })
    }
  })
})

/**
 * 两条前缀的同源守卫。
 *
 * 冻结 Kotlin 的 `/iot/driver/*-preview` 与 `/iot/ingestion/*-preview` 是同一个
 * `DriverCatalog.decode()` / `encode().toPreview()` 的两处挂载。TS 把判据下沉到
 * 驱动包后，接入侧只剩一层委托。这条用例把两个 Controller 装进**同一个**应用，
 * 对同一份请求逐个比较信封文本：
 *
 * - 驱动包若偷偷维护第二份模板渲染，这里会先红；
 * - 接入侧若在委托前后多解析/少解析一次正文，`qos: 1.0` 与 19 位整数也会红；
 * - 两侧的 400 / 500 分类若有任何漂移，`code` 与文案会直接不同。
 */
function bothApplications(): LegacyHttpApplication {
  const ingestionRoutes = new IngestionRoutes(
    { driverPage: () => { throw new Error('预览不应访问分页服务') } } as unknown as BindingPageService,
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
    modules: [
      new DriverController({} as never).routeApp,
      new IngestionApiController(ingestionRoutes).routeApp,
    ],
  })
}

async function equivalent(
  tail: 'decode-preview' | 'encode-preview',
  body: unknown,
): Promise<readonly string[]> {
  const app = bothApplications()
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const responses: string[] = []
  for (const prefix of ['/iot/driver', ROUTE_KEY]) {
    const response = await app.handleRequest(new Request(
      `http://host.test${API_PREFIX}${prefix}/${tail}`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: text },
    ))
    responses.push(await response.text())
  }
  return responses
}

describe('驱动前缀与接入前缀逐字等价', () => {
  test('解码：TEXT / HEX / BASE64 的响应完全一致', async () => {
    /**
     * 每帧都带显式时间戳：不带时两侧各自 `Date.now()`，跨毫秒时响应会差 1ms，
     * 那是两个真实请求各自的时钟，不是两套判据。要钉的是**同一请求同结果**。
     */
    for (const [payloadEncoding, payload] of [
      ['TEXT', JSON.stringify({ timestamp: 1_700_000_000, points: [{ address: 'p-1', value: 3 }] })],
      ['HEX', Buffer.from(JSON.stringify({ timestamp: 1_700_000_001, points: [{ address: 'p-1', value: 4 }] })).toString('hex')],
      ['BASE64', Buffer.from(JSON.stringify({ timestamp: 1_700_000_002, points: [{ address: 'p-1', value: 5 }] })).toString('base64')],
    ] as const) {
      const [driver, ingestion] = await equivalent('decode-preview', {
        capabilityKey: '', channel: 'c', payload, payloadEncoding, config: GENERIC_CONFIG, attributes: {},
      })
      if (driver === undefined || ingestion === undefined) throw new Error('两条前缀都必须返回响应')
      expect(driver).toBe(ingestion)
    }
  })

  test('编码：`qos: 1.0`、19 位参数与整串占位的响应完全一致', async () => {
    const literal = '2121000000000000009'
    const text = [
      '{"capabilityKey":null,"thingIdentifier":"t",',
      `"parameters":{"id":${literal},"nested":{"id":${literal}}},`,
      '"config":{"outbound":{"channelTemplate":"/c","qos":1.0,"payloadTemplate":',
      `{"id":"{parameters.id}","nested":"{parameters.nested}","all":"{parameters}"}}},`,
      '"attributes":{}}',
    ].join('')
    const [driver, ingestion] = await equivalent('encode-preview', text)
    if (driver === undefined || ingestion === undefined) throw new Error('两条前缀都必须返回响应')
    expect(driver).toBe(ingestion)
    // 再钉一次保真：两条前缀都通过同一条原文旁表，而不是恰好一起舍入。
    const data = (JSON.parse(driver) as { data: Record<string, unknown> }).data
    const payload = data.payload as string
    expect(payload).toContain(`"id":${literal}`)
    expect(payload).toContain(`"nested":{"id":${literal}}`)
    expect(payload).not.toContain('2121000000000000000')
    expect(data.attributes).toEqual({ qos: '1' })
  })

  test('错误分支也一致：坏 HEX、非法模板变量与未迁移能力同文案', async () => {
    const cases: readonly ['decode-preview' | 'encode-preview', unknown][] = [
      ['decode-preview', {
        channel: 'c', payload: 'zz', payloadEncoding: 'HEX', config: GENERIC_CONFIG, attributes: {},
      }],
      ['decode-preview', {
        capabilityKey: 'SIXIN_WG', channel: 'c', payload: '{}', config: GENERIC_CONFIG, attributes: {},
      }],
      ['encode-preview', {
        capabilityKey: null,
        thingIdentifier: 't',
        parameters: {},
        config: { outbound: { channelTemplate: '/c', payloadTemplate: { x: '{nope}' } } },
        attributes: {},
      }],
    ]
    for (const [tail, body] of cases) {
      const [driver, ingestion] = await equivalent(tail, body)
      expect(driver).toBe(ingestion)
    }
  })
})
