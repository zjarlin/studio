import { Context, Service } from "@deepseek-ai/cordis"
import { z } from "zod"

import { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import {
  PlcConnectOptionsSchema,
  type PlcConnectOptions,
  type PlcConnectOptionsInput,
} from "../shared/schema.ts"
import { PlcConnectionImpl } from "./connection.ts"
import type { PlcConnection, PlcDriver } from "./contract.ts"
import { DriverRegistry } from "./registry.ts"
import { createTransport } from "./transport.ts"
import { BUILTIN_DRIVERS } from "./drivers/index.ts"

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
 * 典型用法：
 * ```ts
 * const plc = await ctx.plc.connect({ driver: "modbus-tcp", host: "10.0.0.5", tags: [...] })
 * const sample = await plc.read("line1.speed")
 * // sample.quality === "bad" 时看 sample.error.code，不要判 value 是否为空
 * ```
 */
export class Plc4x extends Service {
  static provide = "plc"
  static Config = Config

  readonly config: Plc4xConfig
  private readonly drivers = new DriverRegistry()
  private readonly connections = new Map<string, PlcConnection>()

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
      for (const connection of this.connections.values()) void connection.close()
      this.connections.clear()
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

  /** 已注册驱动的详细清单（含被遮蔽层数），排查「谁压了谁」。 */
  inspectDrivers(): Array<{ protocol: string; depth: number }> {
    return this.drivers.inspect()
  }

  /**
   * 建一条连接并完成握手。
   *
   * 建链失败**抛** `PlcError('CONNECT_FAILED')`：这是调用方配置错误或设备离线，
   * 应当在启动阶段暴露，而不是变成第一条样本的 `bad`。
   */
  async connect(options: PlcConnectOptionsInput): Promise<PlcConnection> {
    const parsed = PlcConnectOptionsSchema.parse(options)
    const driver = this.drivers.require(parsed.driver)
    const id = parsed.name ?? defaultConnectionId(parsed)
    const existing = this.connections.get(id)
    if (existing !== undefined) return existing
    const connection = this.build(parsed, driver, id)
    await connection.connect()
    this.connections.set(id, connection)
    return connection
  }

  /** 不建链、只装配：给「先登记、按需连」的场景（测试替身也走这条）。 */
  create(options: PlcConnectOptionsInput): PlcConnection {
    const parsed = PlcConnectOptionsSchema.parse(options)
    const driver = this.drivers.require(parsed.driver)
    const id = parsed.name ?? defaultConnectionId(parsed)
    const existing = this.connections.get(id)
    if (existing !== undefined) return existing
    const connection = this.build(parsed, driver, id)
    this.connections.set(id, connection)
    return connection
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

  private build(parsed: PlcConnectOptions, driver: PlcDriver, id: string): PlcConnection {
    const transport = createTransport({
      kind: driver.transportKind,
      log: (level, message, detail) => this.log(level, message, detail),
      timeoutMs: parsed.timeoutMs,
      connectTimeoutMs: parsed.connectTimeoutMs,
      ...(parsed.host === undefined ? {} : { host: parsed.host }),
      ...(parsed.port === undefined ? {} : { port: parsed.port }),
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

  private log(
    level: "debug" | "info" | "warn" | "error",
    message: string,
    detail?: Readonly<Record<string, unknown>>,
  ): void {
    // Cordis 的 logger 在 Service 上没有稳定契约，用 console 兜底；
    // 宿主需要接自己的日志时替换 `plc.onLog`。
    this.onLog(level, message, detail)
  }

  /** 宿主可替换的日志出口。默认写 console，`debug` 不输出。 */
  onLog: (
    level: "debug" | "info" | "warn" | "error",
    message: string,
    detail?: Readonly<Record<string, unknown>>,
  ) => void = (level, message, detail) => {
    if (level === "debug") return
    const suffix = detail === undefined ? "" : ` ${JSON.stringify(detail)}`
    if (level === "error") console.error(`[plc] ${message}${suffix}`)
    else if (level === "warn") console.warn(`[plc] ${message}${suffix}`)
    else console.log(`[plc] ${message}${suffix}`)
  }
}

function defaultConnectionId(options: PlcConnectOptions): string {
  if (options.serialPath !== undefined) return `serial://${options.serialPath}`
  return `${options.driver}://${options.host ?? "127.0.0.1"}:${options.port ?? 0}`
}

declare module "@deepseek-ai/cordis" {
  interface Context {
    plc: Plc4x
  }
}

export const name = "zjarlin/plc4x"
export const provide = "plc"

export function apply(ctx: Context, config: Plc4xConfig): void {
  ctx.plugin(Plc4x, config)
}

export default { name, provide, Config, apply }

export type {
  PlcCapabilities,
  PlcConnection,
  PlcConnectionState,
  PlcDriver,
  PlcSession,
  PlcTarget,
} from "./contract.ts"
export { PlcConnectionImpl } from "./connection.ts"
export { DriverRegistry } from "./registry.ts"
export { AsyncLock } from "./lock.ts"
export type { PlcTransport, PlcTransportKind, FrameParser } from "./transport.ts"
export { SerialTransport, TcpTransport, UdpTransport, createTransport } from "./transport.ts"
export { BUILTIN_DRIVERS } from "./drivers/index.ts"
export type { PlcTag } from "../shared/tag.ts"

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
