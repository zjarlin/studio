import { scalarByteWidth } from "../../byte-transform.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type { PlcCapabilities, PlcDriver, PlcSession, PlcSessionContext } from "../../contract.ts"
import type { PlcTransportKind } from "../../transport.ts"
import type { PlcParameterSpec } from "../../../shared/uri.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseCjt188Address } from "./address.ts"
import { Cjt188Session } from "./session.ts"

/**
 * CJ/T 188 的能力声明。
 *
 * `maxBytesPerRequest` 取 100：标准规定读数据 `L ≤ 64H`（100 字节），
 * 这是协议上限，不是估算。
 */
const CJT188_CAPABILITIES: PlcCapabilities = {
  read: true,
  // 写数据要密钥流程、阀控走厂家自定义 2AH，见设计文档 §5.6（M2）。
  write: false,
  bitRead: false,
  bitWrite: false,
  maxBytesPerRequest: 100,
}

function cjt188ConnectionParameters(): readonly PlcParameterSpec[] {
  return [
    {
      name: "meter-address",
      aliases: ["meter", "meter-no", "address"],
      title: "默认表号",
      kind: "string",
      default: "00000000000000",
      role: "station",
      description: "14 位 BCD 表号；点位地址里的 s=<表号>; 优先于它。",
    },
    {
      name: "meter-type",
      aliases: ["type", "device-type"],
      title: "表类型",
      kind: "int",
      min: 0,
      max: 255,
      default: 0x10,
      description: "表类型字节：16=冷水表（0x10）、17=热水、18=直饮水、19=中水、32=热量表、48=燃气表。",
    },
    {
      name: "wakeup-bytes",
      aliases: ["preamble", "fe-count"],
      title: "前导 FE 字节数",
      kind: "int",
      min: 0,
      max: 8,
      default: 2,
      description: "帧头前的唤醒字节个数。188 的惯例是 2 个。",
    },
  ]
}

export interface Cjt188DriverOptions {
  readonly protocol: string
  readonly transportKind: PlcTransportKind
  readonly defaultPort?: number
  readonly parseAddress?: (raw: string, defaults: PlcAddressDefaults) => PlcAddress
}

export function createCjt188Driver(options: Cjt188DriverOptions): PlcDriver {
  const parse = options.parseAddress ?? parseCjt188Address
  return {
    protocol: options.protocol,
    transportKind: options.transportKind,
    ...(options.defaultPort === undefined ? {} : { defaultPort: options.defaultPort }),
    defaultDataFormat: "ABCD",
    capabilities: CJT188_CAPABILITIES,
    connectionHandshake: false,
    connectionParameters: cjt188ConnectionParameters(),
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress: parse,
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    addressUnit(): "byte" {
      return "byte"
    },
    createSession(context: PlcSessionContext): PlcSession {
      const params = context.protocolParams ?? {}
      const meter = params["meter-address"]
      const type = params["meter-type"]
      const wakeup = params["wakeup-bytes"]
      return new Cjt188Session(context, {
        defaultMeter: typeof meter === "number" ? String(meter).padStart(14, "0") : "00000000000000",
        meterType: typeof type === "number" ? type : 0x10,
        wakeupBytes: typeof wakeup === "number" ? wakeup : 2,
      })
    },
  }
}

export const cjt188Drivers: readonly PlcDriver[] = [
  createCjt188Driver({ protocol: "cjt188", transportKind: "serial" }),
  // 串口服务器 / 采集终端透传：帧不变，承载换成 TCP。默认端口沿用现场常见的 37121。
  createCjt188Driver({ protocol: "cjt188-over-tcp", transportKind: "tcp", defaultPort: 37121 }),
]

export { parseCjt188Address } from "./address.ts"
export { Cjt188Session } from "./session.ts"
export { buildCjt188ReadFrame, cjt188Parser, CJT188_CONTROL, CJT188_METER_TYPES } from "./framing.ts"
