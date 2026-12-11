/**
 * `/iot/driver`：驱动目录、能力清单、试连（`probe`）。
 *
 * ## 为什么这一整条前缀归驱动包
 *
 * 它回答的全是**驱动域**的问题：「平台上有哪些协议」（目录）、「每条协议能填哪些
 * 连接参数」（声明）、「这份配置连得上吗」（试连）、「报文编解码能力有哪些」。
 * 装配包只消费其中的结果（下拉项、表单 schema），不该是它的生产者 —— 拆包前
 * 这三份实现全在 `iot-assembly/backend`，于是驱动目录要反向穿过两个包才能列出驱动。
 *
 * ## 端点是「Kotlin 已声明 + TS 已实现」的并集
 *
 * Kotlin `DriverController` 声明了 `capabilities` / `capabilities/{key}` /
 * `capability-group-list` / `config/validate` / `decode-preview` / `encode-preview` /
 * `health-check`，前端 `driver-api.ts` 声明了另外六条（`list` / `capability-list` /
 * `rest-endpoint-list` / `test` / `match`）。两张表**重叠但不相等**，所以这里按
 * 「TS 侧有什么真实数据」取舍：
 *
 * | 端点 | TS 侧有数据吗 | 处置 |
 * | --- | --- | --- |
 * | `GET /list` | 有：`driversOf()` 全量目录 | 实现 |
 * | `GET /capabilities` | 有：`listCapabilities()` | 实现（Kotlin 同名端点） |
 * | `GET /capability-list` | 有：能力清单拍平 | 实现（前端别名，与上一行同源） |
 * | `GET /capability-group-list` | 有：按 vendor 分组 | 实现（Kotlin 同名端点） |
 * | `GET /capabilities/:key` | 有：单条能力 | 实现（Kotlin 同名端点） |
 * | `GET /test` | 有：`plc.probe()`；**没装 plc 服务时如实报 DOWN** | 实现 |
 * | `GET /match` | 有：能力清单 + 协议名归一化 | 实现 |
 * | `GET /rest-endpoint-list` | **没有**：TS 侧驱动是进程内类，没有 REST 描述符 | 返回空数组并写明理由 |
 * | `POST /config/validate` | 有：`config-validation.ts` 的共享校验器 + 能力目录 | 实现（Kotlin 同名端点） |
 * | `POST /decode-preview` / `encode-preview` | 有：通用 JSON 映射 + 模板编码；专有能力明确报未迁移 | 实现（Kotlin 同名端点） |
 * | `POST /health-check` | 有：能力目录 + 冻结默认结论；`config` 只校验键存在 | 实现（Kotlin 同名端点） |
 *
 * `config/validate` 的判据（能力目录 + 两套通用 schema + 逐条收集）与接入面板的
 * `/iot/ingestion/config/validate` **完全同一份**，Kotlin 两侧也都调
 * `DriverConfigValidator.validate()`。先有共享校验器、再把两条端点各挂一处，
 * 比复制两份判定安全。
 *
 * `health-check` 与 `GET /test` 回答的不是同一个问题：前者只确认能力键已在目录里，
 * Kotlin 在没有外部 `DriverHealthContributorSpi` 时固定回 `AVAILABLE`；后者真的尝试
 * 连接一台设备。两者共用前缀，但请求形状与响应模型不同，所以都保留。
 *
 * 两条预览端点与 `/iot/ingestion/{decode,encode}-preview` **共用同一份**纯计算
 * （`backend/preview.ts`）：能力键为空时走通用 JSON 映射与模板编码；能力键非空时
 * 按能力目录给出「不存在 / 不支持该操作」400。能力存在但 TS 尚无专有编解码器时
 * 照实报未迁移（500），不返回「预览成功」的空结果。
 *
 * ## 试连是 `GET /test?driverKey=`，健康检查是 `POST /health-check`
 *
 * 前端按前者调用，而 Kotlin 的 `POST /health-check` 是能力目录自检，入参是
 * `{capabilityKey, config}`，返回 `{status, message, details}`。两者产品语义不同，
 * 不能互相替代：试连按连接串探活，健康检查只回答「这个编解码能力注册了没有」。
 *
 * 试连的入参是**连接配置**（`driverKey` + 可选 `url`），不是「驱动名」：驱动本身
 * 是代码，没有「连得上/连不上」这回事，能连上的是某台设备。所以 `url` 缺省时
 * 用目录里的 `connectionExample`（那是示例地址，通常连不上），并在响应里说明
 * 这次测的是示例而不是现场配置 —— 早先的实现在缺参数时直接报「驱动未注册」，
 * 把「没填地址」误报成「驱动没装」。
 */
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import type { PlcHealth } from '@zjarlin/plc4x-ts/shared'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { parseJsonWithNumberSources } from '@zjarlin/json-kit/shared'
import { driverConfigValidationInputOf, validateDriverConfig } from '../config-validation.ts'
import { checkDriverHealth } from '../health-check.ts'
import {
  previewDriverPayload,
  receiveDriverPreviewBody,
  type DriverPreviewMode,
} from '../preview.ts'
import { driverDescriptorsWithRuntime, visibleDriversWithRuntime } from '../catalog/driver-catalog.ts'
import { listCapabilities } from '../catalog/capability-catalog.ts'
import { enabledRuntimeDescriptors } from '../runtime/directory.ts'
import { PLC_PROBE, resolvePlcProbe } from '../probe.ts'
import type {
  Capability,
  DriverDescriptor,
  IotDriverCapabilityGroupVO,
  IotDriverCapabilityVO,
  IotDriverHealthVO,
  IotDriverMatchVO,
  IotDriverRestEndpointVO,
  IotDriverTestCurlVO,
  IotDriverVO,
} from '../../shared/index.ts'

