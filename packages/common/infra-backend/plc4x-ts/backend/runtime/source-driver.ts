/**
 * 用户源码 → `PlcDriver` 的运行时装载。
 *
 * 这里只解决「一段已保存的 TS 源码怎样变成一个可注册驱动」，不负责版本、
 * 启用状态与持久化 —— 那些属于调用方。把边界定在这里的理由：
 * `DriverRegistry` 只认识 `PlcDriver`，它不该知道源码存在哪里；而 HTTP 目录
 * 与采集 worker 都必须从**同一份**加载结果出发，否则会出现「目录里有、采不到」
 * 或反过来。
 *
 * ## 源码格式
 *
 * 入口文件必须 `export default` 一个工厂函数。工厂收到的是**受控能力面**，
 * 不直接暴露 `process` / `Bun` / 任意 import：
 *
 * ```ts
 * export default function createDriver(plc) {
 *   return {
 *     protocol: 'demo-tcp',
 *     transportKind: 'tcp',
 *     defaultDataFormat: 'ABCD',
 *     capabilities: { read: true, write: false, bitRead: false, bitWrite: false, maxBytesPerRequest: 240 },
 *     connectionHandshake: false,
 *     parseAddress(raw, defaults) {
 *       return plc.address({ raw, offset: Number(raw) })
 *     },
 *     createSession(context) {
 *       return plc.session({
 *         connect: async () => {},
 *         read: async () => new Uint8Array(1),
 *         write: async () => {},
 *         close: () => {},
 *       })
 *     },
 *   }
 * }
 * ```
 *
 * 文档模板由接口 `GET /iot/driver/runtime/template` 给出，与这里的校验同源。
 *
 * ## 为什么用 `data:` URL 而不是 `new Function`
 *
 * Bun 的 `Bun.Transpiler` 负责去类型，产物仍是 ESM。用 `import()` 加载可以让
 * 它走运行时的模块缓存与顶层 `await` 语义；`new Function` 只能跑脚本体，
 * 作者写 `import` 时会得到一条难以理解的语法错。`data:` URL 的代价是源码
 * 会出现在 URL 里（只在本进程内存中，不落日志）；加载完成后不再被引用。
 *
 * ## 信任边界
 *
 * 这段代码**运行在采集 worker 的主进程里**，能访问到的全局对象与宿主相同。
 * 当前实现面向受信运维，启用动作需要 `iot:driver:manage` 权限并在界面二次确认。
 * 非受信作者必须换成受限 worker / isolate —— 那是另一个执行模型，不能靠这里的
 * 包装函数假装实现。
 */
import { createAddress } from "../../shared/address.ts"
import type { ConvertedPlcPoint, PlcAddressDirection } from "../../shared/plc4x-address.ts"
import { isPlcDataType } from "../../shared/types.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../shared/address.ts"
import type {
  PlcCapabilities,
  PlcDriver,
  PlcDriverDescriptor,
  PlcSession,
  PlcSessionContext,
} from "../contract.ts"
import type { PlcTransportKind } from "../transport.ts"
import { describeDriver } from "../registry.ts"
import { scalarByteWidth } from "../byte-transform.ts"

/** 一次加载的结果：驱动本体 + 从声明派生的可序列化描述。 */
export interface LoadedPlcDriver {
  readonly driver: PlcDriver
  readonly descriptor: PlcDriverDescriptor
}

/** 加载失败的原因分类，界面据此决定「改源码」还是「改声明」。 */
export interface DriverSourceDiagnostic {
  readonly code:
    | "SYNTAX"
    | "NO_DEFAULT_EXPORT"
    | "FACTORY_THREW"
    | "INVALID_DRIVER"
    | "DUPLICATE_PROTOCOL"
  readonly message: string
  /** 语法错时的 1 起行号；其余情况省略。 */
  readonly line?: number | undefined
}

export class DriverSourceError extends Error {
  readonly code: DriverSourceDiagnostic["code"]
  readonly line: number | undefined

  constructor(diagnostic: DriverSourceDiagnostic) {
    super(diagnostic.message)
    this.name = "DriverSourceError"
    this.code = diagnostic.code
    this.line = diagnostic.line
  }
}

/**
 * 作者可见的能力面。
 *
 * 只给「建地址」与「建会话」两件事：作者不需要、也不应该拿到宿主的日志器、
 * 环境变量或文件系统。`address()` 直接复用库的 `createAddress()`，因此
 * 默认值补全、整数校验与错误码与内置驱动完全一致。
 *
 * `session()` 是恒等函数，存在的唯一目的是给编辑器一个类型锚点：
 * 返回对象仍会经过结构校验，作者写错字段名会在这里被拒绝。
 */
