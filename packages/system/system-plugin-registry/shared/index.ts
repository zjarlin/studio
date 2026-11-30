/** 插件注册表 HTTP 读回的一行。 */
export interface PluginRegistryEntryDto {
  readonly id: string
  readonly name: string
  readonly config?: unknown
  readonly enabled: boolean
  readonly sort: number
}

/** PUT /system/runtime-plugin 的请求体直接复用 EntryChange。 */
export type PluginRegistryChangeDto = import('@zjarlin/plugin-loader/shared').EntryChange

/** DELETE/POST remove 的请求体。 */
export interface PluginRegistryRemoveDto {
  readonly id: string
}
