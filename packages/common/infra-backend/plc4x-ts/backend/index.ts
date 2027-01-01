import { createHash } from "node:crypto"

import { Context, Service } from "@deepseek-ai/cordis"
import type { Context as CordisContextFile } from "../../../../../node_modules/@deepseek-ai/cordis/lib/types/context.ts"
import { z } from "zod"

import { PlcError, toPlcError } from "../shared/errors.ts"
import type { PlcHealth, PlcHealthStatus } from "../shared/health.ts"
import type { PlcTag } from "../shared/tag.ts"
import {
  PlcConnectOptionsSchema,
  type PlcConnectOptions,
  type PlcConnectOptionsInput,
} from "../shared/schema.ts"
import {
  formatPlcUri,
  parsePlcUri,
  parsePlcUriShape,
  redactPlcUri,
  validateProtocolParams,
  type ParsedPlcUri,
} from "../shared/uri.ts"
import { PlcConnectionImpl } from "./connection.ts"
import type { PlcClient, PlcConnection, PlcDriver, PlcDriverDescriptor } from "./contract.ts"
import type { DeviceAddressScanOptions, DeviceAddressScanResult } from "../shared/device/contract.ts"
import { openRegisteredPlcClient } from "./push-client.ts"
import type { PlcLogFields, PlcLogLevel, PlcLogger } from "./log.ts"
import { DriverRegistry, describeDriver } from "./registry.ts"
import { createTransport } from "./transport.ts"
import { parseSshTunnelOptions } from "./ssh-tunnel.ts"
import { listSerialPorts } from "./serial-ports.ts"
import type { SerialPortInfo } from "../shared/serial.ts"
import { BUILTIN_DRIVERS } from "./drivers/index.ts"

/** 第一次 `connect` 到对应 scheme 时再加载协议。寄存器连接不拉起 node-opcua。 */
const protocolLoaders = [
  {
    match: (uri: string) => /^opc\.tcp:\/\//i.test(uri) || /^opcua:tcp:\/\//i.test(uri),
    load: () => import("./opcua/plc-client.ts"),
  },
  {
    match: (uri: string) => /^mqtt:(tcp|ssl):\/\//i.test(uri) || /^mqtts?:\/\//i.test(uri),
    load: () => import("./mqtt/plc-client.ts"),
  },
  {
    match: (uri: string) => /^(?:iec-?60870-5-104|iec-?104|iec_60870_5_104)(?::tcp)?:\/\//i.test(uri),
    load: () => import("./iec104/plc-client.ts"),
  },
]

async function loadProtocolClient(uri: string): Promise<void> {
  for (const protocol of protocolLoaders) {
    if (!protocol.match(uri)) continue
    await protocol.load()
    return
  }
}

export const Config = z.object({
  /** 只注册这些协议名；空数组 = 全部内置。 */
  enabled: z.array(z.string()).default([]),
  /** 连接参数没写 `timeoutMs` 时的默认值。 */
  timeoutMs: z.number().int().positive().default(3_000),
})

export type Plc4xConfig = z.output<typeof Config>

/**
 * PLC 服务：驱动注册表 + 连接池。
 *
 * 一切都是插件的落地方式与 `packages/db` 一致：
 * - 驱动注册进**同名栈**（`register()` 返回退订函数，交给 `ctx.effect`）；
 * - 连接由服务建、由服务收，插件卸载时统一 `close()`，不会留下半开的 socket。
 *
 * 典型用法（**连接一律用 URI**，与 Apache PLC4X 同形）：
 * ```ts
 * const line = await ctx.plc.connect(
 *   "modbus-tcp://10.0.0.5:502?unit-id=1&byte-order=CDAB",
 *   [{ id: "line1.speed", address: "holding:0", dataType: "uint16", scale: 0.1 }],
 * )
 * const sample = await line.read("line1.speed")
 * // sample.quality === "bad" 时看 sample.error.code，不要判 value 是否为空
 * for await (const next of line.subscribe(["line1.speed"])) {
 *   console.log(next.value, next.quality)
 *   break
 * }
 * await line.close()
 * ```
 *
 * 扁平的 `connect({ driver, host, port, … })` 仍然接受，用于迁移期与一次性脚本；
 * 两条入口最后走同一个 `resolve()`，不存在两套语义。
 */
