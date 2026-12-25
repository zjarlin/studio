import { PlcError } from "./errors.ts"
import { PLC_DATA_FORMATS, parsePlcDataFormat, type PlcDataFormat } from "./byte-order.ts"
import type { PlcTag } from "./tag.ts"

/**
 * PLC4X 风格的连接 URI：`<protocol>://<host>:<port>?<key>=<value>&…`
 *
 * ## 为什么必须是一个 URI，而不是一个扁平选项对象
 *
 * 十四个驱动共用三种传输（TCP / UDP / 串口），但**每个协议自己的连接参数并不相同**：
 * S7 要机架/槽位，MC 要网络号/PC 号/模块 IO/监视定时器，FINS 要源节点/目标节点/单元号，
 * GE 什么都不用。上一版的 `connect({ host, port, station, baudRate, dataBits, … })`
 * 把全部字段平铺在一处，于是：
 *
 * | 症状 | 根因 |
 * | --- | --- |
 * | 给 S7 传 `station` 不报错也不生效 | 字段在，但对这个协议无意义 |
 * | 参数拼错（`boud-rate`）静默落到默认值 | 没有「未知参数」这一档 |
 * | 加一个协议就要动公共 schema | 协议参数没有归属 |
 * | 只有 `iot-assembly` 认 PI C4X URL | URL 语义不在协议层 |
 *
 * 一个 URI 解决四件事：目标（authority）、传输（scheme 或驱动默认）、协议参数（query）、
 * 认证（query，见下）。未知参数**一律报错**，因为静默忽略等于把拼写错误变成现场故障。
 *
 * ## 与 Apache PLC4X 的对应关系
 *
 * | PLC4X | 本包 |
 * | --- | --- |
 * | `s7://10.0.0.5?remote-rack=0&remote-slot=1` | `siemens-s7-200smart://10.0.0.5:102?rack=0&slot=1&model=S1200` |
 * | `modbus-tcp://10.0.0.5:502?unit-identifier=1` | `modbus-tcp://10.0.0.5:502?unit-id=1` |
 * | `modbus-rtu:///dev/ttyUSB0?baud-rate=9600` | 同形 |
 *
 * 差异只有一处：**协议名是本包自己的**（`siemens-s7-200smart` 而不是 `s7`），因为驱动表以它为主键。
 * 但对齐社区写法：`s7:` / `modbus:` 这类别名在 {@link PROTOCOL_ALIASES} 里认。
 *
 * ## 认证：放在 query 里，但必须能被打码
 *
 * PLC4X 把凭据写进 query（`opcua://host?username=…&password=…`）。本包照做，
 * 同时提供 {@link redactPlcUri}：日志、错误详情、`GET /iot/driver-binding/page`
 * 的回显一律走它。**原文只允许落在加密列或进程内**，这一点由调用方保证，本层只提供工具。
 *
 * 目前 14 个内置协议都是无认证的现场总线，所以 `supportsAuth` 全为 `false`：
 * URI 里写了 `username` 会得到「该协议不接受认证参数」的明确报错，而不是被静默丢掉。
 * OPC UA / MQTT 接入时把它置 `true` 即可。
 */

/**
 * 协议参数取值类型。强度只到「能被 URL 文本表达」为止，不做业务校验。
 *
 * `data-format` 是唯一的「协议无关但取值固定」的一档：字节序有四种记法来源
 * （本包 ABCD 记法 / Kotlin 枚举 / 现场口语），换算只认 `parsePlcDataFormat` 一份。
 */
export type PlcParameterKind = "int" | "bool" | "string" | "enum" | "hex" | "data-format"

/** 一个连接参数（协议自带的那部分）的声明。 */
export interface PlcParameterSpec {
  /** 规范名（kebab-case）。URI 里优先用它，也用它做表单字段名。 */
  readonly name: string
  /** 别名：PLC4X / Kotlin / 存量连接串里的写法。解析时一并接受，格式化时只输出规范名。 */
  readonly aliases?: readonly string[]
  /** 中文标题，前端表单与接口文档直接取。 */
  readonly title: string
  readonly kind: PlcParameterKind
  /** 缺省值。`undefined` 表示「不给就走驱动内部的既有默认」。 */
  readonly default?: string | number | boolean
  readonly min?: number
  readonly max?: number
  /** `kind: "enum"` 的取值域。 */
  readonly values?: readonly string[]
  /** 必须给，缺了在解析期就报错（不要留到建链之后）。 */
  readonly required?: boolean
  /** 敏感值：日志/回显里打码。 */
  readonly secret?: boolean
  /**
   * 该参数在地址解析里的角色。
   *
   * 现在只有 `station`：Modbus 的 `unit-id`、三菱的 `station`、FINS 的目标节点号，
   * 在协议里是同一件事 —— 「这条连接默认打给哪一站」。声明出来之后，
   * 连接层从 `protocolParams` 里取它填 `PlcAddressDefaults.station`，
   * **不再**让每个驱动自己在 `connect()` 里再猜一遍。
   */
  readonly role?: "station"
  /**
   * 这一项描述的是**物理链路怎么接**（波特率 / 数据位 / 停止位 / 校验位），
   * 而不是链路上的行为（建链超时 / 往返超时 / 断链重连）。
   *
   * 界面据此把串口设备名与这四项放在同一格「串口链路」—— 它们回答的是同一个问题
   * 「这条线怎么接」；超时与重连留在「传输参数」块，与 TCP/UDP 连接的位置一致。
   * 若界面按 `transport === "serial"` 一刀切，串口连接会比 TCP 多占三格，
   * 而同一个「建链超时」在两种连接里位于两个不同的分组 —— 找一次就浪费一次时间。
   */
  readonly link?: boolean
  readonly description?: string
}

