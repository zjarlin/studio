import type { Context, Plugin } from '@deepseek-ai/cordis'
export type { Context, Plugin } from '@deepseek-ai/cordis'

/** 宿主与插件共用的 Cordis 上下文；SDK 不另造一套插件上下文。 */
export type PluginContext = Context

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

/** 原样返回插件：插件形状与 `inject` / `apply` 语义完全遵循 Cordis。 */
export declare function definePlugin<T extends Plugin>(plugin: T): T

export declare function defineManifest<T extends Manifest>(input: T): T
