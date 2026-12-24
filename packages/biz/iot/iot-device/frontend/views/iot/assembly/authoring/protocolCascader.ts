/**
 * 协议选择器的**选项树**：厂家目录 → 中文协议名 → 驱动。
 *
 * 为什么先落成纯函数再给组件用：级联选项的形状（哪一级可点、value 是谁、搜索命中什么）
 * 是能被单测钉住的判据，而组件测试要起浏览器。分组本身只有一份实现，在
 * `@zjarlin/plc4x-ts/shared` 的 `groupByProtocolFamily()` 里 —— 这里只做
 * 「驱动对象 → 级联节点」的投影，不复制族表。
 *
 * ## 两级、只有末级可选
 *
 * 用户要选的是**协议变体**（`modbus-rtu` 还是 `modbus-rtu-over-tcp`），族只是归类
 * （西门子 / 松下 / 三菱电机；Modbus / BACnet 这类无厂家标准按协议名归类）。所以族节点带
 * `kind: 'family'` 且**不参与选中**
 * （组件用 `checkStrictly: false`），末级 `kind: 'protocol'` 的值就是 `driverId`，
 * 与原来下拉的取值逐字一致 —— 落库字段、`driverId` 比对、`protocolCode` 派生都不用改。
 *
 * ## 顺序与搜索
 *
 * 族的先后、族内成员的先后都由库的 `PLC_PROTOCOL_FAMILIES` 决定（`groupByProtocolFamily()`
 * 会按它重排），页面不排序：驱动目录是 `code` 字母序的，照搬会把 `ASCII` 排到 `TCP` 前面。
 * 末级 `label` 可由页面的 `protocols` 文案覆盖成中文协议名（缺省回落库里的系列文案）。
 * 末级的 `keywords` 汇总了族名（中英两套）、系列、显示名、协议名、驱动 id、传输与能力词，
 * 因为组件库默认只比显示路径，「s7-200smart」「订阅」这类现场说法会一条都搜不到。
 */
import { groupByProtocolFamily, normalizeProtocolName } from '@zjarlin/plc4x-ts/shared'

import type { DriverDescriptor } from '../shared/types'

/**
 * 级联器的一级/二级节点。
 *
 * 候选行只渲染 `label`：选协议这一步要回答的是「哪一族、哪一档」，传输与能力词
 * 属于使用协议时才关心的信息。它们只进 `keywords`，让搜索仍然命中，但不显示。
 */
export interface ProtocolCascaderNode {
  value: string
  label: string
  kind: 'family' | 'protocol'
  /** 小写化的搜索文本：协议名、驱动 id、传输、能力词都在里面。 */
  keywords: string
  children?: ProtocolCascaderNode[]
}

/** 族节点的 value 前缀：与末级的 `driverId` 不可能撞车（driverId 里没有 `family:`）。 */
export const FAMILY_VALUE_PREFIX = 'family:'

export interface ProtocolCascaderLabels {
  /** 厂家/协议族 id → 显示名；缺省回落到库里的英文族名。 */
  readonly family: Readonly<Record<string, string>>
  /** 规范协议名 → 界面显示名；缺省回落到库里的系列文案。 */
  readonly protocols?: Readonly<Record<string, string>>
  /** 未登记协议（MQTT / OPC UA / 存量实现）那一组的标题。 */
  readonly other: string
  /**
   * 能力词（`READ` / `WRITE` / `OBSERVE` …）在界面上的译法。
   *
   * 只进搜索文本、不影响显示：现场资料与用户口语是「读取」「订阅」，而驱动声明里是
   * 英文码，不并进来时搜「订阅」会一条都命中不了。
   */
  readonly operations?: Readonly<Record<string, string>>
}

export function protocolCascaderOptions(
  drivers: readonly DriverDescriptor[],
  labels: ProtocolCascaderLabels,
): ProtocolCascaderNode[] {
  const groups = groupByProtocolFamily(
    drivers,
    (driver) => ({
      // `code` 是协议自己的名字（`siemens-s7-200smart` / `MODBUS_RTU`），`driverId` 是实现的标识
      // （`plc4x:siemens-s7-200smart`）。归一函数两者都认，优先用 code，缺失时再退回 driverId。
      protocol: driver.code || driver.driverId,
      label: driver.name,
    }),
    { otherLabel: labels.other },
  )

  return groups.map((group) => {
    const familyLabel = labels.family[group.id] ?? group.label
    return {
      value: `${FAMILY_VALUE_PREFIX}${group.id}`,
      label: familyLabel,
      kind: 'family' as const,
      // 族节点不参与搜索命中（级联器在 `checkStrictly: false` 下只把末级列进候选），
      // 它的名字并进成员的 `keywords`：搜「西门子」要能落到 S7 的两条系列上。
      keywords: '',
      children: group.leaves.map((leaf) => {
        const driver = leaf.item
        const protocolLabel = labels.protocols?.[leaf.protocol] ?? leaf.series
        return {
          value: driver.driverId,
          label: protocolLabel,
          kind: 'protocol' as const,
          keywords: [
            // 族名既是英文兜底（`Siemens S7`）也是界面语言里的标题（`西门子 S7`），
            // 两套都收：现场资料上写的可能是一半中文一半英文。
            group.label,
            familyLabel,
            leaf.series,
            protocolLabel,
            driver.name,
            driver.code,
            driver.driverId,
            ...(driver.transports ?? []),
            ...(driver.operations ?? []),
            ...(driver.operations ?? []).map((item) => labels.operations?.[item] ?? ''),
          ]
            .join(' ')
            .toLowerCase(),
        }
      }),
    }
  })
}

/**
 * 已选 `driverId` → 级联路径。
 *
 * 路径找不到时返回空数组：存量装配里可能留着已经隐藏的协议（Kotlin 时期目录项），
 * 这时**不要**临时编一个节点出来 —— 编出来的节点会让「这条连接用的是哪个驱动」
 * 看上去像是当前目录里的某一个，而保存时又对不上。
 */
export function protocolCascaderPath(
  options: readonly ProtocolCascaderNode[],
  driverId: string | undefined,
): string[] {
  if (driverId === undefined || driverId === '') return []
  for (const group of options) {
    // 先精确命中；再按归一命中。后者只服务迁移前的旧值（`plc4x:s7` /
    // `plc4x:siemens-s7`），让编辑器显示当前那条合并驱动，而不是一段空白。
    // 选中值仍以目录里的规范 driverId 为准，保存时不会把旧名写回去。
    const hit = group.children?.find((child) => child.value === driverId)
      ?? group.children?.find(
        (child) => normalizeProtocolName(child.value) === normalizeProtocolName(driverId),
      )
    if (hit !== undefined) return [group.value, hit.value]
  }
  return []
}
