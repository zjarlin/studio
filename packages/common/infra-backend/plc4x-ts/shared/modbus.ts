/**
 * Modbus 的**帧格式**与它决定的站号区间。
 *
 * ## 为什么这份表必须住在 `shared/`
 *
 * 同一件事被三处分别回答过，而三处给出过三个答案：
 *
 * | 位置 | 早年写死的东西 | 后果 |
 * | --- | --- | --- |
 * | 连接表单（已删的 `ModbusTcpParameters.vue`） | `unit-id` 0..255 | Modbus **RTU** 也能填 255 |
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

/**
 * 平台点位地址里写的 Modbus **存储区**（PLC4X 记法）与它的协议属性。
 *
 * ## 为什么必须在库里
 *
 * 「`coil` 是位区、不能写非 BOOL」「`input-register` 只读」「传统引用号从 40001 起」
 * 全是协议事实，与租户、设备、页面无关。早先它们散在四处：
 *
 * | 位置 | 写死的东西 | 漏改的症状 |
 * | --- | --- | --- |
 * | 平台地址换算 | 区名 → 驱动区名 | 新区别名转不过去，采集一直 bad |
 * | 点位编辑器下拉 | 中文标签、「只读区」开关 | 下拉里选得到、保存后被驱动拒 |
 * | 表格式映射表 | 位区判据 | BOOL 被配成 INT，读回一段错位数据 |
 * | 传统引用号显示/解析 | `0/10000/30000/40000` | 界面显示 40001、存进去差一位 |
 *
 * 这里给出**一份**表，四个消费方都读它；`referenceBase` 同时被驱动的手册地址解析
 * （`40001` → 保持寄存器 0 号）和界面上的「寄存器编号」口径使用 —— 两处若各写一份
 * 数字，差一位的症状是「配了 40001，读的却是 40002」。
 */

/** 平台地址里的四个存储区名（PLC4X 记法，不是驱动的 `holding`/`input` 短名）。 */
export const MODBUS_AREA_NAMES = [
  "coil",
  "discrete-input",
  "holding-register",
  "input-register",
] as const

export type ModbusAreaName = (typeof MODBUS_AREA_NAMES)[number]

export interface ModbusAreaSpec {
  readonly value: ModbusAreaName
  /** 中文标题，下拉直接用。功能码写在括号里是现场核对点表时的第一判据。 */
  readonly label: string
  /**
   * **驱动内部短名**（`coil` / `discrete` / `holding` / `input`）。
   *
   * 平台地址（PLC4X 记法）与驱动地址（短名）是同一件事的两种写法：平台侧写
   * `holding-register:419`，驱动侧读 `holding:418`。这段映射早先在
   * `plc4x-address.ts` 里另抄了一份 `MODBUS_AREA` 表，漏改的症状是「编辑器里
   * 新加的区保存成功、采集一直 bad」—— 所以短名跟着区表走，出处只有这里。
   */
  readonly driver: string
  /** 读功能码（1 / 2 / 3 / 4）。驱动的功能区推导与 `x=` 前缀默认值用它。 */
  readonly readCode: number
  /** 位区：数据单元就是 1 位，只能按 BOOL 访问。 */
  readonly bit?: true
  /** 可写区：离散输入与输入寄存器是只读的。 */
  readonly writable?: true
  /**
   * 传统引用号的起点（`40001` = 保持寄存器 0 号）。
   *
   * 只用于「寄存器编号」这一种显示口径：PDU 偏移是零基，寄存器编号是一基，
   * 传统引用号再叠一个区段前缀。三个口径的换算只有 `modbusReferenceOf()` 一份。
   */
  readonly referenceBase: number
}

/**
 * 四个存储区。顺序即下拉顺序（也是现场点表从位到字的顺序）。
 *
 * 内部 `MODBUS_AREA_ROWS` 保留字面量类型（`as const satisfies`）只为了推出驱动短名联合
 * {@link ModbusDriverArea}；对外仍以 `ModbusAreaSpec[]` 的宽视图导出，
 * 这样 `bit` / `writable` 这类可选字段在消费方是「可能没有」而不是「某些条目没有」。
 * 驱动侧因此不需要再手写一遍 `"coil" | "discrete" | …` —— 那正是「词汇表第二份」。
 */