export interface PlcDriverAuthorApi {
  readonly address: (input: {
    readonly protocol?: string
    readonly raw: string
    readonly offset: number
    readonly area?: string
    readonly db?: number
    readonly station?: number
    readonly bit?: number
    readonly zeroBased?: boolean
    readonly options?: Readonly<Record<string, string | number>>
  }, defaults?: PlcAddressDefaults) => PlcAddress
  readonly session: (session: PlcSession) => PlcSession
  readonly point: (point: ConvertedPlcPoint) => ConvertedPlcPoint
}

/** 受限能力面的唯一实现；加载时作为工厂的第一个参数传入。 */
const AUTHOR_API: PlcDriverAuthorApi = {
  address: (input, defaults) => createAddress({ protocol: "", ...input }, defaults),
  session: (session) => session,
  point: (point) => point,
}

const TRANSPORT_KINDS: readonly PlcTransportKind[] = ["tcp", "udp", "serial"]
const DATA_FORMATS = ["ABCD", "CDAB", "BADC", "DCBA"] as const
const ADDRESS_UNITS = ["byte", "word", "bit"] as const

/** 源码驱动的平台地址换算结果必须能直接喂给连接层。 */
function convertedPointOf(value: unknown, protocol: string): ConvertedPlcPoint {
  if (!isRecord(value)) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动 convertAddress 必须返回 { address, dataType, length, dataFormat? }",
    })
  }
  const address = requireText(value["address"], "convertAddress.address")
  const dataType = value["dataType"]
  if (typeof dataType !== "string" || !isPlcDataType(dataType)) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动 convertAddress.dataType 必须是 plc4x-ts 支持的数据类型",
    })
  }
  const length = value["length"]
  if (typeof length !== "number" || !Number.isInteger(length) || length <= 0) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动 convertAddress.length 必须是正整数",
    })
  }
  const dataFormat = value["dataFormat"]
  if (dataFormat !== undefined && (typeof dataFormat !== "string" || !(DATA_FORMATS as readonly string[]).includes(dataFormat))) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: `驱动 convertAddress.dataFormat 必须是 ${DATA_FORMATS.join(" / ")} 之一`,
    })
  }
  return {
    address,
    dataType,
    length,
    ...(dataFormat === undefined ? {} : { dataFormat: dataFormat as NonNullable<ConvertedPlcPoint["dataFormat"]> }),
  }
}

/** 编译 TS 源码为 ESM。语法错带上行号，作者能直接对着 Monaco 改。 */
function transpile(source: string, filename: string): string {
  try {
    return new Bun.Transpiler({ loader: "ts" }).transformSync(source)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // Bun 的错误文本不保证带文件名；有 `:line:col:` 就取行号，抓不到时整段原样带回。
    const match = /(?:^|[\\s(])(\d+):\d+(?::|\s)/u.exec(message)
    throw new DriverSourceError({
      code: "SYNTAX",
      message: `驱动源码编译失败：${message}`,
      ...(match === null ? {} : { line: Number(match[1]) }),
    })
  }
}

/** 动态 import 一个 `data:` URL；失败统一转成 `FACTORY_THREW`。 */
async function importModule(compiled: string): Promise<Record<string, unknown>> {
  const url = `data:text/javascript;base64,${Buffer.from(compiled, "utf8").toString("base64")}`
  try {
    return (await import(url)) as Record<string, unknown>
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new DriverSourceError({ code: "FACTORY_THREW", message: `驱动模块求值失败：${message}` })
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: `驱动声明字段 ${field} 必须是非空字符串`,
    })
  }
  return value.trim()
}

function requireFunction<T>(value: unknown, field: string): T {
  if (typeof value !== "function") {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: `驱动声明字段 ${field} 必须是函数`,
    })
  }
  return value as T
}

function capabilitiesOf(value: unknown): PlcCapabilities {
  if (!isRecord(value)) {
    throw new DriverSourceError({ code: "INVALID_DRIVER", message: "驱动声明字段 capabilities 必须是对象" })
  }
  const maxBytes = value["maxBytesPerRequest"]
  if (typeof maxBytes !== "number" || !Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动声明字段 capabilities.maxBytesPerRequest 必须是正整数",
    })
  }
  return {
    read: value["read"] === true,
    write: value["write"] === true,
    bitRead: value["bitRead"] === true,
    bitWrite: value["bitWrite"] === true,
    maxBytesPerRequest: maxBytes,
  }
}

/**
 * 对工厂返回值做结构校验，再收窄成 `PlcDriver`。
 *
 * 为什么在**激活时**做而不是只信 TypeScript：源码是存库的，类型注解在
 * `transpileSync` 之后已经消失。作者把 `transportKind` 写成 `"TCP"` 时，
 * 类型检查只在编辑器里红，服务端会照样落库；采集时才在 `createTransport()`
 * 里抛一个与源码无关的错误。这里把问题挡在保存/激活那一刻。
 */
