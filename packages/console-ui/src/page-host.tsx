import { Suspense } from 'react'
import { useLocation } from '@tanstack/react-router'

import { resolveCatalogRoute } from './catalog/catalog'
import { useCatalog } from './catalog/context'
import { resolvePage } from './features/page-registry'

export interface ConsoleSearch {
  reportKey?: string
  templateKey?: string
  mode?: 'edit' | 'preview'
}

export function ConsoleCatalogPage() {
  const pathname = useLocation({ select: (location) => location.pathname })
  const route = resolveCatalogRoute(useCatalog(), pathname)
  if (!route) return <div className="content-status">界面目录未声明当前路径</div>

  const Page = resolvePage(route.routeKey)
  if (!Page) return <div className="content-status">界面 {route.routeKey} 没有可用视图</div>
  return (
    <Suspense fallback={<div aria-busy="true" className="content-status">正在加载界面…</div>}>
      <Page route={route} />
    </Suspense>
  )
}

export function parseConsoleSearch(search: Record<string, unknown>): ConsoleSearch {
  const reportKey = typeof search.reportKey === 'string' && search.reportKey.trim()
    ? search.reportKey.trim()
    : undefined
  const mode = search.mode === 'edit' || search.mode === 'preview' ? search.mode : undefined
  const templateKey = typeof search.templateKey === 'string' && search.templateKey.trim()
    ? search.templateKey.trim()
    : undefined
  return { reportKey, templateKey, mode }
}
