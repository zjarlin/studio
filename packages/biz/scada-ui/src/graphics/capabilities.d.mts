import type { DrawingNode, DrawingShape } from './scene.mjs'
import type { InspectorTab } from './inspector-tabs.mjs'
export type CapabilityId = 'color' | 'motion' | 'background' | 'border' | 'shadow' | 'opacity'
export type CapabilityObject = DrawingNode | DrawingShape
export interface DrawingCapability {
  id: CapabilityId
  tab: InspectorTab
  active(object: CapabilityObject): boolean
  patch(object: CapabilityObject, enabled: boolean): Partial<CapabilityObject>
}
export declare const DRAWING_CAPABILITIES: DrawingCapability[]
export declare function capabilityPatch(
  object: CapabilityObject,
  id: CapabilityId,
  enabled: boolean
): Partial<CapabilityObject>
