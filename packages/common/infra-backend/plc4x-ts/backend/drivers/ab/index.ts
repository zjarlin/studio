import { scalarByteWidth } from "../../byte-transform.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import type {
  PlcCapabilities,
  PlcDriver,
  PlcSession,
  PlcSessionContext,
} from "../../contract.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { parseAbAddress } from "./address.ts"
import { AbSession } from "./session.ts"

const AB_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  // CIP 单元素最大 DOUBLE（8 字节）；数组按连接层分段与逐元素调用处理。
  maxBytesPerRequest: 8,
}

export function createAbDriver(): PlcDriver {
  return {
    protocol: "ab-eth",
    transportKind: "tcp",
    defaultPort: 44818,
    defaultDataFormat: "DCBA",
    capabilities: AB_CAPABILITIES,
    connectionHandshake: true,
    connectionParameters: [],
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseAbAddress(raw, defaults)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    createSession(context: PlcSessionContext): PlcSession {
      return new AbSession(context)
    },
  }
}

export const abDrivers: readonly PlcDriver[] = [createAbDriver()]

export { parseAbAddress, parseAbAddressInfo } from "./address.ts"
export { AbSession } from "./session.ts"
export {
  CIP_READ_TAG,
  CIP_WRITE_TAG,
  EIP_REGISTER_SESSION,
  EIP_SEND_RR_DATA,
  decodeCipReadValue,
  decodeCipReply,
  decodeEipFrame,
  eipParser,
  encodeCipReadTag,
  encodeCipWriteTag,
  encodeRegisterSession,
  encodeSendRRData,
  unconnectedCipOf,
} from "./framing.ts"

