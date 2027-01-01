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
export type { PlcDataFormat, PlcDataFormatName } from "./byte-order.ts"
export {
  DEFAULT_DATA_FORMATS,
  PLC_DATA_FORMATS,
  PLC_DATA_FORMAT_NAMES,
  dataFormatLabelOf,
  dataFormatOfName,
  isPlcDataFormat,
  parsePlcDataFormat,
} from "./byte-order.ts"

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

export type { PlcHealth, PlcHealthStatus } from "./health.ts"
export type { SerialPortInfo } from "./serial.ts"
export type {
  DeviceAddressScanEntry,
  DeviceAddressScanOptions,
  DeviceAddressScanResult,
  DeviceAddressScanStatus,
  DeviceAddressScanner,
} from "./device/contract.ts"
export { supportsAddressScan } from "./device/contract.ts"
export type {
  ModbusAreaName,
  ModbusAreaSpec,
  ModbusDialect,
  ModbusDriverArea,
  ModbusFraming,
  ModbusStationRange,
} from "./modbus.ts"
export {
  MODBUS_ADDRESS_LIMITS,
  MODBUS_AREA_NAMES,
  MODBUS_AREA_SPECS,
  MODBUS_DIALECTS,
  MODBUS_DRIVER_AREAS,
  MODBUS_FRAMINGS,
  MODBUS_MBAP_STATION_RANGE,
  MODBUS_PROTOCOL_FRAMINGS,
  MODBUS_REFERENCE_MAX_OFFSET,
  MODBUS_SERIAL_DATA_BITS,
  MODBUS_SERIAL_STATION_RANGE,
  isModbusBitArea,
  isModbusProtocol,
  isModbusWritableArea,
  modbusAreaNameOf,
  modbusAreaSpecOf,
  modbusDriverAreaOf,
  modbusFramingOf,
  modbusOffsetOf,
  modbusReferenceOf,
  modbusStationRange,
  modbusSerialDataBitsOf,
  modbusStationRangeOf,
} from "./modbus.ts"

export type { S7AreaSpec, S7PointArea } from "./plc-point-areas.ts"
export {
  S7_ADDRESS_LIMITS,
  S7_AREA_SPECS,
  S7_POINT_AREAS,
  s7AreaSpecOf,
} from "./plc-point-areas.ts"

export type { MewtocolAreaSpec } from "./mewtocol.ts"
export { MEWTOCOL_AREA_SPECS, mewtocolAreaSpecOf } from "./mewtocol.ts"

export type {
  BacnetAddressParts,
  BacnetObjectTypeSpec,
  BacnetPropertySpec,
} from "./bacnet.ts"
export {
  BACNET_OBJECT_TYPE_SPECS,
  BACNET_PROPERTY_SPECS,
  bacnetObjectTypeSpecOf,
  bacnetPropertySpecOf,
  parseBacnetAddressParts,
} from "./bacnet.ts"

export type { MtsicsAddressSpec, MtsicsValueKind } from "./mtsics.ts"
export { MTSICS_ADDRESS_SPECS, mtsicsAddressSpecOf } from "./mtsics.ts"

export type { AbCipTypeSpec, AbTagText } from "./ab.ts"
export {
  AB_CIP_TYPE_SPECS,
  abCipTypeSpecOf,
  abCipTypeSpecOfCode,
  parseAbTagText,
} from "./ab.ts"

export type { FanucAddressParts, FanucFieldSpec } from "./fanuc.ts"
export {
  FANUC_FIELD_SPECS,
  fanucFieldSpecOf,
  parseFanucAddressParts,
} from "./fanuc.ts"

export type { PlcAreaSpec, PlcDeviceFamily } from "./plc-areas.ts"
export {
  PLC_AREA_LIMITS,
  PLC_DEVICE_AREAS,
  PLC_DEVICE_FAMILIES,
  bitOnlyAreasOf,
  hexAreasOf,
  plcAreaAliasesOf,
  plcAreaOf,
  plcAreaRadixOf,
  wordOnlyAreasOf,
} from "./plc-areas.ts"

export type { PlcProtocolName } from "./protocols.ts"
export { PLC_PROTOCOLS, isPlcProtocolName } from "./protocols.ts"

export type {
  PlcProtocolFamily,
  PlcProtocolVariant,
  ProtocolFamilyGroup,
  ProtocolFamilyGroupOptions,
  ProtocolFamilyIdentity,
  ProtocolFamilyLeaf,
} from "./protocol-families.ts"
export {
  PLC_PROTOCOL_FAMILIES,
  groupByProtocolFamily,
  isPlcProtocolFamily,
  protocolFamilyOf,
  protocolVariantOf,
} from "./protocol-families.ts"

export type {
  ConvertedPlcPoint,
  PlcAddressDirection,
} from "./plc4x-address.ts"
export {
  convertPlc4xAddress,
  plc4xPointTag,
  supportsPlc4xPointAddress,
} from "./plc4x-address.ts"

export type { PlcReading } from "./reading.ts"
export { readingOfSample, readingWithEngineering } from "./reading.ts"

export type { EngineeringCoefficients, EngineeringTransform } from "./engineering.ts"
export {
  IDENTITY_ENGINEERING,
  applyEngineering,
  engineeringOf,
  isIdentityEngineering,
  removeEngineering,
} from "./engineering.ts"

export type { PlcQuality, PlcSample, PlcSampleInit } from "./quality.ts"
export { PLC_QUALITIES, badSample, createSample, goodSample, isGood } from "./quality.ts"

export type {
  PlcDataType,
  PlcDataTypeSpec,
  PlcNumericDataType,
  PlcScalar,
  PlcValueOf,
  PlcValueTypeMap,
} from "./types.ts"
export {
  NUMERIC_DATA_TYPES,
  PLC_DATA_TYPES,
  PLC_DATA_TYPE_SPECS,
  PLC_NUMERIC_TYPE_NAMES,
  PLC_TEXT_TYPE_NAMES,
  PLC_WORD_BITS,
  PLC_WORD_MAX_BIT,
  isNumericDataType,
  isPlcDataType,
  isPlcNumericTypeName,
  plcDataTypeOf,
  plcDataTypeSpec,
  plcTypeBytes,
} from "./types.ts"

export type { PlcTag, PlcTagAccess } from "./tag.ts"
export { PLC_TAG_ACCESS, applyScaling, isWritableTag, removeScaling, tagLength } from "./tag.ts"

export type {
  PlcParameterKind,
  PlcParameterSpec,
  ParsedPlcUri,
  ParsedSerialSettings,
  PlcUriAuth,
  PlcUriInput,
  PlcUriParseOptions,
  PlcUriShape,
  PlcDriverShape,
} from "./uri.ts"
export {
  AUTH_PARAMETERS,
  CONNECTION_PARAMETERS,
  PASSTHROUGH_PREFIXES,
  PROTOCOL_ALIASES,
  authorityOf,
  coerceParameter,
  formatPlcUri,
  normalizeProtocolName,
  parsePlcUri,
  parsePlcUriShape,
  protocolAtTransport,
  redactPlcUri,
  transportParametersOf,
  validateProtocolParams,
} from "./uri.ts"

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
