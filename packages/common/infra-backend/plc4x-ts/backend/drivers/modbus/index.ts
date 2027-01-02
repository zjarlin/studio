import { scalarByteWidth } from "../../byte-transform.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type {
  PlcAddressUnit,
  PlcCapabilities,
  PlcDriver,
  PlcSession,
  PlcSessionContext,
} from "../../contract.ts"
import type { PlcTransportKind } from "../../transport.ts"
import type { PlcParameterSpec } from "../../../shared/uri.ts"
import { modbusStationRangeOf } from "../../../shared/modbus.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseModbusAddress as parseModbusAddressImpl } from "./address.ts"
import type { ModbusFraming } from "./framing.ts"
import { ModbusSession } from "./session.ts"
import { runAddressScan, type AddressCandidate, type AddressScanSource } from "../address-scan.ts"
import { MODBUS_ADDRESS_LIMITS, MODBUS_AREA_SPECS } from "../../../shared/modbus.ts"
import { PlcError } from "../../../shared/errors.ts"
import type { DeviceAddressScanOptions } from "../../../shared/device/contract.ts"

/** Modbus 单帧上限：120 个寄存器（240 字节）。超过由连接层切段。 */
const MODBUS_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  maxBytesPerRequest: 240,
  addressScan: true,
  enumerable: true,
  exhaustive: true,
}

/**
 * Modbus 自己的连接参数。
 *
 * 只有站号一项 —— `zero-based` / `byte-order` / 串口参数 / 超时都是**连接级通用项**，
 * 由 `shared/uri.ts` 统一声明，别在这里重复一遍（重复就会出现两份默认值）。
 *
 * 别名收下三种现场写法：PLC4X 的 `default-unit-identifier`、本包早期 URI 的 `unit-id`、
 * 口语的 `station` / `unitid`。规范名用 `unit-id`，因为它最短且与地址前缀 `s=` 同义。
 */
function modbusConnectionParameters(framing: ModbusFraming): readonly PlcParameterSpec[] {
  // 站号区间**由帧格式决定**，不是由传输决定（`modbus-rtu-over-tcp` 走 TCP 但用 RTU 帧）。
  // 区间事实来源是 `shared/modbus.ts` 的 `modbusStationRangeOf()`：浏览器侧的两个表单
  // 与点位地址编辑器调同一个函数，这里只把结果搬进参数声明。
  const range = modbusStationRangeOf(framing)
  return [
    {
      name: "unit-id",
      aliases: ["default-unit-identifier", "unitid", "station", "slave-id", "slave"],
      title: "站号（单元号）",
      kind: "int",
      min: range.min,
      max: range.max,
      default: 1,
      role: "station",
      description:
        framing === "mbap"
          ? "网关后端设备的单元号 0..255；点位地址里的 s=N; 优先于它。"
          : "串行链路从站地址 1..247（0 = 广播，248..255 保留）；点位地址里的 s=N; 优先于它。",
    },
  ]
}

export interface ModbusDriverOptions {
  readonly protocol: string
  readonly transportKind: PlcTransportKind
  readonly framing: ModbusFraming
  readonly defaultPort?: number
  /** 默认站号；地址里 `s=` 优先。 */
  readonly defaultStation?: number
  /** 覆盖地址解析（厂家自定义助记符用，如 `D100`、`M0`）。 */
  readonly parseAddress?: (raw: string, defaults: PlcAddressDefaults) => PlcAddress
}

/**
 * 造一个 Modbus 驱动。四种帧格式 × 三种传输共 6 个入口，
 * 它们的差异**只在帧格式**，所以只写一份会话代码。
 */
export function createModbusDriver(options: ModbusDriverOptions): PlcDriver {
  const defaultStation = options.defaultStation ?? 1
  const parse =
    options.parseAddress ?? ((raw, defaults) => parseModbusAddressImpl(raw, defaults, options.protocol))
  return {
    protocol: options.protocol,
    transportKind: options.transportKind,
    ...(options.defaultPort === undefined ? {} : { defaultPort: options.defaultPort }),
    // Modbus 寄存器内是高字节在前，双寄存器是低字在前 → CDAB。
    defaultDataFormat: "CDAB",
    capabilities: MODBUS_CAPABILITIES,
    // Modbus 没有会话层：`connect()` 只是传输打开。TCP 通 ≠ 从站在。
    connectionHandshake: false,
    connectionParameters: modbusConnectionParameters(options.framing),
    parseAddress: parse,
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    // 线圈/离散输入按位寻址，保持/输入寄存器按寄存器（16 位）寻址。
    addressUnit(address, bit): PlcAddressUnit {
      if (bit || address.area === "coil" || address.area === "discrete") return "bit"
      return "word"
    },
    createSession(context: PlcSessionContext): PlcSession {
      // URI 里写了 unit-id 就以它为准；写的是扁平入口则没有 `protocolParams`，
      // 仍用构造期默认值（`connect({ station })` 的语义不变）。
      const fromUri = context.protocolParams?.["unit-id"]
      const sessionStation = typeof fromUri === "number" ? fromUri : defaultStation
      return new ModbusSession(context, { framing: options.framing, defaultStation: sessionStation })
    },
    scanAddresses(session: PlcSession, scanOptions: DeviceAddressScanOptions) {
      return scanModbusAddresses(session, scanOptions, options.protocol)
    },
  }
}

