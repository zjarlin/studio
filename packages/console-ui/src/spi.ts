import type { ComponentType, LazyExoticComponent } from 'react'

import type { CatalogEntry } from './catalog/types'

export interface ConsolePageProps {
  route: CatalogEntry
}

export type ConsolePage = LazyExoticComponent<ComponentType<ConsolePageProps>>

/** 页面包向宿主贡献一个目录路由和其懒加载页面。 */
export interface ConsoleFeatureSpi {
  readonly routeKey: string
  readonly loadPage: () => Promise<{ default: ComponentType<ConsolePageProps> }>
}

export interface ConsolePageRegistry {
  readonly contributions: readonly ConsoleFeatureSpi[]
  resolvePage(routeKey: string): ConsolePage | undefined
}

export interface Setting {
  field: string
  description: string
  value: string
  appId: number | null
  sensitive?: boolean
  placeholder?: string
}

/** 功能通过该接口向系统设置面板贡献设置项。 */
export interface Settings {
  readonly key: string
  readonly name: string
  readonly order?: number
  load(): Promise<readonly Setting[]>
  save(settings: readonly Setting[]): Promise<void>
}