/** 一次 URI 解析的形状结果：还没按驱动校验。 */
export interface PlcUriShape {
  /** URI 原文，报错与回显都用它（不要重新拼）。 */
  readonly raw: string
  /** 规范化后的协议名（已解别名），如 `siemens-s7-200smart`。 */
  readonly protocol: string
  /**
   * 显式声明的传输：`tcp` / `udp` / `serial` / `cotp`（S7 的 ISO-on-TCP 写法）。
   *
   * **只有存量式（`s7:cotp://…`）才有值**；规范式（`siemens-s7-200smart://…`）里 scheme 就是
   * 协议名，传输由驱动自己的 `transportKind` 决定，这里给空串。
   * 把两者混成同一个字段，就会出现「`modbus-tcp://` 的传输是 `modbus-tcp`」这种
   * 自相矛盾的校验，进而把所有规范式 URI 判成配置错误。
   */
  readonly transport: string
  readonly host: string | undefined
  readonly port: number | undefined
  readonly serialPath: string | undefined
  /** query 原文，键已小写；同名多值只保留最后一个（与 URL 语义一致）。 */
  readonly params: ReadonlyMap<string, string>
}

/**
 * 协议名别名 → 规范名。
 *
 * 只收**能无损换算**的写法。S7 合并成一个驱动后，`s7` / `siemens-s7` /
 * `s7-1200` 等族名与机型名都落到 `siemens-s7-200smart`；机型不再是协议名的一部分，
 * 而是连接参数 `model`（缺省 S200Smart，旧的 siemens-s7 连接由迁移补 `model=S1200`）。
 */
export const PROTOCOL_ALIASES: Readonly<Record<string, string>> = {
  s7: "siemens-s7-200smart",
  siemens: "siemens-s7-200smart",
  "siemens-s7": "siemens-s7-200smart",
  "s7-1200": "siemens-s7-200smart",
  "s7-1500": "siemens-s7-200smart",
  "s7-300": "siemens-s7-200smart",
  "s7-400": "siemens-s7-200smart",
  "s7-200smart": "siemens-s7-200smart",
  "s7-200-smart": "siemens-s7-200smart",
  mc: "melsec-mc-tcp",
  melsec: "melsec-mc-tcp",
  "mc-tcp": "melsec-mc-tcp",
  "mc-udp": "melsec-mc-udp",
  fins: "omron-fins-tcp",
  omron: "omron-fins-tcp",
  "fins-tcp": "omron-fins-tcp",
  "fins-udp": "omron-fins-udp",
  modbus: "modbus-tcp",
  ge: "ge-srtp",
  srtp: "ge-srtp",
  // 表计协议的现场写法：`645`、`DL/T 645`、带年份、`188` 的几种常见拼法。
  "dlt-645": "dlt645",
  "dl-t-645": "dlt645",
  "dlt645-2007": "dlt645",
  "cjt-188": "cjt188",
  "cjt188-2018": "cjt188",
  panasonic: "mewtocol",
  "mewtocol-com": "mewtocol",
  matsushita: "mewtocol",
  "bacnet-ip": "bacnet",
  "bacnet/ip": "bacnet",
  toledo: "mtsics",
  "mt-sics": "mtsics",
  ab: "ab-eth",
  "ab-eip": "ab-eth",
  eip: "ab-eth",
  "ethernet-ip": "ab-eth",
  "ethernet/ip": "ab-eth",
  "ethernet-ip-cip": "ab-eth",
  cip: "ab-eth",
  logix: "ab-eth",
  focas: "fanuc",
  "fanuc-focas": "fanuc",
  // CAN 原始帧：现场常见写法是写 `can`（接网关/串口），传输段决定变体。
  canbus: "can-tcp",
  "can-bus": "can-tcp",
  // PLC4X 给 OPC UA 的规范 scheme 是 `opc.tcp://`（点号是 scheme 的一部分，合法）。
  // 本包现在没有 OPC UA 驱动（它在 `@zjarlin/opcua-ts` 里），但别名先收：
  // 否则将来 `plc.register(opcuaDriver)` 之后，社区写法 `opc.tcp://…` 仍然会被
  // 「URI 协议 opc.tcp 与驱动 opcua 不一致」拒掉。
  "opc.tcp": "opcua",
}

/**
 * 「协议族 + 传输段」→ 具体协议名（只认存量式的两段写法 `fins:udp://…`）。
 *
 * 协议族别名只能落到**一个**默认变体（`fins` → `omron-fins-tcp`），所以传输段必须
 * 参与选变体：`fins:udp://10.0.0.5:9600` 是 Kotlin 时期就存在的连接串写法，
 * 不查这张表就会命中 `parsePlcUri()` 的「URI 写的是 udp、驱动走 tcp」校验，
 * 症状是整条 UDP 连接在升级后建不起来，而报错指向「传输方式不一致」这种看得见却
 * 不知从何改的地方。
 *
 * 只覆盖**同一族里传输不同**的那几个族；其余协议族只有一种传输，
 * 写了传输段仍由同一处校验拦（`modbus-rtu:tcp://` 之类是真配错）。
 */
const TRANSPORT_QUALIFIED_PROTOCOLS: Readonly<Record<string, string>> = {
  "fins:udp": "omron-fins-udp",
  "omron:udp": "omron-fins-udp",
  "fins:tcp": "omron-fins-tcp",
  "omron:tcp": "omron-fins-tcp",
  "mc:udp": "melsec-mc-udp",
  "melsec:udp": "melsec-mc-udp",
  "mc:tcp": "melsec-mc-tcp",
  "melsec:tcp": "melsec-mc-tcp",
  "mc-ascii:udp": "melsec-mc-ascii-udp",
  "melsec-ascii:udp": "melsec-mc-ascii-udp",
  "mc-ascii:tcp": "melsec-mc-ascii-tcp",
  "melsec-ascii:tcp": "melsec-mc-ascii-tcp",
  "modbus:serial": "modbus-rtu",
  "modbus:tcp": "modbus-tcp",
  "modbus:udp": "modbus-udp",
  // 表计协议：`dlt645:tcp://…` 是平台目录里的存量写法（串口服务器透传），
  // `serial://` 表示直连 485。不查这张表会被「URI 写 tcp、驱动走 serial」拒掉。
  "dlt645:tcp": "dlt645-over-tcp",
  "dlt645:serial": "dlt645",
  "cjt188:tcp": "cjt188-over-tcp",
  "cjt188:serial": "cjt188",
  "can:tcp": "can-tcp",
  "can:udp": "can-udp",
  "can:serial": "can",
}

