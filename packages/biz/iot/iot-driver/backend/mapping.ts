/**
 * 平台词汇 → `plc4x-ts` 协议与连接参数（`@zjarlin/iot-driver-ui/backend/mapping`）。
 *
 * 这是**唯一**把三套口径收敛到一处的地方：
 *
 * 1. 前端驱动目录的 `driverId`（`plc4x:siemens-s7-200smart` / `modbus-strict`）；
 * 2. 协议接入能力的 `capabilityKey`（`S7` / `MODBUS_TCP`）；
 * 3. `plc4x-ts` 自己的协议名（`siemens-s7-200smart` / `modbus-tcp`）。
 *
 * 它属于驱动域而不是装配域：映射表的两端都是驱动词汇（平台 driverId、库协议名），
 * 装配层只是传一条连接进来。装配侧的 `worker.ts` 与运行时（`ClientRuntime`、
 * 采集/操作 worker、地址转换）都从这里取，而不是各写一份。
 *
 * URI 解析本身**不在这里**：解析、未知参数策略、强类型校验、别名归并全部在
 * `@zjarlin/plc4x-ts/shared` 的 `parsePlcUri()` 里。
 */
export {
  PLC4X_PROTOCOLS,
  UnsupportedDriverError,
  byteOrderToFormat,
  connectionOptionsOf,
  resolvePlcDriver,
  runtimeDriverOfSource,
  runtimeProtocolOf,
} from './mapping/driver-mapping.ts'
export type { PlcProtocol, ResolvedDriver, RuntimeDriverShape } from './mapping/driver-mapping.ts'
