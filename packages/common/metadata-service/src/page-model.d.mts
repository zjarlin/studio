export interface PageMetadataModel {
  id: number
  modelCode: string
  name: string
  className: string
  routeConfig?: Record<string, unknown> | null
}

export function normalizeRoutePath(value: unknown): string
export function classNameFromComponent(component: unknown): string
export function classNameFromRouteName(name: unknown): string
export function resolvePageModel<T extends PageMetadataModel>(
  models: readonly T[] | undefined,
  routePath: unknown,
  className?: unknown
): T | undefined