export class Plc4x extends Service {
  static provide = "plc"
  static Config = Config

  readonly config: Plc4xConfig
  private readonly drivers = new DriverRegistry()
  private readonly connections = new Map<string, PlcConnection>()
  /** `connect` 交出去的客户端。和 `create` 的连接池分开，避免关掉一条又把池里的复用出来。 */
  private readonly opened = new Set<PlcClient>()

  constructor(ctx: Context, config: Plc4xConfig) {
    super(ctx, "plc")
    this.config = config
    const enabled = config.enabled
    const builtins =
      enabled.length === 0
        ? BUILTIN_DRIVERS
        : BUILTIN_DRIVERS.filter((driver) => enabled.includes(driver.protocol))
    for (const driver of builtins) this.drivers.register(driver)

    ctx.effect(() => () => {
      const clients = [...this.connections.values(), ...this.opened]
      this.connections.clear()
      this.opened.clear()
      for (const client of clients) {
        client.close().catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          this.onLog("warn", `关闭连接失败：${message}`)
        })
      }
    })
  }

  /**
   * 注册驱动。返回退订函数，交给 `ctx.effect`。
   * 同名后注册者生效，卸载时只摘自己，自动回落到下一层。
   */
  register(driver: PlcDriver): () => void {
    return this.drivers.register(driver)
  }

  /** 当前生效的协议名。 */
  protocols(): string[] {
    return this.drivers.names()
  }

  /** 按协议取当前生效的驱动本体；未注册时 `undefined`（不抛）。 */
  driver(protocol: string): PlcDriver | undefined {
    return this.drivers.resolve(protocol)
  }

  /** 已注册驱动的详细清单（含被遮蔽层数），排查「谁压了谁」。 */
  inspectDrivers(): Array<{ protocol: string; depth: number }> {
    return this.drivers.inspect()
  }

  /**
   * 当前生效驱动的**可序列化**声明（界面目录、接口文档的唯一来源）。
   *
   * 界面那边不许再 `import { BUILTIN_DRIVERS }`：那是常量快照，会让
   * 「运行期 `register()` 的扩展驱动在协议下拉里选不到」，症状是「装好了但配不上」。
   */
  describeDrivers(): PlcDriverDescriptor[] {
    return this.drivers.effective().map(describeDriver)
  }

  /**
   * 列出本机串口，供界面选口。
   *
   * 与 {@link listSerialPorts} 同一实现：枚举走可选依赖 `serialport` 的
   * `SerialPort.list()`，没装时报 `UNSUPPORTED_OPERATION`（消息里给出安装命令）。
   */
  async listSerialPorts(): Promise<SerialPortInfo[]> {
    return await listSerialPorts()
  }

  /**
   * 按 URI（或扁平对象）**试连一次**，不登记进连接池。
   *
   * 与 `connect()` 的分工：`connect()` 是「我要长期用这条线」，失败就抛；
   * `probe()` 是「帮我验证这份配置能不能通」，失败不抛、返回三档状态。
   * 界面的「测试连接」按钮用它 —— 用户只是想知道填得对不对，
   * 不该因为一次失败就在注册表里留下一条半死的连接。
   *
   * 每次都会新建 transport 并在结束时关掉：不共享、不缓存，避免「测通了但用的是
   * 上一次的 socket」这种最坏的假阳性。
   */
  async probe(source: string | PlcConnectOptionsInput): Promise<PlcHealth> {
    const startedAt = Date.now()
    /**
     * 报告里的连接标识。
     *
     * 解析失败时拿不到 `resolved`，但界面仍然要显示「测的是哪一条」——
     * 用调用方给的原文（打码后）而不是空串，否则失败报告在列表里对不上行。
     */
    const label = (): { id: string; protocol: string; uri: string } => {
      if (typeof source !== "string") {
        return {
          id: source.name ?? `${source.driver}://`,
          protocol: source.driver,
          uri: redactPlcUri(`${source.driver}://${source.host ?? ""}`),
        }
      }
      let protocol = "";
      try {
        protocol = parsePlcUriShape(source).protocol;
      } catch {
        // 连形状都拆不开（不是合法 URL）：协议位留空，uri 仍是原文（已打码）。
      }
      return { id: redactPlcUri(source), protocol, uri: redactPlcUri(source) };
    }
    const fail = (error: unknown): PlcHealth => {
      const info = toPlcError(error, "CONNECT_FAILED")
      return {
        ...label(),
        status: "DOWN",
        message: `${info.code}：${info.message}`,
        durationMillis: Date.now() - startedAt,
        code: info.code,
        checkedAt: new Date().toISOString(),
      }
    }
    let resolved: ResolvedConnection
    try {
      resolved = this.resolve(source)
    } catch (error) {
      // 参数写错（`?boud-rate=`）同样是「这份配置不对」：界面的「测试连接」要把它
      // 显示成一条红色文案，不该抛成 500。
      return fail(error)
    }
    const connection = this.build(resolved)
    const health = (
      status: PlcHealthStatus,
      message: string,
      extra: Partial<PlcHealth> = {},
    ): PlcHealth => ({
      id: resolved.id,
      protocol: resolved.driver.protocol,
      uri: resolved.uri,
      status,
      message,
      durationMillis: Date.now() - startedAt,
      checkedAt: new Date().toISOString(),
      ...extra,
    })
    try {
      await connection.connect()
      // 与 `ping()` 同一判据：没有协议层握手的协议，`connect()` 成功只说明传输通了。
      if (resolved.driver.connectionHandshake !== true) {
        return health(
          "DEGRADED",
          `传输已连通，但 ${resolved.driver.protocol} 没有协议层握手：端口通不等于设备在应答，需要读一个点位才能确认`,
        )
      }
      return health("UP", "建链与协议握手通过")
    } catch (error) {
      const info = toPlcError(error, "CONNECT_FAILED")
      return health("DOWN", `${info.code}：${info.message}`, { code: info.code })
    } finally {
      // 无论成败都要关：`connect()` 失败时 transport 内部已经关过一次，
      // `close()` 是幂等的（状态机终态 + transport.close() 二次调用安全）。
      await connection.close()
    }
  }

  /**
   * 按**存量**连接串装配（宽容模式）。
   *
   * 数据库里存着迁移前写进去的连接串，里面有本包还没实现的参数
   * （`avoid-byte-counts`、`max-registers-per-request` 等）。严格入口会让这些
   * 老连接在升级后直接采不到数；这条入口把未知键收进 `ignored` 后继续，
   * 已识别的参数仍按同一份强类型规则校验。
   *
   * 新连接不要用它 —— 拼写错误只有严格模式才拦得住。
   */
  createFromConnectionString(
    connectionString: string,
    options: { readonly name?: string; readonly tags?: readonly PlcTag[] } = {},
  ): PlcConnection {
    const resolved = this.resolveUri(connectionString, options.tags, {
      name: options.name,
      unknown: "collect",
    })
    const existing = this.connections.get(resolved.id)
    if (existing !== undefined) return existing
    const connection = this.build(resolved)
    this.connections.set(resolved.id, connection)
    return connection
  }

  /**
   * 建一条调用方自己持有的客户端并连上。
   * 已登记的 MQTT / OPC UA / IEC 104 走它们的会话。其余走寄存器驱动。
   * 失败时关掉刚打开的连接，不放进池里。
   */
  async connect(source: string | PlcConnectOptionsInput, tags?: readonly PlcTag[]): Promise<PlcClient> {
    if (typeof source === "string") {
      await loadProtocolClient(source)
      const registered = openRegisteredPlcClient(source)
      if (registered !== undefined) {
        const client = await registered
        this.opened.add(client)
        return client
      }
    }
    const connection = this.build(this.resolve(source, tags))
    try {
      await connection.connect()
    } catch (error) {
      await connection.close()
      throw error
    }
    this.opened.add(connection)
    return connection
  }

  /** 自动寻址：只读探测一条连接或 URI；一次性连接用完即关。 */
  async scanAddresses(
    source: string | PlcConnectOptionsInput,
    options: DeviceAddressScanOptions = {},
  ): Promise<DeviceAddressScanResult> {
    const connection = typeof source === "string"
      ? this.createFromConnectionString(source)
      : this.create(source)
    try {
      return await connection.scanAddresses(options)
    } finally {
      if (typeof source === "string" || !this.connections.has(connection.id)) {
        await connection.close()
      }
    }
  }

  /** 不建链、只装配：给「先登记、按需连」的场景（测试替身也走这条）。 */
  create(
    source: string | PlcConnectOptionsInput,
    tags?: readonly PlcTag[],
  ): PlcConnection {
    const resolved = this.resolve(source, tags)
    const existing = this.connections.get(resolved.id)
    if (existing !== undefined) return existing
    const connection = this.build(resolved)
    this.connections.set(resolved.id, connection)
    return connection
  }

  /**
   * 两条入口（URI / 扁平对象）→ 同一个可执行形状。
   *
   * URI 是**规范入口**：`parsePlcUri()` 负责未知参数报错、类型强校验、认证打码。
   * 扁平对象先过 `PlcConnectOptionsSchema`（保持既有调用方语义），再补一份
   * `redacted` URI 用于日志 —— 两条路拿到的 `PlcConnection.uri` 形状一致。
   */
  private resolve(source: string | PlcConnectOptionsInput, tags?: readonly PlcTag[]): ResolvedConnection {
    if (typeof source === "string") return this.resolveUri(source, tags)
    const parsed = PlcConnectOptionsSchema.parse(source)
    if (tags !== undefined && tags.length > 0) parsed.tags.push(...tags)
    const driver = this.drivers.require(parsed.driver)
    // 认证与协议参数同一条纪律：驱动没声明 `supportsAuth` 就不接受，
    // 而不是收下后丢掉 —— 后者会让「我配了密码」变成一条无法验证的信念。
    if (parsed.auth !== undefined && driver.supportsAuth !== true) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `协议 ${driver.protocol} 不接受认证参数`,
        detail: { protocol: driver.protocol },
      })
    }
    const id = parsed.name ?? defaultConnectionId(parsed)
    // 扁平入口的 `station` 与 URI 的站号参数是同一件事：按驱动声明的
    // `role: "station"` 归一成规范名（`unit-id` / `station` / …），
    // 这样两条入口的交汇处只有一份参数表。
    const rawParams: Record<string, unknown> = { ...(parsed.protocolParams ?? {}) }
    if (parsed.station !== undefined) rawParams["station"] = parsed.station
    const protocolParams =
      Object.keys(rawParams).length === 0 ? undefined : validateProtocolParams(rawParams, driver)
    // `PlcUriAuth` 的三个键是「必填但可为 undefined」（tsconfig 没开
    // `exactOptionalPropertyTypes`），Zod 的输出是「可选」，两者不兼容。
    // 这里显式收敛，而不是放宽对外的 `PlcUriAuth` 契约。
    const auth =
      parsed.auth === undefined
        ? undefined
        : normalizeAuth(parsed.auth.username, parsed.auth.password, parsed.auth.token)
    // 回显串必须打码：扁平入口的 `protocolParams` 可能带驱动声明为 `secret` 的键
    // （未来的 `api-key` 之类），而 `PlcConnection.uri` 的契约是「日志/回显直接用它」。
    // 原文只留在 `options` 与容器内，不进这一个字段。
    const uri = redactPlcUri(formatPlcUri({
      driver: parsed.driver,
      ...(parsed.host === undefined ? {} : { host: parsed.host }),
      ...(parsed.port === undefined ? {} : { port: parsed.port }),
      ...(parsed.serialPath === undefined ? {} : { serialPath: parsed.serialPath }),
      ...(protocolParams === undefined ? {} : { protocolParams }),
      // 声明一并传进去：`kind: "hex"` 的参数要写成 `0xff`，否则回显串里的
      // `pc-no=255` 被 `parsePlcUri()` 读回 597（`parseInt("255", 16)`）。
      ...(driver.connectionParameters === undefined
        ? {}
        : { specs: driver.connectionParameters }),
      zeroBased: parsed.zeroBased,
      ...(parsed.dataFormat === undefined ? {} : { dataFormat: parsed.dataFormat }),
      connectTimeoutMs: parsed.connectTimeoutMs,
      timeoutMs: parsed.timeoutMs,
      reconnect: parsed.reconnect,
      ...(auth === undefined ? {} : { auth }),
    }))
    return { id, driver, options: parsed, uri, protocolParams, auth, passthrough: {} }
  }

  private resolveUri(
    uri: string,
    tags?: readonly PlcTag[],
    extra: {
      readonly name?: string | undefined
      readonly unknown?: "strict" | "collect" | undefined
    } = {},
  ): ResolvedConnection {
    // 用**形状**解析而不是只取 scheme：存量式的传输段会改变具体变体
    // （`fins:udp://…` → `omron-fins-udp`），只看第一段会查到 TCP 变体，
    // 然后在 `parsePlcUri()` 里报「URI 协议与驱动不一致」—— 报错是对的，
    // 但责任在查表这一步：用户写的是一条 UDP 连接。
    const shape = parsePlcUriShape(uri)
    const driver = this.drivers.require(shape.protocol)
    const parsed = parsePlcUri(
      uri,
      driver,
      extra.unknown === undefined ? {} : { unknown: extra.unknown },
    )
    const id = extra.name ?? defaultUriConnectionId(parsed)
    if (parsed.ignored.length > 0) {
      // 宽容模式跳过的键必须留痕：这些是「配了但没生效」的参数，
      // 正是迁移期最容易变成「读数不对但没人知道为什么」的源头。
      this.log("warn", `[${id}] 连接串里有本包未实现的参数，已忽略`, {
        ignored: [...parsed.ignored],
      })
    }
    const options = PlcConnectOptionsSchema.parse({
      name: id,
      driver: parsed.protocol,
      ...(parsed.serialPath === undefined
        ? { host: parsed.host, port: parsed.port }
        : { serialPath: parsed.serialPath }),
      ...(parsed.station === undefined ? {} : { station: parsed.station }),
      ...(parsed.options.zeroBased === undefined ? {} : { zeroBased: parsed.options.zeroBased }),
      ...(parsed.options.serial === undefined
        ? {}
        : {
            baudRate: parsed.options.serial.baudRate,
            dataBits: parsed.options.serial.dataBits,
            stopBits: parsed.options.serial.stopBits,
            parity: parsed.options.serial.parity,
          }),
      ...(parsed.options.dataFormat === undefined
        ? {}
        : { dataFormat: parsed.options.dataFormat }),
      ...(parsed.options.timeoutMs === undefined ? {} : { timeoutMs: parsed.options.timeoutMs }),
      ...(parsed.options.connectTimeoutMs === undefined
        ? {}
        : { connectTimeoutMs: parsed.options.connectTimeoutMs }),
      ...(parsed.options.reconnect === undefined
        ? {}
        : { reconnect: parsed.options.reconnect }),
      tags: [...(tags ?? [])],
    })
    return {
      id,
      driver,
      options,
      uri: parsed.redacted,
      protocolParams: parsed.protocolParams,
      auth: parsed.auth,
      passthrough: parsed.passthrough,
    }
  }

  get(id: string): PlcConnection | undefined {
    return this.connections.get(id)
  }

  list(): string[] {
    return [...this.connections.keys()].sort()
  }

  /** 关闭并摘除一条连接。 */
  async close(id: string): Promise<void> {
    const connection = this.connections.get(id)
    if (connection === undefined) return
    this.connections.delete(id)
    await connection.close()
  }

  /** 批量登记点位到已有连接。 */
  registerTags(id: string, tags: readonly PlcTag[]): void {
    const connection = this.connections.get(id)
    if (connection === undefined) {
      throw new PlcError({ code: "NOT_FOUND", message: `连接不存在：${id}`, detail: { id } })
    }
    connection.registerTags(tags)
  }

  private build(resolved: ResolvedConnection): PlcConnection {
    const { options: parsed, driver, id } = resolved
    const hasSshTunnel = Object.keys(resolved.passthrough).some((key) => key.startsWith("ssh."))
    if (hasSshTunnel && driver.transportKind !== "tcp") {
      throw new PlcError({ code: "CONNECT_FAILED", message: "SSH 隧道只能转发 TCP 连接" })
    }
    const sshTunnel = hasSshTunnel
      ? parseSshTunnelOptions(
          resolved.passthrough,
          parsed.connectTimeoutMs,
          parsed.host,
          parsed.port,
        )
      : undefined
    const transport = createTransport({
      kind: driver.transportKind,
      log: (level, message, detail) => this.log(level, message, detail),
      timeoutMs: parsed.timeoutMs,
      connectTimeoutMs: parsed.connectTimeoutMs,
      ...(parsed.host === undefined ? {} : { host: parsed.host }),
      ...(parsed.port === undefined ? {} : { port: parsed.port }),
      ...(sshTunnel === undefined ? {} : { sshTunnel }),
      ...(parsed.serialPath === undefined ? {} : { serialPath: parsed.serialPath }),
      baudRate: parsed.baudRate,
      dataBits: parsed.dataBits,
      stopBits: parsed.stopBits,
      parity: parsed.parity,
    })
    return new PlcConnectionImpl({
      id,
      driver,
      transport,
      uri: resolved.uri,
      ...(resolved.protocolParams === undefined ? {} : { protocolParams: resolved.protocolParams }),
      ...(resolved.auth === undefined ? {} : { auth: resolved.auth }),
      // `PlcConnectOptionsSchema` 的输出把每个可选键都摊成 `T | undefined`，
      // 而 `PlcTag`（对外契约）是可选的 `length?: number`。`exactOptionalPropertyTypes`
      // 下两者不兼容，所以过一道「去掉 undefined 键」的收敛，而不是放宽对外契约。
      tags: parsed.tags.map((tag) => compactTag(tag)),
      timeoutMs: parsed.timeoutMs,
      reconnect: parsed.reconnect,
      zeroBased: parsed.zeroBased,
      ...(parsed.dataFormat === undefined ? {} : { dataFormat: parsed.dataFormat }),
      ...(parsed.station === undefined ? {} : { station: parsed.station }),
      log: (level, message, detail) => this.log(level, message, detail),
    })
  }

  private log(level: PlcLogLevel, message: string, detail?: PlcLogFields): void {
    // Cordis 的 logger 在 Service 上没有稳定契约，用 console 兜底；
    // 宿主需要接自己的日志时替换 `plc.onLog`。
    this.onLog(level, message, detail)
  }

  /** 宿主可替换的日志出口。默认写 console，`debug` 不输出。 */
  onLog: PlcLogger = (level, message, detail) => {
    if (level === "debug") return
    const suffix = detail === undefined ? "" : ` ${JSON.stringify(detail)}`
    if (level === "error") console.error(`[plc] ${message}${suffix}`)
    else if (level === "warn") console.warn(`[plc] ${message}${suffix}`)
    else console.log(`[plc] ${message}${suffix}`)
  }
}

