/**
 * 运行期驱动的声明：有界校验、序列化、从已保存的 JSON 读回。
 *
 * ## 为什么不在每次读列表时重新执行源码
 *
 * `loadDriverSource()` 会 import 一个 `data:` URL 并执行作者写的工厂函数。那件事
 * 只能在**保存 / 启用 / worker 启动**三个时刻发生：列表页每次刷新都跑一遍别人的代码，
 * 等于把一个受信运维的写动作变成所有人可触发的读路径。所以保存时把
 * `PlcDriverDescriptor` 落进 `descriptor` 列，读侧只做 JSON 校验。
 *
 * 代价是「源码没变、库升级后声明变了」不会自动反映。这由版本与重新启用覆盖：
 * 保存/启用都重新装载并重写该列，而驱动页的卡片会显示行里的 `version`。
 *
 * ## 为什么读侧校验是**逐字段**而不是 `as PlcDriverDescriptor`
 *
 * 这一列是 TEXT，手工改库、旧版本写坏、复制粘贴截断都会产生合法 JSON 但形状不对的
 * 值。`as` 之后第一次被页面读取就是 `capabilities.read` 上的 `undefined`，
 * 而症状会是「所有依赖能力判定的按钮都不见了」——没有任何报错。这里在边界抛错，
 * 调用方决定怎么处置（列表降级成 `validationError`，worker 直接失败）。
 *
 * 校验的范围是**能力判定与表单渲染实际会读的字段**，不是 JSON Schema：
 * `connectionParameters` 只保证是数组，元素形状由库的 `describeDriver` 产出、
 * 这里不复制一张字段表 —— 复制出来的第二份表会与库漂移。
 */
import type { PlcCapabilities, PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import type { PlcDataFormat } from '@zjarlin/plc4x-ts/shared'
import type { RuntimeDriverCapabilities, RuntimeDriverDescriptor } from '../../shared/runtime-driver.ts'

const TRANSPORTS = ['tcp', 'udp', 'serial'] as const
const DATA_FORMATS = ['ABCD', 'CDAB', 'BADC', 'DCBA'] as const

/** 声明不合法（库里那一列坏了，或调用方给了一份不是库产出的对象）。 */
export class RuntimeDescriptorError extends Error {
  constructor(readonly field: string, message: string) {
    super(message)
    this.name = 'RuntimeDescriptorError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new RuntimeDescriptorError(field, `驱动声明字段 ${field} 必须是非空字符串`)
  }
  return value
}

function requireArray(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new RuntimeDescriptorError(field, `驱动声明字段 ${field} 必须是数组`)
  }
  return value
}

/** 与 `source-driver.ts` 的能力校验同口径（那边是源码侧，这边是落库侧）。 */
function capabilitiesOf(value: unknown): RuntimeDriverCapabilities {
  if (!isRecord(value)) {
    throw new RuntimeDescriptorError('capabilities', '驱动声明字段 capabilities 必须是对象')
  }
  const maxBytes = value['maxBytesPerRequest']
  if (typeof maxBytes !== 'number' || !Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new RuntimeDescriptorError(
      'capabilities.maxBytesPerRequest',
      '驱动声明字段 capabilities.maxBytesPerRequest 必须是正整数',
    )
  }
  return {
    read: value['read'] === true,
    write: value['write'] === true,
    bitRead: value['bitRead'] === true,
    bitWrite: value['bitWrite'] === true,
    maxBytesPerRequest: maxBytes,
  }
}

/**
 * 一份声明（来自 `describeDriver()` 或库里的 JSON）→ 有界形状。
 *
 * 两个入口共用这一份：保存时从库的 `PlcDriverDescriptor` 进来，读侧从 JSON 进来。
 * 分开写两份的结果是「保存时接受、读回时报错」，而那条路径上没人能解释为什么。
 */