const MODBUS_AREA_ROWS = [
  {
    value: "coil",
    label: "线圈（01 / 05 / 15）",
    driver: "coil",
    readCode: 1,
    bit: true,
    writable: true,
    referenceBase: 1,
  },
  {
    value: "discrete-input",
    label: "离散输入（02）",
    driver: "discrete",
    readCode: 2,
    bit: true,
    referenceBase: 10001,
  },
  {
    value: "holding-register",
    label: "保持寄存器（03 / 06 / 16）",
    driver: "holding",
    readCode: 3,
    writable: true,
    referenceBase: 40001,
  },
  {
    value: "input-register",
    label: "输入寄存器（04）",
    driver: "input",
    readCode: 4,
    referenceBase: 30001,
  },
] as const satisfies readonly ModbusAreaSpec[]

/** 区表（接口视图）。 */
export const MODBUS_AREA_SPECS: readonly ModbusAreaSpec[] = MODBUS_AREA_ROWS

/** 驱动内部区名（`coil` / `discrete` / `holding` / `input`）。 */
export type ModbusDriverArea = (typeof MODBUS_AREA_ROWS)[number]["driver"]

/**
 * 驱动内部区名清单，顺序与区表一致（`coil` / `discrete` / `holding` / `input`）。
 *
 * 驱动侧只按这份清单校验与遍历；顺序变化会影响 `MODBUS_AREAS` 对外暴露的顺序，
 * 所以它跟着区表走，不在驱动里另定义。
 */
export const MODBUS_DRIVER_AREAS = MODBUS_AREA_ROWS.map((row) => row.driver)

export function modbusAreaSpecOf(value: string): ModbusAreaSpec | undefined {
  return MODBUS_AREA_SPECS.find((spec) => spec.value === value)
}

/**
 * 区名归一 → 规范区名；不认识的返回 `undefined`。
 *
 * 同时收驱动短名（`holding`/`input`/`discrete`）与手册数字段（`0`/`1`/`3`/`4`）：
 * 存量地址里两种写法都有，归一只能在这里做一次。
 */
export function modbusAreaNameOf(value: string): ModbusAreaName | undefined {
  const key = value.trim()
  const spec = MODBUS_AREA_SPECS.find((item) => item.value === key)
  if (spec !== undefined) return spec.value
  const alias =
    key === "holding" || key === "4"
      ? "holding-register"
      : key === "input" || key === "3"
        ? "input-register"
        : key === "discrete" || key === "1"
          ? "discrete-input"
          : key === "0"
            ? "coil"
            : undefined
  return alias
}

/**
 * 区名（规范名 / 驱动短名 / 手册数字段）→ **驱动内部短名**。
 *
 * 归一只有一处（{@link modbusAreaNameOf}），短名只有一处（区表的 `driver` 字段）。
 * 返回 `undefined` 时调用方必须报错：猜一个默认区会读回另一个区的值，质量还是 good。
 */
export function modbusDriverAreaOf(value: string): ModbusDriverArea | undefined {
  const name = modbusAreaNameOf(value)
  if (name === undefined) return undefined
  return modbusAreaSpecOf(name)?.driver as ModbusDriverArea | undefined
}

/** 位区（线圈 / 离散输入）：只能 BOOL。 */
export function isModbusBitArea(value: string): boolean {
  return modbusAreaSpecOf(value)?.bit === true
}

/** 可写区（线圈 / 保持寄存器）。 */
export function isModbusWritableArea(value: string): boolean {
  return modbusAreaSpecOf(value)?.writable === true
}

/**
 * 串行帧允许的数据位数。
 *
 * RTU 帧是定长 8 位字符；ASCII 帧允许 7 位（1 起始 + 7 数据 + 校验 + 停止）。
 * 5 / 6 位在任何一种 Modbus 帧上都没有意义 —— 但串口层（`transportParametersOf`）
 * 是协议无关的，它必须接受全部四档（别的串口协议会用）。
 *
 * 所以「Modbus 上哪几档合法」属于帧格式的知识，跟站号区间一样只能在这里回答：
 * 页面据此收窄下拉，而 `parsePlcUri()` 仍然按串口层声明的四档放行
 * （存量连接里写了 5 位也不会在升级后被拒）。
 */