/**
 * 协议名归一：小写、去 `plc4x:` 前缀、下划线/空格转连字符、解别名。
 *
 * `driverId` 在本仓有四种写法（`plc4x:s7`、`MODBUS_TCP`、`modbus-tcp`、`s7`），
 * 全部收敛到这里 —— 上层不要再写第二份归一表。
 */
export function normalizeProtocolName(raw: string): string {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/^plc4x:/, "")
    .replace(/[\s_]+/g, "-")
  if (key.length === 0) return key
  return PROTOCOL_ALIASES[key] ?? key
}

/**
 * 协议名 + 传输 → 该传输下的变体（`dlt645` + `tcp` → `dlt645-over-tcp`）。
 *
 * `parsePlcUri()` 内部早就按这张表选变体，但**平台侧还有一条不经过 URI 的路径**：
 * 采集 worker 先 `resolvePlcDriver()` 拿到协议名去换算点位地址，再拿同一份协议名
 * 找驱动。若那里只按 `protocolCode` 归一（`dlt645`），就会拿到串口驱动，随后
 * `dlt645:tcp://…` 在 `parsePlcUri()` 里被「传输与驱动不一致」拒掉 —— 用户在页面上
 * 明明选的是串口服务器透传。
 *
 * 所以这张表的读取入口只留两个：`parsePlcUri()` 与本函数。平台不要自己判 `-over-tcp`。
 */
export function protocolAtTransport(protocol: string, transport?: string): string {
  const text = normalizeProtocolName(protocol)
  if (transport === undefined || transport === "") return text
  return transportQualifiedProtocol(text, transport) ?? text
}

/** 两个 scheme 都是「业务前缀」的写法，如 `s7:cotp://…`、`modbus-rtu:serial://…`。 */
const PREFIXED_SCHEME = /^([A-Za-z][\w.-]*):([a-z][\w+.-]*):\/\//

/**
 * URI → 形状（不含驱动校验）。
 *
 * 两种写法都收：
 * - 规范式：`siemens-s7-200smart://10.0.0.5:102?rack=0` —— scheme 即协议，传输由驱动决定；
 * - 存量式：`s7:cotp://10.0.0.5:102?…`、`modbus-rtu:serial:///dev/ttyUSB0` ——
 *   第一段是协议、第二段是传输。Kotlin 的 `DeviceConnection.connectionString`
 *   就是后者，数据库里存着这种值，不能拒。
 */
export function parsePlcUriShape(uri: string): PlcUriShape {
  const raw = uri.trim()
  if (raw.length === 0) {
    throw new PlcError({ code: "CONNECT_FAILED", message: "连接 URI 为空" })
  }

  // `plc4x:s7://…`：`plc4x:` 是**命名空间**而不是协议段（平台的 `driverId` 就长这样）。
  // 不先剥掉它，`PREFIXED_SCHEME` 会把 `plc4x` 当协议、`s7` 当传输，
  // 于是 `normalizeProtocolName()` 里那条去前缀规则永远走不到，报「未注册的 PLC 协议：plc4x」。
  const text = raw.replace(/^plc4x:/i, "")
  const prefixed = PREFIXED_SCHEME.exec(text)
  // 剥掉业务前缀后剩下的 `tcp://…` / `serial://…` 才是 URL；规范式则整体就是 URL。
  const urlText = prefixed === null ? text : text.slice(text.indexOf(":") + 1)
  const protocolText = prefixed === null ? schemeOf(urlText) : prefixed[1]!
  // 只认「协议:传输://」两段式里的第二段；规范式（scheme = 协议）没有显式传输。
  const transport = prefixed === null ? "" : prefixed[2]!.toLowerCase()

  let url: URL
  try {
    url = new URL(urlText)
  } catch {
    throw new PlcError({
      code: "CONNECT_FAILED",
      message: `连接 URI 不是合法的 URL：${redactPlcUri(raw)}`,
      detail: { uri: redactPlcUri(raw) },
    })
  }

  const protocol = transportQualifiedProtocol(protocolText, transport) ?? normalizeProtocolName(protocolText)
  const params = new Map<string, string>()
  for (const [key, value] of url.searchParams) params.set(key.toLowerCase(), value)

  // `new URL` 对 `modbus-rtu:///dev/ttyUSB0` 给空 host、pathname `/dev/ttyUSB0`；
  // 对 `[::1]` 会把方括号留在 hostname 里。
  const host = url.hostname.replace(/^\[/, "").replace(/\]$/, "")
  const path = decodeURIComponent(url.pathname)

  return {
    raw,
    protocol,
    transport,
    host: host === "" ? undefined : host,
    port: url.port === "" ? undefined : Number(url.port),
    // 串口路径只在没有 host 时取（`serial:///dev/ttyUSB0` 与 `modbus-rtu:///dev/ttyUSB0` 同形）。
    // Windows 的 `modbus-rtu://COM3` 在形状层面仍是 host —— 「host 能不能当串口」
    // 取决于驱动走不走串口，那是 `parsePlcUri()` 的事（见 `serialTargetOf()`）。
    serialPath: host === "" && path !== "" && path !== "/" ? path : undefined,
    params,
  }
}

/**
 * 串口设备名 → **serialport 真正想要的那个字符串**。
 *
 * 同一台设备有四种写法，`new URL` 的结果又各不相同：
 *
 * | 写法 | hostname | pathname | serialport 要 |
 * | --- | --- | --- | --- |
 * | `modbus-rtu:///dev/ttyUSB0` | 空 | `/dev/ttyUSB0` | `/dev/ttyUSB0` |
 * | `modbus-rtu://COM3` | `COM3` | 空 | `COM3` |
 * | `modbus-rtu:///COM3` | 空 | `/COM3` | `COM3` |
 *
 * 这里统一收敛，而不是留到 `SerialTransport` 打开端口才失败 —— 那里的报错是
 * 「打开失败：No such file or directory」，现场只会以为是驱动没装。
 */
