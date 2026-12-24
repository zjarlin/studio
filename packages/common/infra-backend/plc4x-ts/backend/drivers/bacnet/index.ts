import { scalarByteWidth } from "../../byte-transform.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type {
  PlcCapabilities,
  PlcDriver,
  PlcSession,
  PlcSessionContext,
} from "../../contract.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseBacnetAddress } from "./address.ts"
import { BacnetSession } from "./session.ts"

const BACNET_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  // 单次只读一个对象属性；最大标准应用值是 DOUBLE 的 8 字节。
  maxBytesPerRequest: 8,
}

export function createBacnetDriver(): PlcDriver {
  return {
    protocol: "bacnet",
    transportKind: "udp",
    defaultPort: 47808,
    defaultDataFormat: "ABCD",
    capabilities: BACNET_CAPABILITIES,
    connectionHandshake: false,
    connectionParameters: [],
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseBacnetAddress(raw, defaults)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    createSession(context: PlcSessionContext): PlcSession {
      return new BacnetSession(context)
    },
  }
}

export const bacnetDrivers: readonly PlcDriver[] = [createBacnetDriver()]

export { parseBacnetAddress } from "./address.ts"
export { BacnetSession } from "./session.ts"
export {
  BACNET_PROPERTY_PRESENT_VALUE,
  BACNET_READ_PROPERTY,
  BACNET_WRITE_PROPERTY,
  bacnetParser,
  decodeBacnetResponse,
  encodeBacnetReadProperty,
  encodeBacnetWriteProperty,
  normalizeBacnetValue,
} from "./framing.ts"

