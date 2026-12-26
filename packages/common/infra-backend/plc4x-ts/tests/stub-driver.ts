import type { PlcAddress, PlcAddressDefaults } from "../shared/address.ts"
import { createAddress, invalidAddress } from "../shared/address.ts"
import type { PlcDataFormat } from "../shared/byte-order.ts"
import { PlcError } from "../shared/errors.ts"
import type {
  PlcAddressUnit,
  PlcCapabilities,
  PlcDriver,
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../backend/contract.ts"
import type { PlcDataType } from "../shared/types.ts"

/**
 * 连接层（`PlcConnectionImpl`）的测试替身。
 *
 * 只造「帧以外」的东西：地址解析、能力声明、会话读写。帧与字节序已在各驱动自己的
 * 用例里钉过，这里要验证的是连接层的语义 —— 状态机、分段推进、串行、校验、质量。
 */

/** 让出一轮微任务，使并发调用真的有机会重叠（否则“串行”断言会假绿）。 */
function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * 会话的「设备行为」，由测试持有、跨会话共享。
 *
 * 必须共享而不是挂在会话实例上：连接层是**惰性建链**的，测试在 `connect()` 之前
 * 就要能安排应答，否则每条用例都得先连一次才知道会话存在。
 */
export interface StubBehavior {
  /** 读应答的字节；默认全 0，长度按请求给。 */
  respond: (request: PlcReadRequest, index: number) => Uint8Array
  /** 下一次读直接抛这个错误，用来模拟设备/链路失败。 */
  failNextRead: PlcError | undefined
  /** 下一次写直接抛这个错误。 */
  failNextWrite: PlcError | undefined
}

export interface StubSessionOptions {
  /** 首次 `connect()` 要等这个 Promise 才返回，用于「建链期间被 close()」的竞态。 */
  readonly connectGate?: Promise<void>
  readonly behavior: StubBehavior
}

export class StubSession implements PlcSession {
  readonly reads: PlcReadRequest[] = []
  readonly writes: PlcWriteRequest[] = []
  /** 记录会话层收到的批量调用，用来验证连接层确实走了批量路径。 */
  readonly batchReads: PlcReadRequest[][] = []
  readonly batchWrites: PlcWriteRequest[][] = []
  connects = 0
  closes = 0
  inFlight = 0
  maxInFlight = 0
  private readonly gate: Promise<void> | undefined
  private readonly behavior: StubBehavior

  constructor(options: StubSessionOptions) {
    this.gate = options.connectGate
    this.behavior = options.behavior
  }

  async connect(): Promise<void> {
    this.connects += 1
    if (this.gate !== undefined && this.connects === 1) await this.gate
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    this.inFlight += 1
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight)
    this.reads.push(request)
    const index = this.reads.length - 1
    try {
      // 真正让出一次：没有通信锁时两条读会在这里重叠，maxInFlight 就能抓到。
      await tick()
      const failure = this.behavior.failNextRead
      if (failure !== undefined) {
        this.behavior.failNextRead = undefined
        throw failure
      }
      return this.behavior.respond(request, index)
    } finally {
      this.inFlight -= 1
    }
  }

  async write(request: PlcWriteRequest): Promise<void> {
    this.inFlight += 1
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight)
    this.writes.push(request)
    try {
      await tick()
      const failure = this.behavior.failNextWrite
      if (failure !== undefined) {
        this.behavior.failNextWrite = undefined
        throw failure
      }
    } finally {
      this.inFlight -= 1
    }
  }

  async readMany(requests: readonly PlcReadRequest[]): Promise<readonly (Uint8Array | PlcError)[]> {
    this.batchReads.push([...requests])
    const out: (Uint8Array | PlcError)[] = []
    for (const request of requests) {
      try {
        out.push(await this.read(request))
      } catch (error) {
        out.push(error instanceof PlcError ? error : new PlcError({
          code: "PROTOCOL_ERROR",
          message: error instanceof Error ? error.message : String(error),
        }))
      }
    }
    return out
  }

  async writeMany(requests: readonly PlcWriteRequest[]): Promise<void> {
    this.batchWrites.push([...requests])
    for (const request of requests) await this.write(request)
  }

  close(): void {
    this.closes += 1
  }
}

export interface StubDriverOptions {
  readonly protocol?: string
  /** 地址偏移单位，默认 `byte`。 */
  readonly unit?: PlcAddressUnit
  readonly maxBytesPerRequest?: number
  readonly defaultDataFormat?: PlcDataFormat
  readonly capabilities?: Partial<PlcCapabilities>
  readonly connectGate?: Promise<void>
  /** 不声明 `addressUnit`（验证连接层对「未声明」的兜底）。 */
  readonly omitAddressUnit?: boolean
}

export interface StubDriverBundle {
  readonly driver: PlcDriver
  /** 按创建顺序保存每条会话，断言 `connects` / `closes` 用。 */
  readonly sessions: StubSession[]
  /** 设备行为。建链前就能设置，这一点决定了用例不必先 connect 一次。 */
  readonly behavior: StubBehavior
}

/**
 * 造一个「只有地址语义、没有协议」的驱动。
 *
 * 地址写法固定为 `区名 + 十进制编号[.位号]`（`D100` / `D100.3`），与真实驱动同形，
 * 这样分段推进的断言读起来和现场点表一致。
 */
export function createStubDriver(options: StubDriverOptions = {}): StubDriverBundle {
  const sessions: StubSession[] = []
  const behavior: StubBehavior = {
    respond: (request) => new Uint8Array(request.bytes),
    failNextRead: undefined,
    failNextWrite: undefined,
  }
  const protocol = options.protocol ?? "stub"
  const capabilities: PlcCapabilities = {
    read: true,
    write: true,
    bitRead: true,
    bitWrite: true,
    maxBytesPerRequest: options.maxBytesPerRequest ?? 1024,
    ...options.capabilities,
  }
  const driver: PlcDriver = {
    protocol,
    transportKind: "tcp",
    defaultDataFormat: options.defaultDataFormat ?? "ABCD",
    capabilities,
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      const match = /^([A-Za-z])([0-9]+)(?:\.([0-9]+))?$/u.exec(raw.trim())
      if (match === null) throw invalidAddress(raw, "测试地址形如 D100 / D100.3")
      const bit = match[3] === undefined ? undefined : Number(match[3])
      return createAddress(
        {
          protocol,
          raw,
          area: (match[1] ?? "D").toUpperCase(),
          offset: Number(match[2]),
          zeroBased: true,
          ...(bit === undefined ? {} : { bit }),
        },
        defaults,
      )
    },
    byteWidth(type: PlcDataType): number {
      switch (type) {
        case "bool":
        case "byte":
        case "string":
        case "bytes":
          return 1
        case "int16":
        case "uint16":
          return 2
        case "int32":
        case "uint32":
        case "float":
          return 4
        case "int64":
        case "uint64":
        case "double":
          return 8
      }
    },
    ...(options.omitAddressUnit === true
      ? {}
      : {
          addressUnit: (): PlcAddressUnit => options.unit ?? "byte",
        }),
    createSession(context: PlcSessionContext): PlcSession {
      void context
      const session = new StubSession({
        behavior,
        ...(options.connectGate === undefined ? {} : { connectGate: options.connectGate }),
      })
      sessions.push(session)
      return session
    },
  }
  return { driver, sessions, behavior }
}