function serialTargetOf(shape: PlcUriShape): string | undefined {
  if (shape.serialPath !== undefined) {
    const windows = /^\/(COM\d+)$/i.exec(shape.serialPath)
    return windows === null ? shape.serialPath : windows[1]!.toUpperCase()
  }
  // `modbus-rtu://COM3`：host 位写了 Windows 设备名。只认纯设备名，别的仍按「缺目标」报错。
  if (shape.port === undefined && shape.host !== undefined && /^COM\d+$/i.test(shape.host)) {
    return shape.host.toUpperCase()
  }
  return undefined
}

/** 只看「协议族 + 传输」这一对；表里没有就是 `undefined`（交给普通别名归一）。 */
function transportQualifiedProtocol(protocolText: string, transport: string): string | undefined {
  if (transport === "") return undefined
  const key = protocolText.trim().toLowerCase().replace(/^plc4x:/i, "")
  return TRANSPORT_QUALIFIED_PROTOCOLS[`${key}:${transport}`]
}

function schemeOf(urlText: string): string {
  const at = urlText.indexOf(":")
  return at <= 0 ? "" : urlText.slice(0, at).toLowerCase()
}

/** 敏感键的兜底清单：没有驱动上下文时（日志、通用回显）用它打码。 */
const SENSITIVE_KEY = /(pass(word|phrase)?|secret|token|credential|private[-_]?key|api[-_]?key)/i

/**
 * 把 URI 里的敏感值换成 `***`，其余原样保留（包括键序与编码）。
 *
 * 这是日志与 HTTP 回显的**唯一**入口：`PlcConnection.uri` 已经是打码后的值，
 * 调用方不需要（也不该）自己再处理一次。
 */
export function redactPlcUri(uri: string): string {
  const queryAt = uri.indexOf("?")
  if (queryAt < 0) return uri
  const head = uri.slice(0, queryAt)
  const query = uri.slice(queryAt + 1)
  const parts = query.split("&").map((part) => {
    const eq = part.indexOf("=")
    if (eq < 0) return part
    const key = part.slice(0, eq)
    if (!SENSITIVE_KEY.test(decodeURIComponent(key))) return part
    return `${key}=***`
  })
  return `${head}?${parts.join("&")}`
}

/**
 * 参数值 → 强类型。类型不符一律报错并点名参数与 URI 键。
 *
 * 不做「宽容解析」：`?rack=abc` 落到默认值 0 的症状是「连上了但读错区」，
 * 比一条明确的 400 难查一个数量级。
 */
export function coerceParameter(
  spec: PlcParameterSpec,
  raw: string,
  uri: string,
): string | number | boolean {
  const fail = (why: string): never => {
    throw new PlcError({
      code: "CONNECT_FAILED",
      message: `连接参数 ${spec.name}（${spec.title}）${why}：${redactPlcUri(uri)}`,
      detail: { parameter: spec.name, value: spec.secret === true ? "***" : raw },
    })
  }
  switch (spec.kind) {
    case "int": {
      const value = Number(raw)
      if (raw.trim() === "" || !Number.isInteger(value)) return fail("必须是整数")
      if (spec.min !== undefined && value < spec.min) return fail(`不能小于 ${spec.min}`)
      if (spec.max !== undefined && value > spec.max) return fail(`不能大于 ${spec.max}`)
      return value
    }
    case "hex": {
      const text = raw.trim().replace(/^0x/i, "")
      if (!/^[0-9a-f]+$/i.test(text)) return fail("必须是十六进制数")
      return Number.parseInt(text, 16)
    }
    case "bool": {
      const text = raw.trim().toLowerCase()
      if (["1", "true", "yes", "on"].includes(text)) return true
      if (["0", "false", "no", "off"].includes(text)) return false
      return fail("必须是 true/false")
    }
    case "enum": {
      const text = raw.trim()
      if (spec.values !== undefined && !spec.values.includes(text)) {
        return fail(`只能是 ${spec.values.join(" / ")}`)
      }
      return text
    }
    case "data-format": {
      const format = parsePlcDataFormat(raw)
      if (format === undefined) {
        return fail("只能是 ABCD / BADC / CDAB / DCBA（也接受 big-endian 等写法）")
      }
      return format
    }
    case "string":
      return raw
  }
}

/**
 * 传输层的通用参数，按 `transportKind` 生成。所有协议共享这一份。
 *
 * 串口多出四项接线参数（`link: true`）：界面把它们与设备名放在同一格。
 * 超时与重连对哪种传输都一样，标 `link` 会让界面在串口下把它们挪进「串口链路」，
 * 于是同一个参数在 TCP 与串口表单里位于两个不同分组。
 */
export function transportParametersOf(kind: "tcp" | "udp" | "serial"): readonly PlcParameterSpec[] {
  const timeouts: readonly PlcParameterSpec[] = [
    {
      name: "connect-timeout-ms",
      aliases: ["cotp.connect-timeout-ms", "connect-timeout"],
      title: "建链超时（毫秒）",
      kind: "int",
      min: 1,
      description: "TCP 握手 / 串口打开的最长等待。",
    },
    {
      name: "request-timeout-ms",
      aliases: ["timeout-ms", "timeout", "request-timeout"],
      title: "单次往返超时（毫秒）",
      kind: "int",
      min: 1,
      description: "一问一答的最长等待；超时返回 quality=bad 而不是抛错。",
    },
    {
      name: "reconnect",
      title: "断链后自动重连一次",
      kind: "bool",
      default: true,
    },
  ]
  if (kind === "serial") {
    return [
      {
        name: "baud-rate",
        aliases: ["serial.baud-rate"],
        title: "波特率",
        kind: "int",
        min: 1,
        default: 9600,
        link: true,
      },
      {
        name: "data-bits",
        aliases: ["serial.data-bits"],
        title: "数据位",
        kind: "enum",
        values: ["5", "6", "7", "8"],
        default: "8",
        link: true,
      },
      {
        name: "stop-bits",
        aliases: ["serial.stop-bits"],
        title: "停止位",
        kind: "enum",
        values: ["1", "2"],
        default: "1",
        link: true,
      },
      {
        name: "parity",
        aliases: ["serial.parity"],
        title: "校验位",
        kind: "enum",
        values: ["none", "even", "odd"],
        default: "none",
        link: true,
      },
      ...timeouts,
    ]
  }
  return timeouts
}