const ROUTE_KEY = '/iot/driver'

/** 接口库分栏：驱动目录与试连都属于「驱动程序」这一块。 */
const DRIVER_TAG = '驱动程序'

type DriverOperation =
  | 'LIST'
  | 'CAPABILITIES'
  | 'CAPABILITY_LIST'
  | 'CAPABILITY_GROUP_LIST'
  | 'CAPABILITY'
  | 'REST_ENDPOINTS'
  | 'TEST'
  | 'MATCH'
  | 'CONFIG_VALIDATE'
  | 'DECODE_PREVIEW'
  | 'ENCODE_PREVIEW'
  | 'HEALTH_CHECK'

const DRIVER_DETAILS: Readonly<Record<DriverOperation, LegacyRouteDetail>> = {
  LIST: { summary: '查询驱动列表', tags: [DRIVER_TAG] },
  CAPABILITIES: { summary: '查询协议编解码能力清单', tags: [DRIVER_TAG] },
  CAPABILITY_LIST: { summary: '查询驱动能力列表', tags: [DRIVER_TAG] },
  CAPABILITY_GROUP_LIST: { summary: '按厂商分组查询驱动能力', tags: [DRIVER_TAG] },
  CAPABILITY: { summary: '查询单个协议编解码能力', tags: [DRIVER_TAG] },
  REST_ENDPOINTS: { summary: '查询驱动 REST 端点清单', tags: [DRIVER_TAG] },
  TEST: { summary: '试连一个驱动连接', tags: [DRIVER_TAG] },
  MATCH: { summary: '按协议匹配可用驱动', tags: [DRIVER_TAG] },
  CONFIG_VALIDATE: { summary: '校验协议接入配置', tags: [DRIVER_TAG] },
  DECODE_PREVIEW: { summary: '解码驱动报文预览', tags: [DRIVER_TAG] },
  ENCODE_PREVIEW: { summary: '编码驱动报文预览', tags: [DRIVER_TAG] },
  HEALTH_CHECK: { summary: '检查驱动能力健康状态', tags: [DRIVER_TAG] },
}

/**
 * 驱动包自己的能力描述（`IotDriverVO.capabilities`）从 `Capability` 投影而来。
 *
 * 两套 VO 的差别是**词汇面**：`Capability` 用 `capabilityKey` / `displayName` /
 * `transport` / `operations`，`IotDriverCapabilityVO` 用 `driverKey` / `protocolKey` /
 * `transportType` …。这不是又一份数据，是一次投影 —— 判据是「同一个字段换了名字」，
 * 所以映射写在一处（下面的 `capabilityVoOf`），两处各自维护就会漂。
 */
function capabilityVoOf(capability: Capability, driverKey: string, driverName: string): IotDriverCapabilityVO {
  return {
    driverKey,
    driverName,
    capabilityKey: capability.capabilityKey,
    name: capability.displayName,
    protocolKey: capability.capabilityKey,
    transportType: capability.transport,
    vendor: capability.vendor,
    driverVersion: capability.version,
    featureKeys: [...capability.operations],
  }
}

/**
 * 一条驱动目录项 → `IotDriverVO`。
 *
 * `driverKey` 取 `driverId`（`plc4x:modbus-tcp` / `mqtt`）：它是**实现**的标识，
 * 而 `code` 是协议名。同一协议可能有两个实现（新旧驱动并存），用 `code` 作键会把
 * 它们合成一条。
 */