export const MODBUS_SERIAL_DATA_BITS: Readonly<Record<"rtu" | "ascii", readonly string[]>> = {
  rtu: ["8"],
  ascii: ["7", "8"],
}

/** 协议名 → 该协议串行帧允许的数据位数；不是 Modbus 串行帧时返回 `undefined`。 */
export function modbusSerialDataBitsOf(protocol: string): readonly string[] | undefined {
  const framing = modbusFramingOf(protocol)
  if (framing === undefined || framing === "mbap") return undefined
  return MODBUS_SERIAL_DATA_BITS[framing]
}

/**
 * 寄存器编号口径。三个名字与现场的三本手册一一对应：
 *
 * - `pdu0`：**PDU 偏移**，零基（报文里的那个数）；
 * - `pdu1`：**寄存器编号**，一基（很多设备手册从 1 数）；
 * - `modicon`：**传统引用号**，一基 + 区段前缀（`40001`）。
 *
 * 这三个只有显示不同，存进数据库的**永远是** `pdu0`。所以换算只在这两个方向做，
 * 业务侧不要自己 `+1` / `+40001`。
 */
export const MODBUS_DIALECTS = ["pdu0", "pdu1", "modicon"] as const

export type ModbusDialect = (typeof MODBUS_DIALECTS)[number]

/**
 * 传统引用号的区内偏移上界：`09999` 之后就是下一个区段，再往上是 `4xxxx` 的
 * 另一套编号，`offset + 40001` 会撞进别人的区段。
 */
export const MODBUS_REFERENCE_MAX_OFFSET = 9998

/**
 * PDU 偏移 → 显示口径。
 *
 * 越界的传统引用号**报错**而不是截断：界面上显示的 `40001` 一旦被当成偏移存回去，
 * 读的就是另一个寄存器，而质量仍然是 good。
 */
export function modbusReferenceOf(
  offset: number,
  area: string,
  dialect: ModbusDialect,
): number {
  if (dialect === "pdu0") return offset
  if (dialect === "pdu1") return offset + 1
  const spec = modbusAreaSpecOf(area)
  if (spec === undefined) throw new Error(`未知的 Modbus 存储区：${area}`)
  if (offset < 0 || offset > MODBUS_REFERENCE_MAX_OFFSET) {
    throw new Error(
      `传统引用号仅支持区内偏移 0 至 ${MODBUS_REFERENCE_MAX_OFFSET}，请切换 PDU 地址口径`,
    )
  }
  return spec.referenceBase + offset
}

/** 显示口径 → PDU 偏移。范围由调用方按「单次请求容量」再校验一次。 */
export function modbusOffsetOf(value: number, area: string, dialect: ModbusDialect): number {
  if (dialect === "pdu0") return value
  if (dialect === "pdu1") return value - 1
  const spec = modbusAreaSpecOf(area)
  if (spec === undefined) throw new Error(`未知的 Modbus 存储区：${area}`)
  return value - spec.referenceBase
}

/**
 * Modbus 单次请求的容量与地址空间上界。
 *
 * 数字直接来自协议规范（《Modbus Application Protocol》的读请求数量上限）：
 * - 读线圈 / 离散输入一次最多 **2000 位**；
 * - 读寄存器一次最多 **125 个**（250 字节，留出 MBAP 头）；
 * - 地址空间是一整字（0..65535）。
 *
 * 编辑器用它提前拦住「配了就一定失败」的点位，驱动用它切段。两份各写一个数字的话，
 * 边界上的数组点位会「保存成功、采集一直 bad」—— 现场最容易误判成设备问题。
 */
export const MODBUS_ADDRESS_LIMITS = {
  /** 单次读位请求的最大位数。 */
  maxBitsPerRequest: 2000,
  /** 单次读寄存器请求的最大寄存器数。 */
  maxRegistersPerRequest: 125,
  /** 地址空间上界（含）：协议偏移是一整字。 */
  maxOffset: 0xffff,
} as const