/**
 * 连接级通用参数（与协议、传输都无关，但影响所有点位的解释方式）。
 *
 * 只有两项，因为只有这两项是「一条连接一份」而不是「一个点位一份」：
 * - `zero-based`：地址文本是设备零基地址还是手册一基地址；
 * - `byte-order`：多字节值的默认字节序（点位自己写了 `format=` 时以点位为准）。
 *
 * 其余（站号、机架、节点号…）都是**协议自己的**，归 `driver.connectionParameters`。
 */
export const CONNECTION_PARAMETERS: readonly PlcParameterSpec[] = [
  {
    name: "zero-based",
    aliases: ["zero-based-addressing"],
    title: "地址零基",
    kind: "bool",
    default: true,
    description: "true = 地址文本就是设备地址；false = 按手册一基写法（40001 这类）。",
  },
  {
    name: "byte-order",
    aliases: ["format", "default-payload-byte-order"],
    title: "默认字节序",
    kind: "data-format",
    // `values` 只给**表单**用：`coerceParameter` 走 `data-format` 分支（还接受
    // `big-endian` 这类写法），不读 `values`。不给的话页面只能渲染一个自由文本框，
    // 而合法值只有四个 —— 现场把 `CDAB` 打成 `CDBA` 要到建链后才在解析器里报错。
    values: PLC_DATA_FORMATS,
    description: "ABCD / BADC / CDAB / DCBA；点位地址里的 format= 优先于它。",
  },
]

/**
 * 平台层的透传命名空间。
 *
 * 这些键**不属于任何协议**，但确实会出现在现场连接串里：`ssh.*` 是「经 SSH 隧道转发
 * 这条 TCP 连接」的参数（由宿主的传输包装消费，不是协议会话的事）。
 * 直接按「未知参数」拒掉会让已经存进数据库的连接在上线时全部失败。
 *
 * 规则刻意收得很紧：**只有列在这里的前缀**才透传，且键名必须带点号。
 * 因此 `boud-rate` 这类拼写错误照样报错 —— 透传不是「什么都收」。
 */
export const PASSTHROUGH_PREFIXES: readonly string[] = ["ssh."]

/** 认证参数。只在驱动声明 `supportsAuth` 时可写。 */
export const AUTH_PARAMETERS: readonly PlcParameterSpec[] = [
  {
    name: "username",
    aliases: ["user"],
    title: "用户名",
    kind: "string",
    description: "协议层认证。现场总线协议（Modbus / S7 / MC / FINS / SRTP）不需要。",
  },
  {
    name: "password",
    aliases: ["pass"],
    title: "口令",
    kind: "string",
    secret: true,
  },
  {
    name: "token",
    title: "访问令牌",
    kind: "string",
    secret: true,
  },
]

/** 一个 URI 解析出来、可以直接喂给驱动的全部内容。 */
export interface ParsedPlcUri {
  readonly protocol: string
  readonly host: string | undefined
  readonly port: number | undefined
  readonly serialPath: string | undefined
  /** 协议自己的参数：已按 {@link PlcParameterSpec} 强类型化。 */
  readonly protocolParams: Readonly<Record<string, string | number | boolean>>
  /**
   * 连接级默认站号：从声明了 `role: "station"` 的参数里取。
   *
   * 这一项**不参与** `protocolParams` 之外的再解析：Modbus 用它填 `PlcAddressDefaults.station`，
   * 三菱用它填帧头站号字节，FINS 用它填目标节点号的默认值。取不到就是 `undefined`，
   * 由驱动自己的既有默认接管（不要在这里编一个 1 出来）。
   */
  readonly station: number | undefined
  readonly auth: PlcUriAuth | undefined
  /** 与协议/传输无关但被识别过的通用项。 */
  readonly options: {
    readonly connectTimeoutMs: number | undefined
    readonly timeoutMs: number | undefined
    readonly reconnect: boolean | undefined
    readonly zeroBased: boolean | undefined
    readonly dataFormat: PlcDataFormat | undefined
    /** 串口参数。TCP/UDP 连接恒为 `undefined`。 */
    readonly serial: ParsedSerialSettings | undefined
  }
  /**
   * 平台层透传参数（见 {@link PASSTHROUGH_PREFIXES}），原样带出。
   *
   * 本层不认识它们，也不校验值：只保证「不因为它们的出现而拒绝整条连接」。
   * 消费者（宿主传输包装）自己取 `ssh.host` / `ssh.user` 一类。
   */
  readonly passthrough: Readonly<Record<string, string>>
  /**
   * 宽松模式下被跳过的未知键。
   *
   * 只在读**存量**连接串时出现（Kotlin 时期存进去的参数里，有一部分本包没有实现，
   * 例如 `avoid-byte-counts`）。严格模式下恒为空数组 —— 未知键直接报错。
   */
  readonly ignored: readonly string[]
  /** 打码后的 URI，用于日志/回显。 */
  readonly redacted: string
}

/**
 * 协议层认证。
 *
 * 三个字段都显式带 `undefined`：本包 tsconfig 没开 `exactOptionalPropertyTypes`，
 * 「可选属性」在赋值时要求类型完全一致，写成 `username?: string` 反而塞不进
 * `{ username?: string | undefined }`。这里让类型说真话，而不是在调用点做 cast。
 */
/**
 * 串口设置。
 *
 * 五个字段必须**一起**表达（`iot-convention` 的硬要求：只记波特率等于没记）：
 * 现场最常见的故障就是「波特率对了、校验位不对」，只回显一半会让人误判。
 */
export interface ParsedSerialSettings {
  readonly baudRate: number
  readonly dataBits: 5 | 6 | 7 | 8
  readonly stopBits: 1 | 2
  readonly parity: "none" | "even" | "odd"
}

