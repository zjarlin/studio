/**
 * 主数据库连接设置的对外契约。
 *
 * 「连接设置长什么样」与「页面能向它要什么」都住在这里：后端
 * （`backend/service/connection-settings-service.ts` 的 `ConnectionSettingsService`）
 * 用同一份类型读写覆盖文件，页面只从 `shared` 取类型与 token，不自己拼请求。
 */
export const DATABASE_SETTINGS_PATH = '/system/database-connection'

export type ConnectionInput =
  | { dialect: 'postgres'; url: string }
  | { dialect: 'sqlite'; filename: string }

export interface ConnectionView {
  dialect: ConnectionInput['dialect']
  target: string
}

export interface ConnectionSettings {
  active: ConnectionView
  next: ConnectionView
  restartRequired: boolean
  overridden: boolean
}

/**
 * 服务契约即运行时 token：抽象类既是类型，也是容器里的注册键。
 *
 * 默认实现是 `shared/api.ts` 的 HTTP 版本；独立预览与测试可以换成内存桩，
 * 页面只认这个 token，不知道背后是宿主 API 还是桩。
 */
export abstract class DatabaseSettingsService {
  /** 读取当前连接、下次启动生效的连接与是否需要重启。 */
  abstract load(signal?: AbortSignal): Promise<ConnectionSettings>

  /** 保存下次启动生效的连接（后端会先校验可用性）。 */
  abstract save(input: ConnectionInput, signal?: AbortSignal): Promise<ConnectionSettings>

  /** 撤销覆盖，回到部署时的连接。 */
  abstract reset(signal?: AbortSignal): Promise<ConnectionSettings>
}


import type { ConfigCenterEntry, ConfigCenterEntryInput } from '@zjarlin/config-center/shared'
export type { ConfigCenterEntry, ConfigCenterEntryInput } from '@zjarlin/config-center/shared'

/** 配置中心管理页使用的 HTTP/内存服务端口。 */
export abstract class ConfigCenterManagementService {
  abstract list(signal?: AbortSignal): Promise<readonly ConfigCenterEntry[]>
  abstract save(input: ConfigCenterEntryInput, signal?: AbortSignal): Promise<ConfigCenterEntry>
  abstract remove(id: string, signal?: AbortSignal): Promise<void>
}
