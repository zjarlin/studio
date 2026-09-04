import type { CatalogEntry, CatalogIndex } from './types'

import { getConsoleCatalog, getGetConsoleCatalogUrl } from '@generated/openapi/client'
import {
  createCatalogIndex,
  loadCatalogIndex,
  parseCatalogEntries,
  parseCatalogModules,
  parseCatalogPayload,
  resolveCatalogRoute as resolvePlatformCatalogRoute,
} from '@platform/console-ui/catalog'

export { createCatalogIndex, parseCatalogEntries, parseCatalogPayload }

const defaultEntries = parseCatalogModules(import.meta.glob<unknown>('../**/catalog.convention.json', {
  eager: true,
  import: 'default',
}))

export const CATALOG_ENDPOINT = getGetConsoleCatalogUrl()

export function loadCatalog(
  fallback: unknown = import.meta.env.DEV ? defaultEntries : undefined,
): Promise<CatalogIndex> {
  return loadCatalogIndex(getConsoleCatalog, fallback)
}

export function resolveCatalogRoute(catalog: CatalogIndex, pathname: string): CatalogEntry | undefined {
  return resolvePlatformCatalogRoute(catalog, pathname, '/report')
}