function driverVoOf(driver: DriverDescriptor): IotDriverVO {
  const capability = listCapabilities().find((item) => capabilityMatches(item, driver))
  return {
    driverKey: driver.driverId,
    name: driver.name,
    version: '1.0.0',
    ...(driver.defaultTransport === undefined ? {} : { transportType: driver.defaultTransport }),
    protocolKeys: [driver.code],
    registered: true,
    lifecycleState: 'REGISTERED',
    capabilities: capability === undefined
      ? []
      : [capabilityVoOf(capability, driver.driverId, driver.name)],
    testCurls: [testCurlOf(driver)],
  }
}

/**
 * 目录项与编解码能力是否指同一个协议。
 *
 * 判据用**归一化后的协议名**（去掉 `plc4x:` 前缀、大小写、下划线/横线差异）：
 * 目录写 `modbus-tcp` / `plc4x:modbus-tcp`，能力清单写 `MODBUS_TCP`，三处写法都合法。
 */
function capabilityMatches(capability: Capability, driver: DriverDescriptor): boolean {
  return normalizeProtocol(driver.code) === normalizeProtocol(capability.capabilityKey)
    || normalizeProtocol(driver.driverId) === normalizeProtocol(capability.capabilityKey)
}

/**
 * 路径段（含 pathname 开头的空段）：`/iot/driver/capabilities/MODBUS_TCP` → 3。
 *
 * 解码失败回落原样：能力键含 `%` 时宁可 404 也别抛 500 —— 这条端点是只读查表。
 */
