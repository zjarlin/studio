/** 接入页的实例视角：本体 + 组件实例，按点位键前缀划分归属。 */

import type { ComponentProtocol } from '../shared/types'

export interface SlotComponent {
  id?: string | null
  catalogId?: string | null
  key: string
  instanceKey: string
  title: string
  modelId: string
  connectionId?: string | null
  protocol?: ComponentProtocol | null
}

export interface AccessSlot {
  slot: string
  prefix: string
  title: string
  subtitle: string
  core: boolean
  protocol: ComponentProtocol | null
  connectionId: string | null
}

export function slotKey(component: { key: string; instanceKey: string }): string
export function slotPrefix(component: { key: string; instanceKey: string }): string
export function slotScope(prefix: string, components?: SlotComponent[]): (key: string) => boolean
/** 本体槽位是否还有内容可绑（存量本体协议 / 本体连接）；没有就不渲染这个槽位。 */
export function hasCoreSlot(configuration: {
  protocol?: ComponentProtocol | null
  connectionId?: string | null
} | null | undefined): boolean

export function buildSlots(configuration: {
  protocol?: ComponentProtocol | null
  connectionId?: string | null
  components?: SlotComponent[]
} | null | undefined): AccessSlot[]
export function pointsFor<T extends { key: string }>(
  properties: T[] | undefined,
  prefix: string,
  components?: SlotComponent[]
): T[]
export function pointKeysOfConnection<T extends { key: string; connectionId?: string | null }>(
  properties: T[] | undefined,
  connectionId: string | null | undefined
): string[]

/**
 * 实例导航的展示行：只带渲染要用的字段。
 *
 * 不 `extends AccessSlot`：导航不该知道 `prefix` / `core` / `protocol`，
 * 多一个字段就多一处「模板能拿到但用不上」的耦合。
 */
export interface AccessSlotView {
  slot: string
  title: string
  subtitle: string
  connectionId: string | null
  connectionName?: string
}
