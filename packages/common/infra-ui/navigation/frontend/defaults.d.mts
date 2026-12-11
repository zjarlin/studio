import type { MenuRecord } from './catalog.mjs'
export function createDefaultMenus(catalog: {
  menus: readonly (Omit<MenuRecord, 'id'> & { metaId: string; parentMetaId: string | null })[]
}): MenuRecord[]