export interface PlcUriAuth {
  readonly username: string | undefined
  readonly password: string | undefined
  readonly token: string | undefined
}

/**
 * 形状 + 驱动 → 可执行参数。
 *
 * **未知参数会报错**。这是本层最重要的行为：`?boud-rate=9600` 必须是一条错误，
 * 否则它会静默落到默认 9600，而现场真实设备是 19200 —— 表现为「通信超时」，
 * 排查方向会完全错。
 */
/**
 * 解析策略。
 *
 * - `strict`（默认）：未知参数报错。新建连接、界面校验、`connect(uri)` 都走这条。
 * - `collect`：未知参数收进 `ignored` 后继续。**只给读存量数据的适配层用**
 *   （数据库里已经写着 Kotlin 时期的连接串，硬拒会让整台设备采不到数）。
 *
 * 两条策略共用同一份参数声明与同一份强类型校验 —— 差别只有「未知键怎么办」。
 * 这样「宽松」不会退化成另一套解析语义。
 */
export interface PlcUriParseOptions {
  readonly unknown?: "strict" | "collect"
}

/**
 * `parsePlcUri()` 认的那种「驱动形状」。
 *
 * 刻意与 `PlcDriverDescriptor` **结构兼容**（多一个 `defaultDataFormat`，其余相同）：
 * 界面目录拿到的就是 `describeDriverRegistry()` 的产物，要能原样喂进这里做校验。
 * 所以可选键都写成 `?: T | undefined` —— 开了 `exactOptionalPropertyTypes` 之后，
 * `{ defaultPort?: number }` 与 `{ defaultPort?: number | undefined }` 是两个类型，
 * 而 `PlcDriverDescriptor` 用后者（`describeDriver()` 有条件展开，但类型上允许 undefined）。
 * 早先这里写前者，于是「把库的声明传给 parsePlcUri」在多包编译时全部红。
 */
export interface PlcDriverShape {
  readonly protocol: string
  readonly transportKind: "tcp" | "udp" | "serial"
  readonly defaultPort?: number | undefined
  readonly connectionParameters?: readonly PlcParameterSpec[] | undefined
  readonly supportsAuth?: boolean | undefined
  readonly defaultDataFormat?: PlcDataFormat | undefined
}

export function parsePlcUri(
  uri: string,
  driver: PlcDriverShape,
  options: PlcUriParseOptions = {},
): ParsedPlcUri {
  const shape = parsePlcUriShape(uri)
  if (shape.protocol !== driver.protocol) {
    throw new PlcError({
      code: "CONNECT_FAILED",
      message: `URI 协议 ${shape.protocol} 与驱动 ${driver.protocol} 不一致`,
      detail: { uriProtocol: shape.protocol, driver: driver.protocol },
    })
  }
  // 显式写了传输（`s7:cotp://`）就必须与驱动一致：`modbus-rtu:tcp://` 是配置错误。
  // `cotp` 是 S7 的 ISO-on-TCP 专名，对应驱动侧仍声明 `tcp`，所以单列一档。
  if (shape.transport !== "" && shape.transport !== "cotp" && shape.transport !== driver.transportKind) {
    throw new PlcError({
      code: "CONNECT_FAILED",
      message: `传输方式不一致：URI 写的是 ${shape.transport}，${driver.protocol} 走 ${driver.transportKind}`,
      detail: { uri: redactPlcUri(uri) },
    })
  }

  const specs: readonly PlcParameterSpec[] = [
    ...(driver.connectionParameters ?? []),
    ...CONNECTION_PARAMETERS,
    ...transportParametersOf(driver.transportKind),
    ...(driver.supportsAuth === true ? AUTH_PARAMETERS : []),
  ]
  const byKey = new Map<string, PlcParameterSpec>()
  for (const spec of specs) {
    byKey.set(spec.name, spec)
    for (const alias of spec.aliases ?? []) byKey.set(alias.toLowerCase(), spec)
  }
  // PLC4X 的连接串会把参数按协议/传输加前缀：`s7.remote-rack=0`、`modbus.unit-id=1`。
  // 精确名与别名都没命中时，剥掉第一个点号前的那段再找一次 —— 只接受已声明的参数，
  // 所以 `modbus.boud-rate` 依然会报未知参数，不会因为前缀被吞掉。
  const lookup = (key: string): PlcParameterSpec | undefined => {
    const exact = byKey.get(key)
    if (exact !== undefined) return exact
    const dot = key.indexOf(".")
    return dot < 0 ? undefined : byKey.get(key.slice(dot + 1))
  }

  const protocolParams: Record<string, string | number | boolean> = {}
  const values = new Map<PlcParameterSpec, string | number | boolean>()
  const auth: { username?: string; password?: string; token?: string } = {}
  const passthrough: Record<string, string> = {}
  const ignored: string[] = []
  let station: number | undefined

  for (const [key, value] of shape.params) {
    // 平台透传必须先于协议参数别名匹配：`ssh.user` 去掉点后的 `user` 可能恰好
    // 是认证别名，若先查驱动就会被误当成协议认证并从隧道参数中消失。
    if (isPassthrough(key)) {
      passthrough[key] = value
      continue
    }
    const spec = lookup(key)
    if (spec === undefined) {
      if (options.unknown === "collect") {
        ignored.push(key)
        continue
      }
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `未知连接参数 ${key}（${driver.protocol}）：${redactPlcUri(uri)}`,
        detail: {
          parameter: key,
          accepted: [...new Set(specs.map((item) => item.name))],
        },
      })
    }
    const coerced = coerceParameter(spec, value, uri)
    values.set(spec, coerced)
    if (spec.name === "username" || spec.name === "password" || spec.name === "token") {
      auth[spec.name] = String(coerced)
    }
  }

  assertTarget(shape, driver, uri)

  for (const spec of driver.connectionParameters ?? []) {
    const given = values.get(spec)
    if (given !== undefined) {
      protocolParams[spec.name] = given
      if (spec.role === "station" && typeof given === "number") station = given
    } else if (spec.required === true) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `缺少必填连接参数 ${spec.name}（${spec.title}）：${redactPlcUri(uri)}`,
        detail: { parameter: spec.name },
      })
    } else if (spec.default !== undefined) {
      protocolParams[spec.name] = spec.default
      if (spec.role === "station" && typeof spec.default === "number") station = spec.default
    }
  }

  // 串口驱动把「目标」收成设备名；网络驱动保持 host/port，`serialPath` 恒为 undefined
  // （否则 `modbus-tcp://COM3` 会同时有 host 和 serialPath，两条互斥的建链路径）。
  const serialPath = driver.transportKind === "serial" ? serialTargetOf(shape) : undefined
  const host = serialPath === undefined ? shape.host : undefined
  const port = serialPath === undefined ? (shape.port ?? driver.defaultPort) : undefined

  return {
    protocol: driver.protocol,
    host,
    port,
    serialPath,
    protocolParams,
    station,
    passthrough,
    ignored,
    auth:
      auth.username === undefined && auth.password === undefined && auth.token === undefined
        ? undefined
        : { username: auth.username, password: auth.password, token: auth.token },
    options: {
      connectTimeoutMs: intOf(values, byKey, "connect-timeout-ms"),
      timeoutMs: intOf(values, byKey, "request-timeout-ms"),
      reconnect: boolOf(values, byKey, "reconnect"),
      zeroBased: boolOf(values, byKey, "zero-based"),
      dataFormat: formatOf(values, byKey, "byte-order"),
      serial: driver.transportKind === "serial" ? serialOf(values, byKey) : undefined,
    },
    redacted: redactPlcUri(uri),
  }
}

