// 菜单默认值从模板声明生成；包名和稳定标识共同决定身份，展示名称不参与身份计算。
// 采集本身已经是可插拔的：内置菜单扩展 + 消费方追加的 CatalogExtension。
import { collectCatalog, toMenuCatalog } from './catalog/lifecycle.ts'
import { menuCatalogExtension } from './catalog/menu-extension.ts'
import type { CatalogExtension, CatalogSnapshot, MenuCatalog } from './catalog/contracts.ts'
import type { PagePackage } from './page-packages.ts'

export type {
  CatalogContribution,
  CatalogContext,
  CatalogDraft,
  CatalogExtension,
  CatalogSnapshot,
  CatalogSourceFile,
  MenuCatalog,
  MenuDeclaration,
} from './catalog/contracts.ts'
export { menuCatalogExtension } from './catalog/menu-extension.ts'

export interface CatalogCollectOptions {
  /**
   * 菜单目录的应用标识；省略时取 `root/package.json` 的 `name`。
   *
   * 宿主必须显式传入构建期变量（`APP_CATALOG_APPLICATION`）：它同时决定
   * `system_menu_metadata.id` 的前缀与后端 `MenuCatalog.application`，两边不一致
   * 时后端会把整套菜单当成新应用的声明，静默重种一遍。
   */
  application?: string
  /** 追加的资源贡献者；内置菜单扩展始终排在第一位。 */
  extensions?: readonly CatalogExtension[]
  /** 写盘/上报等真正产出动作；beforeEmit/afterEmit 会包住它。 */
  emit?: (snapshot: CatalogSnapshot) => void
  /** 采集期诊断（跳过的按钮、进不了目录的权限码……）；默认丢弃。 */
  log?: (message: string) => void
}

/** 完整快照（含扩展 metadata），供页面装配和自定义消费者使用。 */
export function collectCatalogSnapshot(
  root: string,
  packages: readonly PagePackage[],
  hostViews: readonly string[] = ['src/views'],
  options: CatalogCollectOptions = {},
): CatalogSnapshot {
  const provided = new Set((options.extensions ?? []).flatMap((extension) => extension.provides ?? []))
  const extensions = provided.has('menu')
    ? [...(options.extensions ?? [])]
    : [menuCatalogExtension(), ...(options.extensions ?? [])]
  return collectCatalog({
    root,
    packages,
    hostViews,
    extensions,
    ...(options.application === undefined ? {} : { application: options.application }),
    ...(options.emit === undefined ? {} : { emit: options.emit }),
    ...(options.log === undefined ? {} : { log: options.log }),
  })
}

/** 只取菜单载荷；保持与后端 MenuCatalog 契约一致。 */
export function collectMenuCatalog(
  root: string,
  packages: readonly PagePackage[],
  hostViews: readonly string[] = ['src/views'],
  options: CatalogCollectOptions = {},
): MenuCatalog {
  return toMenuCatalog(collectCatalogSnapshot(root, packages, hostViews, options))
}
