/**
 * 本包内置驱动能认的协议名清单。
 *
 * **这是唯一一份**：`backend/drivers/index.ts` 的 `BUILTIN_DRIVERS`、平台驱动目录、
 * 平台 PLC4X 地址转换三处都从这里取，不允许再各写一份字符串数组。
 * 两份清单漂移的症状是「下拉里选得到、地址却转换不了」——没有报错，采集一直是 bad。
 *
 * 为什么要放在 `shared/`：地址转换是纯函数（不碰 IO），浏览器与 Node 都要用；
 * 而 `BUILTIN_DRIVERS` 在 `backend/`（要 `node:net`），不能反过来被 shared 依赖。
 * 两边的一致性由 `tests/protocols.test.ts` 钉住（清单 == 注册表）。
 */
export const PLC_PROTOCOLS = [
  "modbus-tcp",
  "modbus-udp",
  "modbus-rtu",
  "modbus-rtu-over-tcp",
  "modbus-ascii",
  "modbus-ascii-over-tcp",
  "siemens-s7-200smart",
  "melsec-mc-tcp",
  "melsec-mc-udp",
  "melsec-mc-ascii-tcp",
  "melsec-mc-ascii-udp",
  "omron-fins-tcp",
  "omron-fins-udp",
  "ge-srtp",
  "dlt645",
  "dlt645-over-tcp",
  "cjt188",
  "cjt188-over-tcp",
  "mewtocol",
  "bacnet",
  "mtsics",
  "ab-eth",
  "fanuc",
  "can-tcp",
  "can-udp",
  "can",
] as const

export type PlcProtocolName = (typeof PLC_PROTOCOLS)[number]

/**
 * 是否为本包内置协议。
 *
 * 判据是**协议的规范名**（`normalizeProtocolName()` 之后的形状），
 * 不认 `plc4x:s7` / `MODBUS_TCP` 这类平台写法 —— 那是调用方先归一的责任，
 * 在这里再猜一次就会和 `PROTOCOL_ALIASES` 形成第二套归一规则。
 */
export function isPlcProtocolName(value: string): value is PlcProtocolName {
  return (PLC_PROTOCOLS as readonly string[]).includes(value)
}
