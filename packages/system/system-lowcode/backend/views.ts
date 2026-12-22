import type { LowCodePageDescriptor } from './pages.ts'

export type LowCodeViewDeclaration = {
  metaId: string
  packageName: string
  name: string
  component: string
  componentName: string
  path: string
  parentMetaId: string | null
  icon: string
  sort: number
  type: 1 | 2 | 3
  visible: boolean
  keepAlive: boolean
  permission: string
  layout: 'admin'
  mobileScreen: false
}

export type LowCodeViewCatalog = {
  schemaVersion: 1
  application: 'system-lowcode'
  packages: string[]
  menus: LowCodeViewDeclaration[]
}

const packageId = 'system-lowcode'

function directoryOf(
  fullPath: string,
  name: string,
  parent: LowCodeViewDeclaration | undefined,
): LowCodeViewDeclaration {
  const segment = fullPath.split('/').filter(Boolean).at(-1) ?? ''
  return {
    metaId: `directory:${fullPath}`,
    packageName: '',
    name,
    component: '',
    componentName: '',
    path: parent ? segment : fullPath,
    parentMetaId: parent?.metaId ?? null,
    icon: '',
    sort: 0,
    type: 1,
    visible: true,
    keepAlive: true,
    permission: '',
    layout: 'admin',
    mobileScreen: false,
  }
}

/** 页面声明的父目录名与完整路径分离；缺失名称时沿用地址段，不猜拼音。 */
function directoryNames(descriptor: LowCodePageDescriptor, fullPath: string): string[] {
  const segments = fullPath.split('/').filter(Boolean)
  const names = segments.slice(0, -1)
  const declared = descriptor.menu?.parentName
  if (Array.isArray(declared) && declared.length === names.length) return [...declared]
  if (typeof declared === 'string' && declared && names.length === 1) return [declared]
  return names
}

/**
 * 低代码元数据编译成宿主菜单目录可消费的增量声明。
 *
 * 页面与按钮的 metaId 和 component 规则与运行期插件菜单收集器一致；目录使用完整路径做
 * 稳定身份，因此改页面名称不会让角色授权漂移。这里只生成声明，不写宿主数据库。
 */
export function viewCatalogOf(descriptors: readonly LowCodePageDescriptor[]): LowCodeViewCatalog {
  const menus = new Map<string, LowCodeViewDeclaration>()
  const add = (declaration: LowCodeViewDeclaration) => {
    const previous = menus.get(declaration.metaId)
    if (previous && JSON.stringify(previous) !== JSON.stringify(declaration)) {
      throw new Error(`低代码视图声明冲突：${declaration.metaId}`)
    }
    if (!previous) menus.set(declaration.metaId, declaration)
  }

  for (const descriptor of descriptors) {
    const rawPath = typeof descriptor.menu?.path === 'string' ? descriptor.menu.path.trim() : ''
    const fullPath = `/${(rawPath || descriptor.id).replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/')}`
    const segments = fullPath.split('/').filter(Boolean)
    const names = directoryNames(descriptor, fullPath)
    let parent: LowCodeViewDeclaration | undefined
    for (let index = 0; index < segments.length - 1; index += 1) {
      const directoryPath = `/${segments.slice(0, index + 1).join('/')}`
      const directory = directoryOf(directoryPath, names[index] ?? segments[index]!, parent)
      add(directory)
      parent = directory
    }

    const pageMetaId = `${packageId}:${descriptor.id}`
    const page: LowCodeViewDeclaration = {
      metaId: pageMetaId,
      packageName: packageId,
      name: descriptor.title,
      component: `${packageId}/${descriptor.id}`,
      componentName: `${packageId}/${descriptor.id}`,
      path: segments.at(-1) ?? descriptor.id,
      parentMetaId: parent?.metaId ?? null,
      icon: descriptor.icon ?? '',
      sort: descriptor.menu?.order ?? 0,
      type: 2,
      visible: descriptor.menu?.hidden !== true,
      keepAlive: true,
      permission: descriptor.menu?.permission ?? '',
      layout: 'admin',
      mobileScreen: false,
    }
    add(page)

    for (const action of descriptor.actions ?? []) {
      add({
        metaId: `${pageMetaId}#btn-${action.id}`,
        packageName: packageId,
        name: action.name,
        component: '',
        componentName: '',
        path: '',
        parentMetaId: pageMetaId,
        icon: action.icon ?? '',
        sort: action.order ?? 0,
        type: 3,
        visible: action.hidden !== true,
        keepAlive: true,
        permission: action.permission ?? '',
        layout: 'admin',
        mobileScreen: false,
      })
    }
  }

  return {
    schemaVersion: 1,
    application: packageId,
    packages: [packageId],
    menus: [...menus.values()].sort((left, right) => left.type - right.type),
  }
}
