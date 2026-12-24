import { scalarByteWidth } from "../../byte-transform.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type {
  PlcCapabilities,
  PlcDriver,
  PlcSession,
  PlcSessionContext,
} from "../../contract.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseFanucAddress } from "./address.ts"
import { FanucSession } from "./session.ts"

const FANUC_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: false,
  bitRead: false,
  bitWrite: false,
  maxBytesPerRequest: 64,
}

export function createFanucDriver(): PlcDriver {
  return {
    protocol: "fanuc",
    transportKind: "tcp",
    defaultPort: 8193,
    defaultDataFormat: "DCBA",
    capabilities: FANUC_CAPABILITIES,
    connectionHandshake: true,
    connectionParameters: [],
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseFanucAddress(raw, defaults)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    createSession(context: PlcSessionContext): PlcSession {
      return new FanucSession(context)
    },
  }
}

export const fanucDrivers: readonly PlcDriver[] = [createFanucDriver()]

export { parseFanucAddress } from "./address.ts"
export { FanucSession } from "./session.ts"
export {
  decodeDbpResponse,
  encodeDbpRequest,
  FANUC_DBP_CONNECT,
  FANUC_DBP_DISCONNECT,
  fanucParser,
} from "./framing.ts"

