import { lazy, type ComponentType } from 'react'

import { parseCatalogEntries } from '@/catalog/catalog'
import type { ConsoleFeatureSpi, ConsolePage, ConsolePageProps, ConsolePageRegistry } from '@/spi'

interface CatalogPageModule {
  default: ComponentType<ConsolePageProps>
}

const pageLoaders = import.meta.glob<CatalogPageModule>('./*/page.tsx')
const conventionModules = import.meta.glob<unknown>('./*/catalog.convention.json', {
  eager: true,
  import: 'default',
})
const contributions = new Map<string, ConsoleFeatureSpi>()

Object.entries(conventionModules).sort(([left], [right]) => left.localeCompare(right)).forEach(([path, entries]) => {
  const routes = parseCatalogEntries(entries).filter((entry) => entry.kind === 'ROUTE')
  if (routes.length !== 1) throw new Error(`页面目录 ${path} 必须声明一个 ROUTE`)

  const routeKey = routes[0]?.routeKey
  const pagePath = path.replace(/catalog\.convention\.json$/, 'page.tsx')
  const loadPage = pageLoaders[pagePath]
  if (!routeKey || !loadPage) throw new Error(`页面目录 ${path} 缺少 page.tsx`)
  if (contributions.has(routeKey)) throw new Error(`重复页面 routeKey：${routeKey}`)
  contributions.set(routeKey, { routeKey, loadPage })
})

export const consolePageRegistry: ConsolePageRegistry = createConsolePageRegistry([...contributions.values()])

export function createConsolePageRegistry(source: readonly ConsoleFeatureSpi[]): ConsolePageRegistry {
  const pages = new Map<string, ConsolePage>()
  const sorted = [...source].sort((left, right) => left.routeKey.localeCompare(right.routeKey))
  sorted.forEach((contribution) => {
    if (pages.has(contribution.routeKey)) throw new Error(`重复页面 routeKey：${contribution.routeKey}`)
    pages.set(contribution.routeKey, lazy(contribution.loadPage))
  })
  return {
    contributions: sorted,
    resolvePage: (routeKey) => pages.get(routeKey),
  }
}

export const consoleFeatureSpis = consolePageRegistry.contributions

export function resolvePage(routeKey: string): ConsolePage | undefined {
  return consolePageRegistry.resolvePage(routeKey)
}
