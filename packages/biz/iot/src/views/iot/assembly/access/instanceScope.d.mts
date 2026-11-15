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