function segmentOf(request: Request, index: number): string {
  const raw = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** 协议名归一化：`plc4x:modbus-tcp` / `MODBUS_TCP` → `modbus_tcp`。 */
function normalizeProtocol(value: string): string {
  return value.trim().toLowerCase().replace(/^plc4x:/u, '').replace(/[\s-]+/gu, '_')
}

/** 一条可直接复制的自检 curl。占位符由前端 `renderDriverTestCurl()` 替换。 */
function testCurlOf(driver: DriverDescriptor): IotDriverTestCurlVO {
  return {
    driverKey: driver.driverId,
    driverName: driver.name,
    key: 'driver-probe',
    name: '驱动试连',
    description: `用示例地址试连 ${driver.name}；把 url 换成现场连接串再跑。`,
    curl: `curl -H 'Authorization: Bearer {accessToken}' '{baseUrl}{adminApiPrefix}iot/driver/test?driverKey=${encodeURIComponent(driver.driverId)}${driver.connectionExample === undefined ? '' : `&url=${encodeURIComponent(driver.connectionExample)}`}'`,
  }
}

/**
 * 试连：`driverKey` 决定协议，`url` 是完整连接串。
 *
 * 四个分支的判定顺序是有意的：
 *
 * 1. 驱动不认识 → `notFound`；
 * 2. 没有任何可试连目标（`url` 缺省且目录里没有示例）→ `UNKNOWN`；
 * 3. 本进程没有采集能力（独立 HTTP 进程）→ `DOWN/SERVICE_UNAVAILABLE`，并明确说
 *    「这不是驱动的问题，试连要在采集进程里跑」—— 早先的写法是「未注册」，
 *    运维会去查 `plc.register()`，方向完全错；
 * 4. 有端口 → `probe()`，`url` 缺省用目录里的示例地址。
 *
 * ## 为什么 `url` 缺省要退回示例地址，又要在 message 里说明
 *
 * 前端「测试」按钮只传 `driverKey`（`IotDriverService.testDriver()` 的签名就是这样）。
 * 退回示例地址能让按钮**给出一个有意义的结论**（「示例地址不通」也是结论），
 * 但必须写清这次测的是示例而不是现场配置 —— 否则现场配错时，运维会看着
 * 「示例地址连不上」这条去查设备，而不是去查自己填的地址。
 */
async function probeResponse(
  directory: readonly DriverDescriptor[],
  driverKey: string,
  url: string | null,
): Promise<IotDriverHealthVO> {
  const driver = directory.find((item) => item.driverId === driverKey)
    ?? directory.find((item) => normalizeProtocol(item.driverId) === normalizeProtocol(driverKey))
  if (driver === undefined) {
    throw platformError('notFound', `驱动 ${driverKey || '(空)'} 不存在`)
  }
  const target = url !== null && url.trim().length > 0 ? url.trim() : driver.connectionExample
  if (target === undefined) {
    return {
      driverKey: driver.driverId,
      driverName: driver.name,
      status: 'UNKNOWN',
      message: `${driver.name} 没有示例地址，请提供 url 参数（完整连接串）`,
    }
  }
  const probe = resolvePlcProbe()
  if (probe === undefined) {
    return {
      driverKey: driver.driverId,
      driverName: driver.name,
      status: 'DOWN',
      message: '当前进程没有采集能力：试连要在采集 worker 进程里执行（纯 HTTP 进程只提供驱动目录）',
    }
  }
  return probe.probe(target).then((health) => healthVoOf(health, driver))
}

/** plc4x 的 `PlcHealth` → 前端的 `IotDriverHealthVO`（状态词表一致，字段名不同）。 */
function healthVoOf(health: PlcHealth, driver: DriverDescriptor): IotDriverHealthVO {
  return {
    driverKey: driver.driverId,
    driverName: driver.name,
    status: health.status,
    message: health.message,
    checkTime: health.checkedAt,
    durationMillis: health.durationMillis,
    details: {
      protocol: health.protocol,
      uri: health.uri,
      ...(health.code === undefined ? {} : { code: health.code }),
    },
  }
}

@Single(ApiController)
export class DriverController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  /**
   * 只注入连接端口。校验服务**不**进构造参数：它无状态、无依赖，直接调
   * `config-validation.ts` 的纯函数即可（与 `listCapabilities()` 等目录调用同一处置）。
   * 少一个参数也让只造路由表、从不发请求的用例不必为一个不碰的服务补实参。
   */
  constructor(@inject(GRM_DB) private readonly db: Pick<Db, 'connection' | 'client'>) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(ROUTE_KEY, (app: AnyElysia) => app
      .get('/list', async () => {
        // 已启用的运行期驱动也要出现在目录里；只读声明快照，不执行作者源码。
        const directory = await this.directory()
        return directory.map(driverVoOf)
      }, { detail: DRIVER_DETAILS.LIST })
      .get('/capabilities', () => {
        return listCapabilities()
      }, { detail: DRIVER_DETAILS.CAPABILITIES })
      // 前端 `driver-api.ts` 的别名：与上一行同一份数据，只是名字不同。
      // 两条都保留是因为 `driver-api.ts` 与 `iot-assembly` 都在调，改一边会掉线。
      .get('/capability-list', () => {
        return listCapabilities().map((item) => capabilityVoOf(item, item.capabilityKey, item.displayName))
      }, { detail: DRIVER_DETAILS.CAPABILITY_LIST })
      .get('/capability-group-list', () => {
        return groupByVendor(listCapabilities())
      }, { detail: DRIVER_DETAILS.CAPABILITY_GROUP_LIST })
      // 路径段自己从 `request.url` 取，不用 Elysia 的 `params`：`bun` 下
      // `%2F` 不解码、非法编码直接丢段（`component-controller.ts` 文件头有实测）。
      // 能力键是 `MODBUS_TCP` 这类 ASCII，但口径统一比「这里恰好不会出问题」重要。
      .get('/capabilities/:key', ({ request }) => {
        const key = segmentOf(request, 3)
        const capability = listCapabilities().find((item) => item.capabilityKey === key)
        if (capability === undefined) throw platformError('notFound', `专有编解码能力不存在：${key || '(空)'}`)
        return capability
      }, { detail: DRIVER_DETAILS.CAPABILITY })
      // TS 侧驱动是进程内类，没有 REST 描述符表；返回空数组而不是 404 ——
      // 页面拿到空列表会显示「没有 REST 端点」，而 404 会被当成「端点没迁」。
      .get('/rest-endpoint-list', () => {
        return [] as IotDriverRestEndpointVO[]
      }, { detail: DRIVER_DETAILS.REST_ENDPOINTS })
      .get('/test', async ({ request }) => {
        const query = new URL(request.url).searchParams
        return await probeResponse(await this.directory(), query.get('driverKey') ?? '', query.get('url'))
      }, { detail: DRIVER_DETAILS.TEST })
      .get('/match', async ({ request }) => {
        const protocolKey = new URL(request.url).searchParams.get('protocolKey') ?? ''
        return matchOf(protocolKey, await this.directory())
      }, { detail: DRIVER_DETAILS.MATCH })
      // 与 `/iot/ingestion/config/validate` 是**同一个**判据（Kotlin 两侧都调
      // `DriverConfigValidator.validate()`）。请求体判据也必须逐条对齐：
      // 先 `receiveJsonBody()` 过 Content-Type / 空体 / 顶层形状，再用
      // `parseJsonWithNumberSources()` 拿「值 + 数字 token 原文」。
      // `1.0` 与 `1` 的差别只在原文里，朴素解析已经把它抹掉。
      .post('/config/validate', ({ rawBody, request }) => {
        receiveJsonBody(rawBody, request.headers.get('content-type'))
        const parsed = parseJsonWithNumberSources(rawBody)
        const body = parsed.value as Readonly<Record<string, unknown>>
        return validateDriverConfig(driverConfigValidationInputOf(body, parsed.sources))
      }, { detail: DRIVER_DETAILS.CONFIG_VALIDATE })
      // 冻结 Kotlin 的两条预览端点与 `/iot/ingestion/*` 同源：通用 JSON 映射与
      // 模板编码的判据只有一份（`../preview.ts`），能力目录非空时按三档错误
      // （不存在 / 不支持 / 未迁移）如实返回。
      .post('/decode-preview', ({ rawBody, request }) => this.previewRequest('decode', rawBody, request), {
        detail: DRIVER_DETAILS.DECODE_PREVIEW,
      })
      .post('/encode-preview', ({ rawBody, request }) => this.previewRequest('encode', rawBody, request), {
        detail: DRIVER_DETAILS.ENCODE_PREVIEW,
      })
      // 冻结 Kotlin `DriverCatalog.health()` 先 `requireBinding()`，没有外部健康
      // 贡献者时固定 `AVAILABLE`。这里按同一份默认行为实现，不建连接、不伪造探活。
      // `config` 只要求键存在（值可为 `null` / 字符串 / 数组 / 对象），与 JVM 一致。
      .post('/health-check', ({ rawBody, request }) => {
        receiveJsonBody(rawBody, request.headers.get('content-type'))
        const parsed = parseJsonWithNumberSources(rawBody)
        const body = parsed.value as Readonly<Record<string, unknown>>
        return checkDriverHealth(body, parsed.sources)
      }, { detail: DRIVER_DETAILS.HEALTH_CHECK }))
  }

  /**
   * 预览端点共用入口：请求体判据与数字原文索引都在驱动包里，接入包的同名两条
   * 路由也调同一个 `receiveDriverPreviewBody()`，两边不会出现「一条能过、一条 400」。
   */
  private previewRequest(mode: DriverPreviewMode, rawBody: string, request: Request): unknown {
    const parsed = receiveDriverPreviewBody(rawBody, request.headers.get('content-type'))
    return previewDriverPayload(mode, parsed)
  }

  /**
   * 静态内置 + 已启用运行期声明。
   *
   * 运行期行只贡献**已注册且启用**的协议；坏声明由宽松读取跳过。可见性仍走
   * `visibleDriversWithRuntime()` 的同一判据：一条只在库里存在、worker 没装载的
   * 驱动不能出现在下拉或试连目录里。
   */
  private async directory(): Promise<readonly DriverDescriptor[]> {
    const runtime = await enabledRuntimeDescriptors(this.db)
    const descriptors = driverDescriptorsWithRuntime(runtime)
    return visibleDriversWithRuntime(descriptors, runtime.map((item) => item.protocol))
  }
}

