/**
 * 协议族 / 系列：界面把协议摆成「厂商族 → 具体系列」两级时用的**唯一一份**分组表。
 *
 * ## 这不是第二份协议清单
 *
 * 协议是否存在、叫什么、能不能换算地址，仍然只由 {@link PLC_PROTOCOLS} 回答
 * （`tests/plc4x-address.test.ts` 与 `tests/protocol-families.test.ts` 两处钉住闭合）。
 * 本文件只回答一件界面问题：**同族里哪几个变体应该收在一个标题下**。
 *
 * ## 为什么必须住在库里
 *
 * 同一族里的成员只差一个后缀：`modbus-rtu` 与 `modbus-rtu-over-tcp`、
 * `melsec-mc-tcp` 与 `melsec-mc-udp`。摊成一张平铺下拉时，选错档位的症状
 * 不是「报错」，而是「连不上 / 握手协商失败 / 读到错位数据」，而名字只差几个字母。
 * 分组属于协议事实（谁和谁是同一族、族里先列谁），不该由每个页面各抄一张表 ——
 * 抄出来的第二份迟早漏掉新加的变体，症状是「新协议在界面上找不到」。
 *
 * ## 系列文案的边界
 *
 * `series` 是**第二列的显示名**，不是协议名：S7 只有一个协议
 * `siemens-s7-200smart`，系列写「S7-200 SMART / 1200 / 1500 / 300 / 400」，
 * 因为机型（连接参数 `model`）在同一驱动内解释 PDU 与字符串头。真正的协议名仍是
 * `protocol` 字段，落库、拼 URI、查驱动都只认它。
 */
import type { PlcProtocolName } from "./protocols.ts"
import { normalizeProtocolName } from "./uri.ts"

/** 族里的一个变体：协议规范名 + 第二列的显示名。 */
export interface PlcProtocolVariant {
  readonly protocol: PlcProtocolName
  /**
   * 级联器第二列的文案。
   *
   * 写「用户在这一步要区分的东西」，不是协议名本身：
   * 传输变体写 `TCP` / `RTU（串口）`，S7 写机型档位，MC 写帧形态 + 传输。
   */
  readonly series: string
}

/** 一个协议族：标题 + 成员（顺序就是界面上的顺序）。 */
export interface PlcProtocolFamily {
  readonly id: string
  readonly label: string
  readonly variants: readonly PlcProtocolVariant[]
}

/**
 * 分组表。族与成员都按**现场出现频率**排，不按字母序：
 * 水处理现场 Modbus 与 S7 最多，三菱 / 欧姆龙其次，GE 少见。
 *
 * 加一个内置协议时，这里必须同步加一条（`tests/protocol-families.test.ts` 会红）；
 * **不要**在业务包里给新协议补一张「族→协议」的映射，那样库里加协议、界面仍选不到。
 */
