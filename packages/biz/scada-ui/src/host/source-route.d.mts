import type { App, ComputedRef, DeepReadonly, Ref } from 'vue'

export interface SourceRouteSnapshot {
  version: 1
  name: string | null
  path: string
  fullPath: string
  hash: string
  params: Record<string, string | null | (string | null)[]>
  query: Record<string, string | null | (string | null)[]>
  routeNames: Record<string, string>
}

export function normalizeSourceRouteSnapshot(value: unknown): SourceRouteSnapshot | null
export function installSourceRouteProvider(app: App, scada: {
  latest?: unknown
  onMessage(listener: (message: unknown) => void): void
  navigate(method: 'push' | 'replace', to: unknown): Promise<unknown>
  onRouteConfirm?(listener: (route: unknown) => boolean | Promise<boolean>): () => void
}): {
  route: DeepReadonly<Omit<SourceRouteSnapshot, 'version' | 'routeNames'> & {
    matched: ReadonlyArray<Readonly<{ name: string | null; path: string }>>
  }>
  router: Readonly<{
    currentRoute: ComputedRef<unknown>
    options: Readonly<{ linkActiveClass: string; linkExactActiveClass: string }>
    push(to: unknown): Promise<void>
    replace(to: unknown): Promise<void>
    resolve(to: unknown): unknown
    hasRoute(name: string): boolean
    isReady(): Promise<void>
  }>
  ready: Readonly<Ref<boolean>>
  error: Readonly<Ref<string>>
  viewKey: ComputedRef<string>
  dispose(): void
}