export function runtimeDescriptorOf(value: unknown): RuntimeDriverDescriptor {
  if (!isRecord(value)) {
    throw new RuntimeDescriptorError('descriptor', '驱动声明必须是对象')
  }
  const protocol = requireText(value['protocol'], 'protocol')
  const transportKind = requireText(value['transportKind'], 'transportKind')
  if (!(TRANSPORTS as readonly string[]).includes(transportKind)) {
    throw new RuntimeDescriptorError(
      'transportKind',
      `驱动声明字段 transportKind 必须是 ${TRANSPORTS.join(' / ')} 之一`,
    )
  }
  const defaultDataFormat = requireText(value['defaultDataFormat'], 'defaultDataFormat')
  if (!(DATA_FORMATS as readonly string[]).includes(defaultDataFormat)) {
    throw new RuntimeDescriptorError(
      'defaultDataFormat',
      `驱动声明字段 defaultDataFormat 必须是 ${DATA_FORMATS.join(' / ')} 之一`,
    )
  }
  const defaultPort = value['defaultPort']
  if (defaultPort !== undefined && (typeof defaultPort !== 'number' || !Number.isInteger(defaultPort))) {
    throw new RuntimeDescriptorError('defaultPort', '驱动声明字段 defaultPort 必须是整数')
  }
  const connectionParameters = requireArray(value['connectionParameters'], 'connectionParameters')
  const exclusions = requireArray(value['connectionParameterExclusions'], 'connectionParameterExclusions')
  return {
    protocol,
    transportKind: transportKind as RuntimeDriverDescriptor['transportKind'],
    ...(defaultPort === undefined ? {} : { defaultPort }),
    defaultDataFormat: defaultDataFormat as PlcDataFormat,
    capabilities: capabilitiesOf(value['capabilities']),
    // 元素形状由库的 `describeDriver()` 产出；这里只保证是数组。
    connectionParameters: connectionParameters as RuntimeDriverDescriptor['connectionParameters'],
    supportsAuth: value['supportsAuth'] === true,
    connectionHandshake: value['connectionHandshake'] === true,
    connectionParameterExclusions: exclusions as readonly string[],
  }
}

/** 库的声明 → 可落库形状（字段收窄一致，因此这里只是转交同一份校验）。 */
export function runtimeDescriptorOfLibrary(descriptor: PlcDriverDescriptor): RuntimeDriverDescriptor {
  return runtimeDescriptorOf(descriptor)
}

/** 序列化：键序稳定（同一份声明两次保存得到逐字节相同的文本，便于 diff 与哈希）。 */
export function serializeRuntimeDescriptor(descriptor: RuntimeDriverDescriptor): string {
  return JSON.stringify(descriptor)
}

/** 从库里的 TEXT 读回；JSON 坏了与形状坏了抛同一个类别，但消息指名是哪一步。 */
export function parseStoredDescriptor(text: string, protocol: string): RuntimeDriverDescriptor {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new RuntimeDescriptorError('descriptor', `iot_driver_source.descriptor 不是合法 JSON（${protocol}）：${message}`)
  }
  return runtimeDescriptorOf(parsed)
}

/** 能力投影：卡片的行直接读它，不要求页面知道 `RuntimeDriverDescriptor` 的嵌套。 */
export function capabilitiesVO(descriptor: PlcDriverDescriptor | RuntimeDriverDescriptor): RuntimeDriverCapabilities {
  return capabilitiesOf(descriptor.capabilities)
}

/** 声明 → 与 `PlcDriverDescriptor` 同形的对象（供 `driversOf()` 一类的库函数吃）。 */
export function libraryDescriptorOf(descriptor: RuntimeDriverDescriptor): PlcDriverDescriptor {
  return {
    ...descriptor,
    defaultDataFormat: descriptor.defaultDataFormat as PlcDataFormat,
    capabilities: capabilitiesVO(descriptor) satisfies PlcCapabilities,
    connectionParameters: descriptor.connectionParameters as PlcDriverDescriptor['connectionParameters'],
    connectionParameterExclusions: descriptor.connectionParameterExclusions,
  }
}
