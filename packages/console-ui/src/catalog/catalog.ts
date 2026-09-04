import type { CatalogIndex } from './types'

import { getConsoleCatalog, getGetConsoleCatalogUrl } from '@generated/openapi/client'

import { loadCatalogIndex, parseCatalogModules } from './contract'

export {
  createCatalogIndex,
  parseCatalogEntries,
  parseCatalogModules,
  parseCatalogPayload,
  resolveCatalogRoute,
} from './contract'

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
