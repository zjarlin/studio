import {
  createRootRouteWithContext,
  HeadContent,
  Scripts,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'

import {
  AppShell,
  CatalogProvider,
  SettingsPanel,
  settingsRegistry,
  useCatalog,
} from '@platform/console-ui'
import type { RouterContext } from '../router'

import '../styles.css'

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault()
    window.location.reload()
  }, { once: true })
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: '控制台' },
    ],
  }),
  component: RootComponent,
  notFoundComponent: () => <div className="content-status">页面不存在</div>,
})

function RootComponent() {
  return (
    <RootDocument>
      <CatalogProvider>
        <ConsoleShell />
      </CatalogProvider>
    </RootDocument>
  )
}

function ConsoleShell() {
  return <AppShell catalog={useCatalog()} settings={<SettingsPanel registry={settingsRegistry} />} />
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head><HeadContent /></head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
