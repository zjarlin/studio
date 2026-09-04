import { createRootRouteWithContext, HeadContent, Scripts } from '@tanstack/react-router'
import { AppShell } from '@platform/console-ui/app-shell'
import type { ReactNode } from 'react'

import { CatalogProvider, useCatalog } from '@/catalog/context'
import type { RouterContext } from '@/router'

import '../styles.css'

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Console' },
    ],
  }),
  component: RootComponent,
  notFoundComponent: () => <div className="content-status">页面不存在</div>,
})

function RootComponent() {
  return (
    <RootDocument>
      <CatalogProvider><ReportShell /></CatalogProvider>
    </RootDocument>
  )
}

function ReportShell() {
  return <AppShell basePath="/report" catalog={useCatalog()} />
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head><HeadContent /></head>
      <body>{children}<Scripts /></body>
    </html>
  )
}
