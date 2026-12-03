/**
 * 三菱 / 欧姆龙 / GE 的**设备区表**（协议名、中文标题、分类、别名）。
 *
 * ## 为什么必须在库里
 *
 * 这张表同时被三处消费，而且三处各自回答过同一个问题：
 *
 * | 消费方 | 用它做什么 | 早先的副本 |
 * | --- | --- | --- |
 * | 驱动地址解析 | 区名合法吗？位设备还是字设备？编号按几进制？ | `backend/drivers/*.ts` 各一份 Set |
 * | 平台地址换算 | 同上（PLC4X 语法 → 驱动写法） | 业务包 `address-converter.ts` 又一份 |
 * | 点位编辑器 | 下拉里列哪些区、BOOL 要不要位号 | 前端 `protocolAddress.ts` 第三份 |
 *
 * 三份里任意一份漏改的症状都是**静默**的：下拉里没有的区配不上、字设备配成 BOOL
 * 读回来是一段错位数据，或者十六进制设备被按十进制解析。所以表只放在这里，
 * 由 `shared/plc4x-address.ts` 与前端同时消费。
 *
 * ## 分类字段的语义（互斥，不是层级）
 *
 * - `boolOnly`：**位设备**，只能按 BOOL 访问（三菱的 `M` / `X` / `Y`）。配成 INT 是错误。
 * - `wordOnly`：**字设备**，只能按字访问；BOOL 必须写到位号（三菱的 `D` / `W`，
 *   GE 的 `R` / `AI` / `AQ`）。三菱的字设备连位号都没有，GE 的字区则不允许位读。
 * - 两者都不标：欧姆龙的区（`D100.3` 这种「字 + 位号」是常态，两种访问都合法）。
 * - `hex`：编号按十六进制解析（三菱 `X1F` = 31）。按十进制读会把 `D1F` 截成 `D1`。
 * - `aliasOf`：列表项是**别名**，解析时归一到 `aliasOf` 指向的规范区。
 *   别名留在表里是因为下拉要显示它们（现场口头就叫 `DM100`），但分类只认规范区。
 *
 * 标签是中文展示文案，与 `connectionParameters[].title` 同一处置（那张表也带中文标题）：
 * 它是「给现场看的协议词汇」，不是业务文案，不需要走 i18n 词条。
 */

/** 三族由本包驱动直接寻址的设备（不是所有协议：Modbus 用功能码、S7 用 DB/位区）。 */
export const PLC_DEVICE_FAMILIES = ["melsec", "omron", "ge"] as const

export type PlcDeviceFamily = (typeof PLC_DEVICE_FAMILIES)[number]

export interface PlcAreaSpec {
  /** 区名（现场写进地址里的那个）。 */
  readonly value: string
  /** 中文标题，下拉与提示直接用。 */
  readonly label: string
  /** 别名区：解析时归一到这个规范区。 */
  readonly aliasOf?: string
  /** 位设备：只能按 BOOL 访问。 */
  readonly boolOnly?: true
  /** 字设备：只能按字访问，BOOL 必须写位号。 */
  readonly wordOnly?: true
  /** 编号按十六进制解析。 */
  readonly hex?: true
}

/**
 * 三族的区表。顺序即下拉顺序：先字设备再位设备（与现场点表的阅读习惯一致）。
 *
 * 三菱的 `W` / `SW` 同时是**字设备**与**十六进制编号**：两个字段都要标，
 * 少标一个就会把 `W1F` 读成 `W1`（十进制）或把 `W` 当成位设备。
 */
