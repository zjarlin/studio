export const COMPOSITION_LIMITS: Readonly<{
  depth: number
  objects: number
  bytes: number
}>
export function compositionJson<T>(value: T): T
export function validateAssetVersion(value: unknown): {
  id: string
  revision: number
}
export function validateComposition(
  value: unknown,
  rootCode: string,
  validateDefinition: (
    value: unknown,
    ancestors: string[]
  ) => import('../catalog/catalog.mjs').SymbolDefinition,
  ancestors?: string[]
): import('../catalog/catalog.mjs').SymbolComposition
export function compositionPorts(
  composition: import('../catalog/catalog.mjs').SymbolComposition
): import('../catalog/catalog.mjs').SymbolPort[]
export function validateCompositionPorts(
  composition: import('../catalog/catalog.mjs').SymbolComposition,
  ports: import('../catalog/catalog.mjs').SymbolPort[]
): void