/** 能力清单 → 按 vendor 分组（Kotlin `capability-group-list` 的形状）。 */
function groupByVendor(capabilities: readonly Capability[]): IotDriverCapabilityGroupVO[] {
  const groups = new Map<string, IotDriverCapabilityVO[]>()
  for (const capability of capabilities) {
    const list = groups.get(capability.vendor) ?? []
    list.push(capabilityVoOf(capability, capability.capabilityKey, capability.displayName))
    groups.set(capability.vendor, list)
  }
  return [...groups.keys()].sort().map((vendor) => {
    const list = groups.get(vendor) as IotDriverCapabilityVO[]
    return { vendor, count: list.length, capabilities: list }
  })
}

/**
 * 协议 → 候选驱动。
 *
 * `autoBindable` 只在**恰好一条**候选、且该候选出现在界面下拉（`visibleDriversOf`）
 * 时为真：多条候选时页面必须让人选，否则「自动绑定」会挑一个用户看不见的实现。
 */
function matchOf(protocolKey: string, directory: readonly DriverDescriptor[]): IotDriverMatchVO {
  const target = normalizeProtocol(protocolKey)
  const candidates = listCapabilities()
    .filter((item) => normalizeProtocol(item.capabilityKey) === target)
    .map((item) => capabilityVoOf(item, item.capabilityKey, item.displayName))
  const drivers = directory.filter((item) => normalizeProtocol(item.code) === target)
  const visible = new Set(directory.map((item) => item.driverId))
  const autoBindable = candidates.length === 1 && drivers.length === 1 && visible.has(drivers[0]?.driverId ?? '')
  const first = candidates[0]
  return {
    protocolKey,
    autoBindable,
    ...(first === undefined ? {} : { capability: first }),
    candidates,
  }
}
