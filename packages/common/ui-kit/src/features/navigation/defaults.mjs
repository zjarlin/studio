export function createDefaultMenus(catalog) {
  const ids = new Map(catalog.menus.map((menu, index) => [menu.metaId, index + 1]))
  return catalog.menus.map((menu) => ({
    ...menu,
    id: ids.get(menu.metaId),
    parentId: ids.get(menu.parentMetaId) ?? 0
  }))
}