/** 两条入口归一之后、`build()` 需要的全部东西。 */
interface ResolvedConnection {
  readonly id: string
  readonly driver: PlcDriver
  readonly options: PlcConnectOptions
  /** 打码后的规范 URI。 */
  readonly uri: string
  readonly protocolParams: ParsedPlcUri["protocolParams"] | undefined
  /** 协议层认证原文（只进握手帧，不进日志）。 */
  readonly auth: ParsedPlcUri["auth"]
  /** URI 平台透传项；目前由 SSH 传输包装消费。 */
  readonly passthrough: ParsedPlcUri["passthrough"]
}

function defaultUriConnectionId(parsed: ParsedPlcUri): string {
  if (parsed.serialPath !== undefined) return `serial://${parsed.serialPath}`
  const target = `${parsed.protocol}://${parsed.host ?? "127.0.0.1"}:${parsed.port ?? 0}`
  const tunnel = Object.entries(parsed.passthrough)
    .filter(([key]) => key.startsWith("ssh."))
    .sort(([left], [right]) => left.localeCompare(right))
  if (tunnel.length === 0) return target
  // 同一设备直连与经不同跳板机必须落到不同连接；只放摘要，避免凭据出现在连接 id。
  const digest = createHash("sha256").update(JSON.stringify(tunnel)).digest("hex").slice(0, 12)
  return `${target}#ssh-${digest}`
}

