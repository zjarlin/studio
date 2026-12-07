/**
 * 驱动目录（`@zjarlin/iot-driver-ui/backend/catalog`）。
 *
 * 两件事在这里合成一个出口：
 *
 * - `./catalog/driver-catalog.ts`：**设备协议**目录（下拉项 + 连接参数表单），
 *   数据源是 `plc4x-ts` 的驱动声明；
 * - `./catalog/capability-catalog.ts`：**编解码能力**清单（`/iot/driver/capabilities`），
 *   逐字还原 Kotlin 四份 `IotCodecSpi` 的静态 JSON。
 *
 * 两者同名不同源（前者 READ/WRITE/OBSERVE，后者 DECODE/ENCODE/HEALTH_CHECK），
 * 所以分开两个文件、同一个出口：调用方按名字取，不会因为「都在驱动包里」就混用。
 */
export {
  allDrivers,
  builtinDriverDescriptors,
  connectionSupportsEvents,
  driverDescriptorsWithRuntime,
  driversOf,
  driversWithRuntime,
  protocolDriftOf,
  visibleDrivers,
  visibleDriversOf,
  visibleDriversWithRuntime,
} from './catalog/driver-catalog.ts'
export { genericSchemas, listCapabilities } from './catalog/capability-catalog.ts'
