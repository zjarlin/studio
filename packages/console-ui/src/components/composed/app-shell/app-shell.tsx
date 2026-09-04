import { Link, Outlet, useLocation } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { resolveCatalogRoute } from '../../../catalog/catalog'
import type { CatalogEntry, CatalogIndex } from '../../../catalog/types'

import { CatalogIcon } from '../catalog-icon/catalog-icon'

export function AppShell({ basePath = '/console', catalog, settings }: Readonly<{
  basePath?: string
  catalog: CatalogIndex
  settings?: ReactNode
}>) {
  const applicationBasePath = normalizeBasePath(basePath)
  const pathname = useLocation({ select: (location) => location.pathname })
  const activeRoute = resolveCatalogRoute(catalog, pathname, applicationBasePath)
  const activeSceneKey = activeRoute?.parentKey ?? catalog.scenes[0]?.routeKey
  const sideRoutes = activeSceneKey ? catalog.routesByScene.get(activeSceneKey) ?? [] : []

  return (
    <div className="admin-shell">
      <header className="topbar">
        <a aria-label="控制台" className="brand" href="/console/">
          <span className="brand-mark">控</span>
          <strong>控制台</strong>
        </a>
        <nav aria-label="场景" className="scene-nav">
          {catalog.scenes.map((scene) => (
            <CatalogLink
              active={scene.routeKey === activeSceneKey}
              basePath={applicationBasePath}
              className="scene-link"
              entry={scene}
              key={scene.routeKey}
            />
          ))}
        </nav>
      </header>
      <aside className="sidebar">
        <nav aria-label="当前场景导航">
          {sideRoutes.map((route) => (
            <CatalogLink
              active={route.routeKey === activeRoute?.routeKey}
              basePath={applicationBasePath}
              className="side-link"
              entry={route}
              key={route.routeKey}
            />
          ))}
        </nav>
        {settings}
      </aside>
      <main className="page"><Outlet /></main>
    </div>
  )
}

function CatalogLink({ active, basePath, className, entry }: Readonly<{
  active: boolean
  basePath: string
  className: string
  entry: CatalogEntry
}>) {
  const content = (
    <>
      <CatalogIcon name={entry.icon} />
      <span>{entry.name}</span>
    </>
  )
  if (!isApplicationPath(entry.path, basePath)) {
    return (
      <a className={className} href={entry.path ?? '#'} title={entry.description ?? entry.name}>
        {content}
      </a>
    )
  }
  return (
    <Link
      aria-current={active ? 'page' : undefined}
      className={className}
      params={{ _splat: toSplat(entry.path, basePath) }}
      title={entry.description ?? entry.name}
      to="/$"
    >
      {content}
    </Link>
  )
}

function isApplicationPath(path: string | null | undefined, basePath: string): path is string {
  const normalizedBasePath = normalizeBasePath(basePath)
  return path === normalizedBasePath || Boolean(path?.startsWith(`${normalizedBasePath}/`))
}

export function toSplat(path: string | null | undefined, basePath = '/console'): string {
  const normalizedPath = (path ?? '').replace(/^\/+/, '')
  const normalizedBasePath = normalizeBasePath(basePath).replace(/^\/+/, '')
  if (normalizedPath === normalizedBasePath) return ''

  const prefix = `${normalizedBasePath}/`
  return normalizedPath.startsWith(prefix) ? normalizedPath.slice(prefix.length) : normalizedPath
}

function normalizeBasePath(basePath: string): string {
  return `/${basePath.replace(/^\/+|\/+$/g, '')}`
}
