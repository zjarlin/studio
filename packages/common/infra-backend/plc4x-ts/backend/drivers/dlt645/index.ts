import { scalarByteWidth } from "../../byte-transform.ts"
import { PlcError } from "../../../shared/errors.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type { PlcCapabilities, PlcDriver, PlcSession, PlcSessionContext } from "../../contract.ts"
import type { PlcTransportKind } from "../../transport.ts"
import type { PlcParameterSpec } from "../../../shared/uri.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseDlt645Address } from "./address.ts"
import { assertControlLayout, Dlt645Session } from "./session.ts"
import { DLT645_CONTROL } from "./framing.ts"

/**
 * 解析 `control-codes`：「跳闸码,合闸码」，如 `1C,1D`。
 *
 * 只覆盖「控制码被厂家改过」这一种差异，不接受任意十六进制串：控制码错了，
 * 报文校验与表号都对，但表不会动作，现场表现为「命令成功、闸刀没动」。
 */
function parseControlCodes(text: unknown): { tripControl?: number; closeControl?: number; commandControl?: number } {
  if (typeof text !== "string" || text.trim() === "") return {}
  const parts = text.split(",").map((part) => part.trim())
  if (parts.length !== 2) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `连接参数 control-codes 必须是「跳闸码,合闸码」两个字节：${text}`,
    })
  }
  const tripControl = parseHexByte("control-codes", parts[0] ?? "")
  const closeControl = parseHexByte("control-codes", parts[1] ?? "")
  if (tripControl === undefined || closeControl === undefined) return {}
  // word 布局的固定控制码跟随跳闸码（标准里两个动作共用 1CH）。
  return { tripControl, closeControl, commandControl: tripControl }
}

/**
 * DL/T 645-2007 的能力声明。
 *
 * `maxBytesPerRequest` 取 200：645 的 `L` 是单字节，数据域上限 200 字节是标准值，
 * 不是「估计值」。超过由连接层切段。
 */
const DLT645_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  // 位写没有意义：645 的状态位由表自己维护，写只走整项（14H）。
  bitWrite: false,
  maxBytesPerRequest: 200,
}

/**
 * 连接参数。
 *
 * `meter-address` 声明成 `role: "station"`：连接层会把它填进 `PlcAddressDefaults.station`，
 * 点位地址里的 `s=` 优先。这样「一条总线多块表」只需要一条连接。
 */
function dlt645ConnectionParameters(): readonly PlcParameterSpec[] {
  return [
    {
      name: "meter-address",
      aliases: ["meter", "meter-no", "address"],
      title: "默认表号",
      kind: "string",
      default: "999999999999",
      role: "station",
      description:
        "12 位 BCD 表号，例如 000000000001；点位地址里的 s=<表号>; 优先于它。全 9 是广播地址。",
    },
    {
      name: "wakeup-bytes",
      aliases: ["preamble", "fe-count"],
      title: "前导 FE 字节数",
      kind: "int",
      min: 0,
      max: 8,
      default: 4,
      description: "帧头前的唤醒字节个数。红外或长总线偶尔需要更多；0 表示不发前导。",
    },
    {
      name: "level-2-password",
      aliases: ["password", "pwd"],
      title: "二级密码",
      kind: "string",
      secret: true,
      description: "写数据（14H）用的二级密码，1–6 位数字。只读接入可以不填。",
    },
    {
      name: "operator-code",
      aliases: ["operator"],
      title: "操作者代码",
      kind: "string",
      default: "00000000",
      description: "写报文的 4 字节操作者代码（8 位数字，左补 0）。",
    },
    {
      name: "control-layout",
      aliases: ["control-format"],
      title: "控制命令布局",
      kind: "enum",
      values: ["code", "word"],
      default: "code",
      description:
        "code（默认）：动作由控制码区分，跳闸 1CH / 合闸 1DH，数据域只有密码+操作者；" +
        "word：控制码固定 1CH，数据域首字节为命令字（1=合闸 / 0=分闸）。只有厂家确实这么实现时才改。",
    },
    {
      name: "control-codes",
      aliases: ["trip-close-codes"],
      title: "跳合闸控制码",
      kind: "string",
      default: "1C,1D",
      description: "「跳闸码,合闸码」两个十六进制字节，逗号分隔，默认 1C,1D（标准）。仅厂家改过控制码时改。",
    },
  ]
}