function intOf(
  values: ReadonlyMap<PlcParameterSpec, string | number | boolean>,
  byKey: ReadonlyMap<string, PlcParameterSpec>,
  name: string,
): number | undefined {
  const spec = byKey.get(name)
  if (spec === undefined) return undefined
  const value = values.get(spec)
  return typeof value === "number" ? value : undefined
}

function boolOf(
  values: ReadonlyMap<PlcParameterSpec, string | number | boolean>,
  byKey: ReadonlyMap<string, PlcParameterSpec>,
  name: string,
): boolean | undefined {
  const spec = byKey.get(name)
  if (spec === undefined) return undefined
  const value = values.get(spec)
  return typeof value === "boolean" ? value : undefined
}

/**
 * 串口设置。声明里全部带 `default`，所以 `values` 一定齐；
 * 取不到就按 `serialDefaults` 兜底（宁可显式写 9600，而不是留 undefined 让串口层自己猜）。
 */
function serialOf(
  values: ReadonlyMap<PlcParameterSpec, string | number | boolean>,
  byKey: ReadonlyMap<string, PlcParameterSpec>,
): ParsedSerialSettings {
  const baud = intOf(values, byKey, "baud-rate") ?? 9600
  const dataBits = Number(intOf(values, byKey, "data-bits") ?? 8)
  const stopBits = Number(intOf(values, byKey, "stop-bits") ?? 1)
  const parity = stringOf(values, byKey, "parity") ?? "none"
  return {
    baudRate: baud,
    dataBits: dataBits === 5 || dataBits === 6 || dataBits === 7 ? dataBits : 8,
    stopBits: stopBits === 2 ? 2 : 1,
    parity: parity === "even" || parity === "odd" ? parity : "none",
  }
}

function stringOf(
  values: ReadonlyMap<PlcParameterSpec, string | number | boolean>,
  byKey: ReadonlyMap<string, PlcParameterSpec>,
  name: string,
): string | undefined {
  const spec = byKey.get(name)
  if (spec === undefined) return undefined
  const value = values.get(spec)
  return typeof value === "string" ? value : undefined
}

function formatOf(
  values: ReadonlyMap<PlcParameterSpec, string | number | boolean>,
  byKey: ReadonlyMap<string, PlcParameterSpec>,
  name: string,
): PlcDataFormat | undefined {
  const spec = byKey.get(name)
  if (spec === undefined) return undefined
  const value = values.get(spec)
  return typeof value === "string" ? parsePlcDataFormat(value) : undefined
}

/** 是否属于平台层透传命名空间（必须带点号，避免 `sshxxx` 被误放行）。 */
function isPassthrough(key: string): boolean {
  return PASSTHROUGH_PREFIXES.some((prefix) => key.startsWith(prefix) && key.length > prefix.length)
}

/**
 * 目标校验：TCP/UDP 要 host，串口要设备路径。
 *
 * 放在这里而不是交给 `createTransport`：在那儿报错时，调用方已经拿到了一个
 * 「看起来正常」的 ParsedPlcUri，错误会被记到建链阶段；配置错误应该在解析阶段暴露。
 */
function assertTarget(
  shape: PlcUriShape,
  driver: { readonly protocol: string; readonly transportKind: "tcp" | "udp" | "serial" },
  uri: string,
): void {
  if (driver.transportKind === "serial") {
    // 与 `serialTargetOf()` 同一判据：`//COM3` 与 `///COM3` 都算给出了设备，
    // 只有真没写（`modbus-rtu://h:502`、`modbus-rtu://`）才报错。
    if (serialTargetOf(shape) === undefined) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `串口协议 ${driver.protocol} 需要设备路径，例如 ${driver.protocol}:///dev/ttyUSB0 或 ${driver.protocol}://COM3：${redactPlcUri(uri)}`,
        detail: { protocol: driver.protocol, uri: redactPlcUri(uri) },
      })
    }
    return
  }
  if (shape.host === undefined) {
    throw new PlcError({
      code: "CONNECT_FAILED",
      message: `${driver.protocol} 需要目标主机，例如 ${driver.protocol}://10.0.0.5:502`,
      detail: { protocol: driver.protocol, uri: redactPlcUri(uri) },
    })
  }
}

/**
 * 校验一份「已经是对象」的协议参数（扁平入口用）。
 *
 * 为什么不能让扁平入口直接把它塞进会话：那样 `connect({ protocolParams: { rack: "abc" } })`
 * 会带着字符串进报文，在 `FrameBuilder.u8` 里静默变成 0 —— 正是 URI 层要消灭的故障。
 * 所以两条入口共用同一张参数表与同一份强类型转换，差别只在「参数从哪来」。
 */
