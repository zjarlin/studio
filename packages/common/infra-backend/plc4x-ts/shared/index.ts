/**
 * 浏览器可安全 import 的那一半：纯类型、纯函数、Zod schema。
 *
 * **禁止**这里出现 `node:net` / `node:dgram` / `serialport` / `Buffer`，
 * 前端表单要直接复用这些 schema 与类型。
 *
 * 也**禁止**写 `export *`：本包的入口 `backend/index.ts` 会被 Cordis 当插件加载，
 * 顶层的 `name` / `inject` / `Config` 是插件元数据，被同名导出顶掉会让插件永远 PENDING。
 * 手动列名，多写几行换一个不会静默坏掉的启动。
 */
export type { PlcDataFormat } from "./byte-order.ts"
export { DEFAULT_DATA_FORMATS, PLC_DATA_FORMATS, isPlcDataFormat } from "./byte-order.ts"

export type { PlcAddress, PlcAddressDefaults, PlcAddressInput } from "./address.ts"
export {
  assertInteger,
  createAddress,
  formatAddress,
  invalidAddress,
  sameAddress,
  unsupportedAddress,
} from "./address.ts"

export type { PlcErrorCode, PlcErrorInfo, PlcErrorInit } from "./errors.ts"
export { PLC_ERROR_CODES, PlcError, isTransportLoss, toPlcError } from "./errors.ts"

export type { PlcQuality, PlcSample, PlcSampleInit } from "./quality.ts"
export { PLC_QUALITIES, badSample, createSample, goodSample, isGood } from "./quality.ts"

export type {
  PlcDataType,
  PlcNumericDataType,
  PlcScalar,
  PlcValueOf,
  PlcValueTypeMap,
} from "./types.ts"
export { NUMERIC_DATA_TYPES, PLC_DATA_TYPES, isNumericDataType, isPlcDataType } from "./types.ts"

export type { PlcTag, PlcTagAccess } from "./tag.ts"
export { PLC_TAG_ACCESS, applyScaling, isWritableTag, removeScaling, tagLength } from "./tag.ts"

export type { PlcConnectOptions, PlcConnectOptionsInput } from "./schema.ts"
export {
  PlcConnectOptionsSchema,
  PlcDataFormatSchema,
  PlcDataTypeSchema,
  PlcErrorCodeSchema,
  PlcErrorInfoSchema,
  PlcQualitySchema,
  PlcSampleSchema,
  PlcTagAccessSchema,
  PlcTagSchema,
} from "./schema.ts"
