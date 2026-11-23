// 扩展作者只需要依赖这个入口：契约 + 构建函数 + 内置菜单扩展 + 字段注册表。
export { collectCatalog, toMenuCatalog } from './lifecycle.ts'
export type { BuildCatalogOptions } from './lifecycle.ts'
export { menuCatalogExtension } from './menu-extension.ts'
export {
  BUILTIN_META_FIELDS,
  MetaFieldRegistry,
  metaBoolean,
  metaFields,
  registerMetaField,
  validateMetaFields,
} from './meta-fields.ts'
export type { MetaFieldSpec, MetaFieldType, MetaNodeKind } from './meta-fields.ts'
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