export function validateProtocolParams(
  params: Readonly<Record<string, unknown>>,
  driver: {
    readonly protocol: string
    readonly transportKind: "tcp" | "udp" | "serial"
    readonly connectionParameters?: readonly PlcParameterSpec[]
    readonly supportsAuth?: boolean
  },
): Readonly<Record<string, string | number | boolean>> {
  const specs: readonly PlcParameterSpec[] = [
    ...(driver.connectionParameters ?? []),
    ...CONNECTION_PARAMETERS,
    ...transportParametersOf(driver.transportKind),
    ...(driver.supportsAuth === true ? AUTH_PARAMETERS : []),
  ]
  const byKey = new Map<string, PlcParameterSpec>()
  for (const spec of specs) {
    byKey.set(spec.name, spec)
    for (const alias of spec.aliases ?? []) byKey.set(alias.toLowerCase(), spec)
  }
  const out: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    const spec = byKey.get(key.toLowerCase())
    if (spec === undefined) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `未知连接参数 ${key}（${driver.protocol}）`,
        detail: { parameter: key, accepted: [...new Set(specs.map((item) => item.name))] },
      })
    }
    // 数字/布尔直接给的对象不重新走文本转换，但仍按同一份声明做范围校验。
    const text = String(value)
    out[spec.name] = coerceParameter(spec, text, `${driver.protocol}://<配置对象>`)
  }
  return out
}

/** 一个待格式化的连接（`formatPlcUri` 的入参形状，与 `PlcConnectOptions` 同构）。 */
export interface PlcUriInput {
  readonly driver: string
  readonly host?: string
  readonly port?: number
  readonly serialPath?: string
  readonly protocolParams?: Readonly<Record<string, string | number | boolean>>
  readonly auth?: PlcUriAuth
  readonly connectTimeoutMs?: number
  readonly timeoutMs?: number
  readonly reconnect?: boolean
  readonly zeroBased?: boolean
  readonly dataFormat?: PlcDataFormat
  /** 串口参数（仅串口连接有意义）。 */
  readonly baudRate?: number
  readonly dataBits?: 5 | 6 | 7 | 8
  readonly stopBits?: 1 | 2
  readonly parity?: "none" | "even" | "odd"
  /** 平台层透传参数（`ssh.*` 等），原样写回。 */
  readonly passthrough?: Readonly<Record<string, string>>
  /**
   * 协议自己的参数声明（`driver.connectionParameters`）。
   *
   * 只用于**序列化**：`kind: "hex"` 的参数必须写成 `0xff` 而不是 `255`，
   * 否则「本包格式化出来的串」被自己的解析器读回时是另一个数
   * （`parseInt("255", 16) === 597`），回显串与生效值悄悄分叉。
   * 不传就按十进制写 —— 向后兼容，但那样的串只对十进制参数可往返。
   */
  readonly specs?: readonly PlcParameterSpec[]
  readonly tags?: readonly PlcTag[]
}

/**
 * `host:port` 的 authority 段（IPv6 字面量补方括号）。
 *
 * 不复用这一步的后果是可测的：`modbus-tcp://::1:502` **不是**合法 URL，
 * `new URL` 直接抛，于是「回显的串能被自己读回来」这条不变量在双栈现场断掉，
 * 而错误信息是「连接 URI 不是合法的 URL」—— 看不出问题在多写/少写一对括号。
 */
export function authorityOf(host: string, port: number | undefined): string {
  const bracketed = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host
  return port === undefined ? bracketed : `${bracketed}:${port}`
}

/**
 * 参数 → URI。与 {@link parsePlcUri} 往返一致（`tags` 不进 URI —— 点表可能上千条，
 * 塞进 query 会撞 URL 长度上限，且点表是「表」不是「连接属性」）。
 */
export function formatPlcUri(input: PlcUriInput): string {
  const protocol = normalizeProtocolName(input.driver)
  const query = new URLSearchParams()

  const specs = input.specs ?? []
  for (const [key, value] of Object.entries(input.protocolParams ?? {})) {
    if (value === undefined) continue
    // 十六进制参数写成 `0xff`：`coerceParameter()` 对 `kind: "hex"` 按十六进制解析，
    // 写成十进制 `255` 会被读回 597 —— 回显串就成了另一台设备的配置。
    const hex = specs.find((spec) => spec.name === key)?.kind === "hex"
    query.set(key, hex && typeof value === "number" ? `0x${value.toString(16)}` : String(value))
  }
  if (input.baudRate !== undefined) query.set("baud-rate", String(input.baudRate))
  if (input.dataBits !== undefined) query.set("data-bits", String(input.dataBits))
  if (input.stopBits !== undefined) query.set("stop-bits", String(input.stopBits))
  if (input.parity !== undefined) query.set("parity", input.parity)
  if (input.zeroBased !== undefined) query.set("zero-based", String(input.zeroBased))
  if (input.dataFormat !== undefined) query.set("byte-order", input.dataFormat)
  if (input.connectTimeoutMs !== undefined) query.set("connect-timeout-ms", String(input.connectTimeoutMs))
  if (input.timeoutMs !== undefined) query.set("request-timeout-ms", String(input.timeoutMs))
  if (input.reconnect !== undefined) query.set("reconnect", String(input.reconnect))
  for (const [key, value] of Object.entries(input.auth ?? {})) {
    if (value !== undefined) query.set(key, value)
  }
  // 透传参数放最后：它们不属于协议，读写两侧键名完全一致，回写时不能丢。
  for (const [key, value] of Object.entries(input.passthrough ?? {})) {
    query.set(key, value)
  }

  const suffix = query.toString() === "" ? "" : `?${query.toString()}`
  if (input.serialPath !== undefined) {
    // 串口没有 authority：三斜杠。
    const path = input.serialPath.startsWith("/") ? input.serialPath : `/${input.serialPath}`
    return `${protocol}://${path}${suffix}`
  }
  return `${protocol}://${authorityOf(input.host ?? "", input.port)}${suffix}`
}
