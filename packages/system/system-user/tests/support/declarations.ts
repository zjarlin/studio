import type { MenuCatalog, MenuDeclaration } from '../../backend/index.ts'

/**
 * 夹具与 Kotlin `MenuCatalogTest` 的两个工厂函数同形
 * （`declaration()` / `directory(metaId, name, path, parentMetaId)`）。
 *
 * 放 `tests/support/` 而不是各文件各写一份：稳定编号是 SHA-256 派生的，
 * 两处夹具只要有一个字段不同，`stableMenuId` 就会得到不同的 id，
 * 于是「同一场景」在两个文件里其实测的是两条不同的菜单。
 */

/** 默认的单页声明：`@example/items:items` → 组件 `items/index`、路径 `/items`。 */
export function declaration(overrides: Partial<MenuDeclaration> = {}): MenuDeclaration {
  return {
    metaId: '@example/items:items',
    packageName: '@example/items',
    name: '设备',
    component: 'items/index',
    componentName: '',
    path: '/items',
    parentMetaId: null,
    icon: '',
    sort: 1,
    type: 2,
    visible: true,
    status: 1,
    keepAlive: true,
    alwaysShow: true,
    permission: '',
    ...overrides,
  }
}

/** 虚拟目录：`packageName` 为空（目录不属于任何页面包，`validateCatalog` 也不要求它属于）。 */
export function directory(
  metaId: string,
  name: string,
  path: string,
  parentMetaId: string | null,
): MenuDeclaration {
  return {
    metaId,
    packageName: '',
    name,
    component: '',
    componentName: '',
    path,
    parentMetaId,
    icon: '',
    sort: 0,
    type: 1,
    visible: true,
    status: 1,
    keepAlive: true,
    alwaysShow: true,
    permission: '',
  }
}

/** 按钮：挂在 `parentMetaId` 下，没有路径与组件。 */
export function button(
  metaId: string,
  name: string,
  parentMetaId: string,
  permission = '',
  packageName = '@example/items',
): MenuDeclaration {
  return {
    metaId,
    packageName,
    name,
    component: '',
    componentName: '',
    path: '',
    parentMetaId,
    icon: '',
    sort: 1,
    type: 3,
    visible: true,
    status: 1,
    keepAlive: true,
    alwaysShow: true,
    permission,
  }
}

/** 一份只有页面声明的目录，`schemaVersion` 固定为当前版本。 */
export function catalogOf(
  menus: readonly MenuDeclaration[],
  packages: readonly string[] = ['@example/items'],
  application = 'host',
): MenuCatalog {
  return { schemaVersion: 1, application, packages, menus }
}
