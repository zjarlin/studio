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