export const PLC_PROTOCOL_FAMILIES: readonly PlcProtocolFamily[] = [
  {
    id: "modbus",
    label: "Modbus",
    variants: [
      { protocol: "modbus-tcp", series: "TCP" },
      { protocol: "modbus-udp", series: "UDP" },
      { protocol: "modbus-rtu", series: "RTU" },
      { protocol: "modbus-rtu-over-tcp", series: "RTU over TCP" },
      { protocol: "modbus-ascii", series: "ASCII" },
      { protocol: "modbus-ascii-over-tcp", series: "ASCII over TCP" },
    ],
  },
  {
    id: "siemens",
    label: "Siemens S7",
    // 合并后只有一个协议：机型是连接参数 `model`，不再靠协议名分档。
    // 级联器因此只出现一行（S7-200 SMART / 1200 / 1500 / 300 / 400 共用它）。
    variants: [
      { protocol: "siemens-s7-200smart", series: "S7-200 SMART / 1200 / 1500 / 300 / 400" },
    ],
  },
  {
    id: "melsec",
    label: "Mitsubishi MC (MELSEC)",
    variants: [
      { protocol: "melsec-mc-tcp", series: "3E binary · TCP" },
      { protocol: "melsec-mc-udp", series: "3E binary · UDP" },
      { protocol: "melsec-mc-ascii-tcp", series: "3E ASCII · TCP" },
      { protocol: "melsec-mc-ascii-udp", series: "3E ASCII · UDP" },
    ],
  },
  {
    id: "omron",
    label: "Omron FINS",
    variants: [
      { protocol: "omron-fins-tcp", series: "FINS/TCP" },
      { protocol: "omron-fins-udp", series: "FINS/UDP" },
    ],
  },
  {
    id: "ge",
    label: "GE SRTP",
    variants: [{ protocol: "ge-srtp", series: "SRTP" }],
  },
  {
    id: "mewtocol",
    label: "Panasonic MEWTOCOL",
    variants: [{ protocol: "mewtocol", series: "MEWTOCOL-COM · TCP" }],
  },
  {
    id: "bacnet",
    label: "BACnet/IP",
    variants: [{ protocol: "bacnet", series: "BACnet/IP · UDP" }],
  },
  {
    id: "mtsics",
    label: "Mettler-Toledo MT-SICS",
    variants: [{ protocol: "mtsics", series: "MT-SICS · TCP" }],
  },
  {
    id: "ab",
    label: "Rockwell EtherNet/IP",
    variants: [{ protocol: "ab-eth", series: "CIP · TCP" }],
  },
  {
    id: "fanuc",
    label: "FANUC FOCAS / DBP",
    variants: [{ protocol: "fanuc", series: "CNC status · TCP" }],
  },
  {
    id: "can",
    label: "CAN 总线",
    variants: [
      { protocol: "can-tcp", series: "原始帧 · TCP" },
      { protocol: "can-udp", series: "原始帧 · UDP" },
      { protocol: "can", series: "原始帧 · 串口" },
    ],
  },
  {
    id: "dlt645",
    label: "DL/T 645 电能表",
    // 表计协议与 PLC 的区别只在「一总线多表」：表号在点位地址里，连接对应一条物理总线。
    variants: [
      { protocol: "dlt645", series: "2007 版 · RS-485" },
      { protocol: "dlt645-over-tcp", series: "2007 版 · 串口服务器透传" },
    ],
  },
  {
    id: "cjt188",
    label: "CJ/T 188 水表 / 热量表",
    variants: [
      { protocol: "cjt188", series: "RS-485" },
      { protocol: "cjt188-over-tcp", series: "采集终端透传" },
    ],
  },
]

/** 族 id → 族定义；未登记返回 `undefined`（调用方自己决定回落到哪一组）。 */
const FAMILY_BY_PROTOCOL: ReadonlyMap<string, PlcProtocolFamily> = new Map(
  PLC_PROTOCOL_FAMILIES.flatMap((family) =>
    family.variants.map((variant) => [variant.protocol, family] as const),
  ),
)

/** 协议规范名 → 所属变体（含系列文案）。 */
const VARIANT_BY_PROTOCOL: ReadonlyMap<string, PlcProtocolVariant> = new Map(
  PLC_PROTOCOL_FAMILIES.flatMap((family) =>
    family.variants.map((variant) => [variant.protocol, variant] as const),
  ),
)

/**
 * 任意写法（`plc4x:s7` / `S7-200SMART` / `melsec`）→ 所属族。
 *
 * 归一必须走 {@link normalizeProtocolName}：页面里再写一遍别名表，就会与
 * `parsePlcUri()` 分叉，症状是「库里认、界面分错组」。
 */
export function protocolFamilyOf(raw: string): PlcProtocolFamily | undefined {
  return FAMILY_BY_PROTOCOL.get(normalizeProtocolName(raw))
}

/** 任意写法 → 族里的变体（系列文案）。 */
export function protocolVariantOf(raw: string): PlcProtocolVariant | undefined {
  return VARIANT_BY_PROTOCOL.get(normalizeProtocolName(raw))
}

/** 族 id 是否已登记（业务侧拼 i18n 键、做白名单时用，不代替 `protocolFamilyOf`）。 */
export function isPlcProtocolFamily(id: string): boolean {
  return PLC_PROTOCOL_FAMILIES.some((family) => family.id === id)
}

