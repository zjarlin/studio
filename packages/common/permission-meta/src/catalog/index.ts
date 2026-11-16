// 扩展作者只需要依赖这个入口：契约 + 构建函数 + 内置菜单扩展。
export { collectCatalog, toMenuCatalog } from './lifecycle.ts'
export type { BuildCatalogOptions } from './lifecycle.ts'
export { menuCatalogExtension } from './menu-extension.ts'
export {
  PAGE_OVERRIDE_KEYS,
  hostSettingsFile,
  loadPageSettings,
  overrideOf,
  packageRootOf,
  packageSettingsFile,
  settingsFiles,
} from './page-settings.ts'
export type { PageOverride, PageOverrideKey, PageSettings } from './page-settings.ts'
export type {
  CatalogContribution,
  CatalogContext,
  CatalogDraft,
  CatalogExtension,
  CatalogSnapshot,
  CatalogSourceFile,
  MenuCatalog,
  MenuDeclaration,
} from './contracts.ts'
