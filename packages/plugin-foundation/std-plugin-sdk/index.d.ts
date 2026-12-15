export interface Manifest {
  schemaVersion: 1
  hostApi: 1
  id: `std-plugin-${string}`
  name: string
  description?: string
  publisher: string
  version: string
  entry: { frontend?: string; backend?: string }
  requires?: readonly string[]
  scopedOperator?: boolean
  scopedActions?: readonly { code: string; name: string; requests: readonly string[] }[]
  optional?: readonly string[]
}
export interface PluginContext {
  effect(setup: () => () => void | Promise<void>): unknown
  get<T>(name: string): T | undefined
  provide<T>(name: string, value: T): unknown
}
export interface Plugin {
  name: string
  inject?: readonly string[]
  apply(ctx: PluginContext): void | Promise<void>
}
export declare function defineManifest<T extends Manifest>(input: T): T
export declare function definePlugin<T extends Plugin>(plugin: T): T
