/**
 * Modbus 的**帧格式**与它决定的站号区间。
 *
 * ## 为什么这份表必须住在 `shared/`
 *
 * 同一件事被三处分别回答过，而三处给出过三个答案：
 *
 * | 位置 | 早年写死的东西 | 后果 |
 * | --- | --- | --- |
 * | 连接表单（`ModbusTcpParameters.vue`） | `unit-id` 0..255 | Modbus **RTU** 也能填 255 |
 * | 串口表单（`ModbusConnectionParameters.vue`） | `unit-id` 1..247 | TCP 上填不了广播地址 0 |
 * | 点位地址（`protocolAddress.ts`） | `driver.endsWith('modbus-tcp')` 判 TCP | `modbus-udp` 与 `*-over-tcp` 走错分支 |
 *
 * 第三条是真正会错的：`modbus-udp` 的帧格式是 MBAP（单元号一整字节），但它的
 * protocol code 不以 `modbus-tcp` 结尾，于是点位编辑器按串口规则把它限成 1..247；
 * 反过来 `modbus-rtu-over-tcp` 是**串口帧**、跑在 TCP 上，却被当成 MBAP 放行到 255。
 *
 * 帧格式与「传输是不是 TCP」**没有关系**（见 `backend/drivers/modbus/framing.ts` 的文件头），
 * 因此判据只能是协议名本身，而协议名 → 帧格式的对照表只有这一份。
 *
 * ## 为什么 0..247 而不是 0..255
 *
 * Modbus 的地址域是一整字节，但**语义**上：
 * - `0` = 广播（只写不读），任何帧格式都允许；
 * - `1..247` = 单个从站；
 * - `248..255` = 保留（《Modbus over Serial Line》）。
 *
 * MBAP 帧（TCP/UDP）里这个字节叫 "unit identifier"，网关后端设备常把它当
 * 「网关下的第 N 台设备」用，0..255 都能上线，所以 MBAP 放行完整一字节。
 * 串行帧（RTU / ASCII）里它就是从站地址，保留段判成配置错误比等到超时更好。
 *
 * **逃生口**：点位地址的 `s=N;` 前缀不受此表限制（那里只校验「是整数」），
 * 现场若有占用保留地址的非标设备，仍可按点位点名，不会被整条连接拒掉。
 */

/** Modbus 的三种帧格式。`mbap` 是 TCP/UDP，另两种是串行链路帧。 */
export const MODBUS_FRAMINGS = ["mbap", "rtu", "ascii"] as const

export type ModbusFraming = (typeof MODBUS_FRAMINGS)[number]

/**
 * 协议名 → 帧格式。
 *
 * 六条内置驱动 + 缺失时的 `undefined`（Kotlin 遗留或第三方协议不在此表里，
 * 调用方应自己决定拒绝还是放行，不要凭空猜一个帧格式）。
 */
export const MODBUS_PROTOCOL_FRAMINGS: Readonly<Record<string, ModbusFraming>> = {
  "modbus-tcp": "mbap",
  "modbus-udp": "mbap",
  "modbus-rtu": "rtu",
  "modbus-rtu-over-tcp": "rtu",
  "modbus-ascii": "ascii",
  "modbus-ascii-over-tcp": "ascii",
}

/** 协议名 → 帧格式；不是 Modbus 协议时返回 `undefined`。 */
export function modbusFramingOf(protocol: string): ModbusFraming | undefined {
  return MODBUS_PROTOCOL_FRAMINGS[protocol]
}

/** 站号区间（含端点）。 */
export interface ModbusStationRange {
  readonly min: number
  readonly max: number
}

/** MBAP 帧：unit identifier 是一整字节，0..255 全部可上线。 */
export const MODBUS_MBAP_STATION_RANGE: ModbusStationRange = { min: 0, max: 255 }

/** 串行帧：1..247 为从站地址，0 是广播，248..255 保留。 */
export const MODBUS_SERIAL_STATION_RANGE: ModbusStationRange = { min: 0, max: 247 }

/**
 * 帧格式 → 站号区间。
 *
 * 判据是帧格式而不是传输：`modbus-rtu-over-tcp` 走 TCP 但用 RTU 帧，区间按 RTU 算 ——
 * 那个字节在网关后端就是 RTU 的地址域，放行 248..255 只会让用户在网关上看到
 * 「配了但设备不回」。
 */
export function modbusStationRangeOf(framing: ModbusFraming): ModbusStationRange {
  return framing === "mbap" ? MODBUS_MBAP_STATION_RANGE : MODBUS_SERIAL_STATION_RANGE
}

/**
 * 协议名 → 站号区间；不是 Modbus 协议时返回 `undefined`。
 *
 * 这是**唯一**的「这个协议的站号能填多少」的答案。连接表单、串口表单、点位地址
 * 编辑器都调它，不允许再各写一份 `0..255` / `1..247`。
 */
export function modbusStationRange(protocol: string): ModbusStationRange | undefined {
  const framing = modbusFramingOf(protocol)
  return framing === undefined ? undefined : modbusStationRangeOf(framing)
}

/** 是否是 Modbus 协议族（含所有帧格式变体）。 */
export function isModbusProtocol(protocol: string): boolean {
  return modbusFramingOf(protocol) !== undefined
}