function driverOf(value: unknown): PlcDriver {
  if (!isRecord(value)) {
    throw new DriverSourceError({ code: "INVALID_DRIVER", message: "驱动工厂必须返回对象" })
  }
  const protocol = requireText(value["protocol"], "protocol")
  const transportKind = value["transportKind"]
  if (typeof transportKind !== "string" || !(TRANSPORT_KINDS as readonly string[]).includes(transportKind)) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: `驱动声明字段 transportKind 必须是 ${TRANSPORT_KINDS.join(" / ")} 之一`,
    })
  }
  const defaultDataFormat = value["defaultDataFormat"]
  if (typeof defaultDataFormat !== "string" || !(DATA_FORMATS as readonly string[]).includes(defaultDataFormat)) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: `驱动声明字段 defaultDataFormat 必须是 ${DATA_FORMATS.join(" / ")} 之一`,
    })
  }
  const parseAddress = requireFunction<(raw: string, defaults?: PlcAddressDefaults) => PlcAddress>(
    value["parseAddress"],
    "parseAddress",
  )
  const createSession = requireFunction<(context: PlcSessionContext) => PlcSession>(
    value["createSession"],
    "createSession",
  )
  const convertAddress = value["convertAddress"]
  if (convertAddress !== undefined && typeof convertAddress !== "function") {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动声明字段 convertAddress 必须是函数",
    })
  }
  const byteWidth = value["byteWidth"]
  if (byteWidth !== undefined && typeof byteWidth !== "function") {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动声明字段 byteWidth 必须是函数",
    })
  }
  const addressUnit = value["addressUnit"]
  if (addressUnit !== undefined && typeof addressUnit !== "function") {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动声明字段 addressUnit 必须是函数",
    })
  }
  const defaultPort = value["defaultPort"]
  if (defaultPort !== undefined && (typeof defaultPort !== "number" || !Number.isInteger(defaultPort))) {
    throw new DriverSourceError({ code: "INVALID_DRIVER", message: "驱动声明字段 defaultPort 必须是整数" })
  }
  const connectionParameters = value["connectionParameters"]
  if (connectionParameters !== undefined && !Array.isArray(connectionParameters)) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动声明字段 connectionParameters 必须是数组",
    })
  }
  const exclusions = value["connectionParameterExclusions"]
  if (exclusions !== undefined && !Array.isArray(exclusions)) {
    throw new DriverSourceError({
      code: "INVALID_DRIVER",
      message: "驱动声明字段 connectionParameterExclusions 必须是数组",
    })
  }
  return {
    protocol,
    transportKind: transportKind as PlcTransportKind,
    ...(defaultPort === undefined ? {} : { defaultPort }),
    defaultDataFormat: defaultDataFormat as PlcDriver["defaultDataFormat"],
    capabilities: capabilitiesOf(value["capabilities"]),
    ...(connectionParameters === undefined
      ? {}
      : { connectionParameters: connectionParameters as NonNullable<PlcDriver["connectionParameters"]> }),
    ...(exclusions === undefined
      ? {}
      : { connectionParameterExclusions: exclusions as readonly string[] }),
    supportsAuth: value["supportsAuth"] === true,
    connectionHandshake: value["connectionHandshake"] === true,
    parseAddress: (raw, defaults) => {
      const converted = parseAddress(raw, defaults)
      if (!isRecord(converted) || typeof converted["offset"] !== "number") {
        throw new DriverSourceError({
          code: "INVALID_DRIVER",
          message: "驱动 parseAddress 必须返回 plc.address(...) 的结果",
        })
      }
      return converted.protocol === protocol ? converted : { ...converted, protocol }
    },
    byteWidth: typeof byteWidth === "function"
      ? (type) => {
          const width = (byteWidth as (value: unknown) => unknown)(type)
          if (typeof width !== "number" || !Number.isInteger(width) || width <= 0) {
            throw new DriverSourceError({
              code: "INVALID_DRIVER",
              message: `驱动 byteWidth(${type}) 必须返回正整数`,
            })
          }
          return width
        }
      : scalarByteWidth,
    ...(typeof addressUnit === "function"
      ? {
          addressUnit: (address, bit) => {
            const unit = (addressUnit as (value: unknown, bitValue: boolean) => unknown)(address, bit)
            if (typeof unit !== "string" || !(ADDRESS_UNITS as readonly string[]).includes(unit)) {
              throw new DriverSourceError({
                code: "INVALID_DRIVER",
                message: `驱动 addressUnit 必须返回 ${ADDRESS_UNITS.join(" / ")} 之一`,
              })
            }
            return unit as NonNullable<ReturnType<NonNullable<PlcDriver["addressUnit"]>>>
          },
        }
      : {}),
    ...(typeof convertAddress === "function"
      ? {
          convertAddress: (raw, direction) =>
            convertedPointOf(
              (convertAddress as (value: string, dir: PlcAddressDirection) => unknown)(raw, direction),
              protocol,
            ),
        }
      : {}),
    createSession: (context) => {
      const session = createSession(context)
      if (!isRecord(session)) {
        throw new DriverSourceError({
          code: "INVALID_DRIVER",
          message: "驱动 createSession 必须返回 plc.session(...) 的结果",
        })
      }
      for (const method of ["connect", "read", "write", "close"] as const) {
        if (typeof session[method] !== "function") {
          throw new DriverSourceError({
            code: "INVALID_DRIVER",
            message: `驱动 createSession 返回的会话缺少 ${method}()`,
          })
        }
      }
      return session as unknown as PlcSession
    },
  }
}