/**
 * 分组结果里的一项：第二列文案 + 协议规范名 + 调用方传进来的原始对象。
 *
 * `protocol` 是归一之后的规范名（`siemens-s7-200smart`），族内排序按它查族表里的序；
 * 不要把 `series` 当身份 —— 那是给人看的文案，两族之间甚至可能撞词。
 */
export interface ProtocolFamilyLeaf<V> {
  readonly protocol: string
  readonly series: string
  readonly item: V
}

/** 一个非空族：族 id、默认标题、成员（顺序即族表里的成员顺序）。 */
export interface ProtocolFamilyGroup<V> {
  readonly id: string
  readonly label: string
  readonly leaves: readonly ProtocolFamilyLeaf<V>[]
}

/** 调用方对每一项给出的最小身份：任意写法的协议名 + 不在族表里时的回退标题。 */
export interface ProtocolFamilyIdentity {
  readonly protocol: string
  readonly label: string
}

export interface ProtocolFamilyGroupOptions {
  /** 未登记协议（MQTT / OPC UA 这类非 PLC4X 协议）收进哪一组；缺省 `Other protocols`。
   * 界面按自己的语言传文案，库给英文兜底。 */
  readonly otherLabel?: string
}

/**
 * 把任意条目按族分组，供级联选择器渲染。
 *
 * **为什么要一个泛型函数而不是让页面自己 reduce**：族表、族顺序、系列文案都只该有一份。
 * 页面各写一遍分组的症状不是报错，而是「新加的协议在某人维护的那个页面里找不到」。
 *
 * 规则：
 * - 已登记协议按 {@link PLC_PROTOCOL_FAMILIES} 的族顺序输出，空族丢弃；
 * - 族内成员按**族表里的成员顺序**排，不按调用方的顺序：驱动目录是按 `code` 排序的
 *   （`modbus-ascii` 会排在 `modbus-tcp` 前面），照搬过去界面上就是「ASCII → RTU → TCP」，
 *   现场最常用的 TCP 落到最后一条。稳定排序，所以同协议的两个实现仍保持调用方给的先后。
 * - 未登记协议（MQTT / OPC UA / 存量实现）收进最后一组，第二列用调用方给的 `label`；
 * - **不按协议名去重**：同一个协议可能有两个实现（新旧驱动并存），丢掉一个等于
 *   让用户在界面上选不到那个实现。是否去重由调用方按自己的业务判据决定。
 *
 * `identify()` 里的 `protocol` 可以是任意写法（`plc4x:s7` / `S7-200SMART` / `melsec`），
 * 归一只有 {@link normalizeProtocolName} 一份。
 */
export function groupByProtocolFamily<V>(
  items: readonly V[],
  identify: (item: V) => ProtocolFamilyIdentity,
  options: ProtocolFamilyGroupOptions = {},
): readonly ProtocolFamilyGroup<V>[] {
  const buckets = new Map<string, ProtocolFamilyLeaf<V>[]>()
  const others: ProtocolFamilyLeaf<V>[] = []

  for (const item of items) {
    const identity = identify(item)
    const family = protocolFamilyOf(identity.protocol)
    const variant = protocolVariantOf(identity.protocol)
    if (family === undefined || variant === undefined) {
      others.push({ protocol: identity.protocol, series: identity.label, item })
      continue
    }
    const leaves = buckets.get(family.id) ?? []
    leaves.push({ protocol: variant.protocol, series: variant.series, item })
    buckets.set(family.id, leaves)
  }

  const groups: ProtocolFamilyGroup<V>[] = []
  for (const family of PLC_PROTOCOL_FAMILIES) {
    const leaves = buckets.get(family.id)
    if (leaves === undefined || leaves.length === 0) continue
    const order = new Map<string, number>(
      family.variants.map((variant, index) => [variant.protocol, index] as const),
    )
    // 稳定排序：`Array.prototype.sort` 在 ES2019 起是稳定的，同协议的两个实现保持原先后。
    groups.push({
      id: family.id,
      label: family.label,
      leaves: leaves.sort(
        (left, right) =>
          (order.get(left.protocol) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(right.protocol) ?? Number.MAX_SAFE_INTEGER),
      ),
    })
  }
  if (others.length > 0) {
    groups.push({ id: "other", label: options.otherLabel ?? "Other protocols", leaves: others })
  }
  return groups
}
