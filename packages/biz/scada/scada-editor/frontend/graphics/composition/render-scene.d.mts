import type { DrawingNode, DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
export function compositionLayers(
    scene: DrawingScene,
    catalog: SymbolDefinition[],
    options?: { hasComponent?: (key: string) => boolean }
): {
    layers: {
        scene: DrawingScene
        catalog: SymbolDefinition[]
        parentId?: string
    }[]
    parents: Map<string, string>
    issues: { nodeId: string; path: string; reason: string }[]
}
export function compositionGeometry(
    node: DrawingNode,
    objects: Map<string, { x?: number; y?: number; scaleX?: number; rotation?: number }>,
    parents: Map<string, string>
): { x: number; y: number; scale: number; rotation: number }