/** Modbus 扫描：四个区从偏移 0 开始；协议异常 2 才叫“明确不存在”。 */
function scanModbusAddresses(
  session: PlcSession,
  options: DeviceAddressScanOptions,
  protocol: string,
) {
  const modbus = session as ModbusSession
  const candidates = (): readonly AddressCandidate[] => {
    const out: AddressCandidate[] = []
    for (const spec of MODBUS_AREA_SPECS) {
      const area = spec.driver
      const bit = spec.bit === true
      const count = bit ? MODBUS_ADDRESS_LIMITS.maxBitsPerRequest : MODBUS_ADDRESS_LIMITS.maxRegistersPerRequest
      for (let offset = 0; offset < Math.min(count, 32); offset += 1) {
        out.push({
          address: `${area}:${offset}`,
          label: `${area}:${offset}`,
          bytes: bit ? 1 : 2,
          bit,
          group: area,
        })
      }
    }
    return out
  }
  const source: AddressScanSource = {
    protocol,
    enumerable: true,
    exhaustive: true,
    candidates,
    async read(candidate) {
      const address = parseModbusAddressImpl(candidate.address, {}, protocol)
      return await modbus.read({ address, bytes: candidate.bytes, bit: candidate.bit })
    },
    async readMany(batch) {
      const requests = batch.map((candidate) => ({
        address: parseModbusAddressImpl(candidate.address, {}, protocol),
        bytes: candidate.bytes,
        bit: candidate.bit,
      }))
      const readMany = modbus.readMany
      if (typeof readMany === "function") {
        const values = await readMany.call(modbus, requests)
        return values.map((value, index) => value ?? new PlcError({ code: "PROTOCOL_ERROR", message: "Modbus 批量读未返回结果", detail: { index } }))
      }
      const out: (Uint8Array | PlcError)[] = []
      for (const request of requests) {
        try {
          out.push(await modbus.read(request))
        } catch (error) {
          out.push(error instanceof PlcError ? error : new PlcError({ code: "PROTOCOL_ERROR", message: String(error) }))
        }
      }
      return out
    },
    classify(error) {
      if (error instanceof PlcError && error.code === "DEVICE_ERROR") {
        const exception = (error.detail as { exception?: number } | undefined)?.exception
        if (exception === 2) return "not-found"
        if (exception === 1 || exception === 3 || exception === 4) return "error"
        return "unknown"
      }
      if (error instanceof PlcError && (error.code === "TIMEOUT" || error.code === "CONNECTION_LOST" || error.code === "NOT_CONNECTED" || error.code === "PROTOCOL_ERROR")) {
        return "unknown"
      }
      return "error"
    },
    shouldSkipGroupOnBatchError(error) {
      return error instanceof PlcError && error.code === "DEVICE_ERROR" &&
        (error.detail as { exception?: number } | undefined)?.exception === 1
    },
  }
  return runAddressScan(source, options)
}


export const modbusDrivers: readonly PlcDriver[] = [
  createModbusDriver({
    protocol: "modbus-tcp",
    transportKind: "tcp",
    framing: "mbap",
    defaultPort: 502,
  }),
  createModbusDriver({
    protocol: "modbus-udp",
    transportKind: "udp",
    framing: "mbap",
    defaultPort: 502,
  }),
  createModbusDriver({ protocol: "modbus-rtu", transportKind: "serial", framing: "rtu" }),
  createModbusDriver({
    protocol: "modbus-rtu-over-tcp",
    transportKind: "tcp",
    framing: "rtu",
    defaultPort: 502,
  }),
  createModbusDriver({ protocol: "modbus-ascii", transportKind: "serial", framing: "ascii" }),
  createModbusDriver({
    protocol: "modbus-ascii-over-tcp",
    transportKind: "tcp",
    framing: "ascii",
    defaultPort: 502,
  }),
]

export { MODBUS_AREAS, MODBUS_FUNCTION_CODES, parseModbusAddress } from "./address.ts"
export type { ModbusArea } from "./address.ts"
export type { ModbusFraming } from "./framing.ts"
export { ModbusSession } from "./session.ts"
export { createIdCounter, responseParser, wrapPdu } from "./framing.ts"