/** 三个凭据键都为空时返回 `undefined`：空对象比「没有认证」更容易被误判成「配了认证」。 */
function normalizeAuth(
  username: string | undefined,
  password: string | undefined,
  token: string | undefined,
): ParsedPlcUri["auth"] {
  if (username === undefined && password === undefined && token === undefined) return undefined
  return { username, password, token }
}

function defaultConnectionId(options: PlcConnectOptions): string {
  if (options.serialPath !== undefined) return `serial://${options.serialPath}`
  return `${options.driver}://${options.host ?? "127.0.0.1"}:${options.port ?? 0}`
}

// Cordis 的 `exports` 没有这条子路径。`bundler` 解析不到包名，模块增强就挂不上。
// 相对路径指到声明文件后，`ctx.plc` 才会并进从包入口拿到的 `Context`。
declare module "../../../../../node_modules/@deepseek-ai/cordis/lib/types/context.ts" {
  interface Context {
    plc: Plc4x
  }
}

type PlcOnContext = Context["plc"] & CordisContextFile["plc"]

export const name = "zjarlin/plc4x"
export const provide = "plc"

export function apply(ctx: Context, config: Plc4xConfig): void {
  ctx.plugin(Plc4x, config)
}

export default { name, provide, Config, apply }

export type { DeviceAddressScanEntry, DeviceAddressScanOptions, DeviceAddressScanResult, DeviceAddressScanStatus, DeviceAddressScanner } from "../shared/device/contract.ts"
export type {
  PlcCapabilities,
  PlcClient,
  PlcConnection,
  PlcConnectionState,
  PlcDriver,
  PlcDriverDescriptor,
  PlcSession,
  PlcTarget,
  PlcWriteEntry,
} from "./contract.ts"
export { pushPlcClient, pushReading, registerPlcClient } from "./push-client.ts"
export type { PushReading } from "./push-client.ts"
export { PlcConnectionImpl } from "./connection.ts"
export { DriverRegistry, describeDriver, describeDriverRegistry } from "./registry.ts"
export {
  DriverSourceError,
  RUNTIME_DRIVER_TEMPLATE,
  loadDriverSource,
  validateDriverSource,
} from "./runtime/source-driver.ts"
export type {
  DriverSourceDiagnostic,
  LoadedPlcDriver,
  PlcDriverAuthorApi,
} from "./runtime/source-driver.ts"
export { AsyncLock } from "./lock.ts"
export type { PlcTransport, PlcTransportKind, FrameParser } from "./transport.ts"
export { SerialTransport, TcpTransport, UdpTransport, createTransport } from "./transport.ts"
export { listSerialPorts } from "./serial-ports.ts"
export type { SerialPortInfo } from "../shared/serial.ts"
export { BUILTIN_DRIVERS } from "./drivers/index.ts"
export type { PlcTag } from "../shared/tag.ts"
export type { PlcHealth, PlcHealthStatus } from "../shared/health.ts"
export type { PlcLogFields, PlcLogger, PlcLogLevel } from "./log.ts"

/**
 * Zod 输出 → 对外 `PlcTag`：把「值是 undefined 的可选键」删掉。
 *
 * 不是洁癖：`exactOptionalPropertyTypes: true` 下 `{ length: undefined }` 与
 * 「没有 `length` 键」是两个不同的类型，而 schema 输出恒带全部键。收敛放在
 * 这里一次，调用方与驱动都不用再各自处理。
 */
function compactTag(tag: PlcConnectOptions["tags"][number]): PlcTag {
  const { length, dataFormat, scale, bias, unit, stringReverse, access, description, metadata, ...rest } = tag
  return {
    ...rest,
    ...(length === undefined ? {} : { length }),
    ...(dataFormat === undefined ? {} : { dataFormat }),
    ...(scale === undefined ? {} : { scale }),
    ...(bias === undefined ? {} : { bias }),
    ...(unit === undefined ? {} : { unit }),
    ...(stringReverse === undefined ? {} : { stringReverse }),
    ...(access === undefined ? {} : { access }),
    ...(description === undefined ? {} : { description }),
    ...(metadata === undefined ? {} : { metadata }),
  }
}
