import { scalarByteWidth } from "../../byte-transform.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type {
  PlcCapabilities,
  PlcDriver,
  PlcSession,
  PlcSessionContext,
} from "../../contract.ts"
import type { PlcParameterSpec } from "../../../shared/uri.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseMewtocolAddress, parseMewtocolStation } from "./address.ts"
import { MewtocolSession } from "./session.ts"

const MEWTOCOL_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  // 一帧最多 27 个字；按逻辑字节计是 54。位读同一字段按位个数保守切段。
  maxBytesPerRequest: 54,
}

const MEWTOCOL_CONNECTION_PARAMETERS: readonly PlcParameterSpec[] = [
  {
    name: "station",
    aliases: ["station-number", "station_number", "unit-id"],
    title: "站号",
    kind: "int",
    min: 1,
    max: 99,
    default: 1,
    role: "station",
    description: "两字符十进制站号（01..99）；点位地址可用 s=2; 前缀覆盖。",
  },
]

export function createMewtocolDriver(): PlcDriver {
  return {
    protocol: "mewtocol",
    transportKind: "tcp",
    defaultPort: 2049,
    // MEWTOCOL 每个字低字节在线路上先发，多字点位也是低字在前，与 32 位小端同形。
    defaultDataFormat: "DCBA",
    capabilities: MEWTOCOL_CAPABILITIES,
    connectionHandshake: false,
    connectionParameters: MEWTOCOL_CONNECTION_PARAMETERS,
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseMewtocolAddress(raw, defaults)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    addressUnit(address, bit): "bit" | "word" {
      return bit || address.area === "X" || address.area === "Y" || address.area === "R"
        || address.area === "T" || address.area === "C" || address.area === "L"
        ? "bit"
        : "word"
    },
    createSession(context: PlcSessionContext): PlcSession {
      const station = parseMewtocolStation(context.protocolParams?.["station"]) ?? 1
      return new MewtocolSession(context, { defaultStation: station })
    },
  }
}

export const mewtocolDrivers: readonly PlcDriver[] = [createMewtocolDriver()]

export { parseMewtocolAddress } from "./address.ts"
export { MewtocolSession } from "./session.ts"
export {
  decodeMewtocolResponse,
  decodeMewtocolWords,
  encodeMewtocolRequest,
  encodeMewtocolWords,
  mewtocolBcc,
  mewtocolParser,
  MEWTOCOL_MAX_WORDS,
} from "./framing.ts"