/**
 * 加载一段驱动源码。
 *
 * `filename` 只用于错误信息与后续的源码映射，不参与模块解析。
 * 工厂可以返回 Promise：作者需要 `await import()` 之外的异步准备时不必绕路。
 */
export async function loadDriverSource(
  source: string,
  options: { readonly filename?: string } = {},
): Promise<LoadedPlcDriver> {
  const filename = options.filename ?? "runtime-driver.ts"
  const text = source.trim()
  if (text.length === 0) {
    throw new DriverSourceError({ code: "SYNTAX", message: "驱动源码不能为空" })
  }
  const module = await importModule(transpile(text, filename))
  const factory = module["default"]
  if (typeof factory !== "function") {
    throw new DriverSourceError({
      code: "NO_DEFAULT_EXPORT",
      message: "驱动源码必须 `export default` 一个工厂函数",
    })
  }
  let produced: unknown
  try {
    produced = await (factory as (api: PlcDriverAuthorApi) => unknown)(AUTHOR_API)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new DriverSourceError({ code: "FACTORY_THREW", message: `驱动工厂执行失败：${message}` })
  }
  const driver = driverOf(produced)
  return { driver, descriptor: describeDriver(driver) }
}

/**
 * 校验一段源码能否生成驱动，并返回声明。
 *
 * 与 {@link loadDriverSource} 共用同一条加载路径：保存草稿时也真的执行工厂，
 * 这样「语法通过、运行期立刻抛」的源码不会等到激活才暴露。执行发生在 HTTP
 * 进程里，只做构造（不建 socket）；有副作用的工厂是作者违反约定，不能靠这里兜。
 */
export async function validateDriverSource(source: string): Promise<PlcDriverDescriptor> {
  return (await loadDriverSource(source)).descriptor
}

/**
 * 一段可直接运行的模板源码。
 *
 * 用模板字符串而不是把示例放在前端：示例必须与 `PlcDriverAuthorApi` 和
 * `driverOf()` 的字段校验同步演进，放在库里就不会出现「界面给的示例本身编译不过」。
 */
export const RUNTIME_DRIVER_TEMPLATE = `/**
 * 最小 PLC 驱动模板。保存时会在服务端编译并执行工厂，未通过校验不能激活。
 *
 * 注意：运行环境是采集 worker 的主进程，能访问宿主全局对象。只安装你信任的源码。
 */
export default function createDriver(plc) {
  return {
    protocol: 'example-line',
    transportKind: 'tcp',
    defaultPort: 9000,
    defaultDataFormat: 'ABCD',
    capabilities: {
      read: true,
      write: false,
      bitRead: false,
      bitWrite: false,
      maxBytesPerRequest: 240,
    },
    connectionHandshake: false,
    supportsAuth: false,

    parseAddress(raw, defaults) {
      const offset = Number.parseInt(raw, 10)
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new Error('地址必须是零基非负整数：' + raw)
      }
      return plc.address({ raw, offset, zeroBased: true }, defaults)
    },

    // 平台点位的文本地址由作者定义。缺少它时采集链无法从「40001」这类
    // 平台语法得到驱动地址与数据类型，会在每一轮采集里报换算未实现。
    convertAddress(raw, direction) {
      const offset = Number.parseInt(raw, 10)
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new Error('地址必须是零基非负整数：' + raw)
      }
      return plc.point({
        address: raw,
        dataType: direction === 'write' ? 'uint16' : 'uint16',
        length: 1,
      })
    },

    createSession(context) {
      return plc.session({
        async connect() {
          await context.transport.open()
        },
        async read(request) {
          // 占位实现：按 request.address / request.bytes 组帧后走 transport.transact()。
          return new Uint8Array(request.bytes)
        },
        async write() {
          throw new Error('模板驱动未实现写入')
        },
        close() {
          context.transport.close()
        },
      })
    },
  }
}
`
