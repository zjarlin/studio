import { scalarByteWidth } from "../../byte-transform.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type {
  PlcCapabilities,
  PlcDriver,
  PlcSession,
  PlcSessionContext,
} from "../../contract.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseMtsicsAddress } from "./address.ts"
import { MtsicsSession } from "./session.ts"

const MTSICS_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  maxBytesPerRequest: 64,
}

export function createMtsicsDriver(): PlcDriver {
  return {
    protocol: "mtsics",
    transportKind: "tcp",
    defaultPort: 1701,
    defaultDataFormat: "DCBA",
    capabilities: MTSICS_CAPABILITIES,
    connectionHandshake: false,
    connectionParameters: [],
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseMtsicsAddress(raw, defaults)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    createSession(context: PlcSessionContext): PlcSession {
      return new MtsicsSession(context)
    },
  }
}

export const mtsicsDrivers: readonly PlcDriver[] = [createMtsicsDriver()]

export { parseMtsicsAddress } from "./address.ts"
export { MtsicsSession } from "./session.ts"
export {
  decodeMtsicsLine,
  encodeMtsicsCommand,
  encodeMtsicsNumber,
  mtsicsParser,
  parseMtsicsWeight,
} from "./framing.ts"