export const PLC_DEVICE_AREAS: Readonly<Record<PlcDeviceFamily, readonly PlcAreaSpec[]>> = {
  melsec: [
    { value: "D", label: "D 数据寄存器", wordOnly: true },
    { value: "SD", label: "SD 特殊寄存器", wordOnly: true },
    { value: "W", label: "W 字继电器（十六进制）", wordOnly: true, hex: true },
    { value: "SW", label: "SW 特殊字（十六进制）", wordOnly: true, hex: true },
    { value: "R", label: "R 文件寄存器", wordOnly: true },
    { value: "Z", label: "Z 变址", wordOnly: true },
    { value: "ZR", label: "ZR 文件寄存器", wordOnly: true },
    { value: "TN", label: "TN 定时器当前值", wordOnly: true },
    { value: "SN", label: "SN 计数器当前值", wordOnly: true },
    { value: "CN", label: "CN 计数器当前值", wordOnly: true },
    { value: "M", label: "M 辅助继电器", boolOnly: true },
    { value: "X", label: "X 输入继电器（十六进制）", boolOnly: true, hex: true },
    { value: "Y", label: "Y 输出继电器（十六进制）", boolOnly: true, hex: true },
    { value: "SM", label: "SM 特殊继电器", boolOnly: true },
    { value: "S", label: "S 步进继电器", boolOnly: true },
    { value: "L", label: "L 锁存继电器", boolOnly: true },
    { value: "F", label: "F 编辑器继电器", boolOnly: true },
    { value: "V", label: "V 梯形图继电器", boolOnly: true },
    { value: "B", label: "B 继电器（十六进制）", boolOnly: true, hex: true },
    { value: "SB", label: "SB 特殊继电器（十六进制）", boolOnly: true, hex: true },
    { value: "DX", label: "DX 继电器（十六进制）", boolOnly: true, hex: true },
    { value: "DY", label: "DY 继电器（十六进制）", boolOnly: true, hex: true },
    { value: "TS", label: "TS 定时器触点", boolOnly: true },
    { value: "TC", label: "TC 定时器线圈", boolOnly: true },
    { value: "SS", label: "SS 步进触点", boolOnly: true },
    { value: "SC", label: "SC 步进线圈", boolOnly: true },
    { value: "CS", label: "CS 计数器触点", boolOnly: true },
    { value: "CC", label: "CC 计数器线圈", boolOnly: true },
  ],
  omron: [
    { value: "CIO", label: "CIO 输入输出继电器" },
    { value: "W", label: "W 内部继电器" },
    { value: "H", label: "H 保持继电器" },
    { value: "A", label: "A 辅助继电器" },
    { value: "D", label: "D 数据存储器" },
    { value: "EM", label: "EM 扩展数据存储器" },
    { value: "T", label: "T 定时器" },
    { value: "CNT", label: "CNT 计数器" },
    // 别名：现场口头写法，下拉里要能看到，解析时归一到上面八个规范区。
    { value: "DM", label: "DM（D 的别名）", aliasOf: "D" },
    { value: "C", label: "C（CIO 的别名）", aliasOf: "CIO" },
    { value: "WR", label: "WR（W 的别名）", aliasOf: "W" },
    { value: "HR", label: "HR（H 的别名）", aliasOf: "H" },
    { value: "AR", label: "AR（A 的别名）", aliasOf: "A" },
    { value: "E", label: "E（EM 的别名）", aliasOf: "EM" },
    { value: "TIM", label: "TIM（T 的别名）", aliasOf: "T" },
  ],
  ge: [
    { value: "R", label: "R 寄存器", wordOnly: true },
    { value: "AI", label: "AI 模拟输入", wordOnly: true },
    { value: "AQ", label: "AQ 模拟输出", wordOnly: true },
    { value: "I", label: "I 输入位" },
    { value: "Q", label: "Q 输出位" },
    { value: "M", label: "M 内部位" },
    { value: "T", label: "T 定时器位" },
    { value: "S", label: "S 状态位" },
    { value: "G", label: "G 全局位" },
    { value: "SA", label: "SA 特殊位" },
    { value: "SB", label: "SB 特殊位" },
    { value: "SC", label: "SC 特殊位" },
  ],
}

/** 别名 → 规范区（只有欧姆龙有别名）。 */
export function plcAreaAliasesOf(family: PlcDeviceFamily): Readonly<Record<string, string>> {
  const aliases: Record<string, string> = {}
  for (const spec of PLC_DEVICE_AREAS[family]) {
    if (spec.aliasOf !== undefined) aliases[spec.value] = spec.aliasOf
  }
  return aliases
}

/**
 * 区名 → 规范区定义（别名先归一）。
 *
 * 返回 `undefined` 表示这个区不存在，调用方必须报错而不是猜一个默认区：
 * 猜错的症状是「配了地址，读回来是另一个区的值，质量还是 good」。
 */
export function plcAreaOf(
  family: PlcDeviceFamily,
  name: string,
): PlcAreaSpec | undefined {
  const text = name.trim().toUpperCase()
  const alias = PLC_DEVICE_AREAS[family].find((spec) => spec.value === text)?.aliasOf
  const canonical = alias ?? text
  return PLC_DEVICE_AREAS[family].find((spec) => spec.aliasOf === undefined && spec.value === canonical)
}

/** 位设备（只能 BOOL）。 */
export function bitOnlyAreasOf(family: PlcDeviceFamily): readonly string[] {
  return PLC_DEVICE_AREAS[family].filter((spec) => spec.boolOnly === true).map((spec) => spec.value)
}

/** 字设备（BOOL 必须写位号 / 不允许位读）。 */
export function wordOnlyAreasOf(family: PlcDeviceFamily): readonly string[] {
  return PLC_DEVICE_AREAS[family].filter((spec) => spec.wordOnly === true).map((spec) => spec.value)
}

/** 十六进制编号的区。 */
export function hexAreasOf(family: PlcDeviceFamily): readonly string[] {
  return PLC_DEVICE_AREAS[family].filter((spec) => spec.hex === true).map((spec) => spec.value)
}

/** 该区的编号按几进制解析（默认十进制）。 */
export function plcAreaRadixOf(family: PlcDeviceFamily, name: string): 10 | 16 {
  return plcAreaOf(family, name)?.hex === true ? 16 : 10
}

/**
 * 三族设备号的合法区间（**含端点**）。
 *
 * 区间由协议决定：三菱 3E 帧的设备号是 3 字节，FINS 的字地址是 2 字节（再大就会被
 * 截断成另一个地址），GE 的点表按 1 起数。编辑器与地址换算必须读同一份 —— 两份各写
 * 一个上界的症状是「编辑器放行、驱动拒绝」，用户只看到保存后采集一直 bad。
 */
export const PLC_AREA_LIMITS = {
  melsec: { min: 0, max: 0xffffff, label: "设备号" },
  omron: { min: 0, max: 0xffff, label: "字地址" },
  // GE 的报文编号是 1 起（`R1` 是第一个寄存器），上界按点表容量取 65536。
  ge: { min: 1, max: 65536, label: "编号" },
} as const satisfies Record<PlcDeviceFamily, { min: number; max: number; label: string }>
