import type { PlcDriver } from "../contract.ts"
import { modbusDrivers } from "./modbus/index.ts"
import { siemensDrivers } from "./siemens.ts"
import { melsecDrivers } from "./melsec.ts"
import { omronDrivers } from "./omron.ts"
import { geDrivers } from "./ge.ts"
import { dlt645Drivers } from "./dlt645/index.ts"
import { cjt188Drivers } from "./cjt188/index.ts"
import { mewtocolDrivers } from "./mewtocol/index.ts"
import { bacnetDrivers } from "./bacnet/index.ts"
import { mtsicsDrivers } from "./mtsics/index.ts"
import { abDrivers } from "./ab/index.ts"
import { fanucDrivers } from "./fanuc/index.ts"
import { canDrivers } from "./can/index.ts"

/**
 * 内置驱动清单。
 *
 * 顺序不影响解析（按 `protocol` 精确匹配），但**同协议不能出现两份**：
 * 重复注册会形成两层栈，上层卸载后行为静默变化。同名扩展请走
 * `plc.register(driver)`，让宿主自己决定压谁。
 */
export const BUILTIN_DRIVERS: readonly PlcDriver[] = [
  ...modbusDrivers,
  ...siemensDrivers,
  ...melsecDrivers,
  ...omronDrivers,
  ...geDrivers,
  ...dlt645Drivers,
  ...cjt188Drivers,
  ...mewtocolDrivers,
  ...bacnetDrivers,
  ...mtsicsDrivers,
  ...abDrivers,
  ...fanucDrivers,
  ...canDrivers,
]
