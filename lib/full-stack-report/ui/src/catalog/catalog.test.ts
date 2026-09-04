import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadCatalog, resolveCatalogRoute } from './catalog'
import type { CatalogEntry } from './types'

afterEach(() => vi.unstubAllGlobals())

describe('report catalog', () => {
  it('keeps all scenes so the report application can render the shared shell', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')))
    const catalog = await loadCatalog([
      entry({ routeKey: 'studio', path: '/console/studio/library', kind: 'SCENE', name: 'Studio' }),
      entry({ routeKey: 'reports', path: '/report/library', kind: 'SCENE', name: '报表中心' }),
      entry({ routeKey: 'reports.library', path: '/report/library', parentKey: 'reports', kind: 'ROUTE', name: '报表库' }),
    ])

    expect(catalog.scenes.map(({ routeKey }) => routeKey)).toEqual(['reports', 'studio'])
    expect(catalog.routesByScene.get('reports')?.[0]?.routeKey).toBe('reports.library')
    expect(resolveCatalogRoute(catalog, '/library')?.routeKey).toBe('reports.library')
  })
})

function entry(overrides: Partial<CatalogEntry> & Pick<CatalogEntry, 'kind' | 'name' | 'routeKey'>): CatalogEntry {
  return {
    routeKey: overrides.routeKey,
    elementKey: overrides.elementKey,
    path: overrides.path,
    parentKey: overrides.parentKey,
    kind: overrides.kind,
    name: overrides.name,
    description: overrides.description,
    icon: overrides.icon,
    order: overrides.order ?? 0,
    permissions: overrides.permissions ?? [],
    enabled: overrides.enabled ?? true,
  }
}