/**
 * 解析十六进制字节（`1C` / `0x1C`）。
 *
 * 校验放在这里而不是交给 `parseInt`：`parseInt("1CG", 16)` 返回 1，静默吃掉半个
 * 字节，组帧时看不出来，现场表现为「帧对、表不动」。
 */
function parseHexByte(name: string, text: string): number | undefined {
  if (text.trim() === "") return undefined
  const raw = text.trim().replace(/^0x/iu, "")
  if (!/^[0-9a-f]{1,2}$/iu.test(raw)) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `连接参数 ${name} 必须是 1–2 位十六进制字节：${text}`,
    })
  }
  return Number.parseInt(raw, 16)
}

export interface Dlt645DriverOptions {
  readonly protocol: string
  readonly transportKind: PlcTransportKind
  readonly defaultPort?: number
  /** 覆盖地址解析（厂家自定义 DI 助记符用）。 */
  readonly parseAddress?: (raw: string, defaults: PlcAddressDefaults) => PlcAddress
}

/**
 * 造一个 DL/T 645 驱动。
 *
 * 串口（`dlt645`）与 TCP（`dlt645-over-tcp`，串口服务器/DTU 透传）共用一份会话代码：
 * 645 的帧与传输无关，`transact()` 已经在两种传输上都可用。
 */
export function createDlt645Driver(options: Dlt645DriverOptions): PlcDriver {
  const parse = options.parseAddress ?? parseDlt645Address
  return {
    protocol: options.protocol,
    transportKind: options.transportKind,
    ...(options.defaultPort === undefined ? {} : { defaultPort: options.defaultPort }),
    // 645 的数据域按低字节先传，解成整数后按 ABCD（大端）交给连接层。
    defaultDataFormat: "ABCD",
    capabilities: DLT645_CAPABILITIES,
    // 645 没有协议层握手：串口打开 / TCP 连上都只说明链路通。
    connectionHandshake: false,
    connectionParameters: dlt645ConnectionParameters(),
    // 地址语法已经把「零基」「字节序」钉死，界面上再给下拉只会造成「填了不生效」。
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress: parse,
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    // 645 的 offset 是 DI 数值，不是可切段的字节/字序号：分段由驱动按 DI 自己决定。
    addressUnit(): "byte" {
      return "byte"
    },
    createSession(context: PlcSessionContext): PlcSession {
      const params = context.protocolParams ?? {}
      const meter = params["meter-address"]
      const wakeup = params["wakeup-bytes"]
      const password = params["level-2-password"]
      const operator = params["operator-code"]
      const layout = params["control-layout"]
      const codes = parseControlCodes(params["control-codes"])
      return new Dlt645Session(context, {
        defaultMeter: typeof meter === "number" ? String(meter).padStart(12, "0") : "999999999999",
        wakeupBytes: typeof wakeup === "number" ? wakeup : 4,
        ...(typeof password === "string" && password !== "" ? { password } : {}),
        operatorCode: typeof operator === "string" ? operator : "00000000",
        passwordLevel: 0x02,
        control: {
          layout: typeof layout === "string" ? assertControlLayout(layout) : "code",
          tripControl: codes.tripControl ?? DLT645_CONTROL.close,
          closeControl: codes.closeControl ?? DLT645_CONTROL.open,
          commandControl: codes.commandControl ?? codes.tripControl ?? DLT645_CONTROL.close,
        },
      })
    },
  }
}

export const dlt645Drivers: readonly PlcDriver[] = [
  createDlt645Driver({ protocol: "dlt645", transportKind: "serial" }),
  // 串口服务器 / DTU 透传：帧还是 645，只是链路上换了承载。默认端口取 502。
  createDlt645Driver({ protocol: "dlt645-over-tcp", transportKind: "tcp", defaultPort: 502 }),
]

export { parseDlt645Address } from "./address.ts"
export { Dlt645Session } from "./session.ts"
export {
  bcdToBigInt,
  bigIntToBcdBytes,
  bigIntToBytes,
  buildDlt645ReadFrame,
  buildDlt645WriteFrame,
  DLT645_CONTROL,
  dlt645Parser,
} from "./framing.ts"
