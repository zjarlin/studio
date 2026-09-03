import { createFileRoute, Navigate } from '@tanstack/react-router'
import { toSplat } from '@platform/console-ui/app-shell'

import { useCatalog } from '@/catalog/context'

export const Route = createFileRoute('/')({ component: CatalogRedirect })

function CatalogRedirect() {
  const firstRoute = useCatalog().routesByScene.get('reports')?.[0]
  if (!firstRoute) return <div className="content-status">当前账号没有可用报表界面</div>
  return <Navigate params={{ _splat: toSplat(firstRoute.path, '/report') }} replace to="/$" />
}
