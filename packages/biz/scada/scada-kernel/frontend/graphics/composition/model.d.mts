import type { CompositionPortMapping, SymbolDefinition } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import type { DrawingScene } from '../scene.mjs'

export interface CompositionDependency {
    path: string
    kind: 'runtime' | 'unsupported' | 'external' | 'data'
    description: string
    endpoint?: { node: string; port: string }
}
export function compositionDependencies(
    scene: DrawingScene,
    ids?: string[]
): CompositionDependency[]
export function validateCompositionScene(definition: unknown): SymbolDefinition
export function createCompositionSymbol(
    scene: DrawingScene,
    catalog: SymbolDefinition[],
    options: {
        code: string
        name: string
        ids?: string[]
        removeDependencies?: string[]
        portMappings?: CompositionPortMapping[]
    }
): SymbolDefinition
