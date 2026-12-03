/**
 * **平台点位地址**里能写的区（不是驱动内部区表）。
 *
 * ## 与 `plc-areas.ts` 的分工
 *
 * - `plc-areas.ts` 回答「三菱 / 欧姆龙 / GE 的哪个设备区怎么解析」——驱动的地盘；
 * - 本文件回答「点位编辑器里，Modbus / S7 各能选哪些区、各自什么属性」——平台地址语法的地盘。
 *
 * 两份都必须住在库里：区名、位区/字区、能不能写都是协议事实。早先业务包的点位编辑器
 * 各抄了一份（`modbusAreas` / `s7Areas`），漏改的症状是「下拉里选得到、保存后被驱动拒」，
 * 或者反过来「驱动支持、编辑器不给选」，两种都不报错。
 *
 * 三菱 / 欧姆龙的区表在 `plc-areas.ts`，这里只补 Modbus 与 S7 这两个不按设备区寻址的协议。
 */

/** S7 的点位区。`DB` 带块号，其余区名直接进地址。 */
export const S7_POINT_AREAS = ["DB", "M", "I", "Q"] as const

export type S7PointArea = (typeof S7_POINT_AREAS)[number]

export interface S7AreaSpec {
  readonly value: S7PointArea
  readonly label: string
  /** 该区需要块号（只有 DB）。 */
  readonly block?: true
}

export const S7_AREA_SPECS: readonly S7AreaSpec[] = [
  { value: "DB", label: "数据块 DB", block: true },
  { value: "M", label: "标志区 M" },
  { value: "I", label: "输入区 I" },
  { value: "Q", label: "输出区 Q" },
]

export function s7AreaSpecOf(value: string): S7AreaSpec | undefined {
  const key = value.trim().toUpperCase()
  return S7_AREA_SPECS.find((spec) => spec.value === key)
}

/**
 * S7 点位地址的范围常量。
 *
 * 与驱动 `parseSiemensAddress()` 的口径必须一致：块号到 64000（S7 的 DB 编号上界），
 * 位号 0..7（一个字节内）。两份各写一个上界的症状是「编辑器放行、驱动拒绝」，
 * 用户只看到保存后采集一直 bad。
 */
export const S7_ADDRESS_LIMITS = {
  /**
   * 字节偏移上界。
   *
   * S7 数据项里的地址字段是 3 字节的**位**地址（`byteAddress * 8 + bit`），
   * 所以字节偏移最多 `0xffffff >> 3 = 0x1fffff`（2097151）：再加 1 个字节，
   * `*8` 就会溢出 24 位、被驱动组帧截断成点表开头的另一个地址 —— 读回别人的值
   * 而质量仍是 good。这个数不是随手取的上界，**不要**「顺手放宽」。
   */
  maxOffset: 0xffffff >> 3,
  minBlock: 1,
  maxBlock: 64000,
  maxBit: 7,
} as const
