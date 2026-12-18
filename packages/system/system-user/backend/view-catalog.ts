import { validateCatalog } from './catalog.ts'
import type { MenuCatalog, MenuCatalogApi } from './contract.ts'

/** 低代码等动态来源使用的视图目录写入器；结构上可直接注册为 `host:view-catalog`。 */
export interface HostViewCatalogWriter {
  sync(catalog: MenuCatalog): Promise<number>
}

/**
 * 宿主把现有菜单同步能力暴露给动态视图来源。
 *
 * 目录校验留在宿主侧；角色授权仍由管理员经角色管理提交，写入器不会顺便扩大权限。
 */
export function createViewCatalogWriter(api: Pick<MenuCatalogApi, 'synchronize'>): HostViewCatalogWriter {
  return {
    async sync(catalog) {
      validateCatalog(catalog)
      return api.synchronize(catalog)
    },
  }
}
